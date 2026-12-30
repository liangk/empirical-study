/**
 * Stage 2: the loop findings of a core-engine build on one half of the corpus.
 *
 *   node scripts/stage2.js tune       26 applications and Study 04's 20 repositories
 *   node scripts/stage2.js held-out   25 applications, scored once
 *
 * CORE_ENGINE  the build to score (packages/core-engine/dist/index.js)
 * APPS, STUDY04_CLONES  as in the other scripts
 *
 * Writes results/stage2-<half>.json: a count per repository, and every finding of the two
 * rules that ask for evidence of size. The five rules that report a loop's shape are counted,
 * not listed.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { APPS, STUDY04_CLONES, CORE_ENGINE } = process.env;
const { RuleRegistry, analyzeDirectory, getAllRules } = require(path.resolve(CORE_ENGINE));

const root = path.join(__dirname, '..');
const half = process.argv[2];
if (!['tune', 'held-out'].includes(half)) throw new Error('tune or held-out');
const table = (f) => {
  const [head, ...rows] = fs.readFileSync(path.join(root, 'data', f), 'utf8').trim().split('\n').map((l) => l.split('\t'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const apps = table('apps-corpus.tsv').filter((r) => r.outcome === 'in' && r.half === half).map((r) => ({ repo: r.repo, corpus: 'apps', dir: APPS }));
const repos = half === 'tune' ? [...table('study04-commits.tsv').map((r) => ({ repo: r.repo, corpus: 'study04', dir: STUDY04_CLONES })), ...apps] : apps;

const registry = new RuleRegistry();
registry.registerAll(getAllRules());
const loop = registry.getByCategory('loop');
const shapes = new Set(loop.filter((r) => r.experimental === 'by-id').map((r) => r.id));

const findings = [], perRepo = [];
for (const { repo, corpus, dir } of repos) {
  const targetPath = path.join(dir, repo.replace('/', '__'));
  const { issues, summary } = analyzeDirectory({ targetPath, rules: loop.map((r) => r.id) }, registry);
  const byRule = {};
  for (const i of issues) byRule[i.rule] = (byRule[i.rule] || 0) + 1;
  const mine = issues.filter((i) => !shapes.has(i.rule)).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  for (const i of mine) findings.push({ repo, corpus, file: i.file, line: i.line, rule: i.rule, severity: i.severity, title: i.title });
  perRepo.push({ repo, corpus, files: summary.filesScanned ?? null, evidence: mine.length, shape: issues.length - mine.length, byRule });
  console.error(repo, mine.length, issues.length - mine.length);
}
const src = path.join(path.dirname(path.resolve(CORE_ENGINE)), 'rules');
const hash = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(src, f))).digest('hex');
const sum = (l, k) => l.reduce((n, r) => n + r[k], 0);
const out = {
  half, repositories: repos.length,
  rules: { 'loop-model.js': hash('loop-model.js'), 'loop-rules.js': hash('loop-rules.js') },
  evidence: findings.length, shape: sum(perRepo, 'shape'),
  repositoriesWithEvidence: perRepo.filter((r) => r.evidence).length,
  perRepo, findings,
};
fs.writeFileSync(path.join(root, 'results', `stage2-${half}.json`), JSON.stringify(out, null, 1) + '\n');
console.log({ half, evidence: out.evidence, shape: out.shape, repositories: out.repositoriesWithEvidence });
