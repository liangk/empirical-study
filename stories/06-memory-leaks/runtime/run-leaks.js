#!/usr/bin/env node
/**
 * Runtime check of the leaks in eval/labels.tsv, as run.js.
 *
 * Usage: KEEP=<trees kept by scan-repo.js> node run-leaks.js      -> runtime-leaks.json
 *        node run-leaks.js vueuse                                 -> runtime-vueuse.json
 * Env:   CHROMIUM  path of a Chromium to use instead of playwright's own
 *
 * Two things are counted after 50 mounts and unmounts: instances whose data is
 * still held, and listeners left on window, document and the root element. They
 * can differ: a listener that closes over nothing but a state setter stays,
 * without keeping the component's data.
 *
 *   component  the instance's data is still held
 *   listener   only the listener is left
 *   nothing    neither
 *
 * Writes ../results/runtime-leaks.json or runtime-vueuse.json.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const esbuild = require('esbuild');
const { chromium } = require('playwright');
const CYCLES = 50;
const VUEUSE = process.argv[2] === 'vueuse';
const tree = { name: 'tree', setup(b) {
  b.onResolve({ filter: /^tree:/ }, (a) => ({ path: path.join(process.env.KEEP, a.path.slice(5)) }));
  b.onResolve({ filter: /^(rxjs(\/.*)?|react|vue)$/ }, (a) => (process.env.KEEP && a.resolveDir.startsWith(process.env.KEEP) ? b.resolve(a.path, { resolveDir: __dirname, kind: a.kind }) : undefined));
  b.onResolve({ filter: /^@vendure\/common/ }, () => ({ path: 'types', namespace: 'empty' }));
  // ant-design-vue reads its theme token here: a ref that the case can change.
  b.onResolve({ filter: /^theme-stub$|theme\/internal$/ }, () => ({ path: 'theme', namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: "import { shallowRef } from 'vue'; export const themeToken = shallowRef({}); export const useToken = () => [null, themeToken];", resolveDir: __dirname }));
  b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: '' }));
} };
(async () => {
  const built = await esbuild.build({ entryPoints: [path.join(__dirname, VUEUSE ? 'vueuse-cases.js' : 'leak-cases.jsx')], bundle: true, write: false, format: 'iife', jsx: 'automatic', plugins: [tree], tsconfigRaw: '{}', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' });
  const js = built.outputFiles[0].text;
  const server = http.createServer((q, r) => { r.setHeader('content-type', q.url === '/x.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/x.js' ? js : '<!doctype html><body><script src="/x.js"></script>'); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const open = async () => { const page = await browser.newPage(); const seen = new Set(); page.on('pageerror', (e) => { if (!seen.has(e.message)) console.log('  page error:', e.message.slice(0, 200)); seen.add(e.message); }); await page.goto(url); return [page, await page.context().newCDPSession(page)]; };
  const alive = async (page, cdp) => { for (let k = 0; k < 4; k++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(50); } return page.evaluate(() => window.alive()); };
  const [first] = await open();
  const cases = [];
  for (const name of await first.evaluate(() => window.names)) {
    const [page, cdp] = await open();
    const mounted = await page.evaluate(([n, c]) => window.runCase(n, c), [name, CYCLES]);
    const held = await alive(page, cdp);
    const info = await page.evaluate((n) => window.info(n), name);
    const left = held > CYCLES / 2 ? 'component' : info.listenersLeft >= CYCLES ? 'listener' : 'nothing';
    const { expected, ...rest } = info;
    const agrees = expected === null ? null : (left !== 'nothing') === expected;
    cases.push({ case: name, ...rest, expectedToLeak: expected, mounted, alive: held, left, agrees });
    console.log(`${String(held).padStart(3)}/${mounted} listeners +${info.listenersLeft}  ${left.padEnd(9)}  ${agrees === false ? 'UNEXPECTED ' : ''}${name} (${info.source})`);
    await page.close();
  }
  let vendure;
  if (!VUEUSE) {
    const [page, cdp] = await open();
    vendure = { ...(await page.evaluate((n) => window.vendure(n), CYCLES)), callerDataAlive: await alive(page, cdp) };
    console.log('M035 vendure sendMessage (original):', JSON.stringify(vendure));
  }
  const v = (p) => require(path.join(__dirname, 'node_modules', p, 'package.json')).version;
  fs.writeFileSync(path.join(__dirname, '..', 'results', VUEUSE ? 'runtime-vueuse.json' : 'runtime-leaks.json'), JSON.stringify({ chromium: browser.version(), ...(VUEUSE ? { vue: v('vue'), vueuse: v('@vueuse/core'), elementPlus: v('element-plus'), elementPlusLatest: v('element-plus-latest') } : { react: v('react'), vue: v('vue'), vue2: v('vue2'), angular: v('@angular/core'), rxjs: v('rxjs'), vueuse: v('@vueuse/core'), sortablejs: v('sortablejs') }), cycles: CYCLES, cases, vendure }, null, 2) + '\n');
  await browser.close(); server.close();
})();
