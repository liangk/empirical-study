#!/usr/bin/env node
/**
 * Step 2: weight the final labels back to the population they were drawn from.
 *
 * Usage: node scripts/estimate.js
 *
 * Two-phase. Phase one: a random sample per framework and kind, labelled once.
 * Phase two: every first-pass tp and unsure, and 80 at random of the other 430,
 * labelled again blind and adjudicated. The second look found leaks the first
 * had missed, so the other 350 labels cannot be taken as they stand. A location
 * counts for
 *   N_h / n_h                its stratum's size over its sample, times
 *   1        if every location of its kind was checked twice (tp, unsure), or
 *   430 / 80 if it stands for the ones that were not.
 * Interval: 20,000 bootstrap draws of both phases, 2.5th to 97.5th percentile.
 * With this few leaks it is wide, and a stratum where none was seen adds nothing
 * to it, so the upper end is if anything too low.
 *
 * Vue watchers are a census (eval/labels-watchers.tsv) and are left out here.
 * Writes results/estimate-step2.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
const final = new Map(read('labels.tsv').map((r) => [r.id, r]));
const first = new Map(read('labels-pass1.tsv').map((r) => [r.id, r.label]));
const twice = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'blind-key.json'), 'utf8')).map((k) => k.from));
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sample.json'), 'utf8'));
const all = JSON.parse(fs.readFileSync(path.join(RAW, '_locations.json'), 'utf8'));

const isKey = (id) => ['tp', 'unsure'].includes(first.get(id));
const others = sample.items.filter((i) => !isKey(i.id));
const factor = others.length / others.filter((i) => twice.has(i.id)).length;
const size = new Map(sample.strata.map((s) => [s.stratum, s]));
const items = sample.items.map((i) => ({ ...i, tp: final.get(i.id).label === 'tp', rare: /rare-path/.test(final.get(i.id).note || ''), key: isKey(i.id), twice: twice.has(i.id), w: size.get(i.stratum).population / size.get(i.stratum).sample }));

let s = 11;
const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const total = (xs, keep, f) => xs.reduce((a, i) => a + (i.tp && keep(i) ? i.w * (i.key ? 1 : f) : 0), 0);
const checked = items.filter((i) => i.key || i.twice);
const strata = Map.groupBy(items, (i) => i.stratum);
function estimate(keep, inPopulation) {
  const n = all.filter((l) => l.product && l.kind !== 'watcher' && inPopulation(l)).length;
  const point = total(checked, keep, factor);
  const draws = [];
  for (let b = 0; b < 20000; b++) {
    const drawn = [];
    for (const g of strata.values()) for (let k = 0; k < g.length; k++) drawn.push(g[Math.floor(rand() * g.length)]);
    const o = drawn.filter((i) => !i.key), t = o.filter((i) => i.twice).length;
    draws.push(total(drawn.filter((i) => i.key || i.twice), keep, o.length / t));
  }
  draws.sort((a, b) => a - b);
  const pct = (x) => Number((100 * x / n).toFixed(1));
  return { population: n, leaksSeen: checked.filter((i) => i.tp && keep(i)).length, leaks: Math.round(point), percent: pct(point), interval95percent: [pct(draws[500]), pct(draws[19499])] };
}
const out = {
  firstPassMissed: { checkedAgain: others.filter((i) => twice.has(i.id)).length, leaks: items.filter((i) => !i.key && i.twice && i.tp).length, notCheckedAgain: others.filter((i) => !twice.has(i.id)).length },
  either: estimate(() => true, () => true),
  eitherWithoutRarePaths: estimate((i) => !i.rare, () => true),
  study03: estimate((i) => i.study03 > 0, (l) => l.study03 > 0),
  core: estimate((i) => i.core > 0, (l) => l.core > 0),
  byFramework: Object.fromEntries(['react', 'vue', 'angular'].map((f) => [f, estimate((i) => i.framework === f, (l) => l.framework === f)])),
  leaks: items.filter((i) => i.tp).map((i) => ({ id: i.id, repo: i.repo, stratum: i.stratum, study03: i.study03 > 0, core: i.core > 0, rarePath: i.rare, weight: Math.round(i.w * (i.key ? 1 : factor)) })),
};
const st = all.filter((l) => l.study03).length;
out.study03All = { locations: st, percent: Number((100 * (out.study03.leaks + 2) / st).toFixed(1)), note: 'with its 2 watcher leaks, over every location it reported; non-product paths counted as zero' };
fs.writeFileSync(path.join(ROOT, 'results', 'estimate-step2.json'), JSON.stringify(out, null, 2) + '\n');
const { leaks, ...rest } = out; console.log(JSON.stringify(rest, null, 1)); console.table(leaks);
