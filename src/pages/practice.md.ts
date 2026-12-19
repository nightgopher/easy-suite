import type { APIRoute } from 'astro';
import { absoluteUrl } from '../lib/site';

export const GET: APIRoute = () => {
  const md = [
    '# 生产实践 · 构建 Agent 友好的业务系统',
    '',
    `> Source: ${absoluteUrl('/practice/')} | Companion Repo: https://github.com/nightgopher/agent-symbiosis`,
    '',
    '面向真实 B 端交付与 FDE 工程实践：基于 MIT 协议的极简内核 `pi` 与已部署公网的开源样板 `agent-symbiosis`，拆解从内核到上线验收的完整工程方法论。',
    '',
    '## 五层参考架构与边界',
    '',
    '1. **01 入口认证层**：用户登录 / SSO / Token 校验，真实身份在服务端确立，不交给 Prompt 声明。',
    '2. **02 服务会话与模型路由层**：并发投递（`steer` / `followUp` / `nextTurn`）、审计日志、按难度路由强弱模型与成本熔断。',
    '3. **03 中央智能体（极简内核 `pi`）**：只负责任务拆解、工具编排与结论汇总，实现「块可增删，中央不改」。',
    '4. **04 可插拔业务能力块 + 工具层鉴权**：`registerTool + TypeBox` 强类型契约、数与观点分离；服务端闭包绑定身份，跨部门越权直接返回 `PERMISSION_DENIED`。',
    '5. **05 业务底座与外置记忆**：多源业务数据 / 内部 API / MCP、外置对策台账（Ledger）、脚本化回归评测与 CI/CD 交付。',
    '',
    '## 落地阶梯（L1 → L3）',
    '',
    '- **L1 · 个人提效**：对话、提示词与技能复用。',
    '- **L2 · 工作流连接**：MCP、飞书协同审批、低成本看门狗与跨设备接力。',
    '- **L3 · 业务系统 Agent 化**：多源数据打通、强类型能力块、工具层鉴权、外置台账与回归评测。',
    '',
    '## 选型对照：pi vs EasyAgent',
    '',
    '- **嵌入既有企业业务系统 → 选 `pi` 极简内核**：轻量、无重客户端包袱，聚焦数据打通、权限矩阵与验收评测。',
    '- **个人多端工作台 / 高度定制化底层 → 选 `EasyAgent`**：Go 全栈开源，开箱即用或基于源码深度定制。',
    '',
    '## 九章完整实战',
    '',
    `- 专辑目录：${absoluteUrl('/blog/series/pi-production/')}`,
    `- 开源样板：https://github.com/nightgopher/agent-symbiosis`,
    `- 反馈与交流：${absoluteUrl('/feedback/')}`,
    '',
  ].join('\n');

  return new Response(md, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
