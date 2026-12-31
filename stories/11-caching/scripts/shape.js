/**
 * Two calls with the same text in one function: can both run in one run of it, and does anything between
 * them change what they are given? By structure only. Shared by census.js and places.js.
 */
const at = [process.env.DETECTOR];
const { parse } = require(require.resolve('@babel/parser', { paths: at }));
const traverse = require(require.resolve('@babel/traverse', { paths: at })).default;
const { NOT_PRODUCT } = require('../../10-dom-manipulation/scripts/shape');

const read = (code) => parse(code, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'], errorRecovery: true });
const text = (code, n) => code.slice(n.start, n.end).replace(/\/\*[\s\S]*?\*\/|(?<![:'"`\w])\/\/[^\n]*/g, '').replace(/\s+/g, '').replace(/,(?=[)\]}])/g, '');
const fnOf = (p) => { const f = p.getFunctionParent(); return f ? f.node : null; };
const EXIT = new Set(['ReturnStatement', 'ThrowStatement', 'BreakStatement', 'ContinueStatement']);

/** Does the block that holds `p`, below `top`, always leave the function (or the loop) at its end? */
function leaves(p, top) {
  for (let q = p; q && q.node !== top; q = q.parentPath) {
    if (EXIT.has(q.node.type) && q.node.type !== 'BreakStatement') return true;
    if (q.parentPath && q.parentPath.isBlockStatement() && q.parentPath.node !== top) {
      const body = q.parentPath.node.body; const last = body[body.length - 1];
      if (EXIT.has(last.type)) return true;
    }
    if (q.parentPath && q.parentPath.isSwitchCase() && q.listKey === 'consequent') { const c = q.parentPath.node.consequent; if (EXIT.has(c[c.length - 1].type)) return true; }
  }
  return false;
}
/**
 * 'one path' when the second call can run after the first in the same run of the function; otherwise why not.
 * `a` stands before `b` in the text.
 */
function relation(a, b) {
  const up = (p) => { const l = []; for (let q = p; q; q = q.parentPath) l.push(q); return l; };
  const A = up(a), B = up(b);
  const seen = new Set(A.map((q) => q.node));
  const bi = B.findIndex((q) => seen.has(q.node)); const meet = B[bi]; const ai = A.findIndex((q) => q.node === meet.node);
  const ca = A[ai - 1], cb = B[bi - 1];   // the children of the meeting point that hold a and b
  if (!ca || !cb) return 'nested';
  const t = meet.node.type;
  if ((t === 'IfStatement' || t === 'ConditionalExpression') && ca.key !== 'test' && cb.key !== 'test') return 'other branch';
  if (t === 'SwitchStatement' && ca.key !== 'discriminant') return leaves(a, meet.node) || (ca.node.consequent || []).some((s) => s.type === 'BreakStatement') ? 'other branch' : 'one path';
  if (t === 'LogicalExpression' && meet.node.operator !== '&&') return 'other branch';
  if (t === 'TryStatement' && cb.key === 'handler') return 'retry';
  // The first one is in a branch that leaves before the second
  if (leaves(a, meet.node === ca.parent ? meet.node : meet.node) && ca.node !== a.node && !sameStatement(ca, a)) return 'left before';
  return 'one path';
}
const sameStatement = (child, call) => child.isExpressionStatement() || child.isVariableDeclaration() ? child.node.start <= call.node.start && child.node.end >= call.node.end : false;

module.exports = { read, text, traverse, fnOf, relation, NOT_PRODUCT };
