---
title: 用 pi 构建生产级 Agent（三）：动手——自定义工具 = 能力块
description: registerTool + TypeBox，把一个业务分析能力从零写成 pi 的自定义工具：强类型入参、结构化出参、三类可区分错误，以及「数与观点分离」纪律。全部代码来自 agent-symbiosis。
pubDate: 2026-12-11
tags: [pi, 工具设计, 生产实践, 教学系列]
series: pi-production
seriesOrder: 3
draft: false
---

上一章把地图画完，这一章开始填最核心的一格：**工具层**。

先立一条纪律，后面所有代码都围绕它：

> **数与观点分离。** 数字必须来自工具查询，模型只负责调度与推理判断；工具给不出数字时，模型要直说「我需要查数据」，而不是编一个。

这条纪律在 pi 里怎么落地？答案是关掉内置工具、只留你注册的业务工具——创建会话时一行：

```ts
createAgentSession({ noTools: "builtin", customTools: buildBlockTools(...) })
```

`noTools: "builtin"` 精确关闭 read / bash / edit / write，自定义工具保持可用。效果：**中央智能体手里只有你的能力块，碰不到文件系统，也编不出「我记得数据是」这种话的工具依据。**

## 一个块的定义：入参、出参、错误

pi 的自定义工具用 `defineTool` 声明，参数 schema 用 TypeBox——这不是可选的仪式感，它同时干三件事：给模型的参数说明书、运行时校验、编辑器类型推断。

看 agent-symbiosis 里真实的「日销售分析」块（节选自 `apps/server/src/blocks/daily-sales.ts`）：

```ts
blockTool(
  {
    id: "daily_sales",
    label: "日销售分析",
    description: "查当日销售进度:当日营收 vs 目标、达成率、近 7 日趋势。",
    promptSnippet: "- daily_sales: 日销售进度(当日达成、近 7 日趋势)",
    parameters: Type.Object({
      date: Type.Optional(Type.String({ description: "YYYY-MM-DD,默认最新一天" })),
      dept: deptParam,
    }),
    run: (args, deps) => {
      const { dept, denied } = scopeDept(deps, args.dept as string | undefined);
      if (denied) return denied;                        // 数据级越权 → 契约错误

      const date = (args.date as string | undefined) ?? 最新一天;
      const day = dayTotals(date, dept);
      if (!day) {
        return { ok: false, error: { code: "DATA_MISSING", message: `${date} 无数据` } };
      }
      return {
        ok: true,
        data: {
          summary: `${day.dept} ${date}:日销 ${wan(day.revenue)} / 目标 ${wan(day.target)}(达成 ${achPct}%)`,
          date, scope: day.dept, dayRevenue: day.revenue, dayTarget: day.target,
          achPct, byCategory: day.byCategory, last7: series,
        },
        meta: { block: "日销售分析", timeframe: date, basis: BASIS.revenue },
      };
    },
  },
  deps,
);
```

三个设计点值得停下来：

**① 入参带描述**。`Type.Optional(Type.String({ description }))` 里的 description 会进模型的工具说明——这是提示词工程的一部分，写得越准，模型乱传参越少。

**② 出参必须带 `summary`**。块返回的第一行是人类可读摘要，它有三个去处：模型回答的锚点、前端工具卡片的展示行、审计日志的 summary 字段。一份产出三处复用。

**③ 错误分三类**，写进契约（`packages/shared`）：

```ts
type BlockErrorCode = "PERMISSION_DENIED" | "DATA_MISSING" | "UPSTREAM_DOWN";
```

权限不足不是抛异常，而是返回 `PERMISSION_DENIED` 结果——**LLM 读得懂这个结构，会向用户解释原因**，而不是收到 500 然后开始瞎猜。这就是「结构化出参」的意义。

## 统一包装器：鉴权、审计、事件在一处

如果每个块自己写鉴权和审计，八个块就有八种写法。agent-symbiosis 的做法是一个包装器（`blocks/wrapper.ts`），所有块的定义都从它过一遍：

```ts
export function blockTool(def: BlockDef, deps: BlockDeps): ToolDefinition {
  return defineTool({
    name: def.id, label: def.label, description: def.description,
    promptSnippet: def.promptSnippet,
    parameters: def.parameters,
    execute: async (_toolCallId, params) => {
      const t0 = Date.now();
      deps.emit({ type: "tool_start", tool: def.id, label: def.label, args: params });
      let result: BlockResult;
      try {
        result = await def.run(params, deps);           // 业务逻辑
      } catch (err) {
        result = { ok: false, error: { code: "UPSTREAM_DOWN", message: String(err) } };
      }
      const durationMs = Date.now() - t0;
      deps.emit({ type: "tool_end", tool: def.id, ok: result.ok, durationMs, summary });
      deps.audit.record(deps.identity, { tool: def.id, args, ok: result.ok, durationMs, summary });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: { summary } };
    },
  });
}
```

一次包装，四个保证：SSE 事件（前端实时看到「中央调了哪块」）、审计留痕、异常兜底成契约错误、返回永远结构化。**这层包装是「生产级」三个字最便宜的实现。**

## 动手：三处改动，加一个新块

给系统加一个「库存周转」块，总共动三处：

1. `packages/shared/src/index.ts`：`ToolId` 加 `"inventory"`，并在 `ROLE_TOOLS` 里配哪些角色可见；
2. 新建 `apps/server/src/blocks/inventory.ts`：仿照 daily-sales 写定义与查询（底座还没有库存表的话，先在 `factbase.ts` 加一份）；
3. `blocks/index.ts` 的 `BUILDERS` 注册表加一行。

完事重启，问 Agent「库存周转怎么样」，新块直接可被调度。**中央智能体的系统提示词、调度逻辑、前端，一行都不用改**——这就是「块可增删、中央不改」。

## 小结与自查

- `noTools: "builtin"` 是「数与观点分离」的物理实现；
- 工具定义四件套：schema 描述、summary、三类错误、meta 口径；
- 包装器一处收口：事件 + 审计 + 兜底 + 结构化返回；
- 自查：你的工具出参，模型拿到后能不看上下文就明白每个字段吗？
