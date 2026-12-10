---
title: 用 pi 构建生产级 Agent（七）：模型路由与成本控制
description: 全走旗舰模型，账单会教你做人。「难题给强模型、简单任务给便宜模型」的路由组实践：thinkingLevel、网关 fallback 与熔断，以及怎么把成本变成可观测的指标。
pubDate: 2026-12-11
tags: [pi, 模型路由, 成本, EasyGateway, 生产实践, 教学系列]
series: pi-production
seriesOrder: 7
draft: false
---

Agent 上线第一周，最惊喜的是效果；第一个月，最惊喜的是账单。生产级绕不开一条经济曲线：**如果每个请求都走旗舰模型，成本随用量线性上涨，而其中大量请求根本用不着旗舰的智力。**

这一章讲三件事：pi 里怎么切模型、怎么建「难题给强模型、简单任务给便宜模型」的路由，以及怎么让成本变成看得见的指标。

## pi 里切模型：一行配置的事

pi 的模型接入不绑供应商：订阅、API key、本地模型、OpenAI 兼容网关都行，全部收口在 `ModelRuntime`。agent-symbiosis 的服务端用一个环境变量决定用哪个模型：

```bash
MODEL=bigmodel/glm-5.3-flash pnpm dev:server      # 指定具体模型
THINKING_LEVEL=low pnpm dev:server                 # 思考档位(off/low/medium/high)
```

服务端启动时的选择逻辑（`agent/session.ts`）：显式 `MODEL` > provider 偏好顺序 > 第一个可用模型。`thinkingLevel` 会被 pi 按模型能力自动 clamp，不用自己担心某个模型不支持 high。

成本敏感度排个序：同一个任务，旗舰模型 + high thinking 和轻量模型 + low thinking 的花费可能差出一个数量级。**先问「这个场景需要多聪明」，再问「用哪个模型」。** 经营分析 demo 用 flash 档就够，因为数字都来自工具，模型的主要工作是调度与措辞。

## 路由组：难题给强模型，简单任务给便宜模型

单模型总有力不从心的时候，路由组是生产上的标准答案。我们的本地网关里就跑着一个典型的组：

```
group/smart-split —— "难题给强模型,简单的给便宜模型"
  ├─ 简单任务 → glm-5.3-flash   (单价 ≈ 1/10)
  └─ 复杂任务 → 强模型档
```

对 pi 来说路由组就是一个普通模型（OpenAI 兼容端点），`MODEL=magpie/group/smart-split` 一配，路由决策发生在网关侧，pi 与业务代码零感知。这是「把智能路由下沉到基础设施」的思路。

自己组网关的话，[EasyGateway](https://github.com/nightgopher/easygateway)（也是 MIT 开源）就是干这个的：统一 OpenAI Chat / Responses / Anthropic Messages 三协议入口，按能力调度模型链，**遇 429 或上游故障自动 fallback 与熔断恢复**。pi 接它只需要把 Provider 的 baseUrl 指过去（或在扩展里 `registerProvider`），业务零改动——顺便还把「单家供应商锁死」的问题一起解了。

## 让成本可观测：先度量，再优化

看不见的账单才可怕。三步把成本变成指标：

1. **每次对话记录用量**。pi 会话能拿到助手消息的 usage（输入 / 输出 / 缓存 token）。agent-symbiosis 的审计日志已经记了每次工具调用的耗时与摘要；生产化时把 `getLastAssistantUsage()` 的结果并进审计行，成本就落到了「每次提问」粒度。
2. **按场景归因**。工具调用次数 × 模型档位 = 场景成本。比如「这个月差多少」一次要调 2-4 个块，块结果越大、上下文越肥，成本越高——给块的出参设合理的摘要粒度（`summary` 字段进上下文，全量 JSON 只给模型必要部分）本身就是省钱手段。
3. **为路由设门槛**。路由组不是免票：便宜模型答不上的问题会 fallback 到贵模型，fallback 率就是你的「省了多少 / 花了多少」仪表盘指标。EasyGateway 的调度日志天然提供这个数。

一个实用的起步策略：**先用便宜档上线跑一周**，从审计日志里找「答得差」的 case，把它们定向升级到强模型档——反向优化比正向猜准得多。

## 动手：十分钟感受路由差异

```bash
# 同一个问题,两个档位各问一次,对比质量与响应速度
MODEL=bigmodel/glm-5.3-flash pnpm dev:server   # 问「这个月差多少,为什么」
MODEL=bigmodel/glm-5.3       pnpm dev:server   # 再问同样的问题
```

然后到审计日志里对比两次的工具调用序列与回答结构。多数调度类问题两者差距不大——这就是「大部分流量可以走便宜档」的直观证据。真正需要强模型的，是跨块归因、多轮承诺推理这类复杂判断，也是路由组存在的意义。

## 小结与自查

- 成本控制第一步是承认「不是每个请求都需要旗舰模型」；
- pi 侧：`MODEL` + `thinkingLevel`；基础设施侧：路由组或网关（EasyGateway）做 fallback 与熔断；
- 度量先行：usage 进审计、按场景归因、盯 fallback 率；
- 自查：你现在这个 Agent，如果明天用户量 ×100，账单 ×几？（答案不该是 100。）
