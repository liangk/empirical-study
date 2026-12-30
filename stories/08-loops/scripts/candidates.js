#!/usr/bin/env node
/**
 * Step 2: every place in product code where condition 1 of eval/criteria.md could hold,
 * and what core-engine reports there, in both corpora. Structure only: a place to read,
 * not a finding.
 *
 *   await     an awaited call in the body of a loop (not `for await`)
 *   loop      a for, for-of or for-in inside a loop, over a collection unrelated to it
 *   method    find, findIndex, some, every, filter or forEach inside a loop, the same
 *   includes  includes or indexOf inside a loop, the same (may be on a string)
 *   copy      the accumulator spread, concatenated or Object.assign-ed in a reduce
 *   repeat    JSON.parse or new RegExp inside a loop, with an input unrelated to it
 *   other     core-engine reports it and none of the above fits
 *
 * Usage: STUDY04_CLONES=<...> APPS=<...> CORE_ENGINE=<dist/index.js> DETECTOR=<...> node scripts/candidates.js
 * Writes data/candidates.jsonl and results/summary-corpora.json.
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { NOT_PRODUCT, walk } = require('./paths');
const req = createRequire(path.resolve(process.env.DETECTOR));
const parser = req('@babel/parser');
const traverse = req('@babel/traverse').default;
const core = require(path.resolve(process.env.CORE_ENGINE));

const HERE = path.join(__dirname, '..');
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const METHODS = new Set(['forEach', 'map', 'filter', 'reduce', 'find', 'findIndex', 'some', 'every', 'flatMap']);
const SCANS = new Set(['find', 'findIndex', 'some', 'every', 'filter', 'forEach']);
const isFn = (n) => /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/.test(n.type);
const strip = (n) => { while (n && /^(TSNonNull|TSAs|TSSatisfies|Parenthesized)Expression$/.test(n.type)) n = n.expression; return n; };
const method = (n) => (/^(Optional)?CallExpression$/.test(n.type) && /^(Optional)?MemberExpression$/.test(n.callee.type) && !n.callee.computed ? n.callee.property.name : null);

function names(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((x) => names(x, out)); return out; }
  if (node.type === 'Identifier') out.add(node.name);
  for (const k of Object.keys(node)) if (k !== 'loc' && !k.endsWith('Comments') && k !== 'typeAnnotation' && typeof node[k] === 'object') names(node[k], out);
  return out;
}
const cache = new WeakMap();
/** Names bound or assigned anywhere inside a loop: their value belongs to the pass. */
function bound(root) {
  if (cache.has(root)) return cache.get(root);
  const out = new Set();
  (function go(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(go);
    if (n.type === 'VariableDeclarator') names(n.id, out);
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') out.add(n.left.name);
    if (/^For(Of|In)Statement$/.test(n.type) && n.left.type === 'Identifier') out.add(n.left.name);
    if (n.params) names(n.params, out);
    for (const k of Object.keys(n)) if (k !== 'loc' && !k.endsWith('Comments')) go(n[k]);
  })(root);
  cache.set(root, out);
  return out;
}
/** The loops a node runs in, innermost first; `array` marks a callback. Stops at any other function. */
function loopsAround(p) {
  const out = [];
  for (let c = p, q = p.parentPath; q; c = q, q = q.parentPath) {
    if (LOOPS.has(q.node.type) && !['right', 'init', 'left'].includes(c.key)) out.push(q.node);
    if (isFn(q.node)) {
      if (q.listKey === 'arguments' && q.key === 0 && METHODS.has(method(q.parentPath.node))) out.push(q.node);
      else break;
    }
  }
  return out;
}
const unrelated = (expr, loops) => { const n = names(expr); return n.size > 0 && loops.every((l) => { const b = bound(l); return ![...n].some((x) => b.has(x)); }); };

function candidate(p) {
  const n = p.node;
  if (n.type === 'AwaitExpression') {
    if (!/CallExpression$/.test((strip(n.argument) || {}).type || '')) return null;
    const l = loopsAround(p)[0];
    return l && LOOPS.has(l.type) && !(l.type === 'ForOfStatement' && l.await) ? 'await' : null;
  }
  if (/^For(Of|In)?Statement$/.test(n.type)) {
    const l = loopsAround(p);
    if (!l.length || n.await) return null;
    if (n.type !== 'ForStatement') return unrelated(n.right, l) ? 'loop' : null;
    const own = names(n.init && n.init.declarations ? n.init.declarations.map((d) => d.id) : null);
    const rest = [...names(n.test)].filter((x) => !own.has(x)).map((name) => ({ type: 'Identifier', name }));
    return rest.length && unrelated(rest, l) ? 'loop' : null;
  }
  if (/^(Optional)?CallExpression$/.test(n.type)) {
    const m = method(n);
    if (m === 'reduce') return null;
    const l = m && loopsAround(p);
    if (!m || !l.length) return null;
    const obj = strip(n.callee.object);
    if (m === 'parse' && obj.name === 'JSON') return unrelated(n.arguments, l) ? 'repeat' : null;
    if (/Literal$|^ArrayExpression$/.test(obj.type)) return null;
    if (SCANS.has(m) && unrelated(obj, l)) return 'method';
    if ((m === 'includes' || m === 'indexOf') && unrelated(obj, l)) return 'includes';
    return null;
  }
  if (n.type === 'NewExpression' && n.callee.name === 'RegExp') { const l = loopsAround(p); return l.length && unrelated(n.arguments, l) ? 'repeat' : null; }
  return null;
}
/** Copies of the accumulator inside a reduce callback. */
function copies(p) {
  if (method(p.node) !== 'reduce') return [];
  const fn = p.node.arguments[0];
  if (!fn || !isFn(fn) || !fn.params[0] || fn.params[0].type !== 'Identifier') return [];
  const acc = fn.params[0].name, out = [];
  (function go(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(go);
    if (n !== fn && isFn(n)) return;
    if (/^(Object|Array)Expression$/.test(n.type) && (n.elements || n.properties).some((e) => e && e.type === 'SpreadElement' && e.argument.name === acc)) out.push(n);
    if (n.type === 'CallExpression' && method(n) === 'concat' && n.callee.object.name === acc) out.push(n);
    if (n.type === 'CallExpression' && method(n) === 'assign' && n.callee.object.name === 'Object' && n.arguments[0] && n.arguments[0].type === 'ObjectExpression' && n.arguments.some((a) => a.name === acc)) out.push(n);
    for (const k of Object.keys(n)) if (k !== 'loc' && !k.endsWith('Comments')) go(n[k]);
  })(fn.body);
  return out;
}
function parse(code, file) {
  const jsx = /\.ts$/.test(file) ? [] : ['jsx'];
  const base = [...jsx, 'decorators-legacy', 'decoratorAutoAccessors', 'importAttributes', 'explicitResourceManagement'];
  const opt = { sourceType: 'unambiguous', errorRecovery: true, allowReturnOutsideFunction: true };
  try { return parser.parse(code, { ...opt, plugins: [...base, 'typescript'] }); } catch (e) {
    if (/\.tsx?$/.test(file)) throw e;
    return parser.parse(code, { ...opt, plugins: [...base, ['flow', { all: true }]] });
  }
}

const table = (f) => { const [h, ...l] = fs.readFileSync(path.join(HERE, 'data', f), 'utf8').trim().split('\n').map((x) => x.split('\t')); return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i]]))); };
const list = [
  ...table('study04-commits.tsv').map((r) => ({ repo: r.repo, group: 'study04', root: process.env.STUDY04_CLONES })),
  ...table('apps-corpus.tsv').filter((r) => r.outcome === 'in').map((r) => ({ repo: r.repo, group: r.half, root: process.env.APPS })),
];
const RULE = { await: 'loop/sequential-await', loop: 'loop/nested-loops', method: 'loop/nested-array-methods', includes: '', copy: '', repeat: 'loop/json-parse-in-loop loop/regex-in-loop' };
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());
const S = { groups: {}, repositories: [] };
const out = fs.createWriteStream(path.join(HERE, 'data', 'candidates.jsonl'));
for (const { repo, group, root } of list) {
  const dir = path.join(root, repo.replace('/', '__'));
  const G = S.groups[group] ||= { repositories: 0, product_files: 0, unparsed: 0, candidates: {}, core_engine: {}, at_a_place: {}, core_engine_high: 0 };
  const R = { repo, group, product_files: 0, unparsed: 0, candidates: 0, core_engine: 0 };
  const seen = new Map();
  for (const f of walk(dir)) {
    const rel = path.relative(dir, f);
    if (NOT_PRODUCT.test(rel)) continue;
    R.product_files++;
    const code = fs.readFileSync(f, 'utf8');
    if (code.split('\n').some((x) => x.length > 1000 && !/^\s*(\/\/|\*|['"`])/.test(x))) { R.generated = (R.generated || 0) + 1; continue; }
    let ast;
    try { ast = parse(code, f); } catch { R.unparsed++; continue; }
    const add = (n, kind, what) => { const k = `${rel}:${n.loc.start.line}:${n.loc.start.column}:${kind}`; if (!seen.has(k)) seen.set(k, { repo, group, file: rel, line: n.loc.start.line, kind, what }); };
    traverse(ast, { noScope: true, enter(p) {
      const kind = candidate(p);
      if (kind) add(p.node, kind, method(p.node) || p.node.type);
      if (/^(Optional)?CallExpression$/.test(p.node.type)) for (const c of copies(p)) add(c, 'copy', 'reduce');
    } });
  }
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['loop'] }, registry);
  const byLine = new Map();
  for (const c of seen.values()) { const k = `${c.file}:${c.line}`; if (!byLine.has(k)) byLine.set(k, []); byLine.get(k).push(c); }
  for (const i of report.issues || report.findings) {
    const rel = path.relative(dir, path.resolve(dir, i.file)).replace(/\\/g, '/');
    if (NOT_PRODUCT.test(rel)) continue;
    R.core_engine++;
    G.core_engine[i.rule] = (G.core_engine[i.rule] || 0) + 1;
    if (i.severity === 'high') G.core_engine_high++;
    const same = (byLine.get(`${rel}:${i.line}`) || []).find((c) => RULE[c.kind] && RULE[c.kind].includes(i.rule) && (c.kind !== 'method' || i.title.includes(`.${c.what}()`)));
    if (same) { same.core_engine = i.severity; G.at_a_place[i.rule] = (G.at_a_place[i.rule] || 0) + 1; }
    else seen.set(`${rel}:${i.line}:${i.column}:${i.rule}`, { repo, group, file: rel, line: i.line, kind: 'other', what: i.rule, core_engine: i.severity });
  }
  for (const c of seen.values()) {
    out.write(JSON.stringify(c) + '\n');
    const k = G.candidates[c.kind] ||= { places: 0, core_engine: 0 };
    k.places++; if (c.core_engine) k.core_engine++;
    if (c.kind !== 'other') R.candidates++;
  }
  G.repositories++; G.product_files += R.product_files; G.unparsed += R.unparsed; G.generated = (G.generated || 0) + (R.generated || 0);
  S.repositories.push(R);
  console.error(JSON.stringify(R));
}
out.end();
fs.writeFileSync(path.join(HERE, 'results', 'summary-corpora.json'), JSON.stringify(S, null, 1) + '\n');
console.log(JSON.stringify(S.groups, null, 1));
