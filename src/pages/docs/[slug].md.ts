import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { absoluteUrl } from '../../lib/site';
import { DOC_NAV_TITLE, sourceInfoForSlug } from '../../lib/docs';

export const getStaticPaths: GetStaticPaths = async () => {
  const entries = await getCollection('docs');
  return entries.map((entry) => ({
    params: { slug: entry.id.replace(/\.md$/, '') },
    props: { entry },
  }));
};

export const GET: APIRoute = ({ params, props }) => {
  const slug = params.slug ?? '';
  const { entry } = props as { entry: Awaited<ReturnType<typeof getCollection<'docs'>>>[number] };
  const title = DOC_NAV_TITLE[slug] ?? slug;
  const source = sourceInfoForSlug(slug);
  const header = [
    `<!-- EasyAgent Docs: ${title} -->`,
    `<!-- Canonical: ${absoluteUrl(`/docs/${slug}/`)} | Upstream: ${source.url} -->`,
    '',
  ].join('\n');

  return new Response(header + (entry.body ?? '').trim() + '\n', {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
