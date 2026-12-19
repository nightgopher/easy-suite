import type { APIRoute } from 'astro';
import { absoluteUrl, EASYAGENT_VERSION } from '../lib/site';

export const GET: APIRoute = () => {
  const md = [
    `# EasyAgent (${EASYAGENT_VERSION}) — 开源多端个人 Agent 工作台`,
    '',
    `> Source: ${absoluteUrl('/easyagent/')} | Repo: https://github.com/nightgopher/easyagent`,
    '',
    'EasyAgent 是用 Go 从零自研的开源个人 AI 编程助手与多端 Agent 工作台，支持：',
    '- **原生桌面客户端**：MyGo 原生界面（macOS / Windows / Linux），凭据存系统钥匙串，本机与远程主机一键切换、`/` 技能命令与工具审批。',
    '- **Android 手机端**：Jetpack Compose 原生客户端，多主机切换、流式对话、远程审批命令与排队消息。',
    '- **Web 工作区**：断线恢复、草稿保留、模型切换与飞书/MCP 可视化配置。',
    '- **终端 TUI 与 Go SDK**：全屏终端界面、`/loop` 循环任务，核心运行时可通过公共 Go SDK 复用与定制。',
    '- **飞书对话与交付**：长连接实时刷新卡片、配对鉴权、主动播报与 `send_file` 直达交付。',
    '- **MCP 与技能市场**：支持 stdio / Streamable HTTP / OAuth，技能统一安装至 `~/.agents/skills`。',
    '',
    '## 快速安装',
    '',
    '```bash',
    'curl -fsSL https://dl.hwj123hwj.asia/dl/easyagent/install.sh | bash',
    'easyagent login',
    '```',
    '',
    '## 相关入口',
    '',
    `- 全平台安装包下载：${absoluteUrl('/download/')}`,
    `- 文档中心：${absoluteUrl('/docs/')}`,
    `- 公开分发看板：${absoluteUrl('/stats/')}`,
    `- 从零构建 EasyAgent 专题：${absoluteUrl('/blog/series/easyagent-engineering/')}`,
    '',
  ].join('\n');

  return new Response(md, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
