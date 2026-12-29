#!/usr/bin/env node
/**
 * Step 2: put Study 03's findings and core-engine round 0 side by side.
 *
 * Usage: node scripts/split-round0.js
 *
 * Both sides are reduced to locations: repository + file + line + kind, where
 * kind is what is registered (timeout, interval, listener, subscription, frame,
 * observer, watcher, effect, lifecycle). Angular's class-level "has subscribe()
 * but no ngOnDestroy" is a finding about a class, not a call, and stays its own
 * kind, `lifecycle`. Writes results/split-round0.json (counts) and
 * results/raw/_locations.json (every location, for sample.js).
 */
const fs = require('fs');
const path = require('path');
const { ROOT, RAW, tsv, frameworkOf, rawFile } = require('./lib');

const NON_PRODUCT = /(^|\/)(tests?|__tests__|__mocks__|specs?|e2e|cypress|examples?|docs?|website|scripts|bench(marks?)?|fixtures|__fixtures__|stories|playgrounds?|demos?|samples?|templates?)\/|\.(test|spec|stories|story|min|cy)\./i;
const kindOld = (f) => ({
  missing_timer_cleanup: { setTimeout: 'timeout', setInterval: 'interval', requestAnimationFrame: 'frame' }[f.setup],
  missing_event_listener_removal: 'listener', missing_subscription_cleanup: 'subscription', missing_raf_cancel: 'frame',
  missing_observer_disconnect: 'observer', missing_watch_stop: 'watcher', missing_effect_cleanup: 'effect',
  missing_lifecycle_cleanup: 'lifecycle', missing_renderer_unlisten: 'listener',
}[f.type]);
const kindNew = (f) => ({
  'memory/missing-timer-cleanup': f.title.startsWith('setInterval') ? 'interval' : 'timeout', 'memory/missing-event-removal': 'listener',
  'memory/missing-subscription': 'subscription', 'memory/missing-effect-cleanup': 'effect',
  'memory/missing-observer-disconnect': 'observer', 'memory/missing-lifecycle-cleanup': 'lifecycle',
}[f.rule]);

const all = new Map();
for (const pin of tsv('study03-commits.tsv')) {
  if (pin.same_commit_as || !fs.existsSync(rawFile(pin))) continue;
  const raw = JSON.parse(fs.readFileSync(rawFile(pin), 'utf8'));
  if (!raw.reproduced) continue;
  const framework = frameworkOf(pin.index);
  const add = (side, f, kind) => {
    const k = `${pin.index}|${f.file}|${f.line}|${kind}`;
    if (!all.has(k)) all.set(k, { index: pin.index, repo: pin.url.replace('https://github.com/', ''), framework, file: f.file, line: f.line, kind, product: !NON_PRODUCT.test(f.file), study03: 0, core: 0 });
    all.get(k)[side]++;
  };
  for (const f of raw.old.findings[framework]) add('study03', f, kindOld(f));
  for (const f of raw.new.findings) add('core', f, kindNew(f));
}
const list = [...all.values()];
const table = {};
for (const l of list) {
  const side = l.study03 && l.core ? 'both' : l.study03 ? 'study03Only' : 'coreOnly';
  const t = (table[`${l.framework} ${l.kind}`] ||= { both: 0, study03Only: 0, coreOnly: 0, product: 0 });
  t[side]++; if (l.product) t.product++;
}
const n = (f) => list.filter(f).length;
const out = {
  locations: list.length, both: n((l) => l.study03 && l.core), study03Only: n((l) => !l.core), coreOnly: n((l) => !l.study03),
  study03: n((l) => l.study03), core: n((l) => l.core), productPaths: { study03: n((l) => l.study03 && l.product), core: n((l) => l.core && l.product), either: n((l) => l.product) },
  byFrameworkAndKind: Object.fromEntries(Object.entries(table).sort()),
};
fs.writeFileSync(path.join(RAW, '_locations.json'), JSON.stringify(list));
fs.writeFileSync(path.join(ROOT, 'results', 'split-round0.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ ...out, byFrameworkAndKind: 0 })); console.table(out.byFrameworkAndKind);
