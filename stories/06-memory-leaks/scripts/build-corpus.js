#!/usr/bin/env node
/**
 * Build data/corpus.tsv from Study 03's own inputs and outputs.
 *
 * Usage:
 *   node scripts/build-corpus.js
 *
 * Reads:
 *   studies/03-memory-leaks/data/app-samples.md
 *     the list the scanner loaded (parsed with Study 03's own parser)
 *   studies/03-memory-leaks/results/scan-2026-02-15T21-28-19-270Z.json
 *     the scan behind the published article (gitignored, local only)
 *
 * Writes:
 *   data/corpus.tsv            one row per list row, in scan order
 *   results/summary-step0.json the counts quoted in README.md, Step 0
 *
 * corpus.tsv columns:
 *   index            position in the scan, 1-500 (the list's own numbers restart)
 *   repo             the label the scanner used; not always the repository cloned
 *   url              what it actually cloned
 *   framework        taken from the category heading; decides which detector ran
 *   study03_files, study03_findings
 *   cloned_after, cloned_before   bounds on the clone time (see below)
 *   duplicate_of     index of the first row with the same URL, if any
 *   status           ok | clone_failed | no_files
 *
 * Clone time. The scanner works through the list one row at a time, makes a
 * fresh --depth 1 clone for every row, and records how long each scan took but
 * not how long each clone took. The run ended at metadata.timestamp and lasted
 * metadata.durationMs, so row i was cloned
 *   after  start + the scan time of rows before i
 *   before end   - the scan time of row i and every row after it
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STUDY = path.join(ROOT, '..', '..', 'studies', '03-memory-leaks');
const LIST = path.join(STUDY, 'data', 'app-samples.md');
const SCAN = path.join(STUDY, 'results', 'scan-2026-02-15T21-28-19-270Z.json');

// Same parse as Study 03's scanner.ts.
const list = [];
let framework = 'unknown';
for (const line of fs.readFileSync(LIST, 'utf8').split('\n')) {
  const c = line.match(/^## Category \d+:\s*(.+)/);
  if (c) {
    framework = /react/i.test(c[1]) ? 'react' : /vue/i.test(c[1]) ? 'vue' : /angular/i.test(c[1]) ? 'angular' : 'unknown';
    continue;
  }
  const r = line.match(/^\|\s*\d+\s*\|\s*([^\|]+)\s*\|\s*(https?:\/\/[^\s|]+)/);
  if (r) list.push({ repo: r[1].trim(), url: r[2].trim(), framework });
}

const { metadata, results } = JSON.parse(fs.readFileSync(SCAN, 'utf8'));
if (list.length !== results.length) throw new Error(`list has ${list.length} rows, scan has ${results.length}`);
list.forEach((r, i) => {
  const s = results[i];
  if (s.repoUrl !== r.url || s.repoName !== r.repo || s.framework !== r.framework) throw new Error(`row ${i + 1}: list and scan disagree`);
});

const end = Date.parse(metadata.timestamp);
const start = end - metadata.durationMs;
const norm = (u) => u.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

const firstByUrl = new Map();
let before = 0;
let remaining = results.reduce((a, r) => a + r.scanDurationMs, 0);
const rows = results.map((s, i) => {
  const key = norm(s.repoUrl);
  const first = firstByUrl.get(key);
  if (!first) firstByUrl.set(key, i + 1);
  const row = {
    index: i + 1, repo: s.repoName, url: s.repoUrl, framework: s.framework,
    study03_files: s.filesScanned, study03_findings: s.issues.length,
    cloned_after: iso(start + before), cloned_before: iso(end - remaining),
    duplicate_of: first || '', status: s.error ? 'clone_failed' : s.filesScanned ? 'ok' : 'no_files',
  };
  before += s.scanDurationMs;
  remaining -= s.scanDurationMs;
  return row;
});

const cols = Object.keys(rows[0]);
fs.writeFileSync(path.join(ROOT, 'data', 'corpus.tsv'), [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');

// ---- counts --------------------------------------------------------------

const NON_PRODUCT = /(^|\/)(tests?|__tests__|specs?|e2e|cypress|examples?|docs?|scripts|benchmarks?|fixtures|stories|playgrounds?|demos?)\/|\.(test|spec|stories|min)\./i;
const count = (xs, f) => xs.reduce((a, x) => { const k = f(x); a[k] = (a[k] || 0) + 1; return a; }, {});
const inRepo = (issue, s) => issue.filePath.slice(s.repoName.length + 1);

function describe(indexes) {
  const scans = indexes.map((i) => results[i - 1]);
  const all = scans.flatMap((s) => s.issues.map((x) => ({ ...x, rel: inRepo(x, s), row: s })));
  const keys = new Set(all.map((x) => [x.row.repoUrl, x.framework, x.rel, x.lineNumber, x.type, x.setupCall].join('|')));
  const ok = scans.filter((s) => s.filesScanned);
  return {
    repositories: scans.length, withFiles: ok.length, files: scans.reduce((a, s) => a + s.filesScanned, 0),
    findings: all.length, withFinding: scans.filter((s) => s.issues.length).length,
    byFramework: count(all, (x) => x.framework), byType: count(all, (x) => x.type),
    bySetup: Object.fromEntries(Object.entries(count(all, (x) => x.setupCall)).sort((a, b) => b[1] - a[1]).slice(0, 12)),
    timersThatAreRaf: all.filter((x) => x.type === 'missing_timer_cleanup' && x.setupCall === 'requestAnimationFrame').length,
    nonProductPaths: all.filter((x) => NON_PRODUCT.test(x.rel)).length,
    inVueFiles: all.filter((x) => x.rel.endsWith('.vue')).length,
    reactNeverCheckedForCleanup: all.filter((x) => x.framework === 'react' && x.type !== 'missing_effect_cleanup').length,
    sameLineSameTypeRepeats: all.length - keys.size,
  };
}

const distinct = rows.filter((r) => !r.duplicate_of);
const byUrl = new Map();
for (const r of rows) byUrl.set(norm(r.url), [...(byUrl.get(norm(r.url)) || []), r]);
const groups = [...byUrl.values()];
const summary = {
  scan: path.basename(SCAN), started: iso(start), ended: iso(end),
  published: describe(rows.map((r) => r.index)),
  distinctUrls: describe(distinct.map((r) => r.index)),
  duplicates: {
    rows: rows.length - distinct.length, urlsListedMoreThanOnce: groups.filter((g) => g.length > 1).length,
    findingsInDuplicateRows: rows.filter((r) => r.duplicate_of).reduce((a, r) => a + r.study03_findings, 0),
    urlsUnderTwoFrameworks: groups.filter((g) => new Set(g.map((r) => r.framework)).size > 1).map((g) => g.map((r) => `${r.url.replace('https://github.com/', '')} ${r.framework} ${r.study03_findings}`)),
  },
  status: count(rows, (r) => r.status),
  labelDiffersFromUrl: rows.filter((r) => norm(r.url) !== `https://github.com/${r.repo}`.toLowerCase()).length,
};
fs.writeFileSync(path.join(ROOT, 'results', 'summary-step0.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 1));
