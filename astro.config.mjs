// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 主站部署于 EdgeOne Pages（国内直连免备案）：https://hwj123hwj.asia/
// EdgeOne Pages 构建时设 PUBLIC_SITE_BASE=/；GitHub Pages 镜像默认 base=/easy-suite；
// canonical/og/sitemap 始终指向主站（见 src/lib/site.ts 的 PRIMARY_PATH_BASE），搜索引擎只收录主站。
const SITE_ORIGIN = 'https://hwj123hwj.asia';
const PRIMARY_PATH_BASE = '';
const DEFAULT_BUILD_BASE = '/easy-suite';

export default defineConfig({
  site: SITE_ORIGIN,
  base: process.env.PUBLIC_SITE_BASE ?? DEFAULT_BUILD_BASE,
  trailingSlash: 'ignore',
  integrations: [
    sitemap({
      // sitemap URL 归一化到主站根路径：EdgeOne（base=/）与 GitHub Pages 镜像构建产物一致
      serialize(item) {
        const u = new URL(item.url);
        let path = u.pathname;
        const buildBase = (process.env.PUBLIC_SITE_BASE ?? DEFAULT_BUILD_BASE).replace(/\/+$/, '');
        if (buildBase && path.startsWith(buildBase)) {
          path = path.slice(buildBase.length) || '/';
        }
        u.pathname = PRIMARY_PATH_BASE + path;
        item.url = u.href;
        return item;
      },
    }),
  ],
  markdown: {
    shikiConfig: {
      theme: 'one-dark-pro',
    },
  },
});
