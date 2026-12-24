#!/usr/bin/env node
/**
 * Step 1: summarise results/raw/*.json into results/summary-step1.json and
 * print the tables for the README.
 *
 * Usage: node scripts/summarize.js
 *
 * - Reproduction: pinned / empty / superset / not reproduced / error, by clone.
 * - Reconciliation of the published 33,625: findings in the 9 duplicate rows,
 *   in clones that did not reproduce, and what is left.
 * - Prevalence two ways (decision 2026-11-09, as Blocking I/O): over every
 *   usable distinct repository, and over those with at least one file
 *   Study 06's walker picked up. Usable = pinned or empty, one row per URL.
 * - core-engine round 0 by rule, on usable repositories, with the number of
 *   findings that repeat a file + line + rule already reported.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'results', 'raw');
const tsv = (file) => {
  const [header, ...rows] = fs.readFileSync(path.join(ROOT, 'data', file), 'utf8').trim().split(/\r?\n/);
  const cols = header.split('\t');
  return rows.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])));
};
const corpus = tsv('corpus.tsv');
const results = fs.readdirSync(RAW).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')));
const byIndex = new Map(results.map((r) => [r.index, r]));

const statusOf = (r) => !r ? 'missing' : r.error ? 'error' : r.pinned ? 'pinned' : r.empty ? 'empty' : r.superset ? 'superset' : 'not_reproduced';
const status = {};
for (const r of results) status[statusOf(r)] = (status[statusOf(r)] || 0) + 1;

// Published findings, by row.
const published = corpus.reduce((a, r) => a + Number(r.study06_findings), 0);
const dupRows = corpus.filter((r) => r.duplicate_of);
const inDupRows = dupRows.reduce((a, r) => a + Number(r.study06_findings), 0);
const firstRows = corpus.filter((r) => !r.duplicate_of);
const notUsable = firstRows.filter((r) => !['pinned', 'empty'].includes(statusOf(byIndex.get(r.index))));
const inNotUsable = notUsable.reduce((a, r) => a + Number(r.study06_findings), 0);

// Usable distinct repositories: first row per URL, pinned or empty.
const seenUrl = new Set();
const usable = [];
for (const r of firstRows) {
  const res = byIndex.get(r.index);
  if (seenUrl.has(r.url)) continue;
  seenUrl.add(r.url);
  if (['pinned', 'empty'].includes(statusOf(res))) usable.push(res);
}
const withFinding = usable.filter((r) => r.old.findings.length > 0).length;
const withFiles = usable.filter((r) => r.old.files > 0);
const withFilesFinding = withFiles.filter((r) => r.old.findings.length > 0).length;
const pct = (a, b) => b ? `${(100 * a / b).toFixed(1)}%` : 'n/a';

const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const old = {
  findings: sum(usable, (r) => r.old.findings.length),
  files: sum(usable, (r) => r.old.files),
  oversize: sum(usable, (r) => r.old.oversize),
  parseFailed: sum(usable, (r) => r.old.parseFailed),
  stoppedEarly: usable.filter((r) => r.old.stoppedAt).map((r) => ({ repo: r.repo, ...r.old.stoppedAt })),
};

const byRule = {};
let repeats = 0;
for (const r of usable) {
  const seen = new Set();
  for (const f of r.new.findings) {
    byRule[f.rule] = (byRule[f.rule] || 0) + 1;
    const k = `${f.rule}:${f.file}:${f.line}`;
    if (seen.has(k)) repeats++; else seen.add(k);
  }
}

const summary = {
  clones: results.length, status,
  reconciliation: { published, inDuplicateRows: inDupRows, inClonesNotUsable: inNotUsable, left: published - inDupRows - inNotUsable, reproducedOnUsable: old.findings },
  prevalence: {
    published: '323 / 368 (87.8%)',
    usable: { repos: usable.length, withFinding, rate: pct(withFinding, usable.length) },
    usableWithFiles: { repos: withFiles.length, withFinding: withFilesFinding, rate: pct(withFilesFinding, withFiles.length) },
  },
  study06OnUsable: old,
  coreEngineRound0: { findings: sum(usable, (r) => r.new.findings.length), byRule, repeatedFileLine: repeats, repos: usable.filter((r) => r.new.findings.length).length },
  notUsable: notUsable.map((r) => ({ index: r.index, repo: r.repo, status: statusOf(byIndex.get(r.index)), published: Number(r.study06_findings) })),
  sharedMismatch: results.flatMap((r) => (r.sharedMatch || []).filter((s) => !s.exact).map((s) => ({ repo: r.repo, ...s }))),
};
fs.writeFileSync(path.join(ROOT, 'results', 'summary-step1.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, notUsable: summary.notUsable.length, study06OnUsable: { ...old, stoppedEarly: old.stoppedEarly.length } }, null, 2));
