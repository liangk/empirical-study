#!/usr/bin/env node
/**
 * Step 0: run Study 08's detector and core-engine's DOM rules, both unchanged, on small examples.
 * `slow` means a change makes it at least twice as fast at 1,000 passes and saves at least 1 ms there
 * (results/patterns.json). `fine` means it does not.
 *
 * Usage: DETECTOR=<compiled dom-pattern-detector.js> CORE_ENGINE=<core-engine dist/index.js> \
 *        node scripts/check-detector.js [name]
 * Writes results/detector-check.json, or detector-check-<name>.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectDomPatterns } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

const EXAMPLES = [
  ['for: innerHTML += (BM-02)', 'slow', "for (const r of rows) {\n  list.innerHTML += `<li>${r.id}</li>`;\n}"],
  ['forEach: innerHTML +=', 'slow', "rows.forEach((r) => {\n  list.innerHTML += `<li>${r.id}</li>`;\n});"],
  ['for: read height, write height', 'slow', "for (const el of items) {\n  el.style.height = el.offsetHeight + 10 + 'px';\n}"],
  ["forEach: read height, write height (the article's example)", 'slow', "items.forEach((el) => {\n  el.style.height = el.offsetHeight + 10 + 'px';\n});"],
  ['while: remove the last until it fits', 'slow', "while (box.scrollHeight > box.clientHeight) {\n  box.removeChild(box.lastChild);\n}"],
  ['for: append, then read scrollHeight', 'slow', "for (const r of rows) {\n  list.appendChild(row(r));\n  list.scrollTop = list.scrollHeight;\n}"],
  ['for: only reads', 'fine', "let total = 0;\nfor (const el of items) {\n  total += el.offsetHeight;\n}"],
  ['for: offsetLeft of a plain object', 'fine', "for (const p of pointers) {\n  p.x -= appState.offsetLeft;\n}"],
  ['reads first, then writes', 'fine', "const h = items.map((el) => el.offsetHeight);\nfor (let i = 0; i < items.length; i++) {\n  items[i].style.height = h[i] + 10 + 'px';\n}"],
  ['for: appendChild (BM-05)', 'fine', "for (const r of rows) {\n  list.appendChild(row(r));\n}"],
  ['for: appendChild to a fragment, the usual fix', 'fine', "const f = document.createDocumentFragment();\nfor (const r of rows) {\n  f.appendChild(row(r));\n}\nlist.appendChild(f);"],
  ['while: removeChild until empty', 'fine', "while (list.firstChild) {\n  list.removeChild(list.firstChild);\n}"],
  ['for: innerHTML of a new element', 'fine', "for (const r of rows) {\n  const li = document.createElement('li');\n  li.innerHTML = r.html;\n  list.appendChild(li);\n}"],
  ['for: one style', 'fine', "for (const el of items) {\n  el.style.display = 'none';\n}"],
  ['for: getElementById, another id each time', 'fine', "for (const id of ids) {\n  document.getElementById(id).hidden = true;\n}"],
  ['for: closest()', 'fine', "for (const el of items) {\n  if (el.closest('.open')) n++;\n}"],
  ['matches() of a media query list', 'fine', "for (const q of queries) {\n  if (q.matches('x')) n++;\n}"],
];

const out = EXAMPLES.map(([name, truth, code]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dom-'));
  fs.mkdirSync(path.join(dir, 'src'));
  const file = path.join(dir, 'src', 'a.js');
  fs.writeFileSync(file, code + '\n');
  const study08 = [...new Set(detectDomPatterns(file).map((i) => i.category))];
  const report = core.analyzeDirectory({ targetPath: dir, categories: ['dom'] }, registry);
  fs.rmSync(dir, { recursive: true });
  return { name, truth, code, study08, core_engine: report.issues.map((i) => `${i.rule}:${i.severity}`) };
});
fs.writeFileSync(path.join(__dirname, '..', 'results', `detector-check${process.argv[2] ? `-${process.argv[2]}` : ''}.json`), JSON.stringify(out, null, 1) + '\n');
for (const o of out) console.log([o.truth, o.name, o.study08.join('+') || '-', o.core_engine.join('+') || '-'].join(' | '));
for (const [who, key] of [['Study 08', 'study08'], ['core-engine', 'core_engine']]) {
  const n = (t) => out.filter((o) => o.truth === t), hit = (t) => n(t).filter((o) => o[key].length).length;
  console.log(`${who}: reports ${hit('slow')} of ${n('slow').length} slow ones, ${hit('fine')} of ${n('fine').length} fine ones`);
}
