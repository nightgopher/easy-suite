/**
 * 检查并同步 skills-data/registry/skills.json 中标注了 upstream 的第三方技能。
 *
 * 用法：
 *   node scripts/sync-upstream-skills.mjs              # 默认只读检查上游是否有新提交
 *   node scripts/sync-upstream-skills.mjs --apply      # 拉取全部有更新的上游技能并更新 upstreamSha
 *   node scripts/sync-upstream-skills.mjs --apply weread-skills  # 仅同步指定技能
 */
import { mkdtemp, rm, cp, readFile, writeFile, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const REGISTRY_PATH = path.join(ROOT, 'skills-data/registry/skills.json');
const SKILLS_DIR = path.join(ROOT, 'skills');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const targets = new Set(args.filter((a) => !a.startsWith('--')));

function ghHeaders() {
  const headers = {
    'User-Agent': 'easy-suite-skill-sync',
    Accept: 'application/vnd.github+json',
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: ghHeaders(), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

async function resolveUpstreamHead(repo) {
  const meta = await fetchJson(`https://api.github.com/repos/${repo}`);
  const branch = meta.default_branch || 'main';
  const commit = await fetchJson(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`);
  return {
    branch,
    sha: commit.sha,
    date: (commit.commit?.committer?.date || meta.pushed_at || '').slice(0, 10),
  };
}

async function syncSkill(skill, head) {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), `easy-suite-skill-${skill.id}-`));
  try {
    const tarPath = path.join(tmpDir, 'upstream.tar.gz');
    const url = `https://api.github.com/repos/${skill.upstream}/tarball/${head.sha}`;
    const res = await fetch(url, { headers: ghHeaders(), signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`下载上游归档失败: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(tarPath, buf);

    const extractDir = path.join(tmpDir, 'extract');
    await execFileAsync('mkdir', ['-p', extractDir]);
    await execFileAsync('tar', ['-xzf', tarPath, '-C', extractDir]);

    const entries = await readdir(extractDir);
    if (entries.length === 0) throw new Error('上游归档为空');
    let srcDir = path.join(extractDir, entries[0]);
    if (skill.upstreamPath) {
      srcDir = path.join(srcDir, skill.upstreamPath);
    }

    // 安全门禁：目标目录必须包含 SKILL.md，避免上游重构目录导致误删技能入口
    try {
      await readFile(path.join(srcDir, 'SKILL.md'));
    } catch {
      throw new Error(`上游目录缺少 SKILL.md（请核对 upstreamPath: ${skill.upstreamPath || '<root>'}），已拒绝覆盖`);
    }

    const destDir = path.join(SKILLS_DIR, skill.id);
    await rm(destDir, { recursive: true, force: true });
    await cp(srcDir, destDir, {
      recursive: true,
      filter: (src) => path.basename(src) !== '.git',
    });

    skill.upstreamSha = head.sha;
    skill.lastUpdated = new Date().toISOString().slice(0, 10);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const skills = JSON.parse(await readFile(REGISTRY_PATH, 'utf8'));
  const tracked = skills.filter((s) => s.upstream && (targets.size === 0 || targets.has(s.id)));

  if (tracked.length === 0) {
    console.log('未找到匹配的上游跟踪技能。');
    return;
  }

  let updated = 0;
  let behind = 0;

  for (const skill of tracked) {
    try {
      const head = await resolveUpstreamHead(skill.upstream);
      const current = skill.upstreamSha || '';
      const status = !current ? 'UNPINNED' : current === head.sha ? 'UP-TO-DATE' : 'UPDATE-AVAILABLE';
      console.log(
        `${skill.id.padEnd(20)} ${status.padEnd(17)} local=${(current || '-').slice(0, 10).padEnd(10)} upstream=${head.sha.slice(0, 10)} (${head.date}) ${skill.upstream}${skill.upstreamPath ? '/' + skill.upstreamPath : ''}`,
      );
      if (status !== 'UP-TO-DATE') {
        behind += 1;
        if (apply) {
          await syncSkill(skill, head);
          updated += 1;
          console.log(`  ↳ 已同步 ${skill.id} 至 ${head.sha.slice(0, 10)}`);
        }
      }
    } catch (err) {
      console.error(`${skill.id.padEnd(20)} ERROR             ${String(err.message || err)}`);
    }
  }

  if (apply && updated > 0) {
    await writeFile(REGISTRY_PATH, JSON.stringify(skills, null, 2) + '\n', 'utf8');
    console.log(`\n已更新 ${updated} 个第三方技能并写回 skills-data/registry/skills.json`);
  } else if (!apply) {
    console.log(`\n检查完成：共 ${tracked.length} 个第三方技能，其中 ${behind} 个可同步更新（执行 --apply 即可拉取）。`);
  }
}

main();
