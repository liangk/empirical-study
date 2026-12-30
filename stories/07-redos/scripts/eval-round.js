#!/usr/bin/env node
/**
 * Stage 2: score a build of core-engine's redos rules on the whole corpus. Counts only.
 *
 * Every file with a regex is given to the rules as a scan would. A finding is right if
 * V8 took over a second on that regex at 100,000 characters or fewer (Step 1), on
 * recheck's text or on the text the rule itself counted steps on.
 *
 * Usage: node scripts/eval-round.js <name>     Env: WORK, CORE_ENGINE
 * Writes results/rounds/<name>.json.
 */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const parser = require('@babel/parser');
const WORK = path.resolve(process.env.WORK);
const dist = path.dirname(path.resolve(process.env.CORE_ENGINE));
const { redosRules } = require(path.join(dist, 'rules', 'redos-rules.js'));
let findBacktracking = () => null;
try { ({ findBacktracking } = require(path.join(dist, 'rules', 'regex-backtracking.js'))); } catch { /* 1.7.0 */ }

const read = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const id = (r) => `${r.g}/${r.s}`;
const kind = new Map(read(path.join(WORK, 'recheck.jsonl')).map((r) => [id(r), r.type]));
const hangsAt = new Map();
for (const r of read(path.join(WORK, 'v8.jsonl'))) if (r.hangs) hangsAt.set(id(r), Math.min(r.hangs, hangsAt.get(id(r)) || Infinity));
const NOT_PRODUCT = eval(/const NOT_PRODUCT = (.*);/.exec(fs.readFileSync(path.join(__dirname, 'summarize-step1.js'), 'utf8'))[1]);

const time = (s, g, input) => new Promise((ok) => {
  const w = new Worker('const { workerData: d, parentPort: p } = require("worker_threads"); const r = new RegExp(d.s, d.g); const t = performance.now(); r.test(d.input); p.postMessage(performance.now() - t)', { eval: true, workerData: { s, g, input } });
  const t = setTimeout(() => { w.terminate(); ok(1200); }, 1300);
  w.on('message', (m) => { clearTimeout(t); w.terminate(); ok(m); });
  w.on('error', () => { clearTimeout(t); ok(-1); });
});
async function hangs(r) {
  const k = id(r);
  if (hangsAt.has(k)) return true;
  const x = findBacktracking(r.s, r.g);
  if (x) for (const L of [1000, 16384, 100000]) {
    const { prefix, pump, suffix } = x.text;
    const n = Math.floor((L - prefix.length - suffix.length) / pump.length);
    if (n > 0 && await time(r.s, r.g, prefix + pump.repeat(n) + suffix) > 1000) { hangsAt.set(k, L); return true; }
  }
  return false;
}

(async () => {
  const out = {};
  const seen = { exponential: new Set(), short: new Set(), any: new Set() };
  const total = { exponential: 0, short: 0, any: 0 };
  let ms = 0, files = 0;
  for (const f of fs.readdirSync(path.join(WORK, 'regexes'))) {
    const byFile = new Map();
    for (const r of read(path.join(WORK, 'regexes', f))) { if (!byFile.has(r.f)) byFile.set(r.f, []); byFile.get(r.f).push(r); }
    for (const [file, rs] of byFile) {
      const product = !NOT_PRODUCT.test(file) && !rs[0].min;
      if (product) for (const r of rs) if (hangsAt.has(id(r))) { total.any++; if (hangsAt.get(id(r)) <= 1000) total.short++; if (kind.get(id(r)) === 'exponential') total.exponential++; }
      const code = fs.readFileSync(path.join(WORK, 'src', rs[0].i, file), 'utf8');
      let ast = null;
      for (const plugins of /\.[cm]?tsx?$/.test(file) ? [['typescript', 'jsx', 'decorators-legacy'], ['typescript', 'decorators-legacy']] : [['jsx', 'flow', 'decorators-legacy'], ['typescript', 'jsx']]) {
        try { ast = parser.parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, errorRecovery: true, plugins }); break; } catch { /* next */ }
      }
      if (!ast) continue;
      files++;
      const t = process.hrtime.bigint();
      const issues = redosRules[0].detect(file, code, ast);
      ms += Number(process.hrtime.bigint() - t) / 1e6;
      for (const x of issues) {
        const o = out[`${x.rule} ${x.severity}`] ??= { findings: 0, hangs: 0, unmatched: 0 };
        o.findings++;
        const here = rs.filter((r) => r.l === x.line);
        const named = x.rule === 'redos/regex-user-input' && !here.length ? rs : here; // a regex kept in a constant
        const shown = /Regex \/([\s\S]*?)(?:\.\.\.)?\/[a-z]* /.exec(x.description)?.[1];
        const r = named.find((q) => shown !== undefined && q.s.startsWith(shown)) || (x.rule === 'redos/dangerous-pattern' ? here[0] : here.length === 1 ? here[0] : undefined);
        if (!r) { o.unmatched++; continue; }
        if (await hangs(r)) { o.hangs++; const u = `${r.i} ${r.f} ${r.l} ${r.c}`; if (product) { if (hangsAt.get(id(r)) <= 1000) seen.short.add(u); if (kind.get(id(r)) === 'exponential') seen.exponential.add(u); seen.any.add(u); } }
      }
    }
  }
  const res = { files, rule_ms: Math.round(ms), findings: out, found_in_product: Object.fromEntries(Object.keys(seen).map((k) => [k, `${seen[k].size} of ${total[k]}`])) };
  fs.mkdirSync(path.join(__dirname, '..', 'results', 'rounds'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'rounds', `${process.argv[2]}.json`), JSON.stringify(res, null, 1) + '\n');
  console.log(JSON.stringify(res, null, 1));
  process.exit(0);
})();
