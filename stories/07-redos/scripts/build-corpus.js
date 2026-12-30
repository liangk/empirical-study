#!/usr/bin/env node
/**
 * Step 0: the corpus, the commit behind every row, and what the published counts are
 * made of. Study 10 kept its clones (studies/10-redos/results/temp-repos), so the
 * commits are read, not inferred.
 *
 * The scan cloned each URL into a folder named after the last part of the URL. When
 * two URLs end the same way the second one found the folder there, pulled it, and
 * scanned the first repository again: `scanned_repo` is what was in the folder.
 *
 * Usage: STUDY10=<studies/10-redos> node scripts/build-corpus.js   (needs git)
 * Writes data/study10-commits.tsv, data/study10-findings.jsonl and results/summary-step0.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const STUDY = path.resolve(process.env.STUDY10 || path.join(__dirname, '..', '..', '..', 'studies', '10-redos'));
const HERE = path.join(__dirname, '..');
const scan = JSON.parse(fs.readFileSync(path.join(STUDY, 'results', 'scan-results.json'), 'utf8'));
const git = (dir, ...a) => execFileSync('git', ['-c', 'safe.directory=*', '-C', dir, ...a], { encoding: 'utf8' }).trim();
const slug = (u) => u.replace(/^https:\/\/github\.com\//, '').replace(/\/+$/, '').replace(/\.git$/, '');
const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|fixtures|__fixtures__|examples?|docs?|benchmarks?|scripts|vendor|third_party|e2e|website)(\/|$)|\.(test|spec)\.|\.min\./;

const seen = new Map();
const rows = [], findings = [];
scan.forEach((r, i) => {
  const dir = path.join(STUDY, 'results', 'temp-repos', r.repo);
  const commit = git(dir, 'rev-parse', 'HEAD');
  const moved = fs.readFileSync(path.join(dir, '.git', 'logs', 'HEAD'), 'utf8').trim().split('\n').pop().match(/> (\d+) /)[1];
  const row = {
    index: i + 1, repo: slug(r.url), scanned_repo: slug(git(dir, 'config', 'remote.origin.url')), commit,
    committed_at: git(dir, 'log', '-1', '--format=%cI'), checked_out_at: new Date(moved * 1000).toISOString().slice(0, 19) + 'Z', scanned_at: r.timestamp,
    files: r.totalFiles, findings: r.findings.length, same_as: seen.get(commit) || '',
  };
  if (!seen.has(commit)) seen.set(commit, row.index);
  rows.push(row);
  if (row.same_as) return;
  for (const f of r.findings) {
    const rel = f.file.replace(/\\/g, '/').split(`/temp-repos/${r.repo}/`)[1];
    findings.push({ index: row.index, repo: row.scanned_repo, file: rel, line: f.line, pattern: f.pattern, line_length: f.code.length });
  }
});

const count = (xs, k) => xs.reduce((a, x) => { a[k(x)] = (a[k(x)] || 0) + 1; return a; }, {});
const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0);
const own = rows.filter((r) => !r.same_as);
const all = scan.flatMap((r) => r.findings);
const summary = {
  published: { rows: rows.length, findings: all.length, rows_with_findings: rows.filter((r) => r.findings).length, files: sum(rows, 'files'), by_pattern: count(all, (f) => f.pattern) },
  distinct: {
    repositories: own.length, findings: findings.length, repositories_with_findings: own.filter((r) => r.findings).length, files: sum(own, 'files'), no_files: own.filter((r) => !r.files).map((r) => r.repo),
    by_pattern: count(findings, (f) => f.pattern), lines: new Set(findings.map((f) => `${f.index}:${f.file}:${f.line}`)).size,
    in_tests_examples_docs: findings.filter((f) => NOT_PRODUCT.test(f.file)).length, on_lines_over_500_chars: findings.filter((f) => f.line_length > 500).length,
    largest: own.slice().sort((a, b) => b.findings - a.findings).slice(0, 6).map((r) => [r.repo, r.findings]),
  },
  repeated_rows: rows.filter((r) => r.same_as).map((r) => ({ row: r.index, listed: r.repo, scanned: r.scanned_repo, findings_counted_again: r.findings })),
  commit_after_scan: rows.filter((r) => Date.parse(r.checked_out_at) > Date.parse(r.scanned_at)).length,
};
const head = Object.keys(rows[0]);
fs.writeFileSync(path.join(HERE, 'data', 'study10-commits.tsv'), [head, ...rows.map((r) => head.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');
fs.writeFileSync(path.join(HERE, 'data', 'study10-findings.jsonl'), findings.map((f) => JSON.stringify(f)).join('\n') + '\n');
fs.writeFileSync(path.join(HERE, 'results', 'summary-step0.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify(summary, null, 1));
