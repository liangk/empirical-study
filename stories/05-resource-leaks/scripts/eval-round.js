#!/usr/bin/env node
/**
 * Stage 2: rescan the kept trees with a core-engine build and score the
 * resource rules against the labels.
 *
 * Usage:
 *   KEEP=<dir> CORE_ENGINE=<dist/index.js> node scripts/eval-round.js <name> [--parallel N]
 *
 * Runs the three resource/* rules only (the two memory/* rules are measured,
 * not changed, in this story). Writes results/rounds/<name>.json with every
 * finding, and prints, against round 0 (results/round0.json):
 *
 *   - findings by rule, and how many of round 0's are gone or new;
 *   - every labelled location (eval/labels.tsv, eval/to-label.json) whose
 *     call is a resource rule's: still reported or not, by label. A round is
 *     acceptable only if every `tp` is still reported.
 *
 * ONLY=<regex> limits the scan to matching repositories; its output is not a
 * round.
 */
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const USABLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8'))
  .filter((e) => !process.env.ONLY || new RegExp(process.env.ONLY).test(e.repo));
const RESOURCE = ['resource/unclosed-connection', 'resource/unclosed-stream', 'resource/unclosed-file-handle'];
const slugOf = (repo) => repo.replace(/\//g, '__');

function scanShard(shard, of) {
  const ce = require(process.env.CORE_ENGINE);
  const registry = new ce.RuleRegistry();
  registry.registerAll(ce.resourceRules);
  const out = {};
  USABLE.forEach((e, i) => {
    if (i % of !== shard) return;
    const dir = path.join(process.env.KEEP, slugOf(e.repo));
    // The resource rules are experimental from Stage 2 item 5: off unless asked for.
    const report = ce.analyzeDirectory({ targetPath: dir, includeExperimental: true }, registry);
    out[e.repo] = {
      files: report.summary.filesScanned,
      findings: report.issues.map((x) => ({ rule: x.rule, file: x.file.replace(/\\/g, '/'), line: x.line, severity: x.severity, title: x.title })),
    };
  });
  return out;
}

if (process.argv[2] === '--child') {
  process.send(scanShard(Number(process.argv[3]), Number(process.argv[4])));
} else {
  const name = process.argv[2];
  if (!name || !process.env.KEEP || !process.env.CORE_ENGINE) { console.error('usage: KEEP=.. CORE_ENGINE=.. eval-round.js <name> [--parallel N]'); process.exit(2); }
  const pi = process.argv.indexOf('--parallel');
  const n = pi > 0 ? Number(process.argv[pi + 1]) : 1;
  const parts = [];
  let done = 0;
  for (let s = 0; s < n; s++) {
    const child = fork(__filename, ['--child', s, n], { execArgv: ['--max-old-space-size=3072'] });
    child.on('message', (m) => parts.push(m));
    child.on('exit', () => { if (++done === n) finish(name, Object.assign({}, ...parts)); });
  }
}

function finish(name, repos) {
  const outDir = path.join(ROOT, 'results', 'rounds');
  fs.mkdirSync(outDir, { recursive: true });
  if (!process.env.ONLY) fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify({ engine: process.env.CORE_ENGINE, scannedAt: new Date().toISOString(), repos }));

  const round0 = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'round0.json'), 'utf8')).repos;
  const keys = (list) => list.filter((x) => RESOURCE.includes(x.rule)).map((x) => `${x.rule}|${x.file}|${x.line}`);
  const byRule = {};
  for (const r of RESOURCE) byRule[r] = { round0: 0, now: 0, gone: 0, added: 0 };
  for (const [repo, r] of Object.entries(repos)) {
    const before = keys(round0[repo]?.findings || []);
    const after = keys(r.findings);
    const count = (arr) => { const m = new Map(); for (const k of arr) m.set(k, (m.get(k) || 0) + 1); return m; };
    const b = count(before), a = count(after);
    for (const k of before) byRule[k.split('|')[0]].round0++;
    for (const k of after) byRule[k.split('|')[0]].now++;
    for (const [k, v] of b) byRule[k.split('|')[0]].gone += Math.max(0, v - (a.get(k) || 0));
    for (const [k, v] of a) byRule[k.split('|')[0]].added += Math.max(0, v - (b.get(k) || 0));
  }

  // Labelled locations, by the call each was sampled for.
  const CALL_RULE = {
    'connect / createConnection / createPool / getConnection': 'resource/unclosed-connection',
    'createReadStream / createWriteStream': 'resource/unclosed-stream',
    'open / openSync': 'resource/unclosed-file-handle',
  };
  const labels = new Map(fs.readFileSync(path.join(ROOT, 'eval', 'labels.tsv'), 'utf8').trim().split(/\r?\n/).slice(1)
    .map((l) => l.split('\t')).map(([id, label]) => [id, label]));
  const locs = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'to-label.json'), 'utf8')).filter((l) => CALL_RULE[l.call]);
  const at = (list, rule, file, line) => list.some((x) => x.rule === rule && x.file === file && x.line === line);
  const table = {};
  const lostTp = [];
  for (const l of locs) {
    if (!repos[l.repo]) continue;
    const rule = CALL_RULE[l.call];
    const label = labels.get(l.id);
    const was = at(round0[l.repo].findings, rule, l.file, l.line);
    const is = at(repos[l.repo].findings, rule, l.file, l.line);
    const t = (table[label] ||= { labelled: 0, round0: 0, now: 0 });
    t.labelled++; if (was) t.round0++; if (is) t.now++;
    if (label === 'tp' && was && !is) lostTp.push(l.id);
  }

  const total = Object.values(byRule).reduce((a, r) => ({ round0: a.round0 + r.round0, now: a.now + r.now }), { round0: 0, now: 0 });
  console.log(`${name}: ${Object.keys(repos).length} repositories`);
  for (const [r, v] of Object.entries(byRule)) console.log(`  ${r.padEnd(32)} round 0 ${v.round0}  now ${v.now}  (gone ${v.gone}, new ${v.added})`);
  console.log(`  ${'total'.padEnd(32)} round 0 ${total.round0}  now ${total.now}`);
  console.log('labelled locations (resource calls): reported in round 0 -> now');
  for (const [label, t] of Object.entries(table).sort()) console.log(`  ${label.padEnd(16)} ${t.round0} -> ${t.now}  (of ${t.labelled} labelled)`);
  console.log(lostTp.length ? `LOST tp: ${lostTp.join(', ')}` : 'every tp still reported');
  if (!process.env.ONLY) fs.writeFileSync(path.join(outDir, `${name}.summary.json`), JSON.stringify({ byRule, labels: table, lostTp }, null, 2));
}
