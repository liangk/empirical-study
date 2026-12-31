#!/usr/bin/env node
/**
 * Ten files each import one function of lodash. What does the bundle weigh as they are changed to
 * lodash/x one after the other?
 *
 * TOOLS and LIBS as in import-forms.js. Writes results/last-import.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sizes } = require('./bundle');
const FUNCTIONS = ['debounce', 'throttle', 'isEqual', 'cloneDeep', 'get', 'uniq', 'groupBy', 'sortBy', 'omit', 'pick'];
const dir = path.join(path.resolve(process.env.LIBS), 'last-import');
if (!fs.existsSync(path.join(dir, 'node_modules'))) {
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', '--ignore-scripts', '--before=2026-04-06', 'lodash', 'lodash-es'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
}
const file = (f, how) => (how === 'whole' ? `import { ${f} } from 'lodash'; export { ${f} };`
  : how === 'es' ? `import { ${f} } from 'lodash-es'; export { ${f} };` : `import ${f} from 'lodash/${f}'; export { ${f} };`);
const measure = async (how) => {
  FUNCTIONS.forEach((f, i) => fs.writeFileSync(path.join(dir, `${f}.mjs`), file(f, how(i))));
  const r = await sizes(FUNCTIONS.map((f) => `export { ${f} } from './${f}.mjs';`).join('\n'), dir);
  return Object.fromEntries(Object.entries(r).map(([b, s]) => [b, s.gzip || s.error]));
};
(async () => {
  const out = { versions: Object.fromEntries(['lodash', 'lodash-es'].map((p) => [p, JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', p, 'package.json'))).version])), functions: FUNCTIONS, changed: {}, es: {} };
  for (let n = 0; n <= FUNCTIONS.length; n++) out.changed[n] = await measure((i) => (i >= FUNCTIONS.length - n ? 'path' : 'whole'));
  out.es.all = await measure(() => 'es');
  out.es.allButOne = await measure((i) => (i ? 'es' : 'whole'));
  out.es.withPaths = await measure((i) => (i < 5 ? 'es' : 'path'));
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'last-import.json'), `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify(out, null, 1));
})();
