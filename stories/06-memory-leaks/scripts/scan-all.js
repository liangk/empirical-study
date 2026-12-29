#!/usr/bin/env node
/**
 * Step 1: run scan-repo.js over every repository Study 03 managed to clone.
 *
 * Usage:
 *   node scripts/scan-all.js [--parallel N] [--only index,...] [--redo] [--retry-failed] [--minutes N]
 *
 * Env: as for scan-repo.js, plus HEAP_MB (default 3072).
 *
 * Resumable: a repository with a result is skipped unless --redo is given, or
 * --retry-failed and it did not reproduce. --minutes stops starting new scans
 * after N minutes. Rows Study 03 failed to clone are not scanned.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { tsv, corpus, rawFile } = require('./lib');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const only = opt('--only') ? new Set(opt('--only').split(',')) : null;
const until = Date.now() + Number(opt('--minutes', 1e6)) * 60_000;
for (const v of ['OLD_JS', 'CORE_ENGINE']) if (!process.env[v]) { console.error(`set ${v} first (see README, Reproduce)`); process.exit(2); }

const status = new Map(corpus.map((r) => [r.index, r.status]));
const needsRun = (r) => {
  if (args.includes('--redo') || !fs.existsSync(rawFile(r))) return true;
  if (!args.includes('--retry-failed')) return false;
  try { return !JSON.parse(fs.readFileSync(rawFile(r), 'utf8')).reproduced; } catch { return true; }
};
const queue = tsv('study03-commits.tsv').filter((r) => r.candidate_commit && status.get(r.index) !== 'clone_failed' && (!only || only.has(r.index)) && needsRun(r));
console.log(`${queue.length} to scan`);

const runOne = (r) => new Promise((resolve) => {
  const child = spawn(process.execPath, [`--max-old-space-size=${process.env.HEAP_MB || 3072}`, path.join(__dirname, 'scan-repo.js'), r.index], { stdio: 'inherit' });
  child.on('error', (e) => { console.log(`${r.index}\t${r.repo}\tspawn failed: ${e.message}`); resolve(); });
  child.on('close', (code) => { if (code) console.log(`${r.index}\t${r.repo}\tCRASHED: exit ${code}, no result written`); resolve(); });
});

(async () => {
  let next = 0;
  const worker = async () => { while (next < queue.length && Date.now() < until) await runOne(queue[next++]); };
  await Promise.all(Array.from({ length: Number(opt('--parallel', 1)) }, worker));
  console.log(next < queue.length ? `stopped with ${queue.length - next} left` : 'done');
})();
