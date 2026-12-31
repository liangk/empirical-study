#!/usr/bin/env node
/**
 * Step 0: run Study 11's scanner and core-engine's caching rules, both unchanged, on small examples.
 * `twice` means the same round trip is made twice in one run and once would do. `fine` means it is not:
 * another run, another answer, or work that costs less than a microsecond or two (results/cost.json).
 *
 * Usage: DETECTOR=<Study 11's scanner, compiled> CORE_ENGINE=<core-engine dist/index.js> \
 *        node scripts/check-detector.js [name]
 * Writes results/detector-check.json, or detector-check-<name>.json.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanDirectory } = require(path.resolve(process.env.DETECTOR));
const core = require(path.resolve(process.env.CORE_ENGINE));
const registry = new core.RuleRegistry();
registry.registerAll(core.getAllRules());

const f = (name, args, body) => `export async function ${name}(${args}) {\n${body}\n}`;
const USER = 'await prisma.user.findUnique({ where: { id } })';
const EXAMPLES = [
  ['the same query twice, in one function', 'twice', f('show', 'id', `  const user = ${USER};\n  if (!user) return null;\n  const owner = ${USER};\n  return { user, owner };`)],
  ['the same query twice, the second in a branch', 'twice', f('show', 'id, full', `  const user = ${USER};\n  if (full) {\n    const again = ${USER};\n    return { user, again };\n  }\n  return user;`)],
  ['the same request twice', 'twice', f('load', 'id', '  const a = await axios.get(`/api/users/${id}`);\n  const b = await axios.get(`/api/users/${id}`);\n  return [a, b];')],
  ['a repository method twice', 'twice', f('show', 'id', '  const user = await userRepository.findById(id);\n  const owner = await userRepository.findById(id);\n  return { user, owner };')],
  ['the same query in two functions', 'fine', `${f('show', 'id', `  return ${USER};`)}\n${f('edit', 'id', `  return ${USER};`)}`],
  ['the same query in two branches', 'fine', f('show', 'id, full', `  if (full) {\n    return { user: ${USER} };\n  }\n  return ${USER};`)],
  ['read, write, read again', 'fine', f('rename', 'id, name', `  const before = ${USER};\n  await prisma.user.update({ where: { id }, data: { name } });\n  const after = ${USER};\n  return { before, after };`)],
  ['the same query, once each on two rows', 'fine', f('pair', 'a, b', '  const x = await prisma.user.findUnique({ where: { id: a } });\n  const y = await prisma.user.findUnique({ where: { id: b } });\n  return [x, y];')],
  ['parseInt(id) twice', 'fine', 'export function pair(id) {\n  const a = parseInt(id, 10);\n  const b = parseInt(id, 10);\n  return a + b;\n}'],
  ['JSON.parse of a short text twice', 'fine', 'export function pair(text) {\n  const a = JSON.parse(text);\n  const b = JSON.parse(text);\n  return [a, b];\n}'],
  ['Array.find twice, for two things', 'fine', "export function pair(items, a, b) {\n  const x = items.find((i) => i.id === a);\n  const y = items.find((i) => i.id === b);\n  return [x, y];\n}"],
  ['Map.get twice', 'fine', "export function pair(map, id) {\n  if (map.get(id)) return map.get(id).name;\n  return map.get(id);\n}"],
  ['a handler with one request', 'fine', "export async function handleSubmit(form) {\n  const res = await fetch('/api/orders', { method: 'POST', body: form });\n  return res.json();\n}"],
];

(async () => {
  const out = [];
  for (const [name, truth, code] of EXAMPLES) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caching-'));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), `${code}\n`);
    const log = console.log; console.log = () => {};
    let study11; try { study11 = await scanDirectory(dir, path.join(dir, 'out.json')); } finally { console.log = log; }
    const report = core.analyzeDirectory({ targetPath: dir, categories: ['caching'] }, registry);
    fs.rmSync(dir, { recursive: true });
    out.push({ name, truth, code, study11: [...new Set(study11.map((i) => i.category))], core_engine: [...new Set(report.issues.map((i) => i.rule))] });
  }
  fs.writeFileSync(path.join(__dirname, '..', 'results', `detector-check${process.argv[2] ? `-${process.argv[2]}` : ''}.json`), `${JSON.stringify(out, null, 1)}\n`);
  for (const o of out) console.log([o.truth, o.name, o.study11.join('+') || '-', o.core_engine.join('+') || '-'].join(' | '));
  for (const [who, key] of [['Study 11', 'study11'], ['core-engine', 'core_engine']]) {
    const n = (t) => out.filter((o) => o.truth === t), hit = (t) => n(t).filter((o) => o[key].length).length;
    console.log(`${who}: reports ${hit('twice')} of ${n('twice').length} that run twice, ${hit('fine')} of ${n('fine').length} fine ones`);
  }
})();
