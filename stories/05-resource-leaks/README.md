# Resource Leaks — Detector Study (Reproducible)

This folder is the lab notebook for recalibrating Code Evolution Lab's
resource leak rules against the same repositories Study 06 scanned in March
2026, following the method of `stories/04-blocking-io/`: reproduce the
published numbers first, label before changing any rule, then fix and check
every fix against the labels.

## Stages

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 06 on its own corpus and commits, reconcile its numbers, and calibrate core-engine's resource rules | Step 0 done 2026-10-20; Step 1 done 2026-12-24 (all 364 clones reproduce; 33,195 of 33,195 findings); Step 2 item 1 (round 0 split) and item 2 (labelling: 258 locations, blind second labeller on 100, kappa 0.92 on tp) done 2026-12-24 |
| 2 | Bring core-engine's resource leak detection to full coverage and add a solution generator | Done 2026-12-27: rules recalibrated (2,419 → 117 findings, both leaks kept, census 2 tp), then made experimental: off by default, severity low; released in core-engine 1.6.0. Solution generator: a note, no code, decided 2026-12-30 (item 6) |
| 3 | Publish the research report on stackinsight.dev | Study 06 estimate done 2026-12-27 (about 1.3% of 33,195 are leaks); article draft in `content/` |

## What is known going in

From `studies/06-resource-leaks/results/` and the published article
(`astro-blog/src/content/blog/resource-leaks-corpus-detector.md`, 2026-03-24):

| | Value |
|---|---|
| Rows in `corpus.md` (all scanned) | 368 (rows 21–48 and 147–150 were never written; Web APIs has 20 rows, not 50) |
| Distinct repositories (by URL) | 359 |
| Rows listed twice | 9: 4 under the same label (one clone, scanned twice), 5 under a second label (two clones) |
| Findings | 33,625 (runs 5 and 6, byte-identical files) |
| Findings in the 9 duplicate rows | 430 |
| Repositories with a finding | published 323 of 368 (87.8%); 318 of 359 distinct |
| Rows with zero findings | 41 (includes Go, Python and Dart projects: rancher, localstack, locust, dart-sass) |
| By pattern | event listener 19,385, stream 6,950, timer 4,835, connection 2,225, `resource_without_cleanup` 197, file handle 33 |
| By severity | medium 24,417, high 9,208 |
| Files scanned | not recorded |

Already visible before any rescan:

- **The denominator.** 323/368 counts labels over rows. Five repositories
  are counted twice under two labels (pg-promise, keyv, undici, dockerode,
  bullmq), and four rows are the same repository scanned twice. Deduplicated,
  it is 318 of 359 (88.6%), before removing repositories with no JavaScript.
- **"32 entries were filtered during loading"** (article) is not what
  happened: those 32 row numbers do not exist in `corpus.md`. The parser
  loaded every row there was.
- **`.pipe()` is counted as an unclosed stream.** 6,453 of the 6,950
  `unclosed_stream` findings are `pipe` calls, not `createReadStream` or
  `createWriteStream`.
- **`setTimeout` is counted as an unclosed timer.** 4,438 of 4,835
  `unclosed_timer` findings are one-shot `setTimeout` calls with no
  `clearTimeout` in the same function.
- **Event listeners are 57.7% of all findings**, and the rule fires on any
  `.on()`, `.addListener()` or `.addEventListener()` call with no remove call in
  the same function, whatever the receiver is.
- **The same file and line is reported more than once** 5,013 times within a
  single row's scan (chained `.on().on()` on one line, for example).
- **6,998 findings (20.8%) sit in directories such as `test`, `tests`,
  `examples`, `benchmarks` or `scripts`.** The scanner skips `test/` and
  `__tests__/` but not `tests/`, `e2e/` or `examples/`.
- **"Zero scan errors" counts only logged errors.** The detector parses with
  `errorRecovery` and returns no findings for a file that still fails to
  parse, and the scanner swallows any traverse error other than "Duplicate
  declaration". Neither is logged, and files scanned is not recorded, so
  nothing in the results shows how many files produced nothing for that
  reason.
- **The code that produced the published scan was committed after it.**
  `corpus.md`, `scanner.ts` and `resource-leak-detector.ts` all changed in
  `0d5d98c` (2026-03-24 23:08 +1100), six hours after the last run. The
  earlier committed detector (`2119fd0`, 2026-03-16) has no event listener
  rule at all, so it cannot be the one that ran. Step 1 has to show the
  committed version reproduces the findings.

core-engine (1.5.1) has three `resource/*` rules: `unclosed-connection`,
`unclosed-stream`, `unclosed-file-handle`. Study 06's timer and listener
patterns overlap core-engine's `memory/missing-timer-cleanup` and
`memory/missing-event-removal`, which belong to the Memory Leaks category
(Study 03). Which rules make up round 0 is open; see Step 1.

# Stage 1 — Reproduce Study 06

## Step 0 — Recover the corpus and the commits (done 2026-10-20)

Study 06 cloned with `--depth 1 --single-branch` into
`studies/06-resource-leaks/.repos/<label>`, that directory is gone, and the
findings do not record a commit. Unlike Study 02 the corpus was also edited
between runs, so the first job is to establish which list was scanned and
when each clone was made.

**The corpus.** `corpus.md` at `0d5d98c` parses to 368 rows with Study 06's
own parser, the same 368 every run reports. All 323 labels in the findings
are in it, each under the domain the findings record. So the committed file is
the scanned list.

**The runs.** Six scans are in `results/`, all on 2026-03-23/24 (UTC). Runs 1–4
named their files at the end of the run (the file mtimes match the names);
runs 5–6 named them at the start.

| Run | File stamp | Ended | Findings | Logged errors |
|---|---|---|---|---|
| 1 | 2026-03-23T09-36-15 | 09:36:15 | 14,907 | none recorded |
| 2 | 2026-03-23T10-40-42 | 10:40:42 | 15,054 | 23 (11 zero files, 9 duplicate declaration, 3 clone failed) |
| 3 | 2026-03-23T11-28-42 | 11:28:42 | 15,228 | 4 (3 zero files, 1 clone failed) |
| 4 | 2026-03-23T11-57-06 | 11:57:07 | 15,259 | 0 |
| 5 | 2026-03-23T13-09-13 | 13:16:50 | 33,625 | 0 |
| 6 | 2026-03-24T06-12-41 | 06:20:18 | 33,625 | 0 |

The jump from run 4 to run 5 is the detector change; corpus size stayed 368
throughout. The 23 rows that failed in run 2 were replaced before run 3
(`scripts/fix-corpus.js` records the first round; several were changed again by
hand), and the 4 that failed in run 3 were replaced before run 4.

**When each clone was made.** The scanner reuses an existing clone, so a
row's commit was fixed by the first run that cloned it: rows present from the
start by the end of run 1, the 19 first-round replacements by the end of run
3, the 4 second-round replacements by the end of run 4. That end time is the
row's `cutoff`. It is an upper bound only: Study 06 was scaffolded on
2026-03-16, and clones left by unrecorded earlier runs would be older.

- `scripts/build-corpus.js` writes `data/corpus.tsv`: 368 rows with label,
  URL, domain, Study 06's finding count, first run, cutoff, and
  `duplicate_of` / `shared_clone` for the 9 duplicate rows. First run: 345
  rows run 1, 19 rows run 3, 4 rows run 4.
- `scripts/pin-commits.js` writes `data/study06-commits.tsv`: one row per
  clone directory (364: the 4 same-label duplicates are pinned once), with
  branch, candidate commit, commit date and commits since the cutoff. It uses
  treeless bare clones (`--filter=tree:0`), enough for `rev-list --first-parent
  --before` and commit dates, and runs anywhere.

Run 2026-10-20 (from the cloud sandbox, 8 in parallel): 364 of 364 clones
have a candidate, and none failed to clone.

| | Value |
|---|---|
| Candidates | 364 / 364 |
| Candidate already the current tip (0 commits since cutoff) | 81 |
| Candidate within 1 day / 7 days of its cutoff | 59 / 152 |
| Candidate commit age at cutoff, median / p90 | 16.9 days / 832 days |
| Candidate older than a year at cutoff | 64 (inactive repositories: the date rule cannot be wrong for these) |
| Default branch other than `main` / `master` | 28 (`develop`, `next`, `latest`, version branches) |

The 5 URLs scanned under two labels get the same candidate under both
(pg-promise, bullmq, keyv, undici, dockerode), even where the two rows have
different cutoffs (dockerode: run 1 and run 4). If Step 1 pins both at that
commit, the duplicate findings are the same findings counted twice, not two
scans at different points in time.

The default branch is today's. A branch renamed since March (or a repository
moved) would point the candidate at a different line; Step 1's exact-match
check catches that.

A candidate becomes a pin only in Step 1, when Study 06's detector reproduces
that clone's findings exactly.

## Step 1 — Reproduce Study 06 exactly, then reconcile its numbers (done 2026-12-24)

`scan-repo.js` will check out the candidate and run Study 06's own
`resource-leak-detector.ts` (as committed in `0d5d98c`) with Study 06's own
walker: the `glob` pattern and ignore list from `scanner.ts`, the 1 MB file
limit, and the "Duplicate declaration" break. A clone is pinned when the
multiset of file + line + pattern + method matches Study 06 exactly; if not, it
tries neighbouring commits on the first-parent line, nearest first, as in
`stories/04-blocking-io/scripts/scan-repo.js`.

Two differences from Study 02 that Step 1 has to handle:

- **No file counts.** Study 06 did not record files scanned, so a match rests
  on findings alone. A row with zero findings matches at any commit that
  produces none, which pins nothing. Step 1 records file counts and the
  number of files that failed to parse, so those rows are at least described.
- **Windows paths.** The findings store `lib\response.js`. Run Step 1 on the
  same Windows machine Study 06 ran on.

Decisions before Step 1 runs:

1. ~~Round 0 for core-engine: the three `resource/*` rules only, or also the
   two `memory/*` rules?~~ Decided 2026-11-09: round 0 runs all five, but
   only the three `resource/*` rules are calibrated and changed in this story.
   `memory/missing-timer-cleanup` and `memory/missing-event-removal` are
   measured only (counts by rule, a labelled sample, no rule changes); changing
   them belongs to the Memory Leaks story on its own corpus. Whether `.on()`
   and `pipe` belong to the resource category is a Stage 2 question.

   Coverage by Study 06 method (pattern names, not matched findings): the three
   `resource/*` rules overlap 1,862 of 33,625 findings (5.5%: connect,
   getConnection, createConnection, createPool 1,332; createReadStream,
   createWriteStream 414; openSync 116); the two `memory/*` rules a further
   8,192 (setTimeout, setInterval 4,835; addEventListener 3,357), 10,054 in all
   (29.9%). Nothing in core-engine covers the other 23,571: `.on()` and
   addListener 16,028, `pipe` 6,453, `open` 893, `resource_without_cleanup` 197.

   Known before round 0, from `resource-rules.ts` and `memory-rules.ts` (1.5.1):
   - `connect` also matches a bare `connect(...)` call, so react-redux's
     `connect(mapState)(Comp)` is reported as an unclosed connection.
   - The close check passes on any `.close()`, `.end()`, `.release()` (and
     so on) anywhere in the function, whatever the receiver: `res.end()` hides
     an unreleased pool connection.
   - The two `memory/*` rules test for cleanup by substring over the enclosing
     function's source, or the whole file for module-level calls.
2. ~~The 41 zero-finding rows and the non-JavaScript repositories among them~~
   Decided 2026-11-09: do as Blocking I/O did. Keep the published 323/368
   for reference, and report prevalence on the deduplicated, pinned
   repositories twice: over all usable repositories, and over those with at
   least one JavaScript/TypeScript file scanned (Go, Python and Dart projects
   such as rancher, localstack, locust and dart-sass fall out of the second).
   Step 1 shows they do not: Study 06's walker picks up JavaScript in every
   usable repository (rancher 2 files, localstack 32, locust 49, dart-sass
   97), so the two figures are the same: 318 of 359 (88.6%).

### Step 1 tooling (2026-11-09)

- `scripts/scan-repo.js <index>` checks out one clone's candidate at
  `studies/06-resource-leaks/.repos/<label>` (the directory Study 06 cloned
  into) and runs Study 06's detector, compiled unchanged from `0d5d98c`, with
  Study 06's walker: glob 10 from the lockfile, the same pattern and ignore
  list, glob's own file order, and the "Duplicate declaration" `break`. It
  also counts what the detector skips silently (files over 1 MB, files that
  fail to parse) and records a partial checkout instead of failing. Rows that
  share a label are one clone; the second row is checked against the same scan
  under its own domain (`sharedMatch`). Then core-engine round 0 on the same
  checkout: the three `resource/*` rules plus the two measured `memory/*`
  rules. Writes `results/raw/<label>.json`.
- `scripts/scan-all.js` runs it over the 364 clones, resumable.
- `scripts/summarize.js` writes `results/summary-step1.json`: reproduction
  status, the reconciliation of the published 33,625, prevalence over usable
  repositories with and without the zero-file ones, Study 06's silent skips,
  and core-engine round 0 by rule with repeated file + line counts.

**The working directory matters.** glob 10 matches the relative ignore
patterns (`**/test/**`, `**/*.test.*`, `**/fixtures/**` ...) against paths
relative to the process's working directory. Study 06 ran from
`studies/06-resource-leaks` with its clones in `.repos/` below it, so the
ignores applied. Run from anywhere else, with the clone outside that
directory, none of them apply: the first trial (clones in a scratch directory)
gave express 18 findings for 11, fastify 260 for 29, feathers 49 for 11, every
extra one under `test/`. `scan-repo.js` now runs the glob from
`studies/06-resource-leaks` and clones into its `.repos/`; leave `WORK`
unset.

**Trial on Linux (2026-11-09), 12 clones, all at the candidate:**

| Clone | Published | Study 06 detector now | Result | core-engine round 0 |
|---|---|---|---|---|
| expressjs/express | 11 | 11 | pinned | 5 |
| fastify/fastify | 29 | 29 | pinned | 8 |
| feathersjs/feathers (rows 7 and 236) | 11 + 11 | 11 | pinned, second row matches | 0 |
| semantic-release/semantic-release | 0 | 0 (27 files) | empty | 1 |
| timgit/pg-promise, vitaly-t/pg-promise | 6, 6 | 6, 6 | pinned | 11, 11 |
| redis/node-redis (rows 114 and 390) | 132 + 132 | 132 | pinned | 110 |
| taskforcesh/bullmq, BullMQ/BullMQ | 13, 13 | 13, 13 | pinned | 4, 4 |
| mongodb/node-mongodb-native | 3,629 | 3,629 | pinned | 1,739 |
| ReactiveX/rxjs | 2,988 | 2,988 | pinned | 57 |
| cypress-io/cypress | 2,649 | 2,649 | pinned | 154 |

None of the 12 hit the "Duplicate declaration" stop, the one place where
glob's file order (which differs between NTFS and ext4) changes the result.
The full run is on Windows, as Study 06 was.

### Step 1 results (Windows, 2026-12-24): all 364 clones reproduce

| Clones | Count |
|---|---|
| Pinned: Study 06's findings reproduced exactly | 323 (313 at the candidate, 10 through `data/pin-overrides.tsv`) |
| Empty: zero findings published and zero now (pins nothing) | 41 |
| Not reproduced / error | 0 |
| **Total** | **364** |

No clone hit the "Duplicate declaration" stop, and no row sharing a clone
disagreed with its pair (`sharedMismatch` empty), so the four same-label rows
are the same findings counted twice under two domains.

**Reconciliation of the published 33,625:**

| | Findings |
|---|---|
| Published (runs 5 and 6) | 33,625 |
| In the 9 duplicate rows | −430 |
| Left | 33,195 |
| Reproduced exactly on the 359 distinct repositories | 33,195 |

Every published finding outside the duplicate rows is accounted for, at a
known commit.

**Prevalence:** 318 of 359 distinct repositories have a finding (88.6%),
against the published 323 of 368 (87.8%). The 0.8-point gap is the
duplicate rows alone: they add 9 to the denominator and 5 to the numerator
(the five repositories listed under a second label; the four same-label rows
were one label to begin with). Every repository
has at least one file the walker picks up (rancher 2, localstack 32, locust
49, dart-sass 97), so the figure without zero-file repositories is the same
318 of 359.

**What Study 06's detector skipped without saying so:** of 158,798 files
picked up, 271 over 1 MB (0.17%) and 809 that failed to parse (0.51%), both
returned as zero findings.

**The 10 clones the candidate missed** (first Windows run: 9 not reproduced,
1 network error). Located on Linux, recorded in `data/pin-overrides.tsv`,
then reproduced exactly on Windows at those commits:

| Clone | Published | Why the candidate missed | Pin |
|---|---|---|---|
| prisma/prisma | 95 | `main` now holds a different history (5,336 commits since the cutoff, new package layout); March's main is the `v7` branch | `33667c3` on v7, 2026-03-17 |
| pm2/pm2 | 177 | four commits dated 2026-02-08 ("v7 refactor") were pushed after the clone; the candidate picked them by date | `5b2b295`, 2026-02-06 |
| NodeBB/NodeBB | 717 | same count, three lines shifted in `admin/federation` | `5ed7eb6`, 2026-03-20 |
| hoppscotch/hoppscotch | 312 | one `pipe` missing in `sh-admin/src/main.ts`: a 2026-03-19 change not yet in the clone | `0892178`, 2026-03-18 |
| tj/commander.js | 8 | same count, lines shifted; the matching file is on a side line merged into master later, never on its first-parent line | `ff1d2ce`, 2025-09-27 |
| privatenumber/tsx | 26 | lines shifted in 10 files | `938e46c`, 2026-02-14 |
| livekit/server-sdk-js | 18 | network reset on the Windows run | candidate `e230829` |
| lovell/sharp | 8 | same count, lines shifted | `f6cdd36`, 2025-12-18 |
| sindresorhus/p-retry | 1 | line shifted | `0b1e298`, 4 states before the candidate |
| isaacs/node-lru-cache | 3 | lines shifted | `e787b9f`, 1 state before the candidate |

Commits dated before the cutoff but pushed after it (pm2, hoppscotch) are
the case `rev-list --before` cannot see: committer dates are not push dates.
Line search (`find.js`, not committed: a one-off) looked for commits where
every published finding's line still holds its method, then scanned the last
state before that file next changed.

**Superseded: this was not 1.5.1.** The Windows run's `CORE_ENGINE` was the
local `packages/core-engine/dist`, built 2026-10-01, before 1.5.0's walker
started skipping `tests/`, `fixtures/`, `cypress/` and the rest (source
changed 2026-10-19, dist never rebuilt). Round 0 with the published 1.5.1 is
9,847 findings: see Step 2. The figures below are kept as the record of what
ran.

**core-engine (stale build) on the 359:** 15,621 findings in 306 repositories, of
which 2,090 repeat a rule + file + line already reported (event removal
1,401, timer 638, stream 31, connection 20).

| core-engine rule | Round 0 | Study 06, same methods, same 359 |
|---|---|---|
| `resource/unclosed-connection` | 2,928 | 1,297 (connect 965, getConnection 190, createConnection 95, createPool 47) |
| `resource/unclosed-stream` | 993 | 414 (createReadStream 252, createWriteStream 162) |
| `resource/unclosed-file-handle` | 44 | 116 (`openSync`, reported as file handle or as stream) |
| `memory/missing-timer-cleanup` (measured only) | 8,401 | 4,746 (setTimeout 4,355, setInterval 391) |
| `memory/missing-event-removal` (measured only) | 3,255 | 3,349 (addEventListener) |
| Not covered by core-engine | — | 23,273 |
| **Total** | **15,621** | **33,195** |

Not covered: `.on()` 15,475, `addListener` 289, `pipe` 6,426, `open` as a
connection 889, `resource_without_cleanup` 194 (AbortController 83,
Worker 37, MessageChannel 33, WebSocket 32, BroadcastChannel 5,
EventSource 4).

One difference visible in the code, not yet measured: Study 06 only reports
a call inside a function (`getFunctionParent()`, no finding without one),
while core-engine's resource rules and both memory rules also report
module-level calls. Splitting round 0 by that, and by walker (core-engine
also scans `.jsx`/`.tsx` and skips a different directory list), is the first
job of Step 2.

## Step 2 — Split round 0 against Study 06, then label (items 1–3 done 2026-12-24)

Before labelling, every round 0 finding is put next to Study 06's, so the
labels go where the two detectors disagree.

**Trees.** `scripts/usable.js` writes `results/raw/_usable.json` (359
repositories, each Step 1 commit, Study 06's findings there).
`scripts/keep-trees.js` checks each one out in the cloud workspace and
prunes it to JS/TS (`.js .ts .jsx .tsx .mjs .cjs .mts .cts`) and
`package.json`: 4.0 GB for 359.

**Check.** `scripts/split-round0.js` reruns Study 06's detector and walker on
every pruned tree: all 359 reproduce Step 1's findings exactly. Three file
counts are one off with identical findings (sails 126 vs 127, vite 1,023 vs
1,024, ava 288 vs 287): symbolic links and names that Windows and Linux check
out differently. Its reimplementation of core-engine's walker matches
`filesScanned` in all 359.

**Round 0 is core-engine 1.5.1 from npm** (`results/round0.json`):
**9,847 findings in 283 repositories, 177,844 files.** Step 1's stale build
gave 15,621 on 247,458 files; every 1.5.1 finding is among them (0 extra), so
the 5,774 difference is the 1.5.0 walker alone.

**Split** (`results/split-round0.json`, with up to 25 examples per bucket for
labelling). Each core-engine finding goes to the first bucket that applies:
Study 06 reports the same call (`both`); the file is outside Study 06's file
set (`walker`); every matching call on the line is outside any function
(`module`; Study 06 never reports those); otherwise `logic`.

| core-engine 1.5.1 | Round 0 | both | module | walker | logic |
|---|---|---|---|---|---|
| `resource/unclosed-connection` | 1,901 | 1,191 | 521 | 166 (.jsx/.tsx) | 23 |
| `resource/unclosed-stream` | 504 | 370 | 65 | 6 | 63 |
| `resource/unclosed-file-handle` | 14 | 10 | 2 | 0 | 2 |
| `memory/missing-timer-cleanup` | 4,508 | 3,588 | 213 | 455 (444 .jsx/.tsx) | 252 |
| `memory/missing-event-removal` | 2,920 | 2,397 | 270 | 96 (83 .jsx/.tsx) | 157 |
| **Total** | **9,847** | **7,556** | **1,071** | **723** | **497** |

And Study 06's findings for the methods a core-engine rule covers (10,811 of
its 33,195), split the same way from the other side:

| Study 06, mapped to | Findings | both | walker (core-engine skips) | logic |
|---|---|---|---|---|
| connection (connect, getConnection, createConnection, createPool) | 1,297 | 1,191 | 106 (tests/ 102) | 0 |
| stream (createReadStream, createWriteStream) | 414 | 370 | 44 (tests/) | 0 |
| file handle (`openSync`, and `open` that Study 06 called a connection) | 1,005 | 10 | 97 | 898 |
| timer (setTimeout, setInterval) | 4,746 | 3,588 | 625 (tests/ 418) | 533 |
| event removal (addEventListener) | 3,349 | 2,397 | 173 (cypress/ 89, tests/ 73) | 779 |
| **Total** | **10,811** | **7,556** | **1,045** | **2,210** |

What the split says before any labelling:

- **Inside the same files and functions, the connection and stream rules
  agree with Study 06 almost completely.** Study 06 has no connection or
  stream finding core-engine misses there (logic 0 and 0); core-engine's extra
  findings are mostly calls outside a function (521 connections, 65 streams)
  and `.jsx`/`.tsx` files Study 06 never read.
- **Module-level calls are the largest disagreement: 1,071 findings.** A
  connection or pool opened at module level usually lives as long as the
  process. Whether those are leaks is the first labelling question.
- **Study 06's 898 file-handle "logic" findings are its `open` rule**:
  any `.open()` call (`window.open`, `indexedDB.open`, dialogs) counted as
  an unclosed connection. core-engine only takes `fs.open` and
  `fs.promises.open`. Labelling a sample settles which side is right.
- **Timer and listener "logic" runs both ways** (core-engine only 252 + 157,
  Study 06 only 533 + 779): the two rules test for cleanup differently
  (core-engine by substring over the enclosing function's source, Study 06 by
  the calls made in it). Labels decide.
- **1,045 Study 06 findings sit in directories 1.5.0 now skips**, mostly
  `tests/`: the walker change, as decided 2026-10-12.

### Step 2 item 2: first labelling pass (2026-12-24)

`eval/criteria.md` was written before any sampled finding was read. A
finding is `tp` only if what it acquires is not released on some path
**and** the acquisition repeats while the process lives. Two amendments were
made during the pass and are recorded there: vendored and generated assets
(from R008) and either end of a `.pipe()` (at R061); no earlier label
changed.

`scripts/sample.js` drew eight seeded samples from the split (seed
20261224), 260 draws over 258 distinct locations; `eval/context/<id>.txt`
shows each one's code without saying which detector or bucket it came from
(not committed: `sample.js` regenerates them from the kept trees).
One labeller (Claude) labelled all 258 (first pass: `eval/labels-pass1.tsv`), tracing callers
and teardown with `grep` in the kept trees. `scripts/estimate.js` writes
`results/estimate-step2.json`. Population counts are locations. The tables below are the adjudicated labels (`eval/labels.tsv`, item 3). Of the 258: fp-tooling 106, fp-not-resource 68, fp-released 60, fp-lifetime 7, tp 6, fp-oneshot 6, fp-owned 3, unsure 2.

| Sample | Bucket | n / population | tp | tp share (95% CI) |
|---|---|---|---|---|
| A | core-engine connection, module level | 40 / 520 | 0 | 0% (0–8.8%) |
| B | connection, both detectors | 40 / 1,177 | 0 | 0% (0–8.8%) |
| C | stream, both detectors | 40 / 369 | 1 | 2.5% (0.4–12.9%) |
| D | Study 06 `open`, not in core-engine | 40 / 755 | 0 | 0% (0–8.8%) |
| E | core-engine timer, logic | 25 / 109 | 0 | 0% (0–13.3%) |
| F | Study 06 timer, logic | 25 / 440 | 0 | 0% (0–13.3%) |
| G | core-engine event removal, logic | 25 / 59 | 3 | 12.0% (4.2–30.0%) |
| H | Study 06 addEventListener, logic | 25 / 355 | 2 | 8.0% (2.2–25.0%) |

Labels by sample:

| Sample | tooling | not a resource | released | lifetime | owned | one-shot | unsure | tp |
|---|---|---|---|---|---|---|---|---|
| A | 14 | 26 | 0 | 0 | 0 | 0 | 0 | 0 |
| B | 14 | 10 | 12 | 4 | 0 | 0 | 0 | 0 |
| C | 24 | 0 | 15 | 0 | 0 | 0 | 0 | 1 |
| D | 4 | 31 | 4 | 1 | 0 | 0 | 0 | 0 |
| E | 21 | 0 | 0 | 0 | 0 | 4 | 0 | 0 |
| F | 11 | 1 | 11 | 0 | 0 | 2 | 0 | 0 |
| G | 15 | 0 | 3 | 2 | 0 | 0 | 2 | 3 |
| H | 5 | 0 | 15 | 0 | 3 | 0 | 0 | 2 |

**What the first pass says:**

- **Where the two detectors agree, almost nothing is a leak.** 1 of 40
  connections and 1 of 40 streams that both report are `tp` in the first pass;
  after adjudication, 0 of 40 connections. Agreement is
  not evidence; the rules share the same mistakes.
- **The largest class is code that does not run in a product** (`fp-tooling`,
  106 of the 258 locations): `examples/`, `docs/` site bundles, `scripts/`, `benchmarks/`,
  a vendored yarn or swagger-ui, and CLIs and test runners. The 1.5.0 walker
  skips `tests/` but none of these.
- **Module-level connections are not leaks: 0 of 40.** 26 are react-redux
  `connect(mapStateToProps)`, which the rule matches by name, and 14 are
  tooling.
- **Study 06's `open` rule finds no leaks: 0 of 40;** 31 are dialogs,
  `window.open` and `XMLHttpRequest.open`. core-engine's choice to take only
  `fs.open` is right.
- **"Released elsewhere" is the third class** (`fp-released`, 60): a pool
  that releases internally, a stream returned to the caller or piped, a
  handle stored on `this` and closed in `close()`. Both rules look for a
  close call in the same function and miss ownership moving.
- **The six `tp`** (seven in the first pass; R201 is not one, see item 3): a window listener added per client and never removed
  (ably-js, R001 and R002); a `pagehide` listener added on every
  `addListener` in a Safari popup (bitwarden, R018); a debug log stream per
  `Program` that is never ended (blessed, R041); a `visibilitychange` listener
  added to `document` but removed from `window` (rxdb, R177 and R178, two
  plugins).

### Step 2 item 3: blind second labeller (2026-12-24)

A second labeller (a separate Claude agent) relabelled 100 locations: all 7
first-pass `tp` and both `unsure`, plus 91 drawn at random from the rest
(seed 20261225), sorted by id so the `tp` could not be picked out. It saw
`eval/criteria.md`, the context files and the kept trees, and not the first
pass. `scripts/compare-labels.js` writes `results/agreement-step2.json`.

| | Agreement | Cohen's kappa |
|---|---|---|
| All eight labels | 96 of 100 | 0.94 |
| `tp` against everything else | 99 of 100 | 0.92 |

Adjudicated in `eval/adjudication-2026-12-24.tsv`:

- **R201 is not a leak; the second labeller was right.** Rocket.Chat creates
  the ldapjs client with an idle timeout (`LDAP_Idle_Timeout`, default
  1,000 ms) and its `idle` handler calls `disconnect()`
  (`Connection.ts`:789–791). The first pass checked `testSearch()` and the
  class's other methods but not the client's own handlers. `tp` → `fp-released`.
- **R231, and R230 with it** (not in the blind set, same class): typeorm's
  SQLite query runners return the driver-wide connection from `connect()`
  (`AbstractSqliteQueryRunner.ts`:57); nothing is acquired.
  `fp-released` → `fp-not-resource`.
- **R167, R258**: both labels fit; the order of questions keeps the first
  pass's.

The labeller also named six places where the criteria left room (vendored
code that runs in the product, pass-through wrappers, automatic closes such
as idle timeouts, a project's bundle that includes dependencies, dev
processes, two labels that both fit). They are settled in the criteria's
amendment "after the blind second labeller"; only R201 depended on one.


# Stage 2 — Calibrate the resource rules

Decided 2026-12-24: change the three `resource/*` rules only. The shared
walker (`engine.ts`) is not touched, because a walker change moves every
category's published figures. **Open item: once all detectors have been
updated, revisit moving the non-product path list into the walker.**

The changes are in `code-evolution-lab/packages/core-engine/src/rules/resource-rules.ts`
with tests in `src/__tests__/resource-stage2.test.ts` (460 of 460 tests pass).
`scripts/eval-round.js` rescans the 359 kept trees with a build and scores it
against round 0 and the labels; `results/rounds/` holds each round.
`r0-check` (npm 1.5.1) reproduces round 0 exactly: 2,419 resource findings.

| Round | Change | connection | stream | file handle | Total |
|---|---|---|---|---|---|
| 0 | core-engine 1.5.1 | 1,901 | 504 | 14 | 2,419 |
| r1-paths | skip tests, specs, examples, samples, benchmarks, demos, docs, `scripts/`, `bin/`, top-level `tools/` `etc/` `dev/`, vendor, `*.min.js`, minified files | 1,317 | 305 | 9 | 1,631 |
| r2-acquisition | also skip module-level calls; react-redux `connect` (imported, or `connect(x)(Y)`); `x.getConnection().query(...)` used on the spot | 744 | 295 | 8 | 1,047 |
| r3-ownership | also skip a handle that leaves the function: returned, resolved, pushed into a pool, stored on an owner that closes it, a stream piped, given to `pipeline()` or any call, a response body; and `this.connect()` | 372 | 51 | 8 | 431 |

Against the first-pass labels (resource calls only), reported in round 0 →
r3: fp-tooling 52 → 5, fp-not-resource 36 → 1, fp-released 27 → 4,
fp-lifetime 4 → 3, tp 1 → 1.

**r3 was checked with two new samples** (`scripts/sample-round.js`, then a
redraw after a bug below; `eval/sample-s4.json`, labels in
`eval/labels-s3.tsv` and `eval/labels-s4.tsv`, 154 new locations):

| Sample | Population | tp | 95% CI |
|---|---|---|---|
| Removed by r3 (r2 → r3) | 577 locations | 0 of 40 | 0–8.8% |
| Still reported by r3 | 417 locations | 0 of 40 | 0–8.8% |

The second sample's labels: released 17, tooling 11, not a resource 7,
lifetime 5. Both known resource `tp` are still reported: blessed's
`Program._logger` (R041) and a new one, pm2's daemon opening an inspector
`Session` per `profileCPU`/`profileMEM` RPC and never disconnecting it
(`lib/Daemon.js:187`, S3056).

**Bug found on the way.** The first r3 build called `fn.traverse()` inside a
traversal with no scope; Babel throws there, and the rule's `try/catch`
turned that into "no findings for the rest of the file". That build reported
302 findings. Fixed (`traverse(fn.node, { noScope: true })`) and rerun: 431.
The first r3 sample (`eval/sample-s3.json`) was drawn from the broken build;
its labels are reused, its estimates are not.

**What this says.** The three changes remove 82% of the findings with no
sign of a lost leak, but what is left is still almost all false positives.
The rules recognise a connection or stream by the method name alone
(`connect`, `getConnection`, `createConnection`, `createReadStream`), and
in real code most of those calls are an owner's own lifecycle (a client's
`connect()`, a pool's `getConnection()` that a holder releases), an API
call named `getConnection`, or a handle a class keeps and closes elsewhere.
Two resource leaks (connection, stream or file handle) were found in about
400 labelled locations.

## Item 4: report only what is held (2026-12-27)

Decided 2026-12-27: report few, report true. Both leaks found so far keep
the handle under a name and never close it (blessed's `this._logger` write
stream; pm2's `new inspector.Session()` connected and never disconnected).
r4-strict therefore reports a connection or stream only if it is held:

- `x.connect()` only when `x` was made with `new` in the same function
  (a client connected elsewhere is its owner's); a bare `connect()` (nats)
  only when its result is kept;
- `createConnection`, `getConnection`, `createPool` and streams only when the
  result is kept in a local name or a member;
- everything from items 1–3 still applies.

| Round | connection | stream | file handle | Total |
|---|---|---|---|---|
| r3-ownership | 372 | 51 | 8 | 431 |
| r4-strict | 88 | 26 | 8 | 122 |

**Census, not a sample.** All 122 locations are labelled (`eval/census-r4.json`:
28 reuse earlier labels, 94 new in `eval/labels-r4.tsv`).

| r4-strict | Findings | tp | not a resource | tooling | released | lifetime |
|---|---|---|---|---|---|---|
| connection | 88 | 1 (pm2) | 45 | 17 | 19 | 6 |
| stream | 26 | 1 (blessed) | 0 | 17 | 7 | 1 |
| file handle | 8 | 0 | 0 | 6 | 2 | 0 |
| **Total** | **122** | **2 (1.6%)** | **45** | **40** | **28** | **7** |

- **`getConnection` is an accessor far more often than a pool checkout**: 45
  of 88 connection findings are `moduleGraph.getConnection(dep)` (webpack,
  17), `transaction.getConnection()` (sequelize, 11), a CDP or
  WebRTC lookup, or an ORM driver handing back its wrapper. The name does not
  say which.
- **Tooling that paths cannot see**: 40 are CLIs and test runners (Vitest,
  WebdriverIO, Nightwatch, drizzle-kit, the Prisma and trigger.dev CLIs)
  whose source lives in ordinary `src/` and `packages/` directories.
- **Ownership elsewhere** is still 28: a pool's `acquireRawConnection` that
  resolves the connection to the pool, a wrapper returned to the caller.
- One rule bug seen: the close check matches `x.closeSync()` but not a bare
  `closeSync(fd)` (commitizen, C006 and C007).

**What the census says.** In 359 widely used repositories, the three resource
rules at their strictest find 2 real leaks among 122 reports. Every round
kept both, and no sampled removal was a leak (0 of 40 per round), so the
rules are not losing leaks; the corpus has very few for them to find, and the
call names they key on (`connect`, `getConnection`, `createReadStream`)
belong mostly to code that manages its handles correctly.

## Item 5: experimental, off by default (2026-12-27)

Decided 2026-12-27, on the census: keep the item 1–4 logic, and make the
three resource rules **experimental**. A default scan no longer runs them;
they run only when named (`--category resource`, a rule id in `rules`, or
`includeExperimental: true`), and their severity is `low` (was `high`).
The alternative, removing them, was set aside: the census shows they find
real leaks (both of them), only very rarely.

In core-engine (unreleased, `packages/cli/CHANGELOG.md` [Unreleased]):

- `RuleDefinition.experimental` and `ScanOptions.includeExperimental`;
  `analyzeDirectory` drops an experimental rule unless its category or id is
  named or `includeExperimental` is set. The CLI's `analyze` and `baseline`
  and the GitHub Action all go through it.
- The close check counts a bare `closeSync(fd)`.
- 466 of 466 tests pass, including new ones for the default-off selection.

**r5-final** (the released logic, with `includeExperimental`): 117
findings, connection 88, stream 26, file handle 3. The five file-handle
findings gone since r4 are all labelled false positives (commitizen C006
and C007, release-it C050, a vendored ts-node copy S3008, node-gyp S3053).
Both leaks are still reported: **2 of 117 (1.7%)**.

## Item 6: solutions are a note, not code (2026-12-30)

Stage 2's goal named a solution generator, and the stage was closed without one
or a reason. Decided 2026-12-30: no rewrites. A resource finding gets one
solution, type `resource-check`, marked high risk, with no code. It says what to
check first (who closes the handle, does the code run more than once) and where a
close would go if the handle is this code's own.

- **2 of the 117 findings are leaks.** A rewrite would be offered for the other
  115, which are correct as they stand.
- **A wrong close does damage.** Most of the 115 are handles somebody else owns;
  closing one in a `finally` breaks whoever still uses it.
- **Two real cases are too few to check a generator against**, and blessed's fix
  goes in another method (`destroy()`), not around the call.

The rules' own recommendations said "wrap in try/finally" for every connection
and file handle, the same advice in words, so they were rewritten too. In
core-engine, unreleased; the private backend's 423-line generator is not ported.

# Stage 3 — How many of Study 06's findings are leaks

Every sample so far was drawn to calibrate core-engine, so none of them
represents Study 06's own findings: its two largest patterns, `.on()` and
`.pipe()`, two thirds of everything it reported, were never sampled. Decided
2026-12-27: draw a sample that does, as Blocking I/O did for Study 02.

`scripts/sample-study06.js` stratifies Study 06's 33,195 reproduced findings
(359 repositories) by pattern, seed 20261227, 200 draws; 15 reuse earlier
labels, 185 are new (`eval/labels-study06.tsv`, ids T001–T185). The criteria
gained an amendment for `.on()`, `.pipe()` and `new Worker` and its kin,
written before any of the sample was read. `scripts/estimate-study06.js`
writes `results/estimate-study06.json`.

| Pattern | Findings | Sampled | tp | tp share (95% CI) |
|---|---:|---:|---:|---|
| `.on()` | 15,475 | 50 | 1 | 2.0% (0.4–10.5%) |
| `.pipe()` | 6,426 | 40 | 0 | 0% (0–8.8%) |
| setTimeout | 4,355 | 30 | 0 | 0% (0–11.4%) |
| addEventListener | 3,349 | 25 | 1 | 4.0% (0.7–19.5%) |
| connection | 1,297 | 20 | 0 | 0% (0–16.1%) |
| `open` | 889 | 10 | 0 | 0% (0–27.8%) |
| stream | 414 | 10 | 0 | 0% (0–27.8%) |
| setInterval | 391 | 10 | 0 | 0% (0–27.8%) |
| other (addListener, openSync, Worker, ...) | 599 | 5 | 0 | 0% (0–43.4%) |
| **Total** | **33,195** | **200** | **2** | |

**Estimate: about 443 of 33,195 findings are leaks (1.3%).** 95% interval
0–1,620 (0–4.9%), stratified with Agresti–Coull adjusted shares so that a
stratum with no `tp` still contributes variance. The 5 `unsure` (minified
lines holding a whole bundle) would raise it to about 1,256 if every one were
a leak. Labels: fp-tooling 79, fp-not-resource 55, fp-owned 24, fp-released
22, fp-oneshot 10, unsure 5, fp-lifetime 3, tp 2.

- **`.pipe()` is almost never a stream**: 35 of 40 are RxJS or fp-ts
  `pipe()`, function composition.
- **`.on()` is almost always owned**: a listener on a request, socket, child
  process or stream created in the same scope (22 of 50), or code that never
  runs in a product (24).
- **The two new leaks**: bitwarden's desktop app adds an `ipcMain` listener
  each time browser integration is enabled and never removes it (T021), and
  tRPC's SSE consumer adds an `abort` listener to the caller's signal on
  every inactivity reconnect (T132).

**Every leak found in this story**, across 691 labelled locations: 9 in 7
repositories. Listeners: ably-js (R001, R002), bitwarden (R018, T021), rxdb
(R177, R178), tRPC (T132). Streams and connections: blessed (R041), pm2
(S3056).

## Reproduce

PowerShell, from `empirical-study/`:

```powershell
# once: Study 06's detector as CommonJS, from Study 06's own lockfile
cd studies\06-resource-leaks; npm ci
npx tsc src/step4-static-analysis/detector/resource-leak-detector.ts --outDir node_modules/.old-js --module commonjs --target es2020 --esModuleInterop --skipLibCheck
cd ..\..\stories\05-resource-leaks

$env:OLD_JS = (Resolve-Path ..\..\studies\06-resource-leaks\node_modules\.old-js).Path
$env:CORE_ENGINE = "C:\Users\liang\Projects\github\code-evolution-lab\packages\core-engine\dist\index.js"
$env:PIN_WORK = "$env:TEMP\r06-pin"          # only used with NEIGHBOURS
Remove-Item Env:WORK -ErrorAction SilentlyContinue

node scripts\build-corpus.js                       # data/corpus.tsv
node scripts\pin-commits.js --parallel 8           # data/study06-commits.tsv
node scripts\scan-all.js --only expressjs/express  # smoke test: expect "pinned (candidate) old=11/11"
node scripts\scan-all.js --parallel 2              # results/raw/*.json
node scripts\summarize.js                          # results/summary-step1.json

# after data/pin-overrides.tsv: rescan the 10, then summarise again
node scripts\scan-all.js --redo --only tj/commander.js,sindresorhus/p-retry,prisma/prisma,pm2/pm2,lovell/sharp,NodeBB/NodeBB,livekit/server-sdk-js,privatenumber/tsx,hoppscotch/hoppscotch,isaacs/node-lru-cache
node scripts\summarize.js
```

Step 2, in a cloud workspace (bash), with `_usable.json` copied over,
Study 06's detector built as above, and core-engine 1.5.1 from npm:

```bash
node scripts/usable.js                                   # results/raw/_usable.json (run where results/raw is)
KEEP=/work/keep node scripts/keep-trees.js --parallel 3   # 359 pruned trees, 4.0 GB
KEEP=/work/keep OLD_JS=<s06>/node_modules/.old-js \
  CORE_ENGINE=<dir>/node_modules/@code-evolution/core-engine \
  node scripts/split-round0.js --parallel 2               # results/round0.json, results/split-round0.json
KEEP=/work/keep node scripts/sample.js                     # eval/sample.json, eval/to-label.json, eval/context/
node scripts/estimate.js                                   # results/estimate-step2.json, from eval/labels.tsv
```

A clone that does not reproduce at its candidate can be retried on older
commits: `$env:NEIGHBOURS = 5; node scripts\scan-all.js --only owner/name --redo`
(needs the bare clones from `pin-commits.js` in `PIN_WORK`).
