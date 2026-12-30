#!/usr/bin/env node
/**
 * Step 2: the places to label. One random sample per group and kind, seed 20261230, no
 * repository over 10% of a stratum (at least 2). The sheet does not say what core-engine
 * reported, so the labeller cannot see it.
 *
 * Usage: node scripts/sample.js   Reads data/candidates.jsonl.
 * Writes eval/sample.tsv and results/sample-strata.json.
 */
const fs = require('fs');
const path = require('path');
const HERE = path.join(__dirname, '..');
const SIZES = {
  tune: { await: 30, loop: 25, method: 30, includes: 25, copy: 15, repeat: 10, other: 15 },
  'held-out': { await: 30, loop: 25, method: 30, includes: 25, copy: 15, repeat: 10, other: 15 },
  study04: { await: 15, loop: 15, method: 15, includes: 10, copy: 5, repeat: 5 },
};
let s = 20261230;
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const all = fs.readFileSync(path.join(HERE, 'data', 'candidates.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const key = (c) => `${c.repo}\t${c.file}\t${String(c.line).padStart(7, '0')}\t${c.kind}\t${c.what}`;
const picked = [], strata = [];
for (const [group, kinds] of Object.entries(SIZES)) for (const [kind, size] of Object.entries(kinds)) {
  const pool = shuffle(all.filter((c) => c.group === group && c.kind === kind).sort((a, b) => (key(a) < key(b) ? -1 : 1)));
  const cap = Math.max(2, Math.ceil(size / 10)), per = {}, got = [];
  for (const c of pool) if (got.length < size && (per[c.repo] || 0) < cap) { per[c.repo] = (per[c.repo] || 0) + 1; got.push(c); }
  strata.push({ group, kind, places: pool.length, repositories: new Set(pool.map((c) => c.repo)).size, sampled: got.length, sampled_repositories: Object.keys(per).length });
  picked.push(...got);
}
shuffle(picked);
const head = ['id', 'group', 'repo', 'file', 'line', 'kind', 'what'];
fs.writeFileSync(path.join(HERE, 'eval', 'sample.tsv'), [head, ...picked.map((c, i) => [`P${String(i + 1).padStart(3, '0')}`, c.group, c.repo, c.file, c.line, c.kind, c.what])].map((r) => r.join('\t')).join('\n') + '\n');
fs.writeFileSync(path.join(HERE, 'results', 'sample-strata.json'), JSON.stringify(strata, null, 1) + '\n');
console.table(strata);
console.log(picked.length);
