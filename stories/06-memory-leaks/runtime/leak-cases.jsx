// The eight leaks of eval/labels.tsv, each next to the same code cleaned up.
// `tree:` imports are the projects' own files at the scanned commit (needs KEEP);
// the others are minimal copies, because the original needs its whole app.
import '@angular/compiler';
import { Component, DestroyRef, Injectable, createApplication, provideZonelessChangeDetection } from './angular.js';
import { createComponent, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createApp, h, nextTick, shallowRef, withDirectives } from 'vue';
import Vue2 from 'vue2';
import { BehaviorSubject, publishReplay, refCount, filter, map, distinctUntilChanged, shareReplay, switchMap, of, take, tap } from 'rxjs';
import Sortable from 'sortablejs';
import { combineLatest, mergeMap } from 'rxjs';
import ContextMenu from 'tree:36/app/src/directives/context-menu.ts';
import { useEditState } from 'tree:67/packages/tinacms/src/react.tsx';
import { graphQlQuery, setTargetOrigin } from 'tree:252/packages/ui-devkit/src/client/devkit-client-api.ts';

const use = (held) => { held.used = (held.used || 0) + 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newHeld = () => { const held = { data: new Array(1000).fill(0) }; window.refs.push(new WeakRef(held)); return held; };

// ---- mounting, per framework: returns [mount, unmount] -----------------------
const react = (body) => {
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const Child = () => { const [held] = useState(newHeld); return body(held); };
  return [() => flushSync(() => root.render(<Child />)), () => flushSync(() => root.render(null))];
};
const vue3 = (setup) => {
  const on = shallowRef(false);
  const Child = { setup() { return setup(newHeld()); } };
  createApp({ render: () => (on.value ? h(Child) : null) }).mount(document.body.appendChild(document.createElement('div')));
  return [async () => { on.value = true; await nextTick(); }, async () => { on.value = false; await nextTick(); }];
};
const vue2 = (options) => {
  const Child = { ...options, created() { this.$options.held = null; this.held = Object.freeze(newHeld()); } };
  const vm = new Vue2({ data: { on: false }, render(c) { return c('div', this.on ? [c(Child)] : []); } }).$mount(document.body.appendChild(document.createElement('div')));
  return [async () => { vm.on = true; await vm.$nextTick(); }, async () => { vm.on = false; await vm.$nextTick(); }];
};
const store = new BehaviorSubject({ name: 'x', entity: { tags: ['a'] } });   // the root store: never completes
const angular = async (init) => {
  let Cmp = class { constructor() { this.held = newHeld(); init(this); } };
  Cmp = Component({ selector: 'x-cmp', template: '<p>x</p>', standalone: true })(Cmp) || Cmp;
  const app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  let ref;
  return [() => { ref = createComponent(Cmp, { environmentInjector: app.injector }); document.body.appendChild(ref.location.nativeElement); app.attachView(ref.hostView); app.tick(); }, () => { ref.destroy(); ref = null; }];
};

// ---- jitsi: authorize() is not exported; copied from dropbox/functions.web.ts --
function authorize(authUrl, signal) {
  const windowName = `oauth${Date.now()}`;
  return new Promise((resolve) => {
    let popup;
    const handleAuth = ({ data }) => { if (data && data.type === 'dropbox-login' && data.windowName === windowName) { popup?.close(); window.removeEventListener('message', handleAuth); resolve(data.url); } };
    window.addEventListener('message', handleAuth, { signal });
    popup = null;                         // the user closes the popup: no message ever comes
  });
}
const Dropbox = (held, fixed) => { useEffect(() => { const c = new AbortController(); authorize('u', fixed ? c.signal : undefined).then(() => use(held)); return () => c.abort(); }, []); return null; };

// ---- taro-ui: AtTabs' touch timer -----------------------------------------------
class Tabs extends React.Component {
  handleTouchStart = () => { this.clear(); this._timer = setInterval(() => { this._interval++; use(this.props.held); }, 100); };
  clear() { this._timer && clearInterval(this._timer); this._timer = null; }
  componentDidMount() { this.handleTouchStart(); }      // a touch begins; unmount comes before touchend
  componentWillUnmount() { if (this.props.fixed) this.clear(); }
  render() { return null; }
}
const EditState = ({ held }) => { const { edit } = useEditState(); held.edit = edit; return null; };
function useEditStateFixed() { const [edit, setEdit] = useState(false); useEffect(() => { const f = (e) => { if (e.data?.type === 'tina:editMode') setEdit(true); }; window.addEventListener('message', f); return () => window.removeEventListener('message', f); }, []); return edit; }
const menuDirective = (fixed) => fixed ? { mounted(el, b) { el._f = () => b.instance.$refs.menu?.deactivate(); document.documentElement.addEventListener('pointerdown', el._f); }, unmounted(el) { document.documentElement.removeEventListener('pointerdown', el._f); } } : ContextMenu;
const menu = (fixed) => () => vue3((held) => { const Menu = { setup(_, { expose }) { expose({ activate() {}, deactivate: () => use(held), id: 'm' }); return () => h('i'); } }; return () => h('div', [h(Menu, { ref: 'menu' }), withDirectives(h('p', 'x'), [[menuDirective(fixed), 'menu']])]); });
const tooltip = (fixed) => () => vue2({ render(c) { return c('p', 'x'); }, methods: { handleMouseDownNotHover() { use({ ...this.held }); }, handleResize() {} },
  mounted() { window.addEventListener('resize', this.handleResize); window.addEventListener('touchstart', this.handleMouseDownNotHover); },
  beforeDestroy() { window.removeEventListener('resize', this.handleResize); if (fixed) window.removeEventListener('touchstart', this.handleMouseDownNotHover); } });
const stratos = (fixed) => () => angular((self) => { const d = inject(DestroyRef); const service$ = store.pipe(filter((o) => !!o && !!o.entity), map((o) => o.entity), publishReplay(1), refCount()); service$.pipe(tap((e) => { self.tags = e.tags; use(self.held); }), fixed ? takeUntilDestroyed(d) : tap()).subscribe(); });
const spartacus = (fixed) => () => angular((self) => { const d = inject(DestroyRef); const preferred$ = store.pipe(filter((p) => p !== null && 'name' in p), map((p) => p.name), distinctUntilChanged(), switchMap((n) => of({ n })), tap((s) => { self.pointOfService = s; }), shareReplay({ bufferSize: 1, refCount: true })); preferred$.pipe(switchMap(() => store.pipe(take(1), tap(() => use(self.held)))), fixed ? takeUntilDestroyed(d) : tap()).subscribe(); });

const cart = new BehaviorSubject({ entries: [{}] });             // a cart with nothing to pick up
const pickup = (fixed) => () => angular((self) => { const d = inject(DestroyRef); cart.pipe(map((c) => c.entries.map((e) => e.deliveryPointOfService?.name).filter((n) => !!n)), mergeMap((names) => combineLatest(names.map((n) => of({ n })))), tap((x) => { self.stores = x; use(self.held); }), take(1), fixed ? takeUntilDestroyed(d) : tap()).subscribe(); });
const sortable = (fixed) => () => vue3((held) => { let s; return () => h('ul', { onVnodeMounted: (v) => { s = Sortable.create(v.el, { onEnd: () => use(held) }); }, onVnodeBeforeUnmount: () => { if (fixed) s.destroy(); } }, [h('li', 'x')]); });
// oruga: the observer also watches a fieldset around the input, which stays mounted.
const fieldset = (fixed) => () => { const F = document.body.appendChild(document.createElement('fieldset')); return react((held) => { useEffect(() => { const o = new MutationObserver(() => use(held)); o.observe(F, { attributeFilter: ['disabled'] }); return () => { if (fixed) o.disconnect(); }; }, []); return null; }); };

// [id, source, expected retained, make]
const list = [
  ['M141 tinacms useEditState', 'original', true, () => react((held) => <EditState held={held} />)],
  ['M141 with a cleanup', 'fixed', false, () => react((held) => { held.edit = useEditStateFixed(); return null; })],
  ['M223 directus v-context-menu', 'original', true, menu(false)],
  ['M223 removing the same function', 'fixed', false, menu(true)],
  ['M276 jitsi authorize, popup closed', 'copy', true, () => react((held) => Dropbox(held, false))],
  ['M276 aborted on unmount', 'fixed', false, () => react((held) => Dropbox(held, true))],
  ['M381 vuesax tooltip touchstart', 'copy', true, tooltip(false)],
  ['M381 touchstart removed too', 'fixed', false, tooltip(true)],
  ['M066 taro-ui tabs, unmounted mid-swipe', 'copy', true, () => react((held) => <Tabs held={held} />)],
  ['M066 cleared in componentWillUnmount', 'fixed', false, () => react((held) => <Tabs held={held} fixed />)],
  ['M005 stratos service card', 'copy', true, stratos(false)],
  ['M005 with takeUntilDestroyed', 'fixed', false, stratos(true)],
  ['M199 spartacus preferred store', 'copy', true, spartacus(false)],
  ['M199 with takeUntilDestroyed', 'fixed', false, spartacus(true)],
  // Found or settled by the blind second labeller
  ['M330 spartacus pickup info, cart with nothing to pick up', 'copy', true, pickup(false)],
  ['M330 with takeUntilDestroyed', 'fixed', false, pickup(true)],
  ['M416 vue-pure-admin Sortable, never destroyed', 'copy', true, sortable(false)],
  ['M416 with destroy()', 'fixed', false, sortable(true)],
  ['M202 oruga observer on an ancestor fieldset', 'copy', true, fieldset(false)],
  ['M202 disconnected on unmount', 'fixed', false, fieldset(true)],
  // What the labels call harmless, in React and Angular
  ['React: setTimeout in an effect, not cleared, fired', 'control', false, () => react((held) => { useEffect(() => { setTimeout(() => use(held), 5); }, []); return null; })],
  ['React: listener on own element, not removed', 'control', false, () => react((held) => { const r = useRef(); useEffect(() => { r.current.addEventListener('click', () => use(held)); }, []); return <p ref={r}>x</p>; })],
  ['React: ResizeObserver on own element, not disconnected', 'control', false, () => react((held) => { const r = useRef(); useEffect(() => { new ResizeObserver(() => use(held)).observe(r.current); }, []); return <p ref={r}>x</p>; })],
  ['React: IntersectionObserver on own element, not disconnected', 'control', false, () => react((held) => { const r = useRef(); useEffect(() => { new IntersectionObserver(() => use(held)).observe(r.current); }, []); return <p ref={r}>x</p>; })],
  ['React: window listener removed by an abort signal', 'control', false, () => react((held) => { useEffect(() => { const c = new AbortController(); window.addEventListener('resize', () => use(held), { signal: c.signal }); return () => c.abort(); }, []); return null; })],
  ['React: window listener with an early return and no cleanup', 'control', true, () => react((held) => { useEffect(() => { if (!held) return; window.addEventListener('resize', () => use(held)); }, []); return null; })],
  ['Angular: take(1) on a store, no unsubscribe', 'control', false, () => angular((self) => { store.pipe(take(1)).subscribe(() => use(self.held)); })],
  ['Angular: subscribe to own subject, no unsubscribe', 'control', false, () => angular((self) => { self.own = new BehaviorSubject(1); self.own.subscribe(() => use(self.held)); })],
];
window.names = list.map((c) => c[0]);
window.refs = [];
window.added = 0;
for (const T of [window, document, document.documentElement]) {   // net listeners left on globals
  const live = new Set(); const id = new WeakMap(); let n = 0;
  const key = (t, f, o) => { if (!id.has(f)) id.set(f, ++n); return `${t}|${id.get(f)}|${!!(typeof o === 'object' ? o?.capture : o)}`; };
  const add = T.addEventListener.bind(T), del = T.removeEventListener.bind(T);
  T.addEventListener = (t, f, o) => { live.add(key(t, f, o)); o?.signal?.addEventListener('abort', () => live.delete(key(t, f, o))); add(t, f, o); };
  T.removeEventListener = (t, f, o) => { live.delete(key(t, f, o)); del(t, f, o); };
  (window.live ??= []).push(live);
}
window.listeners = () => window.live.reduce((a, s) => a + s.size, 0);
window.runCase = async (name, cycles) => {
  const c = list.find((x) => x[0] === name);
  const [mount, unmount] = await c[3]();
  const before = window.listeners();
  for (let i = 0; i < cycles; i++) { await mount(); await sleep(20); await unmount(); }
  await sleep(50);
  window.extra = window.listeners() - before;
  return window.refs.length;
};
window.alive = () => window.refs.filter((r) => r.deref()).length;
window.info = (name) => { const c = list.find((x) => x[0] === name); return { source: c[1], expected: c[2], listenersLeft: window.extra }; };

// ---- vendure: nothing to mount. Each message sent leaves a listener. -------------
window.vendure = async (n) => {
  setTargetOrigin(window.location.origin);
  // Play the host window: answer each request and complete it.
  window.addEventListener('message', ({ data }) => { if (data?.requestId && data.type !== 'cancellation' && !('complete' in data)) { window.postMessage({ requestId: data.requestId, complete: false, error: false, data: 1 }, '*'); window.postMessage({ requestId: data.requestId, complete: true, error: false, data: null }, '*'); } });
  const before = window.listeners(); let done = 0;
  for (let i = 0; i < n; i++) { const held = newHeld(); graphQlQuery('q', {}).then(() => { use(held); done++; }); await sleep(5); }
  await sleep(100);
  return { sent: n, completed: done, listenersLeft: window.listeners() - before };
};
