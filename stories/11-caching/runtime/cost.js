#!/usr/bin/env node
/**
 * What does a call cost that is made twice? The functions that Study 11's findings name most often, and
 * a GET request to a server on the same machine. Node's own functions; made-up inputs.
 * Writes results/cost.json. Times are medians of 15 rounds, in microseconds per call.
 */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const row = JSON.stringify({ id: 1, name: 'Ada Lovelace', email: 'ada@example.com', tags: Array.from({ length: 40 }, (_, i) => `tag-${i}`), address: { street: '1 Example St', city: 'Sydney' }, bio: 'x'.repeat(400) });
const day = new Date(2026, 11, 31);
let sink = 0;
const CALLS = {
  'parseInt': (i) => { sink += parseInt(`${i}42`, 10); },
  'encodeURIComponent': (i) => { sink += encodeURIComponent(`name with spaces ${i}`).length; },
  'new URL': (i) => { sink += new URL(`https://example.com/a/b/${i}?q=1`).pathname.length; },
  'path.normalize': (i) => { sink += path.normalize(`/a/b/../c/${i}/./d`).length; },
  'toISOString': () => { sink += day.toISOString().length; },
  'JSON.parse, 1 KB': () => { sink += JSON.parse(row).tags.length; },
  'sha256, 1 KB': () => { sink += crypto.createHash('sha256').update(row).digest('hex').length; },
  'toLocaleDateString': () => { sink += day.toLocaleDateString('en-AU').length; },
};
// The article's cache: the argument as JSON is the key. Every call here is a hit.
const cache = new Map(); const urls = Array.from({ length: 100 }, (_, i) => `https://example.com/a/b/${i}?q=1`);
for (const u of urls) cache.set(JSON.stringify(u), new URL(u));
CALLS['Map lookup, with JSON.stringify of a URL as the key'] = (i) => { const k = JSON.stringify(urls[i % 100]); if (cache.has(k)) sink += cache.get(k).pathname.length; };
CALLS['new URL, of the same 100'] = (i) => { sink += new URL(urls[i % 100]).pathname.length; };
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
(async () => {
  const out = {};
  for (const [name, f] of Object.entries(CALLS)) {
    const n = 20000; for (let i = 0; i < n; i++) f(i);
    out[name] = +median(Array.from({ length: 15 }, () => { const s = process.hrtime.bigint(); for (let i = 0; i < n; i++) f(i); return Number(process.hrtime.bigint() - s) / n / 1000; })).toFixed(3);
  }
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(row); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const get = async () => { sink += (await (await fetch(url)).json()).tags.length; };
  for (let i = 0; i < 300; i++) await get();
  const rounds = []; for (let k = 0; k < 15; k++) { const s = process.hrtime.bigint(); for (let i = 0; i < 100; i++) await get(); rounds.push(Number(process.hrtime.bigint() - s) / 100 / 1000); }
  out['GET request to the same machine'] = +median(rounds).toFixed(1);
  server.close();
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'cost.json'), `${JSON.stringify({ node: process.version, microseconds: out }, null, 1)}\n`);
  console.log(out, sink > 0);
})();
