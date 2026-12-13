---
title: 用 Go 写一个 Agent 循环：对话、工具调用与事件流
description: EasyAgent 的桌面、Android、Web、TUI、飞书五种形态共享同一个 Agent 循环。拆解它的双层结构、事件流设计与流式终态契约。
pubDate: 2026-12-01
tags: [Agent 工程, 构建思路]
series: easyagent-engineering
seriesOrder: 1
---

「Agent 循环」是所有 AI 编程助手的发动机：把用户输入发给模型，模型要调工具就执行工具，结果喂回去，直到模型给出最终回答。

EasyAgent 的桌面、Android、Web、TUI 和飞书五种形态，共享的是**同一个**循环。这篇文章拆解它的结构：外层管什么、内层管什么、事件怎么流、流式结束怎么判定成败。源码在 [sdk/agent/loop.go](https://github.com/nightgopher/easyagent/tree/main/sdk/agent/loop.go)。

## 双入口，一个核心

循环有两个入口：`RunLoop`（同步，拿到最终结果即可）和 `PromptStream`（流式，文本增量实时转发给界面）。两者不各写一套逻辑，而是共享同一个 `runAgentLoop()`，靠一个 `consumeStreamFunc` 回调区分消费行为——同步版只关心最终的 done/error，流式版把每个文本增量转发到 channel。

```go
// 简化示意，非源码原文
func (a *Agent) runAgentLoop(ctx context.Context, consume consumeStreamFunc) (*Result, error)
```

**入口可以多，核心必须只有一个**。否则五个客户端五种微妙不一致的行为，修一处漏四处。

## 双层循环：外层管目标，内层管工具

```go
// 简化示意，非源码原文
for {                                   // 外层：follow-up 与 goal 评估
    followUps := a.followUpQueue.Drain()
    if !goalReached() { continue }      // goal 未完成 → 注入 follow-up 续跑

    for {                               // 内层：模型流 + 工具调用
        stream := streamFromModel(...)
        consume(stream)                 // 文本增量 / 工具调用事件
        if noToolCalls(stream) { break }
        results := executeTools(...)    // 执行工具，结果进上下文
    }
    if len(followUps) == 0 { break }
}
```

外层处理两件事：用户在生成过程中插进来的 follow-up 消息（排队后下一轮生效），以及 goal 评估——给 agent 设了目标时，外层判断目标是否达成、未达成就续跑。内层是经典的「模型→工具→模型」往返。

分层的好处是**取消和超时的语义清晰**：内层的工具执行被取消时，外层还能走完收尾逻辑保存已有结果。

## 事件流：一套类型，五种消费端

循环过程中发出的不是日志，是类型化的 `AgentEvent` 结构（[event.go](https://github.com/nightgopher/easyagent/tree/main/sdk/agent/event.go)）：Agent 与 Turn 的开始/结束、工具执行开始/增量/结束、压缩完成、确认请求/结果、循环检测、goal 完成等。

Web、TUI、飞书各自消费同一条事件流，只是节奏不同——比如飞书为了不把卡片刷出频控，会合并短时间内的增量。**界面是事件的订阅者，不是循环的参与者**，这是循环保持简单的前提。

## 流式终态契约：EOF 不等于成功

流式响应最容易埋的坑：**HTTP 流断了（EOF）不等于模型说完了**。EasyAgent 的规则很硬：

- Provider 必须收到协议层完成标记才算成功；缺终态的 EOF、显式业务错误一律返回失败；
- 错误优先于已收到的完成标记；
- 失败前已生成的文字、工具参数、用量都保留在结果里——用户已经看到的内容不消失。

消费侧对称地有一条纪律：**先读完 `Events()`，再取 `Result()`**。看到 `error` 或 `done` 就提前 return，可能堵住还在写的生产者，污染后续请求。这条契约是踩过坑后固化的，详见[核心机制文档](/easy-suite/docs/internals/)。

## 工具生命周期：先分区，再过七道工序

一批工具调用进来，先**分区**：连续的 safe 工具组成并行批次（最大并发 4），unsafe 工具串行。然后每个调用依次经过：

**Validate → PrepareArguments → Before hooks → 确认门 → Execute → After hooks（末环：输出摘要）**

两个值得抄的设计：

**确认门靠注入，不靠 if-else**。工具用 `ToolWithConfirmation` 接口声明自己需要确认，Agent 只负责发 `EventConfirmationRequest`、调用注入的 `ConfirmFunc`——确认逻辑由宿主（服务端交互审批、桌面弹窗）提供。拒绝时工具不执行，拒绝原因作为**工具结果**回给模型，让模型自己调整方案，而不是抛错进重试风暴。必须审批的工具在没有确认通道时直接拒绝执行。

**After hooks 的末环是输出摘要**。工具输出超过阈值（默认 51200 字符）时，完整输出存档、模型只看到结构摘要，需要时可用 `full_output` 按 ref 取回（保留最近 16 条）。`read`/`grep` 豁免——它们有自己的截断。这样模型的上下文窗口不会被一次失控的输出烧穿。

配套的防呆还有循环检测：同一工具相同参数连调到阈值（默认 5 次）时发 `EventLoopDetected` 并注入软提醒，不硬中断——模型可能在等一个外部状态，硬杀反而误伤。

## 上下文水位：双层压缩

长会话的上下文管理用两级水位：

| 层级 | 触发 | 动作 | 成本 |
|---|---|---|---|
| MicroCompact | 占用超窗口 60%，且本次至少省 2048 token | 清理旧的工具结果，保留最近 5 条完整结果 | 零 LLM 调用 |
| 全量压缩 | 占用超窗口 80%（预留 16384 token） | LLM 总结旧历史，压缩记录写入会话 | 一次 LLM 调用 |

便宜的先试（直接删旧工具结果），不够再上贵的（LLM 总结）——和「没事不叫醒 Agent」是同一个成本哲学。

## 收尾

回头看，这个循环真正花心思的地方不在「跑起来」，而在**失败路径**：流没终态怎么办、工具被拒绝怎么办、输出失控怎么办、上下文烧穿怎么办。发动机的好坏看的是红线工况。

架构分层（`sdk/` 不依赖 `internal/`，由架构测试强制）与完整机制见[架构文档](/easy-suite/docs/architecture/)与[核心机制](/easy-suite/docs/internals/)。
