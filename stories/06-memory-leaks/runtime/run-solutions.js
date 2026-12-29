#!/usr/bin/env node
/**
 * Runtime check of the memory solution generator: the projects' own files, as
 * scanned and with the generated rewrites pasted in, mounted and unmounted 50
 * times in Chromium.
 *
 * Usage: KEEP=<trees> CORE_ENGINE=<dist/index.js> node run-solutions.js
 * Env:   CHROMIUM  path of a Chromium to use instead of playwright's own
 *
 * Imports outside react are stand-ins; none of them touches the listeners.
 * Counts the listeners left on window, document and body. Writes
 * ../results/runtime-solutions.json.
 */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { chromium } = require('playwright');
const ce = require(process.env.CORE_ENGINE);
const { parse } = require(require.resolve('@babel/parser', { paths: [process.env.CORE_ENGINE] }));
const CYCLES = 50;
// [case, file, how a component uses it]
const CASES = [
  ['tinacms useEditState', '67/packages/tinacms/src/react.tsx', '() => { m.useEditState(); return null; }'],
  ['hedgedoc useIsDocumentVisible', '247/frontend/src/hooks/common/use-is-document-visible.ts', '() => { m.useIsDocumentVisible(); return null; }'],
  ['dify useResizePanel', '98/web/app/components/workflow/nodes/_base/hooks/use-resize-panel.ts', '() => { m.useResizePanel({}); return null; }'],
  ['metabase useCloseTooltipOnScroll', '211/frontend/src/metabase/visualizations/echarts/tooltip/index.tsx', '() => { m.useCloseTooltipOnScroll(React.useRef()); return null; }'],
  ['posthog VisibilitySensor', '219/frontend/src/lib/components/VisibilitySensor/VisibilitySensor.tsx', '() => React.createElement(m.VisibilitySensor, { id: 1 })'],
  ['bigbluebutton presentation handler', '242/bigbluebutton-html5/imports/ui/components/plugins-engine/ui-commands/presentation/handler.tsx', 'm.default'],
  ['appsmith useFeatureFlagOverride', '34/app/client/src/utils/hooks/useFeatureFlagOverride.ts', '() => { m.useFeatureFlagOverride(); return null; }'],
];
async function rewritten(file, code) {
  const ast = parse(code, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript', 'decorators-legacy'], errorRecovery: true });
  for (const issue of ce.memoryRules[0].detect(file.replace(/^\d+\//, ''), code, ast)) {
    const [s] = await ce.generateSolutionsFor(issue);
    if (s?.type === 'memory-cleanup') code = code.replace(issue.codeBefore, () => s.code);
  }
  return code;
}
// Any import: a function that returns itself, with any property on it.
const STUB = 'const f = new Proxy(function () {}, { get: (t, k) => (k === "__esModule" ? true : k === Symbol.toPrimitive ? () => "stub" : k === "throttle" ? (g) => g : f), apply: () => f, getPrototypeOf: () => f }); module.exports = f;';
async function bundle([, file, use], fixed) {
  const full = path.join(process.env.KEEP, file);
  const source = fs.readFileSync(full, 'utf8');
  const contents = fixed ? await rewritten(file, source) : source;
  if (fixed && contents === source) throw new Error(`no rewrite for ${file}`);
  const out = await esbuild.build({
    stdin: { contents: `import * as m from 'case'; import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom'; const C = ${use}; const root = createRoot(document.body.appendChild(document.createElement('div'))); window.mount = () => flushSync(() => root.render(React.createElement(C))); window.unmount = () => flushSync(() => root.render(null));`, resolveDir: __dirname },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', tsconfigRaw: '{}', logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'case', setup(b) {
      b.onResolve({ filter: /^case$/ }, () => ({ path: 'case', namespace: 'case' }));
      b.onLoad({ filter: /.*/, namespace: 'case' }, () => ({ contents, loader: 'tsx', resolveDir: __dirname }));
      b.onResolve({ filter: /.*/, namespace: 'case' }, (a) => (/^react(\/jsx-runtime)?$/.test(a.path) ? undefined : { path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB, loader: 'js' }));
    } }],
  });
  return out.outputFiles[0].text;
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const left = async (js) => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // A page with an origin: tinacms posts a message to it.
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
    await page.goto('http://localhost/');
    const n = await page.evaluate(async ([code, cycles]) => {
      const live = new Set(); const ids = new WeakMap(); let next = 0;
      const key = (T, t, f, o) => { if (!ids.has(f)) ids.set(f, ++next); return `${T.nodeName ?? 'window'}|${t}|${ids.get(f)}|${!!(typeof o === 'object' ? o?.capture : o)}`; };
      for (const T of [window, document, document.body]) {
        const add = T.addEventListener.bind(T), del = T.removeEventListener.bind(T);
        T.addEventListener = (t, f, o) => { live.add(key(T, t, f, o)); add(t, f, o); };
        T.removeEventListener = (t, f, o) => { if (f) { live.delete(key(T, t, f, o)); del(t, f, o); } };
      }
      (0, eval)(code);
      const wait = () => new Promise((r) => setTimeout(r, 5));
      window.mount(); await wait(); window.unmount(); await wait();     // react's own listeners, once
      const before = live.size;
      let during = 0;
      for (let i = 0; i < cycles; i++) { window.mount(); await wait(); during = Math.max(during, live.size - before); window.unmount(); await wait(); }
      return { left: live.size - before, during };
    }, [js, CYCLES]);
    await page.close();
    if (errors.length) throw new Error(errors[0]);
    return n;
  };
  const rows = [];
  for (const c of CASES) {
    const a = await left(await bundle(c, false)), b = await left(await bundle(c, true));
    rows.push({ case: c[0], listenersLeftBefore: a.left, listenersLeftAfter: b.left, listenersWhileMountedAfter: b.during });
  }
  console.table(rows);
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'runtime-solutions.json'), JSON.stringify({ chromium: browser.version(), cycles: CYCLES, rows }, null, 2) + '\n');
  await browser.close();
  if (rows.some((r) => r.listenersLeftAfter || !r.listenersLeftBefore || !r.listenersWhileMountedAfter)) process.exitCode = 1;
})();
