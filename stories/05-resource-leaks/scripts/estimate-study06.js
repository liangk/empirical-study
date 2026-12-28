#!/usr/bin/env node
/**
 * Stage 3: how many of Study 06's 33,195 reproduced findings are real leaks.
 *
 * Usage: node scripts/estimate-study06.js
 *
 * Reads eval/sample-study06.json and every eval/labels*.tsv (a reused
 * location keeps its earlier label). For each stratum: labels, tp, and the tp
 * share with a Wilson 95% interval. Overall: the stratified estimate
 * sum(N_h * p_h), with two 95% intervals: the stratified normal interval with
 * Agresti-Coull adjusted shares (the one to quote), and the sum of each
 * stratum's Wilson bounds times N_h (very conservative: every stratum at its
 * extreme at once). `unsure`
 * is never tp; the ceiling counts every unsure as tp.
 *
 * Writes results/estimate-study06.json and prints the table.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const labels = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'eval')).filter((x) => /^labels.*\.tsv$/.test(x) && x !== 'labels-pass1.tsv')) {
  for (const l of fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split(/\r?\n/).slice(1)) {
    const [id, label] = l.split('\t');
    labels.set(id, label);
  }
}
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sample-study06.json'), 'utf8'));

function wilson(k, n, z = 1.96) {
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d;
  const h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const out = { totalFindings: sample.totalFindings, strata: {}, overall: {} };
let est = 0, lo = 0, hi = 0, ceil = 0;
const allCounts = {};
for (const [name, s] of Object.entries(sample.strata)) {
  const counts = {};
  const tpIds = [];
  for (const it of s.items) {
    const l = labels.get(it.id);
    if (!l) throw new Error(`no label for ${it.id}`);
    counts[l] = (counts[l] || 0) + 1;
    allCounts[l] = (allCounts[l] || 0) + 1;
    if (l === 'tp') tpIds.push(it.id);
  }
  const tp = counts.tp || 0;
  const [a, b] = wilson(tp, s.size);
  const unsure = counts.unsure || 0;
  out.strata[name] = { population: s.population, size: s.size, counts, tp, tpIds, share: tp / s.size, ci95: [a, b], estimated: s.population * tp / s.size };
  est += s.population * tp / s.size;
  lo += s.population * a;
  hi += s.population * b;
  ceil += s.population * (tp + unsure) / s.size;
}
// A narrower interval: the usual stratified variance, with each stratum's
// share replaced by the Agresti-Coull adjusted (tp + 2) / (n + 4) so that a
// stratum with no tp still contributes variance.
let variance = 0;
for (const s of Object.values(out.strata)) {
  const pt = ((s.tp) + 2) / (s.size + 4);
  const fpc = (s.population - s.size) / (s.population - 1);
  variance += s.population ** 2 * pt * (1 - pt) / (s.size + 4) * fpc;
}
const sd = Math.sqrt(variance);
out.overall = { stratifiedCi95: [Math.max(0, est - 1.96 * sd), est + 1.96 * sd], estimatedTp: est, share: est / sample.totalFindings, conservativeCi95: [lo, hi], ceilingIfAllUnsureAreTp: ceil, labelCounts: allCounts };
fs.writeFileSync(path.join(ROOT, 'results', 'estimate-study06.json'), JSON.stringify(out, null, 2));

const pct = (x) => `${(100 * x).toFixed(1)}%`;
for (const [n, s] of Object.entries(out.strata)) {
  console.log(`${n.padEnd(17)} ${String(s.size).padStart(3)} of ${String(s.population).padStart(6)}  tp ${s.tp} (${pct(s.share)}, CI ${pct(s.ci95[0])}-${pct(s.ci95[1])})  ~${Math.round(s.estimated)}  ${s.tpIds.join(',')}`);
  console.log(`                  ${Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}
console.log(`\nstratified 95% CI (Agresti-Coull per stratum): ${Math.round(out.overall.stratifiedCi95[0])}-${Math.round(out.overall.stratifiedCi95[1])} (${pct(out.overall.stratifiedCi95[0] / sample.totalFindings)}-${pct(out.overall.stratifiedCi95[1] / sample.totalFindings)})`);
console.log(`overall: ~${Math.round(est)} of ${sample.totalFindings} (${pct(est / sample.totalFindings)}), conservative 95% CI ${Math.round(lo)}-${Math.round(hi)}; ceiling with every unsure as tp ~${Math.round(ceil)}`);
console.log('labels:', JSON.stringify(allCounts));
