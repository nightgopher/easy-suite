/** 站内链接统一经 withBase 拼前缀（EdgeOne 根路径 base=/，GitHub Pages 镜像 base=/easy-suite） */
export const BASE = import.meta.env.BASE_URL.replace(/\/+$/, '');

export function withBase(path: string): string {
  if (path.startsWith('/')) return `${BASE}${path}`;
  return `${BASE}/${path}`;
}

/**
 * 主站固定子路径（根路径为空串）：canonical / og:url / JSON-LD / RSS 始终指向主站路径，
 * 与镜像构建时的 base 无关（见 astro.config.mjs）。
 */
export const PRIMARY_PATH_BASE = '';

/**
 * 规范来源：canonical 统一指向主站（https://hwj123hwj.asia），GitHub Pages 镜像页也会把搜索引擎引到主站，避免重复收录。
 */
export const CANONICAL_ORIGIN = String(
  import.meta.env.PUBLIC_CANONICAL_ORIGIN ?? import.meta.env.SITE ?? 'https://hwj123hwj.asia'
).replace(/\/+$/, '');

/** SEO 用绝对 URL：始终指向主站（含固定子路径），不受镜像构建 base 影响 */
export function absoluteUrl(path: string): string {
  return `${CANONICAL_ORIGIN}${PRIMARY_PATH_BASE}${path}`;
}

/** 默认 OG 分享图（1200×630，挂在主站） */
export const OG_IMAGE = absoluteUrl('/og/easyagent.png');

/** EasyAgent 静态构建兜底版本号（前端加载时会经 GitHub Releases API 动态刷新） */
export const EASYAGENT_VERSION = 'v0.57.0';
