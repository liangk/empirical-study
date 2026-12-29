#!/usr/bin/env node
/**
 * Step 2: draw the blind second labeller's set.
 *
 * Usage: node scripts/blind.js <outdir>
 *
 * Every tp and unsure from both label files, 80 at random from the rest of
 * labels-pass1.tsv, and 6 at random from the rest of labels-watchers.tsv so that a
 * watcher does not give itself away: 100 in all. Renumbered and shuffled.
 * <outdir>/items.json is what the labeller gets; the key stays here in
 * eval/blind-key.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, tsv, rawFile } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
let s = 20261230;
const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const items = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).map((x) => [x.id, x]));
const pins = new Map(tsv('study03-commits.tsv').map((p) => [p.url.replace('https://github.com/', ''), p]));
const main = read('labels-pass1.tsv').map((r) => ({ from: r.id, index: items.get(r.id).index, repo: r.repo, file: r.file, line: Number(r.line), inScript: true, label: r.label }));
const watch = read('labels-watchers.tsv').map((r) => ({ from: `W:${r.repo}:${r.file}:${r.line}`, index: pins.get(r.repo).index, repo: r.repo, file: r.file, line: Number(r.line), inScript: false, label: r.label }));
const key = (x) => ['tp', 'unsure'].includes(x.label);
const picked = shuffle([...main.filter(key), ...watch.filter(key), ...shuffle(main.filter((x) => !key(x))).slice(0, 80), ...shuffle(watch.filter((x) => !key(x))).slice(0, 6)])
  .map((x, i) => ({ id: `B${String(i + 1).padStart(3, '0')}`, ...x }));
// Study 03 counts lines from the start of the script block in .vue files.
const lineInFile = (x) => {
  const f = path.join(process.env.KEEP, x.index, x.file);
  if (!x.inScript || !x.file.endsWith('.vue')) return x.line;
  const code = fs.readFileSync(f, 'utf8'); const m = code.match(/<script[^>]*>/);
  return x.line + code.slice(0, m.index + m[0].length).split('\n').length - 1;
};
const out = process.argv[2];
fs.writeFileSync(path.join(out, 'items.json'), JSON.stringify(picked.map((x) => ({ id: x.id, repo: x.repo, path: `trees/${x.index}/${x.file}`, line: lineInFile(x) })), null, 1));
fs.writeFileSync(path.join(ROOT, 'eval', 'blind-key.json'), JSON.stringify(picked.map(({ id, from, label }) => ({ id, from, label })), null, 1) + '\n');
console.log(picked.length);
