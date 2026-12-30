#!/usr/bin/env node
/**
 * The second corpus: applications, from the repositories stories 03 to 07 have a commit
 * for. The rule is in eval/criteria.md (second corpus). data/apps-considered.tsv holds
 * the judgement (is it an application?); the two mechanical checks are made here.
 *
 * Usage: WORK=<dir outside git> node scripts/build-apps.js
 * Env:   STORIES  the stories/ directory (default: the one this is in)
 * Writes data/apps-corpus.tsv: every candidate judged an application, with the outcome.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HERE = path.join(__dirname, '..');
const STORIES = process.env.STORIES || path.join(HERE, '..');
const { NOT_PRODUCT, walk } = require('./paths');
const SEED = 20261230;

const table = (f) => {
  const [h, ...l] = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map((x) => x.split('\t'));
  return l.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i] || ''])));
};
// Newest scan first.
const pinned = new Map();
for (const [file, repo, commit] of [
  ['07-redos/data/study10-commits.tsv', 'scanned_repo', 'commit'],
  ['05-resource-leaks/data/study06-commits.tsv', 'repo', 'candidate_commit'],
  ['06-memory-leaks/data/study03-commits.tsv', 'repo', 'candidate_commit'],
  ['04-blocking-io/data/study02-commits.tsv', 'repo', 'candidate_commit'],
  ['03-large-payloads/data/study09-commits.tsv', 'repo', 'commit'],
]) for (const r of table(path.join(STORIES, file))) {
  const k = r[repo].toLowerCase();
  if (!pinned.has(k)) pinned.set(k, []);
  if (/^[0-9a-f]{40}$/.test(r[commit])) pinned.get(k).push({ story: file.slice(0, 2), commit: r[commit] });
}
const DB = /^(pg|pg-promise|postgres|mysql2?|mariadb|mongodb|mongoose|mongojs|monk|mongoskin|sequelize|sequelize-typescript|typeorm|knex|objection|bookshelf|kysely|drizzle-orm|better-sqlite3|sqlite3|@prisma\/client|@mikro-orm\/.+|@elastic\/elasticsearch|@clickhouse\/client|ueberdb2|redbean-node|slonik|@silverhand\/slonik|@neondatabase\/serverless)$/;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.symlinks=false', ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();

function mulberry32(s) { return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const out = [];
for (const r of table(path.join(HERE, 'data', 'apps-considered.tsv')).filter((x) => x.judged === 'app')) {
  const o = { repo: r.repo, commit: '', committed_at: '', from_story: '', product_files: '', database: '', outcome: '', half: '' };
  out.push(o);
  const pins = pinned.get(r.repo.toLowerCase()) || [];
  const dir = path.join(process.env.WORK, r.repo.replace('/', '__'));
  try {
    if (!fs.existsSync(path.join(dir, '.git'))) { fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q'); git(dir, 'remote', 'add', 'origin', `https://github.com/${r.repo}`); }
    let dates = [];
    for (const p of pins) {
      try { git(dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', p.commit); dates.push({ ...p, at: git(dir, 'log', '-1', '--format=%cI', p.commit) }); } catch { /* gone */ }
    }
    if (!dates.length) { o.outcome = pins.length ? 'commit not on GitHub any more' : 'no commit in the earlier stories'; console.log(o.repo, o.outcome); continue; }
    dates.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    Object.assign(o, { commit: dates[0].commit, committed_at: dates[0].at, from_story: dates[0].story });
    const tree = git(dir, 'ls-tree', '-r', '--name-only', o.commit).split('\n');
    const product = tree.filter((f) => /\.(js|ts|jsx|tsx|mjs)$/.test(f) && !/(^|\/)(node_modules|dist|build)\//.test(f) && !NOT_PRODUCT.test(f));
    o.product_files = product.length;
    const found = new Set();
    for (const f of tree.filter((x) => /(^|\/)package\.json$/.test(x) && !/node_modules/.test(x) && !NOT_PRODUCT.test(x))) {
      try { const j = JSON.parse(git(dir, 'show', `${o.commit}:${f}`)); for (const d of Object.keys({ ...j.dependencies, ...j.optionalDependencies })) if (DB.test(d)) found.add(d); } catch { /* not valid JSON */ }
    }
    for (const f of tree.filter((x) => /(^|\/)\.meteor\/packages$/.test(x))) if (/^mongo\b/m.test(git(dir, 'show', `${o.commit}:${f}`))) found.add('meteor mongo');
    o.database = [...found].sort().join(' ');
    o.outcome = !found.size ? 'no JavaScript database client' : product.length < 100 ? 'under 100 product files' : 'in';
    if (o.outcome === 'in') git(dir, 'checkout', '-q', '-f', o.commit);
  } catch (e) { o.outcome = `failed: ${String(e.stderr || e.message).split('\n')[0].slice(0, 80)}`; }
  console.log(o.repo, o.product_files, o.outcome, o.database);
}
const rnd = mulberry32(SEED);
const inn = out.filter((o) => o.outcome === 'in').sort((a, b) => (a.repo.toLowerCase() < b.repo.toLowerCase() ? -1 : 1));
for (let i = inn.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [inn[i], inn[j]] = [inn[j], inn[i]]; }
inn.forEach((o, i) => { o.half = i < Math.ceil(inn.length / 2) ? 'tune' : 'held-out'; });
const head = Object.keys(out[0]);
fs.writeFileSync(path.join(HERE, 'data', 'apps-corpus.tsv'), [head, ...out.map((r) => head.map((c) => r[c]))].map((r) => r.join('\t')).join('\n') + '\n');
console.log(inn.length, 'in');
