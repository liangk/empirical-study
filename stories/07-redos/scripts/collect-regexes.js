#!/usr/bin/env node
/**
 * Step 1: every regex in the corpus, at the commit Study 10 scanned.
 *
 * For each distinct repository in data/study10-commits.tsv: fetch that commit, read its
 * JavaScript and TypeScript, and record every regex literal and every RegExp() or
 * new RegExp() whose pattern is a constant. Files are read, never run. Study 10's own
 * detector, unchanged, runs over the files it globbed, to check that the published
 * findings come back.
 *
 * Usage: node scripts/collect-regexes.js [--parallel N] [--only index,index]
 * Env:   STUDY10  studies/10-redos with its node_modules
 *        WORK     output directory, not in git (default <tmp>/s07); the source is kept
 *                 in WORK/src/<index>, JavaScript and TypeScript only
 * Writes WORK/regexes/<index>.jsonl and WORK/repo/<index>.json.
 */
const { execFile, fork } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const run = promisify(execFile);

const WORK = path.resolve(process.env.WORK || path.join(os.tmpdir(), 's07'));
const STUDY = path.resolve(process.env.STUDY10 || path.join(__dirname, '..', '..', '..', 'studies', '10-redos'));
const EXT = /\.(js|ts|jsx|tsx|mjs|cjs|mts|cts)$/;
const STUDY_EXT = /\.(js|ts|jsx|tsx)$/;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };

const [head, ...lines] = fs.readFileSync(path.join(__dirname, '..', 'data', 'study10-commits.tsv'), 'utf8').trim().split(/\r?\n/);
const cols = head.split('\t');
const repos = lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v]))).filter((r) => !r.same_as);

async function fetchRepo(r) {
  const dir = path.join(WORK, 'src', r.index);
  if (fs.existsSync(path.join(dir, '.done'))) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' };
  const git = (...a) => run('git', ['-C', dir, ...a], { env, maxBuffer: 1 << 28 });
  await git('init', '-q');
  await git('remote', 'add', 'origin', `https://github.com/${r.scanned_repo}`);
  await git('config', 'core.symlinks', 'false');
  await git('sparse-checkout', 'set', '--no-cone', ...['js', 'ts', 'jsx', 'tsx', 'mjs', 'cjs', 'mts', 'cts'].map((e) => `*.${e}`));
  await git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', r.commit);
  await git('checkout', '-q', 'FETCH_HEAD');
  fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, '.done'), r.commit);
  return dir;
}

function* walk(root, rel = '') {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (['node_modules', 'dist', '.git'].includes(p)) continue; // top level only, as Study 10 ignored them
    if (e.isDirectory()) yield* walk(root, p);
    else if (e.isFile() && EXT.test(e.name)) yield p;
  }
}

// ---------------------------------------------------------------- one repository
async function scan(index) {
  const parser = require('@babel/parser');
  const traverse = require('@babel/traverse').default;
  require(path.join(STUDY, 'node_modules', 'ts-node')).register({ cwd: STUDY, transpileOnly: true, compilerOptions: { module: 'commonjs', moduleResolution: 'node' } });
  const { detectInFile } = require(path.join(STUDY, 'src', 'step3-static-analysis', 'detector', 'redos-detector.ts'));
  const r = repos.find((x) => x.index === index);
  const dir = await fetchRepo(r);
  const out = fs.createWriteStream(path.join(WORK, 'regexes', `${index}.jsonl`));
  const n = { index, repo: r.scanned_repo, commit: r.commit, files: 0, study_files: 0, unparsed: [], regexes: 0, dynamic: 0, study_findings: [] };

  const parse = (code, file) => {
    const ts = /\.[cm]?tsx?$/.test(file);
    const tries = ts ? [['typescript', 'jsx'], ['typescript']] : [['jsx', 'flow'], ['typescript', 'jsx'], ['jsx']];
    for (const plugins of tries) {
      try {
        return parser.parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, allowImportExportEverywhere: true, allowAwaitOutsideFunction: true, allowUndeclaredExports: true, allowNewTargetOutsideFunction: true, allowSuperOutsideMethod: true, plugins: [...plugins, 'decorators-legacy'] });
      } catch { /* next */ }
    }
    return null;
  };
  const constant = (a) => {
    if (a?.type === 'StringLiteral') return a.value;
    if (a?.type === 'TemplateLiteral' && !a.expressions.length) return a.quasis[0].value.cooked;
    if (a?.type === 'TaggedTemplateExpression' && a.tag.type === 'MemberExpression' && a.tag.object.name === 'String' && a.tag.property.name === 'raw' && !a.quasi.expressions.length) return a.quasi.quasis[0].value.raw;
    if (a?.type === 'BinaryExpression' && a.operator === '+') { const [l, q] = [constant(a.left), constant(a.right)]; return l === undefined || q === undefined ? undefined : l + q; }
    if (a?.type === 'RegExpLiteral') return a.pattern;
    return undefined;
  };
  const STRING_METHODS = new Set(['replace', 'replaceAll', 'match', 'matchAll', 'search', 'split']);
  // How the regex is applied, where the call is right there; else null.
  const usedBy = (p) => {
    const par = p.parent;
    if ((par.type === 'MemberExpression' || par.type === 'OptionalMemberExpression') && par.object === p.node && ['test', 'exec'].includes(par.property.name)) return par.property.name;
    if ((par.type === 'CallExpression' || par.type === 'OptionalCallExpression') && par.arguments[0] === p.node && STRING_METHODS.has(par.callee.property?.name)) return par.callee.property.name;
    return null;
  };

  for (const file of walk(dir)) {
    n.files++;
    const code = fs.readFileSync(path.join(dir, file), 'utf8');
    if (STUDY_EXT.test(file) && !/(^|\/)\./.test(file)) { // its glob skips dot folders and files
      n.study_files++;
      for (const f of detectInFile(path.join(dir, file))) n.study_findings.push([file, f.line, f.pattern]);
    }
    const ast = parse(code, file);
    if (!ast) { n.unparsed.push(file); continue; }
    const longest = code.length > 5000 ? code.split('\n').reduce((m, l) => Math.max(m, l.length), 0) : 0;
    const put = (p, source, flags, kind) => {
      n.regexes++;
      out.write(JSON.stringify({ i: index, f: file, l: p.node.loc.start.line, c: p.node.loc.start.column, s: source, g: flags, k: kind, u: usedBy(p), min: longest > 1000 ? 1 : 0 }) + '\n');
    };
    try {
      traverse(ast, {
        noScope: true,
        RegExpLiteral(p) { put(p, p.node.pattern, p.node.flags, 'literal'); },
        'NewExpression|CallExpression'(p) {
          if (p.node.callee.type !== 'Identifier' || p.node.callee.name !== 'RegExp' || !p.node.arguments.length) return;
          const [a, b] = p.node.arguments;
          if (a.type === 'RegExpLiteral' && !b) return; // counted as the literal
          const source = constant(a);
          const flags = b ? constant(b) : '';
          if (source === undefined || flags === undefined) { n.dynamic++; return; }
          put(p, source, flags, 'RegExp');
        },
      });
    } catch (e) { n.unparsed.push(`${file} (${e.message.slice(0, 60)})`); }
  }
  await new Promise((ok) => out.end(ok));
  fs.writeFileSync(path.join(WORK, 'repo', `${index}.json`), JSON.stringify(n));
  return n;
}

if (process.argv[2] === '--child') {
  scan(process.argv[3]).then((n) => { process.send({ regexes: n.regexes, files: n.files, found: n.study_findings.length }); process.exit(0); }, (e) => { process.send({ error: String(e.stderr || e.message).slice(0, 300) }); process.exit(1); });
} else {
  for (const d of ['src', 'regexes', 'repo']) fs.mkdirSync(path.join(WORK, d), { recursive: true });
  const only = arg('--only', '') && new Set(arg('--only', '').split(','));
  const queue = repos.filter((r) => (only ? only.has(r.index) : !fs.existsSync(path.join(WORK, 'repo', `${r.index}.json`))));
  let left = queue.length;
  const next = () => {
    const r = queue.shift();
    if (!r) return;
    let msg = { error: 'no answer' };
    const c = fork(__filename, ['--child', r.index], { execArgv: ['--max-old-space-size=3000'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    c.on('message', (m) => { msg = m; });
    c.on('exit', () => { console.log(`${--left} left  ${r.index} ${r.scanned_repo} ${msg.error ? `ERROR ${msg.error}` : `${msg.files} files, ${msg.regexes} regexes, Study 10: ${msg.found} of ${r.findings}`}`); next(); });
  };
  for (let i = 0; i < Number(arg('--parallel', os.cpus().length)); i++) next();
}
