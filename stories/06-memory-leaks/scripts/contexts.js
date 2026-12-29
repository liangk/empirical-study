#!/usr/bin/env node
/**
 * Step 2: print what a labeller needs for a range of sampled locations.
 *
 * Usage: KEEP=<trees> node scripts/contexts.js <from> <to> [linesBefore] [linesAfter]
 *
 * Shows the code around the call, the enclosing functions and classes, and
 * every cleanup-looking line in the file. Not which detector reported it.
 */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib');
const babel = require(path.join(process.env.OLD_JS, '..', '@babel', 'parser'));
const traverse = require(path.join(process.env.OLD_JS, '..', '@babel', 'traverse')).default;
const [from, to, up = 7, down = 8] = process.argv.slice(2).map(Number);
const CLEAN = /removeEventListener|clearInterval|clearTimeout|unsubscribe|takeUntil|\.disconnect\(|cancelAnimationFrame|once: ?true|signal[,: }]|ngOnDestroy|componentWillUnmount|onUnmounted|beforeUnmount|onBeforeUnmount|beforeDestroy|dispose\(|destroy\(|take\(1|first\(\)/;
const pick = process.env.IDS ? new Set(process.env.IDS.split(',')) : null;
const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).filter((x) => { const n = Number(x.id.slice(1)); return pick ? pick.has(x.id) : n >= from && n <= to; });
for (const x of items) {
  const full = path.join(process.env.KEEP, x.index, x.file);
  if (!fs.existsSync(full)) { console.log(`\n=== ${x.id} ${x.repo} ${x.file}:${x.line}  (over 2 MB, not kept)`); continue; }
  const code = fs.readFileSync(full, 'utf8');
  let off = 0;
  let src = code;
  if (x.file.endsWith('.vue')) { const m = code.match(/<script[^>]*>([\s\S]*?)<\/script>/); off = code.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1; src = m[1]; }
  const L = code.split(/\r?\n/);
  const at = x.line + off;
  const chain = [];
  let span = null;
  try {
    const ast = babel.parse(src, { sourceType: 'module', allowReturnOutsideFunction: true, errorRecovery: true, plugins: [x.file.endsWith('.js') || x.file.endsWith('.jsx') ? 'flow' : 'typescript', 'decorators-legacy', ...(/\.ts$/.test(x.file) ? [] : ['jsx'])] });
    traverse(ast, { noScope: true, enter(p) {
      const n = p.node;
      if (!n.loc || n.loc.start.line > x.line || n.loc.end.line < x.line) { if (n.loc) p.skip(); return; }
      if (n.type === 'CallExpression' && n.loc.start.line === x.line && /^(useEffect|useLayoutEffect|onMounted)$/.test(n.callee.name || n.callee.property?.name || '')) span = ['effect', n.loc.start.line, n.loc.end.line];
      if (/^Class/.test(n.type) && n.loc.start.line === x.line) span = ['class', n.loc.start.line, n.loc.end.line];
      if (/Class(Declaration|Expression)/.test(n.type)) chain.push(`class ${n.id?.name || '?'}`);
      else if (/Function|ObjectMethod|ClassMethod/.test(n.type)) { const q = p.parent; chain.push(n.id?.name || n.key?.name || q.id?.name || q.key?.name || (q.callee ? `cb of ${q.callee.name || q.callee.property?.name || '?'}` : 'fn')); }
    } });
  } catch { chain.push('(not parsed)'); }
  console.log(`\n=== ${x.id} ${x.repo} ${x.file}:${at}  [${chain.slice(-6).join(' > ')}]`);
  if (span?.[0] === 'class') {
    const rows = [];
    for (let i = span[1] - 1; i < Math.min(L.length, span[2]); i++) if (/\.subscribe\(|ngOnDestroy|unsubscribe|providedIn|extends /.test(L[i])) rows.push(L.slice(/subscribe\(/.test(L[i]) ? Math.max(0, i - 5) : i, i + 1).map((t) => t.trim()).join(' ').slice(-190));
    console.log(rows.slice(0, 12).map((t) => `  * ${t}`).join('\n'));
    continue;
  }
  const lo = span ? at - 1 : Math.max(0, at - 1 - up);
  const hi = span ? Math.min(span[2], at + 34) : Math.min(L.length, at + down);
  for (let i = lo; i < hi; i++) { const t = L[i].trim(); if (t && !/^(\/\/|\*|\/\*)/.test(t)) console.log(`${i === at - 1 ? '>' : ' '}${L[i].replace(/^\s+/, (s) => ' '.repeat(Math.min(8, s.replace(/\t/g, '  ').length / 2))).slice(0, 105)}`); }
  const c = L.map((t, i) => [i + 1, t.trim()]).filter(([i, t]) => CLEAN.test(t) && t.length < 200 && (i <= lo || i > hi)).slice(0, 5);
  if (c.length) console.log('  cleanup: ' + c.map(([i, t]) => `${i} ${t.slice(0, 80)}`).join(' | '));
}
