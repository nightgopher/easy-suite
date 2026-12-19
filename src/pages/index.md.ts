import type { APIRoute } from 'astro';
import { absoluteUrl, EASYAGENT_VERSION } from '../lib/site';
import { SERIES } from '../lib/series';

export const GET: APIRoute = () => {
  const seriesLines = Object.values(SERIES).map(
    (s) => `- **${s.title}**: ${s.subtitle} — ${absoluteUrl(`/blog/series/${s.id}/`)}`,
  );

  const md = [
    '# EasySuite — 开源 Agent 工作台与生产级 Agent 实践',
    '',
    `> Source: ${absoluteUrl('/')} | Author: @nightgopher`,
    '',
    '这里是 `@nightgopher` 的开源产品与工程实践主站：',
    `- **多设备私网工作台 · EasyFleet**：在手机或电脑打开同一个 Tailscale 私网页面，统一监控 Mac/Linux 设备、同对话切换 EasyAgent/Codex/Pi 与模型、用 \`/handoff\` 跨设备交接任务，详见 ${absoluteUrl('/easyfleet/')}（Markdown: ${absoluteUrl('/easyfleet.md')}）。`,
    `- **C 端开源产品 · EasyAgent (${EASYAGENT_VERSION})**：Go 从零手写的多端个人 Agent 工作台（桌面 / Android / Web / TUI / 飞书 / MCP），详见 ${absoluteUrl('/easyagent/')}（Markdown: ${absoluteUrl('/easyagent.md')}）。`,
    `- **B 端 / FDE 生产实践 · 构建 Agent 友好的业务系统**：基于极简内核 \`pi\` 与公网开源样板 \`agent-symbiosis\`，拆解多源数据能力块、工具层鉴权、外置对策台账与脚本化验收，详见 ${absoluteUrl('/practice/')}（Markdown: ${absoluteUrl('/practice.md')}）。`,
    '',
    '## 博客专题',
    '',
    ...seriesLines,
    '',
    '## 快速入口',
    '',
    `- EasyAgent 下载：${absoluteUrl('/download/')}`,
    `- EasyAgent 文档中心：${absoluteUrl('/docs/')}`,
    `- 技能市场：${absoluteUrl('/skills/')}`,
    `- 分发看板：${absoluteUrl('/stats/')}`,
    `- 反馈与交流群：${absoluteUrl('/feedback/')}`,
    `- 机器可读完整上下文：${absoluteUrl('/llms-full.txt')}`,
    `- Agent Skills 发现索引：${absoluteUrl('/.well-known/agent-skills/index.json')}`,
    `- API Catalog (RFC 9727)：${absoluteUrl('/.well-known/api-catalog')}`,
    '',
  ].join('\n');

  return new Response(md, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
