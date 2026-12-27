#!/usr/bin/env node
/**
 * Stage 2: draw labelling samples from a round, to check what a rule change
 * removed (did it drop real leaks?) and what it still reports (how many are
 * real?).
 *
 * Usage:
 *   KEEP=<dir> node scripts/sample-round.js <before> <after> <tag> [--removed N] [--kept N]
 *
 * <before> and <after> are round names in results/rounds/ (or `round0`).
 * Locations already in eval/to-label.json are left out: they have labels.
 * Writes eval/sample-<tag>.json, eval/to-label-<tag>.json and
 * eval/context/<id>.txt (ids <TAG>001...), with the same context format as
 * sample.js and without saying which side a location came from.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const [before, after, tag] = process.argv.slice(2);
const opt = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const N_REMOVED = opt('--removed', 40);
const N_KEPT = opt('--kept', 40);
const SEED = 20261224 + [...tag].reduce((a, c) => a + c.charCodeAt(0), 0);
const RESOURCE = new Set(['resource/unclosed-connection', 'resource/unclosed-stream', 'resource/unclosed-file-handle']);
const CALL = {
  'resource/unclosed-connection': 'connect / createConnection / createPool / getConnection',
  'resource/unclosed-stream': 'createReadStream / createWriteStream',
  'resource/unclosed-file-handle': 'open / openSync',
};

const load = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'results', name === 'round0' ? 'round0.json' : `rounds/${name}.json`), 'utf8')).repos;
const A = load(before), B = load(after);
const usable = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8')).map((e) => [e.repo, e]));
const labelled = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).map((l) => `${l.repo}\u0000${l.file}\u0000${l.line}`));

const locs = (repos) => {
  const out = new Map();
  for (const [repo, r] of Object.entries(repos)) for (const f of r.findings) {
    if (!RESOURCE.has(f.rule)) continue;
    const k = `${repo}\u0000${f.file}\u0000${f.line}`;
    if (!out.has(k)) out.set(k, { repo, file: f.file, line: f.line, rule: f.rule });
  }
  return out;
};
const a = locs(A), b = locs(B);
const removed = [...a.keys()].filter((k) => !b.has(k) && !labelled.has(k)).sort();
const kept = [...b.keys()].filter((k) => !labelled.has(k)).sort();

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const random = rng(SEED);
const draw = (arr, n) => { const x = arr.slice(); const out = []; for (let i = 0; i < Math.min(n, x.length); i++) { const j = i + Math.floor(random() * (x.length - i)); [x[i], x[j]] = [x[j], x[i]]; out.push(x[i]); } return out; };
const pickR = draw(removed, N_REMOVED), pickK = draw(kept, N_KEPT);

const all = [...new Set([...pickR, ...pickK])].sort();
const prefix = tag.toUpperCase();
const idOf = new Map(all.map((k, i) => [k, `${prefix}${String(i + 1).padStart(3, '0')}`]));
const entry = (k) => { const l = a.get(k) || b.get(k); return { id: idOf.get(k), repo: l.repo, file: l.file, line: l.line, rule: l.rule }; };
fs.writeFileSync(path.join(ROOT, 'eval', `sample-${tag}.json`), JSON.stringify({
  seed: SEED, before, after,
  removed: { population: removed.length, items: pickR.map(entry) },
  kept: { population: kept.length, items: pickK.map(entry) },
}, null, 2));
fs.writeFileSync(path.join(ROOT, 'eval', `to-label-${tag}.json`), JSON.stringify(all.map(entry).map(({ id, repo, file, line, rule }) => ({ id, repo, file, line, call: CALL[rule] })), null, 2));

const KEEP = process.env.KEEP;
const W = 20;
fs.mkdirSync(path.join(ROOT, 'eval', 'context'), { recursive: true });
for (const k of all) {
  const l = entry(k);
  const u = usable.get(l.repo);
  const src = path.join(KEEP, l.repo.replace(/\//g, '__'), l.file);
  const lines = fs.existsSync(src) ? fs.readFileSync(src, 'utf8').split(/\r?\n/) : [];
  const out = [`id:       ${l.id}`, `repo:     ${l.repo} @ ${u.commit.slice(0, 12)}`, `file:     ${l.file}:${l.line}`, `call:     ${CALL[l.rule]}`,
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
console.log(`removed ${before} -> ${after}: ${pickR.length} of ${removed.length}; kept in ${after}: ${pickK.length} of ${kept.length}; ${all.length} contexts`);
