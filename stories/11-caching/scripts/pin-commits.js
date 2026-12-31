#!/usr/bin/env node
/**
 * Prove that a repository at the commit Study 11 had on disk gives the findings that were published.
 *
 * Unlike the earlier studies, the clones were still there, so the commits are known
 * (commits-on-disk.tsv, read from their .git folders). Study 11's scanner, unchanged, is run at that
 * commit. `pinned` means every finding is the same: file, line, category, signature, occurrences.
 *
 * The scanner stops at the first file in which a name is declared twice, and Study 11 then left the
 * repository out ('error' in its manifest). Those are not scanned here.
 *
 * That file is not in git: without it the commits come from data/study11-commits.tsv.
 *
 * Usage: STUDY11=<folder with results/> DETECTOR=<compiled scanner.js> \
 *        WORK=<dir outside git> node scripts/pin-commits.js one <owner/repo>
 *        ... node scripts/pin-commits.js all      writes data/study11-commits.tsv
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const STUDY = path.resolve(process.env.STUDY11), WORK = path.resolve(process.env.WORK), DETECTOR = path.resolve(process.env.DETECTOR);
const manifest = JSON.parse(fs.readFileSync(path.join(STUDY, 'results/manifest.json'), 'utf8'));
const onDisk = path.join(STUDY, 'commits-on-disk.tsv');
const commits = new Map(fs.readFileSync(fs.existsSync(onDisk) ? onDisk : path.join(__dirname, '..', 'data', 'study11-commits.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')).map(([r, c]) => [r.toLowerCase(), c]));
const repos = manifest.records.filter((r) => r.status !== 'clone-error').map((r) => ({ repo: r.url.replace('https://github.com/', ''), status: r.status, published: r.findings }));
const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.symlinks=false', '-c', 'core.quotepath=off', ...a], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const key = (f) => `${f.file}:${f.line}:${f.category}:${f.occurrenceCount}:${f.signature}`;

async function run({ repo, status, published }) {
  const dir = path.join(WORK, repo.replace('/', '__'));
  const o = { repo, commit: commits.get(repo.toLowerCase()) || '', findings_published: published, findings: '', matched: '', status: '' };
  try {
    if (!o.commit) throw new Error('no commit on disk');
    if (!fs.existsSync(path.join(dir, '.git'))) {
      fs.mkdirSync(dir, { recursive: true });
      git(dir, 'init', '-q'); git(dir, 'remote', 'add', 'origin', `https://github.com/${repo}`);
      git(dir, 'sparse-checkout', 'set', '--no-cone', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mts', '*.mjs', '*.cjs', 'package.json', '*.prisma');
      git(dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', o.commit);
      git(dir, 'checkout', '-q', '-f', 'FETCH_HEAD');
    }
    if (status === 'error') { o.status = 'left out by the study'; return o; }
    const log = console.log; console.log = () => {};
    const tmp = path.join(os.tmpdir(), `s11-${process.pid}.json`);
    let got; try { got = await require(DETECTOR).scanDirectory(dir, tmp); } finally { console.log = log; fs.rmSync(tmp, { force: true }); }
    const all = JSON.parse(fs.readFileSync(path.join(STUDY, 'results/cache-opportunities-corpus.json'), 'utf8'));
    const want = all.map((f) => ({ ...f, file: f.file.replace(/\\/g, '/').split('/.repos/')[1] })).filter((f) => f.file.split('/')[0].toLowerCase() === repo.replace('/', '__').toLowerCase()).map((f) => key({ ...f, file: f.file.split('/').slice(1).join('/') }));
    const left = new Map(); for (const k of want) left.set(k, (left.get(k) || 0) + 1);
    let same = 0; for (const f of got) { const k = key({ ...f, file: path.relative(dir, f.file).split(path.sep).join('/') }); if (left.get(k)) { left.set(k, left.get(k) - 1); same++; } }
    Object.assign(o, { findings: got.length, matched: same, status: got.length === want.length && same === want.length ? 'pinned' : 'not_reproduced' });
  } catch (e) { o.status = `failed: ${String(e.stderr || e.message).trim().split('\n').pop().slice(0, 100)}`; }
  finally { fs.writeFileSync(path.join(WORK, `${repo.replace('/', '__')}.json`), JSON.stringify(o)); }
  return o;
}
if (process.argv[2] === 'one') run(repos.find((r) => r.repo === process.argv[3])).then((o) => console.log(JSON.stringify(o)));
else (async () => {
  const done = (r) => fs.existsSync(path.join(WORK, `${r.repo.replace('/', '__')}.json`));
  const todo = repos.filter((r) => !done(r));
  const next = async () => { for (let r; (r = todo.shift());) await new Promise((ok) => spawn(process.execPath, ['--max-old-space-size=5000', __filename, 'one', r.repo], { stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', ok)); };
  await Promise.all(Array.from({ length: Number(process.env.JOBS || 4) }, next));
  const out = repos.map((r) => (done(r) ? JSON.parse(fs.readFileSync(path.join(WORK, `${r.repo.replace('/', '__')}.json`), 'utf8')) : { repo: r.repo, status: 'no result' }));
  const head = Object.keys(out.find((o) => o.commit));
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'study11-commits.tsv'), [head, ...out.map((r) => head.map((c) => r[c] ?? ''))].map((r) => r.join('\t')).join('\n') + '\n');
  const n = {}; for (const o of out) n[o.status] = (n[o.status] || 0) + 1; console.log(n);
})();
