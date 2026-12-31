#!/usr/bin/env node
/**
 * A held-out set of applications for the caching rule: products with a database that no earlier story has
 * looked at. The list was written down before anything was cloned; every one that passes the two checks of
 * the loops story is in (a database client in the dependencies of a package, at least 100 product files).
 * The commit is the head of the default branch on the day.
 *
 * Usage: NEWAPPS=<dir outside git> node scripts/new-apps.js     writes data/new-apps.tsv
 */
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { NOT_PRODUCT } = require('../../10-dom-manipulation/scripts/shape');
const ROOT = path.resolve(process.env.NEWAPPS);
const LIST = `medusajs/medusa ghostfolio/ghostfolio immich-app/immich karakeep-app/karakeep umami-software/umami dubinc/dub mfts/papermark
langfuse/langfuse openstatusHQ/openstatus boxyhq/saas-starter-kit unkeyed/unkey logto-io/logto civitai/civitai Peppermint-Lab/peppermint lukevella/rallly
linkwarden/linkwarden danny-avila/LibreChat FlowiseAI/Flowise erxes/erxes medplum/medplum teableio/teable automatisch/automatisch botpress/botpress
misskey-dev/misskey Chocobozzz/PeerTube seerr-team/seerr advplyr/audiobookshelf nocobase/nocobase refly-ai/refly midday-ai/midday Dokploy/dokploy
Openpanel-dev/openpanel CapSoftware/Cap plankanban/planka docmost/docmost standardnotes/server hackmdio/codimd hedgedoc/hedgedoc bluesky-social/atproto
evershopcommerce/evershop thedevs-network/kutt Mailtrain-org/mailtrain usertour/usertour Tiledesk/tiledesk-server electerious/Ackee TriliumNext/Trilium
freeCodeCamp/freeCodeCamp codecombat/codecombat actualbudget/actual boxyhq/jackson hcengineering/platform tegonhq/tegon ever-co/ever-demand
sct/overseerr gristlabs/grist-core getredash/redash inventree/InvenTree OneUptime/oneuptime wanderer-org/wanderer pawelmalak/flame
Fallenbagel/jellyseerr koel/koel makerdao/spock payloadcms/payload keystonejs/keystone prisma/studio open-condo-software/condo
Requestly/requestly-proxy Budibase/server amplication/amplication novuhq/dashboard maybe-finance/maybe-archive ItzCrazyKns/Perplexica
simstudioai/sim onlook-dev/onlook mckaywrigley/chatbot-ui supermemoryai/supermemory Mintplex-Labs/anything-llm`.split(/\s+/);
const DB = /^(prisma|@prisma\/client|typeorm|@nestjs\/typeorm|sequelize|sequelize-typescript|mongoose|@nestjs\/mongoose|mongodb|monk|knex|objection|bookshelf|kysely|drizzle-orm|@mikro-orm\/core|pg|pg-promise|postgres|mysql|mysql2|better-sqlite3|sqlite3|sqlite|@libsql\/client|@planetscale\/database|waterline|pouchdb)$/;
// Repositories that an earlier story has a commit for are not new.
const stories = path.join(__dirname, '..', '..');
const known = new Set(['08-loops/data/apps-corpus.tsv', '09-bundle-size/data/second-commits.tsv', '09-bundle-size/data/study07-commits.tsv', '10-dom-manipulation/data/study08-commits.tsv', '11-caching/data/study11-commits.tsv']
  .flatMap((f) => fs.readFileSync(path.join(stories, f), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')[0].toLowerCase())));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const rows = [];
for (const repo of LIST) {
  const dir = path.join(ROOT, repo.replace('/', '__'));
  const row = { repo, commit: '', committed_at: '', product_files: '', database: '', outcome: '' };
  rows.push(row);
  if (known.has(repo.toLowerCase())) { row.outcome = 'known to an earlier story'; continue; }
  if (!fs.existsSync(path.join(dir, '.git'))) {
    const r = spawnSync('git', ['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}`, dir], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 300000 });
    if (r.status !== 0) { row.outcome = 'not found'; continue; }
    git(dir, 'sparse-checkout', 'set', '--no-cone', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mts', '*.mjs', '*.cjs', 'package.json', '*.prisma');
    try { git(dir, 'checkout', '-q', '-f'); } catch (e) { row.outcome = 'not checked out'; continue; }
  }
  const files = git(dir, 'ls-files').split('\n');
  row.commit = git(dir, 'rev-parse', 'HEAD'); row.committed_at = git(dir, 'log', '-1', '--format=%cI');
  row.product_files = files.filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !/\.d\.ts$/.test(f) && !NOT_PRODUCT.test(f)).length;
  const db = new Set();
  for (const p of files.filter((f) => /(^|\/)package\.json$/.test(f) && !NOT_PRODUCT.test(f))) { try { for (const d of Object.keys(JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8')).dependencies || {})) if (DB.test(d)) db.add(d); } catch { /* not JSON */ } }
  row.database = [...db].join(' ');
  row.outcome = !db.size ? 'no database client' : row.product_files < 100 ? 'fewer than 100 files' : 'in';
  process.stderr.write(`${repo} ${row.outcome} ${row.product_files}\n`);
}
const head = Object.keys(rows[0]);
fs.writeFileSync(path.join(__dirname, '..', 'data', 'new-apps.tsv'), [head, ...rows.map((r) => head.map((h) => r[h]))].map((r) => r.join('\t')).join('\n') + '\n');
const n = {}; for (const r of rows) n[r.outcome] = (n[r.outcome] || 0) + 1; console.log(n);
