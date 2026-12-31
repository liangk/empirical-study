#!/usr/bin/env node
/**
 * The second held-out set: every repository that stories 03 to 07 have a commit for and that is in
 * neither of the first two sets. The rule is in eval/criteria.md (second amendment).
 *
 * Usage: STORIES=<stories/> SECOND=<folder for the checkouts> node scripts/second-set.js
 * Writes data/second-commits.tsv. Of several commits the newest is taken.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const HERE = path.join(__dirname, '..');
const STORIES = path.resolve(process.env.STORIES);
const SECOND = path.resolve(process.env.SECOND);
const table = (f) => { const [h, ...l] = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map((x) => x.split('\t')); return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i] || '']))); };
const used = new Set([...table(path.join(HERE, '../08-loops/data/apps-corpus.tsv')).filter((r) => r.outcome === 'in'), ...table(path.join(HERE, 'data/study07-commits.tsv'))].map((r) => r.repo.toLowerCase()));
const pool = new Map();
for (const [file, commit] of [['07-redos/data/study10-commits.tsv', 'commit'], ['05-resource-leaks/data/study06-commits.tsv', 'candidate_commit'], ['06-memory-leaks/data/study03-commits.tsv', 'candidate_commit'], ['04-blocking-io/data/study02-commits.tsv', 'candidate_commit'], ['03-large-payloads/data/study09-commits.tsv', 'commit']]) {
  for (const r of table(path.join(STORIES, file))) {
    const k = r.repo.toLowerCase();
    if (!k.includes('/') || used.has(k) || !/^[0-9a-f]{40}$/.test(r[commit])) continue;
    if (!pool.has(k)) pool.set(k, { repo: r.repo, commits: [] });
    if (!pool.get(k).commits.some((c) => c.commit === r[commit])) pool.get(k).commits.push({ commit: r[commit], story: file.slice(0, 2) });
  }
}
const git = (cwd, ...a) => new Promise((ok) => {
  const p = spawn('git', ['-c', 'core.symlinks=false', '-c', 'gc.auto=0', ...a], { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  const t = setTimeout(() => p.kill(), 300000);
  p.on('exit', (code) => { clearTimeout(t); ok({ ok: code === 0, out: out.trim(), err: err.trim().split('\n').pop().slice(0, 100) }); });
});
async function one({ repo, commits }) {
  const name = repo.replace('/', '__'), dir = path.join(SECOND, name), log = path.join(SECOND, `${name}.json`);
  if (fs.existsSync(log)) return JSON.parse(fs.readFileSync(log, 'utf8'));
  const o = { repo, commit: '', committed_at: '', from_story: '', status: '' };
  fs.mkdirSync(dir, { recursive: true });
  await git(dir, 'init', '-q'); await git(dir, 'remote', 'add', 'origin', `https://github.com/${repo}`);
  let last = '';
  for (const c of commits) {
    const f = await git(dir, 'fetch', '-q', '--depth', '1', '--filter=tree:0', 'origin', c.commit);
    if (!f.ok) { last = f.err; continue; }
    const at = (await git(dir, 'log', '-1', '--format=%cI', c.commit)).out;
    if (!o.commit || Date.parse(at) > Date.parse(o.committed_at)) Object.assign(o, { commit: c.commit, committed_at: at, from_story: c.story });
  }
  if (!o.commit) o.status = `failed: ${last}`;
  else {
    await git(dir, 'sparse-checkout', 'set', '--no-cone', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mts', '*.mjs', '*.cjs', '*.vue', '*.svelte', 'package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.babelrc');
    const c = await git(dir, 'checkout', '-q', '-f', o.commit);
    o.status = c.ok ? 'in' : `failed: ${c.err}`;
  }
  fs.writeFileSync(log, JSON.stringify(o));
  return o;
}
(async () => {
  const list = [...pool.values()].sort((a, b) => a.repo.toLowerCase().localeCompare(b.repo.toLowerCase()));
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: Number(process.env.JOBS || 8) }, async () => { for (let i; (i = next++) < list.length;) out[i] = await one(list[i]); }));
  const head = ['repo', 'commit', 'committed_at', 'from_story', 'status'];
  fs.writeFileSync(path.join(HERE, 'data/second-commits.tsv'), [head, ...out.map((r) => head.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');
  console.log(out.length, 'considered,', out.filter((o) => o.status === 'in').length, 'in');
})();
