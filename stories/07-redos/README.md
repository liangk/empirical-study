# Story 07 — ReDoS

Follows the method of `stories/06-memory-leaks/`: reproduce the published study at
the commits it scanned, find out how much of what it reports is real, recalibrate
core-engine's rules on that, then write it up.

**Question:** which regexes in real projects can be made to hang? Whether an attacker
can reach them was part of the question and was dropped (see Step 2).

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 10 on its own corpus and commits, reconcile its numbers, and measure which regexes in the corpus really backtrack | Steps 0 and 1 done 2026-12-30: 313 of 313 repositories reproduce; 1,930 of 37,819 product regexes hang. Step 2 (which of them an attacker can reach) dropped |
| 2 | Recalibrate core-engine's `redos/*` rules and add a solution generator | Done 2026-12-30: 131 of 133 findings hang, 59 get a checked rewrite and 74 a note |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 10 article | Article and correction drafted 2026-12-30 |
| 4 | Score the rules on applications kept apart | Done 2027-01-01: 31 of 55 for `dangerous-pattern`, 0 of 5 for `regex-user-input`, which now reports less |

**Disclosure.** A regex that an attacker can hang is a vulnerability. Findings that
measure as exploitable are not committed here, or named anywhere public, until the
project has been told privately and has had time to fix them.

# Stage 1 — Reproduce Study 10

## Step 0 — The corpus, the commits, and what the numbers are made of (2026-12-30)

From `studies/10-redos/` and the published article
(`astro-blog/src/content/blog/redos-empirical-study.md`, May 2026).

**The commits are known.** Study 10 kept its clones, so `scripts/build-corpus.js`
reads the commit behind each row from them (`data/study10-commits.tsv`).

| | Published | Distinct |
|---|---:|---:|
| Repositories | 329 | 313 |
| With a finding | 176 | 167 |
| Files | 366,407 | 361,473 |
| Findings | 9,528 | 9,480 |

**16 rows are a repository scanned again.** Clones went into a folder named after the
last part of the URL, so a second URL with the same ending found the folder there and
rescanned the first repository. `cli/cli`, `npm/cli`, `netlify/cli` and `babel/cli` all
carry `heroku/cli`'s nine findings.

- 4 are real repositories that were never scanned: `cli/cli`, `npm/cli`,
  `netlify/cli`, `adonisjs/session`.
- 9 pair with an address that has no public repository today, such as `babel/core`
  and `gotjs/got`.
- 3 are one repository under two addresses.

**The findings.** 5,204 of the 9,480 (55%) are in tests, examples, docs, scripts or
vendored files, and 3,285 (35%) sit on lines over 500 characters, which are mostly
bundles. They fall on 6,697 distinct lines. `node-mongodb-native` alone has 2,128.

### The detector reports alternation, not backtracking

9,516 of the 9,528 findings (99.9%) are `overlapping_alternatives`.
`scripts/check-detector.js` runs Study 10's detector, unchanged, on small examples
(`results/detector-check.json`):

| Regex | Backtracks badly | Reported |
|---|---|---|
| `/(a+)+$/`, `/(a*)*$/`, `/((a+)+)+$/` | Yes | **No** |
| `/(a{1,100})*b/`, `/a{100,}$/`, `/\s+$/` | Yes | **No** |
| The article's own email validator (BM-05) | Yes | **No** |
| `/(a\|a)*$/`, `/^(token\|token)+end$/` | Yes | Yes |
| `/^(view\|edit)?$/`, `/^(a\|b)$/` | No | **Yes** |

- **Any group with a `|` in it is reported**, repeated or not. The code says so: "For
  now, any group with multiple alternatives is potentially vulnerable".
- **The checks for nested quantifiers, large repetition, complex groups and unbounded
  quantifiers can never fire.** They compare a node's type with a name
  (`'quantifier'`, `'group'`), and the `ret` parser's types are numbers. The
  complexity score is always 0 for the same reason.
- So four of the article's six benchmark patterns are ones its scan could not find,
  and "nested quantifiers are common in real codebases" was never measured.

### The dynamic probe never ran a regex from the corpus

The article calls this its most important finding: 0 of 9,528 patterns timed out.
`scripts/test-performance.ts` calls `testPattern(finding.pattern)`, and that field holds
the name of the check, not the regex. `scripts/check-probe.js` lists what it compiled
(`results/probe-check.json`): `/overlapping_alternatives/` 9,516 times, `/url_pattern/`
9 times and `/email_pattern/` 3 times, against a string of `a`s. The 0 says nothing
about any project's code.

### What stands

The slow half of the benchmarks. They time real regexes in a worker that is killed at five
seconds, and the six patterns do hang. (The article says the timeout used
`AbortController`. It didn't, and that could not interrupt a running regex.) The safe half
does not stand: see Stage 3.

### What Step 1 needs

The published findings can be reproduced, but labelling them would mostly count
alternations. What the study set out to measure is still unmeasured: how many regexes
in these repositories can hang. So Step 1 collects every regex in the corpus, not only
the reported ones, and tests each.

[`recheck`](https://www.npmjs.com/package/recheck) (MIT, 4.6.2) finds an attack string or
says the regex is safe. Tried on 12 regexes on 2026-12-30: it called all six of the
article's benchmark patterns, `/(a+)+$/` and two polynomial ones vulnerable, and two
plain alternations and Nodemailer's `/^[^@]+@[^@]+$/` safe. Run in V8, its attack strings hung the six
for over five seconds, at 33 characters for five of them. A finding counts only when
V8 itself is slow, as `eval/criteria.md` says.

## Step 1 — Every regex in the corpus, tested (2026-12-30)

**Study 10 reproduces exactly.** `scripts/collect-regexes.js` fetched all 313
repositories at their commits and ran the study's detector, unchanged: the same number
of files and the same 9,480 findings in every one.

**The regexes.** The same pass recorded every regex literal and every `RegExp()` with a
constant pattern: 127,588, of which 37,285 are distinct. Another 5,844 are built from
variables and were not tested. 4,850 of 368,320 files did not parse, most of them
Babel's own fixtures for invalid syntax.

**The test.** `scripts/test-regexes.js` gave each distinct regex to `recheck`, then ran
every attack string it found in V8 with the method the code uses. A regex hangs if it
takes over 1 second on at most 100,000 characters. Before it starts, the script checks
that `/(a+)+$/` hangs and `/a+$/` does not, with six methods, and it stops if errors pile
up. Its first run needed that: a mistake in the worker made all 4,132 tests end in an
error, which without a look would have read as "nothing hangs", like Study 10's probe.

| | All | Product code |
|---|---:|---:|
| Regexes | 127,588 | 37,819 |
| `recheck` says safe | 118,590 | 35,296 |
| `recheck` could not decide | 152 | 25 |
| `recheck` says vulnerable, V8 stays under 1 second | 2,432 | 568 |
| **Hangs** | **6,414 (5.0%)** | **1,930 (5.1%)** |
| in repositories | 167 | 135 |
| on 100 characters or fewer | 133 | 20 |
| on 1,000 or fewer | 308 | 70 |
| on 16,384 or fewer (Node's header limit) | 929 | 271 |
| Exponential | 150 | 24 |

Product code leaves out tests, examples, docs, scripts, vendored code and files with a
line over 1,000 characters.

**One product regex in 20 hangs, and nearly all of them are the slow kind.** 1,906 of
the 1,930 are polynomial, and 1,659 need more than 16,384 characters: `/\s+$/` and
`/\/+$/` are typical. 24 are exponential, in 10 repositories.

**What the detectors make of them** (product code):

| | Reported | Of those, hang | Of the 1,930 that hang, found |
|---|---:|---:|---:|
| Study 10's detector | 3,920 | 305 (7.8%) | 15.8% |
| core-engine 1.7.0, `redos/dangerous-pattern` | 270 | 94 (34.8%) | 4.9% |
| of which `critical` | 113 | 30 (26.5%) | 1.6% |

Study 10's parser also could not read 524 of the regexes, those with named groups,
lookbehind or inline flags, and skipped them with a line in the console.

**Hanging is not yet a vulnerability.** The 24 exponential ones were read first. Most
run on the developer's own code (bundler configuration, test reporters, CLI options) or
in the user's own browser. The list stays out of git (see Disclosure).

**Limits.** Times are from Node 22 on a shared two-core machine: 64 distinct regexes
hang by less than 0.15 seconds, and 100 miss by less than 0.2. A regex kept in a
variable was run with `test`. `recheck` gives one attack string per regex, so a regex it
calls vulnerable that V8 ran quickly might still hang on another.

## Step 2 — Which of them an attacker can reach: dropped (2026-12-30)

The plan was to read about 150 of them and label each against conditions 2 and 3 of
`eval/criteria.md`. It was dropped before any label was recorded. The reading is done
with an AI assistant, and its safety rules stop it from tracing how to attack named
projects.

So this story measures one thing: whether a regex hangs. **It does not say how many of
the 1,930 are vulnerabilities**, and no number here should be read that way.

# Stage 2 — core-engine

## The rules (2026-12-30)

Both rules now ask the same question as Step 1: does this regex hang?
`regex-backtracking.ts` parses the pattern, looks for two ways to read the same text,
builds a text that uses them, and counts the steps a small matcher takes on it at two or
three lengths. It never runs the regex, so a scan cannot hang on what it scans.

| Finding | Reported when | Severity |
|---|---|---|
| `dangerous-pattern` | Exponential | high |
| | Polynomial, over a second at 2,000 characters or fewer | medium |
| `regex-user-input`, only on request data (`req.body`, `ctx.query`, ...) | Exponential | critical |
| | Polynomial, 2,000 or fewer | high |
| | Polynomial, 100,000 or fewer | medium |

Patterns like `/\s+$/` are 86% of what hangs in product code, and need over 16,384
characters. Reporting each would bring back the noise, so they are reported only on
request data.

`scripts/eval-round.js` ran both versions over the 18,081 files with a regex
(`results/rounds/`):

| | 1.7.0 | Now |
|---|---:|---:|
| `dangerous-pattern` findings | 1,126 | 127 |
| of those, hang | 395 (35%) | 125 (98%) |
| `regex-user-input` findings | 1,255 | 6 |
| of those, hang | at least 184 | 6 |
| Found in product code: exponential | 9 of 24 | 23 of 24 |
| hangs on 1,000 characters or fewer | 18 of 70 | 62 of 70 |
| any that hangs | 257 of 1,930 | 129 of 1,930 |

For 460 of 1.7.0's 1,255 the regex could not be told from the finding, so that count is a
minimum. The new rules skip tests, examples, scripts, configuration and minified files;
1.7.0 did not, so its totals include them.

**Limits.**

- The rules were tuned and measured on the same corpus. 98% is not a promise for others.
- `critical` never fired on the corpus. Only the tests cover it.
- The last row went down on purpose: 1,659 of the 1,930 are the slow kind.
- A polynomial whose loops repeat more than one character is missed, and so is a pattern
  that needs too many steps to check (the budget is about half a second).
- Request data is followed through one variable in the same file, no further.
- The two false ones are one regex found twice: digits inside braces, with lookbehinds
  that V8 rejects faster than the step count expects.

## The solution generator (2026-12-30)

A regex that is fast but matches something else is a bug that nobody would notice, so a
rewrite is offered only if it passes three checks. Otherwise the finding gets a note with
no code. `regex-rewrite.ts` tries small edits (drop a repeat inside a repeat, drop an
alternative another one covers, keep a loop off the character that ends it), up to three
in a row.

1. **The same strings.** Both regexes are run as automata until every pair of states has
   been compared (`regex-equivalence.ts`). That is a proof. It cannot decide lookarounds
   and backreferences.
2. **The same matches and groups**, on up to 20,000 texts. That is a test.
3. **No runaway backtracking left**: under a second at 2,000 characters, with a margin of
   four, on more kinds of text than the rule tries.

If the code only calls `test()`, where the match starts and what the groups hold do not
matter, and the rewrite only has to give the same yes or no.

| Findings on the corpus | Rewritten | Note |
|---|---:|---:|
| Exponential (25) | 14 | 11 |
| Polynomial (108) | 45 | 63 |
| **All (133)** | **59 (44%)** | **74** |

11 of the 59 rest on `test()` alone. `scripts/check-rewrites.js` checked the 41 distinct
rewrites again (`results/rewrites.json`):

| Check | Result |
|---|---|
| Same strings | 37 proved, 4 undecided, 0 different |
| Same answers on 10.2 million new texts | 41 of 41 |
| V8 at 2,000 characters, on the text that slowed the old regex | None over a second |
| `recheck` attacks the new regex, V8 runs what it finds at 2,000 characters | 9 safe, 32 slow only when longer, none over a second |

**The first version was wrong, and its own check did not see it.** It turned
`(a{1,100})*b` into `(a{1,100})?b`, which differs from the 101st `a` on. No sample was that
long, and the check that found "no difference in 22 million texts" used the same sampler.
That is why the first check is now a proof. `recheck` found the other gap: rewrites that
were still slow on two loops fed one after the other.

**Limits.**

- The margin and the texts in check 3 were extended until `recheck` found nothing more on
  this corpus, so its zero is not independent.
- Most rewrites of a polynomial regex are still quadratic. By the
  generator's estimate they take a second at 10,000 to 32,000 characters instead of 2,000
  or fewer, and the suggestion says so.
- On request data the bar is 100,000 characters, which few rewrites clear, so those
  findings mostly get a note.
- The median regex takes 0.2 seconds, the slowest 25. Only `--solutions` runs it.

# Stage 3 — The article and the correction (2026-12-30)

The article is `content/redos-detection-story.md`. Study 10's article gets a correction at
the top, and its text and tables stay as published.

**Study 10's safe versions had not been attacked.** `src/step1-benchmarks/run-all.ts` timed
three of the six on another input: `test@example.com`, `tokentokenend`, and up to 100 `a`s
with a `b`. `scripts/check-benchmarks.js` gives each the text that attacks its slow twin
(`results/benchmark-check.json`):

| Safe version | 10,000 | 100,000 | Same strings as the slow one |
|---|---:|---:|---|
| BM-01, BM-02 `/a*$/` | 34, 33 ms | 3.4 s | Yes |
| BM-02 `/a+$/` | 33 ms | 3.3 s | No |
| BM-03 `/a+b/` | 34 ms | 3.5 s | No |
| BM-03 `/a{1,100}b/` | 1.9 ms | 19 ms | No |
| BM-04 `/a+$/` | 33 ms | 3.7 s | Yes |
| BM-05 | 0 ms | 0.1 ms | No |
| BM-06 `/^token+end$/` | 0 ms | 0 ms | No, it repeats the `n` |

**Some published cells differ from the raw results** (`results/bench-2026-05-17*.json` of
Study 10): BM-01's safe version is 70 ms at 10,000, not 0; BM-03's safe column is BM-02's;
BM-06 takes 6 ms at 80 and 87 ms at 100, not 0. Each cell is the median of up to 30 runs,
not a single one.

`/(user|username)+$/`, given there as an example of exponential backtracking, has only one
way to split a text and does not hang.

# Stage 4 — Do the rules belong in a default scan? (2027-01-01)

Stage 2 asked whether a reported regex hangs, on the corpus the rules were tuned on: 131 of 133. That says nothing about a
regex in a build script, or one that only ever sees a constant. So the question here is wider. The criteria
(`eval/default-scan-criteria.md`) were written before any finding was read, and two things have to hold:

1. V8 takes over a second on a text of at most 2,000 characters. This was run, with the text that `recheck` finds and with the one
   the rule found.
2. The code runs in the product, and the text is not fixed or cut short before the regex sees it. This was read, by two people,
   the second without seeing the first labels. They agree on 52 of 60 (kappa 0.69), and the second label counts.

None of the 52 applications of the caching story is in Study 10's corpus.

| | Scored | Both hold | Hangs | Product, and text of open length |
|---|---:|---:|---:|---:|
| `dangerous-pattern` | 55 | **31 (56%)** | 44 | 38 |
| `regex-user-input` | 5 | **0** | 3 | 0 |

The bar was half. Labels are not committed, because they would name the projects (see Disclosure); the counts are in
`results/default-scan-held-out.json`.

**The 56% depends on the clock.** 7 of the 38 took between 0.7 and 0.97 seconds and count as not real. Another 7 took between 1.1
and 1.2, and would miss on a machine a fifth faster. What doesn't move is that 17 of the 55 are in code that is not the product, or
get a text that can't be long.

**What was wrong with `regex-user-input`.** Four of the five match an address or a header. Node refuses a request whose
address and headers are over 16 KB together, and at that length `/\/+$/` takes 0.08 seconds. The rule reckoned with 100,000 characters,
which is right for a body only. The fifth is `{8,100}`, a loop with a maximum: the rule measured how the work grows up to 120 characters,
and took the growth further.

**Changed afterwards, and not scored again:**

- Anything but the body is taken to be 16,384 characters at most, and a loop with a maximum is followed further.
- On request data, a regex that needs more than 2,000 characters is left out of a default scan. One that hangs on less is
  still reported.
- `buildtools` folders and copies of jQuery plugins are skipped.

On the same applications the two rules go from 84 findings to 72 in a default scan. On the 51 applications of the loops story they go from
124 to 113, and a default scan makes 1,391 findings in all (`results/default-scan.json`).

**The generator** was checked on all 84: 28 rewrites, which all parse and remove their finding, and 56 notes. All 28 were read.

## Reproduce

```bash
cd studies/10-redos && npm ci && cd ../../stories/07-redos
node scripts/check-detector.js
node scripts/build-corpus.js   # needs Study 10's results/, which is not in git
node scripts/check-probe.js    # the same

npm install
export WORK=/some/folder/outside/git
node scripts/collect-regexes.js           # about 25 minutes, 4 GB
node scripts/test-regexes.js recheck      # about 20 minutes
node scripts/test-regexes.js v8           # about 40 minutes
CORE_ENGINE=<core-engine>/dist/index.js node scripts/summarize-step1.js
CORE_ENGINE=<core-engine>/dist/index.js node scripts/eval-round.js r1   # about 3 minutes
CORE_ENGINE=<core-engine>/dist/index.js node scripts/check-rewrites.js  # about 10 minutes
CORE_ENGINE=<core-engine>/dist/index.js node scripts/check-benchmarks.js  # about 2 minutes
```
