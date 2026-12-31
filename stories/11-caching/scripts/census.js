#!/usr/bin/env node
/**
 * Step 1: what Study 11's 12,009 published findings are, by structure. Nothing is labelled here.
 *
 * A finding is a list of calls in one file with the same signature. The first class that fits:
 *
 *   not product       tests, examples, docs, scripts, vendored code
 *   other text        the signature is the same, the calls are not: `format(${})`, `{...}`, `<expr>`
 *   other functions   no two of the calls are in the same function
 *   other branches    two are, but one run of the function reaches only one of them
 *   same run          two calls with the same text that one run can reach. `cheap` or `round trip` says
 *                     what they do: `repeated_pure_compute` is a local function, the others are not
 *
 * Usage: STUDY11=... DETECTOR=... WORK=<checkouts of pin-commits.js> node scripts/census.js
 * Writes results/census.json, and every `same run` that is a round trip to results/same-run.tsv.
 */
const fs = require('fs');
const path = require('path');
const { read, text, traverse, fnOf, relation, NOT_PRODUCT } = require('./shape');
const all = JSON.parse(fs.readFileSync(path.join(process.env.STUDY11, 'results/cache-opportunities-corpus.json'), 'utf8'));
const files = new Map();
for (const f of all) { const p = f.file.replace(/\\/g, '/').split('/.repos/')[1]; const i = p.indexOf('/'); const k = `${p.slice(0, i)}|${p.slice(i + 1)}`; files.set(k, [...(files.get(k) || []), f]); }
const folders = new Map(fs.readdirSync(process.env.WORK).map((d) => [d.toLowerCase(), d]));
const table = {}, perRepo = {}, same = []; let unread = 0;
const count = (f, c, repo) => { const t = (table[f.category] = table[f.category] || { findings: 0, calls: 0 }); t.findings++; t.calls += f.occurrenceCount; t[c] = (t[c] || 0) + 1; perRepo[repo] = (perRepo[repo] || 0) + 1; };
for (const [k, list] of files) {
  const [d, file] = k.split('|'); const repo = d.replace('__', '/');
  if (NOT_PRODUCT.test(file)) { for (const f of list) count(f, 'not product', repo); continue; }
  let code, ast;
  try { code = fs.readFileSync(path.join(process.env.WORK, folders.get(d.toLowerCase()), file), 'utf8'); ast = read(code); } catch { unread += list.length; continue; }
  const want = new Map(); for (const f of list) for (const o of f.occurrences) want.set(`${o.line}:${o.column}`, null);
  traverse(ast, { noScope: true, 'CallExpression|TaggedTemplateExpression'(p) { const l = p.node.loc.start; const at = `${l.line}:${l.column}`; if (want.has(at) && !want.get(at)) want.set(at, []); if (want.has(at)) want.get(at).push(p); } });
  for (const f of list) {
    const calls = f.occurrences.flatMap((o) => { const c = want.get(`${o.line}:${o.column}`) || []; return c.slice(0, 1); });
    const groups = new Map(); for (const p of calls) { const t = text(code, p.node); groups.set(t, [...(groups.get(t) || []), p]); }
    let c = 'other text';
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      if (c === 'other text') c = 'other functions';
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const fn = fnOf(g[i]); if (!fn || fn !== fnOf(g[j])) continue;
        const r = relation(g[i], g[j]);
        if (r === 'one path') { if (c !== 'same run' && f.category !== 'repeated_pure_compute') same.push([repo, file, g[i].node.loc.start.line, g[j].node.loc.start.line, f.category, f.signature.replace(/\s+/g, ' ').slice(0, 120)]); c = 'same run'; } else if (c !== 'same run') c = 'other branches';
      }
    }
    count(f, c, repo);
  }
}
const top = Object.entries(perRepo).sort((a, b) => b[1] - a[1]);
const out = { findings: all.length, calls: all.reduce((n, f) => n + f.occurrenceCount, 0), files: files.size, repositories: new Set([...files.keys()].map((k) => k.split('|')[0])).size, unread, table, top: Object.fromEntries(top.slice(0, 10)) };
fs.writeFileSync(path.join(__dirname, '..', 'results', 'census.json'), `${JSON.stringify(out, null, 1)}\n`);
fs.writeFileSync(path.join(__dirname, '..', 'results', 'same-run.tsv'), [['repo', 'file', 'first', 'second', 'category', 'signature'], ...same].map((r) => r.join('\t')).join('\n') + '\n');
console.log(JSON.stringify(out, null, 1), same.length);
