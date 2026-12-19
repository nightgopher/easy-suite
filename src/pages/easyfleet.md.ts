import type { APIRoute } from 'astro';
import { absoluteUrl } from '../lib/site';

export const GET: APIRoute = () => {
  const md = [
    '# EasyFleet — 开源多设备私网 Agent 工作台',
    '',
    `> Source: ${absoluteUrl('/easyfleet/')} | Repo: https://github.com/nightgopher/easyfleet`,
    '',
    'EasyFleet 是一个面向个人的多设备私网 Agent 工作台（Go 1.24+ 单二进制内嵌响应式网页）。在手机或电脑打开同一个页面，即可查看分散在 Tailscale 私网里的 Mac 与 Linux 服务器状态、了解运行中的任务，并把工作交给合适的机器和 Agent。',
    '',
    '## 核心能力',
    '',
    '- **同一段对话里跨设备交接（`/handoff`）**：一轮结束后点击「交接」或输入 `/handoff`，附带可编辑 Markdown 摘要切换目标设备；临时查询别的主机可使用 `@ 仅本条` 而不修改默认设备。',
    '- **同设备自由切换 Agent 与模型**：在同一台机器上按需切换 EasyAgent、Codex、Pi 等在线 Agent 或模型/思考强度，切回已用配置组合时复用原会话。',
    '- **只读设备看板与诚实状态标示**：展示 Tailscale 设备在线状态、CPU/内存/磁盘用量，明确区分网络在线、采集端可用与数据过期。',
    '- **新设备接入与手机审批**：Linux 服务器复制命令一键接入；新 Mac 通过接入助手与手机扫码审批完成私网配对，SSH、部署账号与模型授权分别管理。',
    '- **多设备授权项目目录与临时工作区**：仅浏览每台设备白名单授权的目录，不读取整个主目录；`/clear` 清空上下文时旧会话进入归档不丢记录。',
    '',
    '## 构建与部署',
    '',
    '```bash',
    'git clone https://github.com/nightgopher/easyfleet.git',
    'cd easyfleet && go test ./... && go build -trimpath -o easyfleet .',
    '```',
    '',
    '- 部署与回滚文档：https://github.com/nightgopher/easyfleet/blob/main/docs/deployment.md',
    '- Linux 服务器接入：https://github.com/nightgopher/easyfleet/blob/main/docs/linux-onboarding.md',
    `- EasyAgent 单机多端工作台：${absoluteUrl('/easyagent/')}`,
    `- 生产级 Agent 实践：${absoluteUrl('/practice/')}`,
    '',
  ].join('\n');

  return new Response(md, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
