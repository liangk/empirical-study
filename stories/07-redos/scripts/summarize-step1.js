#!/usr/bin/env node
/**
 * Step 1 in numbers: how many regexes hang, where they are, and which of them Study 10's
 * detector and core-engine's rule report. Counts only: nothing here names a repository
 * or a regex (see Disclosure in README.md). The list to read goes to WORK, not to git.
 *
 * Usage: node scripts/summarize-step1.js
 * Env:   WORK, STUDY10 as in collect-regexes.js; CORE_ENGINE a built core-engine
 * Writes results/summary-step1.json and WORK/hanging.jsonl.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const parser = require('@babel/parser');

const WORK = path.resolve(process.env.WORK || path.join(os.tmpdir(), 's07'));
const STUDY = path.resolve(process.env.STUDY10 || path.join(__dirname, '..', '..', '..', 'studies', '10-redos'));
require(path.join(STUDY, 'node_modules', 'ts-node')).register({ cwd: STUDY, transpileOnly: true, compilerOptions: { module: 'commonjs', moduleResolution: 'node' } });
const { detectInFile } = require(path.join(STUDY, 'src', 'step3-static-analysis', 'detector', 'redos-detector.ts'));
const { redosRules } = require(path.resolve(process.env.CORE_ENGINE, '..', 'rules', 'redos-rules.js'));
// Tests, tooling, docs, vendored and bundled code: the paths core-engine's other rules skip.
const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|mocks?|__fixtures__|fixtures|cypress|e2e|integration-tests?|test-utils?|examples?|samples?|sandbox|playground|benchmarks?|bench|perf|demos?|docs?|website|scripts?|bin|vendors?|third[_-]?party|\.[^/]+)(\/|$)|[._-](test|spec|e2e|stories|bench)\.[cm]?[jt]sx?$|\.min\.[cm]?js$|(^|\/)(gulpfile|gruntfile|[\w.-]+\.config)\.[cm]?[jt]s$/i;

const read = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const id = (r) => `${r.g}/${r.s}`;
const status = new Map(read(path.join(WORK, 'recheck.jsonl')).map((r) => [id(r), r]));
const v8 = new Map(read(path.join(WORK, 'v8.jsonl')).map((r) => [`${r.how} ${id(r)}`, r]));

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's07-')), 'x.js');
const cache = new Map();
/** What the two detectors say about the regex by itself. */
function reported(r) {
  if (cache.has(id(r))) return cache.get(id(r));
  const code = `const r = new RegExp(${JSON.stringify(r.s)}, ${JSON.stringify(r.g)});\n`;
  fs.writeFileSync(tmp, code);
  const log = console.log; // the study's parser prints each regex it cannot read (named groups, lookbehind)
  let unread = false;
  console.log = () => { unread = true; };
  const [study] = detectInFile(tmp);
  console.log = log;
  const [ce] = redosRules[0].detect('src/x.js', code, parser.parse(code)).filter((i) => i.rule === 'redos/dangerous-pattern');
  const x = { unread, study: study ? study.pattern : null, core: ce ? ce.severity : null };
  cache.set(id(r), x);
  return x;
}

const out = { uses: 0, by: {} };
const zero = () => ({ regexes: 0, distinct: new Set(), safe: 0, unknown: 0, vulnerable: 0, not_confirmed: 0, hangs: 0, hangs_distinct: new Set(), hangs_repos: new Set(), hangs_at: { 100: 0, 1000: 0, 16384: 0, 100000: 0 }, exponential: 0, polynomial: 0,
  study: { reported: 0, hangs: 0, could_not_read: 0 }, core: { reported: 0, hangs: 0, critical: 0, critical_hangs: 0 } });
const groups = { all: zero(), product: zero(), other: zero() };
const list = [];
for (const f of fs.readdirSync(path.join(WORK, 'regexes'))) {
  for (const r of read(path.join(WORK, 'regexes', f))) {
    const s = status.get(id(r));
    const v = s.status === 'vulnerable' ? v8.get(`${r.u || 'test'} ${id(r)}`) : null;
    if (s.status === 'vulnerable' && !v) throw new Error(`not run in V8: ${id(r)}`);
    const said = reported(r);
    const product = !NOT_PRODUCT.test(r.f) && !r.min;
    for (const g of [groups.all, product ? groups.product : groups.other]) {
      g.regexes++; g.distinct.add(id(r));
      if (s.status === 'safe') g.safe++; else if (s.status === 'unknown') g.unknown++; else g.vulnerable++;
      if (v && !v.hangs) g.not_confirmed++;
      const hangs = !!v?.hangs;
      if (hangs) { g.hangs++; g.hangs_distinct.add(id(r)); g.hangs_repos.add(r.i); g.hangs_at[v.hangs]++; g[v.type]++; }
      if (said.unread) g.study.could_not_read++;
      if (said.study) { g.study.reported++; if (hangs) g.study.hangs++; }
      if (said.core) { g.core.reported++; if (hangs) g.core.hangs++; if (said.core === 'critical') { g.core.critical++; if (hangs) g.core.critical_hangs++; } }
    }
    if (v?.hangs) list.push({ ...r, product, type: v.type, degree: v.degree, hangs: v.hangs, core: said.core, study: said.study });
  }
}
const plain = (g) => Object.fromEntries(Object.entries(g).map(([k, x]) => [k, x instanceof Set ? x.size : x]));
const res = { node: process.version, groups: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, plain(g)])) };
fs.writeFileSync(path.join(WORK, 'hanging.jsonl'), list.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(__dirname, '..', 'results', 'summary-step1.json'), JSON.stringify(res, null, 1) + '\n');
console.log(JSON.stringify(res, null, 1));
