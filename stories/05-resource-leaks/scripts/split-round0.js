#!/usr/bin/env node
/**
 * Step 2, item 1: split core-engine round 0 against Study 06, finding by
 * finding, on the kept trees.
 *
 * Usage:
 *   KEEP=<dir> OLD_JS=<Study 06 .old-js dir> CORE_ENGINE=<core-engine index.js> \
 *     node scripts/split-round0.js [--parallel N] [--no-check]
 *
 * KEEP holds the trees keep-trees.js made. OLD_JS is Study 06's detector
 * compiled to CommonJS (as in Step 1); glob and @babel resolve from its
 * node_modules.
 *
 * 1. Check (skipped with --no-check). Rescan every tree with Study 06's
 *    detector and walker and compare with Step 1's findings in
 *    results/raw/_usable.json by file + line + patternType + method. A tree
 *    that does not match is reported and left out of the split (findings
 *    only: see the gate below).
 *
 *    Round 0 is core-engine as given by CORE_ENGINE (the published 1.5.1),
 *    scanned here on every tree. Step 1's core-engine findings came from a
 *    stale local dist/ (built 2026-10-01, before 1.5.0's walker skipped
 *    tests/, fixtures/ and the rest), so they are compared but not used:
 *    stepOneCore records the difference per repository. Writes
 *    results/round0.json (rule, file, line, severity per repository) for
 *    later rounds. With --no-check, round 0 is read back from
 *    results/round0.json instead of rescanned.
 *
 * 2. Split. Every core-engine round 0 finding goes into one bucket, the first
 *    that applies:
 *      both         Study 06 reports the same call: same file and line, a
 *                   pattern and method that map to this rule (MAP below)
 *      walker       the file is not in Study 06's file set (sub-reason: .jsx/
 *                   .tsx, .d.ts, under a dot directory, other)
 *      module       every matching call on that line is outside any function;
 *                   Study 06 never reports those (no getFunctionParent(), no
 *                   finding)
 *      logic        in Study 06's file set, inside a function, and still not
 *                   reported: the two rules decide differently
 *    And every Study 06 finding whose method a core-engine rule covers goes
 *    into: both, walker (file not in core-engine's set: sub-reason), or logic.
 *    The pairing is a multiset: two findings on one line pair with two.
 *
 * Writes results/split-round0.json (totals, per-repository counts, and up to
 * SAMPLE examples per rule and bucket), results/raw/_split-members.json (every
 * finding with its bucket, for sample.js) and prints the tables.
 */
const { fork } = require('child_process');
const { createRequire } = require('module');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// ONLY=<regex> limits the run to matching repositories, for a quick look; its
// output is not a result.
const USABLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8'))
  .filter((e) => !process.env.ONLY || new RegExp(process.env.ONLY).test(e.repo));
const OUT = path.join(ROOT, 'results', process.env.ONLY ? 'split-round0.only.json' : 'split-round0.json');
const KEEP = process.env.KEEP && path.resolve(process.env.KEEP);
const SAMPLE = 25;
const slugOf = (repo) => repo.replace(/\//g, '__');
const norm = (p) => String(p).replace(/\\/g, '/');

// Study 06 pattern + method -> the core-engine rule that covers that call.
// Study 06 lists `open` as a connection method, so fs.open() came out as an
// unclosed connection there and as a file handle in core-engine.
const MAP = {
  'unclosed_connection|connect': 'resource/unclosed-connection',
  'unclosed_connection|createConnection': 'resource/unclosed-connection',
  'unclosed_connection|createPool': 'resource/unclosed-connection',
  'unclosed_connection|getConnection': 'resource/unclosed-connection',
  'unclosed_connection|open': 'resource/unclosed-file-handle',
  'unclosed_stream|createReadStream': 'resource/unclosed-stream',
  'unclosed_stream|createWriteStream': 'resource/unclosed-stream',
  'unclosed_stream|openSync': 'resource/unclosed-file-handle',
  'unclosed_file_handle|openSync': 'resource/unclosed-file-handle',
  'unclosed_timer|setTimeout': 'memory/missing-timer-cleanup',
  'unclosed_timer|setInterval': 'memory/missing-timer-cleanup',
  'unclosed_event_listener|addEventListener': 'memory/missing-event-removal',
};
// Call names each core-engine rule reports, for the module-level test.
const CALLS = {
  'resource/unclosed-connection': new Set(['createConnection', 'connect', 'createPool', 'getConnection']),
  'resource/unclosed-stream': new Set(['createReadStream', 'createWriteStream']),
  'resource/unclosed-file-handle': new Set(['open', 'openSync']),
  'memory/missing-timer-cleanup': new Set(['setTimeout', 'setInterval']),
  'memory/missing-event-removal': new Set(['addEventListener']),
};
const RULES = Object.keys(CALLS);

// ------------------------------------------------------------- walkers ----

const S06_IGNORE = [
  '**/node_modules/**', '**/dist/**', '**/build/**', '**/.git/**',
  '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*',
  '**/__tests__/**', '**/__mocks__/**', '**/fixtures/**', '**/test/**',
];

/** Study 06's file list, in glob's order, as relative paths. */
function study06Files(dir, glob) {
  const cwd = process.cwd();
  process.chdir(path.dirname(dir)); // ignores apply relative to the cwd (README, Step 1 tooling)
  try {
    return glob.sync(path.join(dir, '**/*.{ts,js,mts,mjs,cts,cjs}').replace(/\\/g, '/'), { ignore: S06_IGNORE })
      .map((f) => ({ abs: f, rel: norm(path.relative(dir, f)) }));
  } finally { process.chdir(cwd); }
}

// core-engine 1.5.1 collectFiles (dist/engine.js), reproduced: SKIP_DIRS by
// directory name, TEST_FILE by file name, JS_EXTENSIONS. The resource and
// memory rules then read only *.js *.ts *.jsx *.tsx *.mjs.
const CORE_SKIP = new Set(['node_modules', '.git', 'dist', '.next', '.nuxt', 'build', 'coverage', '__pycache__',
  '__tests__', '__mocks__', 'e2e', '.turbo', 'test', 'tests', 'fixtures', '__fixtures__', 'cypress', 'integration-tests']);
const CORE_TEST_FILE = /\.(test|spec|e2e)\.[cm]?[jt]sx?$/;
const CORE_EXT = new Set(['.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs']);
const RULE_EXT = new Set(['.js', '.ts', '.jsx', '.tsx', '.mjs']);
function coreFiles(dir) {
  const out = [];
  const walk = (cur) => {
    let entries;
    try { entries = fs.readdirSync(cur); } catch { return; }
    for (const e of entries) {
      if (CORE_SKIP.has(e)) continue;
      const full = path.join(cur, e);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (st.isDirectory()) { walk(full); continue; }
      if (CORE_TEST_FILE.test(e)) continue;
      if (CORE_EXT.has(path.extname(e))) out.push(norm(path.relative(dir, full)));
    }
  };
  walk(dir);
  return out;
}

function whyNotStudy06(rel) {
  if (/\.d\.ts$/.test(rel)) return 'walker: .d.ts';
  if (/\.(jsx|tsx)$/.test(rel)) return 'walker: .jsx/.tsx';
  if (rel.split('/').slice(0, -1).some((s) => s.startsWith('.'))) return 'walker: dot directory';
  return 'walker: other';
}
function whyNotCore(rel) {
  const dirs = rel.split('/').slice(0, -1);
  const hit = dirs.find((s) => CORE_SKIP.has(s));
  if (hit) return `walker: ${hit}/`;
  if (/\.(mts|cts)$/.test(rel)) return 'walker: .mts/.cts';
  if (/\.cjs$/.test(rel)) return 'walker: .cjs (not in the rules\' patterns)';
  if (CORE_TEST_FILE.test(path.posix.basename(rel))) return 'walker: .e2e. file';
  return 'walker: other';
}

// -------------------------------------------------------- one repository --

function scanRepo(entry, deps, check) {
  const dir = path.join(KEEP, slugOf(entry.repo));
  if (!fs.existsSync(path.join(dir, '.pruned'))) return { repo: entry.repo, missing: true };
  const res = { repo: entry.repo };

  const s06 = study06Files(dir, deps.glob);
  const s06Set = new Set(s06.map((f) => f.rel));
  const core = coreFiles(dir);
  const coreSet = new Set(core.filter((f) => RULE_EXT.has(path.posix.extname(f))));

  if (check) {
    // Study 06, exactly as Step 1 ran it.
    const old = [];
    for (const f of s06) {
      try {
        for (const x of deps.detectLeaks(f.abs)) old.push(`${f.rel}:${x.line}:${x.patternType}:${x.method}`);
      } catch (e) {
        if (String(e && e.message).includes('Duplicate declaration')) { res.stoppedEarly = f.rel; break; }
      }
    }
    const want = entry.study06.findings.map((x) => `${x.file}:${x.line}:${x.patternType}:${x.method}`);
    res.study06Check = diff(want, old, s06.length, entry.study06.files);
    // The gate is the findings. A file count one off with identical findings
    // is the checkout, not the scan: symbolic links and names that Windows
    // and Linux check out differently (vite, ava, sails on 2026-12-24).
    if (res.study06Check.missing || res.study06Check.extra) return res;
  }

  // Round 0: core-engine on this tree, or, with --no-check, the round 0
  // already saved in results/round0.json (round 0 does not change).
  let round0;
  if (deps.savedRound0) {
    res.round0 = deps.savedRound0.repos[entry.repo];
    round0 = res.round0.findings;
  } else {
    const report = deps.ce.analyzeDirectory({ targetPath: dir }, deps.registry);
    round0 = report.issues.map((x) => ({ rule: x.rule, file: norm(x.file), line: x.line, severity: x.severity }));
    res.round0 = { files: report.summary.filesScanned, findings: round0 };
  }
  // A .cjs file no active rule reads is not counted (analyzeDirectory), and
  // the resource and memory rules read no .cjs.
  res.coreWalkerMatches = coreSet.size === res.round0.files;
  res.stepOneCore = diff(entry.round0.findings.map((x) => `${x.rule}:${x.file}:${x.line}`), round0.map((x) => `${x.rule}:${x.file}:${x.line}`), res.round0.files, entry.round0.files);

  // Study 06 findings by file:line -> list of covered rules (multiset).
  const s06At = new Map();
  for (const x of entry.study06.findings) {
    const rule = MAP[`${x.patternType}|${x.method}`];
    if (!rule) continue;
    const k = `${x.file}:${x.line}:${rule}`;
    s06At.set(k, (s06At.get(k) || 0) + 1);
  }
  const coreAt = new Map();
  for (const x of round0) {
    const k = `${x.file}:${x.line}:${x.rule}`;
    coreAt.set(k, (coreAt.get(k) || 0) + 1);
  }

  const counts = {};
  const samples = [];
  const add = (side, rule, bucket, x) => {
    const k = `${side}|${rule}|${bucket}`;
    counts[k] = (counts[k] || 0) + 1;
    samples.push({ side, rule, bucket, repo: entry.repo, file: x.file, line: x.line, ...(x.method ? { patternType: x.patternType, method: x.method } : {}) });
  };

  // Core-engine side.
  const used = new Map();
  const parsed = new Map();
  for (const x of round0) {
    const k = `${x.file}:${x.line}:${x.rule}`;
    const u = used.get(k) || 0;
    if (u < (s06At.get(k) || 0)) { used.set(k, u + 1); add('core', x.rule, 'both', x); continue; }
    if (!s06Set.has(x.file)) { add('core', x.rule, whyNotStudy06(x.file), x); continue; }
    if (!parsed.has(x.file)) parsed.set(x.file, callSites(path.join(dir, x.file), deps));
    const sites = (parsed.get(x.file) || []).filter((c) => c.line === x.line && CALLS[x.rule].has(c.name));
    if (sites.length && sites.every((c) => !c.inFunction)) { add('core', x.rule, 'module', x); continue; }
    add('core', x.rule, sites.length ? 'logic' : 'logic (no matching call found on the line)', x);
  }

  // Study 06 side, for the methods a core-engine rule covers.
  const usedS = new Map();
  for (const x of entry.study06.findings) {
    const rule = MAP[`${x.patternType}|${x.method}`];
    if (!rule) continue;
    const k = `${x.file}:${x.line}:${rule}`;
    const u = usedS.get(k) || 0;
    if (u < (coreAt.get(k) || 0)) { usedS.set(k, u + 1); add('study06', rule, 'both', x); continue; }
    if (!coreSet.has(x.file)) { add('study06', rule, whyNotCore(x.file), x); continue; }
    add('study06', rule, 'logic', x);
  }

  res.counts = counts;
  res.samples = samples;
  return res;
}

function diff(want, got, files, wantFiles) {
  const m = new Map();
  for (const k of want) m.set(k, (m.get(k) || 0) + 1);
  let extra = 0;
  for (const k of got) { if (m.get(k)) m.set(k, m.get(k) - 1); else extra++; }
  const missing = [...m.values()].reduce((a, b) => a + b, 0);
  return { want: want.length, got: got.length, missing, extra, files, wantFiles, exact: missing === 0 && extra === 0 && files === wantFiles };
}

/** Every call in a file: line, callee name, and whether it is inside a function. */
function callSites(file, deps) {
  let code;
  try { code = fs.readFileSync(file, 'utf8'); } catch { return null; }
  let ast;
  try {
    ast = deps.parse(code, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript', 'decorators-legacy'], errorRecovery: true });
  } catch { return null; }
  const out = [];
  try {
    deps.traverse(ast, {
      noScope: true,
      CallExpression(p) {
        const c = p.node.callee;
        const name = c?.property?.name || c?.name;
        if (name && p.node.loc) out.push({ line: p.node.loc.start.line, name, inFunction: !!p.getFunctionParent() });
      },
    });
  } catch { /* keep what was collected */ }
  return out;
}

// --------------------------------------------------------------- driver ---

function loadDeps() {
  const oldRequire = createRequire(path.join(process.env.OLD_JS, 'x.js'));
  const ce = require(process.env.CORE_ENGINE);
  const registry = new ce.RuleRegistry();
  registry.registerAll(ce.resourceRules);
  registry.registerAll(ce.memoryRules.filter((r) => r.id === 'memory/missing-timer-cleanup' || r.id === 'memory/missing-event-removal'));
  const traverse = oldRequire('@babel/traverse');
  const saved = path.join(ROOT, 'results', 'round0.json');
  return {
    // In a child, argv[5] is '1' for a checked run and '0' for --no-check.
    savedRound0: process.argv[5] === '0' && fs.existsSync(saved) ? JSON.parse(fs.readFileSync(saved, 'utf8')) : null,
    glob: oldRequire('glob').glob,
    parse: oldRequire('@babel/parser').parse,
    traverse: traverse.default || traverse,
    detectLeaks: require(path.join(process.env.OLD_JS, 'resource-leak-detector.js')).detectLeaks,
    ce, registry,
  };
}

if (process.argv[2] === '--child') {
  const [, , , shard, of, check] = process.argv;
  const deps = loadDeps();
  const out = [];
  USABLE.forEach((e, i) => {
    if (i % Number(of) !== Number(shard)) return;
    const r = scanRepo(e, deps, check === '1');
    process.send({ progress: e.repo });
    out.push(r);
  });
  process.send({ done: out });
} else {
  for (const v of ['KEEP', 'OLD_JS', 'CORE_ENGINE']) if (!process.env[v]) { console.error(`set ${v}`); process.exit(2); }
  const pi = process.argv.indexOf('--parallel');
  const n = pi > 0 ? Number(process.argv[pi + 1]) : 1;
  const check = !process.argv.includes('--no-check');
  const parts = [];
  let finished = 0, seen = 0;
  for (let s = 0; s < n; s++) {
    const child = fork(__filename, ['--child', s, n, check ? '1' : '0'], { execArgv: ['--max-old-space-size=3072'] });
    child.on('message', (m) => {
      if (m.progress) { if (++seen % 25 === 0) console.log(`${seen}/${USABLE.length}`); }
      if (m.done) parts.push(...m.done);
    });
    child.on('exit', (code) => {
      if (code) console.error(`shard ${s} exited ${code}`);
      if (++finished === n) finish(parts, check);
    });
  }
}

function finish(results, check) {
  const bad = results.filter((r) => r.missing || (check && (r.study06Check?.missing || r.study06Check?.extra)));
  const good = results.filter((r) => !bad.includes(r));
  const totals = {};
  for (const r of good) for (const [k, v] of Object.entries(r.counts)) totals[k] = (totals[k] || 0) + v;
  const table = {};
  for (const [k, v] of Object.entries(totals)) {
    const [side, rule, bucket] = k.split('|');
    ((table[side] ||= {})[rule] ||= {})[bucket] = v;
  }
  // Samples: up to SAMPLE per side, rule and bucket, spread across repositories.
  const pool = {};
  for (const r of good) for (const s of r.samples) (pool[`${s.side}|${s.rule}|${s.bucket}`] ||= []).push(s);
  const samples = {};
  for (const [k, list] of Object.entries(pool)) {
    const byRepo = new Map();
    for (const s of list) { if (!byRepo.has(s.repo)) byRepo.set(s.repo, []); byRepo.get(s.repo).push(s); }
    const pick = [];
    const queues = [...byRepo.values()];
    for (let i = 0; pick.length < SAMPLE && queues.some((q) => q.length); i = (i + 1) % queues.length) if (queues[i].length) pick.push(queues[i].shift());
    samples[k] = pick.map(({ repo, file, line }) => ({ repo, file, line }));
  }
  const out = {
    scannedAt: new Date().toISOString(), engine: process.env.CORE_ENGINE, checked: check,
    repos: good.length,
    notUsed: bad.map((r) => ({ repo: r.repo, missing: !!r.missing, study06Check: r.study06Check, stoppedEarly: r.stoppedEarly })),
    round0: { findings: good.reduce((a, r) => a + r.round0.findings.length, 0), files: good.reduce((a, r) => a + r.round0.files, 0), repos: good.filter((r) => r.round0.findings.length).length },
    stepOneCore: (() => { const t = { want: 0, got: 0, missing: 0, extra: 0, wantFiles: 0, files: 0 }; for (const r of good) for (const k of Object.keys(t)) t[k] += r.stepOneCore[k]; return t; })(),
    coreWalkerMismatch: good.filter((r) => r.coreWalkerMatches === false).map((r) => r.repo),
    study06FileCountOff: good.filter((r) => r.study06Check && !r.study06Check.exact).map((r) => ({ repo: r.repo, files: r.study06Check.files, step1: r.study06Check.wantFiles })),
    table, samples,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  // Every finding with its bucket, for sample.js (not committed: results/raw/).
  if (!process.env.ONLY) fs.writeFileSync(path.join(ROOT, 'results', 'raw', '_split-members.json'),
    JSON.stringify(good.flatMap((r) => r.samples)));
  if (!process.env.ONLY && check) fs.writeFileSync(path.join(ROOT, 'results', 'round0.json'), JSON.stringify({
    engine: process.env.CORE_ENGINE, scannedAt: out.scannedAt,
    repos: Object.fromEntries(good.map((r) => [r.repo, r.round0])),
  }));
  console.log(`round 0: ${out.round0.findings} findings in ${out.round0.repos} repositories, ${out.round0.files} files; Step 1's stale build: ${out.stepOneCore.want} findings, ${out.stepOneCore.wantFiles} files`);
  console.log(`${good.length} repositories split, ${bad.length} not used`);
  for (const side of ['core', 'study06']) {
    console.log(`\n${side === 'core' ? 'core-engine round 0' : 'Study 06 (methods core-engine covers)'}:`);
    for (const rule of RULES) {
      const b = table[side]?.[rule] || {};
      const total = Object.values(b).reduce((a, c) => a + c, 0);
      console.log(`  ${rule}  total ${total}`);
      for (const [k, v] of Object.entries(b).sort((x, y) => y[1] - x[1])) console.log(`    ${k.padEnd(48)} ${v}`);
    }
  }
}
