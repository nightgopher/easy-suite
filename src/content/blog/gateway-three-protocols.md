---
draft: true
title: 一个端点兼容三种协议：个人 AI 网关的协议层设计
description: Claude Code 说 Anthropic Messages，Codex CLI 说 Responses，OpenAI 系说 Chat Completions。EasyGateway 用一层协议兼容把三者收进同一个端点，这篇讲它的设计。
pubDate: 2026-12-01
tags: [网关工程, 构建思路]
---

个人 AI 工作流里有个尴尬的现实：Claude Code 只说 Anthropic Messages，Codex CLI 只说 OpenAI Responses，其他工具大多说 OpenAI Chat Completions。每换一个客户端就换一套 base URL 和密钥，额度分散、日志分散。

EasyGateway 的答案是：**一个端点、一套密钥，同时兼容三套协议**。这篇拆解协议层的设计与坑。

## 三个入口，一套认证

```text
POST /v1/chat/completions   ← OpenAI Chat Completions 客户端
POST /v1/messages           ← Anthropic Messages 客户端（Claude Code 等）
POST /v1/responses          ← OpenAI Responses 客户端（Codex CLI 专用）
```

三个入口共用同一套认证中间件：`Authorization: Bearer` 或 `x-api-key` 头均可（同一个 Master Key，或按客户端发放的 gateway key），另有不带 `/v1` 的短路径别名，兼容写死路径的客户端。流式、工具调用、多模态在三个入口上语义对齐。

设计上值得注意的是**入口与上游解耦**：`/v1/messages` 的请求不一定打到 Anthropic 上游，`/v1/chat/completions` 也不一定打到 OpenAI 上游——这由路由层决定。

## 枢纽格式：Anthropic messages SSE

协议兼容层的核心问题是怎么避免 N×M 的转换矩阵（N 种入口协议 × M 种上游协议）。EasyGateway 的做法是选定一个枢纽格式：

> **OpenAIProvider 把上游 OpenAI 的 SSE 就地转成 Anthropic messages 格式的 SSE，各协议 handler 再从它转出自己要的协议。**

上游落成一种中间表示，出口按入口转换：`/v1/messages` 原样透传；chat completions handler 把它转回 OpenAI SSE；responses handler 把它转成 `response.*` 事件。N×M 退化成 N+M。

跨协议转换靠 [RelayKit](https://github.com/QuantumNous/new-api/tree/main/relaykit)，但三条路径的信任级别不同：

- **请求转换**（Anthropic→OpenAI）：与内置兼容路径的输出逐字段比对，完全一致才启用，否则回退兼容路径；
- **非流式响应**：按输入形状门控——单 choice、字符串 content、工具参数为 JSON 对象才走 RelayKit，随后把 usage、stop_reason 修补回网关契约；
- **流式响应**：全量 RelayKit，没有兼容回退。

可复用的经验：引入第三方转换器时，不同路径可以配不同的验证强度——能逐字段比对的，先比对再上岗；不能比对的路，至少把输入形状卡住。

## 模型即路由：providers.yaml

哪些模型走哪个上游、按什么顺序 fallback，全部收敛在一份 `providers.yaml`：

```yaml
providers:
  - name: my-provider
    type: openai              # 或 anthropic
    url: https://api.example.com/v1/chat/completions
    api_key_env: MY_PROVIDER_API_KEY   # 密钥放 .env，不进 yaml
    models:
      - id: my-model
        capabilities: [text]  # text/vision 等能力声明
```

客户端可以调用具体模型 ID，也可以调用**路由链名**（比如 `coding`）——网关按链内顺序逐个尝试，上游失败自动切下一个。图片等多模态请求按 `capabilities` 过滤，不会把 vision 请求路由到纯文本模型。

运行时的真实模型目录以 `GET /v1/models` 为准：订阅类账号（如 ChatGPT Codex OAuth）的模型是动态注册的，客户端不该维护静态清单。

## fallback 的阈值：熔断器

多级模型链要防的是「每条请求都去撞一遍挂掉的上游」。熔断器三参数（均有环境变量可调）：

| 参数 | 默认 | 含义 |
|---|---|---|
| `CIRCUIT_FAILURE_THRESHOLD` | 3 | 连续可重试失败 3 次 → 打开熔断（中途成功会清零计数） |
| `CIRCUIT_RECOVERY_SECONDS` | 30 | 冷却 30 秒后半开放行**一个**探测请求 |
| `CIRCUIT_SUCCESS_THRESHOLD` | 1 | 半开探测连续成功 1 次 → 恢复关闭；探测失败立即重回打开 |

语义上区分「确定性失败」（401/402/403/404，模型或密钥本身有问题，探测无意义，可直接从目录清理）与「暂时性失败」（429 限流、5xx，值得 fallback 与探测恢复）。429 在熔断器里还走独立冷却路径：优先按上游 `Retry-After`，否则 30 秒起指数退避、上限 300 秒，不当普通失败计数。账号渠道则提供第二层 fallback：**多账号自动换号**——每请求最多轮转一次，被限流账号按 Retry-After（默认 5 分钟）冷却，全部冷却时交回 provider 级熔断与链上降级。

## 流式的坑：HTTP 200 之后失败不算数

流式接口有个绕不开的事实：状态码发出时上游还没开始干活。已返回 200 的 SSE 连接中途失败，不可能再补一个 500。

EasyGateway 的处理分两道：先把 200/SSE 响应头**推迟到收到上游首字节**才发出，尽量缩小「200 之后失败」的窗口；窗口内真失败时，**显式发一个 `error` SSE 帧再收尾**——缺少上游终态或收到错误帧时，绝不补造成功的结束帧。宁可让客户端看到一次明确的失败，不伪造 `finish` 让它以为回答完整。客户端取消则停止上游、按中断记录。这和 Agent 循环的终态契约是同一条纪律：**没有终态就是失败，错误优先于完成标记**。

## 上手示例

两种协议各一发热身请求：

```bash
# OpenAI 风格
curl -X POST http://localhost:4001/v1/chat/completions \
  -H "Authorization: Bearer sk-xxx" -H "Content-Type: application/json" \
  -d '{"model":"coding","messages":[{"role":"user","content":"hi"}]}'

# Anthropic 风格
curl -X POST http://localhost:4001/v1/messages \
  -H "Authorization: Bearer sk-xxx" -H "Content-Type: application/json" \
  -d '{"model":"coding-anthropic","max_tokens":50,"messages":[{"role":"user","content":"hi"}]}'
```

接入 Claude Code / Codex CLI 不用手改配置：`gateway claude coding` / `gateway codex coding` 一键接管（键级快照，随时 `default` 还原）。

## 收尾

协议兼容层的本质是两件事：**用枢纽格式把 N×M 压成 N+M**，以及**给每条转换路径配上匹配的验证强度**。前者管架构，后者管正确性——后者更容易被忽略，也更容易出事。

网关完整文档见 [gateway_server](/easy-suite/docs/gateway_server/)，源码在 [nightgopher/easygateway](https://github.com/nightgopher/easygateway)。
