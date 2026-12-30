#!/usr/bin/env node
/**
 * Run Study 10's own detector, unchanged, on small examples, and say which of its
 * checks can fire at all. Each example is written to a file and scanned as the study
 * scanned a repository's files.
 *
 * Usage: node scripts/check-detector.js   (after `npm ci` in studies/10-redos)
 * Env:   STUDY10  path of studies/10-redos (default: beside stories/)
 * Writes results/detector-check.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const STUDY = path.resolve(process.env.STUDY10 || path.join(__dirname, '..', '..', '..', 'studies', '10-redos'));
require(path.join(STUDY, 'node_modules', 'ts-node')).register({ cwd: STUDY, transpileOnly: true, compilerOptions: { module: 'commonjs', moduleResolution: 'node' } });
const { detectInFile } = require(path.join(STUDY, 'src', 'step3-static-analysis', 'detector', 'redos-detector.ts'));

// [regex, can it backtrack exponentially or polynomially, what it is]
const EXAMPLES = [
  ['/(a+)+$/', true, 'nested quantifier'],
  ['/(a*)*$/', true, 'nested quantifier, the article\'s BM-01'],
  ['/((a+)+)+$/', true, 'nested groups, the article\'s BM-04'],
  ['/(a{1,100})*b/', true, 'repeated bounded group, the article\'s BM-03'],
  ['/^([a-zA-Z0-9_%+-]+)+@([a-zA-Z0-9.-]+)+\\.[a-zA-Z]{2,}$/', true, 'email validator, the article\'s BM-05'],
  ['/\\s+$/', true, 'polynomial: unanchored trailing whitespace'],
  ['/a{100,}$/', true, 'large repetition'],
  ['/(a|a)*$/', true, 'overlapping alternatives, the article\'s BM-02'],
  ['/^(token|token)+end$/', true, 'the article\'s BM-06'],
  ['/^(view|edit)?$/', false, 'alternation, nothing repeated'],
  ['/(?:not a function|has no method)/', false, 'alternation, nothing repeated'],
  ['/^(a|b)$/', false, 'alternation, nothing repeated'],
  ['/^a|b$/', false, 'alternation outside a group'],
  ['/^abc$/', false, 'no choice at all'],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's10-'));
const rows = EXAMPLES.map(([regex, risky, what], i) => {
  const file = path.join(dir, `${i}.js`);
  fs.writeFileSync(file, `const r = ${regex};\n`);
  const [f] = detectInFile(file);
  return { regex, what, risky, reported: f ? f.pattern : null, complexityScore: f ? f.complexityScore : null };
});
const out = { examples: rows, risky_missed: rows.filter((r) => r.risky && !r.reported).length, safe_reported: rows.filter((r) => !r.risky && r.reported).length };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'detector-check.json'), JSON.stringify(out, null, 1) + '\n');
for (const r of rows) console.log(`${r.risky ? 'risky' : 'safe '}  ${String(r.reported).padEnd(26)} ${r.regex}   ${r.what}`);
console.log(`risky and missed: ${out.risky_missed}; safe and reported: ${out.safe_reported}`);
