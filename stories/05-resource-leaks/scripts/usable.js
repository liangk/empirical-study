#!/usr/bin/env node
/**
 * Write results/raw/_usable.json: one entry per distinct repository (359),
 * at the commit Step 1 pinned (or, for an empty row, the commit it was
 * checked at), with Study 06's findings there and core-engine round 0's.
 * Duplicate rows are left out: a URL listed twice is one repository.
 * keep-trees.js and split-round0.js read it.
 *
 * Usage: node scripts/usable.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'results', 'raw');
const [header, ...lines] = fs.readFileSync(path.join(ROOT, 'data', 'corpus.tsv'), 'utf8').trim().split(/\r?\n/);
const cols = header.split('\t');
const corpus = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])));
const byIndex = new Map();
for (const f of fs.readdirSync(RAW).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
  const r = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
  byIndex.set(r.index, r);
}
const norm = (p) => String(p).replace(/\\/g, '/');
const out = [];
const seen = new Set();
for (const row of corpus) {
  if (row.duplicate_of || seen.has(row.url)) continue;
  seen.add(row.url);
  const r = byIndex.get(row.index);
  if (!r || !(r.pinned || r.empty)) { console.error(`not usable: ${row.index} ${row.repo}`); continue; }
  out.push({
    index: row.index, repo: row.repo, url: row.url, domain: row.domain, commit: r.commit,
    study06: { files: r.old.files, findings: r.old.findings.map((x) => ({ file: norm(x.file), line: x.line, patternType: x.patternType, method: x.method })) },
    round0: { files: r.new.files, findings: r.new.findings.map((x) => ({ rule: x.rule, file: norm(x.file), line: x.line, severity: x.severity })) },
  });
}
fs.writeFileSync(path.join(RAW, '_usable.json'), JSON.stringify(out));
const n = (k) => out.reduce((a, r) => a + r[k].findings.length, 0);
console.log(`${out.length} repositories; Study 06 ${n('study06')} findings, round 0 ${n('round0')}`);
