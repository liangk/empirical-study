#!/usr/bin/env node
/**
 * Step 2: draw the labelling sample from results/raw/_locations.json.
 *
 * Usage: node scripts/sample.js
 *
 * Population: every location either detector reported, in product paths. One
 * simple random sample per framework and kind, seeded, so each stratum's share
 * of leaks can be weighted back to its size. Vue watchers are not sampled:
 * eval/labels-watchers.tsv covers them. Locations in tests, examples, docs and
 * the like are fp-tooling by path; 20 are drawn to check that rule.
 *
 * Writes eval/sample.json (with stratum and which detector reported it) and
 * eval/to-label.json (what the labeller sees: id, repository, commit, file,
 * line; shuffled, no detector or stratum).
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW, tsv, rawFile } = require('./lib');

const SEED = 20261229;
const SIZE = {
  react: { timeout: 30, interval: 25, listener: 30, subscription: 25, effect: 35, frame: 15, observer: 15 },
  vue: { timeout: 15, interval: 20, listener: 25, subscription: 15, frame: 10, observer: 10, lifecycle: 15 },
  angular: { timeout: 15, interval: 15, listener: 20, subscription: 35, lifecycle: 30, frame: 10, observer: 10 },
};
let s = SEED;
const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const all = JSON.parse(fs.readFileSync(path.join(RAW, '_locations.json'), 'utf8'))
  .sort((a, b) => `${a.index}|${a.file}|${a.line}|${a.kind}`.localeCompare(`${b.index}|${b.file}|${b.line}|${b.kind}`, 'en'));
const strata = [];
const picked = [];
const draw = (name, population, size) => {
  strata.push({ stratum: name, population: population.length, sample: Math.min(size, population.length) });
  for (const l of shuffle(population).slice(0, size)) picked.push({ ...l, stratum: name });
};
for (const [framework, kinds] of Object.entries(SIZE)) for (const [kind, size] of Object.entries(kinds)) draw(`${framework} ${kind}`, all.filter((l) => l.product && l.framework === framework && l.kind === kind), size);
draw('non-product paths', all.filter((l) => !l.product), 20);
const covered = new Set(strata.map((x) => x.stratum));
const left = all.filter((l) => l.product && l.kind !== 'watcher' && !covered.has(`${l.framework} ${l.kind}`)).length;

const commit = new Map(tsv('study03-commits.tsv').filter((p) => fs.existsSync(rawFile(p))).map((p) => [p.index, JSON.parse(fs.readFileSync(rawFile(p), 'utf8')).commit]));
const sample = shuffle(picked).map((l, i) => ({ id: `M${String(i + 1).padStart(3, '0')}`, ...l, commit: commit.get(l.index) }));
fs.writeFileSync(path.join(ROOT, 'eval', 'sample.json'), JSON.stringify({ seed: SEED, population: strata.reduce((a, x) => a + x.population, 0), notCovered: left, strata, items: sample }, null, 1) + '\n');
fs.writeFileSync(path.join(ROOT, 'eval', 'to-label.json'), JSON.stringify(sample.map(({ id, index, repo, commit: c, file, line }) => ({ id, index, repo, commit: c, file, line })), null, 1) + '\n');
console.table(strata); console.log({ total: sample.length, notCovered: left });
