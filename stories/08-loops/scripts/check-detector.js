#!/usr/bin/env node
/**
 * Step 0: run Study 04's detector and core-engine's loop rules, both unchanged, on small
 * examples. `slow` means a change would make it scale better; `fine` means it would not.
 *
 * Usage: DETECTOR=<compiled js-loop-detector.js> CORE_ENGINE=<core-engine dist/index.js> \
 *        node scripts/check-detector.js
 * Writes results/detector-check.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectIssues } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

const EXAMPLES = [
  ['two-level for, unrelated arrays (the article BM-04)', 'slow', `for (const user of users) { for (const order of orders) { if (order.userId === user.id) { hit(order); break; } } }`],
  ['two-level counted for, every pair is the output (GT-21)', 'fine', `for (let i=0;i<a.length;i++) { for (let j=0;j<b.length;j++) { f(a[i], b[j]); } }`],
  ['three-level for, own children', 'fine', `for (const g of groups) { for (const m of g.members) { for (const t of m.tags) { f(t); } } }`],
  ['find() in for-of', 'slow', `for (const u of users) { out.push(orders.find(o => o.userId === u.id)); }`],
  ['includes() in for-of', 'slow', `for (const u of users) { if (banned.includes(u.id)) out.push(u); }`],
  ['filter(x => list.includes(x))', 'slow', `const r = a.filter(x => b.includes(x));`],
  ['nested forEach, unrelated', 'slow', `users.forEach(u => { orders.forEach(o => { if (o.userId === u.id) f(u,o); }); });`],
  ['nested forEach, own children', 'fine', `groups.forEach(g => { g.members.forEach(m => { m.tags.forEach(t => f(t)); }); });`],
  ['filter().map() chain (BM-06)', 'fine', `const r = items.filter(x => x.a).map(x => x.b);`],
  ['JSON.parse, same string each time (BM-02)', 'slow', `for (const k of keys) { const c = JSON.parse(text); out.push(c[k]); }`],
  ['JSON.parse, another string each time', 'fine', `for (const line of lines) { out.push(JSON.parse(line)); }`],
  ['await in for-of, independent (BM-03)', 'slow', `async function f(){ for (const id of ids) { out.push(await get(id)); } }`],
  ['Promise.all(ids.map(async ...await)), the fix', 'fine', `async function f(){ return Promise.all(ids.map(async id => { const r = await get(id); return r.x; })); }`],
  ['await a cursor page (depends on the last)', 'fine', `async function f(){ let c = null; do { const p = await page(c); c = p.next; } while (c); }`],
  ['retry loop', 'fine', `async function f(){ for (let i=0;i<3;i++) { try { return await get(); } catch (e) {} } }`],
  ['await in the loop header only', 'fine', `async function f(){ for (const x of await list()) { g(x); } }`],
  ['await in a function defined in a loop', 'fine', `for (const h of hooks) { on(h, async () => { await run(h); }); }`],
  ['regex literal in loop (BM-01)', 'fine', `for (const s of xs) { if (/^a$/.test(s)) n++; }`],
  ['new RegExp(from the item) in loop', 'fine', `for (const w of words) { if (new RegExp(w).test(t)) n++; }`],
  ['new RegExp(same variable) in loop', 'slow', `for (const s of xs) { if (new RegExp(pat).test(s)) n++; }`],
  ['spread accumulator in reduce', 'slow', `const m = xs.reduce((a, x) => ({ ...a, [x.id]: x }), {});`],
];

const out = EXAMPLES.map(([name, truth, code]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loops-'));
  const file = path.join(dir, 'a.js');
  fs.writeFileSync(file, code + '\n');
  const study04 = detectIssues(file).map((i) => i.kind);
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['loop'] }, registry);
  fs.rmSync(dir, { recursive: true });
  return { name, truth, code, study04, core_engine: (report.issues || report.findings).map((i) => `${i.rule}:${i.severity}`) };
});
fs.writeFileSync(path.join(__dirname, '..', 'results', 'detector-check.json'), JSON.stringify(out, null, 1) + '\n');
for (const o of out) console.log([o.truth, o.name, o.study04.join('+') || '-', o.core_engine.join('+') || '-'].join(' | '));
for (const [who, key] of [['Study 04', 'study04'], ['core-engine', 'core_engine']]) {
  const n = (t) => out.filter((o) => o.truth === t), hit = (t) => n(t).filter((o) => o[key].length).length;
  console.log(`${who}: reports ${hit('slow')} of ${n('slow').length} slow, ${hit('fine')} of ${n('fine').length} fine`);
}
