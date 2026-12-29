/** Shared by the Step 1 scripts: paths, TSV reading, and which rows are one repository. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STUDY = path.join(ROOT, '..', '..', 'studies', '03-memory-leaks');
const RAW = path.join(ROOT, 'results', 'raw');

function tsv(file) {
  const full = path.join(ROOT, 'data', file);
  if (!fs.existsSync(full)) return [];
  const [header, ...rows] = fs.readFileSync(full, 'utf8').trim().split(/\r?\n/);
  const cols = header.split('\t');
  return rows.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v ?? ''])));
}

const norm = (u) => u.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
const corpus = tsv('corpus.tsv');
const primary = new Map(tsv('primary-framework.tsv').map((r) => [norm(r.url), r.primary]));

/** Every list row of the URL that row `index` cloned. */
const rowsOf = (index) => {
  const url = norm(corpus.find((r) => r.index === index).url);
  return corpus.filter((r) => norm(r.url) === url);
};

/** The framework a repository is counted under (decision 2026-12-29). */
const frameworkOf = (index) => {
  const rows = rowsOf(index);
  return primary.get(norm(rows[0].url)) || rows[0].framework;
};

const rawFile = (row) => path.join(RAW, `${row.index.padStart(3, '0')}__${row.url.replace(/^https:\/\/github\.com\//, '').replace(/\//g, '__')}.json`);

module.exports = { ROOT, STUDY, RAW, tsv, norm, corpus, rowsOf, frameworkOf, rawFile };
