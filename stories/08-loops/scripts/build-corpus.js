#!/usr/bin/env node
/**
 * Step 0: the corpus, what the published counts are made of, and the benchmark medians.
 * JavaScript repositories only.
 *
 * Usage: STUDY04=<studies/04-loop-performance> node scripts/build-corpus.js
 * Needs Study 04's results/, which is not in git.
 * Writes data/study04-findings.jsonl and results/summary-step0.json.
 */
const fs = require('fs');
const path = require('path');

const STUDY = path.resolve(process.env.STUDY04 || path.join(__dirname, '..', '..', '..', 'studies', '04-loop-performance'));
const HERE = path.join(__dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(STUDY, 'results', f), 'utf8'));
const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|fixtures|__fixtures__|examples?|docs?|benchmarks?|scripts|vendor|third_party|e2e|integration-tests|website|playground|test-utils)(\/|$)|\.(test|spec)\.|\.min\./;
const count = (xs, k) => xs.reduce((a, x) => { a[k(x)] = (a[k(x)] || 0) + 1; return a; }, {});
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const rows = read('realworld-2026-02-19T06-34-17-028Z.json');
const js = rows.filter((r) => r.repo.language === 'JS');
const first = new Set(read('realworld-2026-02-18T22-31-09-822Z.json').map((r) => r.repo.name));
const findings = js.flatMap((r) => r.profiles.map((p) => ({
  repo: r.repo.name, file: p.filePath.replace(/\\/g, '/').split('/.repos/')[1].split('/').slice(1).join('/'), line: p.lineNumber, kind: p.patternType,
})));

const kinds = Object.keys(count(findings, (f) => f.kind));
const benchmarks = {};
const groups = {};
for (const t of read('bench-2026-02-19T06-54-20-032Z.json').trials) (groups[`${t.moduleId} ${t.n} ${t.pattern}`] ||= []).push(t.wallTimeNs / 1e6);
for (const [k, v] of Object.entries(groups)) {
  const [m, n, p] = k.split(' ');
  ((benchmarks[m] ||= {})[n] ||= {})[p] = +median(v).toFixed(3);
}
const summary = {
  rows: rows.length, js_repositories: js.length, files: js.reduce((a, r) => a + r.filesScanned, 0), findings: findings.length,
  first_scan_also_had: js.filter((r) => first.has(r.repo.name)).length,
  by_kind: Object.fromEntries(kinds.map((k) => {
    const of = findings.filter((f) => f.kind === k);
    const repos = new Set(of.map((f) => f.repo)).size;
    return [k, { findings: of.length, not_product: of.filter((f) => NOT_PRODUCT.test(f.file)).length, repositories: repos, of_js: repos / js.length, published: repos / rows.length }];
  })),
  not_product: findings.filter((f) => NOT_PRODUCT.test(f.file)).length,
  repositories: js.map((r) => ({ repo: r.repo.name, files: r.filesScanned, findings: r.profiles.length })),
  benchmark_medians_ms: benchmarks,
  bm03: read('bench-bm03-async-2026-02-18T23-42-17-429Z.json').results,
};
fs.writeFileSync(path.join(HERE, 'data', 'study04-findings.jsonl'), findings.map((f) => JSON.stringify(f)).join('\n') + '\n');
fs.writeFileSync(path.join(HERE, 'results', 'summary-step0.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify({ ...summary, repositories: undefined, benchmark_medians_ms: undefined }, null, 1));
