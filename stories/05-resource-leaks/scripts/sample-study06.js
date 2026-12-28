#!/usr/bin/env node
/**
 * Stage 3: a sample that represents Study 06's published findings, to
 * estimate how many of its 33,195 reproduced findings are real leaks.
 *
 * Usage: KEEP=<dir> node scripts/sample-study06.js
 *
 * Stratified by pattern (method), seeded, drawn from the findings of the 359
 * usable repositories in results/raw/_usable.json. Allocation is not
 * proportional: `.on()` is 47% of the findings, and proportional allocation
 * would give the small patterns one or two draws each. Estimates are weighted
 * back by stratum size (findings).
 *
 * A finding whose location and call were already labelled (eval/labels*.tsv,
 * same repository, file, line and call family) reuses that label; the rest get
 * ids T001... and context files. Writes eval/sample-study06.json and
 * eval/to-label-study06.json.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SEED = 20261227;
const STRATA = [
  { name: 'on', size: 50, methods: ['on'] },
  { name: 'pipe', size: 40, methods: ['pipe'] },
  { name: 'setTimeout', size: 30, methods: ['setTimeout'] },
  { name: 'addEventListener', size: 25, methods: ['addEventListener'] },
  { name: 'connection', size: 20, methods: ['connect', 'getConnection', 'createConnection', 'createPool'] },
  { name: 'open', size: 10, methods: ['open'] },
  { name: 'stream', size: 10, methods: ['createReadStream', 'createWriteStream'] },
  { name: 'setInterval', size: 10, methods: ['setInterval'] },
  { name: 'other', size: 5, methods: null }, // addListener, openSync, Worker, WebSocket, AbortController, ...
];
const known = new Set(STRATA.flatMap((s) => s.methods || []));
const FAMILY = {
  on: 'listener', addListener: 'listener', addEventListener: 'listener',
  setTimeout: 'timer', setInterval: 'timer',
  connect: 'connection', getConnection: 'connection', createConnection: 'connection', createPool: 'connection',
  createReadStream: 'stream', createWriteStream: 'stream', pipe: 'pipe',
  open: 'open', openSync: 'open',
};
const CALL_FAMILY = {
  'connect / createConnection / createPool / getConnection': 'connection',
  'createReadStream / createWriteStream': 'stream',
  'open / openSync': 'open',
  'setTimeout / setInterval': 'timer',
  addEventListener: 'listener',
};

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const random = rng(SEED);

const usable = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8'));
const findings = [];
for (const e of usable) for (const f of e.study06.findings) findings.push({ repo: e.repo, ...f });
findings.sort((a, b) => `${a.repo}|${a.file}|${a.line}|${a.method}`.localeCompare(`${b.repo}|${b.file}|${b.line}|${b.method}`));

// Existing labels by location and call family.
const labelled = new Map();
for (const [tl, lf] of [['to-label.json', 'labels.tsv'], ['to-label-s3.json', 'labels-s3.tsv'], ['to-label-s4.json', 'labels-s4.tsv'], ['to-label-r4.json', 'labels-r4.tsv']]) {
  const L = new Map(fs.readFileSync(path.join(ROOT, 'eval', lf), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split('\t')).map((x) => [x[0], x[1]]));
  for (const l of JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', tl), 'utf8'))) {
    if (L.has(l.id)) labelled.set(`${l.repo}|${l.file}|${l.line}|${CALL_FAMILY[l.call]}`, l.id);
  }
}

const out = { seed: SEED, totalFindings: findings.length, strata: {} };
const toLabel = [];
let n = 0;
for (const s of STRATA) {
  const pop = findings.filter((f) => (s.methods ? s.methods.includes(f.method) : !known.has(f.method)));
  const arr = pop.slice();
  const items = [];
  for (let i = 0; i < Math.min(s.size, arr.length); i++) {
    const j = i + Math.floor(random() * (arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
    const f = arr[i];
    const fam = FAMILY[f.method] || 'acquisition';
    const reuse = labelled.get(`${f.repo}|${f.file}|${f.line}|${fam}`);
    let id = reuse;
    if (!id) {
      const already = toLabel.find((t) => t.repo === f.repo && t.file === f.file && t.line === f.line && t.call === f.method);
      id = already ? already.id : `T${String(++n).padStart(3, '0')}`;
      if (!already) toLabel.push({ id, repo: f.repo, file: f.file, line: f.line, call: f.method });
    }
    items.push({ id, reused: !!reuse, repo: f.repo, file: f.file, line: f.line, patternType: f.patternType, method: f.method });
  }
  out.strata[s.name] = { population: pop.length, size: items.length, items };
}
fs.writeFileSync(path.join(ROOT, 'eval', 'sample-study06.json'), JSON.stringify(out, null, 2));
fs.writeFileSync(path.join(ROOT, 'eval', 'to-label-study06.json'), JSON.stringify(toLabel, null, 2));
for (const [k, v] of Object.entries(out.strata)) console.log(`${k.padEnd(18)} ${v.size} of ${v.population}, reused ${v.items.filter((i) => i.reused).length}`);
console.log(`${findings.length} findings; ${toLabel.length} new locations to label`);
