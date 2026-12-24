#!/usr/bin/env node
/**
 * Check out every usable repository at its Step 1 commit and prune it to what
 * either walker reads, for split-round0.js and later rounds.
 *
 * Usage: KEEP=<dir> node scripts/keep-trees.js [--parallel N]
 *
 * Run this in a cloud workspace, not on a laptop: 359 repositories, several
 * GB before pruning. Each one is fetched at depth 1 at its commit; `.git` and
 * `node_modules` are removed, and every regular file that is not JS/TS is
 * deleted. Kept: .js .ts .jsx .tsx .mjs .cjs (core-engine) plus .mts .cts
 * (Study 06's glob), and package.json. Neither walker reads anything else, so
 * a scan of the pruned tree equals a scan of the checkout; split-round0.js
 * --check verifies that against Step 1's findings. Symbolic links are left
 * as they are. Finished repositories are marked with `.pruned` (holding the
 * commit) and skipped on a rerun.
 *
 * KEEP must not start with a dot or sit under a dot directory: Study 06's
 * glob skips dot directories.
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const KEEP = process.env.KEEP;
if (!KEEP) { console.error('set KEEP=<dir>'); process.exit(1); }
const usable = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'results', 'raw', '_usable.json'), 'utf8'));
const pi = process.argv.indexOf('--parallel');
const N = pi > 0 ? Number(process.argv[pi + 1]) : 1;
const KEEP_EXT = new Set(['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.mts', '.cts']);
const KEEP_NAME = new Set(['package.json', '.pruned']);
const slugOf = (repo) => repo.replace(/\//g, '__');

function prune(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') { fs.rmSync(p, { recursive: true, force: true }); continue; }
      prune(p);
      if (fs.readdirSync(p).length === 0) fs.rmdirSync(p);
    } else if (!KEEP_EXT.has(path.extname(e.name)) && !KEEP_NAME.has(e.name)) fs.rmSync(p, { force: true });
  }
}

function fetchOne({ repo, url, commit }) {
  return new Promise((resolve) => {
    const dir = path.join(KEEP, slugOf(repo));
    if (fs.existsSync(path.join(dir, '.pruned'))) return resolve(`skip ${repo}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
    try { git('init', '-q'); git('remote', 'add', 'origin', url); } catch { return resolve(`FAIL ${repo} init`); }
    const f = spawn('git', ['-C', dir, '-c', 'pack.threads=1', 'fetch', '-q', '--depth', '1', 'origin', commit], { stdio: 'ignore' });
    f.on('exit', (code) => {
      if (code) return resolve(`FAIL ${repo} fetch`);
      try {
        // A checkout that fails part way (a path the platform cannot write)
        // still leaves the rest of the tree; record it and keep going.
        let partial = false;
        try { git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD'); } catch { partial = true; }
        prune(dir);
        fs.writeFileSync(path.join(dir, '.pruned'), `${commit}${partial ? ' partial-checkout' : ''}\n`);
        resolve(`ok ${repo}`);
      } catch { resolve(`FAIL ${repo} prune`); }
    });
  });
}

(async () => {
  const queue = [...usable];
  let done = 0;
  const worker = async () => { while (queue.length) console.log(`${++done}/${usable.length}\t${await fetchOne(queue.shift())}`); };
  await Promise.all(Array.from({ length: N }, worker));
})();
