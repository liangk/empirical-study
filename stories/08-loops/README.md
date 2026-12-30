# Story 08 — Loops

Follows the method of `stories/07-redos/`: reproduce the published study at the commits it
scanned, find out how much of what it reports is real, recalibrate core-engine's rules on
that, then write it up.

**Question:** which loops in real projects get slow as the data grows, and can be fixed
without changing what they do?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 04 on its own corpus and commits, reconcile its numbers, and label what is real | Steps 0 and 1 done 2026-12-30: 20 of 20 repositories and all 2,238 findings reproduce. Step 2 (labels) next |
| 2 | Recalibrate core-engine's `loop/*` rules and add a solution generator | |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 04 article | |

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

## Step 2 — Labels: next

The candidates in product code are 668: 193 awaits in a loop body, the 393 places above,
and 82 reported nested loops, array methods, `JSON.parse` and `new RegExp`.

**This corpus is mostly libraries and build tools.** It has almost no application code with
rows from a database or requests, where these loops would matter most. To be decided before
Step 2: whether to add a second corpus.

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
```
