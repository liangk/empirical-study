#!/usr/bin/env node
/**
 * Build data/corpus.tsv from Study 06's own inputs and outputs.
 *
 * Usage:
 *   node scripts/build-corpus.js
 *
 * Reads:
 *   studies/06-resource-leaks/data/corpus.md
 *     the list the scanner loaded. Committed in 0d5d98c (2026-03-24 23:08
 *     +1100), after the final scans, but it parses to the same 368 rows the
 *     scans report and every one of the 323 labels in the findings is in it,
 *     with the same domain.
 *   studies/06-resource-leaks/results/findings-2026-03-24T06-12-41.json
 *     the scan behind the published article (byte-identical to the
 *     2026-03-23T13-09-13 run: 33,625 findings each)
 *   studies/06-resource-leaks/results/scan-errors-2026-03-23T10-40-42.json
 *   studies/06-resource-leaks/results/scan-errors-2026-03-23T11-28-42.json
 *     the rows that failed and were then replaced in corpus.md by hand
 *     (scripts/fix-corpus.js records the first round)
 *
 * Writes data/corpus.tsv: one row per corpus row, in scan order, with
 *   index           Study 06's row number in corpus.md
 *   repo            the label the scanner used (findings and clone directory)
 *   url             what it actually cloned
 *   domain
 *   study06_findings
 *   first_run       the first run this row's clone was made in (see below)
 *   cutoff          the end of that run: an upper bound on the clone time
 *   duplicate_of    index of the first row with the same URL, if any
 *   shared_clone    "yes" when that earlier row also has the same label, so
 *                   the scanner reused one clone directory for both
 *
 * Why first_run: the scanner clones with --depth 1 into .repos/<label> and
 * reuses an existing directory, so a row's commit is fixed by the first run
 * that cloned it. Rows in corpus.md from the start were cloned by the end of
 * run 1. The 23 rows that failed in run 2 were replaced before run 3; the 4
 * replacements that failed again in run 3 were replaced before run 4.
 */

const fs = require('fs');
const path = require('path');

const STUDY = path.join(__dirname, '..', '..', '..', 'studies', '06-resource-leaks');
const CORPUS = path.join(STUDY, 'data', 'corpus.md');
const FINDINGS = path.join(STUDY, 'results', 'findings-2026-03-24T06-12-41.json');
const ERRORS = (run) => path.join(STUDY, 'results', `scan-errors-${run}.json`);
const OUT = path.join(__dirname, '..', 'data', 'corpus.tsv');

// Run end times (UTC). Runs 1-4 named their files when they finished (the
// file mtimes match the names); run 5 named them at the start and finished at
// 13:16:50Z by mtime. Run 6 (2026-03-24T06-12-41) reused every clone.
const RUNS = {
  1: '2026-03-23T09:36:15Z',
  3: '2026-03-23T11:28:42Z',
  4: '2026-03-23T11:57:07Z',
};

// Same parse as Study 06's src/step3-realworld/corpus.ts.
const rows = [];
let domain = '';
for (const line of fs.readFileSync(CORPUS, 'utf8').split('\n')) {
  const d = line.match(/^##\s+Domain\s+\d+\s+[—–-]\s+(.+)/);
  if (d) { domain = d[1].trim(); continue; }
  const t = line.match(/^\|\s*(\d+)\s*\|\s*([^|]+)\|\s*(https:\/\/[^|]+)\|\s*([^|]+)\|\s*([^|]*)\|?/);
  if (t) rows.push({ index: Number(t[1]), repo: t[2].trim(), url: t[3].trim(), domain });
}

const replacedBefore3 = new Set(JSON.parse(fs.readFileSync(ERRORS('2026-03-23T10-40-42'), 'utf8')).map((e) => e.index));
const replacedBefore4 = new Set(JSON.parse(fs.readFileSync(ERRORS('2026-03-23T11-28-42'), 'utf8')).map((e) => e.index));

const findings = JSON.parse(fs.readFileSync(FINDINGS, 'utf8'));
const perLabel = new Map();
for (const f of findings) perLabel.set(f.repo, (perLabel.get(f.repo) || 0) + 1);

// A label listed twice was scanned twice, and both copies are in the findings
// file, so its count splits evenly across its rows.
const labelRows = new Map();
for (const r of rows) labelRows.set(r.repo, (labelRows.get(r.repo) || 0) + 1);

const norm = (u) => u.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
const firstByUrl = new Map();
const out = [['index', 'repo', 'url', 'domain', 'study06_findings', 'first_run', 'cutoff', 'duplicate_of', 'shared_clone']];

for (const r of rows) {
  const run = replacedBefore4.has(r.index) ? 4 : replacedBefore3.has(r.index) ? 3 : 1;
  const n = (perLabel.get(r.repo) || 0) / labelRows.get(r.repo);
  const first = firstByUrl.get(norm(r.url));
  if (!first) firstByUrl.set(norm(r.url), r);
  out.push([
    r.index, r.repo, r.url, r.domain, n, run, RUNS[run],
    first ? first.index : '', first ? (first.repo === r.repo ? 'yes' : 'no') : '',
  ]);
}

fs.writeFileSync(OUT, out.map((r) => r.join('\t')).join('\n') + '\n');

const body = out.slice(1);
const dup = body.filter((r) => r[7] !== '');
const zero = body.filter((r) => r[4] === 0);
const distinctWithFindings = body.filter((r) => r[7] === '' && r[4] > 0).length;
const byRun = body.reduce((a, r) => ((a[r[5]] = (a[r[5]] || 0) + 1), a), {});
console.log(`rows ${body.length}, distinct URLs ${firstByUrl.size}, labels ${labelRows.size}`);
console.log(`duplicate rows ${dup.length} (shared clone ${dup.filter((r) => r[8] === 'yes').length}), findings in duplicate rows ${dup.reduce((a, r) => a + r[4], 0)}`);
console.log(`findings ${body.reduce((a, r) => a + r[4], 0)}, zero-finding rows ${zero.length}, distinct repositories with a finding ${distinctWithFindings}/${firstByUrl.size}`);
console.log(`first run: ${JSON.stringify(byRun)}`);
const missing = [...perLabel.keys()].filter((k) => !labelRows.has(k));
if (missing.length) console.log(`labels in findings but not in corpus.md: ${missing.join(', ')}`);
console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
