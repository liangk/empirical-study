#!/usr/bin/env node
/**
 * Which libraries that client applications import does a bundler fail to cut down?
 *
 * For every package that a client application imports: bundle what the application with the shortest
 * list of names imports, and bundle the whole package. If the two are about the same size and the
 * package is big, importing it by name does not help, and the package is worth a closer look.
 * esbuild only. Versions of 2026-04-06, not the application's own.
 *
 * Usage: TOOLS=... LIBS=<scratch folder> NAMES=<names-*.json[,...]> node runtime/shake.js
 * Appends to $LIBS/shake.jsonl, one line per package; packages already there are skipped.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');
const { sizes } = require('./bundle');
const LIBS = path.resolve(process.env.LIBS);
const LOG = path.join(LIBS, 'shake.jsonl');
const done = new Set(fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).entry) : []);
const seen = new Map();
for (const file of process.env.NAMES.split(',')) for (const app of JSON.parse(fs.readFileSync(file, 'utf8'))) {
  for (const [entry, r] of Object.entries(app.m)) {
    if (!/^(@[\w.-]+\/[\w.-]+|[a-z][\w.-]*)(\/[\w./@-]+)?$/.test(entry) || builtinModules.includes(entry.split('/')[0]) || /\.(css|scss|less|svg|png|json)$/.test(entry)) continue;
    const names = Object.keys(r.names).filter((n) => /^[\w$*]+$/.test(n));
    if (!names.length) continue;
    const s = seen.get(entry) || { entry, apps: new Set(), names: null };
    s.apps.add(app.repo);
    if (!s.names || names.length < s.names.length) s.names = names;
    seen.set(entry, s);
  }
}
const MIN = Number(process.env.MIN_APPS || 2);
const todo = [...seen.values()].filter((s) => s.apps.size >= MIN && !done.has(s.entry)).sort((a, b) => b.apps.size - a.apps.size);
console.log('packages', todo.length);
const sh = (cmd, args, cwd) => new Promise((ok) => execFile(cmd, args, { cwd, timeout: 120000 }, (e) => ok(!e)));
async function one(s) {
  const pkg = s.entry.startsWith('@') ? s.entry.split('/').slice(0, 2).join('/') : s.entry.split('/')[0];
  const dir = fs.mkdtempSync(path.join(LIBS, 'shake-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  const rec = { entry: s.entry, apps: s.apps.size, names: s.names };
  if (!await sh('npm', ['install', '--silent', '--no-audit', '--no-fund', '--ignore-scripts', '--before=2026-04-06', pkg], dir)) rec.error = 'not installed';
  else {
    const list = s.names.map((n, i) => (n === 'default' ? `import a${i} from '${s.entry}';` : n === '*' || n === 'require' ? `import * as a${i} from '${s.entry}';` : `import { ${n} as a${i} } from '${s.entry}';`)).join('\n');
    const used = await sizes(`${list}\nexport const x = [${s.names.map((n, i) => `a${i}`)}];`, dir, ['esbuild']);
    const whole = await sizes(`import * as X from '${s.entry}'; export const x = (n) => X[n];`, dir, ['esbuild']);
    try { rec.version = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', pkg, 'package.json'))).version; } catch { /* no version */ }
    rec.used = used.esbuild.gzip ?? null; rec.whole = whole.esbuild.gzip ?? null; if (used.esbuild.error) rec.error = used.esbuild.error;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.appendFileSync(LOG, `${JSON.stringify(rec)}\n`);
}
(async () => { await Promise.all(Array.from({ length: Number(process.env.JOBS || 3) }, async () => { for (let s; (s = todo.shift());) await one(s).catch((e) => console.log(s.entry, e.message)); })); })();
