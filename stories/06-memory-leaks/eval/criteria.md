# Labelling criteria — Memory Leaks

Written 2026-12-28, in Step 0, before any sampled finding was read. What had
been read by then: Study 03's detectors, core-engine's `memory-rules.ts`, and
aggregate counts of the published scan. Later changes go under Amendments,
dated, with the labels they affect.

A label is decided from the code at the scanned commit, not from what a
detector says about it. The labeller sees the code and the call, not which
rule, pattern or sample the finding came from.

## The question

"Cleanup is missing" and "memory leaks" are different claims. Every finding is
a call that registers something: a listener, a timer, a subscription, a
watcher, an observer, an animation frame. It is a leak only if **all three**
hold:

1. **Not removed on some path.** There is a path on which the registration is
   never removed, and nothing else removes it either: not the framework, not
   `{ once: true }`, not an abort signal, not the source completing.
2. **Held by something that outlives the owner.** After the component, instance
   or call that made it is gone, something still alive (`window`, `document`,
   a store, a root service, a module-level emitter, the timer queue) keeps a
   reference to the callback.
3. **Repeats.** The registration is made again while the first is still held:
   per mount, effect run, instance or call. Made once for the life of the page,
   it is not a leak.

Condition 2 is the one Study 03 did not ask.

## Labels

Every finding gets exactly one.

| Label | Meaning |
|---|---|
| `tp` | All three hold. The note names the path with no removal, the holder, and what repeats. |
| `fp-not-registration` | Not a registration: a method that happens to be called `watch`, `subscribe`, `listen` or `on`; a wrapper's or library's own definition of the call; `socket.setTimeout(ms)`. |
| `fp-tooling` | Runs where nothing accumulates: tests, scripts, CLIs, build steps, examples, docs, benchmarks, stories, dev tooling, vendored documentation assets. |
| `fp-released` | Removed, by this code or by code it hands the registration to: an effect cleanup, `componentWillUnmount`, `onUnmounted`, `beforeDestroy`, `ngOnDestroy`, a `dispose()`/`destroy()` method, `{ once: true }`, an abort signal, a stop or unsubscribe function returned to the caller. |
| `fp-framework` | The framework removes it: a Vue `watch`/`watchEffect` created synchronously in `setup()`, `takeUntilDestroyed`, a library hook or composable that cleans up. |
| `fp-completes` | The source ends by itself: a one-shot `HttpClient` request, `take(1)`, `first()`, a promise turned into an observable. |
| `fp-owned` | The registration and whatever holds it go together: a listener on an element the component renders, a subscription to an emitter or observable the same instance owns, a watcher on state local to the component. |
| `fp-oneshot` | A `setTimeout` or `requestAnimationFrame` that fires once and is not re-armed. It holds its closure until it fires, then lets go. |
| `fp-lifetime` | Made once and meant to last as long as the page: module top level, app bootstrap, the root component, a root service or a singleton. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

## Where the line falls

- **Order of questions.** The table is in order from `fp-not-registration` to
  `fp-lifetime`: the first label that fits wins. What is left, with a
  repeating registration, is `tp`.
- **Repeats, traced** as in Blocking I/O and Resource Leaks: level 0 is the
  function containing the call, levels 1 and 2 its callers, found with `grep`
  at the scanned commit. A component counts as mounting repeatedly unless it is
  the app's root, or is rendered only by the root, unconditionally and outside
  the router. A public API function of a library counts as callable repeatedly.
- **Removal elsewhere counts** if the same class, module or component removes
  it in a method meant for teardown, even if nothing in the repository calls
  that method.
- **Removal that does not work does not count.** A cleanup that removes a
  different function (`removeEventListener('x', () => h())`, a fresh `.bind()`)
  or uses a different capture option is not a removal. Note `broken-cleanup`.
- **An effect with dependencies** repeats on every change as well as every
  mount. An early `return;` before the registration is not a cleanup.
- **Timers.** An uncleared `setInterval` made per mount or instance is `tp`. A
  `setTimeout` or `requestAnimationFrame` re-armed from its own callback with
  no stop condition is an interval. A plain one-shot is `fp-oneshot` whatever
  its delay; note `long-delay` at 60 seconds or more. Updating state after
  unmount is a bug, not a leak.
- **Subscriptions.** Look at the source, not the call. A root-provided service,
  a store, or `router.events` outlives a component. `ActivatedRoute`
  observables, a component's own `FormControl.valueChanges` and its own
  `EventEmitter` do not (`fp-owned`). A repeating or shared stream with no
  `take` does not complete.
- **Vue watchers.** Created synchronously in `setup()` or `<script setup>`:
  `fp-framework`. Created after an `await` in plain `setup()`, in a timer or in
  a callback, the watcher is not bound to the component: `tp` if what it
  watches outlives the component, `fp-owned` if it is the component's own
  state. The compiler restores the instance after a top-level `await` in
  `<script setup>`, so those stay `fp-framework`.
- **Composables and custom hooks** are labelled as if called from a component,
  synchronously, unless a caller in the repository shows otherwise.
- **Observers** on an element the component renders are `fp-owned`, with the
  note `observer-own-element`. This assumes the browser releases an observer
  when its targets go. It is to be checked in a real browser before any figure
  that rests on it is published.
- **Size does not change the label.** A leak of a few bytes per mount is `tp`.

## Runtime check

Static labels are claims about what a browser does, so the ones that carry the
article are checked in one. For a `tp`: mount and unmount the component (or a
minimal copy of it) repeatedly in Chromium, force GC, and count what is still
held. The same check is run on a sample of the `fp-owned`, `fp-framework` and
`fp-oneshot` labels, where the claim is that nothing is. A static label the
browser contradicts is changed, with the note `runtime`.

## Process

- One pass over the whole sample, then a blind second labeller on every `tp`
  and `unsure` plus a random share of the rest, then adjudication, as in
  Resource Leaks.
- Samples are seeded and drawn per stratum. Strata and sizes are fixed after
  the round 0 split and before any sampled finding is read
  (`scripts/sample.js`, 2026-12-29).

## Amendments

### Amendment 2026-12-29 (before the sample was read): Vue scopes and VueUse

Written after a reader's note on the published article and a first look at every
watcher Vue does not stop (`eval/labels-watchers.tsv`).

- **Bound means an active effect scope**, not only `setup()`: lifecycle hooks
  before any `await`, `effectScope().run()`, setup stores and VueUse's
  `useToggleScope`-style helpers count. Directive hooks do not: they run with no
  active scope.
- **VueUse** (`useEventListener`, `useIntervalFn`, observers and the rest) cleans
  up only through that scope. Called in one: `fp-framework`. Called after an
  `await`, in a callback or in a directive hook: judged as the raw API it wraps,
  unless its stop handle is kept and called.
- **A computed is not an owner.** A watcher on a computed is held by whatever the
  computed reads.
- **Observers on own elements** are released: checked in Chromium for Resize,
  Intersection and Mutation observers (`results/runtime-vue.json`). The
  assumption above stands.

### Amendment 2026-12-29 (during the first pass)

Cases the criteria left open, settled as they came up. None made a `tp`.

- **An interval that stops itself** (a countdown, a poll with a maximum, a wait
  for a window to close) is `fp-completes`.
- **A pass-through** that returns the handle or unsubscribe function is
  `fp-released`, as in Resource Leaks.
- **A mount hook with nothing registered in it** (core-engine reports any
  `onMounted` without `onUnmounted`) is `fp-not-registration`.
- **`broken-cleanup` on the component's own element** stays `fp-owned`: it does
  not remove the listener, but the element goes too.
- **A class-level finding** (Angular) is `tp` if any subscription in the class is.

### Amendment 2026-12-29 (after the blind second labeller)

- **A path is a path.** The criteria set no threshold for how likely it is, and
  the first pass had quietly applied one. A leak that needs an uncommon action or
  state (a popup closed without signing in, an unmount in mid-swipe) is `tp`, with
  the note `rare-path`. Figures are given with and without them. The note is a
  judgement, made by one labeller at adjudication.
- **An element the component does not own** (an ancestor, a mask shared by several
  popups) is not covered by the own-element rule.
- **A third-party object with its own teardown** (a `Sortable`) that is never torn
  down counts, if the library keeps a reference to it.
- **`untilDestroyed`** is `fp-released`. A loop with a stop condition is
  `fp-oneshot` or `fp-completes`; nothing depends on which.

### Amendment 2026-12-29 (second blind reading of the other 350)

No rule changed. The labellers' copy left out the examples above that would have
pointed at known leaks. Settled at adjudication:

- **A callback queued in a module-level list** until a script loads is a
  registration; if the load can fail and the list is never emptied, `tp`.
- **`route.parent`** is not the component's own `ActivatedRoute`: it can outlive it.
- **A cleanup that ran before the registration was made** (unmounted during an
  `await`) does not remove it.
