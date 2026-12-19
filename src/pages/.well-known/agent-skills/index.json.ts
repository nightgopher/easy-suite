import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { absoluteUrl } from '../../../lib/site';
import skillsRaw from '../../../../skills-data/registry/skills.json';

interface SkillEntry {
  id: string;
  name: string;
  displayName?: string;
  description: string;
}

export const GET: APIRoute = () => {
  const skillsDir = resolve(process.cwd(), 'skills');
  const entries = skillsRaw as SkillEntry[];

  const skills = entries.flatMap((entry) => {
    const filePath = resolve(skillsDir, entry.id, 'SKILL.md');
    if (!existsSync(filePath)) return [];
    const buf = readFileSync(filePath);
    const digest = `sha256:${createHash('sha256').update(buf).digest('hex')}`;
    const cleanDesc = entry.description.replace(/\s+/g, ' ').trim();
    return [
      {
        name: entry.id,
        type: 'skill-md',
        description: cleanDesc,
        url: absoluteUrl(`/.well-known/agent-skills/${entry.id}/SKILL.md`),
        digest,
      },
    ];
  });

  const payload = {
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills,
  };

  return new Response(JSON.stringify(payload, null, 2) + '\n', {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
