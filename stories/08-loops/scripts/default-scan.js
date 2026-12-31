/**
 * What a default scan of the 51 applications is made of: findings per category, and the score.
 * Counts only, nothing is labelled. The npm READMEs of code-evolution-lab quote it.
 *
 *   CORE_ENGINE  packages/core-engine/dist/index.js
 *   APPS         the checkouts from build-apps.js
 *   RAW          a folder for one result per application; those already there are not run again
 *   OUT          where to write, if not results/default-scan.json: later stories scan again with new rules
 *   UNCHECKED    the categories to count as `notChecked`, if not bundle,dom,caching. Empty: none left
 *
 * Each application gets its own process and 10 minutes. One that does not finish is named in
 * the result and left out of the counts.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { APPS, CORE_ENGINE, RAW } = process.env;
const UNCHECKED = new Set((process.env.UNCHECKED ?? 'bundle,dom,caching').split(','));
const engine = path.resolve(CORE_ENGINE);

if (process.argv[2] === 'one') {
  const { RuleRegistry, analyzeDirectory, getAllRules } = require(engine);
  const registry = new RuleRegistry();
  registry.registerAll(getAllRules());
  const { issues, summary } = analyzeDirectory({ targetPath: process.argv[3] }, registry);
  const rules = {};
  for (const i of issues) rules[i.rule] = (rules[i.rule] || 0) + 1;
  fs.writeFileSync(process.argv[4], JSON.stringify({ files: summary.filesScanned, score: summary.confidenceScore, rules }));
  process.exit(0);
}

const root = path.join(__dirname, '..');
const [head, ...rows] = fs.readFileSync(path.join(root, 'data/apps-corpus.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t'));
const repos = rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))).filter((r) => r.outcome === 'in').map((r) => r.repo);
fs.mkdirSync(RAW, { recursive: true });

const applications = [], notFinished = [];
for (const repo of repos) {
  const out = path.join(RAW, `${repo.replace('/', '__')}.json`);
  if (!fs.existsSync(out)) {
    spawnSync(process.execPath, ['--max-old-space-size=8000', __filename, 'one', path.join(APPS, repo.replace('/', '__')), out], { timeout: 600000, stdio: 'inherit' });
  }
  if (!fs.existsSync(out)) { notFinished.push(repo); continue; }
  applications.push({ repo, ...JSON.parse(fs.readFileSync(out, 'utf8')) });
}

const byRule = {}, byCategory = {};
for (const a of applications) for (const [rule, n] of Object.entries(a.rules)) {
  byRule[rule] = (byRule[rule] || 0) + n;
  byCategory[rule.split('/')[0]] = (byCategory[rule.split('/')[0]] || 0) + n;
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
const findings = Object.values(byRule).reduce((a, b) => a + b, 0);
const notChecked = [...UNCHECKED].reduce((n, c) => n + (byCategory[c] || 0), 0);
// Kibana alone has a third of the findings, so the share of the middle application as well.
const shares = applications.map((a) => {
  const all = Object.values(a.rules).reduce((x, y) => x + y, 0);
  return all ? (100 * Object.entries(a.rules).reduce((n, [r, k]) => n + (UNCHECKED.has(r.split('/')[0]) ? k : 0), 0)) / all : 0;
}).sort((a, b) => a - b);
const scores = applications.map((a) => a.score).sort((a, b) => a - b);
const out = {
  applications: applications.length, notFinished,
  files: applications.reduce((n, a) => n + a.files, 0), findings,
  notChecked, notCheckedPercent: Math.round((1000 * notChecked) / findings) / 10,
  notCheckedPercentMedian: Math.round(10 * shares[Math.floor(shares.length / 2)]) / 10,
  score: { lowest: scores[0], median: scores[Math.floor(scores.length / 2)], highest: scores[scores.length - 1] },
  byCategory: sorted(byCategory), byRule: sorted(byRule),
  perApplication: applications,
};
fs.writeFileSync(process.env.OUT || path.join(root, 'results/default-scan.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log({ ...out, byRule: undefined, perApplication: undefined });
