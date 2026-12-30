#!/usr/bin/env node
/**
 * Two of the loops shown in the article, at the sizes named there. The code is the projects'
 * own, on made-up rows that come out of JSON.parse, as a database driver would make them.
 *
 * Usage: node runtime/article.js   Writes results/article.json. About a minute.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
let seed = 20261231;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const id = () => Array.from({ length: 21 }, () => letters[Math.floor(random() * letters.length)]).join('');
const rows = (x) => JSON.parse(JSON.stringify(x));

const CASES = {
  // activepieces f63b3eb, packages/server/api/src/app/tables/record/record.service.ts:112
  'activepieces, records of a table, 10 fields': {
    sizes: [100, 1000, 10000],
    data(n) {
      const fields = Array.from({ length: 10 }, id);
      const records = Array.from({ length: n }, () => ({ id: id() }));
      return rows({ records, cells: records.flatMap((r) => fields.map((f) => ({ recordId: r.id, fieldId: f, value: 'x' }))) });
    },
    before: ({ records, cells }) => records.map((record) => cells.filter((cell) => cell.recordId === record.id)),
    after({ records, cells }) {
      const by = new Map();
      for (const cell of cells) {
        const group = by.get(cell.recordId);
        if (group) group.push(cell);
        else by.set(cell.recordId, [cell]);
      }
      return records.map((record) => by.get(record.id) ?? []);
    },
  },
  // kibana 9e28b5c, get_path_to_flattened_bucket_map.ts:14
  'kibana, map of index buckets': {
    sizes: [100, 1000, 10000],
    data: (n) => rows(Array.from({ length: n }, () => ({ pattern: 'logs-*', indexName: id(), docsCount: 1, sizeInBytes: 1 }))),
    before: (buckets) => buckets.reduce((acc, { pattern, indexName, ...remaining }) => ({ ...acc, [`${pattern}${indexName}`]: { pattern, indexName, ...remaining } }), {}),
    after: (buckets) => buckets.reduce((acc, { pattern, indexName, ...remaining }) => { acc[`${pattern}${indexName}`] = { pattern, indexName, ...remaining }; return acc; }, {}),
  },
};

const time = (fn, data) => { const t = process.hrtime.bigint(); fn(data); return Number(process.hrtime.bigint() - t) / 1e6; };
const median = (fn, data) => {
  const first = time(fn, data), runs = first > 2000 ? 3 : 15;
  const times = [first, ...Array.from({ length: runs - 1 }, () => time(fn, data))].sort((a, b) => a - b);
  return Number(times[Math.floor(runs / 2)].toPrecision(3));
};

const out = { node: process.version, cases: {} };
for (const [name, c] of Object.entries(CASES)) {
  out.cases[name] = {};
  for (const n of c.sizes) {
    const data = c.data(n);
    if (n <= 1000) assert.deepStrictEqual(c.after(data), c.before(data));
    const before_ms = median(c.before, data), after_ms = median(c.after, data);
    out.cases[name][n] = { before_ms, after_ms };
    console.log(name, n, before_ms, after_ms);
  }
}
fs.writeFileSync(path.join(__dirname, '..', 'results', 'article.json'), JSON.stringify(out, null, 1) + '\n');
