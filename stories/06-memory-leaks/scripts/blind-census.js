#!/usr/bin/env node
/**
 * Stage 2: the blind second labeller's set for the census.
 *
 * Usage: node scripts/blind-census.js <outdir>
 *
 * Every row of eval/census-r6.tsv, and 20 at random from the Step 2 sample that
 * both readings called a false positive, so that being in the set says nothing.
 * Shuffled and renumbered. The labeller gets <outdir>/items.json; the key goes to
 * eval/blind-census-key.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, tsv } = require('./lib');
const read = (f) => { const [h, ...r] = fs.readFileSync(path.join(ROOT, 'eval', f), 'utf8').trim().split('\n'); const c = h.split('\t'); return r.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [c[i], v]))); };
let s = 20270101;
const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const findings = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'rounds', 'r6.json'), 'utf8')).repos;
const label = new Map(read('census-r6.tsv').map((r) => [`${r.file}:${r.line}`, r]));
const census = Object.entries(findings).flatMap(([index, v]) => v.findings.map((f) => { const c = label.get(`${f.file}:${f.line}`); return { index, repo: c.repo, file: f.file, line: f.line, label: c.label, from: 'census' }; }));
const items = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).map((x) => [x.id, x]));
const fillers = shuffle(read('labels.tsv').filter((r) => ['fp-released', 'fp-owned', 'fp-lifetime'].includes(r.label) && !items.get(r.id).file.endsWith('.vue'))).slice(0, 20).map((r) => { const x = items.get(r.id); return { index: x.index, repo: x.repo, file: x.file, line: x.line, label: r.label, from: r.id }; });
const out = shuffle([...census, ...fillers]).map((x, i) => ({ id: `H${String(i + 1).padStart(3, '0')}`, ...x }));
fs.writeFileSync(path.join(process.argv[2], 'items.json'), JSON.stringify(out.map((x) => ({ id: x.id, repo: x.repo, path: `trees/${x.index}/${x.file}`, line: x.line })), null, 1));
fs.writeFileSync(path.join(ROOT, 'eval', 'blind-census-key.json'), JSON.stringify(out, null, 1) + '\n');
console.log(out.length, census.length);
