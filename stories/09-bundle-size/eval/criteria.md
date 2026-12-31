# Criteria — Bundle size

Written 2026-12-31, in Step 0, before any finding was read. What had been read by then: Study 07's
detector, benchmarks and article, core-engine 1.8.0's `bundle-rules.ts`, aggregate counts of the
published scan, and the first half of `results/import-forms.json` (what each way of importing a
library costs, measured on empty projects). Later changes go under Amendments, dated, with the labels
they affect.

A label is decided from the code at the scanned commit and from a bundle built with it, not from what
a detector says.

## The question

"This import names a big library" and "this import makes people download code the application does not
use, and a change would stop that" are different claims. A finding is real only if **all four** hold:

1. **It ships.** The code is bundled for a browser. Not a server, a build script, a command line tool,
   a test, a Storybook story, documentation, or a React Native app.
2. **There is a smaller import of the same code.** Another entry of the same library, or its ES module
   build, gives the same functions without the rest. Changing to a *different* library is a migration,
   not a fix: it is counted apart (`swap`).
3. **The rest really goes.** Nothing else in the same bundle brings the whole library in: another
   file, or a dependency of the application.
4. **It is worth doing.** With everything the application uses from that library, the smaller import
   saves at least **10 KB** gzipped (10,000 bytes), measured with esbuild at the version in the
   lockfile.

## What is counted

**One finding is one library in one application**, however many files import it. A bundler includes a
library once. Study 07 counted every import line, and its article multiplied the lines by the size.

An application is a `package.json` that has both a browser framework or DOM library in its
dependencies and something that bundles it, and is not itself published as a library. The list is made
by script (`scripts/build-apps.js`), before anything is labelled.

## Labels

The first that fits wins.

| Label | Meaning |
|---|---|
| `fp-not-shipped` | Condition 1 fails. The note says where the code runs. |
| `fp-shaken` | The bundler already leaves the rest out: a named or static namespace import of a library that supports it. |
| `swap` | Condition 2 fails because the library is one piece. Only another library would be smaller. |
| `fp-needed` | The application needs all of it, or nearly: an icon picker, `_.chain`, a wrapper object handed on. |
| `fp-still-there` | Condition 3 fails. The note names what else brings it in. |
| `fp-cheap` | Condition 4 fails. The note has the measured saving. |
| `tp` | All four hold. The note has the saving in bytes and the change. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

## Where the line falls

- **10 KB** was set before anything was measured on an application. It is about 40% of lodash, and a
  small part of what a typical application sends. Every saving is reported, so another line can be
  drawn.
- **All uses together.** The saving is for the union of the functions used across the application, not
  for one of them. An application that uses fifty lodash functions saves less than one that uses two.
- **Loaded later.** A library in a chunk that is only loaded on demand still counts, with a note.
- **A bundler that rewrites the import** (`babel-plugin-lodash`, `lodash-webpack-plugin`,
  `optimizePackageImports`, an alias from `lodash` to `lodash-es`) makes it `fp-shaken`.
- **moment's locales** are a separate question from moment itself: webpack adds all of them unless it is
  told not to, and leaving them out keeps the library. With webpack, no such setting and no use of
  other locales, moment is `tp`. Otherwise it is `swap`.

## The bar for a default scan

Set before scoring, the same as in the loops story: a rule is on by default only if at least half of
its findings in the held-out applications are real. `swap` and `unsure` do not count as real.

## Process

The applications are split in two by a seeded shuffle. Rules are changed only by looking at the tuning
half. The held-out half is scored once, after the rules are frozen, and every finding there is labelled
if there are 60 or fewer, otherwise a seeded sample of 60. A blind second reader labels all of the
`tp` and `unsure` and a random third of the rest. Savings are measured, not read.

## Amendments

### Amendment 2026-12-31 (before anything in the held-out half was read)

**Which repositories are which half.** While setting up the measurements we printed, for each of the 51
applications of the loops story, which libraries it imports and how often. So those are no longer
blind, and a shuffle would hide that. Instead:

- **Tuning:** the 51 applications of the loops story.
- **Held out:** every repository of Study 07's corpus that is not one of them. Of these only totals over
  the whole corpus had been seen, and the published count per repository.

**Published libraries count.** The first draft left them out. But a component library that imports all
of lodash gives it to every application that uses the library, and Directus publishes its whole web
application as a package. So condition 1 also holds for code that a published package brings to a
browser. It is counted per package, and condition 3 is judged for the package itself.

**The better of two ways out.** For lodash the saving is measured with `lodash-es` and with one file per
function (`lodash/debounce`), and the better one counts. An application that already uses one of them
elsewhere saves more by staying with it.

**`_.chain` and `_(x)`** can be rewritten, but the change is more than the import. Label: `fp-needed`.

### Amendment 2026-12-31 (after the first held-out half was scored, before the second was cloned)

The frozen rules made 21 findings in the first held-out half. After the second reading 7 of them are
real (33%): 6 of 16 for `bundle/whole-library` and 1 of 5 for `bundle/icon-set-by-name`. Both are under
the bar.

The second reader was right about something the first did not know: since 13.4.9, Next.js rewrites
`import { x } from 'lodash'` to `lodash/x` by itself (checked in its source). That is 5 of the 14 that
are not real, and one of the tuning half. So the rules are changed, and the first held-out half now
belongs to the tuning half. Its result stands as published above.

**The second held-out set:** every repository that stories 03 to 07 have a commit for and that is in
neither set so far. `data/second-commits.tsv` is made by script. The newest commit is taken. None of
them had been cloned or read for this story when this was written, and they are scored once.

**The bar is the same**, and holds for each rule by itself: at least half of the findings real.

**Changes to the rules, all decided from the first two sets:**

1. Named imports of `lodash` do not count in an application with `next` in its package.json.
2. `"lodash": "npm:lodash-es@..."` in a package.json: only the default import counts.
3. A file that is only imported for its types does not link two files.
4. `vscode` marks code of an editor extension, which does not run in a browser.
5. Demo packages (`visx-demo`) and `dev/` folders are not product code.
6. validator before version 13 is a third of the size and is not reported.
7. Font Awesome packs (`library.add(fas)`) are dropped from the icon rule: five seen, none real.
8. Applications that import the library in the same shared files are one finding, not one each.
