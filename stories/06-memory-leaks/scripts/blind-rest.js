#!/usr/bin/env node
/**
 * Step 2: the second blind reading, of every sampled location scripts/blind.js
 * did not draw.
 *
 * Usage: KEEP=<trees> node scripts/blind-rest.js <outdir>
 *
 * The 350 locations read once, plus the 15 known leaks as a control: how many of
 * those a batch finds again says how far its "not a leak" can be trusted. In 5
 * batches, 3 controls each; a repository stays in one batch. Labellers are not
 * told that there are controls. Batches go to <outdir>/<n>/items.json, the key
 * to eval/blind-rest-key.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
let s = 20261231;
const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const N = 5;
const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8'));
const label = new Map(read('labels-pass2.tsv').map((r) => [r.id, r.label]));
const twice = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'blind-key.json'), 'utf8')).map((k) => k.from));
const batches = Array.from({ length: N }, () => []);
shuffle(items.filter((x) => label.get(x.id) === 'tp')).forEach((x, i) => batches[i % N].push({ ...x, control: true }));
const rest = items.filter((x) => !twice.has(x.id));
for (const group of shuffle([...Map.groupBy(rest, (x) => x.repo).values()]).sort((a, b) => b.length - a.length)) batches.reduce((a, b) => (b.length < a.length ? b : a)).push(...group);
// Study 03 counts lines from the start of the script block in .vue files.
const lineInFile = (x) => {
  const f = path.join(process.env.KEEP, x.index, x.file);
  if (!x.file.endsWith('.vue')) return x.line;
  const code = fs.readFileSync(f, 'utf8'); const m = code.match(/<script[^>]*>/);
  return x.line + code.slice(0, m.index + m[0].length).split('\n').length - 1;
};
const key = [];
batches.forEach((b, n) => {
  const dir = path.join(process.argv[2], String(n + 1));
  fs.mkdirSync(dir, { recursive: true });
  const out = shuffle(b).map((x, i) => {
    const id = `${'CDEFG'[n]}${String(i + 1).padStart(3, '0')}`;
    key.push({ id, from: x.id, control: !!x.control });
    return { id, repo: x.repo, path: `trees/${x.index}/${x.file}`, line: lineInFile(x) };
  });
  fs.writeFileSync(path.join(dir, 'items.json'), JSON.stringify(out, null, 1));
});
fs.writeFileSync(path.join(ROOT, 'eval', 'blind-rest-key.json'), JSON.stringify(key, null, 1) + '\n');
console.log(batches.map((b) => b.length));
