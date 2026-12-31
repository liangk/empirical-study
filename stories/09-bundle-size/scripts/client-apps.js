/**
 * Which package.json files in a repository are applications with a browser bundle.
 * Mechanical; the rule is in eval/criteria.md ("What is counted").
 */
const fs = require('fs');
const path = require('path');
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt', '.yarn']);
// Whole path segments that are not product code. As in the loops story, plus stories and templates.
const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|fixtures|__fixtures__|examples?|samples?|demos?|docs?|documentation|benchmarks?|scripts|vendor|third_party|e2e|integration-tests|website|playgrounds?|test-utils|cypress|playwright|templates?|starters?|storybook|\.storybook|stories|sandbox(es)?)(\/|$)|\.(test|spec|stories|story|cy)\.|\.min\./i;
const UI = /^(react-dom|vue|@angular\/core|svelte|preact|solid-js|lit|jquery|backbone|ember-source|mithril|inferno|alpinejs|knockout|angular)$/;
const BUNDLER = /^(webpack|vite|next|nuxt|nuxt3|react-scripts|@angular\/cli|@angular\/build|@angular-devkit\/build-angular|parcel|parcel-bundler|@rspack\/(core|cli)|@rsbuild\/core|esbuild|rollup|gatsby|@sveltejs\/kit|@remix-run\/dev|@react-router\/dev|browserify|laravel-mix|@craco\/craco|umi|@umijs\/max|ember-cli|@vue\/cli-service|astro|rolldown|rolldown-vite|@quasar\/app(-vite|-webpack)?|@ice\/app|snowpack|electron-vite|wxt|@kbn\/optimizer|@backstage\/cli)$/;
const NATIVE = /^(react-native|expo|nativescript|@nativescript\/core)$/;

function walk(root, rel = '', out = { files: [], packages: [] }) {
  let entries; try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(root, r, out); }
    else if (e.name === 'package.json') out.packages.push(r);
    else if (/\.([cm]?[jt]sx?|vue|svelte)$/.test(e.name) && !/\.d\.[cm]?ts$/.test(e.name)) out.files.push(r);
  }
  return out;
}

/** `any`: every package.json, for measuring one that is not on the list, such as a published library. */
function clientApps(root, any = false) {
  const { files, packages } = walk(root);
  const pkgs = [];
  for (const p of packages) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); } catch { continue; }
    if (!j || typeof j !== 'object') continue;
    pkgs.push({ dir: p === 'package.json' ? '' : p.slice(0, -'/package.json'.length), json: j });
  }
  const byName = new Map(pkgs.filter((p) => p.json.name).map((p) => [p.json.name, p]));
  pkgs.sort((a, b) => b.dir.length - a.dir.length);
  const owner = (f) => pkgs.find((p) => p.dir === '' || f.startsWith(`${p.dir}/`));
  for (const p of pkgs) p.files = [];
  for (const f of files) if (!NOT_PRODUCT.test(f)) owner(f)?.files.push(f);
  const names = (o) => Object.keys(o || {});
  const apps = [];
  for (const p of pkgs) {
    if (!any && NOT_PRODUCT.test(`${p.dir}/`)) continue;
    const j = p.json, deps = [...names(j.dependencies), ...names(j.devDependencies)];
    const library = j.private !== true && (j.main || j.module || j.exports || j.files) && j.name && (j.publishConfig || j.exports || j.module || j.files);
    if (!any) if (library || deps.some((d) => NATIVE.test(d)) || !deps.some((d) => UI.test(d)) || !deps.some((d) => BUNDLER.test(d))) continue;
    // Packages of the same repository it depends on, and theirs, are part of its bundle.
    const parts = new Set([p]), todo = [p];
    while (todo.length) for (const d of ((q) => [...names(q.dependencies), ...(any ? names(q.devDependencies) : [])])(todo.pop().json)) { const w = byName.get(d); if (w && !parts.has(w)) { parts.add(w); todo.push(w); } }
    apps.push({ dir: p.dir, name: j.name || '', ui: deps.filter((d) => UI.test(d)), bundler: deps.filter((d) => BUNDLER.test(d)), parts: [...parts], files: [...parts].flatMap((x) => x.files) });
  }
  return { apps, pkgs };
}
module.exports = { clientApps, NOT_PRODUCT, walk };
