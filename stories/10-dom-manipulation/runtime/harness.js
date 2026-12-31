/**
 * Time a piece of code in Chromium, with the work that the browser puts off included.
 *
 * Study 08 stopped the clock when the script ended. Style and layout usually run after that, so a
 * version that only leaves more of it for later looked faster. Here every run ends with a read of
 * `document.body.offsetHeight`, which makes the browser finish it, and the clock stops after that. `layouts` is how many
 * layouts Chromium itself counted during the run.
 *
 *   PLAYWRIGHT  a folder whose node_modules has playwright; its Chromium is used
 */
const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(process.env.PLAYWRIGHT || '.')] }));

const PAGE = `<!doctype html><meta charset=utf-8><style>
body{font:14px sans-serif;width:1000px}.row{display:flex;padding:4px;border-bottom:1px solid #ccc}
.cell{flex:1;overflow:hidden}.on{background:#e74c3c;color:#fff;padding:2px;border-radius:2px;transform:scale(1.1)}
.box{display:inline-block;width:4px;height:4px;margin:1px;background:#ccc}</style><div id=other></div><div id=host></div>`;

/**
 * `cases` is a list of { name, n, others, setup, run, check }. setup(n) and run(n, x) are source text
 * and run in the page; x is what setup returned. `others` is the number of rows of other content.
 */
async function time(cases, { trials = 15, warmup = 3, limitMs = 60000 } = {}) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const counts = async () => { const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); return [m.LayoutCount, m.RecalcStyleCount]; };
  const out = [];
  for (const c of cases) {
    const times = []; let check, layouts;
    for (let t = 0; t < trials + warmup; t++) {
      await page.setContent(PAGE);
      await page.evaluate(({ n, others, setup }) => {
        const host = document.getElementById('host');
        document.getElementById('other').innerHTML = Array.from({ length: others }, (_, i) => `<div class=row><span class=cell>Row ${i}</span><span class=cell>other content</span></div>`).join('');
        window.measured = { host, x: new Function('n', 'host', setup)(n, host) };
        void document.body.offsetHeight;
      }, { n: c.n, others: c.others || 0, setup: c.setup || '' });
      const before = await counts();
      const r = await page.evaluate(({ n, run, verify }) => {
        const { host, x } = window.measured;
        const f = new Function('n', 'host', 'x', run);
        const start = performance.now();
        f(n, host, x);
        const script = performance.now() - start;
        void document.body.offsetHeight;
        return { ms: performance.now() - start, script, check: verify ? new Function('host', 'x', verify)(host, x) : null };
      }, { n: c.n, run: c.run, verify: c.verify });
      const after = await counts();
      layouts = after[0] - before[0];
      if (t >= warmup) times.push(r);
      check = r.check;
      if (r.ms * (trials + warmup) > limitMs && times.length >= 3) break;
    }
    const med = (k) => { const s = times.map((r) => r[k]).sort((a, b) => a - b); return +s[s.length >> 1].toFixed(3); };
    out.push({ name: c.name, n: c.n, others: c.others || 0, ms: med('ms'), script: med('script'), layouts, runs: times.length, check });
  }
  const version = browser.version();
  await browser.close();
  return { chromium: version, results: out };
}
module.exports = { time };
