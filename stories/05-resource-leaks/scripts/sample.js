#!/usr/bin/env node
/**
 * Step 2 item 2: draw the labelling samples (eval/criteria.md, "Sampling")
 * and write a context file per location.
 *
 * Usage: KEEP=<dir> node scripts/sample.js
 *
 * Reads results/raw/_split-members.json (split-round0.js) and
 * results/raw/_usable.json. Each sample is drawn from its own bucket with a
 * seeded generator over the sorted population, so the same inputs always
 * give the same samples.
 *
 * A location (repository, file, line) in more than one sample is labelled
 * once: eval/to-label.json lists each distinct location once with the
 * samples it belongs to. eval/context/<id>.txt shows the code around it,
 * read from the kept tree at the scanned commit, with a link to the same
 * lines on GitHub. Neither the context nor to-label.json says which
 * detector reported it or which bucket it came from: the labeller sees the
 * call and the code (eval/criteria.md).
 *
 * Writes eval/sample.json, eval/to-label.json, eval/context/*.txt.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EVAL = path.join(ROOT, 'eval');
const SEED = 20261224;
const WINDOW = 20;

const SAMPLES = {
  A: { size: 40, side: 'core', rule: 'resource/unclosed-connection', bucket: (b) => b === 'module' },
  B: { size: 40, side: 'core', rule: 'resource/unclosed-connection', bucket: (b) => b === 'both' },
  C: { size: 40, side: 'core', rule: 'resource/unclosed-stream', bucket: (b) => b === 'both' },
  D: { size: 40, side: 'study06', rule: 'resource/unclosed-file-handle', bucket: (b) => b === 'logic', method: 'open' },
  E: { size: 25, side: 'core', rule: 'memory/missing-timer-cleanup', bucket: (b) => b.startsWith('logic') },
  F: { size: 25, side: 'study06', rule: 'memory/missing-timer-cleanup', bucket: (b) => b === 'logic' },
  G: { size: 25, side: 'core', rule: 'memory/missing-event-removal', bucket: (b) => b.startsWith('logic') },
  H: { size: 25, side: 'study06', rule: 'memory/missing-event-removal', bucket: (b) => b === 'logic' },
};
// The call each rule is about, shown in the context header.
const CALL = {
  'resource/unclosed-connection': 'connect / createConnection / createPool / getConnection',
  'resource/unclosed-stream': 'createReadStream / createWriteStream',
  'resource/unclosed-file-handle': 'open / openSync',
  'memory/missing-timer-cleanup': 'setTimeout / setInterval',
  'memory/missing-event-removal': 'addEventListener',
};

// mulberry32: small, seedable, good enough for sampling.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const members = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_split-members.json'), 'utf8'));
const usable = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'raw', '_usable.json'), 'utf8')).map((e) => [e.repo, e]));
const key = (m) => `${m.repo}\u0000${m.file}\u0000${m.line}`;

const sample = { seed: SEED, samples: {} };
const locations = new Map();
const random = rng(SEED);
for (const [name, spec] of Object.entries(SAMPLES)) {
  // One entry per location within a sample: two findings on one line are one
  // thing to label.
  const seen = new Set();
  const pop = members
    .filter((m) => m.side === spec.side && m.rule === spec.rule && spec.bucket(m.bucket) && (!spec.method || m.method === spec.method))
    .filter((m) => !seen.has(key(m)) && seen.add(key(m)))
    .sort((a, b) => key(a).localeCompare(key(b)));
  // Partial Fisher-Yates.
  const picked = [];
  const arr = pop.slice();
  for (let i = 0; i < Math.min(spec.size, arr.length); i++) {
    const j = i + Math.floor(random() * (arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
    picked.push(arr[i]);
  }
  sample.samples[name] = { population: pop.length, size: picked.length, rule: spec.rule, side: spec.side, items: [] };
  for (const m of picked) {
    const k = key(m);
    if (!locations.has(k)) locations.set(k, { repo: m.repo, file: m.file, line: m.line, rule: spec.rule, samples: [] });
    locations.get(k).samples.push(name);
    sample.samples[name].items.push({ repo: m.repo, file: m.file, line: m.line });
  }
}

// Ids in a stable order: by repository, file, line.
const toLabel = [...locations.values()].sort((a, b) => key(a).localeCompare(key(b)))
  .map((l, i) => ({ id: `R${String(i + 1).padStart(3, '0')}`, ...l }));
const idOf = new Map(toLabel.map((l) => [key(l), l.id]));
for (const s of Object.values(sample.samples)) for (const it of s.items) it.id = idOf.get(key(it));

fs.mkdirSync(path.join(EVAL, 'context'), { recursive: true });
fs.writeFileSync(path.join(EVAL, 'sample.json'), JSON.stringify(sample, null, 2));
// to-label.json carries no sample names: those say which bucket a location
// came from. eval/sample.json maps ids back to samples after labelling.
fs.writeFileSync(path.join(EVAL, 'to-label.json'), JSON.stringify(toLabel.map(({ id, repo, file, line, rule }) => ({ id, repo, file, line, call: CALL[rule] })), null, 2));

const KEEP = process.env.KEEP;
for (const l of toLabel) {
  const u = usable.get(l.repo);
  const src = KEEP ? path.join(KEEP, l.repo.replace(/\//g, '__'), l.file) : null;
  const lines = src && fs.existsSync(src) ? fs.readFileSync(src, 'utf8').split(/\r?\n/) : null;
  const out = [
    `id:       ${l.id}`,
    `repo:     ${l.repo} @ ${u.commit.slice(0, 12)}`,
    `file:     ${l.file}:${l.line}`,
    `call:     ${CALL[l.rule]}`,
    `url:      ${u.url.replace(/\.git$/, '')}/blob/${u.commit}/${l.file}#L${l.line}`,
  ];
  if (!lines) { out.push('', '(file not in the kept tree)'); fs.writeFileSync(path.join(EVAL, 'context', `${l.id}.txt`), out.join('\n') + '\n'); continue; }
  out.push(`lines in file: ${lines.length}`, '');
  // Enclosing scope: lines above the window that open a function or class at
  // a smaller indent than the call.
  const indent = (s) => s.match(/^\s*/)[0].length;
  const from = Math.max(1, l.line - WINDOW);
  const to = Math.min(lines.length, l.line + WINDOW);
  const scope = [];
  let cur = indent(lines[l.line - 1] || '');
  for (let i = from - 1; i >= 1 && scope.length < 8; i--) {
    const t = lines[i - 1];
    if (!t.trim()) continue;
    if (indent(t) < cur && /(function\b|=>|\bclass\b|^\s*(export\s+)?(default\s+)?(async\s+)?[\w$]+\s*\(.*\)\s*[:{]|constructor\s*\(|\bdescribe\(|\bit\()/.test(t)) {
      scope.unshift(`  ${String(i).padStart(5)} | ${t.slice(0, 160)}`);
      cur = indent(t);
    }
  }
  if (scope.length) out.push('-- enclosing scope (above the window) --', ...scope);
  out.push('-- window --');
  for (let i = from; i <= to; i++) out.push(`${i === l.line ? '>>' : '  '} ${String(i).padStart(5)} | ${(lines[i - 1] || '').slice(0, 200)}`);
  fs.writeFileSync(path.join(EVAL, 'context', `${l.id}.txt`), out.join('\n') + '\n');
}

for (const [n, s] of Object.entries(sample.samples)) console.log(`${n}  ${s.rule} (${s.side})  ${s.size} of ${s.population}`);
console.log(`${toLabel.length} distinct locations -> eval/to-label.json, eval/context/`);
