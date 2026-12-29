#!/usr/bin/env node
/**
 * Step 1: scan one repository at the commit Study 03 scanned, and prove it.
 *
 * Usage:
 *   node scripts/scan-repo.js <index>     a row of data/study03-commits.tsv
 *
 * Env:
 *   OLD_JS       Study 03's detectors compiled to CommonJS unchanged
 *                (studies/03-memory-leaks/node_modules/.old-js)
 *   CORE_ENGINE  a built @code-evolution/core-engine
 *   WORK         parent directory for checkouts (default <os tmpdir>/m03-work)
 *   PIN_WORK     the bare clones pin-commits.js made; needed for commits
 *                inside the clone window and for NEIGHBOURS
 *   NEIGHBOURS   how many older commits to try after those (default 0)
 *   KEEP         optional: keep the scanned tree here, reduced to source files
 *
 * A repository is pinned when every list row of its URL is reproduced: the
 * same number of files, and the same multiset of file + line + type + setup
 * call, with the detector for that row's framework. Rows with files but no
 * findings match on the file count alone and are reported as `empty`.
 *
 * Study 03 ran on Windows. Two things there change what the walker sees, and
 * both are git settings, so the checkout sets them everywhere:
 *   core.autocrlf=true    files over 500,000 bytes are skipped, and CRLF adds
 *                         a byte per line (the published snippets contain \r\n)
 *   core.symlinks=false   a symlink is checked out as a small text file, so it
 *                         is never followed
 *
 * collectFiles and scanFile are copied from Study 03's scanner.ts, which runs
 * its main() on import and exports nothing. The detectors are its own.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { tsv, rowsOf, frameworkOf, rawFile, STUDY, RAW } = require('./lib');

const index = process.argv[2];
const pin = tsv('study03-commits.tsv').find((r) => r.index === index);
if (!pin) { console.error(`no commit row for index ${index}`); process.exit(2); }

const rows = rowsOf(index);
const WORK = process.env.WORK || path.join(os.tmpdir(), 'm03-work');
const PIN_WORK = process.env.PIN_WORK || path.join(os.tmpdir(), 'm03-pin');
const NEIGHBOURS = Number(process.env.NEIGHBOURS || 0);
const copy = tsv('url-overrides.tsv').find((r) => r.index === index);
const from = copy ? copy.clone_from : pin.url;
const slug = from.replace(/^https:\/\/github\.com\//, '').replace('/', '__');
const bare = path.join(PIN_WORK, `${slug}.git`);
const dir = path.join(WORK, index);
const override = tsv('pin-overrides.tsv').find((r) => r.index === index);
const candidate = override ? override.commit : pin.candidate_commit;

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).toString().trim();

// ------------------------------------------------------------- Study 03 ----

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt',
  'vendor', '__pycache__', '.cache', '.output', 'out', 'public', 'static',
  '.angular', '.svelte-kit', 'storybook-static',
]);
const SCAN_EXTENSIONS = new Set(['.js', '.ts', '.jsx', '.tsx', '.mjs', '.vue']);
const MAX_FILE_SIZE = 500_000;

function collectFiles(root) {
  const files = [];
  let oversize = 0;
  (function walk(current) {
    let entries;
    try { entries = fs.readdirSync(current); } catch { return; }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = path.join(current, entry);
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile()) {
        if (!SCAN_EXTENSIONS.has(path.extname(entry).toLowerCase())) continue;
        if (stat.size > MAX_FILE_SIZE) { oversize++; continue; }
        files.push(full);
      }
    }
  })(root);
  return { files, oversize };
}

const old = (name) => require(path.join(process.env.OLD_JS, 'detector', name));
const { parseCode } = old('parser.js');
const DETECT = {
  react: old('react-detector.js').detectReactLeaks,
  vue: old('vue-detector.js').detectVueLeaks,
  angular: old('angular-detector.js').detectAngularLeaks,
};
const SCRIPT = /<script[^>]*>([\s\S]*?)<\/script>/;
const slim = (rel, i) => ({ file: rel, line: i.lineNumber, type: i.type, setup: i.setupCall, severity: i.severity });
const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };

/** Study 03's scan of one tree, once per framework, plus what it skips silently. */
function runOld(frameworks) {
  const { files, oversize } = collectFiles(dir);
  const findings = Object.fromEntries(frameworks.map((f) => [f, []]));
  const skipped = { oversize, parseFailed: {}, vue: { files: 0, noScript: 0, parseFailed: 0, langTs: 0, langTsParseFailed: 0, secondScriptBlock: 0 } };
  // Not part of Study 03: what its Vue detector reports in the .vue files it
  // could not parse, once they are parsed as TypeScript.
  const lostInVue = [];
  for (const file of files) {
    const rel = path.relative(dir, file).replace(/\\/g, '/');
    let code;
    try { code = fs.readFileSync(file, 'utf-8'); } catch { continue; }
    const isVue = file.endsWith('.vue');
    let ts = false;
    if (isVue) {
      skipped.vue.files++;
      const m = code.match(SCRIPT);
      if (!m) { skipped.vue.noScript++; continue; }
      if ((code.match(/<script[\s>]/g) || []).length > 1) skipped.vue.secondScriptBlock++;
      ts = /<script[^>]*\blang=["']tsx?["']/.test(m[0]);
      if (ts) skipped.vue.langTs++;
      code = m[1];
    }
    let ast;
    try { ast = parseCode(code, file); } catch {
      inc(skipped.parseFailed, path.extname(file));
      if (isVue) {
        skipped.vue.parseFailed++;
        if (ts) skipped.vue.langTsParseFailed++;
        try {
          const as = parseCode(code, `${file}.ts`);
          for (const i of DETECT.vue(as, { sourceCode: code, filePath: file, ast: as, framework: 'vue' })) lostInVue.push(slim(rel, i));
        } catch { /* still not parseable */ }
      }
      continue;
    }
    for (const f of frameworks) {
      for (const i of DETECT[f](ast, { sourceCode: code, filePath: file, ast, framework: f })) findings[f].push(slim(rel, i));
    }
  }
  return { files: files.length, skipped, findings, lostInVue };
}

// ------------------------------------------------------------ expected ----

const scan = JSON.parse(fs.readFileSync(path.join(STUDY, 'results', 'scan-2026-02-15T21-28-19-270Z.json'), 'utf8')).results;
const expected = rows.map((r) => {
  const s = scan[Number(r.index) - 1];
  return { index: r.index, framework: r.framework, files: s.filesScanned, findings: s.issues.map((i) => slim(i.filePath.slice(s.repoName.length + 1), i)) };
});
const key = (f) => `${f.file}:${f.line}:${f.type}:${f.setup}`;

function compare(e, got) {
  const want = new Map();
  for (const f of e.findings) want.set(key(f), (want.get(key(f)) || 0) + 1);
  const extra = [];
  for (const f of got.findings[e.framework]) {
    const k = key(f);
    if (want.get(k)) want.set(k, want.get(k) - 1); else extra.push(k);
  }
  const missing = [...want].flatMap(([k, n]) => Array(n).fill(k));
  return {
    index: e.index, framework: e.framework, expected: e.findings.length, got: got.findings[e.framework].length,
    filesExpected: e.files, files: got.files, missing: missing.length, extra: extra.length,
    exact: !missing.length && !extra.length && e.files === got.files,
    sample: { missing: missing.slice(0, 10), extra: extra.slice(0, 10) },
  };
}

// ------------------------------------------------------------- checkout ----

function checkout(commit) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, 'init', '-q');
  sh(dir, 'config', 'core.autocrlf', 'true');
  sh(dir, 'config', 'core.symlinks', 'false');
  sh(dir, 'remote', 'add', 'origin', from);
  // LFS pointers are enough; no source file in the corpus should be one.
  sh(dir, 'config', 'filter.lfs.smudge', '');
  sh(dir, 'config', 'filter.lfs.required', 'false');
  sh(dir, 'fetch', '-q', '--depth', '1', '--no-tags', 'origin', commit);
  sh(dir, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
}

/** The candidate, then the other commits inside the clone window, then older ones. */
function commitsToTry() {
  const extra = Number(pin.in_window || 0) + NEIGHBOURS;
  if (!extra || !fs.existsSync(bare)) return [candidate];
  return sh(bare, 'rev-list', '--first-parent', '-n', String(extra + 1), candidate).split('\n');
}

// ---------------------------------------------------------- core-engine ----

function runNew() {
  const ce = require(process.env.CORE_ENGINE);
  const registry = new ce.RuleRegistry();
  registry.registerAll(ce.memoryRules);
  const report = ce.analyzeDirectory({ targetPath: dir }, registry);
  return {
    files: report.summary.filesScanned,
    findings: report.issues.map((i) => ({ rule: i.rule, file: i.file.replace(/\\/g, '/'), line: i.line, title: i.title })),
  };
}

function keepTree(commit) {
  const dest = path.join(process.env.KEEP, index);
  fs.rmSync(dest, { recursive: true, force: true });
  const wanted = /\.([cm]?[jt]sx?|vue|html)$|(^|\/)package\.json$/i;
  fs.cpSync(dir, dest, { recursive: true, filter: (src) => {
    if (path.basename(src) === '.git' || path.basename(src) === 'node_modules') return false;
    const s = fs.lstatSync(src);
    return s.isDirectory() || (wanted.test(src) && s.size < 2_000_000);
  } });
  fs.writeFileSync(path.join(dest, '.commit'), `${commit}\n`);
}

// ----------------------------------------------------------------- main ----

const started = Date.now();
const frameworks = [...new Set(rows.map((r) => r.framework))];
const result = { index, repo: pin.repo, url: pin.url, from: copy ? from : undefined, framework: frameworkOf(index), rows: rows.map((r) => r.index), candidate, attempts: [] };
try {
  let best = null;
  for (const commit of commitsToTry()) {
    checkout(commit);
    const got = runOld(frameworks);
    const cmp = expected.map((e) => compare(e, got));
    const off = cmp.reduce((a, c) => a + c.missing + c.extra + Math.abs(c.files - c.filesExpected), 0);
    result.attempts.push({ commit, off, rows: cmp });
    if (!best || off < best.off) best = { commit, off, got };
    if (!off) break;
  }
  if (best.commit !== result.attempts.at(-1).commit) checkout(best.commit);
  result.commit = best.commit;
  result.reproduced = best.off === 0;
  result.pinned = result.reproduced && expected.some((e) => e.findings.length);
  result.empty = result.reproduced && !result.pinned;
  result.old = best.got;
  result.new = runNew();
  if (process.env.KEEP) keepTree(best.commit);
} catch (e) {
  result.error = [e.message, e.stderr && String(e.stderr).trim()].filter(Boolean).join(' | ').slice(0, 500);
}
result.seconds = Math.round((Date.now() - started) / 1000);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(RAW, { recursive: true });
fs.writeFileSync(rawFile({ index, url: pin.url }), JSON.stringify(result));

const last = result.attempts.find((a) => a.commit === result.commit);
const status = result.error ? `ERROR ${result.error.split('\n')[0]}`
  : result.pinned ? `pinned${result.attempts.length > 1 ? ` (try ${result.attempts.length})` : ''}`
  : result.empty ? 'empty'
  : `NOT reproduced: ${last.rows.map((r) => `${r.framework} files ${r.files}/${r.filesExpected} missing ${r.missing} extra ${r.extra}`).join('; ')}`;
console.log([index, pin.repo, status, result.new ? `core-engine ${result.new.findings.length}` : '', `${result.seconds}s`].join('\t'));
