# Resource Leaks — Detector Study (Reproducible)

This folder is the lab notebook for recalibrating Code Evolution Lab's
resource leak rules against the same repositories Study 06 scanned in March
2026, following the method of `stories/04-blocking-io/`: reproduce the
published numbers first, label before changing any rule, then fix and check
every fix against the labels.

## Stages

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 06 on its own corpus and commits, reconcile its numbers, and calibrate core-engine's resource rules | Step 0 done 2026-10-20 |
| 2 | Bring core-engine's resource leak detection to full coverage and add a solution generator | Not started |
| 3 | Publish the research report on stackinsight.dev | Not started |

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

## Step 1 — Reproduce Study 06 exactly, then reconcile its numbers (next)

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

## Reproduce

```bash
# from stories/05-resource-leaks/
node scripts/build-corpus.js
PIN_WORK=/path/to/cache node scripts/pin-commits.js --parallel 8
```
