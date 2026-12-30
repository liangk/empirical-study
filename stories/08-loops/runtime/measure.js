#!/usr/bin/env node
/**
 * Condition 1, measured. The scans, copies and repeats labelled `tp`, as minimal copies of
 * the projects' own loops on made-up data, against the fix named in the label. Both must give
 * the same output. A fix that is not at least twice as fast at 1,000 makes the place
 * `fp-cheap` (eval/criteria.md).
 *
 * `n` is the size of both sides of a scan, or of the one collection copied. Each time is the
 * median of 15 runs after warm-up.
 *
 * Usage: node runtime/measure.js   Writes results/measure.json.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const id = (i) => `id-${(i * 2654435761 % 4294967296).toString(36)}-${i}`;

const CASES = {
  P007: { // rollup ModuleLoader: every entry module searches the entry modules so far
    data: (n) => range(n, (i) => ({ id: id(i) })),
    before(ms) { const out = []; for (const [i, m] of ms.entries()) { const e = out.find((x) => x.module === m); if (e) e.index = Math.min(e.index, i); else out.push({ index: i, module: m }); } return out; },
    after(ms) { const out = [], by = new Map(); for (const [i, m] of ms.entries()) { const e = by.get(m); if (e) e.index = Math.min(e.index, i); else { const x = { index: i, module: m }; out.push(x); by.set(m, x); } } return out; },
  },
  P014: { // LobeChat togetherai: every provider model searches the built-in list, lower-casing both
    data: (n) => ({ models: range(n, (i) => ({ id: `Org/Model-${i * 2}` })), known: range(n, (i) => ({ id: `org/model-${i}`, ctx: i })) }),
    before: ({ models, known }) => models.map((m) => (known.find((k) => m.id.toLowerCase() === k.id.toLowerCase()) || {}).ctx),
    after({ models, known }) { const by = new Map(); for (const k of known) { const key = k.id.toLowerCase(); if (!by.has(key)) by.set(key, k); } return models.map((m) => (by.get(m.id.toLowerCase()) || {}).ctx); },
  },
  P048: { // Infisical secret-import-service: which secrets use another secret of the folder
    data: (n) => range(n, (i) => ({ secretKey: `KEY_${i}`, secretValue: i % 10 ? `postgres://user:pass@host-${i}/db` : `x-\${KEY_${(i + 7) % n}}` })),
    before: (ss) => ss.flatMap((s) => ss.filter((o) => o.secretKey !== s.secretKey && s.secretValue.includes(`\${${o.secretKey}}`)).map((o) => [s.secretKey, o.secretKey])),
    after(ss) { const at = new Map(ss.map((s, i) => [s.secretKey, i])); return ss.flatMap((s) => [...new Set([...s.secretValue.matchAll(/\$\{([^{}]+)\}/g)].map((m) => m[1]))].filter((k) => k !== s.secretKey && at.has(k)).sort((a, b) => at.get(a) - at.get(b)).map((k) => [s.secretKey, k])); },
  },
  P065: { // cal.com getEventTypeById: every child event type searches the team's members
    data: (n) => ({ children: range(n, (i) => ({ owner: { id: n - i } })), members: range(n, (i) => ({ user: { id: i + 1 }, role: i % 3 ? 'MEMBER' : 'ADMIN' })) }),
    before: ({ children, members }) => children.map((c) => (members.find((m) => m.user.id === c.owner.id) || {}).role || 'MEMBER'),
    after({ children, members }) { const by = new Map(); for (const m of members) if (!by.has(m.user.id)) by.set(m.user.id, m); return children.map((c) => (by.get(c.owner.id) || {}).role || 'MEMBER'); },
  },
  P075: { // trigger.dev TreeView: expanding a level, every node searches the nodes to expand
    data: (n) => ({ nodes: Object.fromEntries(range(n, (i) => [id(i), { expanded: false }])), open: range(n, (i) => i).filter((i) => i % 2).map((i) => ({ id: id(i) })) }),
    before: ({ nodes, open }) => Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { ...v, expanded: open.find((n) => n.id === k) ? true : v.expanded }])),
    after({ nodes, open }) { const s = new Set(open.map((n) => n.id)); return Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { ...v, expanded: s.has(k) ? true : v.expanded }])); },
  },
  P079: { // n8n Merge: all matching rows, concatenated one by one (P109 is the same shape)
    data: (n) => range(n, (i) => ({ json: { a: 1, i } })),
    before: (d) => d.reduce((acc, e, i) => (e.json.a === 1 ? acc.concat({ entry: e, index: i }) : acc), []),
    after(d) { const out = []; d.forEach((e, i) => { if (e.json.a === 1) out.push({ entry: e, index: i }); }); return out; },
  },
  P111: { // Kibana data quality: a map of index buckets, copied for each
    data: (n) => range(n, (i) => ({ pattern: 'logs-*', indexName: id(i), docs: i })),
    before: (b) => b.reduce((acc, { pattern, indexName, ...rest }) => ({ ...acc, [`${pattern}${indexName}`]: { pattern, indexName, ...rest } }), {}),
    after(b) { const out = {}; for (const { pattern, indexName, ...rest } of b) out[`${pattern}${indexName}`] = { pattern, indexName, ...rest }; return out; },
  },
  P112: { // cal.com date-ranges subtract: every range walks the busy times from the first
    data: (n) => ({ src: range(n, (i) => [i * 100, i * 100 + 80]), busy: range(n, (i) => [i * 100 + 20, i * 100 + 30]) }),
    before({ src, busy }) { const out = []; const ex = [...busy].sort((a, b) => a[0] - b[0]); for (const [s, e] of src) { let c = s; for (const x of ex) { if (x[0] >= e) break; if (x[1] <= c) continue; if (x[0] > c) out.push([c, x[0]]); if (x[1] > c) c = x[1]; } if (e > c) out.push([c, e]); } return out; },
    // The first busy time that can matter: the first whose latest end so far is after the start.
    after({ src, busy }) { const out = []; const ex = [...busy].sort((a, b) => a[0] - b[0]); const latest = []; let m = -Infinity; for (const x of ex) latest.push((m = Math.max(m, x[1]))); for (const [s, e] of src) { let c = s, lo = 0, hi = ex.length; while (lo < hi) { const k = (lo + hi) >> 1; if (latest[k] > s) hi = k; else lo = k + 1; } for (let k = lo; k < ex.length; k++) { const x = ex[k]; if (x[0] >= e) break; if (x[1] <= c) continue; if (x[0] > c) out.push([c, x[0]]); if (x[1] > c) c = x[1]; } if (e > c) out.push([c, e]); } return out; },
  },
  P165: { // Kibana ML: every field of a data view searches the list of its fields
    data: (n) => ({ fields: range(n, (i) => ({ name: `host.metric.${i}` })), names: range(n, (i) => `host.metric.${n - i}`) }),
    before: ({ fields, names }) => fields.filter((f) => names.includes(f.name)),
    after({ fields, names }) { const s = new Set(names); return fields.filter((f) => s.has(f.name)); },
  },
  P176: { // Outline import: every document runs a replace for every other
    data: (n) => range(n, (i) => ({ id: id(i), path: `/doc/${i}`, text: `${'Some text. '.repeat(100)}<<${id((i + 3) % n)}>> ${'More text. '.repeat(100)}` })),
    max: 1000,
    before: (docs) => docs.map((d) => { let t = d.text; for (const o of docs) t = t.replace(new RegExp(`<<${o.id}>>`, 'g'), o.path); return t; }),
    after(docs) { const by = new Map(docs.map((d) => [d.id, d.path])); return docs.map((d) => d.text.replace(/<<([^<>]+)>>/g, (all, k) => by.get(k) ?? all)); },
  },
  P179: { // AFFiNE history: the same findIndex for every row
    data: (n) => ({ list: range(n, (i) => ({ timestamp: id(i) })), ts: id(n - 1) }),
    before: ({ list, ts }) => list.map((_, i) => i - list.findIndex((h) => h.timestamp === ts)),
    after({ list, ts }) { const at = list.findIndex((h) => h.timestamp === ts); return list.map((_, i) => i - at); },
  },
  P181: { // Overleaf ChunkTranslator: every change filters all tracked deletions
    data: (n) => ({ ops: range(n, (i) => i * 10 + 5), tracked: range(n, (i) => ({ type: 'delete', start: i * 10, end: i * 10 + 3 })) }),
    before: ({ ops, tracked }) => ops.map((p) => p - Array.from(tracked).filter((t) => t.type === 'delete' && t.start < p).map((t) => (t.end < p ? t.end - t.start : p - t.start)).reduce((a, b) => a + b, 0)),
    after({ ops, tracked }) { const d = tracked.filter((t) => t.type === 'delete'), sum = [0]; for (const t of d) sum.push(sum[sum.length - 1] + t.end - t.start); return ops.map((p) => { let lo = 0, hi = d.length; while (lo < hi) { const k = (lo + hi) >> 1; if (d[k].start < p) lo = k + 1; else hi = k; } if (!lo) return p; const l = d[lo - 1]; return p - (l.end < p ? sum[lo] : sum[lo - 1] + p - l.start); }); },
  },
  P263: { // Wekan multi-selection: adding a list of cards searches the selection for each
    data: (n) => range(n, id),
    before(ids) { const sel = []; ids.forEach((c) => { const at = sel.indexOf(c); if (false && at > -1) sel.splice(at, 1); else sel.push(c); }); return sel; },
    after(ids) { const sel = []; for (const c of ids) sel.push(c); return sel; },
  },
  P282: { // Infisical groups: every group filters all members (a tenth as many groups)
    data: (n) => ({ groups: range(Math.ceil(n / 10), id), members: range(n, (i) => ({ groupId: id(i % Math.ceil(n / 10)), userId: i })) }),
    before({ groups, members }) { const s = new Set(); for (const g of new Set(groups)) for (const m of members.filter((x) => x.groupId === g)) s.add(m.userId); return [...s].sort((a, b) => a - b); },
    after({ groups, members }) { const g = new Set(groups), s = new Set(); for (const m of members) if (g.has(m.groupId)) s.add(m.userId); return [...s].sort((a, b) => a - b); },
  },
  P295: { // AFFiNE delta converter: all text runs copied for each run
    data: (n) => range(n, (i) => ({ insert: `t${i}`, attributes: { bold: i % 2 === 0 } })),
    before: (r) => r.reduce((acc, c) => (acc.length === 0 ? [c] : [...acc, c]), []),
    after(r) { const out = []; for (const c of r) out.push(c); return out; },
  },
  P301: { // Chart.js: every metaset filters all datasets to find its own
    data(n) { const ds = range(n, (i) => ({ i })); return { ds, ms: ds.map((d) => ({ _dataset: d })) }; },
    before({ ds, ms }) { const gone = []; ms.forEach((m, i) => { if (ds.filter((x) => x === m._dataset).length === 0) gone.push(i); }); return gone; },
    after({ ds, ms }) { const s = new Set(ds), gone = []; ms.forEach((m, i) => { if (!s.has(m._dataset)) gone.push(i); }); return gone; },
  },
};

function time(f, d) {
  const until = Date.now() + 400;
  for (let i = 0; i < 200 && Date.now() < until; i++) f(d);
  const t = [];
  const stop = Date.now() + 6000;
  for (let i = 0; i < 15 && (i < 3 || Date.now() < stop); i++) { const s = process.hrtime.bigint(); f(d); t.push(Number(process.hrtime.bigint() - s) / 1e6); }
  return t.sort((a, b) => a - b)[t.length >> 1];
}
const out = { node: process.version, cases: {} };
for (const [k, c] of Object.entries(CASES)) {
  out.cases[k] = {};
  for (const n of [100, 1000, 10000]) {
    if (c.max && n > c.max) continue;
    const d = c.data(n);
    assert.deepStrictEqual(c.after(d), c.before(d), `${k} at ${n}: the fix changes the output`);
    const b = time(c.before, d), a = time(c.after, d);
    out.cases[k][n] = { before_ms: +b.toPrecision(3), after_ms: +a.toPrecision(3), times: +(b / a).toPrecision(3) };
  }
  console.log(k, Object.entries(out.cases[k]).map(([n, r]) => `${n}: ${r.before_ms} -> ${r.after_ms} (${r.times}x)`).join('   '));
}
fs.writeFileSync(path.join(__dirname, '..', 'results', 'measure.json'), JSON.stringify(out, null, 1) + '\n');
