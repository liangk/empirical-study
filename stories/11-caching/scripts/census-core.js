#!/usr/bin/env node
/**
 * Step 1: what core-engine 1.8.0's two caching rules report on the 51 applications of the loops story, by
 * structure. Nothing is labelled here. The first class that fits:
 *
 *   not product     tests, examples, docs, scripts, vendored code
 *   an array's      `find` with a function as its first argument
 *   other text      repeated-expensive-call: the calls differ, for example two SQL statements. The rule
 *                   compares only literals and plain names
 *   other branches  one run of the function reaches only one of them
 *   same run        the same text twice, and one run can reach both
 *   rest            api-without-cache: a query, a request, or a `find` that is not an array's
 *
 * Files over 400 KB are left out: the rule walks the whole function again for every call and does not
 * finish on some of them.
 *
 * Usage: CORE_ENGINE=<1.8.0 dist/index.js> APPS=... DETECTOR=<any folder with @babel and glob> node scripts/census-core.js
 * Writes results/census-core.json and, for the sample, results/api-without-cache.tsv.
 */
const fs = require('fs');
const path = require('path');
const { read, text, traverse, fnOf, relation, NOT_PRODUCT } = require('./shape');
const { apps } = require('../../10-dom-manipulation/scripts/sets');
const { globSync } = require(require.resolve('glob', { paths: [process.env.DETECTOR] }));
const core = require(path.resolve(process.env.CORE_ENGINE));
const detect = core.getAllRules().find((r) => r.category === 'caching').detect;
const NAMES = /\b(fetch|axios|request|query|findAll|findMany|find|aggregate)\s*[(<]/;
const nameOf = (n) => (n.callee.property && n.callee.property.name) || n.callee.name;
const table = {}, sameRun = {}, rest = []; let findings = 0, big = 0;
for (const d of fs.readdirSync(process.env.APPS).sort()) {
  const repo = d.replace('__', '/'); if (!apps.has(repo.toLowerCase())) continue;
  const root = path.join(process.env.APPS, d);
  for (const file of globSync('**/*.{js,jsx,ts,tsx,mjs}', { cwd: root, ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/.next/**', '**/*.d.ts'], nodir: true })) {
    let code; try { code = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; }
    if (!NAMES.test(code)) continue;
    if (code.length > 400000) { big++; continue; }
    let ast; try { ast = read(code); } catch { continue; }
    const issues = detect(file, code, ast); if (!issues.length) continue;
    const at = new Map(); traverse(ast, { noScope: true, CallExpression(p) { const l = p.node.loc.start; const k = `${l.line}:${l.column}:${nameOf(p.node)}`; if (!at.has(k)) at.set(k, p); } });
    const product = !NOT_PRODUCT.test(file); const seen = new Set();
    for (const i of issues) {
      const rule = i.rule.split('/')[1]; const m = rule === 'api-without-cache' ? i.title.split(' ')[0] : i.title.split(': ')[1];
      const k = `${rule}:${i.line}:${i.column}:${m}`; if (seen.has(k)) continue; seen.add(k); findings++;
      const p = at.get(`${i.line}:${i.column}:${m}`); let c = 'rest';
      if (!product) c = 'not product';
      else if (p && /^(ArrowFunction|Function)Expression$/.test((p.node.arguments[0] || {}).type || '')) c = "an array's";
      else if (p && rule === 'repeated-expensive-call') {
        const fn = fnOf(p), t = text(code, p.node); const same = [...at.values()].filter((q) => fnOf(q) === fn && nameOf(q.node) === m && text(code, q.node) === t).sort((a, b) => a.node.start - b.node.start);
        c = same.length < 2 ? 'other text' : same.some((a, x) => same.slice(x + 1).some((b) => relation(a, b) === 'one path')) ? 'same run' : 'other branches';
      }
      const r = (table[rule] = table[rule] || { all: 0 }); r.all++; r[c] = (r[c] || 0) + 1;
      if (c === 'same run') { const k = text(code, p.node).slice(0, 60); (sameRun[m] = sameRun[m] || { findings: 0, examples: [] }).findings++; if (sameRun[m].examples.length < 8 && !sameRun[m].examples.includes(k)) sameRun[m].examples.push(k); }
      if (c === 'rest') rest.push([repo, file, i.line, m, i.snippet.replace(/\s+/g, ' ')]);
    }
  }
  process.stderr.write(`${repo} ${findings}\n`);
}
const out = { findings, filesOver400KB: big, table, sameRun };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'census-core.json'), `${JSON.stringify(out, null, 1)}\n`);
fs.writeFileSync(path.join(__dirname, '..', 'results', 'api-without-cache.tsv'), [['repo', 'file', 'line', 'method', 'code'], ...rest].map((r) => r.join('\t')).join('\n') + '\n');
console.log(JSON.stringify(out, null, 1));
