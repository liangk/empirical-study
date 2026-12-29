#!/usr/bin/env node
/**
 * Stage 2: try the memory solution generator on every finding of a round.
 *
 * Usage: KEEP=<trees> CORE_ENGINE=<dist/index.js> node scripts/check-solutions.js [round] [--print]
 *
 * For each file with a finding: ask for solutions, paste each `memory-cleanup`
 * over its codeBefore, and check from outside that
 *   - codeBefore stands exactly once in the file, so it can be pasted over;
 *   - the file parses with no new errors;
 *   - the finding is gone and no memory finding is new.
 * Then paste all of a file's rewrites together and check that only the findings
 * without a rewrite are left. Writes results/solutions-<round>.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib');
const ce = require(process.env.CORE_ENGINE);
const { parse } = require(require.resolve('@babel/parser', { paths: [process.env.CORE_ENGINE] }));
const round = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'r7';
const print = process.argv.includes('--print');
const P = { sourceType: 'unambiguous', plugins: ['jsx', 'typescript', 'decorators-legacy'], errorRecovery: true };
const labels = new Map(fs.readFileSync(path.join(ROOT, 'eval', 'census-r7.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')).map((c) => [`${c[1]}:${c[2]}`, { repo: c[0], label: c[4] }]));
const detect = (file, code) => { const ast = parse(code, P); return { errors: ast.errors.length, issues: ce.memoryRules[0].detect(file, code, ast) }; };
(async () => {
  const { repos } = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'rounds', `${round}.json`), 'utf8'));
  const rows = [];
  for (const [index, r] of Object.entries(repos)) for (const file of new Set(r.findings.map((f) => f.file))) {
    const code = fs.readFileSync(path.join(process.env.KEEP, index, file), 'utf8');
    const before = detect(file, code);
    const pasted = new Map();
    for (const issue of before.issues) {
      const [s] = await ce.generateSolutionsFor(issue);
      const l = labels.get(`${file}:${issue.line}`);
      const row = { repo: l.repo, file, line: issue.line, rule: issue.rule, label: l.label, solution: s?.type ?? 'none', what: s?.description };
      if (s?.type === 'memory-cleanup') {
        const at = code.indexOf(issue.codeBefore);
        const after = code.slice(0, at) + s.code + code.slice(at + issue.codeBefore.length);
        const now = detect(file, after);
        const same = before.issues.filter((i) => i.codeBefore === issue.codeBefore).length;
        row.checks = { once: at >= 0 && code.indexOf(issue.codeBefore, at + 1) < 0, parses: now.errors <= before.errors, gone: now.issues.length === before.issues.length - same };
        row.lines = issue.codeBefore.split('\n').length;
        pasted.set(issue.codeBefore, s.code);
      }
      rows.push(row);
      if (print) console.log(`\n### ${row.repo} ${file}:${issue.line} [${l.label}] ${row.solution} ${row.lines ?? ''}\n${s?.description ?? ''}\n${s?.code ? diff(issue.codeBefore, s.code) : ''}`);
    }
    if (pasted.size > 1) {
      let all = code;
      for (const [b, a] of pasted) all = all.replace(b, () => a);
      const left = detect(file, all).issues.length;
      if (left !== before.issues.filter((i) => !i.codeAfter).length) rows.push({ file, solution: 'CONFLICT', left });
    }
  }
  const n = {};
  for (const r of rows) { const k = `${r.label === 'tp' ? 'leak' : 'not a leak'}: ${r.solution}`; n[k] = (n[k] || 0) + 1; }
  const failed = rows.filter((r) => r.solution === 'CONFLICT' || (r.checks && Object.values(r.checks).includes(false)));
  fs.writeFileSync(path.join(ROOT, 'results', `solutions-${round}.json`), JSON.stringify({ summary: n, failed: failed.length, rows }, null, 1) + '\n');
  console.log(n); console.log('failed', failed);
})();
/** Changed lines with one line of context: enough to read a rewrite. */
function diff(a, b) {
  const x = a.split(/\r?\n/), y = b.split(/\r?\n/);
  const t = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < x.length || j < y.length;) {
    if (i < x.length && j < y.length && x[i] === y[j]) { out.push(`  ${x[i]}`); i++; j++; }
    else if (j < y.length && (i >= x.length || t[i][j + 1] >= t[i + 1][j])) out.push(`+ ${y[j++]}`);
    else out.push(`- ${x[i++]}`);
  }
  return out.filter((l, i) => l[0] !== ' ' || [out[i - 1], out[i + 1]].some((k) => k && k[0] !== ' ')).map((l) => l.slice(0, 170)).join('\n');
}
