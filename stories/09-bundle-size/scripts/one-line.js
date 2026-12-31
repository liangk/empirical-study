#!/usr/bin/env node
/**
 * For every real whole-library finding: how many files import the whole library, and how many files of the
 * same application already import the parts one by one?
 *
 * APPS, WORK, SECOND as in stage2.js. Writes results/one-line.json. lodash/fp is a library of its own and
 * does not count as a part. Tests, stories and declaration files are left out.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { APPS, WORK, SECOND } = process.env;
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const table = (f) => { const [h, ...l] = read(f).trim().split('\n').map((x) => x.split('\t')); return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i]]))); };
// Where the application's own code is not under the package.json next to the finding.
const FOLDERS = {
  'lightdash/lightdash': ['packages/frontend/src', 'packages/common/src'], 'gitpod-io/gitpod': ['components/dashboard'], 'elastic/eui': ['packages'],
  'commercelayer/commercelayer-react-components': ['packages'], 'mattermost/focalboard': ['webapp/src'], 'RocketChat/Rocket.Chat': ['apps/meteor/client', 'apps/meteor/app'],
  'flagsmith/flagsmith': ['frontend'], 'outline/outline': ['app', 'shared'],
};
const out = [];
for (const [half, dir, results] of [['tune', APPS, ['stage2-tune-v2', 'stage2-tune']], ['held-out', WORK, ['stage2-held-out']], ['second', SECOND, ['stage2-second-v2']]]) {
  const findings = results.flatMap((r) => JSON.parse(read(`results/${r}.json`)).list);
  for (const row of table(`eval/stage2-${half}.tsv`)) {
    if (row.label !== 'tp' || row.rule.endsWith('icon-set-by-name')) continue;
    const checkout = path.join(dir, row.repo.replace('/', '__'));
    let near = path.dirname(row.file);
    while (near !== '.' && !fs.existsSync(path.join(checkout, near, 'package.json'))) near = path.dirname(near);
    const folders = FOLDERS[row.repo] || [near];
    const text = findings.find((f) => f.repo === row.repo && f.file === row.file && f.title.includes(row.library)).description;
    const parts = spawnSync('git', ['-C', checkout, 'grep', '-lE', `(from|require\\(|import) ?\\(?['"]${row.library}/`, '--', ...folders], { encoding: 'utf8' }).stdout.split('\n')
      .filter((f) => f && !/test|spec|stories|__mocks__|\.d\.ts/.test(f) && new RegExp(`['"]${row.library}/(?!fp\\b)`).test(fs.readFileSync(path.join(checkout, f), 'utf8')));
    out.push({ repo: row.repo, library: row.library, saving: +row.saving_bytes, whole: text.startsWith('One ') ? 1 : parseInt(text, 10), parts: parts.length });
  }
}
const summary = { findings: out.length, inOneFile: out.filter((x) => x.whole === 1).length, partsElsewhere: out.filter((x) => x.parts).length, both: out.filter((x) => x.whole === 1 && x.parts).length };
fs.writeFileSync(path.join(root, 'results/one-line.json'), `${JSON.stringify({ ...summary, list: out }, null, 1)}\n`);
console.log(summary);
