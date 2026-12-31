/** Which set a repository is in. See eval/criteria.md, Process. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const apps = new Set(fs.readFileSync(path.join(__dirname, '..', '..', '08-loops', 'data', 'apps-corpus.tsv'), 'utf8').split('\n').map((l) => l.split('\t')).filter((c) => c[6] === 'in').map((c) => c[0].toLowerCase()));
const even = (repo) => crypto.createHash('sha256').update(repo.toLowerCase()).digest()[0] % 2 === 0;
/** The sets of a repository in Study 08's corpus: an application of the loops story is always tuning. */
const study08 = (repo) => (apps.has(repo.toLowerCase()) || even(repo) ? 'tune' : 'held-out');
module.exports = { apps, study08 };
if (require.main === module) {
  const n = {}; for (const l of fs.readFileSync(path.join(__dirname, '..', 'data', 'study08-commits.tsv'), 'utf8').trim().split('\n').slice(1)) { const s = study08(l.split('\t')[0]); n[s] = (n[s] || 0) + 1; }
  console.log(n);
}
