# Criteria — Caching

Written 2026-12-31, in Step 0. What had been read by then: Study 11's scanner, article and aggregate
counts, core-engine 1.8.0's `caching-rules.ts`, and the text of about 100 pairs of calls (not the code
around them) printed while the script that lists them was being written. Later changes go under Amendments,
dated, with the labels they affect.

A label is decided from the code at the scanned commit, not from what a detector says.

## The question

"This call is written twice" and "this work is done twice, and once would do" are different claims.
A finding is real only if **all four** hold:

1. **It runs twice in one run.** Product code, and both calls can happen in the same request, job or
   render. Not two functions of the same file, not two branches, not a second try after a failure.
2. **The answer is the same.** Same arguments with the same values, and nothing in between that can change
   it: no write to the same data (also inside a function that is called in between), no waiting for
   something to happen, no call whose purpose is to see what changed.
3. **It costs something.** A round trip to a database or another server, a read from disk, or at least
   0.1 ms of work. A `format()` or a `parse()` of a short string does not.
4. **The fix keeps the behaviour.** Keep the first result in a variable and use it again, or move the call
   up. If the code asks again on purpose (a fresh read inside a lock or a transaction, a check just before a
   write), it does not.

## Labels

The first that fits wins.

| Label | Meaning |
|---|---|
| `fp-tooling` | Tests, examples, docs, scripts, benchmarks, vendored or generated code. |
| `fp-other-run` | Condition 1 fails: other functions, other branches, or the first one leaves. |
| `fp-changed` | Condition 2 fails: something in between changes the data or an argument. The note says what. |
| `fp-on-purpose` | Condition 4 fails: read again inside a lock or transaction, or to see the state now. |
| `fp-cheap` | Condition 3 fails: an array's `find`, a query that is only built, a value kept by the library. |
| `tp` | All four hold. The note names what is read twice and where the first result could be used. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

## `caching/api-without-cache`

1.8.0 reports a request or a query in a function called `handle...` or `on...` when no name in it contains
`cache`. Whether an answer may be kept is not in the code of that function. A finding would be real if the
repository shows that the same request is made again and again with the same arguments, and that an older
answer would do. A seeded sample of 40 is read to see whether that can be decided at all.

## The bar for a default scan

Set before scoring, the same as in the other stories: a rule is on by default only if at least half of its
findings on the held-out repositories are real. `unsure` does not count as real.

## Process

Rules are changed only by looking at the tuning set. The held-out set is scored once, after the rules are
frozen, and every finding there is labelled if there are 60 or fewer, otherwise a seeded sample of 60. A
blind second reader labels every `tp` and `unsure` and a random third of the rest.

- **Tuning:** the 51 applications of the loops story.
- **Held out:** every other repository that the earlier stories have a commit for (the bundle story's second
  set), and Study 11's own repositories, shown apart. Those are mostly libraries and tools.

## Amendments

### Amendment 2026-12-31 (after the first held-out set was scored, before the new applications were scanned)

**The first held-out set was the wrong one.** The rule made 6 findings in it, all in tests, 0 real: the
rules had not taken `test-tsd/`, `repository-tests/`, `password_tests.js` or `a.cy.tsx` for tests. And hardly
any of those repositories is an application with a database: the loops story had already taken every one of
them. So the set could show that the rule is quiet, and not whether it is right.

- The paths are added. That is the only change to the rule.
- **A new held-out set** (`scripts/new-apps.js`, `data/new-apps.tsv`): a list of applications with a database
  that no story has looked at, written down before anything was cloned. Every one that passes the two checks
  of the loops story is in, at the head of its default branch on 2026-12-31.

### Amendment 2026-12-31 (after the second held-out set was scored)

**The rule failed: 2 of 13 real.** It is not scored a third time. Nine of the 13 are tests again, with names
that the list did not have (`a.clienttest.tsx`, `a.integration.ts`, `conformance.ts`), one writes with SQL
between the two reads, and one asks again only when the first found nothing. All of that can be repaired,
and is. But with the repairs the 52 applications give three findings, so a third set would have to be about
four times as large to say anything. The rule is therefore experimental, and runs only when it is named.

**Labels after the second reading.** Three of the first reader's nine in the tuning set are not real:

- `ether/etherpad-lite`, `tokenTransfer.ts:39`: `fp-cheap`. The database client keeps the last 10,000 keys in
  memory (checked in ueberdb2 5.0.23).
- `nocodb/nocodb`, `columnHelpers.ts:594`: `fp-other-run`. Nothing calls that function.
- `infisical/infisical`, `secret-fns.ts:1010`: `fp-other-run`. Both readers took it for real. The second read is in a branch for
  secrets that get a new name, and none of the five places that call the function passes one.

`fp-cheap` also covers a second answer that comes from a cache in the same process. For NocoDB that depends on
the installation: with Redis it is a round trip, without it it is not. Those count as real, and the notes say so.
