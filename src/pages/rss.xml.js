import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import { marked } from 'marked';
import { absoluteUrl } from '../lib/site';

export async function GET(context) {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf()
  );
  return rss({
    title: 'Easy Suite 博客',
    description: 'EasyAgent 与 EasyGateway 的产品动态、使用技巧与构建思路。',
    site: context.site,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: absoluteUrl(`/blog/${post.id}/`),
      /* 全文输出：Reader/weekly 类聚合直接可读；代码块以普通 pre 输出 */
      content: marked.parse(post.body ?? ''),
      categories: post.data.tags,
    })),
    customData: '<language>zh-CN</language>',
  });
}
