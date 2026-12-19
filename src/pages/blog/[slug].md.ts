import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { absoluteUrl } from '../../lib/site';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getCollection('blog', ({ data }) => import.meta.env.DEV || !data.draft);
  return posts.map((post) => ({
    params: { slug: post.id },
    props: { post },
  }));
};

export const GET: APIRoute = ({ props }) => {
  const { post } = props as { post: Awaited<ReturnType<typeof getCollection<'blog'>>>[number] };
  const dateStr = post.data.pubDate.toISOString().slice(0, 10);
  const header = [
    `# ${post.data.title}`,
    '',
    `> Source: ${absoluteUrl(`/blog/${post.id}/`)}`,
    `> Published: ${dateStr}${post.data.tags.length > 0 ? ` | Tags: ${post.data.tags.join(', ')}` : ''}`,
    `> Summary: ${post.data.description}`,
    '',
    '---',
    '',
  ].join('\n');

  return new Response(header + (post.body ?? '').trim() + '\n', {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
