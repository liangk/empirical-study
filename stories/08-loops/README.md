# Story 08 — Loops

Follows the method of `stories/07-redos/`: reproduce the published study at the commits it
scanned, find out how much of what it reports is real, recalibrate core-engine's rules on
that, then write it up.

**Question:** which loops in real projects get slow as the data grows, and can be fixed
without changing what they do?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 04 on its own corpus and commits, reconcile its numbers, and label what is real | Steps 0 and 1 done 2026-12-30: 20 of 20 repositories and all 2,238 findings reproduce. Step 2 done the same day: 51 applications added, 365 places labelled, 23 of them real. About 4% of core-engine 1.8.0's findings there are |
| 2 | Recalibrate core-engine's `loop/*` rules | Done 2026-12-31. 24 of the 51 findings in the held-out applications are real (47%), under the half set beforehand, so all loop rules are off by default. No solution generator |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 04 article | Written 2026-12-31: `content/loops-detection-story.md`, and a correction at the top of the Study 04 article |

JavaScript and TypeScript only. Study 04's 20 Python repositories are left out.

# Stage 1 — Reproduce Study 04

## Step 0 — What the numbers are made of (2026-12-30)

From `studies/04-loop-performance/` and the published article
(`astro-blog/src/content/blog/loop-performance-empirical-study.md`, February 2026).

### The detector does not look for the loop the article is about

`scripts/check-detector.js` runs Study 04's detector and core-engine 1.8.0, both
unchanged, on 21 small examples (`results/detector-check.json`):

| Example | Can be fixed | Study 04 | core-engine |
|---|---|---|---|
| Two nested loops, the article's own 64× case (BM-04) | Yes | **No** | Yes |
| `orders.find()` inside a loop | Yes | **No** | **No** |
| `list.includes()` inside a loop or a `filter` | Yes | **No** | **No** |
| `forEach` in a `forEach` over an unrelated list | Yes | **No** | **No** |
| `{ ...acc }` in a `reduce` | Yes | **No** | **No** |
| `await` in a loop, independent requests | Yes | Yes | Yes |
| `JSON.parse` of the same string each time | Yes | Yes | Yes |
| `Promise.all(ids.map(async ...))`, the article's fix | No | **Yes** | **Yes, high** |
| `await` for the next page, or a retry | No | **Yes** | **Yes, high** |
| `JSON.parse` of a different line each time | No | **Yes** | **Yes, high** |
| Three `forEach` over an item's own children | No | **Yes** | **Yes** |

Of 9 examples that can be fixed, Study 04 reports 3 and core-engine 4. Of 12 that need no
fix, both report 10.

- **`nested-loops` needs three levels.** The code asks for two loops *around* the loop. So
  nearly all of the 343 published nested loops are deeper ones, and the plain two-level
  loop that the benchmark measures was not counted.
- **`chained-array-methods` can never fire**, in either. It asks for one node to be a
  member expression and a call expression at once.
- **A function boundary does not stop the search.** An `await` in a callback that is only
  defined inside a loop counts as an `await` in the loop.

### Figures in the article that do not match the data

| Article | Data |
|---|---|
| "% of JS repos": 42.5, 42.5, 27.5, 40.0, 22.5 | Divided by all 40 repositories, 20 of them Python. Of the 20 JavaScript ones: **85, 85, 55, 80, 45** |
| Nested loops in "38% of repos" (summary) | 27.5% in the article's own table |
| Sequential await 36.3× at 50 and 75.3× at 100 | 33.2× and 45.8× in the only results file kept |
| Failures at 200 requests, so no figure | The same file has 200: 46.2× |
| Nested `forEach`, 6×, "flat across all input sizes" | 1.3× and 1.4× at 1,000 and 10,000 rows, 5.9× at 100,000 |
| `filter().map()` is 0.99× | 1.3× at 100,000 |

The "2 ms" server took 15 ms a request, and so did the 10 ms one, probably the timer on
Windows. The speedups come from that latency.

**What stands:** BM-04, and it is stronger than published. Medians:

| Items | Nested loop | `Map` | |
|---:|---:|---:|---|
| 10 | 0.011 ms | 0.032 ms | 3 times slower |
| 100 | 0.029 ms | 0.036 ms | about the same |
| 1,000 | 1.0 ms | 0.14 ms | 7× |
| 10,000 | 62 ms | 0.95 ms | 65× |
| 100,000 | 6,708 ms | 9.2 ms | 727× |

From 10,000 to 100,000 the loop takes 108 times longer, which is plain O(n²). The article's
exponent of 1.47 comes from fitting the small sizes too. And below about 100 items the fix
does nothing, so size decides whether a finding is real.

**The criteria** (`eval/criteria.md`) were written before any finding was read.

## Step 1 — Reproduce, and split by structure (2026-12-30)

**All 20 repositories reproduce exactly**: the same number of files and the same findings,
by file, line and kind. No commit was recorded, so `scripts/pin-commits.js` takes the last
one before the scan ended and proves it by rescanning (`data/study04-commits.tsv`). The
first candidate was right every time. In `parcel` and `p5.js` the default branch has
changed since, so they are pinned on `v2` and `v1`. Where a neighbouring commit would give
the same result, the pin is one of several equal ones.

1,395 of the 2,238 findings (62%) are in tests, examples, docs, scripts and similar paths.
932 of the 38,495 files did not parse and were counted as clean, 232 of them product code.

**What the 2,238 are** (`scripts/census.js`, `results/summary-step1.json`):

| Kind | All | Do not run once per pass | Product code |
|---|---:|---:|---:|
| Sequential await | 895 | 459 (51%) | 267 |
| Regex | 723 | 146 (20%) | 311 |
| Nested loops | 343 | 16 (5%) | 134 |
| Nested array methods | 241 | 76 (32%) | 122 |
| `JSON.parse` | 36 | 7 (19%) | 9 |
| **All** | **2,238** | **704 (31%)** | **843** |

- **Await:** 343 sit in a function only defined in the loop, and 79 in an array callback,
  where they do not wait for each other.
- **Regex:** 529 of the 723 are literals in a real loop, which the article itself says cost
  nothing. 9 build the same regex again on every pass.
- **`JSON.parse`:** 1 of the 36 parses the same input again. The 46× in the article
  applies to that one.
- **Nested loops:** 99 of the 343 go over a collection unrelated to the outer loops. 184
  walk data that comes from the pass, and 44 count to a fixed number.

**What neither the study nor its article counted** (product code):

| Inside a loop, over an unrelated collection | Places |
|---|---:|
| A second `for` or `for...of` | 188 |
| `includes()` or `indexOf()` | 135 |
| `find()`, `findIndex()`, `some()`, `every()`, `filter()`, `forEach()` | 70 |

These are places to read, not findings. Some lists are three items long, and
`includes()` may be on a string. "Unrelated" is decided from names in the same file.

**core-engine 1.8.0 on the same code:** 2,505 findings, 1,385 in product paths, 640 of
them `high`.

| Rule | All | Product | Severity |
|---|---:|---:|---|
| `nested-loops` | 1,462 | 676 | 252 high, 1,210 medium |
| `regex-in-loop` | 483 | 311 | 36 medium, 447 low |
| `sequential-await` | 367 | 267 | high |
| `nested-array-methods` | 172 | 122 | medium |
| `json-parse-in-loop` | 21 | 9 | high |
| `chained-array-methods` | 0 | 0 | |

`nested-loops` checks only the name of the outer loop variable. A collection put in a local
variable first (`const kids = node.children`) counts as unrelated, and so does counting to
four.

## Step 2 — Which of them are real

### Item 1 — A second corpus: 51 applications (2026-12-30)

Study 04's repositories are libraries and build tools, with almost no code that handles
rows or requests. So a second corpus was added, by a rule written before any loop in it was
counted (`eval/criteria.md`, Amendments): products people install and use as they are, with a
database client in JavaScript, out of every repository stories 03 to 07 have a commit for.

Of 77 candidates judged to be applications, 51 are in. 24 have no JavaScript database client,
one is under 100 files and one commit is gone from GitHub. `data/apps-considered.tsv` has the
judgement, the ones left out as frameworks or templates included, and `data/apps-corpus.tsv`
the checks and commits. Two gaps in the list of database clients (`slonik`, and optional
dependencies) were found from the first run and closed. They let in Logto and The Lounge.

**The applications are split in two, by repository:** 26 to tune the rules on and 25 held out.
Story 07 tuned and scored on the same repositories, and could not say how its rules do on
others.

### Item 2 — Where to read (2026-12-30)

`scripts/candidates.js` collects every place in product code where a loop could repeat work
it need not, and marks what core-engine 1.8.0 reports there.

| Kind | Study 04's 20 | 51 applications | core-engine reports, of the 51 |
|---|---:|---:|---:|
| `await` in a loop body | 301 | 17,084 | 16,773 |
| `includes`, `indexOf` over an unrelated collection | 122 | 6,720 | 0 |
| `find`, `filter`, `some`, ... over one | 75 | 5,965 | 1,055 |
| The accumulator copied in a `reduce` | 18 | 1,895 | 0 |
| A nested `for` over one | 166 | 1,064 | 984 |
| `JSON.parse`, `new RegExp` of the same input | 5 | 65 | 64 |
| **All** | **687** | **32,793** | **18,876** |

These are places, not findings. Kibana has 5,539 of the 32,793 and n8n 5,452.

The counts for Study 04's repositories differ a little from Step 1's: this script also reads
Flow, which Study 04's detector and core-engine skip, and follows optional chaining.

**core-engine reports 37,230 findings in the 51 applications, 23,869 of them `high`.** The
median application gets 412. 18,307 (49%) are at none of the places above:

| Rule | Findings | At a place above | The rest |
|---|---:|---:|---:|
| `sequential-await` | 22,085 | 16,793 | 5,292 |
| `nested-loops` | 5,588 | 1,001 | 4,587 |
| `nested-array-methods` | 4,915 | 1,060 | 3,855 |
| `regex-in-loop` | 3,509 | 51 | 3,458 |
| `json-parse-in-loop` | 1,133 | 18 | 1,115 |

"The rest" is an `await` that does not wait in the loop, a loop over the item's own children or
to a fixed number, a regex literal, or a different string each time. A small part is in the
965 files with lines over 1,000 characters and the 20 that did not parse, which the script
leaves out.

It reports none of the 8,615 places with `includes`, `indexOf` or a copied accumulator, and
`find()` and the like only when two loops deep, for the depth and not for the scan.

**core-engine skips whole files** that use Flow or an `accessor` class field, about 380 product
files in AFFiNE alone. That is its parser, not the loop rules.

### Item 3 — The sample (drawn 2026-12-30)

`scripts/sample.js`, seed 20261230: 365 places (`eval/sample.tsv`), 150 from each half of the
applications and 65 from Study 04's repositories. No repository gives more than a tenth of a
stratum. The sheet does not say what core-engine reported.

| | await | loop | method | includes | copy | repeat | other |
|---|---|---|---|---|---|---|---|
| Tune | 30 of 4,868 | 25 of 350 | 30 of 2,680 | 25 of 2,867 | 15 of 403 | 10 of 18 | 15 of 7,155 |
| Held-out | 30 of 12,216 | 25 of 714 | 30 of 3,285 | 25 of 3,853 | 15 of 1,492 | 10 of 47 | 15 of 10,842 |
| Study 04 | 15 of 301 | 15 of 166 | 15 of 75 | 10 of 122 | 5 of 18 | 5 of 5 | — |

`other` is what core-engine reports and the script does not collect. It is there to check the
script: those should come out as not real.

### Item 4 — The labels (2026-12-30)

All 365 places were read against `eval/criteria.md`. Two blind readers then took 133 of them
again: every `tp` and `unsure`, every write that stops at a failure, and 100 at random from the
rest. The two readings gave the same label on 117 of 133 (kappa 0.84), and agreed on real or
not on 126 (kappa 0.83).

Adjudication dropped 3 of the first reading's 24 and added 2 of the 100 random ones. So
among the 232 places read once, about 2 in 100 may be real and missed.

**23 of the 365 are real.** Why the others are not:

| | Places |
|---|---:|
| One side stays small: a fixed list, or things a person adds one at a time | 179 |
| The work is needed: every pair is the output, the item's own children, the next page | 67 |
| Tests, tools, seeds, vendored code | 43 |
| It costs next to nothing: a regex literal, `new RegExp` with the same text | 27 |
| Order matters: a transaction, a delay on purpose, a write that stops at a failure | 13 |
| It does not run once per pass, or already runs in parallel | 13 |

**Size is the main reason, and the hardest for a rule to see.** The code looks the same for
ten options and for ten thousand rows.

| Kind | Real, of the applications' sample | 95% interval | Real, of Study 04's |
|---|---:|---:|---:|
| `find`, `filter`, `some`, ... | 7 of 60 | 6–22% | 2 of 15 |
| Accumulator copied in a `reduce` | 4 of 30 | 5–30% | 0 of 5 |
| `await` | 4 of 60 | 3–16% | 1 of 15 |
| `includes`, `indexOf` | 2 of 50 | 1–14% | 0 of 10 |
| Nested `for` | 2 of 50 | 1–14% | 0 of 15 |
| `JSON.parse`, `new RegExp`, same input | 0 of 20 | 0–16% | 1 of 5 |
| Anything else core-engine reports | 0 of 30 | 0–11% | — |

**core-engine 1.8.0:** of its findings in the applications, about 4% are real (9 of the 173
sampled, weighted by kind). It reports 9 of the 19 real places in the applications' sample and
misses 10: four `find` or `findIndex` calls, both `includes`, and all four copies.

### Item 5 — Measured (2026-12-30)

`runtime/measure.js` runs 15 of the 23 as minimal copies of the projects' own loops, next to
the fix, on made-up data. The output has to be the same (`results/measure.json`, Node 22). Two
more share the shape of a case that was run, one is covered by the `new RegExp` timing in the
criteria, and the five awaits were not run. The file also has P048, dropped at adjudication.

| | At 100 items | At 1,000 | At 10,000 |
|---|---:|---:|---:|
| Slowest before the fix | 1.9 ms | 195 ms | 12 s |
| Median before the fix | 0.03 ms | 2.4 ms | 127 ms |
| Fix is faster by | 0.65 to 18 times | 2.9 to 824 times | 29 times or more |

At 100 items one fix is slower than the loop, and most save hundredths of a millisecond.
Every one passes the bar set in the criteria, twice as fast at 1,000.

### What the labels rest on

- **"Hand-made" things count as small**: columns, form fields, workflow nodes, selected
  options. That decides 69 places. If all of them could grow, up to 92 of 365 would be real, not 23.
- **A write that stops at the first failure is not counted**, because in parallel the later
  writes would have started. That decides 7 awaits.
- **Small numbers.** 19 real places in 300 from the applications. The intervals are wide, and
  the limit per repository means the sample is not a plain random one.
- **All readers were AI assistants.** The second ones were blind to the first labels, not to
  the way such a reader thinks.
- **The held-out labels have been read** by the assistant that made them. They are kept in a
  file of their own (`eval/labels-held-out.tsv`), rules are to be changed on
  `eval/labels-tune.tsv` alone, and the held-out half is scored once at the end.
  `runtime/measure.js` has cases from both halves.
- **The tuning half has 6 real places** (10 with Study 04's), and none of them is a copied
  accumulator. More will have to be read there before a rule can be tuned.

# Stage 2 — Recalibrate the rules (2026-12-31)

## What changed in core-engine

| Rule | 1.8.0 | Now |
|---|---|---|
| `array-scan-in-loop` | | New. A list searched once per item of another. Runs with `--category loop` |
| `accumulator-copy` | | New. Everything built so far copied for every item. The same |
| `sequential-await` | high | low, only with `--experimental` or by id |
| `nested-loops`, `nested-array-methods`, `regex-in-loop`, `json-parse-in-loop` | low to high | The same |
| `chained-array-methods` | Never fired | Removed |

Tests, scripts, examples, migrations, seeds and minified files are left out.

**The two new rules want to see where the size comes from.** On the tuning half, 5,088 places
have the shape of a keyed search inside a loop, and nothing in the shape tells ten options from
ten thousand rows. So both sides have to come from something that grows, in the same file: rows
of a query, the lines of a text, files on disk, or an array filled from one of these. A query for
one page does not count, nor does a name that stands for a short list (`roles`, `options`), nor a
loop that waits for a request on every pass.

Two weaker conditions were tried on the tuning half and dropped. Both were judged from the call
alone, without labels:

- **Only the searched side is known to grow:** 36 more places, about a third of them real. The
  other side is often the few ids in one request.
- **A list that searches itself, of unknown size:** 93 more places, about one in five real. Most
  remove duplicates from a short list.

## Scored

Every finding was read, not a sample (`eval/stage2-tune.tsv`, `eval/stage2-held-out.tsv`,
`results/summary-stage2.json`). The held-out half had a second, blind reader for all 51.

| | Tuning half, with Study 04's 20 | Held-out applications |
|---|---:|---:|
| Repositories | 46 | 25 |
| Findings | 34, in 10 repositories | 51, in 12 |
| **Real** | **16 (47%)** | **24 (47%)** |
| 95% interval | 32–63% | 34–61% |
| `array-scan-in-loop` | 13 of 30 | 19 of 39 |
| `accumulator-copy` | 3 of 4 | 5 of 12 |

In 1.8.0 the loop rules made 24,202 findings in the same 25 applications, and about 4% of its
findings in all 51 are real.

**So they stay off.** The condition for a default scan was written down before the held-out half
was run (`eval/criteria.md`): at least half real. The first reading had 28 of 51, the blind one
24, and they agreed on 43 (kappa 0.69). Adjudication gave 24. The blind reader found things the
first had missed, such as a second blob store that AFFiNE never passes. Three of the 51 are close
to the line, and the result is under half whichever way they go (22 to 25).

What the others are: 23 lists that stay small and 4 tools.

## What the figure rests on

- **One file has 14 of the 51 findings.** Lightdash copies a project with a `find` per chart, tile
  and tab in `ProjectModel.ts`, and 10 of the 14 are real. Without that file it is 14 of 37 (38%).
- **They miss most real problems.** Of the 18 real scans, copies and repeats that Step 2 found in
  a random sample, they report 2. In most of the others the list comes in as a parameter, a prop
  or a field, and nothing in the file says how large it is.
- **One change after scoring.** `order` was in the list of short things, for sort orders, so
  customers' orders were passed over. Without it both halves give the same findings, so the figure
  holds for the final rules.
- **All readers were AI assistants**, as in Stage 1.

## Also changed

- **core-engine reads files with `accessor` fields or Flow types.** It skipped them without a word:
  762 files in the 71 repositories. In them the other categories find 152 things, 117 of them
  synchronous file calls.
- **No solution generator.** Each finding says which `Map` or `Set` to make. Rewriting code when
  half of the findings need no change would do more harm than good.

## What a default scan is made of (2026-12-31)

With the loop rules off, `scripts/default-scan.js` counted what a default scan of the 51
applications reports (`results/default-scan.json`). Counts only, nothing was labelled. The npm
READMEs of code-evolution-lab quote it.

- **Most of it comes from rules nobody has checked.** Bundle, DOM and caching, which had no story
  yet, make 21,133 of the 29,496 findings (72%). Kibana has a third of all findings. In the median
  application the share is 60%.
- **The score is 69 to 99**, median 94. It hardly tells the applications apart.
- **ever-gauzy did not finish** in ten minutes and is left out. The caching rules walk a whole
  function again for every call in it, and its generated migrations have up to 3 MB in one.

# Stage 3 — The article and the correction (2026-12-31)

The article is `content/loops-detection-story.md`. Study 04's article gets a correction at the
top, and its text and tables stay as published. The correction covers the figures listed in
Step 0. Its Python half was not checked again.

Two loops were timed again for the article, on rows as a database driver would return them
(`runtime/article.js`, `results/article.json`):

| | 100 | 1,000 | 10,000 |
|---|---:|---:|---:|
| Activepieces, cells of each record, 10 fields (T31) | 0.83 ms | 36 ms | 4,450 ms |
| The same, grouped in a `Map` first | 0.06 ms | 0.22 ms | 3.2 ms |
| Kibana, map of index buckets (P111) | 0.18 ms | 98 ms | 12,200 ms |
| The same, assigned to the accumulator | 0.03 ms | 0.18 ms | 2.6 ms |

10,000 records is Activepieces' own default limit for a table. On 31 December its default branch
has the `Map`, while the Kibana copy and AFFiNE's search (P179) are still there.

## Reproduce

```bash
cd studies/04-loop-performance && npm ci
npx tsc --target es2022 --module commonjs --esModuleInterop --skipLibCheck \
  --outDir dist src/step4-static-analysis/detector/js-loop-detector.ts

cd ../../stories/08-loops
export DETECTOR=../../studies/04-loop-performance/dist/js-loop-detector.js
export CORE_ENGINE=<core-engine 1.8.0>/dist/index.js
export WORK=/some/folder/outside/git     # must exist, 2 GB

node scripts/check-detector.js
node scripts/build-corpus.js   # needs Study 04's results/, which is not in git
node scripts/pin-commits.js    # the same, about 10 minutes
node scripts/census.js         # about 2 minutes

export STUDY04_CLONES=$WORK
export APPS=/another/folder/outside/git  # must exist, 16 GB
WORK=$APPS node scripts/build-apps.js    # about 25 minutes
node --max-old-space-size=10000 scripts/candidates.js   # about 8 minutes
node scripts/sample.js
node scripts/context.js all     # the code around each place, for a labeller
node scripts/estimate.js
node runtime/measure.js        # about 1 minute

# Stage 2: a core-engine build with the new rules, not 1.8.0
export CORE_ENGINE=<code-evolution-lab>/packages/core-engine/dist/index.js
node --max-old-space-size=8000 scripts/stage2.js tune
node --max-old-space-size=8000 scripts/stage2.js held-out   # about 2 minutes together
node scripts/stage2-summary.js

node runtime/article.js        # about a minute
RAW=/some/folder node scripts/default-scan.js   # about 30 minutes
```
