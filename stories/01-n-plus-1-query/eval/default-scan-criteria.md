# Criteria: does `n1/query-in-loop` belong in a default scan?

Written 2027-01-01, before any finding was read for this question.

Steps 3 to 7 asked whether a finding is a database call that runs once per round of a loop. That was right
212 times in 213. The later stories ask for more: a rule stays in the default scan if at least half
of its findings are worth changing. A seed script with a query in a loop passes the first test and not the second.

## What the rule claims

A loop sends one database query for each item, and one query for all items, or one for each block of items, would do
the same work.

## Labels

Every finding gets one, from the code at the pinned commit. The finding is the loop. If it has several
queries, it is `tp` if one of them is.

| Label | Meaning |
|---|---|
| `tp` | Each round runs a real query. The number of rounds grows with data or with the request. The code runs in the product (requests, jobs, startup of a service). The queries could be fewer: `IN`, a join, a bulk insert, update, upsert or delete. |
| `fp-not-a-query` | No database call: a Map, an HTTP client, a cache, a queue, an object that builds a query or stages a write. |
| `fp-tooling` | Migrations, seeds, fixtures, tests, examples, one-off scripts and command line tools for developers. |
| `fp-few` | The rounds are few whatever the data: a literal list, an enum, configuration, the columns of a table, the parts of one form. A reason in the code is needed. |
| `fp-batched` | A round is already a block, a page, a retry, or a query that is one per table, tenant or database. |
| `fp-item-work` | The queries can't be brought together without changing what the loop does: a round needs what the round before it wrote or read (walking up a tree), or each round does slow work for its item (an HTTP request, a file, a model call) and records the result as it goes, so that the query isn't what it waits for. |
| `unsure` | The code doesn't say. |

- `Promise.all(items.map(query))` is `tp`: the queries run side by side, but there are as many.
- An update that gives each row its own values is `tp`. SQL can do it in one statement, and most libraries have a form for it.
- A call to a method of the project is labelled as the query that it runs. If that method does several things for its item, hooks included, it is
  `fp-item-work`.
- A list that the user sends (ids in a request) grows with the request, unless validation caps it at 10 or fewer.

## Scoring

- **Tuning:** the 51 applications of the loops story. Rules are changed on these only.
- **Held out:** the 52 applications of the caching story, without the 6 on this story's candidate list
  (boxyhq/saas-starter-kit, dubinc/dub, openstatusHQ/openstatus, mfts/papermark, midday-ai/midday, civitai/civitai). 46 are left.
- The rule is frozen before the held-out set is scanned. Up to 80 findings are drawn, at most 4 from one application.
- A second reader labels the same findings from these criteria without seeing the first labels.
- **The bar:** `tp` is at least half of the sample. `unsure` counts as not real.
- If the rule misses the bar, it becomes experimental. If a part of it passes that can be told apart in the code, only a new held-out
  set could show that, so it isn't kept on the strength of this one.
