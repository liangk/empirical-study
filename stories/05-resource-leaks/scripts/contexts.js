#!/usr/bin/env node
/**
 * Write eval/context/<id>.txt for every location in a to-label file, in the
 * format sample.js uses (enclosing scope, a 20-line window either side, a link
 * to the same lines on GitHub at the scanned commit).
 *
 * Usage: KEEP=<dir> node scripts/contexts.js eval/to-label-<tag>.json
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const W = 20;
const usable = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8')).map((e) => [e.repo, e]));
const list = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.mkdirSync(path.join(ROOT, 'eval', 'context'), { recursive: true });
for (const l of list) {
  const u = usable.get(l.repo);
  const src = path.join(process.env.KEEP, l.repo.replace(/\//g, '__'), l.file);
  const lines = fs.existsSync(src) ? fs.readFileSync(src, 'utf8').split(/\r?\n/) : [];
  const out = [`id:       ${l.id}`, `repo:     ${l.repo} @ ${u.commit.slice(0, 12)}`, `file:     ${l.file}:${l.line}`, `call:     ${l.call}`,
    `url:      ${u.url}/blob/${u.commit}/${l.file}#L${l.line}`, `lines in file: ${lines.length}`, ''];
  const indent = (t) => t.match(/^\s*/)[0].length;
  const from = Math.max(1, l.line - W), to = Math.min(lines.length, l.line + W);
  const scope = [];
  let cur = indent(lines[l.line - 1] || '');
  for (let i = from - 1; i >= 1 && scope.length < 8; i--) {
    const t = lines[i - 1];
    if (!t.trim()) continue;
    if (indent(t) < cur && /(function\b|=>|\bclass\b|^\s*(export\s+)?(default\s+)?(async\s+)?[\w$]+\s*\(.*\)\s*[:{]|constructor\s*\()/.test(t)) { scope.unshift(`  ${String(i).padStart(5)} | ${t.slice(0, 160)}`); cur = indent(t); }
  }
  if (scope.length) out.push('-- enclosing scope (above the window) --', ...scope);
  out.push('-- window --');
  for (let i = from; i <= to; i++) out.push(`${i === l.line ? '>>' : '  '} ${String(i).padStart(5)} | ${(lines[i - 1] || '').slice(0, 200)}`);
  fs.writeFileSync(path.join(ROOT, 'eval', 'context', `${l.id}.txt`), out.join('\n') + '\n');
}
console.log(`${list.length} contexts`);
