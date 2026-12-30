#!/usr/bin/env node
/**
 * Step 1: what the reproduced findings are made of, and which loops neither detector
 * looks at. Counts by structure only. It says where to read, not what is slow.
 *
 * Usage: WORK=<clones, checked out by pin-commits.js> CORE_ENGINE=<core-engine dist/index.js> \
 *        DETECTOR=<compiled js-loop-detector.js> node scripts/census.js
 * Writes results/summary-step1.json.
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const req = createRequire(path.resolve(process.env.DETECTOR));
const parser = req('@babel/parser');
const traverse = req('@babel/traverse').default;
const { detectIssues } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));

const HERE = path.join(__dirname, '..');
const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|fixtures|__fixtures__|examples?|docs?|benchmarks?|scripts|vendor|third_party|e2e|integration-tests|website|playground|test-utils)(\/|$)|\.(test|spec)\.|\.min\./;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const METHODS = new Set(['forEach', 'map', 'filter', 'reduce', 'find', 'findIndex', 'some', 'every', 'flatMap']);
const SCANS = new Set(['find', 'findIndex', 'filter', 'some', 'every', 'includes', 'indexOf', 'forEach']);
const isFn = (n) => /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/.test(n.type);
const method = (n) => n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : null;

function names(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((x) => names(x, out)); return out; }
  if (node.type === 'Identifier') out.add(node.name);
  for (const k of Object.keys(node)) if (k !== 'loc' && !k.endsWith('Comments') && typeof node[k] === 'object') names(node[k], out);
  return out;
}
/** Everything declared anywhere inside a node: a value built inside the loop depends on the pass. */
const cache = new WeakMap();
function declared(root) {
  if (cache.has(root)) return cache.get(root);
  const out = new Set();
  (function go(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(go);
    if (n.type === 'VariableDeclarator') names(n.id, out);
    if (n.params) names(n.params, out);
    for (const k of Object.keys(n)) if (k !== 'loc' && !k.endsWith('Comments')) go(n[k]);
  })(root);
  cache.set(root, out);
  return out;
}
/** The loops a node really runs in, innermost first. Stops at a function that is only defined there. */
function loopsAround(p) {
  const out = [];
  for (let c = p, q = p.parentPath; q; c = q, q = q.parentPath) {
    if (LOOPS.has(q.node.type) && c.key !== 'right' && c.key !== 'init' && c.key !== 'left') out.push(q.node);
    if (isFn(q.node)) {
      const call = q.parentPath;
      if (call && METHODS.has(method(call.node)) && q.listKey === 'arguments') out.push(q.node);
      else break;
    }
  }
  return out;
}
/** Study 04 counts every one of these ancestors as a loop, wherever in it the node sits. */
const oldLoop = (n) => LOOPS.has(n.type) || METHODS.has(method(n));
function oldDepth(p) { let d = 0; for (let q = p.parentPath; q; q = q.parentPath) if (oldLoop(q.node)) d++; return d; }
/** Why a node that Study 04 places in a loop does not run once per pass. */
function whyNot(p) {
  let crossed = false;
  for (let c = p, q = p.parentPath; q; c = q, q = q.parentPath) {
    if (oldLoop(q.node)) {
      if (crossed) return 'not per pass: in a function defined there';
      return c.key === 'callee' ? 'not per pass: before the array method in a chain' : 'not per pass: loop header or plain argument';
    }
    const callback = isFn(q.node) && q.listKey === 'arguments' && q.parentPath && METHODS.has(method(q.parentPath.node));
    if (isFn(q.node) && !callback) crossed = true;
  }
  return 'unexplained';
}
const independent = (expr, loops) => { const n = names(expr); return loops.every((l) => ![...declared(l)].some((x) => n.has(x))); };

function awaitPlace(p) {
  for (let c = p, q = p.parentPath; q; c = q, q = q.parentPath) {
    const t = q.node.type;
    if (LOOPS.has(t)) {
      if (['right', 'init', 'left'].includes(c.key)) continue;
      return t === 'ForOfStatement' && q.node.await ? 'body of for await' : /While/.test(t) ? 'body of while' : 'body of for';
    }
    if (isFn(q.node)) {
      const m = q.parentPath && q.listKey === 'arguments' && method(q.parentPath.node);
      if (m === 'reduce') return 'reduce callback';
      if (m && METHODS.has(m)) return 'array callback, never sequential';
      return whyNot(p);
    }
  }
  return whyNot(p);
}

function parse(code) {
  return parser.parse(code, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript', 'decorators-legacy'], errorRecovery: true });
}
const inc = (o, ...ks) => { const last = ks.pop(); let c = o; for (const k of ks) c = c[k] ||= {}; c[last] = (c[last] || 0) + 1; };

const commits = fs.readFileSync(path.join(HERE, 'data', 'study04-commits.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')[0]);
const S = { files: 0, unparsed: 0, unparsed_product: 0, unparsed_by_repo: {}, traverse_failed: 0, study04: { all: {}, product: {} }, not_looked_at: { all: {}, product: {} }, core_engine: {} };
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

for (const repo of commits) {
  const dir = path.join(process.env.WORK, repo.replace('/', '__'));
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d)) {
      if (SKIP.has(e)) continue;
      const f = path.join(d, e), s = fs.statSync(f, { throwIfNoEntry: false });
      if (!s) continue;
      if (s.isDirectory()) walk(f); else if (['.js', '.ts', '.jsx', '.tsx', '.mjs'].includes(path.extname(e))) files.push(f);
    }
  })(dir);
  for (const f of files) {
    S.files++;
    const rel = path.relative(dir, f);
    const scopes = NOT_PRODUCT.test(rel) ? ['all'] : ['all', 'product'];
    const code = fs.readFileSync(f, 'utf8');
    let ast;
    try { ast = parse(code); } catch { S.unparsed++; if (scopes[1]) S.unparsed_product++; inc(S.unparsed_by_repo, repo); continue; }
    const reported = new Map();
    for (const i of detectIssues(f)) reported.set(`${i.line}:${i.column}:${i.kind}`, (reported.get(`${i.line}:${i.column}:${i.kind}`) || 0) + 1);
    const hit = (n, kind) => reported.get(`${n.loc.start.line}:${n.loc.start.column}:${kind}`);
    const add = (group, ...ks) => scopes.forEach((s) => inc(S[group][s], ...ks));
    try {
      traverse(ast, { noScope: true, enter(p) {
        const n = p.node;
        if (n.type === 'RegExpLiteral' && hit(n, 'regex-in-loop')) add('study04', 'regex-in-loop', loopsAround(p).length ? 'literal, compiled once' : whyNot(p));
        if (n.type === 'NewExpression' && hit(n, 'regex-in-loop')) {
          const l = loopsAround(p);
          add('study04', 'regex-in-loop', !l.length ? whyNot(p) : independent(n.arguments, l) ? 'new RegExp, same input' : 'new RegExp, built from the item');
        }
        if (n.type === 'CallExpression') {
          const l = loopsAround(p), m = method(n);
          if (m === 'parse' && n.callee.object.name === 'JSON' && hit(n, 'json-parse-in-loop')) add('study04', 'json-parse-in-loop', !l.length ? whyNot(p) : independent(n.arguments, l) ? 'same input by name' : 'input depends on the pass');
          if (p.parent.type === 'AwaitExpression' && hit(n, 'sequential-await-in-loop')) add('study04', 'sequential-await-in-loop', awaitPlace(p.parentPath));
          if (METHODS.has(m) && oldDepth(p) >= 2 && hit(n, 'nested-array-methods')) add('study04', 'nested-array-methods', !l.length ? whyNot(p) : independent(n.callee.object, l) ? 'over an unrelated collection' : 'over data from the pass');
          if (SCANS.has(m) && l.length && n.callee.object.type !== 'StringLiteral' && n.callee.object.type !== 'ArrayExpression' && independent(n.callee.object, l)) add('not_looked_at', `${m}() on an unrelated collection`);
        }
        if (LOOPS.has(n.type)) {
          const l = loopsAround(p);
          const src = n.right || n.test;
          const own = n.type === 'ForStatement' && src ? dropOwn(src, n) : null;
          const kind = own && !own.length ? 'fixed count' : src && independent(own ? { type: 'x', a: own } : src, l) ? 'unrelated collection' : 'data from the pass';
          if (hit(n, 'nested-loops')) add('study04', 'nested-loops', !l.length ? whyNot(p) : `${Math.min(l.length + 1, 3)}${l.length > 1 ? '+' : ''} levels, ${kind}`);
          else if (l.length && (n.type === 'ForStatement' || n.type === 'ForOfStatement')) add('not_looked_at', `for or for-of inside a loop, ${kind}`);
        }
      } });
    } catch { S.traverse_failed++; }
  }
  const r = core.analyzeDirectory({ targetPath: dir, categories: ['loop'] }, registry);
  for (const i of r.issues || r.findings) {
    inc(S.core_engine, i.rule, i.severity);
    inc(S.core_engine, i.rule, NOT_PRODUCT.test(path.relative(dir, path.resolve(dir, i.file)).replace(/\\/g, '/')) ? 'not_product' : 'product');
  }
  console.error(repo);
}
/** The test of a counted loop without its own counter. */
function dropOwn(test, loop) {
  const own = names(loop.init && loop.init.declarations ? loop.init.declarations.map((d) => d.id) : null);
  return [...names(test)].filter((x) => !own.has(x)).map((name) => ({ type: 'Identifier', name }));
}
// Every published finding must land in exactly one box.
const want = {};
for (const l of fs.readFileSync(path.join(HERE, 'data', 'study04-findings.jsonl'), 'utf8').trim().split('\n')) inc(want, JSON.parse(l).kind);
for (const k of Object.keys(want)) {
  const got = Object.values(S.study04.all[k]).reduce((a, x) => a + x, 0);
  if (got !== want[k]) { console.error(`${k}: ${got} classified, ${want[k]} published`); process.exitCode = 1; }
}
fs.writeFileSync(path.join(HERE, 'results', 'summary-step1.json'), JSON.stringify(S, null, 1) + '\n');
console.log(JSON.stringify(S, null, 1));
