#!/usr/bin/env node
/**
 * Step 1: why Study 03's parser failed on .js files, and what that hid.
 *
 * Usage: KEEP=<trees kept by scan-repo.js> OLD_JS=<...> node scripts/parse-failures.js
 *
 * parser.ts turns on the JSX plugin by extension (.jsx, .tsx, .ts), so a .js
 * file containing JSX is a parse error and is skipped. Each failed .js file is
 * parsed again as .jsx, then with Flow syntax allowed. In React repositories
 * Study 03's React detector then runs on it, to count what it would have
 * reported. Writes results/parse-failures-step1.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, tsv, frameworkOf, rawFile } = require('./lib');

const { KEEP, OLD_JS } = process.env;
if (!KEEP || !OLD_JS) { console.error('set KEEP and OLD_JS'); process.exit(2); }
const { parseCode } = require(path.join(OLD_JS, 'detector', 'parser.js'));
const { detectReactLeaks } = require(path.join(OLD_JS, 'detector', 'react-detector.js'));
const babel = require(path.join(OLD_JS, '..', '@babel', 'parser'));
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt',
  'vendor', '__pycache__', '.cache', '.output', 'out', 'public', 'static',
  '.angular', '.svelte-kit', 'storybook-static',
]);
const attempt = (f) => { try { return f(); } catch { return null; } };

const reason = { jsx: 0, flow: 0, other: 0 };
const perRepo = [];
const lost = {};
for (const pin of tsv('study03-commits.tsv')) {
  if (pin.same_commit_as || !fs.existsSync(rawFile(pin))) continue;
  if (!JSON.parse(fs.readFileSync(rawFile(pin), 'utf8')).reproduced) continue;
  const react = frameworkOf(pin.index) === 'react';
  let failed = 0;
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(e.name)) continue;
      const file = path.join(dir, e.name);
      if (e.isDirectory()) { walk(file); continue; }
      if (!/\.js$/i.test(e.name) || fs.statSync(file).size > 500_000) continue;
      const code = fs.readFileSync(file, 'utf8');
      if (attempt(() => parseCode(code, file))) continue;
      failed++;
      let ast = attempt(() => parseCode(code, file.replace(/js$/i, 'jsx')));
      if (ast) reason.jsx++;
      else {
        ast = attempt(() => babel.parse(code, { sourceType: 'module', errorRecovery: true, allowReturnOutsideFunction: true, plugins: ['jsx', 'flow', 'decorators-legacy'] }));
        reason[ast ? 'flow' : 'other']++;
      }
      if (ast && react) for (const i of detectReactLeaks(ast, { sourceCode: code, filePath: file, ast, framework: 'react' })) lost[i.type] = (lost[i.type] || 0) + 1;
    }
  })(path.join(KEEP, pin.index));
  if (failed) perRepo.push({ repo: pin.url.replace('https://github.com/', ''), failed });
}
const out = {
  failed: perRepo.reduce((a, r) => a + r.failed, 0), reason, repositories: perRepo.length,
  most: perRepo.sort((a, b) => b.failed - a.failed).slice(0, 10),
  findingsLostInReactRepos: { total: Object.values(lost).reduce((a, b) => a + b, 0), byType: lost },
};
fs.writeFileSync(path.join(ROOT, 'results', 'parse-failures-step1.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
