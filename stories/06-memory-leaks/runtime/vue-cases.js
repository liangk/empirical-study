// Each case is a component. `held` is a per-instance object that the callback
// under test closes over: if it survives unmount and GC, something still holds
// the callback. Expected = what eval/criteria.md predicts, true if retained.
import { computed, createApp, h, nextTick, onMounted, ref, shallowRef, watch, watchEffect, withDirectives } from 'vue';
import { useEventListener, useIntervalFn, useLocalStorage, useResizeObserver } from '@vueuse/core';
import { vElementBounding, vElementHover, vElementSize, vElementVisibility, vMouseInElement } from '@vueuse/components';

const store = ref({ basemap: 'a' });           // stands in for a Pinia store: outlives every component
const use = (held) => { held.used = true; };
const div = (el) => () => h('div', { ref: el, style: 'width:10px;height:10px' }, 'x');
const later = (fn) => setTimeout(fn, 0);
const directive = (dir) => (held) => () => withDirectives(h('div', { style: 'width:10px;height:10px' }, 'x'), [[dir, () => use(held)]]);

export const cases = {
  'watch in setup, on a store': [false, (held) => { watch(store, () => use(held)); return div(); }],
  'watchEffect in setup, on a store': [false, (held) => { watchEffect(() => { store.value; use(held); }); return div(); }],
  'watch in onMounted, on a store': [false, (held) => { onMounted(() => { watch(store, () => use(held)); }); return div(); }],
  'watch in a timer callback, on own state': [false, (held) => { const own = ref(0); later(() => watch(own, () => use(held))); return div(); }],
  'watch after await in onMounted, on own state': [false, (held) => { const own = ref(0); onMounted(async () => { await nextTick(); watch(own, () => use(held)); }); return div(); }],
  'watch in a timer callback, on a store': [true, (held) => { later(() => watch(store, () => use(held))); return div(); }],
  'watch after await in onMounted, on a store': [true, (held) => { onMounted(async () => { await nextTick(); watch(store, () => use(held)); }); return div(); }],
  'watch in a callback, on a computed over a store (directus map)': [true, (held) => { const style = computed(() => store.value.basemap); later(() => watch(() => style.value, () => use(held))); return div(); }],
  'useLocalStorage in setup': [false, (held) => { const w = useLocalStorage('w', 1); watch(w, () => use(held)); return div(); }],
  'useLocalStorage after await in onMounted (zammad flyout)': [true, (held) => { onMounted(async () => { await nextTick(); const w = useLocalStorage('w', 1); watch(w, () => use(held)); }); return div(); }],
  'v-element-bounding': [true, directive(vElementBounding)],
  'v-mouse-in-element': [true, directive(vMouseInElement)],
  'v-element-size': [false, directive(vElementSize)],
  'v-element-hover': [false, directive(vElementHover)],
  'v-element-visibility': [false, directive(vElementVisibility)],
  'window.addEventListener in onMounted, never removed': [true, (held) => { onMounted(() => window.addEventListener('resize', () => use(held))); return div(); }],
  'useEventListener(window) in setup': [false, (held) => { useEventListener(window, 'resize', () => use(held)); return div(); }],
  'setInterval in onMounted, never cleared': [true, (held) => { onMounted(() => setInterval(() => use(held), 1e6)); return div(); }],
  'useIntervalFn in setup': [false, (held) => { useIntervalFn(() => use(held), 1e6); return div(); }],
  'setTimeout in onMounted, never cleared, fired': [false, (held) => { onMounted(() => setTimeout(() => use(held), 5)); return div(); }],
  'addEventListener on own element, never removed': [false, (held) => { const el = ref(); onMounted(() => el.value.addEventListener('click', () => use(held))); return div(el); }],
  'ResizeObserver on own element, never disconnected': [false, (held) => { const el = ref(); onMounted(() => new ResizeObserver(() => use(held)).observe(el.value)); return div(el); }],
  'IntersectionObserver on own element, never disconnected': [false, (held) => { const el = ref(); onMounted(() => new IntersectionObserver(() => use(held)).observe(el.value)); return div(el); }],
  'MutationObserver on own element, never disconnected': [false, (held) => { const el = ref(); onMounted(() => new MutationObserver(() => use(held)).observe(el.value, { childList: true })); return div(el); }],
  'ResizeObserver on document.body, never disconnected': [true, (held) => { onMounted(() => new ResizeObserver(() => use(held)).observe(document.body)); return div(); }],
  'useResizeObserver on own element in setup': [false, (held) => { const el = ref(); useResizeObserver(el, () => use(held)); return div(el); }],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.names = Object.keys(cases);
window.runCase = async (name, cycles) => {
  const [, setup] = cases[name];
  const refs = [];
  const Child = { setup() { const held = { data: new Array(1000).fill(0) }; refs.push(new WeakRef(held)); return setup(held); } };
  const shown = shallowRef(false);
  const host = document.body.appendChild(document.createElement('div'));
  createApp({ render: () => (shown.value ? h(Child) : null) }).mount(host);
  for (let i = 0; i < cycles; i++) { shown.value = true; await nextTick(); await sleep(20); shown.value = false; await nextTick(); }
  await sleep(50);
  window.refs = refs;
  return refs.length;
};
window.alive = () => window.refs.filter((r) => r.deref()).length;
window.expected = (name) => cases[name][0];
