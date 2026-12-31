#!/usr/bin/env node
/**
 * Stage 2: the DOM findings of a core-engine build on one set of repositories.
 *
 *   node scripts/stage2.js tune       the 51 applications, and half of Study 08's repositories
 *   node scripts/stage2.js held-out   the other half of Study 08's repositories
 *   node scripts/stage2.js others     the bundle story's 969 other repositories, held out too
 *
 * CORE_ENGINE  the build to score. APPS, WORK, SECOND  the checkouts of the loops story, of
 * pin-commits.js, and of the bundle story's second-set.js. Writes results/stage2-<set>.json.
 */
const fs = require('fs');
const path = require('path');
const { apps, study08 } = require('./sets');
const { APPS, WORK, SECOND, CORE_ENGINE } = process.env;
const { RuleRegistry, analyzeDirectory, getAllRules } = require(path.resolve(CORE_ENGINE));
const set = process.argv[2];
const ours = fs.readFileSync(path.join(__dirname, '../data/study08-commits.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')[0]);
const known = new Set([...ours.map((r) => r.toLowerCase()), ...apps]);
const folders = {
  tune: () => [...[...apps].map((r) => [r, APPS]), ...ours.filter((r) => study08(r) === 'tune' && !apps.has(r.toLowerCase())).map((r) => [r, WORK])],
  'held-out': () => ours.filter((r) => study08(r) === 'held-out').map((r) => [r, WORK]),
  others: () => {
    const [h, ...l] = fs.readFileSync(path.join(__dirname, '../../09-bundle-size/data/second-commits.tsv'), 'utf8').trim().split('\n').map((x) => x.split('\t'));
    const at = (c) => h.indexOf(c); const seen = new Set();
    return l.filter((r) => r[at('status')] === 'in' && r[at('repo')] !== 'novu-co/novu' && !known.has(r[at('repo')].toLowerCase()) && !seen.has(r[at('commit')]) && seen.add(r[at('commit')])).map((r) => [r[at('repo')], SECOND]);
  },
}[set]();
const registry = new RuleRegistry();
registry.registerAll(getAllRules().filter((r) => r.category === 'dom'));
const list = []; let missing = 0;
for (const [repo, root] of folders) {
  const names = fs.readdirSync(root); const d = names.find((n) => n.toLowerCase() === repo.replace('/', '__').toLowerCase());
  if (!d) { missing++; continue; }
  const dir = path.join(root, d);
  for (const i of analyzeDirectory({ targetPath: dir, categories: ['dom'] }, registry).issues) list.push({ repo, file: path.isAbsolute(i.file) ? path.relative(dir, i.file) : i.file, line: i.line, rule: i.rule, title: i.title, snippet: i.snippet });
}
const out = { set, repositories: folders.length - missing, missing, findings: list.length, list };
fs.writeFileSync(path.join(__dirname, '..', 'results', `stage2-${set}.json`), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({ ...out, list: undefined }));
