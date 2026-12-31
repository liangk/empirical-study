#!/usr/bin/env node
/**
 * Bundle everything a client application imports from npm, as it imports it, and see what one change
 * to one library does to the size.
 *
 * It reads every import in the application's own files (scripts/usage.js), installs those packages at
 * the versions in the lockfile, writes one entry file with the same imports and the same names used,
 * and bundles it with esbuild. The application's own code is left out: it is the same before and after.
 * Without --full only packages that need the library are bundled, so `before` and `after` are not the
 * size of the application, but the difference is what the change saves. `stillThere` lists who else imports the whole library after the change.
 *
 * Usage: TOOLS=... CORE_ENGINE=... WORKDIR=<scratch> node runtime/vendor.js <checkout> <app dir or .> <library[,library...]> [--keep]
 * ONLY=<regex> limits it to the files that match, where browser and server code share a folder.
 * Prints one JSON object per library.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { builtinModules } = require('module');
const { usage } = require('../scripts/usage');
const { clientApps } = require('../scripts/client-apps');
const [, , checkout, appDir, libraries] = process.argv;
const keep = process.argv.includes('--keep'), full = process.argv.includes('--full');
const esbuild = require(require.resolve('esbuild', { paths: [path.resolve(process.env.TOOLS)] }));
const base = (s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]);
const LODASH_PATH = (m) => `import { ${m} as NAME } from 'lodash-es';`;
const CRYPTO = { enc: null, lib: null, mode: null, pad: null };

// The languages Novu asks for by name. usage.js does not read the arguments of loadLanguage().
const NOVU = ["import { json as NAME } from '@codemirror/lang-json';", "import { javascript as NAME } from '@codemirror/lang-javascript';", "import { php as NAME } from '@codemirror/lang-php';", "import { go as NAME } from '@codemirror/lang-go';", "import { python as NAME } from '@codemirror/lang-python';", "import { shell as NAME } from '@codemirror/legacy-modes/mode/shell';"];
/** The same names from a smaller entry of the same library; null where there is none. */
const SMALLER = {
  // Two ways out: the ES build, or one file per function. The better one counts.
  lodash: (r, way) => (r.source === 'lodash' ? r.members.map(way === 'path' ? (m) => `import NAME from 'lodash/${m}';` : LODASH_PATH) : null),
  '@uiw/codemirror-extensions-langs': (r) => (r.source === '@uiw/codemirror-extensions-langs' ? NOVU : null),
  'lodash-es': (r) => (r.source === 'lodash-es' ? r.members.map(LODASH_PATH) : null),
  underscore: (r) => (r.source === 'underscore' ? r.members.map((m) => `import NAME from 'underscore/modules/${m}.js';`) : null),
  validator: (r, way) => (r.source === 'validator' ? r.members.map((m) => `import NAME from 'validator/${way === 'path' ? '' : 'es/'}lib/${m}';`) : null),
  'crypto-js': (r) => (r.source === 'crypto-js' ? r.members.flatMap((m) => (m in CRYPTO ? (m === 'enc' ? ["import NAME from 'crypto-js/enc-utf8';", "import NAME from 'crypto-js/enc-hex';", "import NAME from 'crypto-js/enc-base64';"] : [`import NAME from 'crypto-js/core';`]) : [`import NAME from 'crypto-js/${m.toLowerCase()}';`])) : null),
};
const WHOLE = { lodash: /node_modules\/lodash\/lodash\.js$/, 'lodash-es': /node_modules\/lodash-es\/lodash\.default\.js$/, underscore: /node_modules\/underscore\/(underscore-(esm|umd|node).*|modules\/index-all)\.js$/, validator: /node_modules\/validator\/(es\/)?index\.js$/, 'crypto-js': /node_modules\/crypto-js\/index\.js$/, '@uiw/codemirror-extensions-langs': /node_modules\/@uiw\/codemirror-extensions-langs\/esm\/index\.js$/, moment: /node_modules\/moment\/(dist\/)?moment\.js$/ };

function lockVersions(dir) {
  const files = [];
  for (let d = dir; ; d = path.dirname(d)) {
    for (const f of ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json']) if (fs.existsSync(path.join(d, f))) files.push(path.join(d, f));
    if (fs.existsSync(path.join(d, '.git')) || d === path.dirname(d)) break;
  }
  const texts = files.map((f) => [f, fs.readFileSync(f, 'utf8')]);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return (name) => {
    for (const [f, t] of texts) {
      let all = [];
      if (f.endsWith('pnpm-lock.yaml')) all = [...t.matchAll(new RegExp(`^\\s+'?/?${esc(name)}[@/](\\d[\\w.+-]*)`, 'gm'))].map((m) => m[1]);
      else if (f.endsWith('yarn.lock')) all = [...t.matchAll(new RegExp(`^"?(?:[^\\n"]*, ?)?"?${esc(name)}@[^\\n]*:\\n\\s+version:? "?(\\d[\\w.+-]*)`, 'gm'))].map((m) => m[1]);
      else { try { const j = JSON.parse(t); all = Object.entries(j.packages || {}).filter(([k]) => k.endsWith(`node_modules/${name}`)).sort((a, b) => a[0].length - b[0].length).slice(0, 1).map(([, v]) => v.version); if (!all.length && j.dependencies?.[name]) all = [j.dependencies[name].version]; } catch { /* unreadable */ } }
      all = all.filter(Boolean);
      if (all.length) return all.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
    }
    return null;
  };
}

/** The top-level packages that depend on `library`, directly or through others, from npm's own lockfile. */
function needs(dir, library) {
  const { packages } = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  const name = (k) => k.slice(k.lastIndexOf('node_modules/') + 13);
  const users = new Map();
  for (const [k, v] of Object.entries(packages)) if (k) for (const d of Object.keys({ ...v.dependencies, ...v.peerDependencies })) { if (!users.has(d)) users.set(d, new Set()); users.get(d).add(name(k)); }
  const all = new Set(), todo = [library];
  while (todo.length) for (const u of users.get(todo.pop()) || []) if (!all.has(u)) { all.add(u); todo.push(u); }
  return all;
}

(async () => {
  const root = path.resolve(checkout);
  const app = clientApps(root, true).apps.find((a) => (a.dir || '.') === appDir);
  if (!app) throw new Error(`no client application ${appDir}`);
  const declared = {};
  for (const p of app.parts) Object.assign(declared, p.json.peerDependencies, p.json.devDependencies, p.json.dependencies);
  const local = new Set(app.parts.map((p) => p.json.name));
  const wanted = new Set(Object.keys(declared).filter((d) => !local.has(d) && !/^(workspace|link|file|portal):/.test(declared[d]) && !builtinModules.includes(d) && !/^@types\/|^(webpack|vite|vitest|jest|eslint|typescript|esbuild|rollup|next|nuxt|react-scripts|storybook|tailwindcss|postcss|autoprefixer|@testing-library\/.*|@storybook\/.*|@vitejs\/.*|@babel\/.*|@playwright\/.*|cypress|sharp|prettier)$/.test(d)));
  for (const l of libraries.split(',')) wanted.add(l);   // also when it is used without being declared, as in Rocket.Chat
  const sites = [];
  // Server code in the same package. Overleaf keeps its server in services/web/app.
  const SERVER = /(^|\/)(server|backend)\/|^services\/web\/app\//;
  for (const f of app.files) {
    if (SERVER.test(f) || (process.env.ONLY && !new RegExp(process.env.ONLY).test(f))) continue;
    if (/(^|\/)(\w[\w.-]*\.config|webpack[\w.-]*|vite[\w.-]*|gulpfile|gruntfile)\.[cm]?[jt]s$/i.test(f) || fs.statSync(path.join(root, f)).size > 1e6) continue;
    for (const u of usage(path.join(root, f), wanted)) if (!u.typeOnly && u.form !== 'type' && !/\.(css|scss|less|svg|png|json|wasm)(\?|$)/.test(u.source)) sites.push({ file: f, ...u });
  }
  const lock = lockVersions(path.join(root, app.dir));
  const versions = {};
  for (const s of new Set(sites.map((x) => base(x.source)))) versions[s] = lock(s) || declared[s] || '*';
  const dir = path.join(path.resolve(process.env.WORKDIR), `${path.basename(root)}--${appDir.replace(/\W+/g, '_')}`);
  const ready = path.join(dir, '.missing.json');
  fs.mkdirSync(dir, { recursive: true });
  const deps = { ...versions };
  if (libraries.split(',').includes('lodash') && versions.lodash) deps['lodash-es'] = deps['lodash-es'] || versions.lodash;
  const missing = fs.existsSync(ready) ? JSON.parse(fs.readFileSync(ready, 'utf8')) : [];
  for (let tries = 0; !fs.existsSync(ready); tries++) {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ private: true, dependencies: Object.fromEntries(Object.entries(deps).map(([k, v]) => [k, /^(catalog|npm|git|http|patch|jsr)/.test(v) ? '*' : v])) }));
    try { execFileSync('npm', ['install', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts', '--force', '--before=2026-06-01'], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], timeout: 600000, maxBuffer: 1 << 26 }); fs.writeFileSync(ready, JSON.stringify(missing)); break; } catch (e) {
      const text = String(e.stderr);
      const bad = [...text.matchAll(/(?:404\s+'?|No matching version found for |No versions available for |notarget [^\n]*?for )((?:@[\w.-]+\/)?[\w.-]+)(?:@|\s|$)/gm)].map((m) => m[1]).find((n) => n in deps);
      if (!bad || tries > 25) { console.log(JSON.stringify({ checkout: path.basename(root), app: appDir, library: libraries, error: `install: ${text.split('\n').filter((l) => /ERR|error/.test(l)).slice(0, 3).join(' ').slice(0, 300)}` })); fs.rmSync(dir, { recursive: true, force: true }); return; }
      if (deps[bad] !== '*') deps[bad] = '*'; else { delete deps[bad]; missing.push(bad); }
    }
  }
  for (const library of libraries.split(',')) await one(library);
  if (!keep) fs.rmSync(dir, { recursive: true, force: true });

  async function one(library) {
  // Only packages that need the library, directly or not, can keep it in the bundle. With --full
  // everything is bundled, which gives the size of all third-party code but takes several GB.
  const closure = full ? null : needs(dir, library);
  const make = (changed, way) => {
    const lines = new Map(); let n = 0;
    const add = (text) => { if (!lines.has(text)) lines.set(text, `n${n++}`); };
    for (const s of sites) {
      if (missing.includes(base(s.source))) continue;
      if (closure && base(s.source) !== library && !closure.has(base(s.source))) continue;
      const small = changed && base(s.source) === library && !s.escapes && !s.chain && SMALLER[library]?.(s, way);
      if (small) { small.forEach(add); continue; }
      if (s.form === 'side-effect') { add(`import '${s.source}';`); continue; }
      if (s.form === 'dynamic') { add(`DYNAMIC '${s.source}'`); continue; }
      if (s.form === 'named' || s.form === 're-export') for (const m of s.members) add(m === 'default' ? `import NAME from '${s.source}';` : `import { ${m} as NAME } from '${s.source}';`);
      else {
        const how = s.form === 'default' ? 'NAME' : '* as NAME';
        if (s.escapes || s.chain || !s.members.length || s.form !== 'namespace') add(`import ${how} from '${s.source}';`);
        else for (const m of s.members) add(`import { ${m} as NAME } from '${s.source}';`);
      }
    }
    const body = [], use = [];
    for (const [text, id] of lines) {
      if (text.startsWith('DYNAMIC ')) { use.push(`() => import(${text.slice(8)})`); continue; }
      body.push(text.replace('NAME', id)); if (text.includes('NAME')) use.push(id);
    }
    return `${body.join('\n')}\nexport default [${use.join(', ')}];\n`;
  };
  // The lockfile can hold two versions of a package, and we take the newer. A name that this version does
  // not have, or a file esbuild cannot read, is left out before and after the change alike.
  const dropped = new Set(), unreadable = new Set();
  const bundle = async (code) => {
    for (let tries = 0; ; tries++) {
      const lines = code.split('\n');
      const gone = new Set(lines.filter((l) => dropped.has(l)).map((l) => /\b(n\d+)\b/.exec(l)?.[1]).filter(Boolean));
      const text = lines.map((l) => (dropped.has(l) ? '' : l.startsWith('export default') ? l.replace(/\bn\d+\b/g, (n) => (gone.has(n) ? '0' : n)) : l)).join('\n');
      try { return await build(text); } catch (e) {
        const before = dropped.size + unreadable.size;
        for (const x of e.errors || []) {
          if (/entry\.mjs$/.test(x.location?.file || '')) dropped.add(lines[x.location.line - 1]);
          else if (x.location) unreadable.add(path.resolve(x.location.file));
        }
        if (dropped.size + unreadable.size === before || tries > 30) throw e;
      }
    }
  };
  const build = async (code) => {
    const entry = path.join(dir, 'entry.mjs');
    fs.writeFileSync(entry, code);
    const unresolved = new Set();
    const lenient = { name: 'lenient', setup(b) {
      b.onResolve({ filter: /.*/ }, async (a) => {
        if (a.pluginData === 'again' || a.kind === 'entry-point') return;
        const r = await b.resolve(a.path, { resolveDir: a.resolveDir, importer: a.importer, kind: a.kind, pluginData: 'again' });
        if (r.errors.length) { unresolved.add(a.path); return { path: a.path, namespace: 'gone' }; }
        if (!path.isAbsolute(r.path) || !fs.statSync(r.path, { throwIfNoEntry: false })?.isFile()) return { path: a.path, namespace: 'gone' };   // Node's own module, or switched off by the package
        return r;
      });
      b.onLoad({ filter: /\.[cm]?js$/, namespace: 'file' }, (a) => (unreadable.has(a.path) ? { contents: 'module.exports = {};', loader: 'js' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'gone' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
    } };
    const r = await esbuild.build({ entryPoints: [entry], bundle: true, minify: true, splitting: true, format: 'esm', platform: 'browser', write: false, outdir: path.join(dir, 'out'), metafile: true, logLevel: 'silent', plugins: [lenient], legalComments: 'none', loader: Object.fromEntries(['.css', '.scss', '.less', '.svg', '.png', '.jpg', '.gif', '.woff', '.woff2', '.ttf', '.eot', '.wasm', '.node', '.html', '.md', '.mp3'].map((x) => [x, 'empty'])) });
    const js = r.outputFiles.filter((f) => f.path.endsWith('.js'));
    const first = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith('entry.mjs'));
    const start = new Set(); const todo = [first[0]];
    while (todo.length) { const f = todo.pop(); if (start.has(f)) continue; start.add(f); for (const i of r.metafile.outputs[f].imports) if (i.kind === 'import-statement' && r.metafile.outputs[i.path]) todo.push(i.path); }
    const size = (list) => list.reduce((t, f) => t + zlib.gzipSync(f.contents, { level: 9 }).length, 0);
    const isStart = (f) => [...start].some((s) => f.path.endsWith(path.basename(s)));
    const importers = [];
    // A file counts as in the bundle only if some of it is left in the output.
    const kept = new Set(Object.values(r.metafile.outputs).flatMap((o) => Object.entries(o.inputs).filter(([, x]) => x.bytesInOutput > 0).map(([f]) => f)));
    if (WHOLE[library]) for (const [file, m] of Object.entries(r.metafile.inputs)) if (kept.has(file) || file.endsWith('entry.mjs')) for (const i of m.imports) if (WHOLE[library].test(i.path) && kept.has(i.path)) importers.push(file.replace(/^.*?(node_modules\/|(?=entry\.mjs$))/, ''));
    return { all: size(js), start: size(js.filter(isStart)), importers, unresolved: [...unresolved] };
  };
  const mine = sites.filter((s) => base(s.source) === library);
  const out = { checkout: path.basename(root), app: appDir, library, version: versions[library], packages: Object.keys(deps).length, missing, files: new Set(mine.map((s) => s.file)).size, imports: mine.length, forms: {}, members: [...new Set(mine.filter((s) => s.source === library).flatMap((s) => s.members))].sort(), escapes: mine.filter((s) => s.source === library && (s.escapes || s.chain)).map((s) => `${s.file}:${s.line}${s.chain ? ' called' : ''}${s.lookup ? ' looked up' : ''}`) };
  for (const s of mine) { const k = `${s.form} ${s.source.replace(library, '')}`.trim(); out.forms[k.length > 40 ? s.form : k] = (out.forms[k.length > 40 ? s.form : k] || 0) + 1; }
  try {
    const before = await bundle(make(false));
    out.bundled = full ? 'everything' : closure.size; out.before = { all: before.all, start: before.start }; out.unresolved = before.unresolved.slice(0, 12); out.dropped = dropped.size; out.unreadable = unreadable.size;
    out.alsoImportedBy = [...new Set(before.importers)].filter((x) => x !== 'entry.mjs').slice(0, 12);
    if (SMALLER[library]) {
      let after = null;
      for (const way of ['lodash', 'validator'].includes(library) ? ['es', 'path'] : ['es']) {
        const n = dropped.size;
        const r = await bundle(make(true, way));
        // The smaller import does not exist in this version (validator 7 has no es/): not a way out.
        if (dropped.size > n || r.unresolved.some((u) => u.startsWith(library) || u.startsWith('lodash'))) continue;
        if (!after || r.all < after.all) { after = r; out.way = way; }
      }
      if (after) { out.after = { all: after.all, start: after.start }; out.saving = before.all - after.all; out.stillThere = [...new Set(after.importers)].slice(0, 12); } else out.saving = null;
    }
  } catch (e) { out.error = String(e.message).split('\n').slice(0, 3).join(' ').slice(0, 400); }
  console.log(JSON.stringify(out));
  }
})();
