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
| 1 | Reproduce Study 03 on its own corpus and commits, reconcile its numbers, and calibrate core-engine's memory rules | Step 0 done 2026-12-28 |
| 2 | Bring core-engine's memory leak detection to full coverage and add a solution generator | Not started |
| 3 | Publish the research report on stackinsight.dev | Not started |

## What is known going in

From `studies/03-memory-leaks/` and the published article
(`astro-blog/src/content/blog/memory-leak-empirical-study.md`, 2026-02-17).
Counts are in `results/summary-step0.json`, except the "Distinct" column, which
also drops row 361 (see below).

| | Published | Distinct repositories |
|---|---|---|
| Repositories | 500 | 420 |
| With at least one file scanned | not reported (478) | 398 |
| Files scanned | 714,217 | 602,029 |
| Findings | 55,864 | 46,398 |
| Repositories with a finding | 430 of 500 (86.0%) | 355 of 420 (84.5%); 355 of 398 with files (89.2%) |
| React / Vue / Angular repositories | 210 / 150 / 140 | 201 / 124 / 95 |

**The corpus**

- **500 rows are 420 repositories.** 79 rows repeat a URL already listed (63
  URLs, `ngrx/platform` six times), often under another label, such as
  `ngrx/effects`. Row 361 (`vuejs/devtools-next`) is row 134 (`vuejs/devtools`)
  after a rename.
- **16 URLs were scanned under two or three frameworks**, by a different
  detector each time. The distinct column keeps the first row, so its finding
  count depends on that choice.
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
- **TypeScript in `.vue` files does not parse.** The parser enables TypeScript
  by file extension, and `.vue` is not on the list, so a script block with type
  syntax is a parse error and the file is skipped silently. Only 1,866 findings
  are in `.vue` files. Step 1 counts the files lost.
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
- Not read at all: `.vue` files. `engine.ts` has no such extension.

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
candidate, covering 46,359 of 46,398 findings.

**17 candidates come from a copy.** The `ngneat` organization is no longer on
GitHub. `data/url-overrides.tsv` points its repositories at `ngneat-archive`, a
third-party copy, and their status ends in `_from_copy`. Nothing about them
counts until Step 1 matches them.

**The criteria.** `eval/criteria.md` was written before any sampled finding was
read.

## Step 1 — Reproduce Study 03 exactly, then reconcile its numbers (next)

Check out each candidate, run Study 03's own detector and walker unchanged, and
compare. Unlike Study 06, Study 03 recorded the number of files scanned, so a
row is pinned only when **both** match: the multiset of file + line + type +
setup call, and the file count. That also gives some evidence for the 43
candidates whose repositories had files but no findings.

Things to handle:

- **Run it on the same Windows machine.** Line endings change file sizes, and
  the walker drops files over 500,000 bytes. Names Windows cannot create also
  matter.
- **Repositories scanned under several frameworks** need each detector run.
- **Count what is skipped silently**: files that fail to parse, `.vue` files
  above all.

Decisions needed before round 0:

1. **Which framework counts** for the 16 URLs scanned under several. It moves
   the distinct finding count, not the repository count.
2. **`.vue` files in core-engine.** Without them, Vue single-file components are
   invisible to every rule. Reading them means changing the shared walker,
   which moves other categories' published figures. Proposed: measure what is
   missed in Step 1, decide in Stage 2.

## Reproduce Step 0

```bash
cd stories/06-memory-leaks
node scripts/build-corpus.js                # needs Study 03's scan file (gitignored)
node scripts/pin-commits.js --parallel 8    # network, about 3 GB in PIN_WORK
```
