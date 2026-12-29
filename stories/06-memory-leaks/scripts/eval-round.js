#!/usr/bin/env node
/**
 * Stage 2: rescan the kept trees with a core-engine build and score the
 * memory rules against the labels.
 *
 * Usage:
 *   KEEP=<dir> CORE_ENGINE=<dist/index.js> node scripts/eval-round.js <name> [--parallel N]
 *
 * Runs the six memory/* rules only. Writes results/rounds/<name>.json (every
 * finding) and <name>.summary.json, and prints findings by rule and, for the 440
 * labelled locations, how many of each label are reported. A tp in a .vue file
 * cannot be found: core-engine does not read them (decided 2026-12-29).
 *
 * FAST=1 parses only files that mention a call the rules look for. Same findings,
 * less time; the file count is then not the scan's.
 */
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT, tsv, rawFile } = require('./lib');

const TREES = tsv('study03-commits.tsv').filter((p) => fs.existsSync(rawFile(p)) && fs.existsSync(path.join(process.env.KEEP || '', p.index)));
const slim = (i) => ({ rule: i.rule, file: i.file.replace(/\\/g, '/'), line: i.line, severity: i.severity, title: i.title });
const MENTIONS = /addEventListener|setInterval|setTimeout|subscribe|Observer\b|onMounted/;
const SKIP = new Set(['node_modules', '.git', 'dist', '.next', '.nuxt', 'build', 'coverage', '__pycache__', '__tests__', '__mocks__', 'e2e', '.turbo', 'test', 'tests', 'fixtures', '__fixtures__', 'cypress', 'integration-tests']);
function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) files(f, out);
    else if (/\.(js|ts|jsx|tsx|mjs)$/.test(e.name) && !/\.(test|spec|e2e)\.[cm]?[jt]sx?$/.test(e.name)) out.push(f);
  }
  return out;
}

function scanShard(shard, of) {
  const ce = require(process.env.CORE_ENGINE);
  const registry = new ce.RuleRegistry();
  registry.registerAll(ce.memoryRules);
  const out = {};
  TREES.forEach((p, i) => {
    if (i % of !== shard) return;
    const dir = path.join(process.env.KEEP, p.index);
    if (process.env.FAST) {
      const list = files(dir).filter((f) => MENTIONS.test(fs.readFileSync(f, 'utf8')));
      out[p.index] = { files: list.length, findings: list.flatMap((f) => ce.analyzeFile(f, dir, ce.memoryRules)).map(slim) };
    } else {
      const report = ce.analyzeDirectory({ targetPath: dir, includeExperimental: true }, registry);
      out[p.index] = { files: report.summary.filesScanned, findings: report.issues.map(slim) };
    }
  });
  return out;
}

if (process.argv[2] === '--child') {
  process.send(scanShard(Number(process.argv[3]), Number(process.argv[4])), () => process.exit(0));
} else {
  const name = process.argv[2];
  if (!name || !process.env.KEEP || !process.env.CORE_ENGINE) { console.error('usage: KEEP=.. CORE_ENGINE=.. eval-round.js <name> [--parallel N]'); process.exit(2); }
  const pi = process.argv.indexOf('--parallel');
  const n = pi > 0 ? Number(process.argv[pi + 1]) : 1;
  const parts = [];
  let done = 0;
  for (let s = 0; s < n; s++) {
    const child = fork(__filename, ['--child', s, n], { execArgv: ['--max-old-space-size=3000'] });
    child.on('message', (m) => parts.push(m));
    child.on('exit', (code) => { if (code) { console.error('a shard failed'); process.exit(1); } if (++done === n) finish(name, Object.assign({}, ...parts)); });
  }
}

function finish(name, repos) {
  const outDir = path.join(ROOT, 'results', 'rounds');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify({ fast: !!process.env.FAST, repos }));
  const byRule = {};
  for (const r of Object.values(repos)) for (const f of r.findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
  const total = Object.values(byRule).reduce((a, b) => a + b, 0);
  const at = new Set(Object.entries(repos).flatMap(([i, r]) => r.findings.map((f) => `${i}|${f.file}|${f.line}`)));
  const items = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).map((x) => [x.id, x]));
  const labels = {};
  const tp = { reported: [], notReported: [], vueFile: [] };
  for (const l of fs.readFileSync(path.join(ROOT, 'eval', 'labels.tsv'), 'utf8').trim().split('\n').slice(1)) {
    const c = l.split('\t'); const x = items.get(c[0]);
    const is = at.has(`${x.index}|${x.file}|${x.line}`);
    const t = (labels[c[4]] ||= { labelled: 0, reported: 0 });
    t.labelled++; if (is) t.reported++;
    if (c[4] === 'tp') (is ? tp.reported : x.file.endsWith('.vue') ? tp.vueFile : tp.notReported).push(c[0]);
  }
  const summary = { round: name, repositories: Object.keys(repos).length, files: Object.values(repos).reduce((a, r) => a + r.files, 0), total, byRule, labels, tp };
  fs.writeFileSync(path.join(outDir, `${name}.summary.json`), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ ...summary, labels: undefined }, null, 1)); console.table(labels);
}
