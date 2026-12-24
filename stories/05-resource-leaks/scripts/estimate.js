#!/usr/bin/env node
/**
 * Step 2 item 2: label counts and tp rate per sample, from eval/labels.tsv
 * and eval/sample.json.
 *
 * Usage: node scripts/estimate.js [labels.tsv]
 *
 * For each sample: labels, the tp share with a Wilson 95% interval, and that
 * share applied to the bucket's population (locations, not findings: two
 * findings on one line are one location). `unsure` stays in the denominator
 * and is never counted as tp, so the tp share is a lower bound where unsure
 * is not zero.
 *
 * Writes results/estimate-step2.json and prints the table.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const file = process.argv[2] || path.join(ROOT, 'eval', 'labels.tsv');
const labels = new Map(fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(1)
  .map((l) => l.split('\t')).map(([id, label, note]) => [id, { label, note }]));
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'sample.json'), 'utf8'));

function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n;
  const d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d;
  const h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const out = {};
for (const [name, s] of Object.entries(sample.samples)) {
  const counts = {};
  for (const it of s.items) {
    const l = labels.get(it.id);
    if (!l) throw new Error(`no label for ${it.id}`);
    counts[l.label] = (counts[l.label] || 0) + 1;
  }
  const tp = counts.tp || 0;
  const [lo, hi] = wilson(tp, s.size);
  out[name] = {
    rule: s.rule, side: s.side, population: s.population, size: s.size, counts,
    tp, tpShare: tp / s.size, ci95: [lo, hi],
    tpInPopulation: Math.round(s.population * tp / s.size),
    tpInPopulationCi95: [Math.round(s.population * lo), Math.round(s.population * hi)],
  };
}
fs.writeFileSync(path.join(ROOT, 'results', 'estimate-step2.json'), JSON.stringify(out, null, 2));
const pct = (x) => `${(100 * x).toFixed(1)}%`;
for (const [n, r] of Object.entries(out)) {
  console.log(`${n}  ${r.rule} (${r.side})  n=${r.size} of ${r.population}  tp ${r.tp} (${pct(r.tpShare)}, CI ${pct(r.ci95[0])}-${pct(r.ci95[1])})  ~${r.tpInPopulation} [${r.tpInPopulationCi95.join('-')}]`);
  console.log(`   ${Object.entries(r.counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}
