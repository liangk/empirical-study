// VueUse called where no effect scope is active. The component stays mounted or
// is remounted as the application does it; what counts is what is left behind.
import { createApp, h, nextTick, ref, shallowRef } from 'vue';
import { onClickOutside, useElementBounding, useLocalStorage } from '@vueuse/core';
import { ElTable, ElTableColumn } from 'element-plus';
import * as Latest from 'element-plus-latest';

window.refs = []; window.live = [];
for (const T of [window, document, document.documentElement]) {
  const live = new Set(); const id = new WeakMap(); let n = 0;
  const key = (t, f, o) => { if (!id.has(f)) id.set(f, ++n); return `${t}|${id.get(f)}|${!!(typeof o === 'object' ? o?.capture : o)}`; };
  const add = T.addEventListener.bind(T), del = T.removeEventListener.bind(T);
  T.addEventListener = (t, f, o) => { live.add(key(t, f, o)); add(t, f, o); };
  T.removeEventListener = (t, f, o) => { live.delete(key(t, f, o)); del(t, f, o); };
  window.live.push(live);
}
const listeners = () => window.live.reduce((a, s) => a + s.size, 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newHeld = () => { const held = { data: new Array(1000).fill(0) }; window.refs.push(new WeakRef(held)); return held; };
const remount = (make) => {
  const on = shallowRef(false);
  const Child = { setup() { const held = newHeld(); return make(held); } };
  createApp({ render: () => (on.value ? h(Child) : null) }).mount(document.body.appendChild(document.createElement('div')));
  return async () => { on.value = true; await nextTick(); await sleep(30); on.value = false; await nextTick(); };
};
// The rows are the held data: el-table keeps them in its own store.
const table = ({ ElTable: T, ElTableColumn: C }, fit) => remount((held) => { held.id = 1; return () => h(T, { data: [held], fit }, () => [h(C, { prop: 'id', label: 'id' })]); });
const dropdown = (own) => remount((held) => { const el = ref(); const open = () => { const stop = onClickOutside(el, () => { held.used = true; }); return stop; }; let stop; return () => h('div', { ref: el, onVnodeMounted: () => { stop = open(); }, onVnodeBeforeUnmount: () => { if (own) stop(); } }, 'x'); });
const list = {
  'element-plus el-table, fit=false (scanned version)': [true, () => table({ ElTable, ElTableColumn }, false)],
  'element-plus el-table, fit=true, the default (scanned version)': [false, () => table({ ElTable, ElTableColumn }, true)],
  'element-plus el-table, fit=false (latest)': [null, () => table(Latest, false)],
  'useLocalStorage in a router guard, per navigation (directus)': [true, () => async () => { useLocalStorage('k', null); await sleep(5); }],
  'onClickOutside on open, never stopped (zammad selects)': [true, () => dropdown(false)],
  'onClickOutside on open, stopped on close': [false, () => dropdown(true)],
  'useElementBounding on open (zammad popover, nuxt/ui chat)': [true, () => remount((held) => { const el = ref(); const bounds = ref(); return () => h('div', { ref: el, onVnodeMounted: () => { const b = useElementBounding(() => { held.used = true; return el.value; }); bounds.value = b; } }, 'x'); })],
};
window.names = Object.keys(list);
window.runCase = async (name, cycles) => {
  const once = list[name][1](); await once(); await sleep(50);   // first use may install shared listeners
  window.refs.length = 0; const before = listeners();
  for (let i = 0; i < cycles; i++) await once();
  await sleep(100); window.left = listeners() - before;
  return window.refs.length;
};
window.alive = () => window.refs.filter((r) => r.deref()).length;
window.info = (name) => ({ source: 'pattern', expected: list[name][0], listenersLeft: window.left });
