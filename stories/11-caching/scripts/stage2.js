#!/usr/bin/env node
/**
 * Stage 2: the findings of core-engine's `caching/repeated-query` on one set of repositories.
 *
 *   node scripts/stage2.js tune        the 51 applications of the loops story
 *   node scripts/stage2.js others      the bundle story's other repositories
 *   node scripts/stage2.js study11     Study 11's repositories
 *   node scripts/stage2.js new-apps    the 52 applications of data/new-apps.tsv
 *
 * CORE_ENGINE  the folder with the build to score (dist/). DETECTOR  any file with @babel and glob next to it.
 * APPS, SECOND, WORK, NEWAPPS  the checkouts of the loops story, of the bundle story's second-set.js, of
 * pin-commits.js and of new-apps.js. Writes results/stage2-<set>.json. The rule is called directly, on every
 * file that has an `await` or a `.then(` in it, because a whole scan of Kibana takes an hour.
 */
const fs = require('fs');
const path = require('path');
const { read } = require('./shape');
const { apps } = require('../../10-dom-manipulation/scripts/sets');
const { globSync } = require(require.resolve('glob', { paths: [process.env.DETECTOR] }));
const { cachingRules } = require(path.join(path.resolve(process.env.CORE_ENGINE), 'rules', 'caching-rules.js'));
const set = process.argv[2];
const root = path.resolve(process.env[{ tune: 'APPS', others: 'SECOND', study11: 'WORK', 'new-apps': 'NEWAPPS' }[set]]);
const table = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
const members = {
  tune: () => apps,
  others: () => new Set(fs.readdirSync(root).map((d) => d.replace('__', '/').toLowerCase()).filter((r) => !apps.has(r))),
  study11: () => new Set(table('11-caching/data/study11-commits.tsv').map((r) => r[0].toLowerCase()).filter((r) => !apps.has(r))),
  'new-apps': () => new Set(table('11-caching/data/new-apps.tsv').filter((r) => r[5] === 'in').map((r) => r[0].toLowerCase())),
}[set]();
const list = []; let repositories = 0;
for (const d of fs.readdirSync(root).sort()) {
  const repo = d.replace('__', '/');
  if (!members.has(repo.toLowerCase()) || !fs.existsSync(path.join(root, d, '.git'))) continue;
  repositories++;
  for (const file of globSync('**/*.{js,jsx,ts,tsx,mjs}', { cwd: path.join(root, d), ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/*.d.ts', '**/coverage/**', '**/.next/**'], nodir: true })) {
    let code; try { code = fs.readFileSync(path.join(root, d, file), 'utf8'); } catch { continue; }
    if (!/\bawait\b|\.then\(/.test(code) || code.length > 1e6) continue;
    let ast; try { ast = read(code); } catch { continue; }
    for (const i of cachingRules[0].detect(file, code, ast)) list.push({ repo, file, first: Number(i.description.match(/^Line (\d+)/)[1]), line: i.line, title: i.title });
  }
}
fs.writeFileSync(path.join(__dirname, '..', 'results', `stage2-${set}.json`), `${JSON.stringify({ set, repositories, findings: list.length, list }, null, 1)}\n`);
console.log(set, repositories, list.length);
