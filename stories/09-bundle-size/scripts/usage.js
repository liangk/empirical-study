/**
 * Every place in a file that imports one of the given packages, and what is done with it.
 * Reads the syntax tree and the scopes, so a name that is only a type, or is shadowed, does not count.
 */
const fs = require('fs');
const path = require('path');
const BABEL = path.dirname(path.resolve(process.env.CORE_ENGINE));
const from = (m) => require(require.resolve(m, { paths: [BABEL] }));
const parser = from('@babel/parser');
const traverse = from('@babel/traverse').default;

/** Vue and Svelte: the script blocks, on their own lines. */
function script(file, text) {
  if (!/\.(vue|svelte)$/.test(file)) return text;
  let out = text.replace(/[^\n]/g, ' ');
  for (const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    const at = m.index + m[0].indexOf('>') + 1;
    out = out.slice(0, at) + m[1] + out.slice(at + m[1].length);
  }
  return out;
}
function parse(text) {
  for (const types of ['typescript', 'flow']) {
    try { return parser.parse(text, { sourceType: 'unambiguous', plugins: ['jsx', types, 'decorators-legacy', 'decoratorAutoAccessors'], errorRecovery: true }); } catch { /* next */ }
  }
  return null;
}
const TYPE_PARENT = /^(TSTypeReference|TSQualifiedName|TSTypeQuery|TSExpressionWithTypeArguments|TSInterfaceHeritage|TSClassImplements|TSImportEqualsDeclaration|GenericTypeAnnotation|QualifiedTypeIdentifier|TypeofTypeAnnotation|InterfaceExtends)$/;

/**
 * [{ line, source, form, imported, members, chain, escapes, typeOnly }]
 *   form      default | namespace | named | require | dynamic | side-effect | re-export
 *   members   for default, namespace and require: the members read by name. For named: the imported name
 *   chain     the binding itself is called, as in _(x)
 *   escapes   the whole object is used in some other way: X[name], f(X), { ...X }
 */
function usage(file, wanted, text = fs.readFileSync(file, 'utf8')) {
  if (![...wanted].some((w) => text.includes(w))) return [];
  const ast = parse(script(file, text));
  if (!ast) return [];
  const base = (s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]);
  const is = (s) => typeof s === 'string' && wanted.has(base(s));
  const out = [];
  const look = (scope, name, rec) => {
    const b = scope.getBinding(name);
    const members = new Set();
    let value = false;
    // References in types are not in referencePaths for a value binding, so both lists are read.
    for (const p of b ? b.referencePaths : []) {
      const parent = p.parentPath;
      if (TYPE_PARENT.test(parent.node.type)) continue;
      if (parent.isExportSpecifier() || parent.isExportDefaultDeclaration()) { value = true; rec.escapes = true; continue; }
      value = true;
      if ((parent.isMemberExpression() || parent.isOptionalMemberExpression()) && parent.node.object === p.node) {
        if (!parent.node.computed) members.add(parent.node.property.name);
        else if (parent.node.property.type === 'StringLiteral') members.add(parent.node.property.value);
        else { rec.escapes = true; rec.lookup = true; }
      } else if (parent.isJSXMemberExpression()) members.add(parent.node.property.name);
      else if (parent.isVariableDeclarator() && parent.node.init === p.node && parent.node.id.type === 'ObjectPattern' && parent.node.id.properties.every((x) => x.type === 'ObjectProperty' && !x.computed)) for (const x of parent.node.id.properties) members.add(x.key.name ?? x.key.value);
      else if ((parent.isCallExpression() || parent.isNewExpression() || parent.isTaggedTemplateExpression()) && (parent.node.callee === p.node || parent.node.tag === p.node)) rec.chain = true;
      else rec.escapes = true;
    }
    rec.members = [...members];
    rec.value = value;
  };
  try {
    traverse(ast, {
      ImportDeclaration(p) {
        const s = p.node.source.value;
        if (!is(s)) return;
        const line = p.node.loc.start.line;
        if (p.node.importKind === 'type' || p.node.importKind === 'typeof') { out.push({ line, source: s, form: 'type', members: [], typeOnly: true }); return; }
        if (!p.node.specifiers.length) out.push({ line, source: s, form: 'side-effect', members: [] });
        for (const x of p.node.specifiers) {
          const form = x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? 'namespace' : 'named';
          const rec = { line, source: s, form, local: x.local.name, members: [] };
          look(p.scope, x.local.name, rec);
          if (form === 'named') { rec.imported = x.imported.name ?? x.imported.value; rec.used = rec.members; if (rec.imported === 'default') rec.form = 'default'; else { rec.members = [rec.imported]; delete rec.chain; delete rec.escapes; delete rec.lookup; } delete rec.used; }
          // TypeScript drops an import whose name is never used as a value. In a template (Vue, Svelte) we cannot see the use.
          rec.typeOnly = x.importKind === 'type' || (!rec.value && /\.[cm]?tsx?$/.test(file));
          delete rec.value;
          out.push(rec);
        }
      },
      CallExpression(p) {
        const c = p.node.callee, a = p.node.arguments[0];
        if (!a || a.type !== 'StringLiteral' || !is(a.value)) return;
        const line = p.node.loc.start.line;
        if (c.type === 'Import') { out.push({ line, source: a.value, form: 'dynamic', members: [] }); return; }
        if (c.type !== 'Identifier' || c.name !== 'require' || p.scope.getBinding('require')) return;
        const rec = { line, source: a.value, form: 'require', members: [] };
        const up = p.parentPath;
        if (up.isVariableDeclarator() && up.node.id.type === 'Identifier') { rec.local = up.node.id.name; look(up.scope, up.node.id.name, rec); delete rec.value; }
        else if (up.isVariableDeclarator() && up.node.id.type === 'ObjectPattern') rec.members = up.node.id.properties.map((x) => x.key?.name).filter(Boolean);
        else if (up.isMemberExpression() && !up.node.computed) rec.members = [up.node.property.name];
        else rec.escapes = true;
        out.push(rec);
      },
      ExportNamedDeclaration(p) { if (p.node.source && is(p.node.source.value)) out.push({ line: p.node.loc.start.line, source: p.node.source.value, form: 're-export', typeOnly: p.node.exportKind === 'type', members: p.node.specifiers.map((x) => x.local?.name).filter(Boolean) }); },
      ExportAllDeclaration(p) { if (is(p.node.source.value)) out.push({ line: p.node.loc.start.line, source: p.node.source.value, form: 're-export', typeOnly: p.node.exportKind === 'type', escapes: true, members: [] }); },
    });
  } catch { return out; }
  return out;
}
module.exports = { usage, script, parse, traverse };
