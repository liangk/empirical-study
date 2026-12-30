#!/usr/bin/env node
/**
 * Stage 2: what the solution generator offers for every redos finding on the corpus, and
 * whether it holds. Counts only.
 *
 * Each rewrite is checked by three things the generator did not use:
 *   1. about 130,000 new texts (other seeds, eight times as many), old and new side by side
 *   2. V8 on 2,000 characters of the text that slowed the old regex
 *   3. recheck, looking for an attack on the new regex, and V8 on what it finds
 *
 * Usage: node scripts/check-rewrites.js     Env: WORK, CORE_ENGINE
 * Writes results/rewrites.json.
 */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const parser = require('@babel/parser');
const { checkSync } = require('recheck');
const WORK = path.resolve(process.env.WORK);
const dist = path.dirname(path.resolve(process.env.CORE_ENGINE));
const { redosRules, regexOf } = require(path.join(dist, 'rules', 'redos-rules.js'));
const { findBacktracking, Parser, countSteps } = require(path.join(dist, 'rules', 'regex-backtracking.js'));
const { comparisonTexts, sameAnswers } = require(path.join(dist, 'solutions', 'regex-rewrite.js'));
const { sameLanguage } = require(path.join(dist, 'solutions', 'regex-equivalence.js'));
const { generateSolutionsFor } = require(path.join(dist, 'solutions', 'index.js'));
const LENGTH = 2000;

const read = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const time = (s, g, input) => new Promise((ok, no) => {
  const w = new Worker('const { workerData: d, parentPort: p } = require("worker_threads"); const r = new RegExp(d.s, d.g); const t = performance.now(); r.test(d.input); p.postMessage(performance.now() - t)', { eval: true, workerData: { s, g, input } });
  const t = setTimeout(() => { w.terminate(); ok(1200); }, 1300);
  w.on('message', (m) => { clearTimeout(t); w.terminate(); ok(m); });
  w.on('error', no);
});
const fill = (prefix, pump, suffix, length = LENGTH) => prefix + pump.repeat(Math.max(1, Math.floor((length - prefix.length - suffix.length) / pump.length))) + suffix;
const part = (code) => {
  const node = parser.parseExpression(code, { plugins: ['typescript'] });
  const test = node.type === 'CallExpression' && node.callee.property?.name === 'test';
  return { ...regexOf(test ? node.callee.object : node), test };
};
const quick = (p, g) => { const q = new Parser(p, g), root = q.parse(); return (s) => s.length <= 10 || countSteps(root, q, g, s, 100000, true) !== Infinity; };

(async () => {
  // Controls: the timer must see a regex that hangs, and one that does not.
  if (await time('(a+)+$', '', `${'a'.repeat(40)}!`) < 1000 || await time('a+$', '', `${'a'.repeat(40)}!`) > 1000) throw new Error('timer');
  // ... and the comparison must see a rewrite that is wrong, also when only a long text shows it.
  if (sameAnswers('^(a{1,100})*b$', '^(a{1,100})?b$', '', comparisonTexts('^(a{1,100})*b$', '')) || sameLanguage('(a{1,100})*b', '(a{1,100})?b', '', 'whole') !== false) throw new Error('comparison');
  if (sameAnswers('^(a+)+$', '^a$', '', comparisonTexts('^(a+)+$', ''))) throw new Error('comparison');

  const n = { findings: 0, rewritten: 0, note: 0, exponential: { findings: 0, rewritten: 0 }, polynomial: { findings: 0, rewritten: 0 }, only_test_compared: 0, distinct_rewrites: 0, language: { same: 0, different: 0, undecided: 0 }, texts: 0, different: 0, slow_on_old_text: 0, recheck: { safe: 0, vulnerable: 0, unknown: 0 }, slow_on_recheck_text: 0 };
  const seen = new Set(), times = [];
  for (const f of fs.readdirSync(path.join(WORK, 'regexes'))) {
    const files = new Map(read(path.join(WORK, 'regexes', f)).map((r) => [r.f, r]));
    for (const [file, r] of files) {
      const code = fs.readFileSync(path.join(WORK, 'src', r.i, file), 'utf8');
      let ast = null;
      for (const plugins of /\.[cm]?tsx?$/.test(file) ? [['typescript', 'jsx', 'decorators-legacy'], ['typescript', 'decorators-legacy']] : [['jsx', 'flow', 'decorators-legacy'], ['typescript', 'jsx']]) {
        try { ast = parser.parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, errorRecovery: true, plugins }); break; } catch { /* next */ }
      }
      if (!ast) continue;
      for (const x of redosRules[0].detect(file, code, ast)) {
        const old = part(x.codeBefore);
        const found = findBacktracking(old.pattern, old.flags);
        n.findings++; n[found.kind].findings++;
        const t = Date.now();
        const [s] = await generateSolutionsFor(x);
        times.push(Date.now() - t);
        if (!s || !s.code) { n.note++; continue; }
        n.rewritten++; n[found.kind].rewritten++;
        const now = part(s.code);
        if (now.test) n.only_test_compared++;
        const key = `${old.flags}/${old.pattern}/${now.pattern}/${now.test}`;
        if (seen.has(key)) continue;
        seen.add(key); n.distinct_rewrites++;
        if (process.env.SHOW) console.error(n.distinct_rewrites, n.findings);

        const proof = (now.test ? ['search'] : ['whole', 'search']).map((m) => sameLanguage(old.pattern, now.pattern, old.flags, m));
        n.language[proof.includes(false) ? 'different' : proof.includes(null) ? 'undecided' : 'same']++;
        const a = quick(old.pattern, old.flags), b = quick(now.pattern, now.flags);
        const texts = [...comparisonTexts(old.pattern, old.flags, 77, 8), ...comparisonTexts(now.pattern, now.flags, 78, 8)].filter((q) => a(q) && b(q));
        n.texts += texts.length;
        if (old.flags !== now.flags || !sameAnswers(old.pattern, now.pattern, old.flags, texts, now.test)) n.different++;
        if (await time(now.pattern, now.flags, fill(found.text.prefix, found.text.pump, found.text.suffix)) > 1000) n.slow_on_old_text++;
        const c = checkSync(now.pattern, now.flags, { timeout: 10000 });
        n.recheck[c.status]++;
        if (c.status === 'vulnerable') {
          const { pumps, suffix } = c.attack;
          const text = pumps.map((p) => fill(p.prefix, p.pump, '', LENGTH / pumps.length)).join('') + suffix;
          if (await time(now.pattern, now.flags, text) > 1000) { n.slow_on_recheck_text++; if (process.env.SHOW) console.error('slow', now.pattern, c.complexity.type); }
        }
      }
    }
  }
  times.sort((a, b) => a - b);
  n.generator_ms = { median: times[times.length >> 1], max: times[times.length - 1] };
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'rewrites.json'), JSON.stringify(n, null, 1) + '\n');
  console.log(JSON.stringify(n, null, 1));
  process.exit(0);
})();
