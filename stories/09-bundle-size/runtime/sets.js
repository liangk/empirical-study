#!/usr/bin/env node
/**
 * The sizes in core-engine's bundle-model.ts that import-forms.js does not give: every react-icons set,
 * Material UI 4's icons, and how much of validator and crypto-js several functions take.
 * esbuild only. TOOLS and LIBS as in import-forms.js. Writes results/sets.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sizes } = require('./bundle');
const LIBS = path.resolve(process.env.LIBS);
const dirOf = (name, ...packages) => {
  const dir = path.join(LIBS, `sets-${name}`);
  if (!fs.existsSync(path.join(dir, 'node_modules'))) {
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
    execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts', '--before=2026-04-06', ...packages], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  return dir;
};
const gzip = async (code, dir) => (await sizes(code, dir, ['esbuild'])).esbuild;
(async () => {
  const out = { react_icons: {} };
  const icons = dirOf('react-icons', 'react-icons', 'react');
  for (const set of fs.readdirSync(path.join(icons, 'node_modules/react-icons')).filter((d) => /^[a-z0-9]+$/.test(d) && d !== 'lib' && fs.existsSync(path.join(icons, 'node_modules/react-icons', d, 'index.mjs')))) out.react_icons[set] = (await gzip(`import * as X from 'react-icons/${set}'; export const a = (n) => X[n];`, icons)).gzip;
  const mui = dirOf('mui4', '@material-ui/icons@4', '@material-ui/core@4', 'react@17', 'react-dom@17');
  out.material_ui_icons_4 = { all: await gzip("import * as X from '@material-ui/icons'; export const a = (n) => X[n];", mui), one: await gzip("import { Home } from '@material-ui/icons'; export const a = Home;", mui) };
  const v = dirOf('validator', 'validator');
  const names = fs.readdirSync(path.join(v, 'node_modules/validator/es/lib')).filter((f) => /^is[A-Z]\w*\.js$/.test(f)).map((f) => f.slice(0, -3));
  const pick = (list) => list.map((f) => `export { default as ${f} } from 'validator/es/lib/${f}';`).join('\n');
  out.validator = { all: await gzip("import v from 'validator'; export const a = v;", v), common_5: await gzip(pick(['isEmail', 'isURL', 'isUUID', 'isIP', 'isFQDN']), v), functions: names.length };
  for (const n of [20, 40, 60]) out.validator[`first_${n}`] = await gzip(pick(names.slice(0, n)), v);
  const c = dirOf('crypto-js', 'crypto-js');
  out.crypto_js = { all: await gzip("import c from 'crypto-js'; export const a = c;", c) };
  const parts = ['aes', 'sha256', 'enc-utf8', 'md5', 'hmac-sha256', 'enc-base64', 'sha512', 'sha1', 'pbkdf2', 'tripledes'];
  for (const n of [2, 4, 6, 8, 10]) out.crypto_js[`first_${n}`] = await gzip(parts.slice(0, n).map((p, i) => `import p${i} from 'crypto-js/${p}'; export { p${i} };`).join('\n'), c);
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'sets.json'), `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify(out));
})();
