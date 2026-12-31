# Story 09 — Bundle size

Follows the method of `stories/08-loops/`: reproduce the published study at the commits it scanned,
find out how much of what it reports is real, rebuild core-engine's rules on that, then write it up.

**Question:** which imports in real projects make people download code the application does not use,
and does changing them really make the bundle smaller?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 07 on its own corpus and commits, reconcile its numbers, and find what is real | Done 2026-12-31. 294 of 298 repositories reproduce. The 3,637 findings it calls confirmed are 44 libraries in 29 applications |
| 2 | Rebuild core-engine's `bundle/*` rules | Done 2026-12-31. Two new rules replace the two old ones. The first version did not reach the bar on unseen repositories (33%); the second did, on 969 others: 17 of 28 findings of the rule that is on by default are real (61%) |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 07 article | Drafted 2026-12-31: `content/bundle-size-detection-story.md`, and a correction at the top of the Study 07 article. Not published |

# Stage 1 — Reproduce Study 07

## Step 0 — What the numbers are made of (2026-12-31)

From `studies/07-bundle-bloat/` and the published article
(`astro-blog/src/content/blog/bundle-bloat-empirical-study.md`, April 2026).

### The benchmark holds, and says more than the article

`runtime/import-forms.js` bundles every library that Study 07's detector and core-engine 1.8.0 name,
with esbuild, webpack 5 and Rollup, at the versions of the day of the scan. React is left out.
Gzipped KB (`results/import-forms.json`):

| Import | esbuild | webpack | Rollup |
|---|---:|---:|---:|
| `import _ from 'lodash'` | 26.8 | 24.9 | 25.3 |
| `import { debounce } from 'lodash'` | **26.8** | **24.9** | **25.2** |
| `import debounce from 'lodash/debounce'` | 1.6 | 1.4 | 1.3 |
| `import { debounce } from 'lodash-es'` | 1.4 | 1.1 | 1.0 |
| `import * as _ from 'lodash-es'` | 1.4 | 1.1 | 1.0 |
| `import _ from 'lodash-es'` | **34.1** | **28.0** | **27.7** |
| `import moment from 'moment'` | 20.2 | **76.7** | 19.1 |
| `import dayjs from 'dayjs'` | 3.4 | 3.1 | 3.0 |

- **Barrel imports cost nothing**, as published, and not only with esbuild. For the 16 component and
  icon packages on the detector's list that have a main entry, all three bundlers cut an import of one
  component down to that component, and no direct path is smaller.
- **A named import of lodash is as large as the default one.** The detector does not report it.
- **The fix can make it worse.** `import _ from 'lodash-es'` is larger than lodash itself.
- **webpack adds every locale of moment**, which the article, measured with esbuild, does not mention.
- **An icon set looked up by name is the largest of all.** `Icons[name]` keeps the whole set: 168 KB
  for lucide-react, 538 for Tabler, 801 for Material UI, 1,127 for Phosphor. Neither detector looks
  for it.

### Figures in the article that do not match the data

| Article | Data |
|---|---|
| "even a single antd Button pulls in" 272 KB | The benchmark file imports Button, Input, Table and Modal. A Button alone is 55 KB, or 36 with webpack |
| "I scanned 500 repos" | 197 could not be cloned. 303 were scanned, 5 of them twice, so 298 |
| 17,594 findings | 1,264 of them are counted twice. 16,330 |
| 106 repositories, 21.2% | 103 of the 297 that still exist, 35% |
| "1,913 × 25.3 KB = 48.4 MB", 77.4 MB in all | A bundler includes a library once, however many files import it. By the article's own sizes it is **0.8 MB at most**, in 22 repositories |
| "genuinely impactful bundle bloat": 3,637 | See Step 1: 44 libraries in 29 applications |

### Neither detector looks for the right thing

`scripts/check-detector.js` runs both, unchanged, on 22 small examples
(`results/detector-check.json`). Of 8 that ship unused code Study 07 reports 2 and core-engine 1.8.0
reports 3. Of 14 that do not, they report 6 and 9. core-engine reports `lodash/debounce`, which is the
fix, and `chalk` in a command line tool.

**The criteria** (`eval/criteria.md`) were written before any finding was read. The bar for a default
scan, set there: at least half of the findings real.

## Step 1 — Reproduce, and split by structure (2026-12-31)

**294 of 298 repositories reproduce exactly**, by file, line and kind (`data/study07-commits.tsv`). No
commit was recorded, so `scripts/pin-commits.js` takes the last one before the scan ended and proves it
by scanning again. In openreplay 478 of 484 match; three others are gone or have no commit that old,
and had no findings.

**What the findings are** (`scripts/census.js`, first class that fits). core-engine 1.8.0 was run on the
51 applications of the loops story:

| | Study 07, its corpus | core-engine 1.8.0, 51 applications |
|---|---:|---:|
| All | 16,338 | 16,715 |
| Only a type, leaves nothing in the bundle | 842 | 1,379 |
| Tests, stories, examples, docs, scripts | 8,393 | 743 |
| Not in an application with a browser bundle | 1,992 | 7,994 |
| A bundler leaves the unused part out | 3,204 | 1,946 |
| Already imports one part, as `lodash/debounce` | 0 | 912 |
| The library is one piece: moment, axios, jQuery | 759 | 747 |
| **The whole library, and a smaller import exists** | **1,148** | **2,994** |

And those lines are few libraries. In the last two rows together there are **50** libraries in
applications for Study 07 (44 for the kinds it calls confirmed) and **68** for core-engine.

## Step 2 — What is real (2026-12-31)

"Real" is measured, not judged by eye. `runtime/vendor.js` reads every import of an application,
installs those packages at the versions in its lockfile, bundles them as they are imported, changes the
imports of one library, and bundles again. It also says which dependency still brings the library in.

Of the 27 whole libraries that core-engine 1.8.0 reports in the 51 applications, **9 are real**
(`eval/census-units.tsv`). Together with the 41 that are one piece, that is 9 of 68. Of the 16,715 lines
in the report, 101 belong to those nine.

| Not real, 18 of 27 | |
|---|---:|
| Runs on a server, in a script, or is an example | 6 |
| A build plugin or Next.js already rewrites the import | 4 |
| Needs all of it: `_.chain`, or the object handed to other code | 4 |
| A dependency imports the whole library anyway | 2 |
| Saves less than 10 KB | 2 |

- **moment's locales are mostly taken care of.** APITable, Appsmith, Overleaf and ToolJet all tell
  webpack to leave them out.
- **A dependency can undo the fix.** In Hoppscotch and APITable the change saves nothing, because
  another package requires all of lodash.

# Stage 2 — New rules (2026-12-31)

`bundle/heavy-package-import` and `bundle/namespace-import` are gone. Instead:

- **`bundle/whole-library`**: all of lodash, validator, crypto-js, the default export of lodash-es, or
  every CodeMirror language, when the application uses a few parts by name.
- **`bundle/icon-set-by-name`**: a whole icon set, because icons are looked up by name.

Both ask, once per library and application: does it run in a browser (following imports from the code
that does), can the parts that are used be listed, and is something else already taking care of it?
The number of functions up to which a change is worth 10 KB is measured (`results/import-forms.json`,
`results/sets.json`).

## Scoring

| Set | Repositories | Findings | Real |
|---|---:|---:|---:|
| Tuning: the 51 applications | 51 | 15 | 13 |
| First held-out set, first version of the rules | 274 | 21 | **7 (33%)** |
| **Second held-out set, second version** | **969** | **31** | **18 (58%)** |

**The first version failed.** 6 of its 16 `whole-library` findings were real, and 1 of 5 icon sets. The
second reader found the main reason, which the first reader had not known: since 13.4.9, Next.js turns
`import { x } from 'lodash'` into `lodash/x` by itself. We checked it in the source of Next.js. Four
labels changed.

So the rules were changed, the first held-out set became tuning material, and a second set was made of
every repository that stories 03 to 07 have a commit for and that is in neither set. What was changed
is in the second amendment of the criteria, written before the second set was cloned.

**The second version, on the second set:**

| Rule | Findings | Real | Default scan |
|---|---:|---:|---|
| `bundle/whole-library` | 28 | **17 (61%)** | On |
| `bundle/icon-set-by-name` | 3 | 1 (33%) | Off, runs with `--category bundle` |

The 11 that are not real: 6 do not reach a browser that downloads them (a course sample, documentation,
a package that is no longer built, 3 desktop applications), 2 are kept in by a dependency, 2 need all
of it, 1 is rewritten by a plugin. For two findings that count as real, one of them in this set, the
second reader said `swap`: the smaller import is another package, the one that this package wraps. We
count it, because the code is the same. Without it, it is 16 of 28 (57%).

One repository, novu-co/novu, is one of the tuning set under a new name. It is left out.

Both readings are in `eval/stage2-*.tsv`, with the saving in bytes.

The two readers agreed on real or not in 30 of 36 findings of the first two sets (kappa 0.64) and in 28
of 31 of the second (0.80). The saving was not part of the reading: it is measured.

## What the real ones look like

| Repository | What | Saves, gzipped |
|---|---|---:|
| casdoor/casdoor | Every CodeMirror language, for 5 | 514 KB |
| novuhq/novu | The same, for 8 | 513 KB |
| mobile-dev-inc/maestro | 2,538 icons, for 21 | 338 KB |
| TryGhost/Ghost | Every Lucide icon, for at most 150 | 150 KB |
| TryGhost/Ghost | validator, for `isEmail`, `isURL` and two more | 38 KB |
| lightdash/lightdash | One `import { ... } from 'lodash'`. More than 90 other files use `lodash/x` | 25 KB |
| elastic/eui | `uniqueId`, once, in a component library that others build on | 26 KB |
| jeecgboot/jeecg-boot | `CryptoJS.mode.CBC`. The seven lines above it import the parts one by one | 19 KB |

**Often it is one line.** In 11 of the 35 real cases with a whole library, one file imports it, and in 16 of
the 35 other files already import the parts one by one (`scripts/one-line.js`, `results/one-line.json`).

**Half of the work makes it worse.** `runtime/last-import.js` changes ten files from `import { x } from
'lodash'` to `lodash/x`, one after the other. `lodash/debounce` is not the same file as the `debounce` in
`lodash`, so until the last one both are in the bundle. Gzipped KB (`results/last-import.json`):

| Files changed | esbuild | webpack | Rollup |
|---:|---:|---:|---:|
| 0 of 10 | 27.0 | 25.0 | 25.2 |
| 9 of 10 | **41.5** | **34.0** | **37.7** |
| 10 of 10 | **14.9** | **10.6** | **13.0** |

That is what a list of 2,994 lines hides, and one finding per application shows.

## Changed after the scoring

- `lodash-es` is now also left alone when babel-plugin-lodash is there (portainer).
- A `.js` file with JSX in it counts as browser code, so a `_.chain` there is seen (m3).
- Code that imports `fs` or `vscode` counts as server code even if it only uses their types.
- The text of the findings.

The figures above are those of the version that was scored. With these changes the tuning set gives the
same 15 findings, and the second set loses two that were not real and gains one that is not either
(`results/stage2-second-v3.json`): 17 of 27.

## What the rules do not see

- `.vue`, `.svelte` and `.html` files are not read. The import is found if a `.ts` or `.js` file has it
  too, but functions that only a component file uses are missing from the list.
- Whether a dependency brings the library in anyway. The finding says to check.
- Desktop applications look like web applications. Three of the 11 not real were Electron.
- highlight.js, react-syntax-highlighter and echarts are as large (290 to 380 KB) and have smaller
  entries. They are not reported: which languages or charts are used is rarely visible in the code.
  `results/shake.json` lists every package of 30 KB or more that the applications import.

## What a default scan is made of now

The new engine on the 51 applications of the loops story, default rules only
(`results/default-scan.json`, made with `../08-loops/scripts/default-scan.js`; ever-gauzy did not finish
in ten minutes, because of the caching rule):

| | Before (engine 1.8.0 with the loops rules) | Now |
|---|---:|---:|
| Findings of `bundle` | 14,847 | 14 |
| All findings | 29,496 | 14,663 |
| Share of DOM and caching, median application | 21% | 34% |
| Score, lowest to highest | 69 to 99 | 73 to 100 |
| Score, median | 94 | 96 |

DOM and caching are the two categories left that nobody has checked. Together they are 6,286 findings,
43% of all.

# Run it again

```bash
export STUDY07=...   # studies/07-bundle-bloat with its results/, which are not in git
export DETECTOR=...  # its bundle-bloat-detector.ts, compiled
export WORK=... SECOND=... APPS=...   # folders for the checkouts; APPS is the loops story's
export TOOLS=...     # a folder with esbuild, webpack, rollup, terser and four rollup plugins installed
export LIBS=... WORKDIR=...           # scratch folders
export CORE_ENGINE=.../packages/core-engine/dist/index.js

node scripts/pin-commits.js all            # about 40 minutes
node scripts/check-detector.js
node scripts/census.js apps $APPS          # with core-engine 1.8.0
node scripts/census.js study07 $WORK
node runtime/import-forms.js; node runtime/sets.js; node runtime/icons.js; node runtime/shake.js; node runtime/last-import.js
node scripts/second-set.js                 # STORIES=<stories/>
node scripts/stage2.js tune                # held-out, second
node scripts/one-line.js
node runtime/vendor.js <checkout> <application folder> lodash
```
