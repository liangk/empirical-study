#!/usr/bin/env node
/**
 * Step 1: can each regex be made to hang?
 *
 *   recheck   give every distinct regex to recheck, which says safe or returns an
 *             attack string (WORK/recheck.jsonl)
 *   v8        run each attack string in V8, in a worker that is killed at 1.2 seconds,
 *             at 100, 1,000, 16,384 and 100,000 characters, stopping at the first
 *             length that takes over 1 second (WORK/v8.jsonl)
 *
 * 16,384 is Node's default limit for request headers and 100,000 is close to Express's
 * for a JSON body (100 kB). A regex runs with the method the code uses, `test` when
 * the call is not visible. Both steps continue where they stopped.
 *
 * Usage: node scripts/test-regexes.js recheck|v8 [--parallel N]
 * Env:   WORK  as in collect-regexes.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const WORK = path.resolve(process.env.WORK || path.join(os.tmpdir(), 's07'));
const LENGTHS = [100, 1000, 16384, 100000];
const LIMIT = 1000, KILL = 1200;
const i = process.argv.indexOf('--parallel');
const PARALLEL = i > 0 ? Number(process.argv[i + 1]) : os.cpus().length;
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const id = (r) => `${r.g}/${r.s}`;

function uses() {
  const all = new Map();
  for (const f of fs.readdirSync(path.join(WORK, 'regexes'))) {
    for (const r of read(path.join(WORK, 'regexes', f))) {
      const k = id(r);
      if (!all.has(k)) all.set(k, { s: r.s, g: r.g, how: new Set() });
      all.get(k).how.add(r.u || 'test');
    }
  }
  return all;
}

async function pool(items, work) {
  let n = 0;
  const t = Date.now();
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (n < items.length) { const k = n++; if (k % 1000 === 0) console.log(`${k}/${items.length} ${Math.round((Date.now() - t) / 1000)}s`); await work(items[k]); }
  }));
  console.log(`done ${items.length} in ${Math.round((Date.now() - t) / 1000)}s`);
}

async function recheck() {
  const { check } = require('recheck');
  const file = path.join(WORK, 'recheck.jsonl');
  const have = new Set(read(file).map(id));
  await pool([...uses().values()].filter((r) => !have.has(id(r))), async (r) => {
    const x = await check(r.s, r.g, { timeout: 10000, recallTimeout: -1 }).catch((e) => ({ status: 'unknown', error: { kind: `threw ${e.message.slice(0, 80)}` } }));
    fs.appendFileSync(file, JSON.stringify({ s: r.s, g: r.g, status: x.status, checker: x.checker, type: x.complexity?.type, degree: x.complexity?.degree, error: x.error?.kind, pumps: x.attack?.pumps, suffix: x.attack?.suffix }) + '\n');
  });
}

/** The attack string with its pumps repeated to fill `length` characters, or null if it is longer. */
function attack(r, length) {
  const fixed = r.pumps.reduce((a, p) => a + p.prefix.length, 0) + r.suffix.length;
  const unit = r.pumps.reduce((a, p) => a + p.pump.length, 0);
  const n = Math.floor((length - fixed) / unit);
  return n < 1 ? null : r.pumps.map((p) => p.prefix + p.pump.repeat(n)).join('') + r.suffix;
}

const CODE = `
const { parentPort, workerData: d } = require('worker_threads');
function run() {
  const r = new RegExp(d.s, d.g), s = d.input, how = d.how;
  const t = performance.now();
  if (how === 'test' || how === 'exec') r[how](s);
  else if (how === 'matchAll') { for (const _ of s.matchAll(r)); }
  else if (how === 'replace' || how === 'replaceAll') s[how](r, '');
  else s[how](r);
  return performance.now() - t;
}
try { parentPort.postMessage({ ms: run() }); } catch (e) { parentPort.postMessage({ error: e.message }); }`;
function time(s, g, how, input) {
  return new Promise((ok) => {
    const w = new Worker(CODE, { eval: true, workerData: { s, g, how, input } });
    const end = (x) => { clearTimeout(t); w.terminate(); ok(x); };
    const t = setTimeout(() => end({ ms: KILL, killed: true }), KILL + 100);
    w.on('message', end);
    w.on('error', (e) => end({ error: e.message }));
  });
}

/** Study 10's probe reported 0 without running a regex, so check that this one can say both. */
async function controls() {
  const hang = 'a'.repeat(32) + '!';
  for (const how of ['test', 'exec', 'replace', 'match', 'search', 'split']) {
    const [bad, good] = [await time('(a+)+$', '', how, hang), await time('a+$', '', how, hang)];
    if (!(bad.ms > LIMIT) || !(good.ms < 100)) throw new Error(`control failed for ${how}: ${JSON.stringify([bad, good])}`);
  }
  console.log('controls passed: /(a+)+$/ hangs and /a+$/ does not, with every method');
}

async function v8() {
  await controls();
  const file = path.join(WORK, 'v8.jsonl');
  const have = new Set(read(file).map((r) => `${r.how} ${id(r)}`));
  const all = uses();
  const jobs = [];
  let errors = 0;
  for (const r of read(path.join(WORK, 'recheck.jsonl'))) {
    if (r.status !== 'vulnerable') continue;
    for (const how of all.get(id(r))?.how || []) if (!have.has(`${how} ${id(r)}`)) jobs.push({ ...r, how });
  }
  await pool(jobs, async (r) => {
    const ms = {};
    let hangs = null, error;
    for (const n of LENGTHS) {
      const input = attack(r, n);
      if (!input) continue;
      const x = await time(r.s, r.g, r.how, input);
      if (x.error) { error = x.error; break; }
      ms[n] = Math.round(x.ms * 10) / 10;
      if (x.ms > LIMIT) { hangs = n; break; }
    }
    if (error && ++errors > 50) throw new Error(`more than 50 errors, last: ${error}`);
    fs.appendFileSync(file, JSON.stringify({ s: r.s, g: r.g, how: r.how, type: r.type, degree: r.degree, ms, hangs, error }) + '\n');
  });
}

({ recheck, v8 })[process.argv[2]]().then(() => process.exit(0));
