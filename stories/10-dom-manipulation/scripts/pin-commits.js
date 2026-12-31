#!/usr/bin/env node
/**
 * Recover the commit Study 08 scanned in each repository, and prove it.
 *
 * No commit was recorded and the clones are gone. The scan ended at 2026-04-27T07:41:51Z (the
 * findings file's modification time), so the candidate is the last commit on the default branch
 * before that. It counts as pinned only if Study 08's detector, unchanged, gives the same findings
 * (file, line, category). If not, up to 8 earlier commits are tried, because the clones may be from
 * an earlier run.
 *
 * The detector stops at the first file in which a name is declared twice, and Study 08 then left the
 * rest of that repository out. Here such a file is skipped and counted (`crashed`), so a repository
 * where that happened can have more findings than were published, and never matches exactly.
 *
 * Usage: STUDY08=<study folder with results/> DETECTOR=<compiled dom-pattern-detector.js> \
 *        WORK=<dir outside git> node scripts/pin-commits.js one <owner/repo>
 *        ... node scripts/pin-commits.js all      writes data/study08-commits.tsv
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const STUDY = path.resolve(process.env.STUDY08);
const WORK = path.resolve(process.env.WORK);
const DETECTOR = path.resolve(process.env.DETECTOR);
const END = '2026-04-27T07:41:51Z';
const BACK = Number(process.env.BACK || 8);
// The default branch has changed since April in these.
const BRANCH = { 'processing/p5.js': 'v1', 'jacomyal/sigma.js': 'archive/v3', 'appwrite/appwrite': '1.9.x' };
const one = (prefix) => JSON.parse(fs.readFileSync(path.join(STUDY, 'results', fs.readdirSync(path.join(STUDY, 'results')).find((f) => f.startsWith(prefix))), 'utf8'));

function repos() {
  const failed = new Set(one('scan-errors').filter((e) => /not found/i.test(e.error)).map((e) => e.repo));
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
  const { detectDomPatterns } = require(DETECTOR);
  // The walk of Study 08's scanner.ts.
  const files = globSync('**/*.{js,jsx,ts,tsx,mjs,vue}', { cwd: dir, absolute: true, nocase: true, ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*', '**/__tests__/**', '**/storybook-static/**', '**/.next/**', '**/.nuxt/**'] });
  let crashed = 0;
  const got = files.flatMap((f) => { try { return detectDomPatterns(f).map((x) => key({ file: path.relative(dir, f), line: x.line, category: x.category })); } catch { crashed++; return []; } });
  const left = new Map();
  for (const k of want) left.set(k, (left.get(k) || 0) + 1);
  let same = 0;
  for (const k of got) if (left.get(k)) { left.set(k, left.get(k) - 1); same++; }
  return { files: files.length, crashed, got: got.length, same, exact: got.length === want.length && same === want.length };
}

function run(repo) {
  const times = repos().get(repo);
  const all = one('findings').filter((f) => f.repo === repo).map((f) => key({ file: f.file.replace(/\\/g, '/').split('/.repos/')[1].split('/').slice(2).join('/'), line: f.line, category: f.category }));
  const want = times > 1 ? all.slice(0, all.length / times) : all;
  const dir = path.join(WORK, repo.replace('/', '__'));
  const o = { repo, listed: times, commit: '', committed_at: '', commits_tried: 0, files: '', crashed: '', findings_published: want.length, findings: '', matched: '', status: '' };
  try {
    if (!fs.existsSync(path.join(dir, '.git'))) {
      fs.mkdirSync(dir, { recursive: true });
      const url = `https://github.com/${repo}`;
      try { git(WORK, 'clone', '-q', '--filter=tree:0', '--no-checkout', '--single-branch', '--shallow-since=2026-04-12', url, dir); }
      catch { fs.rmSync(dir, { recursive: true, force: true }); git(WORK, 'clone', '-q', '--filter=tree:0', '--no-checkout', '--single-branch', '--depth', '1', url, dir); }
      git(dir, 'sparse-checkout', 'set', '--no-cone', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mts', '*.mjs', '*.cjs', '*.vue', '*.svelte', '*.html', 'package.json');
    }
    if (BRANCH[repo]) git(dir, 'fetch', '-q', '--filter=tree:0', '--shallow-since=2025-01-01', 'origin', BRANCH[repo]);
    let commits = git(dir, 'rev-list', '--first-parent', `--max-count=${BACK + 1}`, `--before=${END}`, BRANCH[repo] ? 'FETCH_HEAD' : 'origin/HEAD').split('\n').filter(Boolean);
    if (!commits.length) {   // the last commit before the end is older than the shallow clone reaches
      git(dir, 'fetch', '-q', '--filter=tree:0', '--shallow-since=2015-01-01', 'origin', BRANCH[repo] || 'HEAD');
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
    Object.assign(o, { commit: best.commit, committed_at: git(dir, 'log', '-1', '--format=%cI', best.commit), files: best.files, crashed: best.crashed, findings: best.got, matched: best.same, status: best.exact ? 'pinned' : best.crashed && best.same === want.length ? 'pinned, crashed' : 'not_reproduced' });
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
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'study08-commits.tsv'), [head, ...out.map((r) => head.map((c) => r[c] ?? ''))].map((r) => r.join('\t')).join('\n') + '\n');
  const n = {}; for (const o of out) n[o.status] = (n[o.status] || 0) + 1; console.log(n);
})();
