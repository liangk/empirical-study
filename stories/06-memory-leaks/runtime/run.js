#!/usr/bin/env node
/**
 * Runtime check (eval/criteria.md): mount and unmount each case in Chromium,
 * force GC, count the instances whose callback is still held.
 *
 * Usage: npm install && node run.js [--cycles 50]
 * Env:   CHROMIUM  path of a Chromium to use instead of playwright's own
 *
 * Writes ../results/runtime-vue.json. One or two survivors out of 50 is the last
 * instance still being referenced by the framework, not growth.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const esbuild = require('esbuild');
const { chromium } = require('playwright');

const i = process.argv.indexOf('--cycles');
const CYCLES = i > 0 ? Number(process.argv[i + 1]) : 50;
(async () => {
  const js = esbuild.buildSync({ entryPoints: [path.join(__dirname, 'vue-cases.js')], bundle: true, write: false, format: 'iife', define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' } }).outputFiles[0].text;
  const server = http.createServer((q, r) => { r.setHeader('content-type', q.url === '/x.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/x.js' ? js : '<!doctype html><body><script src="/x.js"></script>'); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const out = [];
  const first = await browser.newPage();
  await first.goto(url);
  const names = await first.evaluate(() => window.names);
  for (const name of names) {
    const page = await browser.newPage();   // a fresh page per case
    await page.goto(url);
    const cdp = await page.context().newCDPSession(page);
    const mounted = await page.evaluate(([n, c]) => window.runCase(n, c), [name, CYCLES]);
    for (let k = 0; k < 4; k++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(50); }
    const alive = await page.evaluate(() => window.alive());
    const expected = await page.evaluate((n) => window.expected(n), name);
    const retained = alive > CYCLES / 2;
    out.push({ case: name, mounted, alive, retained, expected, agrees: retained === expected });
    console.log(`${String(alive).padStart(3)}/${mounted}  ${retained ? 'RETAINED' : 'released'}  ${retained === expected ? '' : 'UNEXPECTED '}${name}`);
    await page.close();
  }
  const version = browser.version();
  await browser.close(); server.close();
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'runtime-vue.json'), JSON.stringify({ chromium: version, vue: require('vue/package.json').version, vueuse: '14.2.1', cycles: CYCLES, cases: out }, null, 2) + '\n');
})();
