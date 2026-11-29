---
name: linuxdo-digest
description: 刷用户的 linux.do 并生成定制化中文日报。通过 ego-browser 打开用户已登录的 linux.do，采集最近 24 小时活跃主题（高价值帖自动深读正文和热评），按用户兴趣画像（羊毛白嫖、开源自托管、副业搞钱、AI 实践）过滤水帖、分类排序，在对话中输出「L 日报」。当用户说"刷一下L"、"刷L"、"刷L总结"、"L站日报"、"看看linux.do"、"linux.do今天有什么"、"linuxdo-digest"，或想了解 linux.do 论坛的最新热帖、羊毛资源、独立开发讨论时，务必使用本技能。用户提到"L站"、"论坛日报"且上下文与 linux.do 相关时也应使用。
tags:
  - Social
  - Summary
  - Crawler
  - Knowledge
displayName: L 日报
aliases:
  - L站日报
  - 刷L
  - 刷L总结
  - linux.do日报
  - linuxdo日报
scenarios:
  - 用户想了解今天 linux.do 上有什么值得看的内容
  - 用户说"刷一下L"、"L站日报"、"刷L总结"
  - 用户想了解 linux.do 最新的羊毛资源和热帖
version: 1.0.0
---

# linuxdo-digest — 定制化刷 L 站日报

为用户采集其 linux.do（L 站，Discourse 论坛）最近 24 小时活跃主题，产出一份按个人兴趣
筛选排序的中文日报。核心价值在于**过滤水帖、按画像排序、给出点评**，而不是罗列帖子。

## 红线：只读不写

本技能**只采集和总结，绝不在 linux.do 做任何写操作**——不发帖、不回帖、不点赞、不投票、
不提交任何 AI 起草的内容。站方明确禁止 AI 生成内容投稿，违规会导致账号被封；自动化刷
阅读量/信任等级同样违反站规且有封号风险，不要把本技能用于这些目的。采集脚本只发列表和
正文的 JSON 读取请求，且限制了页数与请求间隔，保持在这个量级即可，不要手工批量翻页扩大。

## 流程

### 1. 采集

运行打包好的采集脚本（通过 stdin 传入，ego-browser 不支持直接执行脚本文件）。
`<skill-dir>` 是本 SKILL.md 所在目录（调用技能时系统会给出 base directory）：

```bash
ego-browser nodejs < <skill-dir>/scripts/collect.mjs 2>&1 | tee /tmp/linuxdo-digest-collect.json
```

JSON 结果在 stdout/stderr 混合输出里（用上面的 tee 落一份到 /tmp/linuxdo-digest-collect.json 便于解析）。
脚本会：打开 linux.do → 过 Cloudflare 检查页 → 检测登录 → 拉 `/latest.json` 前 4 页 +
`/top.json` 周榜 + `/categories.json` 分类表 → 按互动数据和关键词挑 ≤16 条深读 `/t/<id>.json`
（首帖正文 + 最热 2 条回复）→ 输出 JSON（`status`、`topics[]`（24h 内活跃主题，深读的带
`excerpt`/`topReplies`）、`weeklyExtra[]`（周榜补充）、`categories` 映射、`scannedCount` 等）。
网络请求走 `page.fetch`（单请求独立超时+重试），整体失败时通常是网络抖动，直接重跑一次即可。

- `status == "need_login"`：脚本已 `handOff()`。告诉用户在浏览器里登录 linux.do，等用户
  确认后 `takeOverTaskSpace(<输出的 spaceId>)` 接管，再跑一次采集脚本。
- `status == "challenge"`：Cloudflare 人机验证没过，同样已 `handOff()`，请用户手动过验证。
- `activeCount` 很低（< 10）：可能是刚抓取过或加载受限，可把脚本复制到临时目录、调大
  `CONFIG.LATEST_PAGES` 或 `HOURS_WINDOW` 再跑一次；仍失败就如实告知，不要编造。
- `weeklyExtra` 是周榜热帖（可能是老帖），只作补充参考，不占主列表。
- 采集完成后不要急着 `finish()`，日报输出确认无误再收尾（见第 4 步）。

### 2. 读画像

读 `references/profile.md`。它定义了主题权重、过滤规则和排序原则，是筛选的唯一依据。
用户提出新的偏好时（"以后这类别推"），更新该文件并在「画像维护日志」记录一行。
板块与日报栏目的对应关系看 profile.md 的「参考板块映射」，但以每次采集输出里的
`categories` 实时映射为准。

### 3. 筛选与撰写

- 按 profile.md 过滤规则丢弃水帖/交易帖/新人帖/软文，只在末尾速记里报各类丢弃数量。
- **跨天去重**：筛选前读 `references/seen.json`（已进过日报的 topic id → 首见日期，键格式
  `ld-<id>`）。已见过的帖子直接跳过，**除非有实质新进展**才可再次提及（一句话"跟进了"，
  如 OP 更新了后续、羊毛政策变了）；纯复读不收。写不出这层的重复内容宁可让当日板块变短。
- 未深读的帖子只有标题和互动数据：标题不足以判断价值、又想收录的，可二次深读——把脚本
  复制到临时目录，`CONFIG.DETAIL_ONLY_IDS` 填入 topic id 再跑一次，然后继续。
- 按画像给帖子分组、排序；同一事件的多个帖子合并为一条。
- 每条写法：**[标题式概括](permalink)** — 分类 · @user：一句话内容 + 简短点评。
  点评从用户视角出发（对用户在做项目的借鉴、羊毛怎么薅、副业可复制性），不要复述原文；
  深读帖子可引用热评里的关键信息。
- 互动数据（likes/views）仅作热度和排序参考，不照抄进正文。
- 筛选时同步判定「可行动性」：能写出「具体项目 + 具体动作」借鉴点的条目才保留，写不出的
  按 profile.md 点评红线直接丢弃。可行动条目追加登记进同目录 `backlog.md`
  （编号/日期/条目链接/关联项目/建议动作/状态=open），并在日报「🔧 可行动项」列出；
  **登记前必须通读 backlog 既有 open 条目查重**：同一活动/项目已有条目的，更新旧行
  （日期与进展备注）而非新增。

backlog 模板（首次创建 `backlog.md` 时写入表头即可）：

```markdown
# L 日报可行动项 backlog

> linuxdo-digest 产出日报时登记（状态=open），跟进后销项（done/dropped + 一行结论）。
> 跟进方式：对 agent 说「跟进 L #N」或直接给帖子链接。

| # | 日期 | 条目 | 关联 | 建议动作 | 状态 |
|---|------|------|------|----------|------|
```

### 4. 输出与收尾

使用下面的模板（板块无内容就整块删掉；全文控制在 ~60 行内，宁缺毋滥）：

```markdown
# L 日报 · YYYY-MM-DD（HH:MM 更新，采集 N 条活跃 / 深读 M 条）

## 🎯 今日必读
- **[概括](链接)** — 分类 · @user：内容一句话。👉 点评：为什么值得你看。

## 🐑 羊毛 / 白嫖资源
## 🧩 开源项目 / 自托管
## 💰 副业 / 搞钱 pipeline
## 🤖 AI / Agent 实践
## 🛠 开发调优 / 疑难杂症
## 🌏 前沿快讯
- 一行一条，标题级信息

## 🔧 可行动项
- [条目概括] → 关联项目：建议动作一句话（已记入 backlog #N）

## 📊 板块速记
- 今日各板块热度一句话 + 过滤统计（水帖/交易帖/新人帖/软文各丢弃多少）
```

**日报输出确认无误后**，把本次入选帖子的 id 追加进 `references/seen.json`
（键 = `ld-<topicId>`，值 = 当日日期），同时清理超过 14 天的旧记录防止膨胀。
然后如本次浏览器任务仍在你的控制中，运行：

```bash
ego-browser nodejs -e 'const task = await taskSpace(<spaceId>); await task.finish({ keep: [] });'
```

## 依赖

- `ego-browser` CLI（若不可用，先读 ego-browser 技能的安装说明，不要静默降级为 WebFetch——
  linux.do 有 Cloudflare 防护且未登录看不到全部板块，直接抓取拿不到完整内容）。
- 用户在 Ego Lite 浏览器里保持 linux.do 登录态（首次运行时如未登录会引导）。
