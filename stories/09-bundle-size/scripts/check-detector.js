#!/usr/bin/env node
/**
 * Step 0: run Study 07's detector and core-engine's bundle rules, both unchanged, on small examples.
 * `ships` means the import brings a library's unused code into a browser bundle and a smaller import
 * of the same library exists (measured in results/import-forms.json). `fine` means it does not.
 *
 * Usage: DETECTOR=<compiled bundle-bloat-detector.js> CORE_ENGINE=<core-engine dist/index.js> \
 *        node scripts/check-detector.js [name]
 * Writes results/detector-check.json, or detector-check-<name>.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectBloat } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

const APP = { private: true, dependencies: { react: '19', 'react-dom': '19' }, devDependencies: { vite: '7' } };
const SERVER = { private: true, dependencies: { express: '5' } };
const EXAMPLES = [
  ['import _ from lodash, two functions used (BM-01)', 'ships', `import _ from 'lodash';\nexport const a = _.debounce(f, 300), b = _.throttle(f, 300);`],
  ['import { debounce } from lodash', 'ships', `import { debounce } from 'lodash';\nexport const a = debounce(f, 300);`],
  ['const _ = require(lodash)', 'ships', `const _ = require('lodash');\nmodule.exports = _.debounce(f, 300);`],
  ['import _ from lodash-es, one function used', 'ships', `import _ from 'lodash-es';\nexport const a = _.debounce(f, 300);`],
  ['import * as Icons, looked up by name', 'ships', `import * as Icons from 'lucide-react';\nexport const Icon = ({ name }) => { const I = Icons[name]; return <I />; };`],
  ['library.add(fas): every Font Awesome icon', 'ships', `import { library } from '@fortawesome/fontawesome-svg-core';\nimport { fas } from '@fortawesome/free-solid-svg-icons';\nlibrary.add(fas);`],
  ['import hljs from highlight.js, one language used', 'ships', `import hljs from 'highlight.js';\nexport const a = (s) => hljs.highlight(s, { language: 'json' }).value;`],
  ['import CryptoJS, one function used', 'ships', `import CryptoJS from 'crypto-js';\nexport const a = (s) => CryptoJS.SHA256(s).toString();`],
  ['import debounce from lodash/debounce, the fix', 'fine', `import debounce from 'lodash/debounce';\nexport const a = debounce(f, 300);`],
  ['import { debounce } from lodash-es, the fix', 'fine', `import { debounce } from 'lodash-es';\nexport const a = debounce(f, 300);`],
  ['import { Button } from @mui/material (BM-03)', 'fine', `import { Button } from '@mui/material';\nexport const A = () => <Button />;`],
  ['import { Button } from antd (BM-04)', 'fine', `import { Button } from 'antd';\nexport const A = () => <Button />;`],
  ['import * as Fa from react-icons/fa, one icon (BM-05)', 'fine', `import * as Fa from 'react-icons/fa';\nexport const A = () => <Fa.FaHome />;`],
  ['import * as d3 from d3, used by member', 'fine', `import * as d3 from 'd3';\nexport const a = d3.select('#x');`],
  ['import * as yup / date-fns, used by member', 'fine', `import * as dates from 'date-fns';\nexport const a = dates.format(new Date(), 'yyyy');`],
  ['import type { Moment } from moment', 'fine', `import type { Moment } from 'moment';\nexport const a = (m: Moment) => m;`],
  ['import type _ from lodash', 'fine', `import type _ from 'lodash';\nexport const a = (m: _.Dictionary<string>) => m;`],
  ['lodash in an Express server', 'fine', `import _ from 'lodash';\nimport express from 'express';\nexpress().get('/', (q, r) => r.json(_.pick(q.query, 'a')));`, SERVER],
  ['chalk in a command line tool', 'fine', `import chalk from 'chalk';\nconsole.log(chalk.red('no'));`, SERVER],
  ['import { map } from rxjs', 'fine', `import { map } from 'rxjs';\nexport const a = map((x) => x);`],
  ['import { v4 } from uuid', 'fine', `import { v4 } from 'uuid';\nexport const a = v4();`],
  ['import axios: one piece, no smaller entry', 'fine', `import axios from 'axios';\nexport const a = () => axios.get('/x');`],
];

const out = EXAMPLES.map(([name, truth, code, pkg = APP]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));
  const file = path.join(dir, 'src', 'a.tsx');
  fs.writeFileSync(file, code + '\n');
  const study07 = detectBloat(file).map((i) => i.category);
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['bundle'] }, registry);
  fs.rmSync(dir, { recursive: true });
  return { name, truth, code, study07, core_engine: report.issues.map((i) => `${i.rule}:${i.severity}`) };
});
fs.writeFileSync(path.join(__dirname, '..', 'results', `detector-check${process.argv[2] ? `-${process.argv[2]}` : ''}.json`), JSON.stringify(out, null, 1) + '\n');
for (const o of out) console.log([o.truth, o.name, o.study07.join('+') || '-', o.core_engine.join('+') || '-'].join(' | '));
for (const [who, key] of [['Study 07', 'study07'], ['core-engine', 'core_engine']]) {
  const n = (t) => out.filter((o) => o.truth === t), hit = (t) => n(t).filter((o) => o[key].length).length;
  console.log(`${who}: reports ${hit('ships')} of ${n('ships').length} that ship unused code, ${hit('fine')} of ${n('fine').length} that do not`);
}
