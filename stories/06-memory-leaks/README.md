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
| 1 | Reproduce Study 03 on its own corpus and commits, reconcile its numbers, and calibrate core-engine's memory rules | Step 0 done 2026-12-28; Step 1 done 2026-12-29 (396 of 398 repositories reproduce exactly; 46,455 of 46,494 distinct findings) |
| 2 | Bring core-engine's memory leak detection to full coverage and add a solution generator | Not started |
| 3 | Publish the research report on stackinsight.dev | Not started |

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

## Step 2 — Split round 0 and label a sample (next)

1. Split the two finding sets by location: reported by both, by one, and why.
2. Fix the strata and sample sizes, then label under `eval/criteria.md`.

Open: **`.vue` files in core-engine.** Reading them means changing the shared
walker, which moves other categories' published figures. To be decided in Stage 2.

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
```
