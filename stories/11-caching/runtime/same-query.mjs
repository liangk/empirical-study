#!/usr/bin/env node
/**
 * Which queries does one request send more than once? Counts them per request, over all functions, with
 * AsyncLocalStorage around node-postgres. This is the code in the article, with a small application to try it on:
 *
 *   /twice   a middleware loads the user, and the handler loads it again
 *   /once    one query
 *   /knex    the same through a query builder
 *
 * One request at a time, then 15 at once. At once, some are missed: a query that waits for a free connection
 * in pg's pool runs in the context of the request that gives the connection back.
 *
 * Needs a PostgreSQL with a table users(id int, name text), and express, pg and knex installed next to it.
 * Usage: PGHOST=... PGPORT=... PGUSER=... PGDATABASE=... node runtime/same-query.mjs     writes results/same-query.json
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(`${process.env.TOOLS || process.cwd()}/x.js`);
const express = require('express'), pg = require('pg'), knexLib = require('knex');

const requests = new AsyncLocalStorage();
const query = pg.Client.prototype.query;
pg.Client.prototype.query = function (sql, values, ...rest) {
  const seen = requests.getStore();
  const key = JSON.stringify([sql.text ?? sql, sql.values ?? values]);
  if (seen) seen.set(key, (seen.get(key) ?? 0) + 1);
  return query.call(this, sql, values, ...rest);
};

const app = express(); const log = [];
app.use((req, res, next) => {
  const seen = new Map();
  res.on('finish', () => {
    for (const [sql, n] of seen) if (n > 1) log.push(`${req.method} ${req.path}: ${n}x ${sql}`);
  });
  requests.run(seen, next);
});

const pool = new pg.Pool({ max: 1 }), knex = knexLib({ client: 'pg', connection: {}, pool: { min: 0, max: 1 } });
const load = (id) => pool.query('SELECT * FROM users WHERE id = $1', [id]);
const auth = async (req, res, next) => { req.user = (await load(1)).rows[0]; next(); };
app.get('/twice', auth, async (req, res) => { const { rows } = await load(1); res.json(rows[0]); });
app.get('/once', async (req, res) => { const { rows } = await load(1); res.json(rows[0]); });
app.get('/knex', async (req, res) => { const a = await knex('users').where({ id: 1 }).first(); const b = await knex('users').where({ id: 1 }).first(); res.json([a, b]); });
const server = app.listen(0, async () => {
  const at = `http://127.0.0.1:${server.address().port}`;
  const paths = ['/twice', '/once', '/knex'];
  const wait = () => new Promise((ok) => setTimeout(ok, 200));
  for (const p of paths) await fetch(at + p);
  await wait(); const oneByOne = log.splice(0);
  await Promise.all(Array.from({ length: 15 }, (_, i) => fetch(at + paths[i % 3])));
  await wait(); const atOnce = {}; for (const l of log) atOnce[l] = (atOnce[l] || 0) + 1;
  const out = { oneByOne, atOnce: { requests: 15, twiceShouldGive: 5, found: atOnce } };
  fs.writeFileSync(new URL('../results/same-query.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
});
