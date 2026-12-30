#!/usr/bin/env node
/**
 * Print the code around sampled places for a labeller: the function they are in, the loops
 * from the outermost one down, and where the names in the collection come from.
 *
 * Usage: STUDY04_CLONES=<...> APPS=<...> DETECTOR=<...> node scripts/context.js <ids.txt | all> [from] [to]
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const req = createRequire(path.resolve(process.env.DETECTOR));
const parser = req('@babel/parser');
const traverse = req('@babel/traverse').default;
const HERE = path.join(__dirname, '..');
const W = 150, BODY = Number(process.env.BODY || 26);
const [h, ...l] = fs.readFileSync(path.join(HERE, 'eval', 'sample.tsv'), 'utf8').trim().split('\n').map((x) => x.split('\t'));
let rows = l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i]])));
const [which, from = 1, to = rows.length] = process.argv.slice(2);
if (which !== 'all') { const ids = new Set(fs.readFileSync(which, 'utf8').split(/\s+/)); rows = rows.filter((r) => ids.has(r.id)); }
rows = rows.slice(from - 1, to);
const isFn = (n) => /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/.test(n.type);
const isLoop = (n) => /^(For|While|DoWhile)/.test(n.type);
const ARR = new Set(['forEach', 'map', 'filter', 'reduce', 'find', 'findIndex', 'some', 'every', 'flatMap']);
const method = (n) => (n && /CallExpression$/.test(n.type) && n.callee.property ? n.callee.property.name : null);
function names(n, out = new Set()) {
  if (!n || typeof n !== 'object') return out;
  if (Array.isArray(n)) { n.forEach((x) => names(x, out)); return out; }
  if (n.type === 'Identifier') out.add(n.name);
  if (/MemberExpression$/.test(n.type) && !n.computed) return names(n.object, out);
  for (const k of Object.keys(n)) if (k !== 'loc' && !k.endsWith('Comments') && k !== 'typeAnnotation') names(n[k], out);
  return out;
}
for (const r of rows) {
  const f = path.join(r.group === 'study04' ? process.env.STUDY04_CLONES : process.env.APPS, r.repo.replace('/', '__'), r.file);
  const code = fs.readFileSync(f, 'utf8'), lines = code.split('\n'), at = Number(r.line);
  const show = (n, mark = ' ') => `${String(n).padStart(5)}${mark} ${(lines[n - 1] || '').replace(/\t/g, '  ').slice(0, W)}`;
  let fn = null, outer = at, end = at, coll = null, named = null;
  try {
    const plugins = [...(/\.ts$/.test(f) ? [] : ['jsx']), 'decorators-legacy', 'decoratorAutoAccessors', 'importAttributes'];
    let ast;
    try { ast = parser.parse(code, { sourceType: 'unambiguous', errorRecovery: true, allowReturnOutsideFunction: true, plugins: [...plugins, 'typescript'] }); } catch { ast = parser.parse(code, { sourceType: 'unambiguous', errorRecovery: true, plugins: [...plugins, ['flow', { all: true }]] }); }
    let target = null;
    traverse(ast, { noScope: true, enter(p) {
      const n = p.node;
      if (!n.loc || target) return;
      const okLine = n.loc.start.line === at;
      const m = method(n);
      if (okLine && ((r.kind === 'await' && n.type === 'AwaitExpression') || (r.kind === 'loop' && n.type === r.what) || (['method', 'includes'].includes(r.kind) && m === r.what) || (r.kind === 'repeat' && (m === 'parse' || n.type === 'NewExpression')) || (r.kind === 'copy' && /^(ObjectExpression|ArrayExpression|CallExpression)$/.test(n.type)))) target = p;
    } });
    if (target) {
      end = target.node.loc.end.line;
      coll = r.kind === 'loop' ? target.node.right || target.node.test : ['method', 'includes'].includes(r.kind) ? target.node.callee.object : r.kind === 'repeat' ? target.node.arguments : null;
      for (let q = target.parentPath; q; q = q.parentPath) {
        if (isLoop(q.node) || ARR.has(method(q.node))) { outer = q.node.loc.start.line; if (r.kind === 'await' || r.kind === 'copy') end = Math.max(end, q.node.loc.end.line); }
        if (isFn(q.node)) {
          const cb = q.listKey === 'arguments' && ARR.has(method(q.parentPath.node));
          if (!cb && !fn) { fn = q.node; }
          if (!cb) break;
        }
      }
      for (let q = target.parentPath; q; q = q.parentPath) if (isFn(q.node) && !(q.listKey === 'arguments' && ARR.has(method(q.parentPath.node)))) { named = q.node.loc.start.line; if (q.node.id || q.node.key || (q.parentPath.node.type === 'VariableDeclarator')) break; }
    }
  } catch (e) { console.log('parse', e.message); }
  console.log(`\n### ${r.id} [${r.kind}:${r.what}] ${r.repo} ${r.file}:${r.line}`);
  const printed = new Set();
  const put = (n, m) => { if (n >= 1 && n <= lines.length && !printed.has(n)) { printed.add(n); console.log(show(n, m)); } };
  if (named && named < outer - 4) { put(named); put(named + 1); }
  const a = Math.max(1, Math.min(outer, at) - (outer - (named || 0) < 8 && named ? Math.min(outer - named, 8) : 3));
  if (at - a > BODY - 6) { for (let n = a; n < a + 7; n++) put(n); console.log('      ...'); for (let n = at - 10; n <= at + 6; n++) put(n, n === at ? '>' : ' '); } else {
    const b = Math.max(Math.min(end, a + BODY), at + 5);
    for (let n = a; n <= b; n++) put(n, n === at ? '>' : ' ');
  }
  if (coll) for (const nm of [...names(coll)].filter((x) => x !== 'undefined').slice(0, 3)) {
    const re = new RegExp(`\\b(const|let|var)\\s+(\\{[^}]*\\b|\\[[^\\]]*\\b)?${nm.replace(/\$/g, '\\$')}\\b|\\b${nm.replace(/\$/g, '\\$')}\\s*[?]?:\\s*[A-Z{(\\[a-z]|^import.*\\b${nm.replace(/\$/g, '\\$')}\\b|\\b${nm.replace(/\$/g, '\\$')}\\s*=[^=>]`);
    let c = 0;
    for (let n = at; n >= 1 && c < 2; n--) if (re.test(lines[n - 1])) { if (!printed.has(n)) { put(n, '='); if (/[({[,=]\s*$/.test(lines[n - 1])) { put(n + 1, '='); put(n + 2, '='); } } c++; }
  }
}
