#!/usr/bin/env node
/**
 * Step 2: where is every Vue watcher created, and does Vue stop it?
 *
 * Usage: KEEP=<trees> OLD_JS=<...> node scripts/vue-watchers.js
 *
 * A reader pointed out that Study 03 treats Vue's watch() like an effect that
 * needs a manual cleanup, while Vue stops watchers created synchronously in a
 * component's setup, and that VueUse does the same for listeners, timers and
 * observers. Both can be measured on the whole corpus rather than a sample.
 *
 * Reads every file of the Vue repositories Step 1 reproduced, with TypeScript
 * allowed and every <script> block of a .vue file. For each watch() and
 * watchEffect() call it finds the enclosing function that decides whether an
 * effect scope is active when the call runs:
 *
 *   bound    setup            directly in setup() or <script setup>
 *            hook             directly in a lifecycle hook, which Vue runs with
 *                             the instance set
 *            composable       in a use* / create* function outside any callback;
 *                             bound when that is called from setup
 *            scope            in effectScope().run() or a setup store
 *   module   top level of a plain module: once per page
 *   unbound  after-await      after an await in the same function
 *            callback         in a timer, promise, event handler or other callback
 *   other    function         in some other named function: depends on the caller
 *   not-vue  the name comes from elsewhere (chokidar, gulp, a method of an object)
 *
 * Synchronous iteration callbacks (forEach, map ...) and IIFEs are looked
 * through. This says where the watcher is made, not whether it leaks: an unbound
 * watcher on the component's own state goes away with the component.
 *
 * Writes results/vue-watchers.json and results/raw/_watchers.json.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW, tsv, frameworkOf, rawFile } = require('./lib');
const { KEEP, OLD_JS } = process.env;
if (!KEEP || !OLD_JS) { console.error('set KEEP and OLD_JS'); process.exit(2); }
const babel = require(path.join(OLD_JS, '..', '@babel', 'parser'));
const traverse = require(path.join(OLD_JS, '..', '@babel', 'traverse')).default;

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt', 'vendor', '__pycache__', '.cache', '.output', 'out', 'public', 'static', '.angular', '.svelte-kit', 'storybook-static']);
const NON_PRODUCT = /(^|\/)(tests?|__tests__|__mocks__|specs?|e2e|cypress|examples?|docs?|website|scripts|bench(marks?)?|fixtures|__fixtures__|stories|playgrounds?|demos?|samples?|templates?)\/|\.(test|spec|stories|story|min|cy)\./i;
const WATCH = new Set(['watch', 'watchEffect', 'watchPostEffect', 'watchSyncEffect']);
const HOOKS = new Set(['onMounted', 'onBeforeMount', 'onUpdated', 'onBeforeUpdate', 'onActivated', 'onDeactivated', 'onBeforeUnmount', 'onUnmounted', 'onServerPrefetch', 'tryOnMounted', 'tryOnBeforeMount']);
const SYNC = new Set(['forEach', 'map', 'filter', 'reduce', 'some', 'every', 'flatMap', 'find']);
const VUEUSE = ['useEventListener', 'useIntervalFn', 'useTimeoutFn', 'useInterval', 'useTimeout', 'useRafFn', 'useResizeObserver', 'useIntersectionObserver', 'useMutationObserver', 'useElementSize', 'useElementBounding', 'useWindowSize', 'useScroll', 'onClickOutside', 'onKeyStroke', 'useMediaQuery', 'useStorage', 'useLocalStorage', 'useSessionStorage'];
const RAW_API = new Set(['addEventListener', 'setInterval', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver']);
const VUE_SOURCE = /^(vue|vue-demi|@vue\/[\w-]+|#imports|#app|@vueuse\/(core|shared)|@nuxtjs\/composition-api|@vue\/composition-api|nuxt\/app)$/;

const parse = (code, jsxOk) => {
  for (const plugins of jsxOk ? [['typescript', 'jsx', 'decorators-legacy'], ['typescript', 'decorators-legacy']] : [['typescript', 'decorators-legacy']]) {
    try { return babel.parse(code, { sourceType: 'module', allowReturnOutsideFunction: true, allowImportExportEverywhere: true, errorRecovery: true, plugins }); } catch { /* next */ }
  }
  return null;
};
const nameOf = (c) => (c.type === 'Identifier' ? c.name : c.type.endsWith('MemberExpression') && c.property.type === 'Identifier' ? c.property.name : null);

function fnName(p) {
  const n = p.node; const up = p.parentPath?.node;
  return n.id?.name || n.key?.name || (up?.type === 'VariableDeclarator' && up.id.name) || (/Property$/.test(up?.type || '') && up.key?.name) || (up?.type === 'AssignmentExpression' && nameOf(up.left)) || null;
}
/** Is there an await in this function (not a nested one) that ends before pos? */
function awaitBefore(fnPath, pos) {
  const visit = (n) => {
    if (!n || typeof n.type !== 'string' || n.start >= pos) return false;
    if (n.type === 'AwaitExpression' && n.end <= pos) return true;
    if (n !== fnPath.node && /Function|ObjectMethod|ClassMethod/.test(n.type)) return false;
    return Object.keys(n).some((k) => {
      if (k === 'loc' || k.endsWith('Comments')) return false;
      const v = n[k];
      return Array.isArray(v) ? v.some((x) => x && visit(x)) : v && typeof v === 'object' && visit(v);
    });
  };
  return visit(fnPath.node);
}
function place(p, setupScript) {
  let fn = p.getFunctionParent();
  let pos = p.node.start;
  while (fn) {
    if (fn.node.async && awaitBefore(fn, pos)) return ['unbound', 'after-await'];
    const up = fn.parentPath.node;
    if (up.type === 'CallExpression' || up.type === 'OptionalCallExpression') {
      if (up.callee === fn.node) { pos = fn.node.start; fn = fn.getFunctionParent(); continue; }
      const callee = nameOf(up.callee);
      if (SYNC.has(callee)) { pos = fn.node.start; fn = fn.getFunctionParent(); continue; }
      if (HOOKS.has(callee)) return ['bound', 'hook'];
      if (callee === 'defineComponent') return ['bound', 'setup'];
      if (callee === 'defineStore' || (callee === 'run' && up.callee.type === 'MemberExpression')) return ['bound', 'scope'];
      if (/^(create(Shared|Global)|createInjection|createSharedComposable|makeComposable)/.test(callee || '')) return ['bound', 'composable'];
      return ['unbound', 'callback', callee];
    }
    const name = fnName(fn);
    if (name === 'setup') return ['bound', 'setup'];
    if (/^(use|create|provide|define)[A-Z_]/.test(name || '')) return ['bound', 'composable'];
    return ['other', 'function', name];
  }
  return setupScript ? ['bound', 'setup'] : ['module', 'module'];
}

const calls = [];
const adoption = [];
const vueusePlaces = [];
for (const pin of tsv('study03-commits.tsv')) {
  if (pin.same_commit_as || frameworkOf(pin.index) !== 'vue' || !fs.existsSync(rawFile(pin))) continue;
  const raw = JSON.parse(fs.readFileSync(rawFile(pin), 'utf8'));
  if (!raw.reproduced || !raw.old.files) continue;
  const repo = pin.url.replace('https://github.com/', '');
  const reported = new Set(raw.old.findings.vue.filter((f) => f.type === 'missing_watch_stop').map((f) => `${f.file}:${f.line}`));
  const root = path.join(KEEP, pin.index);
  const use = { repo, vueuseDep: false, vueuseCalls: 0, rawCalls: 0, vue3: false };
  const one = (code, rel, offset, setupScript) => {
    if (!/\b(watch|watchEffect|watchPostEffect|watchSyncEffect|addEventListener|setInterval|ResizeObserver|IntersectionObserver|MutationObserver)\b/.test(code) && !VUEUSE.some((v) => code.includes(v))) return;
    const ast = parse(code, !/\.vue$/.test(rel) || /<\w/.test(code));
    if (!ast) return;
    const from = new Map();
    const local = new Set();
    traverse(ast, { noScope: true,
      ImportSpecifier(p) { from.set(p.node.local.name, p.parent.source.value); },
      FunctionDeclaration(p) { if (p.node.id) local.add(p.node.id.name); },
    });
    const product = !NON_PRODUCT.test(rel);
    traverse(ast, { noScope: true,
      NewExpression(p) { if (product && p.node.callee.type === 'Identifier' && RAW_API.has(p.node.callee.name)) use.rawCalls++; },
      CallExpression(p) {
        const name = nameOf(p.node.callee);
        if (product && RAW_API.has(name)) use.rawCalls++;
        if (product && VUEUSE.includes(name) && /vueuse|#imports/.test(from.get(name) || '#imports') && !local.has(name)) { use.vueuseCalls++; const [group, where, detail] = place(p, setupScript); vueusePlaces.push({ repo, index: pin.index, file: rel, line: p.node.loc.start.line + offset, name, group, where, detail }); }
        if (!WATCH.has(name)) return;
        const line = p.node.loc.start.line + offset;
        const member = p.node.callee.type !== 'Identifier';
        const src = from.get(name);
        const isVue = member ? /^(Vue|vue)$/.test(p.node.callee.object.name || '') : src ? VUE_SOURCE.test(src) || src.startsWith('.') || /reactivity|runtime|vue/i.test(src) : !local.has(name);
        const up = p.parentPath.node.type;
        const [group, where, detail] = isVue ? place(p, setupScript) : ['not-vue', member ? 'member' : src || 'local'];
        calls.push({ repo, index: pin.index, file: rel, line, name, group, where, detail, product, src: src || null, stored: ['VariableDeclarator', 'AssignmentExpression', 'ReturnStatement'].includes(up), reportLine: p.node.loc.start.line });
        calls[calls.length - 1].reported = reported.has(`${rel}:${p.node.loc.start.line}`) && !calls[calls.length - 1].stored;
      },
    });
  };
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (e.isDirectory()) { walk(full); continue; }
      if (e.name === 'package.json') {
        try { const j = JSON.parse(fs.readFileSync(full, 'utf8')); const d = { ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }; if (Object.keys(d).some((k) => k.startsWith('@vueuse/'))) use.vueuseDep = true; } catch { /* template */ }
        continue;
      }
      if (!/\.(js|ts|jsx|tsx|mjs|vue)$/i.test(e.name) || fs.statSync(full).size > 500_000) continue;
      const code = fs.readFileSync(full, 'utf8');
      if (!e.name.endsWith('.vue')) { one(code, rel, 0, false); continue; }
      for (const m of code.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
        const at = m.index + m[0].indexOf('>') + 1;
        one(m[2], rel, code.slice(0, at).split('\n').length - 1, /\bsetup\b/.test(m[1]));
      }
    }
  })(root);
  adoption.push(use);
}
const count = (xs, f) => Object.fromEntries(Object.entries(xs.reduce((a, x) => { const k = f(x); a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]));
const view = (xs) => ({ total: xs.length, byGroup: count(xs, (c) => c.group), byPlace: count(xs, (c) => `${c.group}/${c.group === 'not-vue' ? 'any' : c.where}`) });
const unstored = calls.filter((c) => !c.stored);
const a = adoption.filter((u) => u.repo !== 'vueuse/vueuse');
const out = {
  repositories: adoption.length, reported: view(unstored.filter((c) => c.reported)),
  allUnstored: view(unstored), productUnstored: view(unstored.filter((c) => c.product)),
  stored: calls.length - unstored.length,
  callbackIn: count(unstored.filter((c) => c.product && c.where === 'callback'), (c) => c.detail),
  vueuse: { repositories: a.length, dependOnIt: a.filter((u) => u.vueuseDep).length, callIt: a.filter((u) => u.vueuseCalls).length, vueuseCalls: a.reduce((s, u) => s + u.vueuseCalls, 0), rawCalls: a.reduce((s, u) => s + u.rawCalls, 0), callsByPlace: count(vueusePlaces.filter((c) => c.repo !== 'vueuse/vueuse'), (c) => `${c.group}/${c.where}`), rawCallsInReposThatDependOnIt: a.filter((u) => u.vueuseDep).reduce((s, u) => s + u.rawCalls, 0) },
};
fs.writeFileSync(path.join(RAW, '_watchers.json'), JSON.stringify(calls));
fs.writeFileSync(path.join(RAW, '_vueuse.json'), JSON.stringify(vueusePlaces));
fs.writeFileSync(path.join(ROOT, 'results', 'vue-watchers.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 1));
