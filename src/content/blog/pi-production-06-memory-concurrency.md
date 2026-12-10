---
title: 用 pi 构建生产级 Agent（六）：动手——记忆外置与并发语义
description: 「记住上次答应的事」靠会话历史是靠不住的：换人会话就丢。承诺写进台账、记忆外置成工具；steer / followUp / nextTurn 三种并发投递怎么选。
pubDate: 2026-12-11
tags: [pi, 记忆设计, 并发, 生产实践, 教学系列]
series: pi-production
seriesOrder: 6
draft: false
---

演示 Agent 的时候有个经典尴尬：上午总经理说「华南的缺口补一下，周五前给方案」，下午你问它「上次答应的补齐了吗」——它答不上来。因为「上次」发生在另一个会话里，而会话历史不是组织记忆。

这一章讲两个生产上绑不开的题：**跨会话的状态放哪**（记忆外置）和**消息并发到达怎么办**（pi 的显式并发语义）。两件事都动手。

## 记忆外置：台账是工具，不是聊天记录

agent-symbiosis 的做法是把「承诺」做成一个**对外可查、可写的台账**（对策台账），然后给它配两个权限不同的工具：

```ts
// 底座里的可变状态(base/factbase.ts)
export const ledgerStore = {
  list(dept?: string): LedgerEntry[] { ... },
  add(entry: { dept; owner; commitment; due }): LedgerEntry { ... },
  fulfill(id: string): LedgerEntry | null { ... },
};
```

工具层拆成两个：`ledger_read`（全员可见，部门长自动锁本部门）和 `ledger_write`（只有参谋与总经理可写，部门长连工具都拿不到，execute 里还再拦一次）。生产语义立刻成立：

- 总经理说「把答应华南的直播专场记到台账」→ Agent 调 `ledger_write` → 台账多一条 `open` 记录；
- **任何人**（哪怕换了个全新会话）问「上次答应的补齐了吗」→ Agent 调 `ledger_read` → 有据可查；
- 兑现了 → `ledger_write { action: "fulfill", id: "C-002" }` → 状态翻 done。

关键认知：**台账的权威性来自它是工具读写的外部存储，不是来自模型「记得」。** pi 的会话持久化（JSONL）管的是对话连续性，管不了组织状态——两者的边界要画清楚。生产替换时，把 `ledgerStore` 换成数据库实现，契约不变。

## 动手：亲手验证「跨会话还记得」

```bash
pnpm dev:server && pnpm dev:web
```

1. 以「总经理」登录，说：「把答应华南的直播专场记到台账，本周五前」
   → 看到 `ledger_write` 卡片，返回「已登记承诺 C-00x」；
2. 点右上角「**重置会话**」（等价于换了一个全新会话）；
3. 问：「上次答应华南的事，兑现了吗？」
   → Agent 调 `ledger_read`，准确说出那条承诺的状态。

三步走完，你就理解了「记忆外置」：**记忆的载体是存储，Agent 只是读写它的界面。** 顺带打开「审计」面板——刚才那次写入也留了痕，谁在什么时候写了什么承诺，有据可查。

## 并发语义：pi 拒绝猜测，你也应该

Agent 正在跑一个长任务，用户又发了一条消息——怎么办？pi 的态度很明确：**并发 prompt 必须显式选择，否则直接拒绝**。三个选项：

| 投递方式 | 语义 | 适合 |
| --- | --- | --- |
| `steer()` | 打断当前轮次，立即插入新消息 | 用户发现方向错了，急停转向 |
| `followUp()` | 当前轮跑完后自动接续执行 | 追加要求，不打断进行中的工作 |
| `nextTurn` | 下一轮再投递 | 温和排队 |

agent-symbiosis 的 demo 选了最保守的路线——正在忙时直接返回 409「上一条还在回答，请稍候」：

```ts
const holder = await ensureHolder(identity);
if (holder.busy) {
  return c.json({ error: "上一条还在回答,请稍候(生产可升级为 steer/followUp 队列)" }, 409);
}
```

这不是偷懒，是刻意的教学选择：**先把「不猜测」的语义立住**，再按业务需要升级。IM 场景（飞书机器人）建议 `followUp` 队列；人工对话场景 409 加个「稍候」按钮往往体验更好。`busy` 标志由 pi 的 `agent_start` / `agent_settled` 事件维护——`settled` 表示这一轮彻底收尾（含自动续跑），比 `agent_end` 更适合做「忙完了」的判断。

## 小结与自查

- 会话历史管连续性，台账管组织状态——记忆外置，权限随工具走；
- 读写拆成两个工具，权限天然分层（读全员、写受限）；
- 并发不猜测：三选一，按业务场景升级，`agent_settled` 是「真忙完」；
- 自查：杀掉你的 Agent 进程重启，用户问「上次答应的事」，答得上吗？（答不上就是记忆还长在会话里。）
