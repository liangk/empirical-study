#!/usr/bin/env node
/**
 * Step 1: what the findings are, by structure. Nothing is labelled here.
 *
 * Runs Study 07's detector and core-engine 1.8.0's bundle rules, both unchanged, and puts each finding
 * in the first class that fits:
 *
 *   type         the import is only used as a type and leaves nothing in the bundle
 *   not-product  tests, stories, examples, docs, scripts
 *   no-client    not part of an application with a browser bundle: a server, a tool, a library
 *   shaken       a bundler leaves the unused part out (results/import-forms.json)
 *   subpath      imports one part of the library already, as lodash/debounce does
 *   one-piece    the library cannot be cut down; only another library would be smaller
 *   whole        the whole library, and a smaller import of it exists
 *
 * Usage: DETECTOR=... CORE_ENGINE=<1.8.0 dist/index.js> node scripts/census.js <name> <folder of checkouts>
 * Writes results/census-<name>.json, and with RAW=<folder> every finding with its class.
 */
const fs = require('fs');
const path = require('path');
const { usage } = require('./usage');
const { clientApps, NOT_PRODUCT } = require('./client-apps');
const { detectBloat } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const [, , name, root] = process.argv;
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

const SHAKEN = /^(@mui\/|@material-ui\/|antd|@ant-design\/|@chakra-ui\/|@mantine\/|@headlessui\/|@heroicons\/|react-bootstrap|reactstrap|semantic-ui-react|grommet|evergreen-ui|rsuite|primereact|d3|three|rxjs|react-icons|@fortawesome\/|lodash-es|date-fns|uuid)/;
const WHOLE = new Set(['lodash', 'underscore', 'validator', 'crypto-js']);
const base = (s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]);
const count = (xs, k) => Object.fromEntries(Object.entries(xs.reduce((a, x) => { a[k(x)] = (a[k(x)] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]));

// The loops story's list of applications, for `apps`; every checkout otherwise.
const listed = name === 'apps' ? new Set(fs.readFileSync(path.join(__dirname, '..', '..', '08-loops', 'data', 'apps-corpus.tsv'), 'utf8').split('\n').map((l) => l.split('\t')).filter((c) => c[6] === 'in').map((c) => c[0].replace('/', '__'))) : null;
const checkouts = fs.readdirSync(root).sort().filter((d) => fs.existsSync(path.join(root, d, '.git')) && (!listed || listed.has(d)));

const all = [];
const apps = [];
for (const d of checkouts) {
  const dir = path.join(root, d);
  const repo = d.replace('__', '/');
  const found = clientApps(dir).apps.filter((a) => a.files.length >= 50);
  const client = new Map();
  for (const a of found) { apps.push({ repo, dir: a.dir, files: a.files.length }); for (const f of a.files) if (!client.has(f)) client.set(f, a.dir); }
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['bundle'] }, registry);
  const rows = report.issues.map((i) => ({ by: 'core', repo, file: i.file, line: i.line, kind: i.rule.slice('bundle/'.length) }));
  const s07 = require(require.resolve('glob', { paths: [path.resolve(process.env.DETECTOR)] })).globSync('**/*.{ts,tsx,js,jsx,mts,mjs}', { cwd: dir, absolute: true, nocase: true, ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*', '**/__tests__/**', '**/storybook-static/**', '**/.next/**', '**/.nuxt/**'] });
  for (const f of s07) for (const x of detectBloat(f)) rows.push({ by: 'study07', repo, file: path.relative(dir, f), line: x.line, kind: x.category });
  const cache = new Map();
  for (const r of rows) {
    if (!cache.has(r.file)) { const text = fs.readFileSync(path.join(dir, r.file), 'utf8'); cache.set(r.file, { lines: text.split('\n'), use: null, text }); }
    const c = cache.get(r.file);
    if (!c.use) { const names = new Set([...c.text.matchAll(/['"]([@a-z][\w@./-]*)['"]/g)].map((m) => base(m[1]))); c.use = usage(path.join(dir, r.file), names, c.text); }
    const here = c.use.filter((u) => u.line === r.line);
    r.source = here[0]?.source ?? null;
    r.form = [...new Set(here.map((u) => u.form))].join('+');
    r.app = client.get(r.file) ?? null;
    const pkg = r.source && base(r.source);
    r.class = here.length && here.every((u) => u.typeOnly) ? 'type'
      : NOT_PRODUCT.test(r.file) ? 'not-product'
        : r.app === null ? 'no-client'
          : !r.source ? 'unread'
            : SHAKEN.test(r.source) ? 'shaken'
              : WHOLE.has(pkg) ? (r.source === pkg ? 'whole' : 'subpath') : 'one-piece';
    all.push(r);
  }
  console.error(repo, found.length, rows.length);
}
const summary = {};
for (const by of ['study07', 'core']) {
  const mine = all.filter((r) => r.by === by);
  const units = (cls) => new Set(mine.filter((r) => r.class === cls).map((r) => `${r.repo} ${r.app} ${base(r.source)}`)).size;
  summary[by] = { findings: mine.length, repositories: new Set(mine.map((r) => r.repo)).size, by_kind: count(mine, (r) => r.kind), by_class: count(mine, (r) => r.class), libraries_in_applications: { whole: units('whole'), 'one-piece': units('one-piece') }, kind_and_class: count(mine, (r) => `${r.kind} ${r.class}`), whole: count(mine.filter((r) => r.class === 'whole'), (r) => base(r.source)), one_piece: count(mine.filter((r) => r.class === 'one-piece'), (r) => base(r.source)) };
}
fs.writeFileSync(path.join(__dirname, '..', 'results', `census-${name}.json`), JSON.stringify({ repositories: checkouts.length, client_applications: apps.length, repositories_with_one: new Set(apps.map((a) => a.repo)).size, ...summary, applications: apps }, null, 1) + '\n');
if (process.env.RAW) fs.writeFileSync(path.join(process.env.RAW, `findings-${name}.jsonl`), all.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(JSON.stringify(summary, null, 1));
