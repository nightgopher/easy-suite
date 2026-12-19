# EasySuite（easy-suite）

`@nightgopher` 的开源 Agent 产品、生产级业务系统实践与多专题技术博客主站（Astro 静态站点）：

- **主站（EdgeOne Pages，国内直连免备案）**：**https://hwj123hwj.asia/**（同时绑定 `https://www.hwj123hwj.asia/`）
- **镜像（GitHub Pages）**：https://nightgopher.github.io/easy-suite/

核心板块：
- **EasyFleet 产品页**（`/easyfleet/`）— [nightgopher/easyfleet](https://github.com/nightgopher/easyfleet)，Go 单二进制开源多设备私网 Agent 工作台
- **EasyAgent 产品空间**（`/easyagent/` · `/download/` · `/docs/` · `/stats/`）— [nightgopher/easyagent](https://github.com/nightgopher/easyagent)，Go 从零手写的开源多端个人 Agent 工作台
- **生产实践**（`/practice/`）— 基于极简内核 `pi` 与 [nightgopher/agent-symbiosis](https://github.com/nightgopher/agent-symbiosis) 的 Agent 友好业务系统落地方法论
- **技能市场**（`/skills/`）— 本体同仓维护于 `skills/`，支持 `npx skills add` 一键安装
- **多专题博客**（`/blog/`）— `用 pi 构建生产级 Agent`、`从零构建 EasyAgent`、`小模型训练与微调实战`、`Godot 游戏开发实战` 及 RSS 订阅（`/rss.xml`）

## 结构

```
easy-suite/
├── astro.config.mjs        # site + base=/easy-suite + Shiki 深色主题
├── public/favicon.svg
├── src/
│   ├── content.config.ts   # blog 集合 schema（title/description/pubDate/tags/draft）
│   ├── content/blog/*.md   # 文章（文件名即 URL slug）
│   ├── layouts/Base.astro  # 共享导航/页脚 + 交互脚本（菜单/复制/版本号刷新）
│   ├── pages/
│   │   ├── index.astro     # 首页（产品介绍）
│   │   ├── download.astro  # 下载页（全站下载链接统一走 dl 分发层）
│   │   ├── 404.astro
│   │   ├── rss.xml.js
│   │   └── blog/{index.astro,[slug].astro}   # 博客列表 / 文章详情
│   ├── styles/{site.css,blog.css}            # 「青夜」视觉 tokens + 博客样式
│   └── lib/{site.ts,format.ts}
├── worker/                 # easy-suite-dl：dl 分发层 Worker（302 分流 + 更新清单代理 + 匿名统计）
└── .github/workflows/deploy.yml              # push main → 构建并发布
```

## 分发层（dl.hwj123hwj.asia）

下载页、安装脚本与客户端更新统一走 `dl.hwj123hwj.asia`（Cloudflare Worker）：
国内 302 分流 Gitee 镜像、海外直达 GitHub Releases，更新清单边缘缓存并记录心跳，
统计只做匿名聚合（IP 当日哈希去重，不落原始 IP）。URL 契约、分流规则、统计口径与
部署步骤见 [worker/README.md](./worker/README.md)。分发层不可达时，install.sh 与
更新器自动回退 GitHub / Gitee，安装与更新不因单点失败中断。

## 写文章

往 `src/content/blog/` 新增一个 `.md` 文件（文件名即 slug）：

```markdown
---
title: 文章标题
description: 一句话摘要（列表卡片与 RSS 用）
pubDate: 2026-11-06
tags: [产品动态]
---

正文，支持 Markdown 与 Shiki 代码高亮。
```

小模型专题文章在 frontmatter 中加入 `series: small-models` 和按发布顺序递增的 `seriesOrder`，专题目录自动收录。发布前检查正文和元数据，使用脱敏案例，避免原始对话、内部链接和部署信息。

`draft: true` 的文章不会构建发布。日期按日历日期展示，无时区偏移。

## 本地开发

```bash
npm install
npm run dev       # 开发服务器
npm run build     # 构建到 dist/
npm run preview   # 预览构建产物（含 /easy-suite/ 前缀）
```

## 维护

- 页面上的版本号有 JS 兜底值；页面加载时会从 GitHub API 拉取最新 release 动态刷新，一般无需手工跟进版本。
- 功能或安装方式变化时，同步修改 `src/pages/index.astro` 中对应产品区块。

## 部署

- **主站（EdgeOne Pages）**：推送 `main` 自动构建发布到 `https://hwj123hwj.asia/` 与 `https://www.hwj123hwj.asia/`（免费、国内直连免备案）。构建命令 `PUBLIC_SITE_BASE=/ npm run build`，输出目录 `dist`，Node.js 版本 `24`（见 `.nvmrc`）。
- **镜像（GitHub Pages）**：同一仓库推送 `main` 由 `.github/workflows/deploy.yml` 同步发布到 `https://nightgopher.github.io/easy-suite/`（默认 `base=/easy-suite`）。

全站 canonical / og:url / sitemap / RSS 始终指向主站 `https://hwj123hwj.asia`，避免双站重复收录。
