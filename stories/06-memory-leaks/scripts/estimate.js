#!/usr/bin/env node
/**
 * Step 2: weight the final labels back to the population they were drawn from.
 *
 * Usage: node scripts/estimate.js
 *
 * Same method as stories/05-resource-leaks/scripts/estimate-study06.js. Point
 * estimate: each stratum's share of tp times its size, summed. 95% interval:
 * stratified normal, with each stratum's share replaced by the Agresti-Coull
 * (tp + 2) / (n + 4) in the variance, so a stratum with no tp still contributes;
 * cut off at the leaks actually seen. Every label has been read twice, so none
 * is weighted for leaks the first reading missed (as an earlier version did).
 *
 * For one detector, a stratum's sample is cut to the locations that detector
 * reported, and so is its size. Vue watchers are a census
 * (eval/labels-watchers.tsv) and are left out, except in study03All.
 * Writes results/estimate-step2.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
const label = new Map(read('labels.tsv').map((r) => [r.id, r]));
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sample.json'), 'utf8'));
const all = JSON.parse(fs.readFileSync(path.join(RAW, '_locations.json'), 'utf8'));
const watchers = read('labels-watchers.tsv').filter((r) => r.label === 'tp' && r.reported_by_study03 === 'yes').length;
const isRare = (id) => /rare-path/.test(label.get(id).note || '');

function estimate(keep, { framework, rare = true } = {}) {
  const isTp = (i) => label.get(i.id).label === 'tp' && (rare || !isRare(i.id));
  const rows = sample.strata.filter((x) => x.stratum !== 'non-product paths' && (!framework || x.stratum.startsWith(framework))).map(({ stratum }) => {
    const items = sample.items.filter((i) => i.stratum === stratum && keep(i));
    const [f, k] = stratum.split(' ');
    const size = all.filter((l) => l.product && l.framework === f && l.kind === k && keep(l)).length;
    return { stratum, size, n: items.length, tp: items.filter(isTp).length };
  }).filter((r) => r.size);
  const used = rows.filter((r) => r.n);
  const size = rows.reduce((a, r) => a + r.size, 0);
  const point = used.reduce((a, r) => a + r.size * r.tp / r.n, 0);
  let variance = 0;
  for (const r of used) { const p = (r.tp + 2) / (r.n + 4); variance += r.size ** 2 * p * (1 - p) / (r.n + 4) * (r.size - r.n) / Math.max(1, r.size - 1); }
  const half = 1.96 * Math.sqrt(variance);
  const seen = used.reduce((a, r) => a + r.tp, 0);
  const ci = [Math.max(seen, point - half), point + half].map(Math.round);
  const pct = (x) => Number((100 * x / size).toFixed(1));
  const empty = rows.filter((r) => !r.n).map((r) => r.stratum);
  return { population: size, labelled: used.reduce((a, r) => a + r.n, 0), leaksSeen: seen, leaks: Math.round(point), percent: pct(point), interval95: ci, interval95percent: ci.map(pct), notSampled: empty.length ? empty : undefined, strata: rows };
}
const any = () => true;
const brief = ({ strata, ...e }) => e;
const out = {
  either: estimate(any), eitherWithoutRarePaths: brief(estimate(any, { rare: false })),
  study03: estimate((x) => x.study03 > 0), study03WithoutRarePaths: brief(estimate((x) => x.study03 > 0, { rare: false })),
  core: estimate((x) => x.core > 0), coreWithoutRarePaths: brief(estimate((x) => x.core > 0, { rare: false })),
  byFramework: Object.fromEntries(['react', 'vue', 'angular'].map((f) => [f, brief(estimate(any, { framework: f }))])),
  nonProductSample: { n: 20, notTooling: sample.items.filter((i) => i.stratum === 'non-product paths' && label.get(i.id).label !== 'fp-tooling').length, leaks: sample.items.filter((i) => i.stratum === 'non-product paths' && label.get(i.id).label === 'tp').length },
  labels: Object.fromEntries(Object.entries([...label.values()].reduce((a, l) => { a[l.label] = (a[l.label] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])),
};
const st = all.filter((l) => l.study03).length;
out.study03All = { locations: st, leaks: out.study03.leaks + watchers, percent: Number((100 * (out.study03.leaks + watchers) / st).toFixed(1)), note: 'with its watcher leaks, over every location it reported; non-product paths counted as zero' };
fs.writeFileSync(path.join(ROOT, 'results', 'estimate-step2.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ ...out, either: brief(out.either), study03: brief(out.study03), core: brief(out.core) }, null, 1));
console.table(out.either.strata.map((r) => ({ ...r, percent: (100 * r.tp / r.n).toFixed(1) })));
