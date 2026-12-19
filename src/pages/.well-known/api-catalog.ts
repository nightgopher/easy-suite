import type { APIRoute } from 'astro';
import { absoluteUrl } from '../../lib/site';

/**
 * RFC 9727 API Catalog (`/.well-known/api-catalog`)
 * 返回 application/linkset+json，帮助 AI Agent 发现本站与分发层的公开只读 API 及规范文档。
 */
export const GET: APIRoute = () => {
  const catalog = {
    linkset: [
      {
        anchor: absoluteUrl('/'),
        'service-desc': [
          {
            href: absoluteUrl('/openapi.json'),
            type: 'application/openapi+json',
          },
        ],
        'service-doc': [
          {
            href: absoluteUrl('/docs/api/'),
            type: 'text/html',
          },
          {
            href: absoluteUrl('/llms.txt'),
            type: 'text/plain',
          },
        ],
        status: [
          {
            href: 'https://dl.hwj123hwj.asia/stats.json',
            type: 'application/json',
          },
        ],
      },
      {
        anchor: absoluteUrl('/.well-known/agent-skills/index.json'),
        'service-doc': [
          {
            href: absoluteUrl('/skills/'),
            type: 'text/html',
          },
        ],
      },
    ],
  };

  return new Response(JSON.stringify(catalog, null, 2) + '\n', {
    headers: {
      'Content-Type': 'application/linkset+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
