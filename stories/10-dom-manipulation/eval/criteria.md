# Criteria — DOM manipulation

Written 2026-12-31, in Step 0, before any finding was read. What had been read by then: Study 08's
detector, benchmarks and article, core-engine 1.8.0's `dom-rules.ts`, aggregate counts of the published
scan, five single findings printed while the scan was being reproduced, and `results/patterns.json`
(what each pattern costs in Chromium). Later changes go under Amendments, dated, with the labels they
affect.

A label is decided from the code at the scanned commit, not from what a detector says.

## The question

"This loop touches the DOM" and "this loop makes the browser do the same work again on every pass, and a
change would stop that" are different claims. A finding is real only if **all four** hold:

1. **It runs on a page.** Product code, in a loop that runs once per pass, on elements of a document. Not
   a plain object with a `scrollTop`, not a canvas, not an element that is not attached (it has no
   layout to compute).
2. **The browser repeats work.** One of:
   - *Layout:* a pass reads geometry (`offsetHeight`, `getBoundingClientRect()`, `scrollHeight`, ...)
     after something in the same or the previous pass has changed style or structure of the document. So
     style and layout are computed on every pass. Reads alone do not do that, and writes alone do not.
   - *Rebuild:* `x.innerHTML += ...` on the same element, which parses everything in it again.
   - *Search:* the document, or a list of all items, is searched for every item.
3. **The number of passes can grow**, past 100 or so. In `results/patterns.json` a layout per pass costs
   3 ms at 100 elements and 200 ms at 1,000. Something that runs on every frame, every scroll event or
   every key counts from 20 passes; the note says `per-frame`.
4. **The fix keeps the behaviour**: read everything first and write after, build one string, or
   `insertAdjacentHTML`. A loop that has to measure after each change, such as shrinking a text until it
   fits, can still be real if it can take far fewer steps (a binary search); the note says so.

## Labels

The first that fits wins.

| Label | Meaning |
|---|---|
| `fp-tooling` | Tests, examples, docs, scripts, benchmarks, vendored or generated code. |
| `fp-not-loop` | Does not run once per pass: the header of the loop, a function only defined there, a loop that always leaves after the first hit. |
| `fp-not-dom` | Condition 1 fails: a plain object, a canvas, a detached element or fragment. |
| `fp-no-repeat` | Condition 2 fails: only reads, only writes, or all reads before the first write. |
| `fp-small` | Condition 3 fails. The note says what keeps the number small. |
| `fp-needed` | Condition 4 fails: each step needs the measurement after the last change, and there is no shorter way. |
| `fp-cheap` | The work repeats and costs next to nothing: saves less than 1 ms at 1,000 passes. |
| `tp` | All four hold. The note names the read, the write, what makes it grow, and the fix. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

## `dom/innerhtml-user-input`

This one is about security, so the question is another: can somebody else's text reach `innerHTML` as
HTML? Real only if the value comes from outside the code (typed in, from the address, from a server's
answer that carries what people wrote) and nothing on the way escapes or cleans it. Labels: `tp`,
`fp-tooling`, `fp-trusted` (the value is made by the code or by the person who configures it),
`fp-cleaned` (escaped or sanitised; the note says where), `unsure`.

## `dom/document-write`

Real only if it runs in a page while that page loads and another way exists. Writing a whole document
into a new window or an empty frame (printing, previews, sandboxes) is `fp-needed`.

## The bar for a default scan

Set before scoring, the same as in the loops and bundle stories: a rule is on by default only if at
least half of its findings on the held-out repositories are real. `unsure` does not count as real.

## Process

Rules are changed only by looking at the tuning set. The held-out set is scored once, after the rules are
frozen, and every finding there is labelled if there are 60 or fewer, otherwise a seeded sample of 60.
A blind second reader labels every `tp` and `unsure` and a random third of the rest.

- **Tuning:** the 51 applications of the loops story, and the half of Study 08's repositories whose name
  hashes to an even number (`scripts/sets.js`).
- **Held out:** the other half of Study 08's repositories, and the bundle story's 969 other repositories,
  shown apart. The first are chosen for being heavy on the DOM, the second are not.

The applications are not blind: the loops and bundle stories have read them, though not for this.

## Amendments

### Amendment 2026-12-31 (during the first reading of the tuning set)

Measured with `runtime/patterns.js`, because the first places needed it. A write only counts if it changes
something the browser has to work out again:

- **A class that no style rule uses**, or a `data-` attribute, costs nothing: reads after it are answered
  from what is known (0.5 to 1.2 ms per 1,000 passes). `fp-cheap`, unless a style sheet in the repository has
  a rule for it.
- **Text in an SVG**: append and `getBBox()` in turn is 28 ms at 1,000 and 1.2 ms at 100, against 6 and 0.6.
  It does not grow with the square. The nodes of a diagram that someone writes are `fp-small`.
- **One element outside the flow** (`position: absolute`) that is given a new text and measured: 9 ms per
  1,000 passes. It still counts from 100 passes, because it runs once per label.
- **`getComputedStyle(el).color`** and other values that need no layout: 3 ms per 1,000. `fp-cheap`.
- **Hand-made or accumulated**, as in the loops story: what a person adds one at a time to one thing (chips,
  tabs, nodes of a diagram) is `fp-small`, note `hand-made`. Widgets on a canvas of an application builder can
  pass 100 and count, with the note.
- **A binary search** over sizes or text lengths takes about ten measurements: `fp-small`.
