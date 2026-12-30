#!/usr/bin/env node
/**
 * Stage 3: Study 10's benchmarks compared each slow regex with a "safe" one. Three of the
 * six safe ones were timed on another, friendly input ("test@example.com"). This gives
 * every safe regex the input that attacks its slow twin, up to the 100,000 characters this
 * story uses, and checks that the two accept the same strings.
 *
 * Usage: node scripts/check-benchmarks.js     Env: CORE_ENGINE
 * Writes results/benchmark-check.json.
 */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const dist = path.dirname(path.resolve(process.env.CORE_ENGINE));
const { sameLanguage } = require(path.join(dist, 'solutions', 'regex-equivalence.js'));
const LIMIT = 20000;

// `safe` as in the article, `ran` as in src/step1-benchmarks/run-all.ts where that differs.
const A = (n) => 'a'.repeat(n);
const PAIRS = [
  { id: 'BM-01', slow: '(a*)*$', safe: ['a*$'], text: (n) => `${A(n)}!`, study: 'same input' },
  { id: 'BM-02', slow: '(a|a)*$', safe: ['a*$', 'a+$'], text: (n) => `${A(n)}!`, study: 'same input' },
  { id: 'BM-03', slow: '(a{1,100})*b', safe: ['a+b', 'a{1,100}b'], text: A, study: 'up to 100 a and a b' },
  { id: 'BM-04', slow: '((a+)+)+$', safe: ['a+$'], text: (n) => `${A(n)}!`, study: 'same input' },
  { id: 'BM-05', slow: '^([a-zA-Z0-9_%+-]+)+@([a-zA-Z0-9.-]+)+\\.[a-zA-Z]{2,}$', safe: ['^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$'], text: (n) => `${'test'.repeat(n / 4)}@`, study: 'test@example.com' },
  { id: 'BM-06', slow: '^(token|token)+end$', safe: ['^token+end$'], text: (n) => `${'token'.repeat(n / 5)}x`, study: 'tokentokenend' },
];
const time = (s, input) => new Promise((ok, no) => {
  const w = new Worker('const { workerData: d, parentPort: p } = require("worker_threads"); const r = new RegExp(d.s); const t = performance.now(); r.test(d.input); p.postMessage(performance.now() - t)', { eval: true, workerData: { s, input } });
  const t = setTimeout(() => { w.terminate(); ok(LIMIT); }, LIMIT);
  w.on('message', (m) => { clearTimeout(t); w.terminate(); ok(Math.round(m * 10) / 10); });
  w.on('error', no);
});
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];

(async () => {
  const out = { node: process.version, note: 'milliseconds, median of 3', pairs: [], boundaries: {} };
  for (const { id, slow, safe, text, study } of PAIRS) {
    for (const s of safe) {
      const ms = {};
      for (const n of [1000, 10000, 100000]) ms[n] = median([await time(s, text(n)), await time(s, text(n)), await time(s, text(n))]);
      out.pairs.push({ id, slow, safe: s, safe_was_timed_on: study, ms_on_the_attack: ms, same_strings: sameLanguage(slow, s, '', 'whole'), same_answer_from_test: sameLanguage(slow, s, '', 'search') });
    }
  }
  // Where the slow ones start to take a second, by characters.
  for (const { id, slow, text } of PAIRS) {
    const step = id === 'BM-06' ? 5 : id === 'BM-05' ? 4 : 1;
    for (let n = 10 * step; n <= 400; n += step) if (await time(slow, text(n)) > 1000) { out.boundaries[id] = text(n).length; break; }
  }
  for (const s of ['\\s+$', '^\\s+$']) out[s] = { 100000: median([await time(s, `${' '.repeat(100000)}x`), await time(s, `${' '.repeat(100000)}x`), await time(s, `${' '.repeat(100000)}x`)]) };
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'benchmark-check.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
})();
