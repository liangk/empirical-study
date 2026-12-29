#!/usr/bin/env node
/**
 * Step 2: weight the labels back to the population they were drawn from.
 *
 * Usage: node scripts/estimate.js
 *
 * Same method as stories/05-resource-leaks/scripts/estimate-study06.js, so the
 * two articles compare. Point estimate: each stratum's share of tp times its
 * size, summed. 95% interval: stratified normal, with each stratum's share
 * replaced by the Agresti-Coull (tp + 2) / (n + 4) in the variance, so a stratum
 * with no tp still contributes; cut off at the leaks actually seen.
 * Vue watchers are a census (eval/labels-watchers.tsv) and are added as counted.
 * `unsure` is not counted as tp; the upper figure with it is given separately.
 *
 * For one detector, a stratum's sample is cut to the locations that detector
 * reported, and so is its size. Writes results/estimate-step2.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
const label = new Map(read('labels.tsv').map((r) => [r.id, r.label]));
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sample.json'), 'utf8'));
const all = JSON.parse(fs.readFileSync(path.join(RAW, '_locations.json'), 'utf8'));
const watchers = read('labels-watchers.tsv').filter((r) => r.label === 'tp' && r.reported_by_study03 === 'yes').length;

function estimate(keep, framework) {
  const rows = sample.strata.filter((x) => x.stratum !== 'non-product paths' && (!framework || x.stratum.startsWith(framework))).map(({ stratum }) => {
    const items = sample.items.filter((i) => i.stratum === stratum && keep(i));
    const [f, k] = stratum.split(' ');
    const size = all.filter((l) => l.product && l.framework === f && l.kind === k && keep(l)).length;
    const tp = items.filter((i) => label.get(i.id) === 'tp').length;
    return { stratum, size, n: items.length, tp, unsure: items.filter((i) => label.get(i.id) === 'unsure').length };
  }).filter((r) => r.size);
  const empty = rows.filter((r) => !r.n).map((r) => r.stratum);
  const used = rows.filter((r) => r.n);
  const size = rows.reduce((a, r) => a + r.size, 0);
  const point = used.reduce((a, r) => a + r.size * r.tp / r.n, 0);
  let variance = 0;
  for (const r of used) { const p = (r.tp + 2) / (r.n + 4); variance += r.size ** 2 * p * (1 - p) / (r.n + 4) * (r.size - r.n) / Math.max(1, r.size - 1); }
  const half = 1.96 * Math.sqrt(variance);
  const seen = used.reduce((a, r) => a + r.tp, 0);
  const ci = [Math.max(seen, point - half), point + half].map(Math.round);
  const pct = (x) => Number((100 * x / size).toFixed(1));
  return { population: size, labelled: used.reduce((a, r) => a + r.n, 0), tpInSample: used.reduce((a, r) => a + r.tp, 0), leaks: Math.round(point), percent: pct(point), percentWithUnsure: pct(used.reduce((a, r) => a + r.size * (r.tp + r.unsure) / r.n, 0)), interval95: ci, interval95percent: ci.map(pct), notSampled: empty.length ? empty : undefined, strata: rows };
}
const out = {
  either: estimate(() => true), study03: estimate((x) => x.study03 > 0), core: estimate((x) => x.core > 0),
  byFramework: Object.fromEntries(['react', 'vue', 'angular'].map((f) => { const { strata, ...e } = estimate(() => true, f); return [f, e]; })),
  nonProductSample: { n: 20, notTooling: sample.items.filter((i) => i.stratum === 'non-product paths' && label.get(i.id) !== 'fp-tooling').length },
  vueWatchers: { reportedProductLocations: all.filter((l) => l.product && l.kind === 'watcher').length, tp: watchers },
  labels: Object.fromEntries(Object.entries([...label.values()].reduce((a, l) => { a[l] = (a[l] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])),
};
const st = out.study03; const totalStudy03 = all.filter((l) => l.study03).length;
out.study03All = { locations: totalStudy03, leaks: st.leaks + watchers, percent: Number((100 * (st.leaks + watchers) / totalStudy03).toFixed(1)), note: 'sampled strata plus watcher census over every reported location; non-product counted as zero' };
fs.writeFileSync(path.join(ROOT, 'results', 'estimate-step2.json'), JSON.stringify(out, null, 2) + '\n');
const brief = ({ strata, ...e }) => e;
console.log(JSON.stringify({ ...out, either: brief(out.either), study03: brief(out.study03), core: brief(out.core) }, null, 1));
