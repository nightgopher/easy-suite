import { optedOut } from '../../src/lib/analytics-preference';

/**
 * Easy Suite 分发层（dl 网关）
 *
 * 职责：分发契约的单一入口。客户端与官网只认 dl 域名，后端载体（Cloudflare →
 * EdgeOne → 自建）可整体替换而不影响契约。
 *
 * 路由：
 *   /dl/<repo>/install.sh                     安装脚本代理（带缓存）
 *   /dl/<repo>/latest/<asset>                 最新版资产 302（latest 解析有 1h 缓存）
 *   /dl/<repo>/<tag>/<asset>                  指定版本资产 302
 *   /upd/<repo>/<manifest>.json               更新清单代理 + 心跳（客户端可带 ?v=&os=&arch=）
 *   /feedback                                 POST 官网反馈表单收单（KV 存储 + 飞书推送）；GET 302 反馈页
 *   /healthz                                  健康检查
 *   /                                         302 到官网
 *
 * 分流：中国大陆 IP 且资产在 Gitee 镜像清单内且为 latest → Gitee；其余 → GitHub。
 * Gitee 镜像只保留近期版本，非 latest 一律走 GitHub，避免命中已裁剪的旧镜像。
 *
 * 统计：每次命中写一条 Analytics Engine 数据点。只存当日哈希去重的 IP 摘要，
 * 不落原始 IP；统计任何一步失败都不影响主流程。
 */

export interface Env {
  /** Analytics Engine 绑定；本地 dev 或绑定缺失时自动跳过统计 */
  AE?: AnalyticsEngineDataset;
  /** 官网主入口，根路径 302 目标 */
  SITE_ORIGIN: string;
  /** AE SQL API 的读取 token（secret），/stats 看板查询用；缺失时看板降级为不可用提示 */
  AE_QUERY_TOKEN?: string;
  /** AE 所在账号 id（secret 或 var），/stats 查询用 */
  AE_ACCOUNT_ID?: string;
  /** 反馈存储（KV）；绑定缺失时跳过存储与限频，仅尝试 webhook */
  FEEDBACK_KV?: KVNamespace;
  /** 飞书群自定义机器人 webhook（secret）；缺失时只存不推 */
  FEISHU_WEBHOOK_URL?: string;
  /** 私有技能浏览页凭据（secret）；/my-skills 全系路由的门禁，缺失时一律 404 */
  PRIVATE_SKILLS_KEY?: string;
}

interface Target {
  /** GitHub owner/repo */
  github: string;
  /** Gitee owner/repo，空串表示无镜像 */
  gitee: string;
  /** Gitee 镜像包含的资产名（与 scripts/gitee_mirror.py 的 ASSETS 对齐） */
  mirrorAssets: ReadonlySet<string>;
}

const TARGETS: Record<string, Target> = {
  easyagent: {
    github: 'nightgopher/easyagent',
    gitee: 'weijian-huang/easyagent',
    mirrorAssets: new Set([
      'release.json',
      'checksums.txt',
      'easyagent-android.apk',
      'easyagent-native-darwin-arm64.dmg',
      'easyagent-darwin-amd64',
      'easyagent-darwin-arm64',
      'easyagent-linux-amd64',
      'easyagent-linux-arm64',
      'easyagent-bridge-darwin-amd64',
      'easyagent-bridge-darwin-arm64',
      'easyagent-bridge-linux-amd64',
      'easyagent-bridge-linux-arm64',
    ]),
  },
  easygateway: { github: 'nightgopher/easygateway', gitee: '', mirrorAssets: new Set() },
  easyfleet: { github: 'nightgopher/easyfleet', gitee: '', mirrorAssets: new Set() },
};

const LATEST_TTL = 3600; // latest tag 解析缓存
const MANIFEST_TTL = 600; // 更新清单回源缓存
const INSTALL_TTL = 300; // 安装脚本回源缓存

/** 走 dl 路由但不算"安装包下载"的资产：更新清单与校验和（安装脚本内部步骤） */
const META_ASSETS = new Set(['release.json', 'checksums.txt']);

const ASSET_RE = /^[\w][\w.{}@+-]*$/; // 资产/清单名白名单
const TAG_RE = /^v[\w.+-]+$/; // v 开头的 tag（含预发布）
const REPO_RE = /^[\w-]+$/;

interface HitFields {
  route: 'dl' | 'upd' | 'install' | 'skill';
  repo: string;
  tag: string;
  asset: string;
  channel: string;
  country: string;
  clientVersion?: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // WHATWG URL 会把 path 中的 {} 等字符百分号编码（如 %7Bv%7D），匹配前先还原
    let path: string;
    try {
      path = decodeURIComponent(url.pathname).replace(/\/+$/, '');
    } catch {
      path = url.pathname.replace(/\/+$/, '');
    }
    try {
      if (path === '' || path === '/') return redirect(env.SITE_ORIGIN || 'https://hwj123hwj.asia');
      if (path === '/healthz') return text('ok');

      // 官网反馈表单：POST 收单（存 KV + 推飞书），GET 302 回反馈页。
      // 跨域来源只放行主站/ www（表单从官网提交到 dl 域名）。
      if (path === '/feedback') {
        if (request.method === 'POST') return submitFeedback(request, env, ctx);
        if (request.method === 'OPTIONS') return feedbackPreflight(request, env);
        return redirect(`${(env.SITE_ORIGIN || 'https://hwj123hwj.asia').replace(/\/+$/, '')}/feedback/`);
      }

      let m: RegExpMatchArray | null;

      if ((m = path.match(/^\/dl\/([^/]+)\/install\.sh$/)) && REPO_RE.test(m[1])) {
        return serveInstall(request, env, m[1], url);
      }
      if ((m = path.match(/^\/dl\/([^/]+)\/latest\/([^/]+)$/)) && REPO_RE.test(m[1]) && ASSET_RE.test(m[2])) {
        return serveDl(request, env, ctx, m[1], 'latest', m[2], url);
      }
      if ((m = path.match(/^\/dl\/([^/]+)\/(v[\w.+-]+)\/([^/]+)$/)) && REPO_RE.test(m[1]) && ASSET_RE.test(m[3])) {
        return serveDl(request, env, ctx, m[1], m[2], m[3], url);
      }
      if ((m = path.match(/^\/upd\/([^/]+)\/([^/]+\.json)$/)) && REPO_RE.test(m[1]) && ASSET_RE.test(m[2])) {
        return serveUpd(request, env, m[1], m[2], url);
      }
      // 技能市场安装意图埋点（2027-01-02 起）：官网复制安装命令时 sendBeacon 上报。
      // GET/POST 均接受；独立 route=skill 口径，不与下载/心跳混算。
      if ((m = path.match(/^\/skill-install\/([\w][\w.-]{0,63})$/))) {
        return serveSkillInstall(request, env, m[1], url);
      }
      // 私有技能浏览（2027-01-02 起）：凭据 = PRIVATE_SKILLS_KEY，个人 token。
      // 全部路由在无凭据/无 KV 时统一 404，避免暴露入口存在。
      if (path === '/my-skills') return serveMySkills(request, env, url);
      if (path === '/my-skills/manifest.json') return serveMySkillsManifest(request, env);
      if (path === '/my-skills/manifest') {
        if (request.method === 'POST') return putMySkillsManifest(request, env);
        if (request.method === 'OPTIONS') return pskillsPreflight(request);
        return json({ error: 'method not allowed' }, 405);
      }
      // 看板统一托管在官网主站（https://hwj123hwj.asia/stats/）；dl 只保留 JSON 数据源。
      // 旧收藏 /stats 302 过去，浏览器地址栏从此只有官网一个入口。
      if (path === '/stats') return redirect(`${(env.SITE_ORIGIN || 'https://hwj123hwj.asia').replace(/\/+$/, '')}/stats/`);
      if (path === '/stats.json') return serveStatsJson(env);
      return json({ error: 'not found' }, 404);
    } catch (error) {
      return json({ error: 'internal', detail: String(error).slice(0, 200) }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

/** /dl/<repo>[/{latest|tag}]/<asset>：解析目标并 302 */
async function serveDl(request: Request, env: Env, ctx: ExecutionContext, repo: string, tagRef: string, assetRaw: string, url: URL): Promise<Response> {
  const target = TARGETS[repo];
  if (!target) return json({ error: 'unknown repo' }, 404);
  const channel = sanitizeChannel(url.searchParams.get('ch'));
  const country = requestCountry(request);

  let tag = tagRef;
  if (tagRef === 'latest') {
    const resolved = await latestTag(ctx, repo);
    // 解析失败时优雅降级：跳 GitHub 最新版页面，用户仍能找到资产
    if (!resolved) return redirect(`https://github.com/${target.github}/releases/latest`);
    tag = resolved;
  }

  const asset = assetRaw.replace('{v}', tag.replace(/^v/, ''));
  // Gitee 只对 latest + 镜像清单内资产生效；旧版本可能已被镜像裁剪
  const useGitee = Boolean(target.gitee) && country === 'CN' && target.mirrorAssets.has(assetRaw);
  const targetUrl = useGitee
    ? `https://gitee.com/${target.gitee}/releases/download/${tag}/${asset}`
    : `https://github.com/${target.github}/releases/download/${tag}/${asset}`;

  await record(env, request, { route: 'dl', repo, tag, asset, channel, country });
  return redirect(targetUrl);
}

/** /upd/<repo>/<manifest>.json：代理最新版清单并记心跳 */
async function serveUpd(request: Request, env: Env, repo: string, manifest: string, url: URL): Promise<Response> {
  const target = TARGETS[repo];
  if (!target) return json({ error: 'unknown repo' }, 404);

  const upstream = `https://github.com/${target.github}/releases/latest/download/${manifest}`;
  const response = await fetch(upstream, { cf: { cacheTtl: MANIFEST_TTL, cacheEverything: true } });
  if (!response.ok) return json({ error: 'manifest unavailable', status: response.status }, 502);

  const body = await response.text();
  // 清单里的 version 是"最新版本"，客户端自身版本走 ?v= 上报（PR-3 起携带）
  let latestVersion = 'unknown';
  try {
    latestVersion = String(JSON.parse(body)?.version ?? 'unknown');
  } catch {
    // 清单格式变化时仍照常回源响应，绝不因统计破坏更新链路
  }
  await record(env, request, {
    route: 'upd',
    repo,
    tag: latestVersion,
    asset: manifest,
    channel: 'heartbeat',
    country: requestCountry(request),
    clientVersion: url.searchParams.get('v') ?? '',
  });
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${MANIFEST_TTL / 2}`,
    },
  });
}

/** /dl/<repo>/install.sh：安装脚本代理 */
async function serveInstall(request: Request, env: Env, repo: string, url: URL): Promise<Response> {
  const target = TARGETS[repo];
  if (!target) return json({ error: 'unknown repo' }, 404);
  const response = await fetch(`https://raw.githubusercontent.com/${target.github}/main/scripts/install.sh`, {
    cf: { cacheTtl: INSTALL_TTL, cacheEverything: true },
  });
  if (!response.ok) return json({ error: 'install script unavailable', status: response.status }, 502);
  await record(env, request, {
    route: 'install',
    repo,
    tag: 'main',
    asset: 'install.sh',
    channel: sanitizeChannel(url.searchParams.get('ch')),
    country: requestCountry(request),
  });
  return new Response(response.body, {
    status: 200,
    headers: {
      'content-type': 'text/x-shellscript; charset=utf-8',
      'cache-control': `public, max-age=${INSTALL_TTL}`,
    },
  });
}

/** /skill-install/<id>：技能市场安装意图信标。route=skill 独立口径；204 无正文。 */
async function serveSkillInstall(request: Request, env: Env, skillId: string, url: URL): Promise<Response> {
  await record(env, request, {
    route: 'skill',
    repo: 'easy-suite',
    tag: 'main',
    asset: skillId,
    channel: sanitizeChannel(url.searchParams.get('ch')) || 'site',
    country: requestCountry(request),
  });
  return new Response(null, { status: 204 });
}

/* ── /my-skills：私有技能浏览（2027-01-02 起）──────────────────────────
 * 凭据 = secret PRIVATE_SKILLS_KEY（个人 token），query ?key= 或 Bearer 均可。
 * manifest 存 FEEDBACK_KV（复用绑定，键 pskills:manifest），由 POST 上传更新。
 * 无凭据/无 KV/无数据一律 404：不暴露入口存在，也不区分哪一环缺失。 */

const PSKILLS_KV_KEY = 'pskills:manifest';
const PSKILLS_MAX_BYTES = 65536;
/** 会话 Cookie：值 = 个人 token 本体（HttpOnly，站点 JS 不可读），轮换 key 即全体失效 */
const PSKILLS_COOKIE = '__Secure-hwj_pskills_key';
const PSKILLS_COOKIE_MAX_AGE = 31536000; // 1 年

interface PSkillEntry {
  id: string;
  name?: string;
  displayName?: string;
  description?: string;
  detailedDescription?: string;
  emoji?: string;
  tags?: string[];
  scenarios?: string[];
  installCommand?: string;
  githubUrl?: string;
  lastUpdated?: string;
  author?: string;
}

interface PSkillsManifest {
  updatedAt?: string;
  skills: PSkillEntry[];
}

type PSkillsAuthSource = 'query' | 'bearer' | 'cookie' | null;

/** GET 类路由：query/Bearer/Cookie 均可；写路由（POST manifest）仅 header，不吃 Cookie（防 CSRF） */
async function pskillsAuthorized(request: Request, env: Env, url: URL, allowCookie = false): Promise<PSkillsAuthSource> {
  const expected = (env.PRIVATE_SKILLS_KEY ?? '').trim();
  if (!expected) return null;
  const header = request.headers.get('Authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    const presented = header.slice(7).trim();
    if (presented && (await sha256Hex(presented)) === (await sha256Hex(expected))) return 'bearer';
  }
  const key = (url.searchParams.get('key') ?? '').trim();
  if (key && (await sha256Hex(key)) === (await sha256Hex(expected))) return 'query';
  if (allowCookie) {
    const match = request.headers.get('Cookie')?.match(new RegExp('(?:^|;\\s*)' + PSKILLS_COOKIE + '=([^;]+)'));
    const cookieToken = match?.[1]?.trim() ?? '';
    if (cookieToken && (await sha256Hex(cookieToken)) === (await sha256Hex(expected))) return 'cookie';
  }
  return null;
}

function pskillsSessionCookie(token: string): string {
  return `${PSKILLS_COOKIE}=${token}; Max-Age=${PSKILLS_COOKIE_MAX_AGE}; Secure; HttpOnly; Path=/; Domain=hwj123hwj.asia`;
}

async function readPSkillsManifest(env: Env): Promise<PSkillsManifest | null> {
  if (!env.FEEDBACK_KV) return null;
  const raw = await env.FEEDBACK_KV.get(PSKILLS_KV_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PSkillsManifest;
    return Array.isArray(parsed.skills) ? parsed : null;
  } catch {
    return null;
  }
}

function pskillsPreflight(request: Request): Response {
  const origin = request.headers.get('Origin') ?? '';
  if (!/^https:\/\/(hwj123hwj\.asia|www\.hwj123hwj\.asia|nightgopher\.github\.io)$/.test(origin)) {
    return new Response(null, { status: 204 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, GET, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-max-age': '600',
    },
  });
}

function pskillsHtmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function serveMySkillsForbidden(): Response {
  return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

async function serveMySkills(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = await pskillsAuthorized(request, env, url, true);
  if (!auth) return serveMySkillsForbidden();
  const manifest = await readPSkillsManifest(env);
  if (!manifest) return serveMySkillsForbidden();
  const headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
  // 仅在显式凭据（query/Bearer）首次通过时种会话 Cookie；Cookie 命中时不重发
  if (auth !== 'cookie') {
    const token = auth === 'query' ? (url.searchParams.get('key') ?? '').trim() : (request.headers.get('Authorization') ?? '').slice(7).trim();
    headers['set-cookie'] = pskillsSessionCookie(token);
  }
  const cards = manifest.skills.map((entry) => {
    const emoji = pskillsHtmlEscape(String(entry.emoji || '📦'));
    const title = pskillsHtmlEscape(String(entry.displayName || entry.name || entry.id));
    const detail = pskillsHtmlEscape(String(entry.detailedDescription || entry.description || ''));
    const scenarios = (entry.scenarios ?? []).slice(0, 3).map((s) => '<li>' + pskillsHtmlEscape(String(s)) + '</li>').join('');
    const install = pskillsHtmlEscape(String(entry.installCommand || `npx skills add nightgopher/easy-suite-private --skill ${entry.id}`));
    const updated = pskillsHtmlEscape(String(entry.lastUpdated || ''));
    return '<article class="pcard"><h2>' + emoji + ' ' + title + '</h2>'
      + '<p class="pid">id: ' + pskillsHtmlEscape(entry.id) + (entry.author ? ' · ' + pskillsHtmlEscape(String(entry.author)) : '') + (updated ? ' · 更新 ' + updated : '') + '</p>'
      + '<p>' + detail + '</p>'
      + (scenarios ? '<ul>' + scenarios + '</ul>' : '')
      + '<div class="codebox"><code>' + install + '</code></div>'
      + '</article>';
  }).join('');
  const updated = pskillsHtmlEscape(String(manifest.updatedAt || ''));
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="robots" content="noindex, nofollow">'
    + '<title>私有技能 · EasySuite</title><style>'
    + 'body{font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:32px 20px;background:#faf9f7;color:#1c1917;line-height:1.65}'
    + 'h1{font-size:1.6em}.pid{color:#78716c;font-size:.85em;font-family:ui-monospace,monospace}'
    + '.pcard{background:#fff;border:1px solid #e7e5e4;border-radius:12px;padding:18px 20px;margin:16px 0}'
    + '.pcard h2{margin:.1em 0 .4em;font-size:1.15em}'
    + '.codebox{background:#1c1917;color:#e7e5e4;border-radius:8px;padding:10px 14px;font-family:ui-monospace,monospace;font-size:.9em;overflow-x:auto}'
    + 'ul{margin:.4em 0;padding-left:1.2em}.meta{color:#78716c;font-size:.85em}'
    + '</style></head><body>'
    + '<h1>🔒 私有技能</h1>'
    + '<p class="meta">' + String(manifest.skills.length) + ' 个 · 仅本人可见 · 来源 nightgopher/easy-suite-private'
    + (updated ? ' · manifest 更新 ' + updated : '') + '</p>'
    + cards
    + '<p class="meta">安装到任意已登录 gh 的机器；本页地址含个人 key，请勿分享。</p>'
    + '</body></html>';
  return new Response(html, { status: 200, headers });
}

async function serveMySkillsManifest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const auth = await pskillsAuthorized(request, env, url, true);
  if (!auth) return serveMySkillsForbidden();
  const manifest = await readPSkillsManifest(env);
  if (!manifest) return serveMySkillsForbidden();
  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

async function putMySkillsManifest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // 写路由不吃 Cookie（防 CSRF）：仅 Authorization: Bearer 或 ?key 显式凭据
  const auth = await pskillsAuthorized(request, env, url, false);
  if (!auth || auth === 'cookie') return serveMySkillsForbidden();
  if (!env.FEEDBACK_KV) return json({ error: 'manifest storage unavailable' }, 503);
  const raw = await request.text();
  if (raw.length > PSKILLS_MAX_BYTES) return json({ error: 'manifest too large' }, 413);
  let parsed: PSkillsManifest;
  try {
    parsed = JSON.parse(raw) as PSkillsManifest;
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (!Array.isArray(parsed.skills) || parsed.skills.length === 0 || parsed.skills.length > 50) {
    return json({ error: 'skills must be a non-empty array of at most 50 entries' }, 400);
  }
  for (const entry of parsed.skills) {
    if (!entry || !/^[\w][\w.-]{0,63}$/.test(String(entry.id || ''))) {
      return json({ error: 'entry missing valid id' }, 400);
    }
  }
  parsed.updatedAt = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  await env.FEEDBACK_KV.put(PSKILLS_KV_KEY, JSON.stringify(parsed));
  return json({ ok: true, skills: parsed.skills.length, updatedAt: parsed.updatedAt }, 200);
}

/* ── /feedback：官网反馈表单收单（2026-12-04 起）──────────────────────────
 * 无账号提交：蜜罐字段挡机器人 + IP 当日哈希限频挡刷，KV 存原始反馈，
 * 飞书群 webhook 实时推送。存储/推送任何一步失败都不给用户假成功：
 * KV 不可写时返回 503，前端提示改走 GitHub Issue 或交流群。 */

const FEEDBACK_KINDS = new Set(['bug', 'idea', 'other']);
const FEEDBACK_PRODUCTS = new Set(['easyagent', 'easygateway', 'easyfleet', 'site']);
const FEEDBACK_MSG_MIN = 5;
const FEEDBACK_MSG_MAX = 3000;
const FEEDBACK_CONTACT_MAX = 120;
const FEEDBACK_RATE_LIMIT = 5; // 每 IP 每日条数
const FEEDBACK_BODY_MAX = 16 * 1024; // 请求体上限

interface FeedbackEntry {
  kind: string;
  product: string;
  message: string;
  contact: string;
  ipHash: string;
  ua: string;
  country: string;
  at: string;
}

/** 表单跨域：只放行主站与 www（严格相等匹配，不带路径） */
function feedbackAllowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('origin') ?? '';
  const base = (env.SITE_ORIGIN || 'https://hwj123hwj.asia').replace(/\/+$/, '');
  const allowed = [base, base.replace(/^https:\/\//, 'https://www.')];
  return allowed.includes(origin) ? origin : null;
}

function feedbackPreflight(request: Request, env: Env): Response {
  const origin = feedbackAllowedOrigin(request, env);
  if (!origin) return json({ error: 'forbidden' }, 403);
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    },
  });
}

function feedbackJson(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...(origin ? { 'access-control-allow-origin': origin } : {}),
      'cache-control': 'no-store',
    },
  });
}

async function submitFeedback(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const origin = feedbackAllowedOrigin(request, env);
  if (!origin) return json({ error: 'forbidden' }, 403);

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > FEEDBACK_BODY_MAX) return feedbackJson({ error: 'too large' }, 413, origin);

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(await request.text()) as Record<string, unknown>;
  } catch {
    return feedbackJson({ error: 'invalid json' }, 400, origin);
  }

  // 蜜罐：正常用户看不到 website 字段，机器人乱填——假成功直接吞掉
  if (String(payload.website ?? '') !== '') return feedbackJson({ ok: true }, 200, origin);

  const kind = String(payload.kind ?? '');
  const product = String(payload.product ?? '');
  const message = String(payload.message ?? '').trim();
  const contact = String(payload.contact ?? '').trim().slice(0, FEEDBACK_CONTACT_MAX);
  if (!FEEDBACK_KINDS.has(kind) || !FEEDBACK_PRODUCTS.has(product)) {
    return feedbackJson({ error: 'invalid kind or product' }, 400, origin);
  }
  if (message.length < FEEDBACK_MSG_MIN || message.length > FEEDBACK_MSG_MAX) {
    return feedbackJson({ error: 'message length out of range', min: FEEDBACK_MSG_MIN, max: FEEDBACK_MSG_MAX }, 400, origin);
  }

  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const ipHash = ip ? (await sha256Hex(ip + new Date().toISOString().slice(0, 10))).slice(0, 12) : '';
  const entry: FeedbackEntry = {
    kind,
    product,
    message: message.slice(0, FEEDBACK_MSG_MAX),
    contact,
    ipHash,
    ua: (request.headers.get('user-agent') ?? '').slice(0, 128),
    country: requestCountry(request),
    at: new Date().toISOString(),
  };

  if (!env.FEEDBACK_KV) return feedbackJson({ error: 'storage unavailable' }, 503, origin);

  // 限频：key 含当日日期，TTL 兜底过期；读写竞态最多放多几条，不追求精确
  const rlKey = `rl:${ipHash}:${entry.at.slice(0, 10)}`;
  try {
    const current = Number((await env.FEEDBACK_KV.get(rlKey)) ?? '0');
    if (current >= FEEDBACK_RATE_LIMIT) {
      return feedbackJson({ error: 'rate limited' }, 429, origin);
    }
    await env.FEEDBACK_KV.put(rlKey, String(current + 1), { expirationTtl: 90000 });
  } catch {
    // 限频失败不拦截正常反馈，继续走存储
  }

  const fbKey = `fb:${entry.at.replace(/[:.]/g, '-')}:${crypto.randomUUID().slice(0, 8)}`;
  try {
    await env.FEEDBACK_KV.put(fbKey, JSON.stringify(entry));
  } catch {
    return feedbackJson({ error: 'storage failed' }, 503, origin);
  }

  // 推送失败不影响收单回执；飞书 webhook 未配置时只存不推
  if (env.FEISHU_WEBHOOK_URL) ctx.waitUntil(notifyFeishu(env.FEISHU_WEBHOOK_URL, entry));

  return feedbackJson({ ok: true }, 200, origin);
}

const KIND_LABELS: Record<string, string> = { bug: '问题', idea: '建议', other: '其他' };
const PRODUCT_LABELS: Record<string, string> = { easyagent: 'EasyAgent', easygateway: 'EasyGateway', site: '官网/技能广场' };

/** 飞书自定义机器人文本消息；失败静默（反馈已落 KV，不丢） */
async function notifyFeishu(webhookUrl: string, entry: FeedbackEntry): Promise<void> {
  try {
    const at = entry.at.replace('T', ' ').slice(0, 16) + ' UTC';
    const text = [
      '📩 官网新反馈',
      `类型：${KIND_LABELS[entry.kind] ?? entry.kind} · 产品：${PRODUCT_LABELS[entry.product] ?? entry.product}`,
      `内容：${entry.message.slice(0, 800)}${entry.message.length > 800 ? '…（完整内容见 KV）' : ''}`,
      entry.contact ? `联系方式：${entry.contact}` : '联系方式：（未留）',
      `时间：${at} · 来源：${entry.country || '未知'} · IP哈希：${entry.ipHash || '无'}`,
    ].join('\n');
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ msg_type: 'text', content: { text } }),
    });
  } catch {
    // webhook 挂了不重试：KV 里有完整记录
  }
}

/** latest tag 解析，边缘缓存 1 小时 */
async function latestTag(ctx: ExecutionContext, repo: string): Promise<string | null> {  const target = TARGETS[repo];
  const cache = caches.default;
  const cacheKey = new Request(`https://easy-suite-dl.cache/latest-tag/${repo}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const value = await hit.text();
    return value || null;
  }
  const response = await fetch(`https://api.github.com/repos/${target.github}/releases/latest`, {
    headers: { 'user-agent': 'easy-suite-dl', accept: 'application/vnd.github+json' },
    cf: { cacheTtl: LATEST_TTL, cacheEverything: true },
  });
  if (!response.ok) return null;
  let tag: string | null = null;
  try {
    tag = String(JSON.parse(await response.text())?.tag_name ?? '') || null;
  } catch {
    tag = null;
  }
  ctx.waitUntil(
    cache.put(cacheKey, new Response(tag ?? '', { headers: { 'cache-control': `public, max-age=${LATEST_TTL}` } })),
  );
  return tag;
}

/**
 * UA 分类（blob10，低基数便于聚合）：识别下载来源。
 *   script  — easyagent-install UA（install.sh 显式上报，2026-12-01 起）
 *   browser — Mozilla 开头（官网下载按钮等浏览器点击）
 *   cli     — curl/wget（旧版安装脚本与手动命令行，无法与扫描器区分）
 *   bot     — 其余程序库/空 UA（python-requests、Go-http-client、扫描器等）
 */
function classifyUa(ua: string): 'script' | 'browser' | 'cli' | 'bot' {
  const value = ua.toLowerCase();
  if (value.startsWith('easyagent-install')) return 'script';
  if (value.startsWith('mozilla')) return 'browser';
  if (value.startsWith('curl/') || value.startsWith('wget')) return 'cli';
  return 'bot';
}

/** 写一条统计数据点。只存 IP 的当日哈希，不落原始 IP；失败静默跳过 */
async function record(env: Env, request: Request, fields: HitFields): Promise<void> {
  try {
    // Ignore only the measurement. Delivery and feedback rate limits are unchanged.
    if (optedOut(request.headers.get('Cookie'))) return;
    if (!env.AE || typeof env.AE.writeDataPoint !== 'function') return;
    const ip = request.headers.get('cf-connecting-ip') ?? '';
    const day = new Date().toISOString().slice(0, 10);
    const ipHash = ip ? (await sha256Hex(ip + day)).slice(0, 12) : '';
    const userAgent = (request.headers.get('user-agent') ?? '').slice(0, 128);
    env.AE.writeDataPoint({
      indexes: [fields.route],
      blobs: [
        fields.route,
        fields.repo,
        fields.tag,
        fields.asset,
        fields.channel,
        fields.country,
        fields.clientVersion ?? '',
        ipHash,
        userAgent,
        classifyUa(userAgent),
      ],
      doubles: [1],
    });
  } catch {
    // 统计永不影响主流程
  }
}

/** workers-types 里 cf 属性是宽松对象，这里只取需要的国家码 */
function requestCountry(request: Request): string {
  const cf = request.cf as { country?: string } | undefined;
  return String(cf?.country ?? '');
}

function sanitizeChannel(raw: string | null): string {
  const value = (raw ?? '').toLowerCase().replace(/[^\w-]/g, '').slice(0, 32);
  return value || 'direct';
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function redirect(location: string, status: 302 = 302): Response {
  return new Response(null, { status, headers: { location, 'cache-control': 'private, max-age=0' } });
}

function text(body: string): Response {
  return new Response(body, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/* ── /stats 看板：Worker 经 SQL API 查自己的 AE 数据集，固定聚合查询，无参数入口 ── */

interface StatsPayload {
  totals: {
    /** 安装包/二进制资产命中（真实下载口径） */
    installs: number;
    /** 真实下载：blob10 为 script（安装脚本 UA）或 browser（浏览器）的安装包命中 */
    humanInstalls: number;
    /** release.json / checksums.txt 等清单与校验命中，不计入下载 */
    metaHits: number;
    /** installs + metaHits，兼容旧消费方保留 */
    downloads: number;
    heartbeats: number;
    heartbeats7d: number;
    /** 独立活跃客户端（心跳 IP 当日哈希去重）；查询失败为 null，前端显示 — */
    uniqueClients: number | null;
    /** 独立下载者（dl 路由 IP 哈希去重）；查询失败为 null */
    uniqueDownloaders: number | null;
    countries: number;
  };
  /** 每日 dl 路由全部命中（含清单/校验，兼容字段） */
  dailyDownloads: { day: string; hits: number }[];
  /** 每日安装包下载（剔除 META_ASSETS） */
  dailyInstalls: { day: string; hits: number }[];
  /** 每日真实下载（安装脚本 UA + 浏览器，剔除 META_ASSETS） */
  dailyHumanInstalls: { day: string; hits: number }[];
  dailyHeartbeats: { day: string; hits: number }[];
  /** 技能市场安装命令复制（route=skill）；2027-01-02 起上报，此前无此键 */
  skillInstalls?: { skill: string; copies: number }[];
  /** 近 7 天复制数 */
  skillInstalls7d?: { skill: string; copies: number }[];
  /** 每日独立活跃客户端；查询失败为 null */
  dailyClients: { day: string; clients: number }[] | null;
  /** 按端汇总下载：platform = Android/macOS/Windows/Linux/清单校验/其他 */
  platforms: { platform: string; installs: number; humanInstalls: number }[];
  /** 按端汇总更新心跳：来自 update-<os>-<arch>.json 清单名；空串/无法解析 = 未上报 */
  heartbeatPlatforms: { platform: string; heartbeats: number }[];
  assets: { asset: string; country: string; channel: string; uaClass: string; hits: number }[];
  /** clientVer 为空串的行 = 未带 ?v= 的心跳，前端显示"未上报" */
  versions: { clientVer: string; heartbeats: number }[];
  generatedAt: string;
}

/** 资产名 → 端。覆盖 easyagent 与 easygateway 的命名（gateway-<os>-<arch>、easyagent-<os>-*、.apk/.dmg/.exe/.deb） */
function platformOf(asset: string): string {
  if (/\.apk$/.test(asset) || /android/.test(asset)) return 'Android';
  if (/darwin|\.dmg$/.test(asset)) return 'macOS';
  if (/windows|\.exe$|\.msi$/.test(asset)) return 'Windows';
  if (/linux|\.deb$|\.rpm$/.test(asset)) return 'Linux';
  if (META_ASSETS.has(asset)) return '清单/校验';
  return '其他';
}

/** 心跳清单名（update-<os>-<arch>.json）→ 端 */
function manifestPlatform(manifest: string): string {
  const m = manifest.match(/update-(\w+?)-(\w+)\.json$/);
  if (!m) return '其他';
  switch (m[1]) {
    case 'darwin': return 'macOS';
    case 'windows': return 'Windows';
    case 'linux': return 'Linux';
    case 'android': return 'Android';
    default: return '其他';
  }
}

/** AE SQL API 单次查询；非 200 或空响应抛错，由调用方聚合降级 */
async function aeQuery(env: Env, sql: string): Promise<Record<string, string>[]> {
  const accountId = env.AE_ACCOUNT_ID;
  const token = env.AE_QUERY_TOKEN;
  if (!accountId || !token) throw new Error('AE 查询凭据未配置');
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' },
    body: sql,
  });
  if (!response.ok) throw new Error(`AE SQL ${response.status}`);
  const payload = (await response.json()) as { data?: Record<string, string>[] };
  return payload.data ?? [];
}

async function fetchStats(env: Env): Promise<StatsPayload> {
  // AE 的 ClickHouse 子集：count() 无参、时间列为 timestamp、无 uniq/无子查询——
  // 独立客户端去重用等价写法：GROUP BY day, blob8 的返回行数 = 该日去重客户端数
  // （每组一行，数行数即数组数）。两个去重查询失败不拖垮看板，降级为 null。
  // blob10 = UA 分类（script/browser/cli/bot），2026-12-01 起写入；旧行为空串 = 未分类。
  const [dailyDlAsset, dailyUpd, updManifests, assets, versions, active, updClients, dlClients, skillInstalls, skillInstalls7d] = await Promise.all([
    aeQuery(env, "SELECT toStartOfDay(timestamp) AS day, blob4 AS asset, blob10 AS uaClass, count() AS hits FROM easy_suite_dl WHERE blob1 = 'dl' GROUP BY day, asset, uaClass ORDER BY day LIMIT 10000"),
    aeQuery(env, "SELECT toStartOfDay(timestamp) AS day, count() AS hits FROM easy_suite_dl WHERE blob1 = 'upd' GROUP BY day ORDER BY day"),
    aeQuery(env, "SELECT blob4 AS manifest, count() AS heartbeats FROM easy_suite_dl WHERE blob1 = 'upd' GROUP BY manifest ORDER BY heartbeats DESC LIMIT 100"),
    aeQuery(env, "SELECT blob4 AS asset, blob6 AS country, blob5 AS channel, blob10 AS uaClass, count() AS hits FROM easy_suite_dl WHERE blob1 = 'dl' GROUP BY blob4, blob6, blob5, uaClass ORDER BY hits DESC LIMIT 30"),
    aeQuery(env, "SELECT blob7 AS clientVer, count() AS heartbeats FROM easy_suite_dl WHERE blob1 = 'upd' AND blob7 != '' GROUP BY clientVer ORDER BY heartbeats DESC LIMIT 15"),
    aeQuery(env, "SELECT count() AS heartbeats7d FROM easy_suite_dl WHERE blob1 = 'upd' AND timestamp > NOW() - INTERVAL '7' DAY"),
    distinctClients(env, 'upd'),
    distinctClients(env, 'dl'),
    aeQuery(env, "SELECT blob4 AS skill, count() AS hits FROM easy_suite_dl WHERE blob1 = 'skill' GROUP BY skill ORDER BY hits DESC LIMIT 60"),
    aeQuery(env, "SELECT blob4 AS skill, count() AS hits FROM easy_suite_dl WHERE blob1 = 'skill' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY skill ORDER BY hits DESC LIMIT 60"),
  ]);

  const dailyDownloads = rollupDaily(dailyDlAsset);
  const assetRows = dailyDlAsset.filter((r) => !META_ASSETS.has(String(r.asset || '')));
  const dailyInstalls = rollupDaily(assetRows);
  const dailyHumanInstalls = rollupDaily(assetRows.filter((r) => r.uaClass === 'script' || r.uaClass === 'browser'));
  const downloads = dailyDownloads.reduce((sum, r) => sum + r.hits, 0);
  const installs = dailyInstalls.reduce((sum, r) => sum + r.hits, 0);
  const humanInstalls = dailyHumanInstalls.reduce((sum, r) => sum + r.hits, 0);
  const heartbeats = dailyUpd.reduce((sum, r) => sum + Number(r.hits || 0), 0);
  const countries = new Set(assets.map((r) => r.country).filter(Boolean)).size;

  // 按端汇总下载：跨天累加 dailyDlAsset 的 asset × uaClass 维度，无需额外查询
  const platformAgg = new Map<string, { installs: number; humanInstalls: number }>();
  for (const r of dailyDlAsset) {
    const asset = String(r.asset || '');
    const slot = platformAgg.get(platformOf(asset)) ?? { installs: 0, humanInstalls: 0 };
    slot.installs += Number(r.hits || 0);
    if (!META_ASSETS.has(asset) && (r.uaClass === 'script' || r.uaClass === 'browser')) {
      slot.humanInstalls += Number(r.hits || 0);
    }
    platformAgg.set(platformOf(asset), slot);
  }
  const platforms = [...platformAgg.entries()]
    .map(([platform, v]) => ({ platform, ...v }))
    .sort((a, b) => b.installs - a.installs);

  // 按端汇总心跳：update-<os>-<arch>.json 清单名归并为 OS 级粒度
  const hbAgg = new Map<string, number>();
  for (const r of updManifests) {
    const platform = manifestPlatform(String(r.manifest || ''));
    hbAgg.set(platform, (hbAgg.get(platform) ?? 0) + Number(r.heartbeats || 0));
  }
  const heartbeatPlatforms = [...hbAgg.entries()]
    .map(([platform, heartbeats]) => ({ platform, heartbeats }))
    .sort((a, b) => b.heartbeats - a.heartbeats);

  // 版本表补"未上报"行：心跳总数 - 已带 ?v= 之和（两次独立查询间 AE 近似可能有
  // 毫秒级漂移，负值钳 0），让表与总量对得上而不是像数据坏了
  const versionRows = versions.map((r) => ({ clientVer: r.clientVer || '', heartbeats: Number(r.heartbeats || 0) }));
  const reported = versionRows.reduce((sum, r) => sum + r.heartbeats, 0);
  const unreported = Math.max(0, heartbeats - reported);
  if (unreported > 0) versionRows.push({ clientVer: '', heartbeats: unreported });

  return {
    totals: {
      installs,
      humanInstalls,
      metaHits: downloads - installs,
      downloads,
      heartbeats,
      heartbeats7d: Number(active[0]?.heartbeats7d || 0),
      uniqueClients: updClients?.total ?? null,
      uniqueDownloaders: dlClients?.total ?? null,
      countries,
    },
    dailyDownloads,
    dailyInstalls,
    dailyHumanInstalls,
    dailyHeartbeats: dailyUpd.map((r) => ({ day: String(r.day), hits: Number(r.hits || 0) })),
    dailyClients: updClients
      ? [...updClients.byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, clients]) => ({ day, clients }))
      : null,
    platforms,
    heartbeatPlatforms,
    assets: assets.map((r) => ({ asset: r.asset || '', country: r.country || '', channel: r.channel || '', uaClass: String(r.uaClass || ''), hits: Number(r.hits || 0) })),
    versions: versionRows,
    skillInstalls: skillInstalls.map((r) => ({ skill: String(r.skill || ''), copies: Number(r.hits || 0) })),
    skillInstalls7d: skillInstalls7d.map((r) => ({ skill: String(r.skill || ''), copies: Number(r.hits || 0) })),
    generatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
  };
}

/** 按天汇总（行内可带 asset 等任意分组维度，只累加 hits） */
function rollupDaily(rows: Record<string, string>[]): { day: string; hits: number }[] {
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const day = String(r.day || '');
    byDay.set(day, (byDay.get(day) ?? 0) + Number(r.hits || 0));
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, hits]) => ({ day, hits }));
}

/**
 * 独立客户端去重（指定路由）：GROUP BY day, blob8 每组返回一行，
 * 该日的行数 = 当日去重 IP 哈希数，总行数 = 窗口内去重客户端数。
 * 行数受 AE 单查询 1 万行上限约束——按当前流量够用数年，超限只会少算不会报错。
 * 失败返回 null（看板显示 —），不影响其余面板。
 */
async function distinctClients(env: Env, route: 'dl' | 'upd'): Promise<{ byDay: Map<string, number>; total: number } | null> {
  try {
    const rows = await aeQuery(
      env,
      `SELECT toStartOfDay(timestamp) AS day, blob8 AS ipHash, count() AS hits FROM easy_suite_dl WHERE blob1 = '${route}' AND blob8 != '' GROUP BY day, ipHash LIMIT 10000`,
    );
    const byDay = new Map<string, number>();
    for (const r of rows) {
      const day = String(r.day || '');
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return { byDay, total: rows.length };
  } catch {
    return null;
  }
}

async function serveStatsJson(env: Env): Promise<Response> {
  try {
    const stats = await fetchStats(env);
    // 官网 /easy-suite/stats/ 页面跨域拉取此端点渲染看板
    return new Response(JSON.stringify(stats), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    return json({ error: 'stats unavailable', detail: String(error).slice(0, 120) }, 503);
  }
}
