import type { APIRoute, GetStaticPaths } from 'astro';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import skillsRaw from '../../../../../skills-data/registry/skills.json';

interface SkillEntry {
  id: string;
}

export const getStaticPaths: GetStaticPaths = () => {
  const skillsDir = resolve(process.cwd(), 'skills');
  const entries = skillsRaw as SkillEntry[];
  return entries
    .filter((entry) => existsSync(resolve(skillsDir, entry.id, 'SKILL.md')))
    .map((entry) => ({
      params: { skill: entry.id },
    }));
};

export const GET: APIRoute = ({ params }) => {
  const skillId = params.skill ?? '';
  const filePath = resolve(process.cwd(), 'skills', skillId, 'SKILL.md');
  const content = readFileSync(filePath, 'utf8');
  return new Response(content, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
