/**
 * Stage 2: precision on both halves, agreement of the two readers, and which of Step 2's
 * real places the new rules find. Reads eval/stage2-*.tsv, eval/labels-*.tsv and
 * results/stage2-*.json; writes results/summary-stage2.json.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const table = (f) => {
  const [head, ...rows] = fs.readFileSync(path.join(root, f), 'utf8').trim().split('\n').map((l) => l.split('\t'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
};
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const count = (rows, k) => rows.reduce((o, r) => ({ ...o, [r[k]]: (o[r[k]] || 0) + 1 }), {});
const pct = (n, d) => Math.round((1000 * n) / d) / 10;
// Wilson, 95%
const interval = (n, d) => { const z = 1.96, p = n / d, m = 1 + (z * z) / d, c = p + (z * z) / (2 * d), w = z * Math.sqrt((p * (1 - p)) / d + (z * z) / (4 * d * d)); return [pct((c - w) / m, 1), pct((c + w) / m, 1)]; };

const out = {};
for (const half of ['tune', 'held-out']) {
  const labels = table(`eval/stage2-${half}.tsv`), run = json(`results/stage2-${half}.json`);
  const key = (r) => `${r.repo} ${r.file}:${r.line} ${r.rule}`;
  const reported = new Set(run.findings.map(key));
  const missing = labels.filter((l) => !reported.has(key(l))), unread = run.findings.filter((f) => !labels.some((l) => key(l) === key(f)));
  if (missing.length || unread.length) throw new Error(`${half}: ${missing.length} labels not reported, ${unread.length} findings not read`);
  const real = labels.filter((l) => l.label === 'tp');
  const files = {}; for (const l of labels) (files[`${l.repo} ${l.file}`] ??= []).push(l);
  const largest = Object.entries(files).sort((a, b) => b[1].length - a[1].length)[0];
  const rest = labels.filter((l) => `${l.repo} ${l.file}` !== largest[0]);
  out[half] = {
    repositories: run.repositories, repositoriesWithFindings: run.repositoriesWithEvidence, shapeRules: run.shape,
    findings: labels.length, labels: count(labels, 'label'), real: real.length, percent: pct(real.length, labels.length), interval95: interval(real.length, labels.length),
    byRule: Object.fromEntries(Object.entries(count(labels, 'rule')).map(([r, n]) => [r, { findings: n, real: real.filter((l) => l.rule === r).length }])),
    largestFile: { file: largest[0], findings: largest[1].length, real: largest[1].filter((l) => l.label === 'tp').length, withoutIt: `${rest.filter((l) => l.label === 'tp').length} of ${rest.length}` },
  };
  if (labels[0].second !== undefined) {
    const n = labels.length, a = labels.filter((l) => l.first === 'tp').length, b = labels.filter((l) => l.second === 'tp').length;
    const same = labels.filter((l) => (l.first === 'tp') === (l.second === 'tp')).length;
    const chance = (a * b + (n - a) * (n - b)) / (n * n);
    out[half].readers = { firstReal: a, secondReal: b, agree: same, kappa: Math.round((100 * (same / n - chance)) / (1 - chance)) / 100 };
  }
  const step2 = table(`eval/labels-${half}.tsv`).filter((l) => l.label === 'tp' && l.kind !== 'await');
  const found = step2.filter((l) => run.findings.some((f) => f.repo === l.repo && f.file === l.file && f.line === Number(l.line)));
  out[half].step2Real = { scansCopiesAndRepeats: step2.length, reported: found.map((l) => l.id) };
}
fs.writeFileSync(path.join(root, 'results/summary-stage2.json'), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
