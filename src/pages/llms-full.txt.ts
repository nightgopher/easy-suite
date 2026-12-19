import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { absoluteUrl, EASYAGENT_VERSION } from '../lib/site';
import { SERIES } from '../lib/series';
import { DOC_DESC, DOC_GROUPS, DOC_NAV_TITLE } from '../lib/docs';
import skillsRaw from '../../skills-data/registry/skills.json';
import promptsRaw from '../../skills-data/registry/prompts.json';

interface SkillItem {
  id: string;
  displayName: string;
  description: string;
}

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
  );
  const skills = skillsRaw as SkillItem[];
  const prompts = promptsRaw as SkillItem[];

  const lines: string[] = [
    '# EasySuite — Full Context for AI Agents',
    '',
    '> Author: @nightgopher (https://github.com/nightgopher)',
    `> Primary Site: ${absoluteUrl('/')}`,
    `> EasyAgent Version: ${EASYAGENT_VERSION}`,
    '',
    '## Machine-Readable Discovery',
    '',
    `- Short overview: ${absoluteUrl('/llms.txt')}`,
    `- Agent Skills Discovery (v0.2.0): ${absoluteUrl('/.well-known/agent-skills/index.json')}`,
    `- API Catalog (RFC 9727): ${absoluteUrl('/.well-known/api-catalog')}`,
    `- OpenAPI 3.1 Spec: ${absoluteUrl('/openapi.json')}`,
    `- Docs Search Index: ${absoluteUrl('/docs/search-index.json')}`,
    `- Sitemap: ${absoluteUrl('/sitemap-index.xml')}`,
    `- RSS Feed: ${absoluteUrl('/rss.xml')}`,
    '',
    '## Core Pillars',
    '',
    `1. **EasyFleet** (${absoluteUrl('/easyfleet/')} · Markdown: ${absoluteUrl('/easyfleet.md')}): Open-source Go self-hosted private multi-device Agent workbench over Tailscale — monitor Mac & Linux hosts, switch Agents/models in-thread, and run cross-device \`/handoff\`.`,
    `2. **EasyAgent** (${absoluteUrl('/easyagent/')} · Markdown: ${absoluteUrl('/easyagent.md')}): Open-source Go multi-client personal Agent workbench (Desktop MyGo, Android Jetpack Compose, Web workspace, Terminal TUI, Feishu bot, MCP, Go SDK).`,
    `3. **Production Agent Practice** (${absoluteUrl('/practice/')} · Markdown: ${absoluteUrl('/practice.md')}): FDE engineering methodology for building Agent-friendly business systems on top of the minimal \`pi\` core and open-source reference system \`agent-symbiosis\`.`,
    `4. **Skills Market** (${absoluteUrl('/skills/')}): ${skills.length} installable Agent skills + ${prompts.length} prompts shared via \`~/.agents/skills\`.`,
    `5. **Multi-Series Engineering Blog** (${absoluteUrl('/blog/')}): Deep-dive series with clean Markdown mirrors at \`/blog/<slug>.md\`.`,
    '',
    '## Blog Series',
    '',
  ];

  for (const def of Object.values(SERIES)) {
    const seriesPosts = posts
      .filter((p) => p.data.series === def.id)
      .sort((a, b) => (a.data.seriesOrder ?? 0) - (b.data.seriesOrder ?? 0));
    lines.push(`### ${def.title}`);
    lines.push(`- Series page: ${absoluteUrl(`/blog/series/${def.id}/`)}`);
    if (def.repo) lines.push(`- Companion repo: ${def.repo.url}`);
    lines.push(`- Summary: ${def.intro}`);
    for (const p of seriesPosts) {
      lines.push(
        `  - [${p.data.title}](${absoluteUrl(`/blog/${p.id}/`)}) ([Markdown](${absoluteUrl(`/blog/${p.id}.md`)})) — ${p.data.description}`,
      );
    }
    lines.push('');
  }

  const standalone = posts.filter((p) => !p.data.series);
  if (standalone.length > 0) {
    lines.push('### Standalone Articles');
    for (const p of standalone) {
      lines.push(
        `- [${p.data.title}](${absoluteUrl(`/blog/${p.id}/`)}) ([Markdown](${absoluteUrl(`/blog/${p.id}.md`)})) — ${p.data.description}`,
      );
    }
    lines.push('');
  }

  lines.push('## EasyAgent Documentation');
  lines.push('');
  for (const group of DOC_GROUPS) {
    lines.push(`### ${group.title}`);
    for (const slug of group.slugs) {
      const title = DOC_NAV_TITLE[slug] ?? slug;
      const desc = DOC_DESC[slug] ?? '';
      lines.push(
        `- [${title}](${absoluteUrl(`/docs/${slug}/`)}) ([Markdown](${absoluteUrl(`/docs/${slug}.md`)}))${desc ? ` — ${desc}` : ''}`,
      );
    }
    lines.push('');
  }

  lines.push('## Skills & Prompts Catalog');
  lines.push('');
  for (const s of skills) {
    const desc = s.description.replace(/\s+/g, ' ').trim();
    lines.push(
      `- \`${s.id}\` (${s.displayName}): ${desc} — [Detail](${absoluteUrl(`/skills/${s.id}/`)}) · [SKILL.md](${absoluteUrl(`/.well-known/agent-skills/${s.id}/SKILL.md`)})`,
    );
  }
  for (const pr of prompts) {
    const desc = pr.description.replace(/\s+/g, ' ').trim();
    lines.push(
      `- \`prompt:${pr.id}\` (${pr.displayName}): ${desc} — [Detail](${absoluteUrl(`/skills/prompt-${pr.id}/`)})`,
    );
  }
  lines.push('');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
