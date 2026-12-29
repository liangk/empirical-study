#!/usr/bin/env node
/**
 * Step 1: find the scanned commit for a repository whose candidate does not
 * reproduce. Study 03 cloned afresh, so the commit was the tip of the default
 * branch at that moment. The candidate is wrong when the default branch has
 * changed since, or when commits with older dates were pushed later.
 *
 * Usage:
 *   node scripts/find-commit.js <index> [--depth N]   default 60 commits per branch
 *   node scripts/find-commit.js <index> --days N      every commit of the N days
 *                                                     before, side lines included
 *
 * Looks at every branch except bot ones, takes the N commits before cloned_before, and
 * scores each by file list alone: how far its file count is from Study 03's
 * and how many files with a published finding it lacks. Prints the best ones;
 * scan-repo.js then decides. A match goes into data/pin-overrides.tsv.
 *
 * Env: FIND_WORK  directory for the blobless clones (default <os tmpdir>/m03-find)
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { tsv, corpus, rawFile, STUDY } = require('./lib');

const index = process.argv[2];
const d = process.argv.indexOf('--depth');
const DEPTH = d > 0 ? process.argv[d + 1] : '60';
const WORK = process.env.FIND_WORK || path.join(os.tmpdir(), 'm03-find');
const pin = tsv('study03-commits.tsv').find((r) => r.index === index);
const row = corpus.find((r) => r.index === index);
const copy = tsv('url-overrides.tsv').find((r) => r.index === index);
const dir = path.join(WORK, `${index}.git`);
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString().trim();
if (!fs.existsSync(dir)) {
  fs.mkdirSync(WORK, { recursive: true });
  execFileSync('git', ['clone', '-q', '--mirror', '--filter=blob:none', copy ? copy.clone_from : pin.url, `${dir}.part`], { stdio: 'inherit' });
  fs.renameSync(`${dir}.part`, dir);
}

const s = JSON.parse(fs.readFileSync(path.join(STUDY, 'results', 'scan-2026-02-15T21-28-19-270Z.json'), 'utf8')).results[Number(index) - 1];
const wanted = new Set(s.issues.map((i) => i.filePath.slice(s.repoName.length + 1)));
const SKIP = /(^|\/)(node_modules|\.git|dist|build|coverage|\.next|\.nuxt|vendor|__pycache__|\.cache|\.output|out|public|static|\.angular|\.svelte-kit|storybook-static)(\/|$)/;

// The file list says nothing about sizes: allow for the files the last scan
// attempt dropped for being too large.
let want = s.filesScanned;
try { want += JSON.parse(fs.readFileSync(rawFile(pin), 'utf8')).old.skipped.oversize; } catch { /* not scanned yet */ }

const memo = new Map();
function score(commit) {
  const tree = git('rev-parse', `${commit}^{tree}`);
  if (!memo.has(tree)) {
    const files = new Set(git('ls-tree', '-r', '--name-only', '-z', commit).split('\0').filter((f) => /\.(js|ts|jsx|tsx|mjs|vue)$/i.test(f) && !SKIP.test(f)));
    memo.set(tree, { files: files.size, lacking: [...wanted].filter((f) => !files.has(f)).length });
  }
  return memo.get(tree);
}

const refs = git('for-each-ref', '--format=%(refname)', 'refs/heads').split('\n')
  .filter((r) => r && !/dependabot|renovate|changeset-release|snyk/i.test(r));
const seen = new Map();
const days = process.argv.indexOf('--days');
const since = days > 0 ? new Date(Date.parse(row.cloned_before) - process.argv[days + 1] * 864e5).toISOString() : null;
for (const ref of refs) {
  let line;
  try { line = git('log', ...(since ? [`--since=${since}`] : ['--first-parent', '-n', DEPTH]), '--format=%H %cI', `--before=${row.cloned_before}`, ref).split('\n').filter(Boolean); } catch { continue; }
  for (const l of line) {
    const [c, at] = l.split(' ');
    if (!seen.has(c)) seen.set(c, { c, at, refs: [ref.replace(/^refs\/heads\//, '')], ...score(c) });
    else if (seen.get(c).refs.length < 3) seen.get(c).refs.push(ref.replace(/^refs\/heads\//, ''));
  }
}
const best = [...seen.values()].map((x) => ({ ...x, off: Math.abs(x.files - want) }))
  .sort((a, b) => a.lacking - b.lacking || a.off - b.off || (a.at < b.at ? 1 : -1));
console.log(`${index} ${pin.repo}: want ${want} files (${s.filesScanned} scanned), ${wanted.size} files with findings; ${seen.size} commits on ${refs.length} refs`);
for (const x of best.slice(0, 8)) console.log(`  ${x.c} ${x.at} files ${x.files} lacking ${x.lacking} [${x.refs.join(', ')}]${x.c === pin.candidate_commit ? ' <- candidate' : ''}`);
