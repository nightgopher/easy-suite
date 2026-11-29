// linuxdo-digest 采集脚本 — 采集 linux.do 最近活跃主题并输出 JSON
// 运行方式: ego-browser nodejs < /path/to/collect.mjs
// 说明: 脚本不读取环境变量；如需调整参数，改下面 CONFIG 里的值。
// 只读脚本：只发 GET 类请求（列表/正文 JSON），不发帖、不回帖、不点赞。
// 网络请求走 page.fetch（每次独立超时+重试），evaluate 只做轻量 DOM 清洗，
// 避免单次慢请求触发 15s evaluate 超时导致整体失败。

const CONFIG = {
  SPACE_NAME: "linuxdo-digest 采集", // 任务空间名，同名空间会被复用
  LATEST_PAGES: 4,             // 拉取 /latest.json 页数（每页约 30 条，按最近活动排序）
  HOURS_WINDOW: 24,            // “今天”= 最近 N 小时内有动静（bumped_at）的主题
  INCLUDE_TOP_WEEKLY: true,    // 额外并入 /top.json?period=weekly 热帖（可能是旧帖，带 weekly 标记）
  MAX_ACTIVE_OUT: 90,          // 窗口内主题最多输出条数（按活动时间取最新的）
  WEEKLY_EXTRA_MAX: 15,        // 周榜补充条目上限
  MAX_DETAIL: 16,              // 深读（拉正文/热评）的主题数上限
  DETAIL_LIKE_MIN: 3,          // 无需关键词命中的深读门槛：点赞数
  DETAIL_VIEW_MIN: 300,        // 同上：浏览数
  DETAIL_KEYWORDS: [           // 标题或标签命中即优先深读（小写匹配）
    "agent", "mcp", "llm", "claude", "gpt", " ai ", "ai_", "模型", "开源", "vps", "白嫖", "羊毛",
    "免费", "额度", "自建", "自托管", "nas", "docker", "k8s", "homelab", "tailscale",
    "golang", "rust", "go 语言", "独立开发", "出海", "副业", "搞钱", "变现", "接单", "solo",
  ],
  TEXT_LIMIT: 1200,            // 首帖正文截断长度（字符）
  REPLY_LIMIT: 300,            // 热评截断长度
  DETAIL_ONLY_IDS: [],         // 二次深读模式：复制脚本到 /tmp 填入 topic id，只深读这些主题
  REQ_TIMEOUT_MS: 12000,       // 单个请求超时
  REQ_RETRIES: 2,              // 单个请求重试次数
  FETCH_GAP_MS: 250,           // 两次请求间隔，控制请求密度
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const task = await taskSpace(CONFIG.SPACE_NAME);
const page = task.page("p1");
await page.goto("https://linux.do/", { timeout: 60000 });
await page.waitForLoadState();

// Cloudflare 人机验证页：等待 + 重载一次，仍过不去就如实输出
for (let i = 0; i < 2; i++) {
  const probe = await page.evaluate(() => ({
    title: document.title || "",
    text: (document.body?.innerText || "").slice(0, 400),
  }));
  if (!/just a moment|请稍候|请稍后|attention required|cf-chl|verify you are/i.test(probe.title + " " + probe.text)) break;
  if (i === 0) {
    await page.waitForTimeout(6000);
    await page.reload({ timeout: 60000 });
    await page.waitForLoadState();
  } else {
    console.log(JSON.stringify({ status: "challenge", spaceId: task.spaceId, title: probe.title }, null, 1));
    await task.handOff();
    process.exit(0);
  }
}

// 带超时与重试的同源 GET（复用页面 Cookie；body 为文本，Node 侧 JSON.parse）
async function getJSON(path) {
  for (let attempt = 0; attempt <= CONFIG.REQ_RETRIES; attempt++) {
    try {
      const r = await page.fetch(path, {
        headers: { Accept: "application/json" },
        timeout: CONFIG.REQ_TIMEOUT_MS,
      });
      if (r.ok && r.body) return JSON.parse(r.body);
      if (r.status >= 400 && r.status < 500 && r.status !== 429) return null; // 明确的客户端错误不重试
    } catch { /* 超时/网络错误，等待后重试 */ }
    await sleep(2000);
  }
  return null;
}

// 登录检测：/session/current.json 优先，DOM 兜底
const session = await page.evaluate(async () => {
  try {
    const r = await fetch("/session/current.json", { headers: { Accept: "application/json" } });
    if (r.ok) {
      const d = await r.json();
      return { loggedIn: true, username: d?.current_user?.username || null };
    }
    const dom = !!document.querySelector("#current-user, .header-dropdown-toggle.current-user");
    return { loggedIn: dom, via: "dom", status: r.status };
  } catch (e) {
    return { loggedIn: false, error: String(e) };
  }
});

if (!session.loggedIn) {
  console.log(JSON.stringify({ status: "need_login", spaceId: task.spaceId, probe: session }, null, 1));
  await task.handOff();
  // 脚本到此结束；SKILL.md 会指导模型在用户登录后 takeOverTaskSpace 重跑采集
} else {
  await harvest(session.username);
}

async function harvest(username) {
  // ---- 第一步：列表 + 分类表 ----
  const topics = new Map();
  const users = {};
  const absorb = (d) => {
    if (!d) return false;
    for (const u of d.users || []) users[u.id] = { username: u.username };
    for (const t of d.topic_list?.topics || []) topics.set(t.id, t);
    return true;
  };
  for (let p = 0; p < CONFIG.LATEST_PAGES; p++) {
    const ok = absorb(await getJSON(`/latest.json?no_definitions=true&page=${p}`));
    if (!ok) break;
    await sleep(CONFIG.FETCH_GAP_MS);
  }
  if (CONFIG.INCLUDE_TOP_WEEKLY) {
    absorb(await getJSON("/top.json?period=weekly"));
    await sleep(CONFIG.FETCH_GAP_MS);
  }
  const cats = await getJSON("/categories.json");
  const categories = {};
  if (cats?.category_list?.categories) {
    for (const c of cats.category_list.categories) categories[c.id] = c.name;
  }

  const userById = new Map(Object.entries(users).map(([id, u]) => [Number(id), u.username]));
  const catById = new Map(Object.entries(categories).map(([id, name]) => [Number(id), name]));

  const mapTopic = (t, source) => {
    const posters = (t.posters || []).map((p) => userById.get(p.user_id)).filter(Boolean);
    const op = posters[0] || null;
    const last = posters.length > 1 ? posters[posters.length - 1] : null;
    return {
      id: t.id,
      title: t.title,
      permalink: `https://linux.do/t/${t.slug || "topic"}/${t.id}`,
      category: catById.get(t.category_id) || `category-${t.category_id}`,
      tags: (t.tags || []).map((x) => (typeof x === "string" ? x : x?.name || "")).filter(Boolean),
      createdAt: t.created_at,
      bumpedAt: t.bumped_at || t.last_posted_at || t.created_at,
      ageDays: Math.round((Date.now() - Date.parse(t.created_at)) / 86400000),
      postsCount: t.posts_count ?? null,
      likeCount: t.like_count ?? null,
      views: t.views ?? null,
      posters: [...new Set([op, last].filter(Boolean))],
      weekly: source === "top-weekly",
    };
  };

  const cutoff = Date.now() - CONFIG.HOURS_WINDOW * 3600 * 1000;
  const active = [], weeklyExtra = [];
  for (const t of topics.values()) {
    if (t.pinned || t.pinned_globally || t.unlisted) continue; // 置顶公告/版规不进日报
    const m = mapTopic(t, t.bumped_at && Date.parse(t.bumped_at) >= cutoff ? "latest" : "top-weekly");
    if (m.weekly) weeklyExtra.push(m);
    else active.push(m);
  }
  active.sort((a, b) => Date.parse(b.bumpedAt) - Date.parse(a.bumpedAt));
  const activeOut = active.slice(0, CONFIG.MAX_ACTIVE_OUT);
  weeklyExtra.sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0));
  const weeklyOut = weeklyExtra.slice(0, CONFIG.WEEKLY_EXTRA_MAX);

  // ---- 第二步：挑选深读对象并拉正文 ----
  let detailTargets;
  if (CONFIG.DETAIL_ONLY_IDS.length) {
    detailTargets = [...activeOut, ...weeklyOut].filter((t) => CONFIG.DETAIL_ONLY_IDS.includes(t.id));
  } else {
    const pool = [...activeOut, ...weeklyOut]; // 窗口内 + 周榜全池统一打分
    detailTargets = pool
      .map((t) => {
        const hay = (t.title + " " + t.tags.join(" ")).toLowerCase();
        const kwHit = CONFIG.DETAIL_KEYWORDS.some((k) => hay.includes(k));
        const statHit = (t.likeCount || 0) >= CONFIG.DETAIL_LIKE_MIN || (t.views || 0) >= CONFIG.DETAIL_VIEW_MIN;
        return { t, score: (kwHit ? 2 : 0) + (statHit ? 1 : 0) + Math.min((t.likeCount || 0) / 20, 2) };
      })
      .filter((x) => x.score >= 1)
      .sort((a, b) => b.score - a.score || (b.t.likeCount || 0) - (a.t.likeCount || 0))
      .slice(0, CONFIG.MAX_DETAIL)
      .map((x) => x.t.id);
  }

  const details = {};
  const toStrip = []; // { key, html } — 攒一批后用一次轻量 evaluate 统一清洗
  const meta = {};    // id -> { firstPoster, replies: [{user, likes, key}] }
  for (const id of detailTargets) {
    const d = await getJSON(`/t/${id}.json`);
    if (!d) { details[id] = null; continue; }
    const posts = (d.post_stream?.posts || []).filter((p) => !p.hidden && !p.deleted_at && !p.user_deleted);
    const first = posts.find((p) => p.post_number === 1) || posts[0];
    const replies = posts
      .filter((p) => p.post_number !== 1)
      .sort((a, b) => (b.like_count || 0) - (a.like_count || 0))
      .slice(0, 2);
    meta[id] = {
      firstPoster: first?.username || null,
      replies: replies.map((p, i) => ({ user: p.username, likes: p.like_count || 0, key: `${id}:r${i}` })),
    };
    toStrip.push({ key: `${id}:first`, html: first?.cooked || "" });
    replies.forEach((p, i) => toStrip.push({ key: `${id}:r${i}`, html: p.cooked || "" }));
    await sleep(CONFIG.FETCH_GAP_MS);
  }

  if (toStrip.length) {
    const stripped = await page.evaluate((items) => {
      const strip = (html) => {
        try {
          return new DOMParser().parseFromString(html || "", "text/html").body.textContent.replace(/\s+/g, " ").trim();
        } catch { return (html || "").replace(/<[^>]+>/g, " "); }
      };
      return Object.fromEntries(items.map((it) => [it.key, strip(it.html)]));
    }, toStrip);
    for (const id of detailTargets) {
      const m = meta[id];
      if (!m) continue;
      details[id] = {
        excerpt: (stripped[`${id}:first`] || "").slice(0, CONFIG.TEXT_LIMIT),
        firstPoster: m.firstPoster,
        topReplies: m.replies
          .map((r) => ({ user: r.user, likes: r.likes, text: (stripped[r.key] || "").slice(0, CONFIG.REPLY_LIMIT) }))
          .filter((r) => r.text),
      };
    }
  }

  for (const t of [...activeOut, ...weeklyOut]) {
    if (details[t.id]) Object.assign(t, details[t.id]);
  }

  console.log(JSON.stringify({
    status: "ok",
    spaceId: task.spaceId,
    username,
    hoursWindow: CONFIG.HOURS_WINDOW,
    scannedCount: topics.size,
    activeCount: active.length,
    activeTruncated: active.length > activeOut.length,
    detailCount: detailTargets.filter((id) => details[id]).length,
    categories,
    topics: activeOut,
    weeklyExtra: weeklyOut,
  }, null, 1));
}
