#!/usr/bin/env node
/**
 * Step 1, for `dom_query_in_loop`: is it the same query on every pass? Then it could move out of the loop.
 * A query on the item itself, or for an id that changes, cannot.
 *
 * Usage: RAW=<folder with census.js's output> WORK=<checkouts> node scripts/same-query.js
 * Writes results/same-query.json.
 */
const fs = require('fs');
const path = require('path');
const { loopOf, read, traverse } = require('./shape');
const list = JSON.parse(fs.readFileSync(path.join(process.env.RAW, 'study08.json'), 'utf8')).findings.filter((f) => f.from === 'study08' && f.category === 'dom_query_in_loop' && f.class !== 'not product');
const files = new Map(); for (const f of list) { const k = `${f.repo}|${f.file}`; files.set(k, [...(files.get(k) || []), f]); }
const n = { all: list.length, sameEveryPass: 0, onTheItem: 0, notOncePerPass: 0, notFound: 0 }; const same = [];
for (const [k, fs_] of files) {
  const [repo, file] = k.split('|');
  const code = fs.readFileSync(path.join(process.env.WORK, repo.replace('/', '__'), file), 'utf8');
  const left = [...fs_];
  let ast; try { ast = read(code); } catch { n.notFound += left.length; continue; }
  const visit = (scoped) => ({
    noScope: !scoped,
    CallExpression(p) {
      const m = p.node.callee.type === 'MemberExpression' && p.node.callee.property.name;
      const i = left.findIndex((f) => f.line === p.node.loc.start.line && f.class === m); if (i < 0) return;
      const f = left.splice(i, 1)[0];
      const loop = loopOf(p); if (!loop) { n.notOncePerPass++; return; }
      let changes = false;
      const from = loop.path.node.start, to = loop.path.node.end;
      const look = (q) => {
        if (q.isThisExpression && q.isThisExpression()) return;
        const b = q.scope && q.scope.getBinding(q.node.name); if (!b) return;
        if (b.path.node.start >= from && b.path.node.end <= to) changes = true;
        if (b.constantViolations.some((v) => v.node.start >= from && v.node.end <= to)) changes = true;
      };
      const parts = [p.get('callee.object'), ...p.get('arguments')];
      for (const a of parts) { if (a.isIdentifier()) look(a); else a.traverse({ Identifier(q) { if (q.key === 'property' && !q.parent.computed) return; look(q); }, CallExpression() { } }); }
      if (changes) n.onTheItem++; else { n.sameEveryPass++; same.push({ repo, file, line: f.line, code: f.code }); }
    },
  });
  try { traverse(ast, visit(true)); } catch { /* a name declared twice */ }
  n.notFound += left.length;
}
fs.writeFileSync(path.join(__dirname, '..', 'results', 'same-query.json'), `${JSON.stringify({ ...n, same }, null, 1)}\n`);
console.log(n); for (const s of same.slice(0, 60)) console.log(s.repo, `${s.file.slice(-60)}:${s.line}`, '|', s.code.slice(0, 110));
