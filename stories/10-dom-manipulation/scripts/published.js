#!/usr/bin/env node
/**
 * Step 1: Study 08's 2,789 published findings, by structure (the classes of census.js), and how many of
 * the places with a read and a write in the same loop there are.
 *
 * Usage: STUDY08=... RAW=<folder with census.js's output> node scripts/published.js
 * Writes results/published-classes.json.
 */
const fs = require('fs');
const path = require('path');
const dir = path.join(process.env.STUDY08, 'results');
const published = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('findings'))), 'utf8'));
const key = (f) => `${f.repo.toLowerCase()}|${f.file}|${f.line}|${f.category}`;
const left = new Map(); for (const f of published) { const k = key({ ...f, file: f.file.replace(/\\/g, '/').split('/.repos/')[1].split('/').slice(2).join('/') }); left.set(k, (left.get(k) || 0) + 1); }
const list = JSON.parse(fs.readFileSync(path.join(process.env.RAW, 'study08.json'), 'utf8')).findings.filter((f) => f.from === 'study08');
const t = {}; let found = 0;
for (const f of list) { const k = key(f); if (!left.get(k)) continue; left.set(k, left.get(k) - 1); found++; const a = (t[f.category] = t[f.category] || { all: 0 }); a.all++; a[f.class] = (a[f.class] || 0) + 1; }
const missing = [...left].filter(([, n]) => n); const vue = missing.filter(([k]) => k.includes('.vue|')).length;
const out = { published: published.length, found, notRead: missing.reduce((s, [, n]) => s + n, 0), ofThoseVue: vue, classes: t };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'published-classes.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out, null, 1)); console.log(missing.slice(0, 5));
