# Story 07 — ReDoS

Follows the method of `stories/06-memory-leaks/`: reproduce the published study at
the commits it scanned, find out how much of what it reports is real, recalibrate
core-engine's rules on that, then write it up.

**Question:** which regexes in real projects can be made to hang, and can an
attacker reach them?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 10 on its own corpus and commits, reconcile its numbers, and measure which regexes in the corpus really backtrack | Step 0 done 2026-12-30 |
| 2 | Recalibrate core-engine's `redos/*` rules and add a solution generator | Not started |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 10 article | Not started |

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

The benchmarks. They time real regexes in a worker that is killed at five seconds, and
the six patterns do hang. (The article says the timeout used `AbortController`. It
didn't, and that could not interrupt a running regex.)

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

## Reproduce

```bash
cd studies/10-redos && npm ci && cd ../../stories/07-redos
node scripts/check-detector.js
node scripts/build-corpus.js   # needs Study 10's results/, which is not in git
node scripts/check-probe.js    # the same
```
