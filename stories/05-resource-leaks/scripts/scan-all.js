#!/usr/bin/env node
/**
 * Step 1: run scan-repo.js over every clone in data/study06-commits.tsv
 * (364: rows sharing a label are one clone and are checked together).
 *
 * Usage:
 *   node scripts/scan-all.js [--parallel N] [--only owner/name,...] [--redo] [--retry-errors]
 *
 * Env: as for scan-repo.js (OLD_JS, CORE_ENGINE, WORK, PIN_WORK, NEIGHBOURS), plus
 *   HEAP_MB  heap cap for each scan-repo.js process (default 4096)
 *
 * Resumable: a clone that already has results/raw/<slug>.json is skipped
 * unless --redo is given, or --retry-errors and that result is an error.
 * Default parallelism is 1 (see stories/04-blocking-io/scripts/scan-all.js:
 * large monorepos side by side exhausted the machine's memory).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'results', 'raw');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const parallel = Number(opt('--parallel') || 1);
const only = opt('--only') ? new Set(opt('--only').split(',')) : null;
const redo = args.includes('--redo');
const retryErrors = args.includes('--retry-errors');
const HEAP_MB = Number(process.env.HEAP_MB || 4096);

for (const v of ['OLD_JS', 'CORE_ENGINE']) if (!process.env[v]) { console.error(`set ${v} first (see README, Reproduce)`); process.exit(2); }

const [header, ...lines] = fs.readFileSync(path.join(ROOT, 'data', 'study06-commits.tsv'), 'utf8').trim().split(/\r?\n/);
const cols = header.split('\t');
const rows = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])));

const rawOf = (repo) => path.join(RAW, `${repo.replace(/\//g, '__')}.json`);
const needsRun = (repo) => {
  if (redo || !fs.existsSync(rawOf(repo))) return true;
  if (!retryErrors) return false;
  try { return Boolean(JSON.parse(fs.readFileSync(rawOf(repo), 'utf8')).error); } catch { return true; }
};

const queue = rows.filter((r) => r.candidate_commit && (!only || only.has(r.repo)) && needsRun(r.repo));
console.log(`${queue.length} to scan, parallel ${parallel}, heap cap ${HEAP_MB} MB`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function spawnOnce(r) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(process.execPath, [`--max-old-space-size=${HEAP_MB}`, path.join(__dirname, 'scan-repo.js'), r.index], { stdio: 'inherit' });
    } catch (e) { return resolve({ spawnError: e }); }
    child.on('error', (e) => resolve({ spawnError: e }));
    child.on('close', (code, signal) => resolve({ code, signal }));
  });
}

async function runOne(r) {
  let res = await spawnOnce(r);
  if (res.spawnError) {
    console.log(`${r.repo}\tspawn failed (${res.spawnError.code || res.spawnError.message}), retrying in 30s`);
    await sleep(30_000);
    res = await spawnOnce(r);
  }
  if (res.spawnError) console.log(`${r.repo}\tSKIPPED: spawn failed twice`);
  else if (res.code !== 0) console.log(`${r.repo}\tCRASHED: exit ${res.code}${res.signal ? ' ' + res.signal : ''}, no result written`);
}

(async () => {
  let next = 0;
  const worker = async () => { while (next < queue.length) await runOne(queue[next++]); };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
  console.log('done');
})();
