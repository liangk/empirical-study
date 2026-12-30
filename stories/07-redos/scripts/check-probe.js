#!/usr/bin/env node
/**
 * What Study 10's dynamic probe ran. scripts/test-performance.ts calls
 * testPattern(finding.pattern), and `pattern` holds the name of the check that fired,
 * not the regex. This lists the strings it compiled, from the study's own output, and
 * times each on the study's own largest input.
 *
 * Usage: STUDY10=<studies/10-redos> node scripts/check-probe.js
 * Reads results/scan-results.json and results/performance-analysis.json there (not in git).
 * Writes results/probe-check.json.
 */
const fs = require('fs');
const path = require('path');

const STUDY = path.resolve(process.env.STUDY10 || path.join(__dirname, '..', '..', '..', 'studies', '10-redos'));
const src = fs.readFileSync(path.join(STUDY, 'scripts', 'test-performance.ts'), 'utf8').split(/\r?\n/);
const line = src.findIndex((l) => l.includes('testPattern(finding.pattern)')) + 1;
const scan = JSON.parse(fs.readFileSync(path.join(STUDY, 'results', 'scan-results.json'), 'utf8'));
const ran = {};
for (const r of scan) for (const f of r.findings) ran[f.pattern] = (ran[f.pattern] || 0) + 1;
const input = 'a'.repeat(40) + 'Z';
const rows = Object.entries(ran).map(([p, n]) => ({ compiled: `/${p}/`, times: n, matches: new RegExp(p).test(input) }));
const report = JSON.parse(fs.readFileSync(path.join(STUDY, 'results', 'performance-analysis.json'), 'utf8')).summary;
const out = { source_line: `scripts/test-performance.ts:${line} testPattern(finding.pattern)`, input: "'a' x 40 + 'Z'", strings_compiled: rows, tests: rows.reduce((a, r) => a + r.times, 0), study_reported: report };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'probe-check.json'), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
