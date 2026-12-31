#!/usr/bin/env node
/**
 * Recover the commit Study 07 scanned in each repository, and prove it.
 *
 * No commit was recorded and the clones are gone. The scan ended at 2026-04-06T05:16:51Z (the
 * findings file's modification time), so the candidate is the last commit on the default branch
 * before that. It counts as pinned only if Study 07's detector, unchanged, gives the same findings
 * (file, line, category). If not, up to 5 earlier commits are tried, because the clones may be from
 * an earlier run.
 *
 * Usage: STUDY07=<study folder with results/> DETECTOR=<compiled bundle-bloat-detector.js> \
 *        WORK=<dir outside git> node scripts/pin-commits.js one <owner/repo>
 *        ... node scripts/pin-commits.js all      writes data/study07-commits.tsv
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const STUDY = path.resolve(process.env.STUDY07);
const WORK = path.resolve(process.env.WORK);
const DETECTOR = path.resolve(process.env.DETECTOR);
const END = '2026-04-06T05:16:51Z';
const BACK = Number(process.env.BACK || 5);
// The default branch has changed since April in these.
const BRANCH = { 'ToolJet/ToolJet': 'develop', 'openreplay/openreplay': 'dev' };
const one = (prefix) => JSON.parse(fs.readFileSync(path.join(STUDY, 'results', fs.readdirSync(path.join(STUDY, 'results')).find((f) => f.startsWith(prefix))), 'utf8'));

function repos() {
  const failed = new Set(one('scan-errors').map((e) => e.repo));
  const seen = new Map();
  for (const m of fs.readFileSync(path.join(STUDY, 'data', 'corpus.md'), 'utf8').matchAll(/^\|\s*\d+\s*\|\s*https?:\/\/github\.com\/([^/]+)\/([^/\s|]+)/gm)) {
    const r = `${m[1]}/${m[2]}`;
    if (!failed.has(r)) seen.set(r, (seen.get(r) || 0) + 1);   // a repository listed twice was scanned twice
  }
  return seen;
}
const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.symlinks=false', '-c', 'core.quotepath=off', ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const key = (f) => `${f.file}:${f.line}:${f.category}`;

function compare(dir, want) {
  const { globSync } = require(require.resolve('glob', { paths: [DETECTOR] }));
  const { detectBloat } = require(DETECTOR);
  // The walk of Study 07's scanner.ts.
  const files = globSync('**/*.{ts,tsx,js,jsx,mts,mjs}', { cwd: dir, absolute: true, nocase: true, ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*', '**/__tests__/**', '**/storybook-static/**', '**/.next/**', '**/.nuxt/**'] });
  const got = files.flatMap((f) => detectBloat(f).map((x) => key({ file: path.relative(dir, f), line: x.line, category: x.category })));
  const left = new Map();
  for (const k of want) left.set(k, (left.get(k) || 0) + 1);
  let same = 0;
  for (const k of got) if (left.get(k)) { left.set(k, left.get(k) - 1); same++; }
  return { files: files.length, got: got.length, same, exact: got.length === want.length && same === want.length };
}

function run(repo) {
  const times = repos().get(repo);
  const all = one('findings').filter((f) => f.repo === repo).map((f) => key({ file: f.file.replace(/\\/g, '/').split('/.repos/')[1].split('/').slice(2).join('/'), line: f.line, category: f.category }));
  const want = times > 1 ? all.slice(0, all.length / times) : all;
  const dir = path.join(WORK, repo.replace('/', '__'));
  const o = { repo, listed: times, commit: '', committed_at: '', commits_tried: 0, files: '', findings_published: want.length, findings: '', matched: '', status: '' };
  try {
    if (!fs.existsSync(path.join(dir, '.git'))) {
      fs.mkdirSync(dir, { recursive: true });
      const url = `https://github.com/${repo}`;
      try { git(WORK, 'clone', '-q', '--filter=tree:0', '--no-checkout', '--single-branch', '--shallow-since=2026-03-25', url, dir); }
      catch { fs.rmSync(dir, { recursive: true, force: true }); git(WORK, 'clone', '-q', '--filter=tree:0', '--no-checkout', '--single-branch', '--depth', '1', url, dir); }
      git(dir, 'sparse-checkout', 'set', '--no-cone', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mts', '*.mjs', '*.cjs', '*.vue', '*.svelte', 'package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bower.json', 'webpack*', 'vite*', 'angular.json');
    }
    if (BRANCH[repo]) git(dir, 'fetch', '-q', '--filter=tree:0', '--shallow-since=2026-03-25', 'origin', BRANCH[repo]);
    let commits = git(dir, 'rev-list', '--first-parent', `--max-count=${BACK + 1}`, `--before=${END}`, BRANCH[repo] ? 'FETCH_HEAD' : 'origin/HEAD').split('\n').filter(Boolean);
    if (!commits.length) {   // the last commit before the end is older than the shallow clone reaches
      git(dir, 'fetch', '-q', '--filter=tree:0', '--shallow-since=2024-01-01', 'origin', 'HEAD');
      commits = git(dir, 'rev-list', '--first-parent', `--max-count=${BACK + 1}`, `--before=${END}`, 'FETCH_HEAD').split('\n').filter(Boolean);
    }
    if (!commits.length) throw new Error('no commit before the end of the scan');
    let best = null;
    for (const c of commits) {
      git(dir, 'checkout', '-q', '-f', c);
      const res = compare(dir, want);
      o.commits_tried++;
      const score = (r) => r.same * 2 - r.got;
      if (!best || res.exact || score(res) > score(best)) best = { commit: c, ...res };
      if (res.exact) break;
    }
    if (git(dir, 'rev-parse', 'HEAD') !== best.commit) git(dir, 'checkout', '-q', '-f', best.commit);
    Object.assign(o, { commit: best.commit, committed_at: git(dir, 'log', '-1', '--format=%cI', best.commit), files: best.files, findings: best.got, matched: best.same, status: best.exact ? 'pinned' : 'not_reproduced' });
  } catch (e) { o.status = `failed: ${String(e.stderr || e.message).trim().split('\n').pop().slice(0, 100)}`; }
  fs.writeFileSync(path.join(WORK, `${repo.replace('/', '__')}.json`), JSON.stringify(o));
  return o;
}

if (process.argv[2] === 'one') console.log(JSON.stringify(run(process.argv[3])));
else (async () => {
  const list = [...repos().keys()];
  const todo = list.filter((r) => !fs.existsSync(path.join(WORK, `${r.replace('/', '__')}.json`)));
  const next = async () => {
    for (let r; (r = todo.shift());) await new Promise((ok) => {
      const p = spawn(process.execPath, ['--max-old-space-size=4000', __filename, 'one', r], { stdio: ['ignore', 'inherit', 'inherit'] });
      p.on('exit', ok);
    });
  };
  await Promise.all(Array.from({ length: Number(process.env.JOBS || 6) }, next));
  const out = list.map((r) => { const f = path.join(WORK, `${r.replace('/', '__')}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { repo: r, status: 'no result' }; });
  const head = Object.keys(out.find((o) => o.commit));
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'study07-commits.tsv'), [head, ...out.map((r) => head.map((c) => r[c] ?? ''))].map((r) => r.join('\t')).join('\n') + '\n');
  const n = {}; for (const o of out) n[o.status] = (n[o.status] || 0) + 1; console.log(n);
})();
