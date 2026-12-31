#!/usr/bin/env node
/** The seeded sample of results/api-without-cache.tsv that is read: 40, at most 6 from one repository. Writes eval/api-without-cache-sample.tsv, unless it is there. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const [head, ...rows] = fs.readFileSync(path.join(root, 'results/api-without-cache.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t'));
const h = (r) => crypto.createHash('sha256').update(`11:${r.slice(0, 3).join(':')}`).digest('hex');
const per = {}, pick = [];
for (const r of rows.map((x) => [h(x), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1])) { if ((per[r[0]] || 0) >= 6 || pick.length >= 40) continue; per[r[0]] = (per[r[0]] || 0) + 1; pick.push(r); }
const out = path.join(root, 'eval/api-without-cache-sample.tsv');
if (!fs.existsSync(out)) fs.writeFileSync(out, [['n', ...head, 'label', 'note'], ...pick.map((r, i) => [i + 1, ...r, '', ''])].map((r) => r.join('\t')).join('\n') + '\n');
for (const [i, r] of pick.entries()) console.log(i + 1, r[0], `${r[1].split('/').slice(-3).join('/')}:${r[2]}`, r[3], '|', r[4].slice(0, 100));
