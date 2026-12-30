#!/usr/bin/env node
/**
 * Recover the commit Study 04 scanned in each JavaScript repository, and prove it.
 *
 * The clones were deleted and no commit was recorded. The scan skipped a repository it
 * had already cloned, so only the latest possible time is known: the end of the first
 * scan that had it. The candidate is the last commit on the default branch before then.
 * It counts as pinned only if Study 04's detector, unchanged, gives the same number of
 * files and the same findings (file, line, kind). If not, up to --back earlier commits
 * are tried.
 *
 * Usage: STUDY04=<...> DETECTOR=<compiled js-loop-detector.js> WORK=<dir outside git> \
 *        node scripts/pin-commits.js [--back N] [owner/repo ...]
 * Writes data/study04-commits.tsv (only when run on every repository).
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const STUDY = path.resolve(process.env.STUDY04 || path.join(__dirname, '..', '..', '..', 'studies', '04-loop-performance'));
const WORK = process.env.WORK;
const { detectIssues } = require(path.resolve(process.env.DETECTOR));
const args = process.argv.slice(2);
const b = args.indexOf('--back');
const BACK = b >= 0 ? Number(args.splice(b, 2)[1]) : 15;
const FIRST = 'realworld-2026-02-18T22-31-09-822Z.json', SECOND = 'realworld-2026-02-19T06-34-17-028Z.json';
const load = (f) => JSON.parse(fs.readFileSync(path.join(STUDY, 'results', f), 'utf8')).filter((r) => r.repo.language === 'JS');
const early = new Set(load(FIRST).map((r) => r.repo.name));

// The default branch has changed since February in these two.
const BRANCH = { 'parcel-bundler/parcel': 'v2', 'processing/p5.js': 'v1' };

const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.symlinks=false', ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// The walk of Study 04's profiler.ts.
const EXTS = ['.js', '.ts', '.jsx', '.tsx', '.mjs'];
const SKIP = new Set(['node_modules', '.git', 'dist', 'build']);
function walk(d, out = []) {
  for (const e of fs.readdirSync(d)) {
    if (SKIP.has(e)) continue;
    const full = path.join(d, e);
    const s = fs.statSync(full, { throwIfNoEntry: false });
    if (!s) continue;
    if (s.isDirectory()) walk(full, out);
    else if (EXTS.includes(path.extname(e))) out.push(full);
  }
  return out;
}
const key = (file, line, kind) => `${file}:${line}:${kind}`;
function compare(dir, r) {
  const files = walk(dir);
  const want = r.profiles.map((p) => key(p.filePath.replace(/\\/g, '/').split('/.repos/')[1].split('/').slice(1).join('/'), p.lineNumber, p.patternType));
  const got = files.flatMap((f) => detectIssues(f).map((i) => key(path.relative(dir, f), i.line, i.kind)));
  const left = new Map();
  for (const k of want) left.set(k, (left.get(k) || 0) + 1);
  let same = 0;
  for (const k of got) if (left.get(k)) { left.set(k, left.get(k) - 1); same++; }
  return { files: files.length, got: got.length, same, exact: files.length === r.filesScanned && got.length === want.length && same === want.length };
}

const list = load(SECOND).filter((r) => !args.length || args.includes(r.repo.name));
const out = [];
for (const r of list) {
  const before = early.has(r.repo.name) ? '2026-02-18T22:31:09Z' : '2026-02-19T06:34:17Z';
  const dir = path.join(WORK, r.repo.name.replace('/', '__'));
  if (!fs.existsSync(path.join(dir, '.git'))) git(WORK, 'clone', '-q', '--filter=blob:none', '--no-checkout', '--single-branch', r.repo.url, dir);
  const branch = BRANCH[r.repo.name];
  if (branch) git(dir, 'fetch', '-q', '--filter=blob:none', 'origin', branch);
  const tip = branch ? 'FETCH_HEAD' : 'origin/HEAD';
  const commits = git(dir, 'rev-list', '--first-parent', `--max-count=${BACK + 1}`, `--before=${before}`, tip).split('\n');
  let best = null, tried = 0;
  for (const c of commits) {
    git(dir, 'checkout', '-q', '-f', c);
    git(dir, 'clean', '-qfdx');
    const res = compare(dir, r);
    tried++;
    if (!best || res.same - Math.abs(res.got - res.same) > best.same - Math.abs(best.got - best.same) || res.exact) best = { commit: c, ...res };
    if (res.exact) break;
  }
  git(dir, 'checkout', '-q', '-f', best.commit);
  out.push({ repo: r.repo.name, branch: branch || 'default', commit: best.commit, committed_at: git(dir, 'log', '-1', '--format=%cI'), before, commits_tried: tried, files_published: r.filesScanned, files: best.files, findings_published: r.profiles.length, findings: best.got, matched: best.same, status: best.exact ? 'pinned' : 'not_reproduced' });
  console.log(JSON.stringify(out[out.length - 1]));
}
const head = Object.keys(out[0]);
if (!args.length) fs.writeFileSync(path.join(__dirname, '..', 'data', 'study04-commits.tsv'), [head, ...out.map((r) => head.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');
