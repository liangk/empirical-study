# Story 10 — DOM manipulation

Follows the method of `stories/08-loops/` and `stories/09-bundle-size/`: reproduce the published study at
the commits it scanned, find out how much of what it reports is real, rebuild core-engine's rules on that,
then write it up.

**Question:** which loops in real projects make the browser compute the layout, or parse the same HTML,
again on every pass, and would a change stop that?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 08 on its own corpus and commits, reconcile its numbers, and find what is real | Done 2026-12-31. 227 of 227 repositories reproduce. None of the `innerHTML` findings in product code adds to `innerHTML`, and the layout benchmark never caused a layout per pass |
| 2 | Rebuild core-engine's `dom/*` rules | Done 2026-12-31. Three rules are gone. `dom/innerhtml-append-in-loop` is new, made 2 findings in 1,204 repositories, 0 real, and is experimental. There is no rule for layout: 5 of the 82 loops that were read are worth changing |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 08 article | Drafted 2026-12-31: `content/dom-layout-detection-story.md`, and a correction at the top of the Study 08 article. Not published |

# Stage 1 — Reproduce Study 08

## Step 0 — What the numbers are made of (2026-12-31)

From `studies/08-dom-manipulation/` and the published article
(`astro-blog/src/content/blog/dom-manipulation-empirical-study.md`, May 2026).

### The layout benchmark measured something else

BM-01 gives layout thrashing as 2.3 times slower. Its loop is:

```js
el.style.width = (el.offsetWidth + 0.001) + 'px';
```

`offsetWidth` is a whole number. So every pass after the first writes the width that is already there, the
browser has nothing to compute, and there is **one layout, however many passes** (counted with the browser's
own `LayoutCount`). `runtime/patterns.js` measures it again, with every run ending in a layout, so that work
put off until later is counted too. Chromium 159, median of the runs, milliseconds
(`results/patterns.json`):

| | 10 | 100 | 1,000 | 5,000 | Layouts at 1,000 |
|---|---:|---:|---:|---:|---:|
| BM-01 as published | 0 | 0.1 | 0.4 | 1.8 | 1 |
| Each element: read its height, write its height | 0.2 | 2.9 | **214** | **7,398** | 1,000 |
| All reads, then all writes | 0.1 | 0.4 | 2.9 | 14.7 | 1 |
| Append a row, read `scrollHeight` | 0.2 | 2.0 | 118 | 4,555 | 1,000 |
| `innerHTML +=` | 0.1 | 2.5 | **256** | **6,958** | 1 |
| `join('')`, `innerHTML` once | 0.2 | 0.6 | 3.0 | 23.1 | 1 |
| Five styles on each element | 0.1 | 0.8 | 11.0 | 86.7 | 1 |
| One class on each element | 0.1 | 0.4 | 5.2 | 74.0 | 1 |
| `appendChild` | 0.1 | 0.5 | 4.8 | 24.7 | 1 |
| A fragment | 0.1 | 0.3 | 3.0 | 18.8 | 1 |
| `getElementById` on every pass | 0 | 0.1 | 0.4 | 2.2 | 0 |
| `querySelectorAll` of all of them on every pass | 0 | 0.2 | 13.9 | 461 | 0 |

- **Real thrashing is 74 times slower at 1,000 elements and 500 times at 5,000**, not 2.3. It grows with the
  square, like `innerHTML +=`. At 100 elements it is 3 ms.
- **Reading alone costs nothing.** 1,000 reads of `offsetHeight` with nothing written: 0.3 ms.
- **What is written decides.** A class that no style rule uses, a `data-` attribute or a colour: no layout,
  0.5 to 4 ms per 1,000.
- **Five styles against one class is 2 times and not 3 to 3.4.** The published clock stopped before the
  browser did the work. At 5,000 the two are nearly the same.
- `innerHTML +=`, `getElementById` and "a fragment is not faster" hold. Between `appendChild` and a fragment,
  which one is ahead changes from run to run.

### Figures in the article that do not match the data

| Article | Data |
|---|---|
| 275 repositories analysed, 25 failed | 300 listed, one of them twice. 73 were not found. In 7 the detector crashed on a file and stopped. **220** were scanned to the end |
| 54.9% have at least one finding, 151 of 275 | The README of the study has 148 of 300. Of the 227 with a result it is 151: 67%. 104 of the 2,789 findings are from three repositories where the scan stopped half way |
| "called *after* a style write inside a loop body" | The detector never looks for the write. Any read of `offsetWidth` or the like in a loop is a finding |
| "setting 2+ distinct properties" | One is enough |
| `forEach` loops are covered | It stops at the first function above the line, and that is the callback. **Nothing inside `items.forEach((el) => ...)` is ever reported**, and that is how the article's own example is written |

### Neither detector looks for the right thing

`scripts/check-detector.js` runs both, unchanged, on 17 small examples (`results/detector-check.json`). Of 6
that are slow Study 08 reports 4 and core-engine 1.8.0 reports 3. Of 11 that are fine they report 8 and 4.
core-engine reports `appendChild` to a fragment, which is the usual fix, and emptying a list.

**The criteria** (`eval/criteria.md`) were written before any finding was read.

## Step 1 — Reproduce, and split by structure (2026-12-31)

**All 227 repositories with a result reproduce exactly**, by file, line and kind
(`data/study08-commits.tsv`). No commit was recorded, so `scripts/pin-commits.js` takes the last one before
the scan and proves it by scanning again. In the 7 where the detector crashed, it crashes again at the same
place.

What the published findings are (`scripts/published.js`; two are in files that cannot be read any more):

| | Findings | Tests, examples, vendored code | In product code |
|---|---:|---:|---|
| `forced_sync_layout` | 859 | 313 | **481 only read.** 61 have a read and a write in the loop, 4 do not run once per pass |
| `dom_query_in_loop` | 1,110 | 653 | 297 `querySelectorAll`, mostly the header of the loop itself |
| `style_mutation_in_loop` | 691 | 344 | 126 set one style, 176 two or more, 45 have a read in the same loop |
| `innerhtml_in_loop` | 127 | 90 | 36 set `innerHTML`. **0 add to it** |

- **The article's main warning is `innerHTML +=` in a loop, and the scan found none in product code.** All 36
  there assign `innerHTML`, nearly always on an element that was made on the same pass. That costs nothing extra.
  Of the 90 others three do add to it, in demo pages of anime.js and Highcharts.
- Of 547 queries in a loop in product code (`scripts/same-query.js`), 294 do not run once per pass, 194 are
  asked on the item of that pass, and 59 are the same on every pass.
- core-engine 1.8.0 on the 51 applications of the loops story: 320 findings, 303 of them `appendChild` and
  the like in a loop, which is fine.

## Step 2 — What is real (2026-12-31)

`scripts/census.js` finds every loop that both reads the layout and writes something, in the code of the
loop and with the functions passed to `forEach` and `map` counted as part of it. In the 147 repositories of
the tuning set (the 51 applications and half of Study 08's) there are 82, and one `innerHTML +=`. All 83 were read
(`eval/places-tune.tsv`).

| | |
|---|---:|
| **Worth changing** | **5** |
| Few passes: a handful of toolbars, columns, axes | 58 |
| All reads come before the first write, or nothing that is written changes the layout read | 6 |
| Repeats, and costs next to nothing | 6 |
| Not on the page: a canvas, a copy that is not attached | 4 |
| Tests, tools | 4 |

A second reader, who did not see the first labels, read 31 of these and the two findings of Stage 2, and agreed on
real or not for 29 of the 33 (kappa 0.53). The four were settled from the code or by measuring.

| Repository | What | Before | After |
|---|---|---:|---:|
| mozilla/pdf.js | Drag selected pages: read a height, insert a placeholder, for each page. 1,000 pages | 257 ms | 13 ms |
| triggerdotdev/trigger.dev | Shorten a label in the middle, one letter at a time, measuring after each. 100 labels | 48 ms | 6 ms |
| olifolkerd/tabulator (two loops) | New rows are inserted and measured one by one while scrolling. 90 rows | 3.4 ms | 1.1 ms |
| highcharts/highcharts | Grid: each visible row is measured after the one before was written, on scroll. 60 rows | 1.8 ms | 0.8 ms |

Times are from small copies of the loops on made-up content (`runtime/cases.js`, `results/cases.json`),
not from the applications.

**Large projects already do this right.** Lists that can get long are virtual, so there are 20 to 60 rows on
the page, not 5,000. That is what keeps most of the 58 small.

# Stage 2 — New rules (2026-12-31)

- **`dom/innerhtml-append-in-loop`** (experimental): `x.innerHTML += ...` on the same element on every pass,
  with `forEach` counted as a loop, and a loop with a fixed small number of passes left out.
- **Removed: `dom/manipulation-in-loop`.** It reported `appendChild` in a loop, which costs the same as
  a fragment.
- **Removed: `dom/innerhtml-user-input`.** It reported `innerHTML` when a name such as `data` or `value` was
  near. Of 28 findings in product code, 2 were real and 2 could not be decided (`eval/other-rules-tune.tsv`).
  Whether a text comes from a user is a question for a tool that follows data, such as CodeQL or Semgrep.
- **Removed: `dom/document-write`.** 2 findings, both writing into a window that the code has just opened.
- **No rule for layout.** 5 of 82 is 6%, and what separates the 5 is how many passes there are, which is not
  in the code. A rule would be wrong 15 times out of 16.

## Scoring

| Set | Repositories | Findings | Real |
|---|---:|---:|---:|
| Tuning: the 51 applications and half of Study 08's | 147 | 0 | |
| Held out: the other half of Study 08's | 123 | 0 | |
| Held out: the bundle story's other repositories | 934 | 2 | **0** |

The two are the five to seven rows of an on-screen keyboard (eDEX-UI) and the accessories of a product that
someone picks by hand (PrestaShop) (`eval/stage2-held-out.tsv`, both read twice). The bar was half, so the
rule only runs with `--category dom` or `--experimental`. It is kept because the pattern, when it does occur
on a long list, is the slowest one that was measured.

On the 17 examples the new engine reports 2 of the 6 slow ones, both `innerHTML +=`, and none of the 11 fine
ones (`results/detector-check-stage2.json`).

## What this does not say

- **Times are from one version of Chromium**, without a screen, on a server. Other browsers were not
  measured. The number of layouts does not depend on the machine.
- **A write and a read in two functions** that call each other in a loop are not found by the census. Nor is
  a read in a component that React or Vue renders once per item. That one may be the usual form today.
- **Study 08's corpus is chosen for working with the DOM a lot.** So the numbers are not those of an average
  frontend. In the 51 applications there were fewer.
- `.vue` and `.svelte` files are not read by core-engine.

# Run it again

```bash
export STUDY08=...    # studies/08-dom-manipulation with its results/, which are not in git
export DETECTOR=...   # its dom-pattern-detector.ts, compiled
export WORK=... SECOND=... APPS=...   # folders for the checkouts; APPS and SECOND are those of stories 08 and 09
export PLAYWRIGHT=... # a folder with playwright installed
export CORE_ENGINE=.../packages/core-engine/dist/index.js

node scripts/pin-commits.js all
node scripts/check-detector.js            # with core-engine 1.8.0; then with 2.0 and the name stage2
node scripts/census.js study08 $WORK      # and apps $APPS. RAW=<scratch folder>
node scripts/published.js; node scripts/same-query.js
node runtime/patterns.js; node runtime/cases.js
node scripts/stage2.js tune               # held-out, others
```
