/**
 * Stage 2: the bundle findings of a core-engine build on one half of the corpus.
 *
 *   node scripts/stage2.js tune       the 51 applications of the loops story
 *   node scripts/stage2.js held-out   Study 07's other repositories. Scored once with the first version
 *                                     of the rules; since then part of the tuning half
 *   node scripts/stage2.js second     the repositories of stories 03 to 07 that are in neither
 *
 * CORE_ENGINE  the build to score (packages/core-engine/dist/index.js)
 * APPS, WORK, SECOND   the checkouts of the loops story, pin-commits.js and second-set.js
 * Writes results/stage2-<half>[-<name>].json; a second argument names the version of the rules.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { APPS, WORK, SECOND, CORE_ENGINE } = process.env;
const { RuleRegistry, analyzeDirectory, getAllRules } = require(path.resolve(CORE_ENGINE));
const root = path.join(__dirname, '..');
const half = process.argv[2];
const version = process.argv[3] ? `-${process.argv[3]}` : '';
if (!['tune', 'held-out', 'second'].includes(half)) throw new Error('tune, held-out or second');
const table = (f) => { const [h, ...l] = fs.readFileSync(f, 'utf8').trim().split('\n').map((x) => x.split('\t')); return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i]]))); };
const apps = table(path.join(root, '../08-loops/data/apps-corpus.tsv')).filter((r) => r.outcome === 'in').map((r) => r.repo);
const known = new Set(apps.map((r) => r.toLowerCase()));
const seen = new Set();   // two names of one repository, such as ngx-formly/ngx-formly, have the same commit
const others = table(path.join(root, 'data/study07-commits.tsv')).filter((r) => r.commit && !known.has(r.repo.toLowerCase()) && !seen.has(r.commit) && seen.add(r.commit)).map((r) => r.repo);
const second = () => table(path.join(root, 'data/second-commits.tsv')).filter((r) => r.status === 'in' && !seen.has(r.commit) && seen.add(r.commit)).map((r) => r.repo);
const [repos, dir] = half === 'tune' ? [apps, APPS] : half === 'held-out' ? [others, WORK] : [second(), SECOND];

const registry = new RuleRegistry();
registry.registerAll(getAllRules());
const findings = [], perRepo = [];
for (const repo of repos) {
  const { issues, summary } = analyzeDirectory({ targetPath: path.join(dir, repo.replace('/', '__')), categories: ['bundle'], includeExperimental: true }, registry);
  for (const i of issues) findings.push({ repo, rule: i.rule, severity: i.severity, file: i.file, line: i.line, title: i.title, description: i.description });
  perRepo.push({ repo, files: summary.filesScanned, findings: issues.length });
  if (issues.length) console.error(repo, issues.length);
}
const rules = path.join(path.dirname(path.resolve(CORE_ENGINE)), 'rules');
const hash = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(rules, f))).digest('hex');
const count = (k) => findings.reduce((a, f) => { a[f[k]] = (a[f[k]] || 0) + 1; return a; }, {});
const out = { half, repositories: repos.length, files: perRepo.reduce((n, r) => n + r.files, 0), rules: { 'bundle-model.js': hash('bundle-model.js'), 'bundle-rules.js': hash('bundle-rules.js') }, findings: findings.length, repositoriesWithFindings: perRepo.filter((r) => r.findings).length, byRule: count('rule'), byTitle: count('title'), list: findings };
fs.writeFileSync(path.join(root, 'results', `stage2-${half}${version}.json`), JSON.stringify(out, null, 1) + '\n');
console.log({ ...out, list: undefined });
