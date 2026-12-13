import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

/* 构建期为每篇博客生成 1200×630 分享卡：青夜配色 + 标题 + 标签 chips */

/* 预渲染以仓库根为 cwd，直接按绝对路径读字体（打包后的相对路径不可靠） */
const font = (file: string) => readFileSync(join(process.cwd(), 'src/assets/fonts', file));

const FONTS = [
  { name: 'Noto Sans SC', data: font('noto-sans-sc-400.ttf'), weight: 400, style: 'normal' as const },
  { name: 'Noto Sans SC', data: font('noto-sans-sc-700.ttf'), weight: 700, style: 'normal' as const },
  { name: 'Noto Sans', data: font('noto-sans-400.ttf'), weight: 400, style: 'normal' as const },
  { name: 'Noto Sans', data: font('noto-sans-700.ttf'), weight: 700, style: 'normal' as const },
];

/* 中文全宽字符按 1 计，其余按 0.55，用于自适应标题字号 */
function titleWeight(text: string) {
  let w = 0;
  for (const ch of text) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.55;
  return w;
}

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return [
    { params: { slug: 'easyagent' }, props: { home: true, post: { data: {
      title: '用 Agent 解决手头的实际问题', tags: ['排查故障', '整理资料', '跟进任务'],
    } } } },
    ...posts.map((post) => ({ params: { slug: post.id }, props: { post } })),
  ];
};

export const GET: APIRoute = async ({ props }) => {
  const { post } = props;
  const w = titleWeight(post.data.title);
  const titleSize = w > 30 ? 50 : w > 21 ? 60 : 68;

  /* 注意：satori 在「根容器 padding + 纵向 space-between + 嵌套行」组合下有布局 bug
     （嵌套行的部分子元素会被挤出画布），因此 padding 放在内层包装 div 上，不放根容器 */
  const svg = await satori(
    {
      type: 'div',
      props: {
        style: {
          width: '1200px',
          height: '630px',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          background: 'linear-gradient(135deg, #0e1819 0%, #132122 58%, #17312e 100%)',
          color: '#e5efeb',
          fontFamily: 'Noto Sans SC',
        },
        children: [
          /* 顶部青色渐变条 */
          {
            type: 'div',
            props: {
              style: {
                position: 'absolute',
                top: 0,
                left: 0,
                width: '420px',
                height: '6px',
                background: 'linear-gradient(90deg, #82d5ca, rgba(130, 213, 202, 0))',
              },
            },
          },
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                flex: '1',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '76px 80px 64px',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: { display: 'flex', flexDirection: 'column', gap: '30px' },
                    children: [
                      {
                        type: 'div',
                        props: {
                          style: { display: 'flex', alignItems: 'center', gap: '18px' },
                          children: [
                            {
                              type: 'div',
                              props: {
                                style: {
                                  width: '14px',
                                  height: '14px',
                                  borderRadius: '7px',
                                  background: '#82d5ca',
                                },
                              },
                            },
                            {
                              type: 'div',
                              props: {
                                style: {
                                  fontSize: '26px',
                                  letterSpacing: '7px',
                                  color: '#82d5ca',
                                },
                                children: props.home ? 'EasyAgent' : 'EASYAGENT 博客',
                              },
                            },
                          ],
                        },
                      },
                      {
                        type: 'div',
                        props: {
                          style: {
                            display: 'flex',
                            fontSize: `${titleSize}px`,
                            fontWeight: 700,
                            lineHeight: 1.4,
                            maxWidth: '1030px',
                          },
                          children: post.data.title,
                        },
                      },
                    ],
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
                    children: [
                      {
                        type: 'div',
                        props: {
                          style: { display: 'flex', gap: '14px' },
                          children: post.data.tags.map((tag) => ({
                            type: 'div',
                            props: {
                              style: {
                                display: 'flex',
                                padding: '10px 26px',
                                borderRadius: '999px',
                                border: '2px solid rgba(130, 213, 202, 0.35)',
                                background: 'rgba(130, 213, 202, 0.1)',
                                color: '#82d5ca',
                                fontSize: '25px',
                              },
                              children: tag,
                            },
                          })),
                        },
                      },
                      {
                        type: 'div',
                        props: {
                          style: { display: 'flex', fontSize: '25px', color: '#8fa79b' },
                          children: props.home ? 'hwj123hwj.asia' : 'hwj123hwj.asia/blog',
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
    { width: 1200, height: 630, fonts: FONTS }
  );

  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' },
  });
};
