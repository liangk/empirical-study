#!/usr/bin/env node
/**
 * Recover the commit Study 03 scanned for each row of data/corpus.tsv.
 *
 * Study 03 deleted each clone after scanning it and recorded no commit, but
 * corpus.tsv bounds when each clone was made (cloned_after, cloned_before; at
 * most 63 minutes apart). The candidate is the last commit on the default
 * branch's first-parent line committed before cloned_before. If the last
 * commit before cloned_after is a different one, something landed inside the
 * window and either could be the scanned commit: status `window`.
 *
 * This is a candidate, not a pin. Step 1 confirms each one by rerunning Study
 * 03's detector and matching its findings and its file count.
 *
 * Duplicate rows are not pinned again: the rows of one URL reported the same
 * file count every time. Two URLs can still be one repository (GitHub
 * redirects renamed ones), so rows whose candidate commit is the same are
 * reported at the end and marked in `same_commit_as`.
 *
 * data/url-overrides.tsv names another place to clone from for repositories
 * that have left GitHub since the scan. Those copies are third-party, so their
 * candidates carry the status suffix `_from_copy` and rest entirely on Step 1's
 * match.
 *
 * The bare repositories are treeless (--filter=tree:0), one per URL.
 *
 * Usage:
 *   node scripts/pin-commits.js [--limit N] [--parallel N]
 *
 * Env:
 *   PIN_WORK  directory for the bare clones (default <os tmpdir>/m03-pin)
 *
 * Writes data/study03-commits.tsv.
 */

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const run = promisify(execFile);

const WORK = process.env.PIN_WORK || path.join(os.tmpdir(), 'm03-pin');
const CORPUS = path.join(__dirname, '..', 'data', 'corpus.tsv');
const OVERRIDES = path.join(__dirname, '..', 'data', 'url-overrides.tsv');
const OUT = path.join(__dirname, '..', 'data', 'study03-commits.tsv');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const LIMIT = opt('--limit', Infinity);
const PARALLEL = opt('--parallel', 6);

const [header, ...lines] = fs.readFileSync(CORPUS, 'utf8').trim().split(/\r?\n/);
const cols = header.split('\t');
const corpus = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])))
  .filter((r) => !r.duplicate_of).slice(0, LIMIT);

const copies = new Map(!fs.existsSync(OVERRIDES) ? [] : fs.readFileSync(OVERRIDES, 'utf8').trim().split(/\r?\n/).slice(1)
  .map((l) => l.split('\t')).map((c) => [c[0], c[2]]));

const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
const git = (cwd, ...a) => run('git', a, { cwd, env, maxBuffer: 1 << 26 }).then((r) => r.stdout.trim());

async function bare(url) {
  const slug = url.replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/+$/g, '').replace('/', '__');
  const dir = path.join(WORK, `${slug}.git`);
  if (!fs.existsSync(dir)) {
    // Clone beside it and rename, so an interrupted clone is never reused.
    const tmp = `${dir}.part`;
    fs.rmSync(tmp, { recursive: true, force: true });
    await run('git', ['clone', '-q', '--bare', '--filter=tree:0', '--single-branch', url, tmp], { env, maxBuffer: 1 << 26 });
    fs.renameSync(tmp, dir);
  }
  return dir;
}

async function pin(r) {
  const out = { index: r.index, repo: r.repo, url: r.url, branch: '', cloned_before: r.cloned_before, candidate_commit: '', committed_at: '', in_window: '', commits_after: '', same_commit_as: '', status: '' };
  try {
    const copy = copies.get(r.index);
    const dir = await bare(copy || r.url);
    out.branch = await git(dir, 'symbolic-ref', '--short', 'HEAD');
    const at = (t) => git(dir, 'rev-list', '-1', '--first-parent', `--before=${t}`, 'HEAD');
    const [late, early] = [await at(r.cloned_before), await at(r.cloned_after)];
    if (!late) { out.status = 'no_commit_before'; return out; }
    out.candidate_commit = late;
    out.committed_at = await git(dir, 'log', '-1', '--format=%cI', late);
    out.in_window = late === early ? 0 : await git(dir, 'rev-list', '--count', '--first-parent', early ? `${early}..${late}` : late);
    out.commits_after = await git(dir, 'rev-list', '--count', '--first-parent', `${late}..HEAD`);
    out.status = (late === early ? 'candidate' : 'window') + (copy ? '_from_copy' : '');
  } catch (e) {
    const lines = String(e.stderr || e.message).split('\n').filter(Boolean);
    out.status = `clone_failed: ${(lines.find((l) => /fatal|not found/i.test(l)) || lines[0]).slice(0, 120)}`;
  }
  return out;
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const out = new Array(corpus.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < corpus.length) {
      const i = next++;
      out[i] = await pin(corpus[i]);
      console.log(`${i + 1}/${corpus.length} ${out[i].repo} ${out[i].status} ${out[i].candidate_commit.slice(0, 12)}`);
    }
  }));
  const seen = new Map();
  for (const r of out) {
    if (!r.candidate_commit) continue;
    if (seen.has(r.candidate_commit)) r.same_commit_as = seen.get(r.candidate_commit);
    else seen.set(r.candidate_commit, r.index);
  }
  const head = Object.keys(out[0]);
  fs.writeFileSync(OUT, [head, ...out.map((r) => head.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');
  const n = out.reduce((a, r) => { const k = r.status.split(':')[0]; a[k] = (a[k] || 0) + 1; return a; }, {});
  console.log(JSON.stringify(n), `same repository under another URL: ${out.filter((r) => r.same_commit_as).length}`);
})();
