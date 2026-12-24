#!/usr/bin/env node
/**
 * Step 1: scan one clone at the commit Study 06 scanned, and prove it.
 *
 * Usage:
 *   node scripts/scan-repo.js <index>
 *
 * <index> is the row in data/corpus.tsv (not a shared_clone row). The URL and
 * candidate commit come from data/corpus.tsv and data/study06-commits.tsv.
 *
 * Env:
 *   OLD_JS       Study 06's detector compiled to CommonJS unchanged
 *                (studies/06-resource-leaks/node_modules/.old-js, so @babel
 *                and glob resolve from Study 06's own lockfile versions)
 *   CORE_ENGINE  a built @code-evolution/core-engine (dist/index.js)
 *   WORK         optional: parent directory for the checkout. Default is
 *                studies/06-resource-leaks/.repos, the directory Study 06
 *                cloned into, so path lengths on Windows are the same as in
 *                March. Leave it unset: glob's ignore list only applies to
 *                paths below the directory Study 06 ran from (see runOld).
 *                The checkout is deleted afterwards.
 *   PIN_WORK     the treeless bare clones pin-commits.js made; used to find
 *                older commits when the candidate does not reproduce
 *   NEIGHBOURS   how many older scan-relevant states to try after the
 *                candidate (default 0 = candidate only). Only older: the
 *                candidate is the last commit before the clone's cutoff, and
 *                a clone can be older than that, never newer.
 *
 * A clone is pinned when Study 06's detector, with Study 06's own walker,
 * reproduces the published findings exactly: the same multiset of
 * file + line + patternType + method. Study 06 recorded no file counts, so
 * the match rests on findings alone; a row with zero findings "matches" at
 * any commit that produces none and is reported as `empty`, not pinned.
 *
 * Study 06's walker, reproduced from scanner.ts at 0d5d98c:
 *   - glob 10 over **\/*.{ts,js,mts,mjs,cts,cjs} with its ignore list, in
 *     glob's own order (no sort);
 *   - detectLeaks(file) per file; a thrown error whose message contains
 *     "Duplicate declaration" stops the whole repository (`break`), any other
 *     thrown error is swallowed and the next file scanned;
 *   - the detector itself returns nothing for files over 1 MB or that fail
 *     to parse, silently. Both are counted here.
 *
 * Git: plain fetch + checkout with the machine's own git config, as Study 06's
 * `git clone` had (no core.longpaths override). A checkout that fails part way
 * (for example "Filename too long") is recorded and scanned as it stands,
 * since Study 06's clone would have been left the same way.
 *
 * Writes results/raw/<owner>__<name>.json.
 */

const { execFileSync } = require('child_process');
const { createRequire } = require('module');
const fs = require('fs');
const path = require('path');

const index = process.argv[2];
if (!index) { console.error('usage: scan-repo.js <index>'); process.exit(2); }

const ROOT = path.join(__dirname, '..');
const STUDY = path.join(ROOT, '..', '..', 'studies', '06-resource-leaks');
const FINDINGS = path.join(STUDY, 'results', 'findings-2026-03-24T06-12-41.json');

const tsv = (file) => {
  const [header, ...rows] = fs.readFileSync(path.join(ROOT, 'data', file), 'utf8').trim().split(/\r?\n/);
  const cols = header.split('\t');
  return rows.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])));
};
const corpus = tsv('corpus.tsv');
const row = corpus.find((r) => r.index === index);
const pin = tsv('study06-commits.tsv').find((r) => r.index === index);
if (!row || !pin) { console.error(`no corpus/commit row for index ${index}`); process.exit(2); }
if (row.shared_clone === 'yes') { console.error(`row ${index} shares row ${row.duplicate_of}'s clone; scan that row`); process.exit(2); }

const { repo: label, url } = row;
// data/pin-overrides.tsv: commits found by hand for clones whose candidate
// does not reproduce (a moved default branch, commits pushed after the clone
// with older dates). An override is still only a pin if it reproduces here.
const OVERRIDES = path.join(ROOT, 'data', 'pin-overrides.tsv');
const override = fs.existsSync(OVERRIDES)
  ? fs.readFileSync(OVERRIDES, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split('\t')).find((c) => c[0] === index)
  : null;
const candidate = override ? override[2] : pin.candidate_commit;
const slug = label.replace(/\//g, '__');
const WORK = process.env.WORK || path.join(STUDY, '.repos');
const PIN_WORK = process.env.PIN_WORK || path.join(require('os').tmpdir(), 'r06-pin');
const NEIGHBOURS = Number(process.env.NEIGHBOURS || 0);
const OUT = path.join(ROOT, 'results', 'raw', `${slug}.json`);
const dir = path.join(WORK, slug);
const bare = path.join(PIN_WORK, `${slug}.git`);

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).toString().trim();

// ------------------------------------------------------------ expected ----

// Rows scanned from this clone: this row, plus any later row with the same
// label (shared_clone=yes). Findings carry label and domain, which keeps the
// two rows apart.
const rows = [row, ...corpus.filter((r) => r.shared_clone === 'yes' && r.duplicate_of === index)];
const all = JSON.parse(fs.readFileSync(FINDINGS, 'utf8'));
const norm = (p) => p.replace(/\\/g, '/');
const key = (f) => `${norm(f.file)}:${f.line}:${f.patternType}:${f.method}`;
const expectedFor = (r) => all.filter((f) => f.repo === r.repo && f.domain === r.domain);

// ------------------------------------------------------------- Study 06 ----

const IGNORE = [
  '**/node_modules/**', '**/dist/**', '**/build/**', '**/.git/**',
  '**/coverage/**', '**/*.d.ts', '**/*.test.*', '**/*.spec.*',
  '**/__tests__/**', '**/__mocks__/**', '**/fixtures/**', '**/test/**',
];
const EXT = new Set(['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'coverage', '__tests__', '__mocks__', 'fixtures', 'test']);
const MAX_FILE_SIZE_BYTES = 1024 * 1024;

/** Could a change to this path change Study 06's result? */
const relevant = (p) => {
  const base = path.posix.basename(p);
  return EXT.has(path.posix.extname(p)) && !base.endsWith('.d.ts') && !/\.(test|spec)\./.test(base)
    && !p.split('/').slice(0, -1).some((s) => IGNORED_DIRS.has(s));
};

function runOld() {
  const oldRequire = createRequire(path.join(process.env.OLD_JS, 'x.js'));
  const { glob } = oldRequire('glob');
  const { parse } = oldRequire('@babel/parser');
  const { detectLeaks } = require(path.join(process.env.OLD_JS, 'resource-leak-detector.js'));

  // glob 10 matches the relative ignore patterns against paths relative to
  // the working directory. Study 06 ran from studies/06-resource-leaks with
  // its clones in .repos/ below it; from anywhere else (or with WORK outside
  // that directory) none of the ignores apply and test/ is scanned.
  const cwd = process.cwd();
  process.chdir(STUDY);
  let files;
  try {
    files = glob.sync(path.join(dir, '**/*.{ts,js,mts,mjs,cts,cjs}').replace(/\\/g, '/'), { ignore: IGNORE });
  } finally { process.chdir(cwd); }
  const findings = [];
  let oversize = 0, parseFailed = 0, swallowed = 0, stoppedAt = null, scanned = 0;
  for (const file of files) {
    scanned++;
    // Not part of Study 06: count what its detector skips silently.
    try {
      const stat = fs.statSync(file);
      if (stat.size > MAX_FILE_SIZE_BYTES) oversize++;
      else parse(fs.readFileSync(file, 'utf8'), {
        sourceType: 'module', errorRecovery: true,
        plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties', 'optionalChaining', 'nullishCoalescingOperator'],
      });
    } catch { parseFailed++; }
    try {
      for (const f of detectLeaks(file)) {
        findings.push({ file: path.relative(dir, f.file), line: f.line, patternType: f.patternType, severity: f.severity, method: f.method });
      }
    } catch (e) {
      if (String(e && e.message).includes('Duplicate declaration')) {
        stoppedAt = { file: path.relative(dir, file), message: String(e.message).slice(0, 200), skippedFiles: files.length - scanned };
        break;
      }
      swallowed++;
    }
  }
  return { files: files.length, scanned, oversize, parseFailed, swallowed, stoppedAt, findings };
}

function compare(expected, got) {
  const want = new Map();
  for (const f of expected) want.set(key(f), (want.get(key(f)) || 0) + 1);
  let extra = 0;
  const extraKeys = [];
  for (const f of got.findings) {
    const k = key(f);
    if (want.get(k)) want.set(k, want.get(k) - 1);
    else { extra++; if (extraKeys.length < 20) extraKeys.push(k); }
  }
  const missingKeys = [...want].filter(([, n]) => n > 0).map(([k]) => k);
  const missing = [...want.values()].reduce((a, b) => a + b, 0);
  return { expected: expected.length, got: got.findings.length, missing, extra, exact: missing === 0 && extra === 0, sample: { missing: missingKeys.slice(0, 20), extra: extraKeys } };
}

// ------------------------------------------------------------- checkout ----

function checkout(commit) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, 'init', '-q');
  sh(dir, 'remote', 'add', 'origin', url);
  sh(dir, '-c', 'pack.threads=1', '-c', 'pack.windowMemory=256m', '-c', 'core.packedGitLimit=256m',
    'fetch', '-q', '--depth', '1', 'origin', commit);
  try {
    sh(dir, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
    return null;
  } catch (e) {
    return String(e.stderr || e.message).trim().split('\n').slice(0, 5).join(' | ').slice(0, 500);
  }
}

/** Older commits whose scan-relevant files differ, nearest first. */
function olderStates() {
  if (!NEIGHBOURS || !fs.existsSync(bare)) return [];
  const line = sh(bare, 'rev-list', '--first-parent', '-n', '2000', candidate).split('\n').filter(Boolean);
  const out = [];
  let prev = line[0];
  for (let i = 1; i < line.length && out.length < NEIGHBOURS; i++) {
    if (sh(bare, 'diff', '--name-only', line[i], prev).split('\n').some(relevant)) { out.push({ commit: line[i], step: i }); prev = line[i]; }
  }
  return out;
}

// ---------------------------------------------------------- core-engine ----

const MEMORY_MEASURED = new Set(['memory/missing-timer-cleanup', 'memory/missing-event-removal']);
function runNew() {
  const ce = require(process.env.CORE_ENGINE);
  const registry = new ce.RuleRegistry();
  registry.registerAll(ce.resourceRules);
  registry.registerAll(ce.memoryRules.filter((r) => MEMORY_MEASURED.has(r.id)));
  const report = ce.analyzeDirectory({ targetPath: dir }, registry);
  return {
    files: report.summary.filesScanned,
    findings: report.issues.map((i) => ({
      rule: i.rule, file: i.file, line: i.line, severity: i.severity, title: i.title,
      snippet: String(i.snippet ?? '').slice(0, 200),
    })),
  };
}

// ----------------------------------------------------------------- main ----

const started = Date.now();
const expected = expectedFor(row);
const result = {
  index: row.index, repo: label, url, domain: row.domain, candidate, override: override ? override[4] : undefined,
  sharedRows: rows.slice(1).map((r) => r.index),
  scannedAt: new Date().toISOString(), expectedFindings: expected.length, attempts: [],
};

try {
  let best = null;
  const tryOne = (commit, side, step) => {
    const checkoutError = checkout(commit);
    const old = runOld();
    const cmp = compare(expected, old);
    result.attempts.push({ commit, side, step, checkoutError, files: old.files, ...cmp });
    if (!best || cmp.missing + cmp.extra < best.cmp.missing + best.cmp.extra) best = { commit, old, cmp };
    return cmp.exact;
  };
  let ok = tryOne(candidate, 'candidate', 0);
  // Every published finding present and only extras differ: the commit is
  // right and Study 06 saw less of the tree. Older commits cannot fix that.
  result.superset = !ok && result.attempts[0].missing === 0;
  if (!ok && !result.superset) {
    for (const n of olderStates()) if ((ok = tryOne(n.commit, 'before', n.step))) break;
  }

  result.empty = ok && expected.length === 0;
  result.pinned = ok && !result.empty;
  result.commit = best.commit;
  result.old = best.old;
  // Same-label rows were the same clone scanned twice: their findings must be
  // the same multiset (under the other domain).
  result.sharedMatch = rows.slice(1).map((r) => ({ index: r.index, ...compare(expectedFor(r), best.old) }))
    .map(({ index: i, expected: e, missing, extra, exact }) => ({ index: i, expected: e, missing, extra, exact }));
  if (best.commit !== result.attempts[result.attempts.length - 1].commit) checkout(best.commit);
  result.new = runNew();
} catch (e) {
  result.error = [e.message, e.stderr && String(e.stderr).trim()].filter(Boolean).join(' | ').slice(0, 500) || String(e);
}
result.seconds = Math.round((Date.now() - started) / 1000);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(result));

const last = result.attempts[result.attempts.length - 1] || {};
const status = result.error ? `ERROR ${result.error.split('\n')[0]}`
  : result.pinned ? `pinned (${last.side}${last.step ? ' ' + last.step : ''})`
  : result.empty ? `empty (0 findings, files ${last.files})`
  : result.superset ? `SUPERSET at candidate: all ${result.expectedFindings} present, ${result.attempts[0].extra} extra`
  : `NOT reproduced after ${result.attempts.length} tries, best missing=${Math.min(...result.attempts.map((a) => a.missing))} extra=${Math.min(...result.attempts.map((a) => a.extra))}`;
const counts = result.old && result.new ? `old=${result.old.findings.length}/${result.expectedFindings} new=${result.new.findings.length}` : '';
console.log([index, label, status, counts, `${result.seconds}s`].join('\t'));
