#!/usr/bin/env node
/**
 * Step 2: agreement between the two readings, how many of each kind are real, and how many
 * of core-engine 1.8.0's findings are. Shares are of the sample; the estimates multiply each
 * stratum's share by its size.
 *
 * Usage: node scripts/estimate.js   Needs data/candidates.jsonl (scripts/candidates.js).
 * Writes results/summary-step2.json.
 */
const fs = require('fs');
const path = require('path');
const HERE = path.join(__dirname, '..');
const table = (f) => { const [h, ...l] = fs.readFileSync(path.join(HERE, f), 'utf8').trim().split('\n').map((x) => x.split('\t')); return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i] || '']))); };
const group = new Map(table('eval/sample.tsv').map((r) => [r.id, r.group]));
const L = [...table('eval/labels-tune.tsv'), ...table('eval/labels-held-out.tsv')].map((r) => ({ ...r, group: group.get(r.id) }));
const all = fs.readFileSync(path.join(HERE, 'data', 'candidates.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const flag = new Map(all.map((c) => [`${c.repo}|${c.file}|${c.line}|${c.kind}|${c.what}`, c.core_engine || '']));
for (const r of L) { const k = `${r.repo}|${r.file}|${r.line}|${r.kind}|${r.what}`; if (!flag.has(k)) throw new Error(k); r.core = flag.get(k); }

const count = (xs, k) => xs.reduce((a, x) => { a[k(x)] = (a[k(x)] || 0) + 1; return a; }, {});
function wilson(x, n) { if (!n) return null; const z = 1.96, p = x / n, d = 1 + z * z / n, c = p + z * z / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [Math.max(0, (c - s) / d), Math.min(1, (c + s) / d)].map((v) => +v.toFixed(3)); }
function kappa(xs, f) { const n = xs.length, a = count(xs, (r) => f(r.first)), b = count(xs, (r) => f(r.second)); const o = xs.filter((r) => f(r.first) === f(r.second)).length / n; const e = Object.keys(a).reduce((s, k) => s + a[k] * (b[k] || 0), 0) / n / n; return { n, agree: +o.toFixed(3), kappa: +((o - e) / (1 - e)).toFixed(3) }; }
const twice = L.filter((r) => r.second), tp = (r) => r.label === 'tp';
const S = {
  sample: L.length, labels: count(L, (r) => r.label), tp: L.filter(tp).length,
  second_reading: { all_labels: kappa(twice, (x) => x), tp_or_not: kappa(twice, (x) => (x === 'tp' ? 'tp' : 'no')),
    first_tp: L.filter((r) => r.first === 'tp').length, first_tp_kept: L.filter((r) => r.first === 'tp' && tp(r)).length,
    random: twice.filter((r) => r.second_why === 'random').length, random_that_became_tp: twice.filter((r) => r.second_why === 'random' && tp(r)).length, read_once: L.length - twice.length },
  by_group: {}, by_kind: {}, core_engine: {},
};
for (const g of ['tune', 'held-out', 'study04']) { const x = L.filter((r) => r.group === g); S.by_group[g] = { sampled: x.length, tp: x.filter(tp).length }; }
const inApps = (r) => r.group !== 'study04';
for (const kind of ['await', 'loop', 'method', 'includes', 'copy', 'repeat', 'other']) {
  const cell = (f) => { const x = L.filter((r) => r.kind === kind && f(r)); return { sampled: x.length, tp: x.filter(tp).length }; };
  const apps = cell(inApps);
  let est = 0;
  for (const g of ['tune', 'held-out']) { const c = cell((r) => r.group === g); est += c.tp / c.sampled * all.filter((x) => x.group === g && x.kind === kind).length; }
  S.by_kind[kind] = { apps: { ...apps, ci95: wilson(apps.tp, apps.sampled), places: all.filter((x) => inApps(x) && x.kind === kind).length, estimated_tp: Math.round(est) }, tune: cell((r) => r.group === 'tune'), held_out: cell((r) => r.group === 'held-out'), study04: cell((r) => r.group === 'study04') };
}
// core-engine: of the sampled places it reports, how many are real
let est = 0, total = 0;
for (const kind of Object.keys(S.by_kind)) {
  const f = L.filter((r) => inApps(r) && r.kind === kind && r.core);
  const places = all.filter((x) => inApps(x) && x.kind === kind && x.core_engine).length;
  S.core_engine[kind] = { reported_places: places, sampled: f.length, tp: f.filter(tp).length };
  if (f.length) est += f.filter(tp).length / f.length * places;
  total += places;
}
S.core_engine.all = { reported_places: total, estimated_tp: Math.round(est), share: +(est / total).toFixed(3) };
const real = L.filter((r) => inApps(r) && tp(r));
S.core_engine.of_the_real = { in_sample: real.length, reported: real.filter((r) => r.core).length };
S.if_hand_made_could_grow = L.filter((r) => /hand-made/.test(r.note)).length;
S.if_writes_could_run_in_parallel = L.filter((r) => /write-stops/.test(r.note)).length;
fs.writeFileSync(path.join(HERE, 'results', 'summary-step2.json'), JSON.stringify(S, null, 1) + '\n');
console.log(JSON.stringify(S, null, 1));
console.log(L.filter(tp).map((r) => [r.id, r.group, r.kind, r.repo, r.core || '-', r.note.slice(0, 60)].join(' | ')).join('\n'));
