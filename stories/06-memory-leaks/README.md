# Memory Leaks — Detector Study (Reproducible)

This folder is the lab notebook for recalibrating Code Evolution Lab's memory
leak rules against the repositories Study 03 scanned in February 2026. It
follows `stories/05-resource-leaks/`: reproduce the published numbers first,
label before changing any rule, then check every change against the labels.

The question: **which missing cleanups actually keep memory alive?** Study 03
counted registrations without a cleanup. It did not ask whether anything still
holds them after the component is gone.

## Stages

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 03 on its own corpus and commits, reconcile its numbers, and calibrate core-engine's memory rules | Step 0 done 2026-12-28; Step 1 done 2026-12-29 (396 of 398 repositories reproduce exactly; 46,455 of 46,494 distinct findings); Step 2 labels and estimate done 2026-12-29 (about 3.5% of the reported locations are leaks) |
| 2 | Bring core-engine's memory leak detection to full coverage and add a solution generator | Rules recalibrated 2026-12-29 (24,347 findings to 108, 87 of them leaks); solution generator done 2026-12-29 (59 of the 108 get a rewrite) |
| 3 | Publish the research report on stackinsight.dev | Draft 2026-12-29 (`content/memory-leaks-detection-story.md`) |
| 4 | Score the rules on applications kept apart | Done 2027-01-01: 26 of 29 are leaks, 19 of them in one application |

## What is known going in

From `studies/03-memory-leaks/` and the published article
(`astro-blog/src/content/blog/memory-leak-empirical-study.md`, 2026-02-17).
Published counts are in `results/summary-step0.json`. The "Distinct" column counts
each repository once, under its main framework, as in `results/summary-step1.json`.

| | Published | Distinct repositories |
|---|---|---|
| Repositories | 500 | 420 |
| With at least one file scanned | not reported (478) | 398 |
| Files scanned | 714,217 | 602,029 |
| Findings | 55,864 | 46,494 |
| Repositories with a finding | 430 of 500 (86.0%) | 355 of 420 (84.5%); 355 of 398 with files (89.2%) |
| React / Vue / Angular repositories | 210 / 150 / 140 | 198 / 127 / 95 |

**The corpus**

- **500 rows are 420 repositories.** 79 rows repeat a URL already listed (63
  URLs, `ngrx/platform` six times), often under another label, such as
  `ngrx/effects`. Row 361 (`vuejs/devtools-next`) is row 134 (`vuejs/devtools`)
  after a rename.
- **16 URLs were scanned under two or three frameworks**, by a different
  detector each time. Decided 2026-12-29: each counts once, under its main
  framework (`data/primary-framework.tsv`, with the reason for each). The other
  scans are only used to check reproduction.
- **22 rows scanned nothing** and stayed in the denominator: 16 failed clones
  (13 repositories not found, 3 with file names Windows cannot create) and 6
  with no matching files. All 22 are distinct repositories.

**The detectors** (checked by running Study 03's own code on small examples)

- **The React detector does not look for cleanup outside `useEffect`.** Any
  `setTimeout`, `setInterval`, `addEventListener`, `subscribe`,
  `requestAnimationFrame` or observer outside `useEffect`/`useLayoutEffect` is
  reported, even when the next line clears it or `componentWillUnmount` removes
  it. That is 29,587 of the 55,864 findings (53.0%). The article says setup
  calls are matched against cleanup calls in the same scope.
- **`useLayoutEffect` is skipped both ways**: not checked for a cleanup, and
  anything inside it is ignored.
- **Every bare `watch()` and `watchEffect()` in a Vue repository is reported**
  (3,989), including those Vue stops itself. The article explains that rule and
  still counts them as nearly 4,000 potential leak sites.
- **One cleanup hook anywhere clears a Vue file.** An `onUnmounted` that only
  logs hides a leaked listener. `beforeUnmount` and `beforeDestroy` in the
  Options API are not recognised, so cleaned-up listeners there are reported.
- **JSX in `.js` files does not parse** either, for the same reason as the next
  point: React components in `.js` files were never looked at. Found in Step 1.
- **TypeScript in `.vue` files does not parse.** The parser enables TypeScript
  by file extension, and `.vue` is not on the list, so a script block with type
  syntax is a parse error and the file is skipped silently. Only 1,866 findings
  are in `.vue` files. Step 1 counts what was lost.
- **Angular classes** pass on any `takeUntil` in the class, and timers and
  listeners pass on any `ngOnDestroy`, whatever it does.

**The counts**

- **`setTimeout` is 22,384 findings (40.1%)**, most of them presumably
  one-shot, which let go when they fire.
- **20,670 findings (37.0%) are in tests, examples, docs, scripts, stories and
  similar paths.**
- **534 `requestAnimationFrame` calls are counted as timers**, which is why the
  article has 1,764 calls in one table and 1,230 in another.

**The benchmarks** are Node.js simulations: an emitter stands in for `window`,
a hand-written registry for Vue's watchers, a 24-hour `setTimeout` for
`requestAnimationFrame`. They show that a held closure holds its data. They do
not show that React, Vue, Angular or a browser holds it.

**core-engine** (1.6.0) has six `memory/*` rules. Checked the same way:

- Missed: `missing-effect-cleanup` accepts any `return` in the effect, including
  an early `return;` and one inside a nested function.
- Reported wrongly: a listener with an abort `signal`, `return
  store.subscribe(f)`, a one-shot `setTimeout`.
- Not read at all: `.vue` files. `engine.ts` has no such extension (kept so, Stage 2).

# Stage 1 — Reproduce Study 03

## Step 0 — Recover the corpus and the commits (done 2026-12-28)

**The corpus.** `app-samples.md` parses with Study 03's own parser to the same
500 rows, in the same order, as the scan behind the article
(`scan-2026-02-15T21-28-19-270Z.json`). `scripts/build-corpus.js` writes them to
`data/corpus.tsv` and fails if any row differs.

**The code.** The scanner and detectors were first committed in `d693444`, under
two hours after the scan ended, and have not changed since.

**The clone times.** Study 03 made a fresh `--depth 1` clone for every row and
deleted it after scanning, so there is no commit to read. But it ran the list in
order, in one run from 20:25:46 to 21:28:19 UTC on 2026-02-15, and recorded how
long each scan took. That puts every clone inside a known window of about 51
minutes (`cloned_after`, `cloned_before`).

**The commits.** `scripts/pin-commits.js` takes the last commit on the default
branch's first-parent line before the window closes, from treeless bare clones,
and writes `data/study03-commits.tsv`, one row per distinct URL.

| | Value |
|---|---|
| Distinct URLs | 421 |
| Candidate found | 407 |
| No candidate | 14: the 13 Study 03 could not find either, and `elunez/eladmin-web` (39 findings), gone since |
| Nothing landed inside the clone window | 402 |
| A commit landed inside it, so two or more candidates | 5: immich, dnd-kit, supabase, posthog, backstage |
| Candidate is still the tip of the branch | 101 |
| Candidate age at the scan, median / p90 | 10.8 days / 892 days |
| Default branch other than `main` / `master` | 81 |

Of the 398 distinct repositories Study 03 scanned files in, 397 have a
candidate, covering all but 39 of the distinct findings.

**17 candidates come from a copy.** The `ngneat` organization is no longer on
GitHub. `data/url-overrides.tsv` points its repositories at `ngneat-archive`, a
third-party copy, and their status ends in `_from_copy`. Nothing about them
counts until Step 1 matches them.

**The criteria.** `eval/criteria.md` was written before any sampled finding was
read.

## Step 1 — Reproduce Study 03 exactly, then reconcile its numbers (done 2026-12-29)

Each repository was checked out at its candidate and scanned with Study 03's own
detectors, unchanged. It is pinned only when every list row of its URL matches on
**both** the number of files scanned and the multiset of file + line + type +
setup call.

| Repositories | Count |
|---|---|
| Pinned: findings and file count reproduced exactly | 354 |
| Empty: no findings then or now, same file count | 42 |
| Not reproduced: `ngneat/dialog`, 32 files for 33 in the third-party copy, no findings | 1 |
| Gone: `elunez/eladmin-web`, 39 findings | 1 |
| **Study 03 scanned files in** | **398** |

377 of the 396 reproduce at the Step 0 candidate. The other 19 are in
`data/pin-overrides.tsv`: the default branch has changed since February, or a side
line was merged over it later. `scripts/find-commit.js` found them by file count
and file names, and the rescan confirmed them. Where neighbouring commits give the
same result, the pin is one of several equivalent ones. 16 of the 17 `ngneat`
copies reproduce.

**Reconciliation of the published 55,864:**

| | Findings |
|---|---|
| Published | 55,864 |
| In rows that repeat a repository | −9,370 |
| Distinct | 46,494 |
| In `elunez/eladmin-web`, gone | −39 |
| Left | 46,455 |
| Reproduced exactly | 46,455 |

**Prevalence:** 354 of 396 (89.4%), against the published 430 of 500 (86.0%).
React 185 of 192 (96.4%), Vue 111 of 118 (94.1%), Angular 58 of 86 (67.4%). This
is the share with a *report*, not with a leak.

**It ran on Linux, not Windows.** What differed on Windows is two git settings,
which `scan-repo.js` sets: `core.autocrlf=true` (the walker drops files over
500,000 bytes, and CRLF adds a byte per line) and `core.symlinks=false` (a symlink
is a small text file there, not followed). With both, file counts match to the
file, next.js's 19,067 included.

### What Study 03 skipped without saying so

26,856 of 601,825 files (4.5%) failed to parse and were counted as clean. 268 more
were over the size limit.

| Extension | Failed | Why |
|---|---|---|
| `.js` | 15,587 | 11,627 contain JSX, which the parser only allows in `.jsx`, `.tsx` and `.ts`; 2,944 use Flow; 1,016 other |
| `.vue` | 8,539 | almost all TypeScript in the script block (6,712 of 6,755 in Vue repositories) |
| `.ts`, `.tsx`, `.jsx`, `.mjs` | 2,730 | not looked into |

- **Vue repositories:** 6,712 of the 11,938 `.vue` files with a TypeScript script
  failed (56.2%), out of 22,919 `.vue` files. In another 1,898 files only the
  first of two script blocks was read. Parsed properly, the failed files would
  have added 2,178 findings by Study 03's own rules, 1,545 of them watchers.
- **React repositories:** the failed `.js` files would have added 1,454, 222 of
  them effects without a cleanup.

So the published figures are wrong in both directions: they report calls that are
cleaned up, and they miss files entirely.

### core-engine round 0

core-engine 1.6.0, all six `memory/*` rules, on the same 396 trees:

| Rule | Findings |
|---|---|
| `memory/missing-timer-cleanup` | 12,059 (`setTimeout` 11,509, `setInterval` 550) |
| `memory/missing-event-removal` | 6,395 |
| `memory/missing-subscription` | 5,853 |
| `memory/missing-effect-cleanup` | 621 |
| `memory/missing-lifecycle-cleanup` | 322 |
| `memory/missing-observer-disconnect` | 303 |
| **Total** | **25,553** in 349 repositories |

6,538 (25.6%) are in tests, examples, docs and similar paths. No `.vue` file was
read.

## Step 2 — Split round 0 and label (done 2026-12-29)

### Item 1 — The split (done 2026-12-29)

`scripts/split-round0.js` reduces both sides to locations (repository + file +
line + kind).

| | Locations | In product paths |
|---|---|---|
| Study 03 | 44,834 | 27,676 |
| core-engine | 21,929 | 18,071 |
| Both | 14,402 | |
| Either | 52,361 | 33,941 |

Only 27.5% of locations are reported by both, although both descend from the same
study. "Product" here excludes a slightly wider set of paths than Step 1's table
(also `website/`, `samples/`, `templates/`, mocks).

### Item 2 — Vue watchers, all of them (done 2026-12-29)

A reader wrote about the published article: Vue stops watchers created in a
component's setup, leaks need a watcher made outside it, which is uncommon, and
VueUse gives listeners, timers and observers the same treatment. The article has
since carried a note on this, but still counts 3,989 watchers as potential leak
sites. `scripts/vue-watchers.js` checks the claim on every Vue file, with
TypeScript parsed.

**Where the 2,927 distinct reported watchers are created:**

| | Watchers |
|---|---|
| Where Vue stops them: setup 1,163, a composable 930, a store or `effectScope` 74, a lifecycle hook 50 | 2,217 (75.7%) |
| In a callback or after an `await`: not bound to a component | 252 (8.6%), 174 of them in tests and examples |
| Not Vue's `watch` at all (chokidar, local functions, methods) | 198 (6.8%) |
| In another named function: depends on the caller | 171 (5.8%) |
| Module top level: once per page | 89 (3.0%) |

**How many leak.** Product code has 3,709 Vue watchers whose stop handle is not
kept, those in files Study 03 could not parse included. 3,383 are created where Vue
stops them. The other 326 locations (including two calls to a local function named
`watch`) were read one by one (`eval/labels-watchers.tsv`): **4 leak**, 2 of them
among the 2,927 Study 03 reported.

| Leak | Why |
|---|---|
| `directus/directus` `layouts/map/components/map.vue:139` | made in `map.on('load')`; watches a computed over a store |
| `zammad/zammad` `CommonFlyout.vue:229` | `useLocalStorage` after `await nextTick()`: its `storage` listener stays on `window` |
| `vueuse/vueuse` `v-element-bounding`, `v-mouse-in-element` | directive hooks have no scope; window listeners stay. Gone in 15.1.0 |

So the reader is right on both counts: Vue handles it, and the exceptions are
rare. The exceptions also have a pattern. Being unbound is not enough: 87 of the
326 are unbound or untraced but watch only the component's own state, and go away
with it. The leaks are unbound **and** reach something that outlives the
component.

Limits: a composable (`use*`, `create*`) is taken to be called from setup, as the
criteria say; the 951 of those were not traced to their callers. Helper functions
were judged from their name and the code around the call. One labeller; the second one confirmed the 4 leaks but did not
check the other 322.

**VueUse.** 36 of 117 Vue repositories other than VueUse itself depend on it
(30.8%) and 32 call it: 624 calls to its cleanup-aware functions, against 2,408 raw
`addEventListener`, `setInterval` and observer calls. It cleans up only when called
where a scope is active. The 97 calls (15.5%) that are not directly in one were
read (`eval/labels-vueuse.tsv`): **9 leak in ordinary use**, in four repositories,
and 5 more on rare paths. They are easy to miss because the call looks safe:

- `directus/directus` calls `useLocalStorage` in the global router guard, which
  leaves a listener on `window` at every navigation.
- `zammad/zammad` calls `onClickOutside` or `useElementBounding` each time a select or
  popover opens.
- `nuxt/ui` calls `useElementBounding` per chat message and per window resize.
- `element-plus/element-plus` binds `el-table`'s listeners after `await nextTick()`.
  With `:fit="false"` each table stays in memory after unmount (2.13.2; gone in
  2.14.10).

So Vue's own watchers are nearly always safe, and VueUse called at the wrong
moment is where Vue applications leak more often. Neither detector looks for it.

### Item 3 — Runtime check (done 2026-12-29)

50 mounts and unmounts each in Chromium, then GC, then a count of the instances
still held and of the listeners left on `window`, `document` and the root element.

- `runtime/run.js` (`results/runtime-vue.json`): 26 small Vue and VueUse
  components. All come out as `eval/criteria.md` predicts.
- `runtime/run-leaks.js` (`results/runtime-leaks.json`): 19 of the 31 leaks of
  item 5, nearly all next to the same code cleaned up or used without the fault,
  and 8 React and Angular controls. tinacms, directus, vendure, carbon and
  ant-design-vue run the projects' own files and VueUse the published package; the
  others are minimal copies. Every leak leaves something behind and every
  counterpart leaves nothing.
- `runtime/run-leaks.js vueuse` (`results/runtime-vueuse.json`): the VueUse cases of
  item 2, `el-table` as published on npm.

**Leaks differ in size.** Most keep the whole component. M141 (tinacms) and M035
(vendure) leave one listener each time but let the component's or caller's data go,
because the callback closes over almost nothing. Not run: M041, M140, M148, M157,
M210, M214, M238, M241, M247, M281, M358, M427.

### Item 4 — The sample (drawn 2026-12-29)

`scripts/sample.js`, seed 20261229: 440 locations, one random sample per framework and
kind, product paths, reported by either detector.

| | timeout | interval | listener | subscription | effect | lifecycle | frame | observer |
|---|---|---|---|---|---|---|---|---|
| React | 30 of 7,085 | 25 of 733 | 30 of 5,562 | 25 of 2,536 | 35 of 4,251 | — | 15 of 811 | 15 of 418 |
| Vue | 15 of 2,423 | 20 of 186 | 25 of 2,056 | 15 of 216 | — | 15 of 302 | 10 of 262 | 10 of 131 |
| Angular | 15 of 792 | 15 of 43 | 20 of 493 | 35 of 2,521 | — | 30 of 661 | 10 of 41 | 10 of 25 |

Plus 20 from the 18,420 locations in non-product paths, to check the path rule. 33
locations in kinds too small to sample are left out.

### Item 5 — Labels (done 2026-12-29)

Every one of the 440 locations was read twice, the second time blind.

| Reading | Set | Leaks added |
|---|---|---|
| First (`eval/labels-pass1.tsv`) | 440 | 8, and 2 `unsure` |
| Second, one labeller (`scripts/blind.js`) | 100: every `tp` and `unsure`, the 4 watcher leaks, 86 at random | 7, the 2 `unsure` among them |
| Second, five labellers (`scripts/blind-rest.js`) | the other 350, and the 15 leaks known by then as a control | 16 |

The second labellers were separate Claude agents that had the criteria and the
code, not the labels. On the 100, agreement on "is it a leak" was 94%, kappa 0.77
(Resource Leaks: 0.92). On the 350 they gave the first pass's label 286 times.

**The first pass was not good enough: it found 10 of the 31 leaks, 2 of them as
`unsure`.** It read the call and the cleanup, and too often stopped when it saw
one. Asked to check that the cleanup removes *this* registration on *every* path,
the second reading found the rest.

**What may still be missing.** The five labellers were not told about the control
and found 13 of its 15. So a few leaks are probably still unlabelled, and the
estimate is if anything low. Six files over 2 MB were not kept and have been read
once only.

**Adjudication** (`eval/adjudication-2026-12-29.tsv`,
`eval/adjudication-rest-2026-12-29.tsv`) was done by the first labeller from the
code and, where it could be done, a runtime copy, so it was not blind. All 6 and
all 16 claims stood. Where the two labels were both false positives in the second
set (42), the first was kept: no figure depends on it.

One of the five saw four item ids of another batch through a shared scratch file,
but no labels or code.

Final labels (`eval/labels.tsv`): `fp-released` 163, `fp-oneshot` 78, `fp-tooling`
76, `fp-lifetime` 40, **`tp` 31**, `fp-owned` 21, `fp-completes` 18,
`fp-not-registration` 12, `fp-framework` 1.

**Leaks in ordinary use (16)**

| Leak | What stays |
|---|---|
| M013 `excalidraw/excalidraw` `textWysiwyg.tsx:707` | `pointerdown` is added with capture and removed without; later clicks add `blur` again |
| M035 `vendure-ecommerce/vendure` `devkit-client-api.ts:180` | teardown leaves the `message` listener, one per message sent |
| M141 `tinacms/tinacms` `react.tsx:184` | `useEditState` returns no cleanup |
| M167 `elastic/kibana` `create_chat_service.ts:175` | each `ChatService` subscribes a plugin-level subject and never unsubscribes |
| M238 `teambit/bit` `preview.preview.runtime.tsx:195` | a new `ResizeObserver` on `documentElement` at every render |
| M051 `aws-amplify/amplify-js` `autoTrackMedia.ts:122` | the timer is cleared on `unload`, which media elements never fire |
| M223 `directus/directus` `context-menu.ts:9` | the cleanup removes a newly built function, so nothing |
| M381 `lusaxweb/vuesax-next` `vsTooltip.ts:129` | `touchstart` is missing from the teardown |
| M416 `pure-admin/vue-pure-admin` `column/columns.tsx:58` | a `Sortable` never destroyed |
| M214, M247, M427 `hoppscotch/hoppscotch` collections, settings, history sync | each token refresh subscribes again and drops the handle to the old set |
| M005 `cloudfoundry/stratos` `service-summary-card.component.ts:14` | constructor subscribes to a stream on the root store |
| M199 `SAP/spartacus` `my-preferred-store.component.ts:56` | the same, behind a flag that is on by default |
| M330 `SAP/spartacus` `pickup-info-container.component.ts:30` | `take(1)` that never fires while the cart has nothing to pick up |
| M323 `DanWahlin/Angular-JumpStart` `customer-details.component.ts:10` | subscribes the parent route's params, which outlive the tab (a sample app) |

**Leaks on rare paths (15)**

| Leak | Path |
|---|---|
| M008 `vueuse/vueuse` `useDraggable/index.ts:267` | unmounted in mid-drag near the edge with `autoScroll`; the interval then throws every 16 ms |
| M118 `baptisteArno/typebot.io` `VoiceRecorder.tsx:85` | closed while the microphone prompt is open |
| M281 `appsmithorg/appsmith` `useSpaceDistributionEvents.ts:138` | unmounted in mid-drag |
| M148 `NG-ZORRO/ng-zorro-antd` `input-number.component.ts:521` | destroyed while a step button is held |
| M066 `NervJS/taro-ui` `tabs/index.tsx:118` | unmounted in mid-swipe |
| M002 `vueComponent/ant-design-vue` `useBreakpoint.ts:12` | theme changed while mounted |
| M241 `valor-software/ngx-bootstrap` `carousel.component.ts:794` | destroyed with `noPause` set |
| M187 `carbon-design-system/carbon` `swipeEvents.ts:111` | carousel destroyed while its container stays; destroy adds listeners |
| M140 `n8n-io/n8n` `coordinator/index.ts:97` | cancelled unload or bfcache restore |
| M157 `dcloudio/uni-app` `uni-h5.es.js:26443` | map script fails to load |
| M276 `jitsi/jitsi-meet` `dropbox/functions.web.ts:27` | popup closed without signing in |
| M041 `airyland/vux` `popup.js:69` | another popup keeps the shared mask alive |
| M202 `oruga-ui/oruga` `useInputHandler.ts:375` | invalid input unmounted inside a fieldset that stays |
| M210 `ionic-team/ionic-framework` `popover.tsx:395` | nested popovers under one that stays |
| M358 `shopware/shopware` `event-aware-analytics-event.js:86` | consent switched off and on in one page |

**Most leaks are a cleanup that fails, not one that is missing.** 20 of the 31 are
in code that has a removal or a teardown which misses this registration: M002,
M008, M013, M035, M041, M051, M066, M118, M148, M187, M202, M210, M214, M223, M241,
M247, M276, M281, M381, M427. In the other 11 nothing tries. (One reader's
grouping.) A detector that looks for a missing cleanup call is looking for the
smaller group. Of the 16 in ordinary use the split is even, 8 and 8; the 20 lean on
the rare paths. Weighted by stratum they are about 67% of the estimated leaks. No one-shot `setTimeout` is a leak, and it is the largest group in
both detectors; M148 is a timeout that re-arms itself.

**Left out by the criteria.** M179 (`stratos`) and M259 (`hoppscotch`) have a
teardown method that a caller forgets on some screens. "Removal elsewhere counts"
makes both `fp-released`, though the poll in M179 does run on.

### Item 6 — Estimate (2026-12-29)

`scripts/estimate.js`, `results/estimate-step2.json`: the same method as Resource
Leaks. The point estimates were recomputed separately in Python and agree.

| Product paths, watchers aside | Locations | Leaks seen | Share that leaks | 95% interval | Without rare paths |
|---|---|---|---|---|---|
| Reported by either | 31,548 | 31 | **6.7%** | 2.9–10.5% | 3.1% (0.1–6.5%) |
| Study 03 | 25,316 | 22 | **6.3%** | 2.0–10.5% | 2.9% (0.0–6.7%) |
| core-engine | 18,038 | 22 | **7.8%** | 2.4–13.2% | 4.3% (0.1–9.3%) |

Over all 44,834 locations Study 03 reported, tests and watchers included, about
**3.5%** leak (1,588). These replace two earlier figures: 1.5% after the first pass,
which had missed most leaks, and 4.2% from the 100 read twice.

- **Holds under every interval: more than 85% of what either detector reports in
  product code is not a leak.**
- React 7.0%, Vue 6.7%, Angular 5.4%, with intervals that overlap almost entirely:
  no difference between frameworks is shown.
- Listeners are where the leaks are: 6 of 30 sampled in React, 3 of 25 in Vue. Of 60
  sampled timeouts, 1.

The remaining width comes from the sample size, not the labels. Only more locations
would narrow it, and for listeners first.

# Stage 2 — Calibrate the memory rules (2026-12-29)

Decided 2026-12-29: **core-engine still does not read `.vue` files.** Reading them
means changing the shared walker, which moves other categories' published figures.
The cost is that most Vue components are not scanned; Vue code in `.ts` and `.js`
is. As in Resource Leaks, only the rules change.

The change is in `code-evolution-lab/packages/core-engine/src/rules/memory-rules.ts`,
with tests in `src/__tests__/memory-stage2.test.ts` (all 538 pass, the generator's included).
`scripts/eval-round.js` rescans the 404 kept trees with a build.

**What changed.** The rules asked whether a cleanup word stood nearby. They now ask
the three questions of the criteria, and report only when the file answers all of
them:

- **Held:** a listener or observer on `window`, `document`, `body` or `<html>`; an
  interval; an Angular subscription to a store, `router.events`, the parent route or
  a service's stream. One-shot timeouts and the component's own elements are out.
- **Repeats:** made in an effect, a mount hook or a component class, or in a class
  that removes listeners when it is destroyed. The app root, module level and code
  behind an "already installed" flag are out.
- **Not removed:** a removal counts only if it can work: same target, event,
  function reference and capture flag, and for an interval one that runs at unmount.

| Round | Change | Findings |
|---|---|---|
| r0 | core-engine 1.6.0 | 24,347 |
| r1 | the three questions | 126 |
| r2–r3 | functions that remove themselves, module-level functions, shadowed names, install-once flags; more component classes and factory functions | 111, 113 |
| r4–r5 | intervals cleared by a listener on `document`; `const body = document.body` | 112, 111 |
| r6 | count uses of a kept handle exactly (a bug the tests found) | 111 |
| r7 | after the blind reading: the same listener added twice in one effect counts once; a removal of another handler under a named event no longer hides one | 108 |
| r8 | two named event constants with different names are two events (found by the generator's check) | 108 |

r0 is below Step 1's 25,553 because files over 2 MB were not kept (1,159 findings,
all in bundles).

**Census of what is left** (`eval/census-r7.tsv`): all 108, read twice.

| Rule | Findings | Leaks | In ordinary use |
|---|---|---|---|
| missing-effect-cleanup | 36 | 32 | 16 |
| missing-event-removal | 35 | 27 | 24 |
| missing-subscription | 16 | 14 | 13 |
| missing-lifecycle-cleanup | 12 | 6 | 4 |
| missing-timer-cleanup | 9 | 8 | 2 |
| missing-observer-disconnect | 0 | 0 | 0 |
| **Total** | **108** | **87 (81%)** | **59 (55%)** |

Round 0's rate was about 8% in product code (Step 2). The 87 are in 35
repositories. Of the 21 that are not leaks, 14 are in something mounted once for the
life of the page, which one file cannot show.

**How the labels were made.** The first reading, by the author of the rules, was of
r6 (`eval/census-r6.tsv`, 76 leaks in 111). A second labeller read the same 111
blind, with 20 known non-leaks mixed in (`scripts/blind-census.js`,
`eval/second-labeller-census-2026-12-29.tsv`). It called none of the 20 a leak, and
agreed on 88 of the 111: **kappa 0.47**, lower than in Step 2. The 23 were settled
from the code (`eval/adjudication-census-2026-12-29.tsv`), 21 of them its way:

- 16 are leaks after all. The first reading had put "usually mounted once" down as
  once. The criteria say once only for a root rendered unconditionally and outside
  the router. 15 of the 16 are on rare paths, 9 of them in one repository
  (BigBlueButton's app shell).
- 5 are not: dead code, a repeated listener the browser ignores, a flag nothing
  resets, and two services provided per component.

So 81% leans on the wide reading of "repeats". The last column, 55%, does not.

**24 of the 108 have a removal that cannot work**, and 21 of those are leaks. This
is the pattern Step 2 found and the old rules could not see:

- a different capture flag: Mattermost (twice), Metabase, tldraw, editor.js, Rocket.Chat
- `.bind()` or an arrow function written twice: PostHog, tldraw, Spree, Immich

And in files with no matching removal at all: Signal Desktop's cleanup calls
`addEventListener` again, HedgeDoc adds on `window` and removes from `document`, and
Dify's cleanup forgets one of three.

**What became of them** (`results/upstream-2026-12-29.tsv`, each project's default
branch on 2026-12-29): of the 87, 53 are still there, 26 have been fixed or
rewritten, and 8 are in files that were removed. Among the fixed are the ones in
tldraw, PostHog, Excalidraw, Dify, tinacms and editor.js. Whether a leak was the
reason was not checked.

One is worse than a slow leak. BigBlueButton's `wake-lock/service.js:65` adds a
`visibilitychange` listener that calls the function that adds it. Run in Chromium
with a stand-in for the wake lock API, the listeners double at every return to the
tab: 2 at the start, 512 after eight (`runtime/run-wake-lock.js`,
`results/runtime-wake-lock.json`).

**Limits.**

- **The rules were tuned on the corpus they are scored on.** Expect less on new code.
- **They miss most leaks.** Of the 31 in Step 2's sample they report 6 (M013, M066,
  M141, M223, M323, M381). Most of the rest need another file, a type or
  knowledge of a library. This is the trade Resource Leaks made too: report few, report true.
- VueUse called outside a scope is not covered; most of those calls are in `.vue`.

The rules stay on by default, at `high` (an interval cleared only by a handler:
`medium`). `critical` is gone.

## Solution generator (done 2026-12-29)

Held to the Missing Index standard: paste the suggestion over the code it came
from, and the file parses and the finding is gone.

A leak is often fixed in two places, where the listener is added and where it
should be removed. So the rewrite covers the smallest construct that holds both:
the effect, the method or the statement. It is made by the rules
(`core-engine/src/rules/memory-fix.ts`), which can see the whole file, and offered
only after the edited file has been parsed and scanned again.
`core-engine/src/solutions/memory-generator.ts` hands it out.

| Finding | Findings | Rewrite | Leaks | Rewrite |
|---|---|---|---|---|
| missing-effect-cleanup | 36 | 34 | 32 | 31 |
| missing-event-removal | 35 | 13 | 27 | 13 |
| missing-subscription | 16 | 7 | 14 | 7 |
| missing-lifecycle-cleanup | 12 | 1 | 6 | 1 |
| missing-timer-cleanup | 9 | 4 | 8 | 4 |
| **Total** | **108** | **59 (55%)** | **87** | **56 (64%)** |

What the rewrites do: give the handler a name and return a cleanup; give the removal
the capture option of the add; name a function once where it was written twice;
correct a cleanup that calls `addEventListener` or removes from another target; clear
at unmount; and for Angular, end the subscription with what the class already has
(`untilDestroyed(this)`, or a subject that `ngOnDestroy` fires).

The other 49 get a note and no code, because the fix does not fit in one place:

- `.bind(this)` written in two methods: bind once, in the constructor or as a field;
- a subscription in a class with no way to end one: that needs an import and a field;
- an interval that a timeout starts: clearing only the interval lets the timeout
  start it again.

**Checked three ways.**

- `scripts/check-solutions.js` (`results/solutions-r8.json`): all 59 pasted into the
  scanned files from outside. Each spot is found exactly once, every file parses,
  every finding is gone and none is new; several rewrites in one file do not collide.
- `runtime/run-solutions.js` (`results/runtime-solutions.json`): seven of the
  projects' own files in Chromium, 50 mounts and unmounts. Each left 50 or 100
  listeners as scanned and 0 with the rewrite pasted in, and still had its listeners
  while mounted.
- All rewrites were read. That found one that is right but not enough: Mattermost's
  `color_input.tsx` removes its listener when the picker closes, not when it
  unmounts. The solution now says so.

The rewrites were not type-checked inside the projects. The parameter types added to
named handlers were checked under `strict` for 54 events on three targets.

# Stage 4 — Do the rules belong in a default scan? (2027-01-01)

Stage 2 scored the rules on the repositories they were tuned on: 87 of 108. Newer rules run by default only if at least
half of their findings are real on applications kept apart, so these are now held to that too. The criteria
(`eval/default-scan-criteria.md`) were written before any finding was read. The 52 applications of the caching story are
not in this story's corpus.

| | Findings | Leaks |
|---|---:|---:|
| All | 29 | **26 (90%)** |
| At most 4 per application, and three forks of one project counted once | 11 | 8 or 9 |

**Look at the second row.** 19 of the 29 come from one Angular application that subscribes to the language in every table and
never ends it, and three others are the same hook in three forks. So this is 26 real findings in 5 applications, not proof
of a 90% rate elsewhere. Both rows are over the bar, and the rules stay in the default scan.

The three wrong ones: a header that only the root component renders, a zoom handler made once for the life of the page, and a
timer that the parent component clears through `@ViewChild`.

Two readers, the second without seeing the first labels: they agree on 28 of 29 (kappa 0.78). The label is the
second one's (`eval/default-scan-labels.tsv`).

**The generator** was checked on the same 29: 17 rewrites, which all parse and remove their finding, and 12 notes. All were
read and none was wrong. Where one uses `takeUntil`, the file already imports it.

Also, 45 of the 52 applications have no finding at all. The rules are made to be quiet, and what they miss was not measured.

## Reproduce

Bash, from `stories/06-memory-leaks/`. Study 03's scan file is gitignored and only
on the machine that ran it.

```bash
node scripts/build-corpus.js                 # data/corpus.tsv
node scripts/pin-commits.js --parallel 8     # data/study03-commits.tsv; about 3 GB in PIN_WORK

# once: Study 03's detectors as CommonJS, from its own lockfile
(cd ../../studies/03-memory-leaks && npm ci && npx tsc src/step1-repo-scan/detector/*.ts \
  --outDir node_modules/.old-js/detector --rootDir src/step1-repo-scan/detector \
  --module commonjs --target es2020 --esModuleInterop --skipLibCheck)

export OLD_JS=$(realpath ../../studies/03-memory-leaks/node_modules/.old-js)
export CORE_ENGINE=<dir>/node_modules/@code-evolution/core-engine    # 1.6.0 from npm
export KEEP=<dir>                            # source files of every tree, about 6 GB
node scripts/scan-all.js --parallel 2        # results/raw/*.json, about 25 minutes
node scripts/find-commit.js <index>          # only for one that does not reproduce
node scripts/summarize.js                    # results/summary-step1.json
node scripts/parse-failures.js               # results/parse-failures-step1.json

node scripts/split-round0.js                 # results/split-round0.json
node scripts/vue-watchers.js                 # results/vue-watchers.json
node scripts/sample.js                       # eval/sample.json, eval/to-label.json
node scripts/contexts.js 1 40                # what the labeller reads, by sample number
node scripts/blind.js <dir>                  # the second labeller's set; key in eval/blind-key.json
node scripts/blind-rest.js <dir>             # the second set, 5 batches; key in eval/blind-rest-key.json
node scripts/agreement.js                    # results/agreement-step2.json
CORE_ENGINE=<build>/dist/index.js node scripts/eval-round.js r8 --parallel 2    # Stage 2, results/rounds/
CORE_ENGINE=<build>/dist/index.js node scripts/check-solutions.js r8
node scripts/estimate.js                     # results/estimate-step2.json, from eval/labels.tsv
(cd runtime && npm install --legacy-peer-deps && node run.js && node run-leaks.js && node run-leaks.js vueuse)
```
