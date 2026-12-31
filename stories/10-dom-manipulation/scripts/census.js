#!/usr/bin/env node
/**
 * Step 1: what the findings are, by structure. Nothing is labelled here.
 *
 * Runs Study 08's detector and core-engine 1.8.0's DOM rules, both unchanged, and puts each finding in
 * the first class that fits. It also lists every loop in product code that does what costs time in
 * results/patterns.json:
 *
 *   rebuild   `x.innerHTML += ...` in a loop
 *   layout    geometry is read and something that changes style or layout is written, in the same loop
 *
 * Usage: DETECTOR=... CORE_ENGINE=<1.8.0 dist/index.js> RAW=<folder> node scripts/census.js <name> <folder of checkouts>
 * Writes results/census-<name>.json, and everything it found to $RAW/<name>.json.
 */
const fs = require('fs');
const path = require('path');
const { NOT_PRODUCT, loopOf, operations, read, traverse, EACH, LOOPS } = require('./shape');
const { globSync } = require(require.resolve('glob', { paths: [process.env.DETECTOR] }));
const { detectDomPatterns } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());
const [, , name, root] = process.argv;
const listed = name === 'apps' ? new Set(fs.readFileSync(path.join(__dirname, '..', '..', '08-loops', 'data', 'apps-corpus.tsv'), 'utf8').split('\n').map((l) => l.split('\t')).filter((c) => c[6] === 'in').map((c) => c[0].replace('/', '__'))) : null;
const checkouts = fs.readdirSync(root).sort().filter((d) => fs.existsSync(path.join(root, d, '.git')) && (!listed || listed.has(d)));
const IGNORE = ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*', '**/__tests__/**', '**/.next/**', '**/.nuxt/**', '**/storybook-static/**'];
const MIGHT = /offset(Width|Height|Top|Left|Parent)|client(Width|Height|Top|Left)|scroll(Width|Height|Top|Left|IntoView)|getBoundingClientRect|getClientRects|getComputedStyle|innerHTML|outerHTML|innerText|getBBox/;

function classOf(category, node, loop, ops) {
  if (category === 'forced_sync_layout') {
    if (!loop) return 'not once per pass';
    if (!ops.writes.length) return 'only reads';
    return 'reads and writes';
  }
  if (category === 'innerhtml_in_loop') return !loop ? 'not once per pass' : node.operator === '+=' ? 'adds to innerHTML' : 'sets innerHTML';
  if (category === 'style_mutation_in_loop') {
    if (!loop) return 'not once per pass';
    if (ops.reads.length) return 'with a read in the same loop';
    return new Set(ops.writes.filter((w) => w.kind === 'style').map((w) => w.what)).size > 1 ? 'two or more styles' : 'one style';
  }
  return null;
}

const findings = [], places = [];
let files = 0, unread = 0;
for (const d of checkouts) {
  const repo = d.replace('__', '/');
  const dir = path.join(root, d);
  for (const f of globSync('**/*.{js,jsx,ts,tsx,mjs}', { cwd: dir, ignore: IGNORE, nodir: true })) {
    const file = f.split(path.sep).join('/');
    const full = path.join(dir, file);
    let code; try { code = fs.readFileSync(full, 'utf8'); } catch { continue; }
    files++;
    const product = !NOT_PRODUCT.test(file) && !(code.length > 20000 && code.split('\n').length < code.length / 500);
    let old = []; try { old = detectDomPatterns(full); } catch { /* a name declared twice */ }
    if (!old.length && !(product && MIGHT.test(code))) continue;
    let ast; try { ast = read(code); } catch { unread++; continue; }
    const want = new Map(); for (const o of old) { const k = `${o.line}:${o.column}`; want.set(k, [...(want.get(k) || []), o]); }
    const loops = new Map();
    const lines = code.split('\n');
    const visit = (p) => {
      const l = p.node.loc && p.node.loc.start; if (!l) return;
      for (const o of want.get(`${l.line}:${l.column}`) || []) {
        if (o.done || (o.category === 'forced_sync_layout') !== p.isMemberExpression() || (/innerhtml|style/.test(o.category)) !== p.isAssignmentExpression()) continue;
        o.done = true;
        const loop = loopOf(p); const ops = loop && operations(loop);
        findings.push({ from: 'study08', repo, file, line: l.line, category: o.category, class: !product ? 'not product' : o.category === 'dom_query_in_loop' ? (o.message.match(/^\.(\w+)/) || [])[1] : classOf(o.category, p.node, loop, ops || { reads: [], writes: [] }), code: lines[l.line - 1].trim().slice(0, 160) });
      }
    };
    try {
      traverse(ast, {
        noScope: true,
        'AssignmentExpression|MemberExpression|CallExpression'(p) { visit(p); },
        enter(p) {
          if (!product) return;
          const isLoop = LOOPS.has(p.node.type);
          const m = !isLoop && p.isCallExpression() && p.node.callee.type === 'MemberExpression' && p.node.callee.property.name;
          if (!isLoop && !(m && EACH.has(m))) return;
          const cb = m && p.get('arguments').find((a) => a.isFunction()); if (m && !cb) return;
          loops.set(p.node, isLoop ? { path: p, kind: p.node.type, body: p } : { path: p, kind: m, body: cb });
        },
      });
    } catch { unread++; continue; }
    // An outer loop has everything the inner one has. The innermost with both a read and a write counts.
    const all = [...loops.values()].map((l) => ({ ...l, ops: operations(l) }));
    const inside = (a, b) => a !== b && a.path.node.start >= b.path.node.start && a.path.node.end <= b.path.node.end;
    for (const [kind, has] of [['layout', (l) => l.ops.reads.some((r) => r.what !== 'innerText') && l.ops.writes.length], ['rebuild', (l) => l.ops.writes.some((w) => w.kind === 'rebuild' && /HTML$/.test(w.what))]]) {
      const hit = all.filter(has);
      for (const l of hit) if (!hit.some((o) => inside(o, l))) {
        const at = l.path.node.loc.start.line;
        places.push({ repo, file, line: at, end: l.path.node.loc.end.line, kind, loop: l.kind, reads: l.ops.reads, writes: l.ops.writes, code: lines[at - 1].trim().slice(0, 160) });
      }
    }
  }
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['dom'] }, registry);
  for (const i of report.issues) {
    const file = (path.isAbsolute(i.file) ? path.relative(dir, i.file) : i.file).split(path.sep).join('/');
    const ops = (i.description.match(/\(([^)]*)\)/) || [])[1];
    findings.push({ from: 'core', repo, file, line: i.line, category: i.rule.split('/')[1], class: NOT_PRODUCT.test(file) ? 'not product' : i.rule.endsWith('in-loop') ? ops : 'product', severity: i.severity, code: i.snippet });
  }
  process.stderr.write(`${repo} ${findings.length} ${places.length}\n`);
}
const table = (xs) => { const o = {}; for (const x of xs) { const a = (o[x.category] = o[x.category] || { all: 0 }); a.all++; a[x.class] = (a[x.class] || 0) + 1; } return o; };
const by = (from) => { const l = findings.filter((f) => f.from === from); return { findings: l.length, repositories: new Set(l.map((x) => x.repo)).size, classes: table(l) }; };
const loops = {}; for (const k of ['layout', 'rebuild']) { const l = places.filter((p) => p.kind === k); loops[k] = { places: l.length, repositories: new Set(l.map((x) => x.repo)).size }; }
const out = { repositories: checkouts.length, files, unread, study08: by('study08'), core: by('core'), loops };
fs.writeFileSync(path.join(__dirname, '..', 'results', `census-${name}.json`), `${JSON.stringify(out, null, 1)}\n`);
fs.writeFileSync(path.join(process.env.RAW, `${name}.json`), JSON.stringify({ findings, places }));
console.log(JSON.stringify(out, null, 1));
