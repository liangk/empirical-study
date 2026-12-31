#!/usr/bin/env node
/**
 * Icon sets that are looked up by name with names that are all in the source: Maestro Studio's, Ghost's
 * and Portainer's. What the whole set weighs, and what the icons that are used weigh. esbuild, React left out.
 * Usage: TOOLS=... LIBS=... APPS=<loops story checkouts> WORK=<pin-commits checkouts> SECOND=<second-set checkouts> node runtime/icons.js
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sizes } = require('./bundle');
const { APPS, WORK, SECOND, LIBS } = process.env;
const text = (dir, args) => execFileSync('git', ['grep', '-hoE', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 26 });
const lib = (name, ...packages) => {
  const dir = path.join(path.resolve(LIBS), `icons-${name}`);
  if (!fs.existsSync(path.join(dir, 'node_modules'))) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}'); execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts', ...packages], { cwd: dir }); }
  return dir;
};
(async () => {
  const out = {};
  const measure = async (name, dir, source, used) => {
    const has = new Set(Object.keys(await import(require.resolve(source, { paths: [dir] }))));
    const names = [...used].filter((n) => has.has(n)).sort();
    const all = (await sizes(`import * as X from '${source}'; export const a = (n) => X[n];`, dir, ['esbuild'])).esbuild.gzip;
    const some = (await sizes(`export { ${names.join(', ')} } from '${source}';`, dir, ['esbuild'])).esbuild.gzip;
    out[name] = { source, icons_in_set: has.size, icons_used: names.length, all, used: some, saving: all - some, names };
    console.log(name, { ...out[name], names: undefined });
  };
  const maestro = path.join(WORK, 'mobile-dev-inc__maestro');
  await measure('mobile-dev-inc/maestro', lib('ri', 'react-icons@^4.9.0', 'react'), 'react-icons/ri', new Set(text(maestro, ['\\bRi[A-Z][A-Za-z0-9]+', '--', 'maestro-studio/web/src']).split('\n')));
  const ghost = path.join(APPS, 'TryGhost__Ghost');
  // Every capitalised word in a file that mentions lucide, the names given as strings included: more than are used, so the saving is a low estimate.
  const files = execFileSync('git', ['grep', '-lE', 'LucideIcon|lucide-react|icon=.[A-Z]|iconName=', '--', 'apps/*.tsx', 'apps/*.ts', ':!*stories*', ':!*test*'], { cwd: ghost, encoding: 'utf8' }).trim().split('\n');
  await measure('TryGhost/Ghost', lib('lucide', 'lucide-react@^0.553.0', 'react'), 'lucide-react', new Set(files.flatMap((f) => [...fs.readFileSync(path.join(ghost, f), 'utf8').matchAll(/\b[A-Z][A-Za-z0-9]+\b/g)].map((m) => m[0]).filter((n) => !/^(LucideIcon|LucideIcons|LucideProps|icons)$/.test(n)))));
  // Portainer writes them in AngularJS templates, icon="'trash-2'", and imports others by name.
  const portainer = path.join(SECOND, 'portainer__portainer');
  const pascal = (n) => n.split('-').map((x) => x.slice(0, 1).toUpperCase() + x.slice(1)).join('');
  const html = execFileSync('git', ['grep', '-hoE', "'[a-z0-9]+(-[a-z0-9]+)*'", 'HEAD', '--', 'app/*.html', 'app/*.js', 'app/*.ts', 'app/*.tsx'], { cwd: portainer, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').map((x) => pascal(x.slice(1, -1)));
  const named = [...execFileSync('git', ['grep', '-hE', "from 'lucide-react'", 'HEAD', '--', 'app'], { cwd: portainer, encoding: 'utf8' }).matchAll(/\b[A-Z]\w+/g)].map((m) => m[0]);
  await measure('portainer/portainer', lib('lucide-portainer', 'lucide-react@^0.503.0', 'react'), 'lucide-react', new Set([...html, ...named]));
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'icons.json'), `${JSON.stringify(out, null, 1)}\n`);
})();
