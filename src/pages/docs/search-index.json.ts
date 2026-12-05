import type { APIRoute } from 'astro';
import { getCollection, render } from 'astro:content';
import { withBase } from '../../lib/site';
import { DOC_DESC, DOC_GROUPS, DOC_NAV_TITLE } from '../../lib/docs';

function stripMarkdown(md: string | undefined): string {
  if (!md) return '';
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GET: APIRoute = async () => {
  const entries = await getCollection('docs');
  const groupBySlug = new Map<string, { title: string; badge: string }>();
  for (const g of DOC_GROUPS) {
    for (const slug of g.slugs) {
      groupBySlug.set(slug, { title: g.title, badge: g.badge ?? 'agent' });
    }
  }

  const items = await Promise.all(
    entries.map(async (entry) => {
      const slug = entry.id.replace(/\.md$/, '');
      const { headings } = await render(entry);
      const h1 = headings.find((h) => h.depth === 1)?.text ?? DOC_NAV_TITLE[slug] ?? slug;
      const meta = groupBySlug.get(slug) ?? { title: '文档', badge: 'agent' };
      const sections = headings
        .filter((h) => h.depth === 2 || h.depth === 3)
        .map((h) => ({ text: h.text, slug: h.slug }));

      return {
        slug,
        title: h1,
        navTitle: DOC_NAV_TITLE[slug] ?? h1,
        desc: DOC_DESC[slug] ?? '',
        group: meta.title,
        badge: meta.badge,
        url: withBase(`/docs/${slug}/`),
        sections,
        body: stripMarkdown(entry.body).slice(0, 1200),
      };
    }),
  );

  // 按 DOC_GROUPS 顺序排序，保证搜索空状态/同分结果稳定有序
  const order = new Map<string, number>();
  let idx = 0;
  for (const g of DOC_GROUPS) {
    for (const s of g.slugs) order.set(s, idx++);
  }
  items.sort((a, b) => (order.get(a.slug) ?? 999) - (order.get(b.slug) ?? 999));

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
