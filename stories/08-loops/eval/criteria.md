# Criteria — Loops

Written 2026-12-30, in Step 0, before any finding was read. What had been read by then:
Study 04's detector and benchmarks, core-engine 1.8.0's `loop-rules.ts`, and aggregate
counts of the published scan. Later changes go under Amendments, dated, with the labels
they affect.

A label is decided from the code at the scanned commit, not from what a detector says.

## The question

"This loop has the shape of an anti-pattern" and "this loop is slow, and a change would
fix it" are different claims. A finding is real only if **all three** hold:

1. **The work repeats and need not.** One of:
   - *Scan:* a collection that does not depend on the outer item is searched once per
     item (nested loop, `find`, `includes`, `indexOf`, `filter`, `some`, ...).
   - *Copy:* the whole accumulator is copied per item (`{ ...acc }`, `acc.concat()`).
   - *Repeat:* the same input is parsed or compiled on every pass.
   - *Wait:* an `await` in a loop whose passes do not depend on each other.
2. **The size can grow.** Nothing in the repository fixes it at a small number. For a
   scan, both the outer and the inner collection count.
3. **The fix keeps the behaviour.** A `Map`, a hoist or running in parallel gives the
   same result, in the same order where order matters, with the same handling of errors.

## Labels

The first that fits wins.

| Label | Meaning |
|---|---|
| `fp-not-loop` | Does not run once per pass: the loop's own header, a function only defined there, a method that is not an array's. |
| `fp-tooling` | Tests, examples, docs, scripts, benchmarks, vendored or generated code. |
| `fp-parallel` | The `await` already runs in parallel: the callback of a `map` whose promises are collected. |
| `fp-needed` | Condition 1 fails: walks the item's own children, visits every pair because the output is every pair, parses a different string each time, or needs the previous pass (a cursor, a retry, a queue, a stream). |
| `fp-cheap` | The work repeats and costs next to nothing: a regex literal, or two array methods in a row. |
| `fp-small` | Condition 2 fails: a fixed list, an enum, a handful of options. The note says what fixes the size. |
| `fp-ordered` | Condition 3 fails: writes that must happen in order, a deliberate limit on concurrency, stopping at the first failure or match. |
| `tp` | All three hold. The note names the collection or call, what makes it grow, and the fix. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

## Where the line falls

- **Small** means under about 100 items on the inner side. In Study 04's own benchmark a
  `Map` is slower than the nested loop at 10 items, level at 100, and 7 times faster at
  1,000, where the loop takes 1 ms.
- **Size is read, not guessed.** Rows, files, modules, request bodies and a library's
  public arguments can grow. CLI flags, plugins and config keys are `fp-small` unless the
  repository shows a large one.
- **A break does not help.** Stopping at the first match halves the work and keeps the
  growth.
- **Two `await`s to the same transaction or connection** are `fp-ordered`: the driver runs
  them one at a time anyway.
- **An unbounded `Promise.all`** over a collection that can be large is not a fix. If only
  that is possible, the label is still `tp` and the note says `needs-limit`.
- **How often it runs** goes in the note, not in the label.

## Measured, where it can be

A `tp` scan is a claim about time. For the ones that carry the article, the code is run at
100, 1,000 and 10,000 items, before and after the fix, with the same output. If the fix is
not at least twice as fast at 1,000, the label becomes `fp-cheap`.

## Process

One pass over a seeded sample, then a blind second labeller on every `tp` and `unsure` and
a random share of the rest, then adjudication. Strata and sizes are fixed before any
sampled finding is read.

## Amendments

### Amendment 2026-12-30 (before Step 2): a second corpus of applications

Study 04's 20 repositories are libraries and build tools. No finding had been read when this
was written, and no loop had been counted in the new repositories.

- **Pool:** every repository that stories 03 to 07 already have a commit for.
- **An application** is a product people install and use as it is, with its own data. Not a
  framework, library, SDK, CLI, component set, template, tutorial or desktop client, and not a
  CMS or shop that is imported into your own project (Strapi, Medusa, Payload).
- **Two mechanical checks:** a database client or ORM in the `dependencies` of a package that
  is product code (or a Meteor app), and at least 100 JavaScript or TypeScript product files.
- **Every one that passes is in.** Every candidate considered is listed with the outcome.
- **Commit:** the newest one the earlier stories have.
- **Two halves, by repository,** drawn with a fixed seed: rules are changed only by looking at
  the `tune` half, and the figures that are published come from the `held-out` half too, shown
  apart. Labels in `held-out` are made before the rules change and not looked at while they do.
- **No repository gives more than 10% of a stratum's sample.**

### Amendment 2026-12-30 (after the first six places were seen, before any label)

- **Hand-made or accumulated.** What a person adds one at a time to one thing (columns of a
  table, fields of a form, nodes of a workflow, selected options) is `fp-small`, note
  `hand-made`. What accumulates (users, rows, messages, files, records, imported data) can
  grow. The note is kept so the figures can be given both ways.
- **A write that stops at the first failure.** If a pass changes something outside the loop's
  own memory and an error leaves the loop, the later passes never run today. In parallel they
  would have started. That is `fp-ordered`, note `write-stops`. A read has no such effect, so
  the same loop over reads is judged on the other conditions.
- **One read per item** from the project's own database is `tp` with the note `n+1`: the fix
  may be one query for all of them, not a `Promise.all`.
- **Both sides of a scan** have to be able to grow. A long list searched against ten options
  is `fp-small`.
- **Copy** (`{ ...acc }`): one collection, and the cost is its square. The same size rule.

### Amendment 2026-12-30 (during the first reading)

- **`new RegExp` with the same text** is `fp-cheap`. V8 keeps compiled patterns, and 1,000
  passes take 0.06 ms against 0.02 ms hoisted (Node 22). The line is 0.1 ms per 1,000 passes.
  A pattern text so long that building it costs more (Prettier's CJK pattern, 1.6 ms per
  1,000 on a stand-in of the same kind) stays `tp`.
- **A deep copy per item** (`JSON.parse(JSON.stringify(x))`) is `fp-needed` if each pass keeps
  or changes its own copy.
- **`find` on a database handle or a model** is `fp-not-loop`: not an array's method.
- **An `async` function that waits for nothing** is `fp-cheap`.
- **The accumulator stays small** if its keys do (step names, settings), however many passes
  there are: `fp-small`.

### Amendment 2026-12-31 (Stage 2, before the held-out half is scored)

The new rules were written looking only at the tuning half. Before running them on the
held-out applications, this is fixed:

- **What is scored:** every finding of `loop/array-scan-in-loop` and `loop/accumulator-copy`
  in the 25 held-out applications, read in full, not a sample. The rules' files are identified
  by their hash in `results/stage2-held-out.json`.
- **Labels** as above. A list that belongs to one order, one patient, one page or one
  user's groups is `fp-small`, also when it is read from a database.
- **Second reading:** a blind reader labels every finding, with the criteria and the code only.
- **Decision:** the two rules run in a default scan if at least half of the held-out findings
  are `tp`. Below that they become experimental, like the other five.
- **Once.** If a rule is changed after this, the held-out figure is not measured again and
  the README says so.
