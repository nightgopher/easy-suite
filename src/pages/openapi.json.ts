import type { APIRoute } from 'astro';
import { absoluteUrl, EASYAGENT_VERSION } from '../lib/site';

/**
 * OpenAPI 3.1 规范：描述 EasySuite 官网与分发层对外公开的机器可读端点。
 */
export const GET: APIRoute = () => {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'EasySuite Public Machine-Readable API',
      version: EASYAGENT_VERSION,
      description:
        'Public read-only discovery, documentation search, skills index, distribution stats, and anonymous feedback endpoints for EasySuite / EasyAgent.',
      license: {
        name: 'MIT',
        url: 'https://github.com/nightgopher/easyagent/blob/main/LICENSE',
      },
    },
    servers: [
      {
        url: absoluteUrl(''),
        description: 'EasySuite primary site (EdgeOne Pages)',
      },
      {
        url: 'https://dl.hwj123hwj.asia',
        description: 'EasyAgent distribution & telemetry worker (Cloudflare Workers)',
      },
    ],
    paths: {
      '/.well-known/agent-skills/index.json': {
        get: {
          operationId: 'listAgentSkills',
          summary: 'List published Agent skills (Agent Skills Discovery v0.2.0)',
          responses: {
            '200': {
              description: 'Skills discovery manifest with SHA-256 digests',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      $schema: { type: 'string', format: 'uri' },
                      skills: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            name: { type: 'string' },
                            type: { type: 'string', enum: ['skill-md'] },
                            description: { type: 'string' },
                            url: { type: 'string', format: 'uri' },
                            digest: { type: 'string' },
                          },
                          required: ['name', 'type', 'description', 'url', 'digest'],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/docs/search-index.json': {
        get: {
          operationId: 'getDocsSearchIndex',
          summary: 'Retrieve full-text search index for EasyAgent documentation',
          responses: {
            '200': {
              description: 'Array of indexed documentation pages',
              content: {
                'application/json': {
                  schema: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        slug: { type: 'string' },
                        title: { type: 'string' },
                        desc: { type: 'string' },
                        group: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/stats.json': {
        get: {
          operationId: 'getDistributionStats',
          summary: 'Anonymous aggregated EasyAgent download and heartbeat metrics (served on dl.hwj123hwj.asia)',
          responses: {
            '200': {
              description: 'Aggregated install, download, and active client counts',
              content: {
                'application/json': {
                  schema: { type: 'object' },
                },
              },
            },
          },
        },
      },
      '/feedback': {
        post: {
          operationId: 'submitFeedback',
          summary: 'Submit anonymous product or website feedback (served on dl.hwj123hwj.asia)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['kind', 'product', 'message'],
                  properties: {
                    kind: { type: 'string', enum: ['bug', 'idea', 'other'] },
                    product: { type: 'string', enum: ['easyagent', 'site'] },
                    message: { type: 'string', minLength: 5, maxLength: 3000 },
                    contact: { type: 'string', maxLength: 120 },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Feedback accepted' },
            '429': { description: 'Daily rate limit reached (5 per day)' },
          },
        },
      },
    },
  };

  return new Response(JSON.stringify(spec, null, 2) + '\n', {
    headers: {
      'Content-Type': 'application/openapi+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
