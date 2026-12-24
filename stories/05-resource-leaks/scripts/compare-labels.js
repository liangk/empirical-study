#!/usr/bin/env node
/**
 * Step 2 item 3: agreement between the first pass and a blind second
 * labeller.
 *
 * Usage: node scripts/compare-labels.js <first.tsv> <second.tsv>
 *
 * Both files are `id  label  note`. Only ids in the second file are
 * compared. Reports raw agreement and Cohen's kappa twice: on all eight
 * labels, and on the decision that matters for precision, tp against
 * everything else (unsure counts as not tp, as in the estimates). Lists every
 * disagreement with both notes.
 *
 * Writes results/agreement-step2.json and prints a summary.
 */
const fs = require('fs');
const path = require('path');

const [aFile, bFile] = process.argv.slice(2);
if (!aFile || !bFile) { console.error('usage: compare-labels.js <first.tsv> <second.tsv>'); process.exit(2); }
const read = (f) => new Map(fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).slice(1)
  .map((l) => l.split('\t')).map(([id, label, note]) => [id, { label: label.trim(), note: (note || '').trim() }]));
const A = read(aFile);
const B = read(bFile);

function kappa(pairs) {
  const n = pairs.length;
  const cats = [...new Set(pairs.flat())];
  const po = pairs.filter(([x, y]) => x === y).length / n;
  let pe = 0;
  for (const c of cats) pe += (pairs.filter(([x]) => x === c).length / n) * (pairs.filter(([, y]) => y === c).length / n);
  return { n, observed: po, expected: pe, kappa: pe === 1 ? 1 : (po - pe) / (1 - pe) };
}

const ids = [...B.keys()];
const missing = ids.filter((id) => !A.has(id));
if (missing.length) throw new Error(`not in the first pass: ${missing.join(', ')}`);
const full = ids.map((id) => [A.get(id).label, B.get(id).label]);
const tp = full.map(([x, y]) => [x === 'tp' ? 'tp' : 'not', y === 'tp' ? 'tp' : 'not']);
const confusion = {};
for (const [x, y] of full) confusion[`${x} -> ${y}`] = (confusion[`${x} -> ${y}`] || 0) + 1;
const disagreements = ids.filter((id) => A.get(id).label !== B.get(id).label)
  .map((id) => ({ id, first: A.get(id).label, second: B.get(id).label, firstNote: A.get(id).note, secondNote: B.get(id).note }));

const out = { compared: ids.length, allLabels: kappa(full), tpVsNot: kappa(tp), confusion, disagreements };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'agreement-step2.json'), JSON.stringify(out, null, 2));
const f = (k) => `agreement ${(100 * k.observed).toFixed(1)}%, kappa ${k.kappa.toFixed(2)}`;
console.log(`${ids.length} locations compared`);
console.log(`all eight labels: ${f(out.allLabels)}`);
console.log(`tp vs not:        ${f(out.tpVsNot)}`);
console.log(`${disagreements.length} disagreements:`);
for (const d of disagreements) console.log(`  ${d.id}  ${d.first} -> ${d.second}`);
