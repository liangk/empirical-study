# Story 11 — Caching

Follows the method of `stories/08-loops/` to `10-dom-manipulation/`: reproduce the published study at the
commits it scanned, find out how much of what it reports is real, rebuild core-engine's rules on that, then
write it up.

**Question:** how often does real code ask the same thing twice in one run, and would asking once do?

| Stage | Goal | Status |
|---|---|---|
| 1 | Reproduce Study 11 on its own corpus and commits, reconcile its numbers, and find what is real | Done 2026-12-31. All 311 repositories reproduce. **The figures in the article are not those of the scan.** Of the 12,009 findings in the scan none is a query or request that is sent twice |
| 2 | Rebuild core-engine's `caching/*` rules | Done 2026-12-31. `caching/repeated-query` replaces the two old ones. 6 of 9 real where it was built, **0 of 6 and 2 of 13 on repositories kept apart**. It is experimental |
| 3 | Publish the research report on stackinsight.dev, and correct the Study 11 article | Drafted 2026-12-31: `content/caching-detection-story.md`, and a correction at the top of the Study 11 article. Not published |

# Stage 1 — Reproduce Study 11

## Step 0 — What the numbers are made of (2026-12-31)

From `studies/11-caching/` and the published article
(`astro-blog/src/content/blog/cache-opportunities-empirical-study.md`, June 2026).

### The figures in the article are not in the data

The article says 1,247 opportunities in 412 files. The scan that was kept
(`results/cache-opportunities-corpus.json`) has **12,009 in 8,332 files**. The published figures come from a
report in prose, `results/cache-opportunities-detailed-report.md`. We found nothing they could have been
counted from.

| Article | The scan |
|---|---|
| 1,247 opportunities, 412 files | 12,009 findings, 8,332 files, in 170 of 311 repositories |
| 489 pure compute, 386 HTTP, 372 database and GraphQL | 9,612, 2,069 and 328 (219 database, 109 GraphQL) |
| Express 87, Koa 72, Fastify 68, TypeORM 54, Apollo Server 41 | 1, 1, 50, 33 and 8 |
| "The most repeated pure compute was `normalizeUrlArgument`" | It is a function of the study's own scanner, as is `makeSignature` |
| "found in 72 Koa codebases" | No data. Koa itself has one finding |
| False positives 15 to 25%, from a sample of 200 | No sample and no labels were kept |
| "I scanned 2,847 files" | Not recorded |

### What a second call costs

`runtime/cost.js`, Node 22, per call (`results/cost.json`):

| | |
|---|---:|
| `parseInt` | 0.05 µs |
| `encodeURIComponent` | 0.11 µs |
| `new URL` | 0.2 µs |
| `JSON.parse` of 1 KB | 1.2 µs |
| Look it up in a `Map`, with `JSON.stringify` of the argument as the key | 0.15 µs |
| `GET` request to the same machine | **254 µs** |

The article advises to memoize the first group. For `new URL`, the lookup that it shows
takes 0.15 µs and saves 0.18. Only the last row is worth anything, and there the network comes on top.

### Neither detector looks for the right thing

`scripts/check-detector.js` runs both, unchanged, on 13 small examples (`results/detector-check.json`). Of 4 that
make a round trip twice Study 11 reports 3 and core-engine 1.8.0 none. Of 9 that are fine they report 5 and
2. Study 11 looks at a whole file: the same call in two functions counts as repeated. core-engine compares
only literals and plain names, so two different SQL statements count as the same call, and two identical
`findUnique({ where: { id } })` are not seen.

**The criteria** (`eval/criteria.md`) were written before any finding was read. The bar for a default scan,
set there: at least half of the findings real.

## Step 1 — Reproduce, and split by structure (2026-12-31)

**All 311 repositories reproduce exactly**, by file, line, signature and count (`data/study11-commits.tsv`).
This time the clones were still on disk, so the commits are known. Of the 329 listed, 10 could not be
cloned, and in 8 the scanner stopped at a file it could not read.

`scripts/census.js` goes back to the calls behind each finding. First class that fits:

| | Pure compute | HTTP | Database | GraphQL | All |
|---|---:|---:|---:|---:|---:|
| Findings | 9,612 | 2,069 | 219 | 109 | 12,009 |
| Tests, examples, docs, scripts | 6,570 | 1,668 | 175 | 98 | 8,511 |
| In different functions | 1,536 | 291 | 7 | 5 | 1,839 |
| The code of the calls differs | 721 | 105 | 34 | 6 | 866 |
| In branches that exclude each other | 560 | 2 | 0 | 0 | 562 |
| **The same call, and one run can reach both** | **225** | **3** | **3** | **0** | **231** |

Kibana alone has 4,551 of the 12,009.

core-engine 1.8.0 on the 51 applications of the loops story (`scripts/census-core.js`):

| `caching/repeated-expensive-call` | 8,560 |
|---|---:|
| Tests, examples, docs, scripts | 3,810 |
| The code of the calls differs, such as two SQL statements | 2,601 |
| `find` of an array | 1,618 |
| In branches that exclude each other | 65 |
| The same call, and one run can reach both | 466 |

Of those 466, 366 are `query`, nearly all of them `DROP INDEX ...` in generated migrations, and 74 are
`find`, mostly jQuery's.

## Step 2 — What is real (2026-12-31)

- **None of the 2,397 HTTP, database and GraphQL findings is a round trip made twice.** The six that are left
  after the table above are `get()` of a `Map` or of a list of names (3) and type tests of knex, which
  never run (3) (`results/same-run.tsv`).
- **The 225 pure ones are small functions**: `parseInt` 39 times, `encodeURIComponent` 20 times, and then
  `formatDate`, `parseISO`, `normalize` and about 110 others, once or twice each. The ones that are built into Node
  cost less than 1.3 µs. We did not measure the others one by one. A few are not pure at all: `parseTerm(ctx)` reads the next part
  each time.
- **`caching/api-without-cache` cannot be decided from the code.** It reports a request in a function called
  `handle...` or `on...`. In a sample of 40 out of 847 (`eval/api-without-cache-sample.tsv`) none was real and 4
  could not be decided. Whether an older answer will do is a question about the product.

# Stage 2 — One new rule (2026-12-31)

**`caching/repeated-query`**: the same database read or `GET` request twice in one function, where one run
can reach both, the arguments are the same variables, and nothing in between can change the answer: no
write, no lock, no wait, no function that might write, no new value for a name in the call.

`caching/repeated-expensive-call` and `caching/api-without-cache` are gone.

## Scoring

| Set | Repositories | Findings | Real |
|---|---:|---:|---:|
| Tuning: the 51 applications of the loops story | 51 | 9 | **6** |
| First held-out set: the bundle story's other repositories, and Study 11's own | 1,096 | 6 | **0** |
| Second held-out set: applications with a database that no story had looked at | 52 | 13 | **2 (15%)** |

- **The first set was the wrong one.** Hardly any of those repositories is an application with a database.
  All 6 findings were in tests. The second set was put together for this rule (`scripts/new-apps.js`): 78
  names written down before anything was cloned, 52 of which pass.
- **In the second set, 9 of 13 were tests again**, under names the rule did not know. The other two that are not
  real: an `UPDATE` in SQL between the two reads, and a second read that only runs when the first found
  nothing.
- So it stays below the bar, and is off by default. It was not scored a third time. See the second amendment
  of the criteria.

A second reader, who did not see the first labels, read all 28 and agreed on real or not for 26 (kappa 0.85).
Both corrections went into the table. A third came later: a second read that both had called real is in a
branch that none of the callers ever takes (`eval/stage2-tune.tsv`, `eval/stage2-held-out.tsv`).

## What the real ones look like

| Repository | What is read twice |
|---|---|
| misskey-dev/misskey | The author of the note that is replied to: once for the mentions, once for the recipients, 13 lines apart |
| civitai/civitai | The state of a challenge: read to see if it is empty, then read again after the loop |
| infisical/infisical | A certificate, in a loop over all certificates, 15 lines apart |
| infisical/infisical | A policy: to check which project it belongs to, and to check the defaults |
| infisical/infisical | The metadata of a domain, again when there was nothing to update |
| nocodb/nocodb, 3 places | The columns of a table, two statements in a row. A round trip if Redis is used, otherwise a cache in the process |

**Eight in 1,199 repositories.** Each costs one query. Within one function, people do keep the result.

## Changed after the scoring

- A file with `describe(` or `it(` and `expect(` in it counts as a test, whatever its name.
- `UPDATE`, `INSERT` and the like in a SQL text between the two reads count as a write.
- A second read that only runs when the first gave nothing is left out.
- Reads that are not the same twice (`nextval`, `FOR UPDATE`, `Date.now()`) are left out.
- `return res.status(404).send()` between the two is no longer taken for a change, because nobody who gets there
  comes to the second read. Nor is `Boolean(x)`.

With these the tuning set gives the same nine, and the second set three: the two real ones, and one in
refly-ai/refly that has not been read by a second reader. In the first set there are none left
(`results/stage2-*.json`). **These are not scores.** The rule was changed by looking at those sets.

## What a default scan is made of now

The new engine on the 51 applications of the loops story, default rules only (`results/default-scan.json`, made
with `../08-loops/scripts/default-scan.js`). Before the bundle, DOM and caching stories it was 29,496 findings
in 50 of them. The 51st, ever-gauzy, did not finish in ten minutes, because of the old caching rule.

| | |
|---|---:|
| Findings | 8,818 |
| Blocking I/O | 3,192 |
| Payload | 2,213 |
| Missing indexes | 2,123 |
| N+1 | 1,125 |
| ReDoS | 124 |
| Memory | 27 |
| Bundle | 14 |
| Findings, median application | 96 |
| Score, lowest, median and highest | 80, 98, 100 |

## What this does not say

- **Only one function at a time.** A user that is loaded by a middleware, again by a guard and again by the handler
  is three functions, and nothing here sees it. That is where we would look next, and it is easier to find
  while the application runs: `runtime/same-query.mjs` counts the queries of each request.
- **Queries in a loop** are the N+1 story (`stories/01-n-plus-1-query/`).
- **Nothing about caches between requests.** Whether an answer may be a minute old is not in the code.

# Run it again

```bash
export STUDY11=...    # studies/11-caching with its results/, which are not in git
export DETECTOR=...   # its scanner.ts, compiled
export WORK=... SECOND=... APPS=... NEWAPPS=...   # folders for the checkouts
export CORE_ENGINE=.../packages/core-engine/dist/index.js

node scripts/pin-commits.js all
node scripts/check-detector.js            # with core-engine 1.8.0; then with 2.0 and the name stage2
node scripts/census.js; node scripts/census-core.js        # the second with core-engine 1.8.0
node scripts/sample.js
node runtime/cost.js
node scripts/new-apps.js
CORE_ENGINE=.../packages/core-engine/dist node scripts/stage2.js tune     # others, study11, new-apps
node runtime/same-query.mjs               # needs a PostgreSQL to talk to, see the file
```
