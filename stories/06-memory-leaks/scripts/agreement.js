#!/usr/bin/env node
/**
 * Step 2: compare the first pass with the blind second labeller.
 *
 * Usage: node scripts/agreement.js [--list]
 *
 * Reads eval/blind-key.json (first-pass labels as they were) and
 * eval/second-labeller-2026-12-29.tsv. Writes results/agreement-step2.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib');
const key = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'blind-key.json'), 'utf8'));
const second = new Map(fs.readFileSync(path.join(ROOT, 'eval', 'second-labeller-2026-12-29.tsv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split('\t')).map((c) => [c[0], { label: c[1], confidence: c[2], note: c[3] }]));
const pairs = key.map((k) => ({ ...k, ...{ second: second.get(k.id).label, confidence: second.get(k.id).confidence, note: second.get(k.id).note } }));
const kappa = (f) => {
  const n = pairs.length, cats = [...new Set(pairs.flatMap((p) => [f(p.label), f(p.second)]))];
  const po = pairs.filter((p) => f(p.label) === f(p.second)).length / n;
  const pe = cats.reduce((a, c) => a + pairs.filter((p) => f(p.label) === c).length * pairs.filter((p) => f(p.second) === c).length / n / n, 0);
  return { agree: Math.round(po * n), of: n, kappa: Number(((po - pe) / (1 - pe)).toFixed(2)) };
};
const out = { allLabels: kappa((l) => l), leakOrNot: kappa((l) => l === 'tp'), firstTp: pairs.filter((p) => p.label === 'tp').length, secondTp: pairs.filter((p) => p.second === 'tp').length, bothTp: pairs.filter((p) => p.label === 'tp' && p.second === 'tp').length, disagreements: pairs.filter((p) => p.label !== p.second).map(({ id, from, label, second: s2 }) => ({ id, from, first: label, second: s2 })) };
fs.writeFileSync(path.join(ROOT, 'results', 'agreement-step2.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ ...out, disagreements: out.disagreements.length }));
if (process.argv.includes('--list')) for (const p of pairs.filter((x) => x.label !== x.second)) console.log(p.id, p.from.slice(-70), p.label, '->', p.second, `(${p.confidence})`, p.note.slice(0, 230));
