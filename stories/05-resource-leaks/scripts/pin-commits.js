#!/usr/bin/env node
/**
 * Recover the commit Study 06 scanned for each clone.
 *
 * Study 06 cloned with --depth 1 --single-branch into
 * studies/06-resource-leaks/.repos/<label> and that directory no longer
 * exists, so there is no HEAD to read. The scanner reused an existing clone,
 * so each clone's commit was fixed by the first run that made it, and
 * data/corpus.tsv carries that run's end time as `cutoff`. The candidate is
 * the last commit on the default branch's first-parent line committed before
 * the cutoff (without --first-parent, rev-list picks by date across every
 * ancestor and can land on a side-branch commit merged later; see
 * stories/04-blocking-io, nestjs/nest).
 *
 * The cutoff is an upper bound only. Study 06 was scaffolded on 2026-03-16
 * and earlier runs may have left clones that runs 1-6 reused, so the clone can
 * be older than the cutoff. This is a candidate, not a pin: Step 1 confirms
 * each one by rerunning Study 06's detector and matching its findings, and
 * searches neighbouring commits when it does not match.
 *
 * One entry per clone directory: rows that share a label (same clone) are
 * pinned once; rows with the same URL under different labels were separate
 * clones and are pinned separately, from one cached bare repository.
 *
 * The bare repositories are treeless (--filter=tree:0): enough for rev-list
 * and commit dates, small enough to fetch all 359 in one sitting.
 *
 * Usage:
 *   node scripts/pin-commits.js [--limit N] [--parallel N]
 *
 * Env:
 *   PIN_WORK  directory for the bare clones (default <os tmpdir>/r06-pin)
 *
 * Writes data/study06-commits.tsv:
 *   index, repo, url, branch, cutoff, candidate_commit, committed_at,
 *   commits_after_cutoff, status
 */

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const run = promisify(execFile);

const WORK = process.env.PIN_WORK || path.join(require('os').tmpdir(), 'r06-pin');
const CORPUS = path.join(__dirname, '..', 'data', 'corpus.tsv');
const OUT = path.join(__dirname, '..', 'data', 'study06-commits.tsv');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const LIMIT = opt('--limit', Infinity);
const PARALLEL = opt('--parallel', 6);

const [header, ...lines] = fs.readFileSync(CORPUS, 'utf8').trim().split(/\r?\n/);
const cols = header.split('\t');
const corpus = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])))
  .filter((r) => r.shared_clone !== 'yes')
  .slice(0, LIMIT);

const git = (cwd, ...a) => run('git', a, { cwd, maxBuffer: 1 << 26 }).then((r) => r.stdout.trim());
const norm = (u) => u.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');

// One fetch per URL, even when two workers want it at once.
const fetching = new Map();
function bare(url) {
  const key = norm(url);
  if (!fetching.has(key)) {
    const dir = path.join(WORK, key.replace(/^https:\/\/github\.com\//, '').replace('/', '__') + '.git');
    fetching.set(key, (async () => {
      if (!fs.existsSync(dir)) {
        await run('git', ['clone', '-q', '--bare', '--filter=tree:0', '--single-branch', url, dir],
          { maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      }
      return dir;
    })());
  }
  return fetching.get(key);
}

async function pin(row) {
  const base = [row.index, row.repo, row.url];
  try {
    const dir = await bare(row.url);
    const branch = await git(dir, 'symbolic-ref', '--short', 'HEAD');
    const commit = await git(dir, 'rev-list', '-1', '--first-parent', `--before=${row.cutoff}`, 'HEAD');
    if (!commit) return [...base, branch, row.cutoff, '', '', '', 'no_commit_before_cutoff'];
    const at = await git(dir, 'log', '-1', '--format=%cI', commit);
    const after = await git(dir, 'rev-list', '--count', '--first-parent', `${commit}..HEAD`);
    return [...base, branch, row.cutoff, commit, at, after, 'candidate'];
  } catch (e) {
    const msg = String(e.stderr || e.message).split('\n').filter(Boolean)[0].slice(0, 120);
    return [...base, '', row.cutoff, '', '', '', `clone_failed: ${msg}`];
  }
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const out = new Array(corpus.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < corpus.length) {
      const i = next++;
      out[i] = await pin(corpus[i]);
      console.log(`${i + 1}/${corpus.length} ${out[i][1]} ${out[i][8]} ${out[i][5].slice(0, 12)}`);
    }
  }));
  const head = ['index', 'repo', 'url', 'branch', 'cutoff', 'candidate_commit', 'committed_at', 'commits_after_cutoff', 'status'];
  fs.writeFileSync(OUT, [head, ...out].map((r) => r.join('\t')).join('\n') + '\n');
  const ok = out.filter((r) => r[8] === 'candidate').length;
  console.log(`candidates ${ok}/${out.length}; wrote ${path.relative(process.cwd(), OUT)}`);
})();
