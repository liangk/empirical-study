/**
 * What a place in a loop looks like, by structure only. Shared by census.js and sample.js.
 */
const { parse } = require(require.resolve('@babel/parser', { paths: [process.env.DETECTOR] }));
const traverse = require(require.resolve('@babel/traverse', { paths: [process.env.DETECTOR] })).default;

const NOT_PRODUCT = /(^|\/)(__?tests?__?|tests?|testing|specs?|e2e|cypress|playwright|__mocks__|mocks?|fixtures?|stories|storybook|\.storybook|examples?|demos?|docs?|documentation|website|sites?\/docs|samples?|playgrounds?|sandbox|benchmarks?|perf|scripts?|tools?|tooling|build|gulp|vendors?|third[-_]?party|3rdparty|external|lib\/external|node_modules|dist|deps|assets\/js\/(lib|vendor)|public\/(js|lib|vendor)|static\/(js|lib|vendor)|legacy-examples|templates?|recipes|bench|gulpfile\.js|types?-tests?)(\/|$)|\.(test|spec|stories|story|bench|min|bundle|e2e|cy)\.[a-z]+$|(^|\/)(jquery|bootstrap|d3|three|vue|react|angular)[-.\d]*(\.min)?\.js$/i;

const LOOPS = new Set(['ForStatement', 'WhileStatement', 'DoWhileStatement', 'ForInStatement', 'ForOfStatement']);
const EACH = new Set(['forEach', 'map', 'filter', 'reduce', 'reduceRight', 'find', 'findIndex', 'some', 'every', 'flatMap', 'each']);
const READS = new Set(['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'offsetParent', 'clientWidth', 'clientHeight', 'clientTop', 'clientLeft', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft', 'innerText']);
const READ_CALLS = new Set(['getBoundingClientRect', 'getClientRects', 'getBBox', 'getComputedTextLength', 'elementFromPoint', 'scrollIntoView', 'scrollTo', 'focus']);
const INSERTS = new Set(['appendChild', 'insertBefore', 'removeChild', 'replaceChild', 'insertAdjacentElement', 'insertAdjacentHTML', 'insertAdjacentText', 'append', 'prepend', 'replaceWith', 'replaceChildren', 'before', 'after', 'remove']);
const TEXT = new Set(['innerHTML', 'outerHTML', 'textContent', 'innerText']);
const name = (n) => !n ? '' : n.type === 'Identifier' ? n.name : n.type === 'ThisExpression' ? 'this' : n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression' ? `${name(n.object)}.${n.computed ? '[]' : n.property.name || '#'}` : n.type === 'CallExpression' ? `${name(n.callee)}()` : n.type === 'TSNonNullExpression' || n.type === 'TSAsExpression' ? name(n.expression) : `<${n.type}>`;
const prop = (n) => (n && (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') && !n.computed ? n.property.name : '');

/** The nearest loop around `path` that runs it once per pass: a loop statement's body, or the callback of an array method. */
function loopOf(path) {
  for (let p = path; p.parentPath; p = p.parentPath) {
    const up = p.parentPath;
    if (LOOPS.has(up.node.type) && (p.key === 'body' || (p.key === 'test' && up.node.type !== 'ForInStatement') || p.key === 'update')) return { path: up, kind: up.node.type, body: up, where: p.key };
    if (p.isFunction()) {
      const call = up.isCallExpression() && p.listKey === 'arguments' ? up : null;
      const m = call && prop(call.node.callee);
      if (m && EACH.has(m)) return { path: call, kind: m, body: p, where: 'body' };
      return null;
    }
  }
  return null;
}

/** Reads and writes of the page in one loop, functions that are only defined there left out. */
function operations(loop) {
  const reads = [], writes = [];
  const add = (list, node, kind, on, what) => list.push({ kind, on, what, line: node.loc && node.loc.start.line, pos: node.start });
  const visit = {
    noScope: true,
    Function(p) {
      if (p === loop.body) return;
      const call = p.parentPath.isCallExpression() && p.listKey === 'arguments' ? prop(p.parentPath.node.callee) : '';
      if (!EACH.has(call)) p.skip();
    },
    AssignmentExpression(p) {
      const l = p.node.left; if (l.type !== 'MemberExpression') return;
      const k = l.computed ? '[]' : l.property.name;
      if (prop(l.object) === 'style') add(writes, p.node, 'style', name(l.object.object), k);
      else if (TEXT.has(k)) add(writes, p.node, p.node.operator === '+=' ? 'rebuild' : 'html', name(l.object), k);
      else if (k === 'cssText') add(writes, p.node, 'style', name(l.object), k);
      else if (k === 'className' || k === 'hidden') add(writes, p.node, 'class', name(l.object), k);
      else if (k === 'scrollTop' || k === 'scrollLeft') add(writes, p.node, 'scroll', name(l.object), k);
    },
    'MemberExpression|OptionalMemberExpression'(p) {
      const k = prop(p.node); if (!READS.has(k)) return;
      if (p.parentPath.isAssignmentExpression() && p.key === 'left' && p.parent.operator === '=') return;
      add(reads, p.node, 'geometry', name(p.node.object), k);
    },
    CallExpression(p) {
      const c = p.node.callee, k = prop(c) || (c.type === 'Identifier' ? c.name : '');
      const on = c.type === 'MemberExpression' ? name(c.object) : '';
      if (READ_CALLS.has(k) && on) add(reads, p.node, 'geometry', on, `${k}()`);
      else if (k === 'getComputedStyle') add(reads, p.node, 'computed', name(p.node.arguments[0]), 'getComputedStyle()');
      else if (INSERTS.has(k) && on) add(writes, p.node, 'insert', on, `${k}()`);
      else if (c.type === 'MemberExpression' && prop(c.object) === 'classList' && ['add', 'remove', 'toggle'].includes(k)) add(writes, p.node, 'class', name(c.object.object), `classList.${k}()`);
      else if (c.type === 'MemberExpression' && prop(c.object) === 'style' && ['setProperty', 'removeProperty'].includes(k)) add(writes, p.node, 'style', name(c.object.object), `style.${k}()`);
      else if (k === 'setAttribute' && on) add(writes, p.node, 'attribute', on, 'setAttribute()');
    },
  };
  loop.path.traverse(visit);
  return { reads, writes };
}
const read = (code) => parse(code, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'], errorRecovery: true });
module.exports = { NOT_PRODUCT, LOOPS, EACH, loopOf, operations, read, traverse, name, prop, READS, READ_CALLS };
