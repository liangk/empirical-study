---
title: "We Searched 1,199 Repos for Duplicate Queries and Found 8"
pubDate: "2027-01-01"
heroImage: "../../assets/caching-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "In June I reported 1,247 cache opportunities. My own scan doesn't have them. We went back, found 8 duplicate queries, and a better place to look for more."
excerpt: "An article I published in June said that the same query runs twice in the same request all the time. We've gone back to the data. The numbers aren't in it, and not one of the 12,009 findings is a query or a request that's sent twice. So we built a rule that looks for the real thing, in 1,199 repositories."
lastmod: "2027-01-01"
canonical_url: "https://stackinsight.dev/blog/caching-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - duplicate database queries
  - same query twice in one request
  - request-scoped caching nodejs
  - asynclocalstorage query log
  - memoization cost javascript
  - when to memoize
  - find duplicate queries node-postgres
  - dataloader request cache
  - nodejs query deduplication

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "Node.js 18 or later"
schema_time_required: "PT10M"

# Taxonomy
categories:
  - "Backend Performance"
  - "Software Engineering Research"
  - "Web Development"
tags:
  - caching
  - memoization
  - database
  - nodejs
  - typescript
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "cache-opportunities-empirical-study"
  - "loops-detection-story"
  - "dom-layout-detection-story"
series: "Detector Application Reports"
series_order: 11
---

# We Searched 1,199 Repos for Duplicate Queries and Found 8

In June I wrote that I'd found [1,247 cache opportunities](/blog/cache-opportunities-empirical-study) in 311 Node.js repositories: the same function, request or query, run twice for one user request. Those 1,247 aren't in my data. The scan that I kept has 12,009 findings, and **not one of them is a request or a query that's sent twice**.

So we started again. We wrote a rule that looks for duplicate queries and nothing else, and ran it on 1,199 repositories, 103 of them applications with a database. It found eight that are real.

That's good news for most codebases. It also means that I'd been looking in the wrong place.

---

## The Pattern

A duplicate query is one that asks for the same thing as an earlier one in the same run, when nothing has changed in between. This is from Infisical, which stores secrets and certificates:

```ts
if (data.certificatePolicyId) {
  const policy = await certificatePolicyDAL.findById(data.certificatePolicyId);
  if (!policy) throw new NotFoundError({ message: "Certificate policy not found" });
  // ...
}
// 24 lines later
if (data.defaults && data.certificatePolicyId) {
  const policy = await certificatePolicyDAL.findById(data.certificatePolicyId);
```

The [first one](https://github.com/Infisical/infisical/blob/baab7867228f2914d71093fd34d3c9e98a48a73a/backend/src/services/certificate-profile/certificate-profile-service.ts#L346-L371) checks that the policy exists. The second one uses it. The variable was gone by then, because it lived inside the `if`.

You don't need a cache for this. You need the variable one line further up. Infisical's code has changed since, and that's what it does now.

## What's Wrong with the June Article

We scanned the same 311 repositories again, at the commits that were still on my disk. All 311 gave exactly the same findings. Then we compared them with what I'd published.

| I wrote | The scan has |
|---|---:|
| 1,247 opportunities in 412 files | 12,009 findings in 8,332 files |
| 87 in Express, 72 in Koa | 1 and 1 |
| 68 in Fastify, 54 in TypeORM | 50 and 33 |
| "found in 72 Koa codebases" | Nothing about that |

The published numbers come from a written summary. I took them over without checking them against the data, and we can't tell where they're from. One of them we can explain. I called `normalizeUrlArgument` the function that's repeated most, and it's a function in my own scanner.

The 12,009 don't hold up any better:

| | Findings |
|---|---:|
| In tests, examples, docs and scripts | 8,511 |
| In two different functions | 1,839 |
| Not the same call when you read it | 866 |
| In two branches, so only one of them runs | 562 |
| **The same call twice, and both can run** | **231** |

And of those 231, 225 are small functions like `parseInt` and `encodeURIComponent`. The other six had looked like requests and queries. Three are lookups in a `Map` or in a list of names, because `.get()` looks like HTTP. Three are type tests that never run.

## 1. A query vs. a parseInt

"The same work twice" sounds like waste. It depends on the work. We measured it in Node 22:

| | One call |
|---|---:|
| `parseInt` | 0.05 µs |
| `new URL` | 0.2 µs |
| `JSON.parse` of 1 KB | 1.2 µs |
| `GET` request to a server on the same machine | **254 µs** |

A microsecond is a millionth of a second. You can parse the same URL 1,000 times before it costs you as much as one request that never leaves the machine.

In June I told you to memoize that first group, with a `Map` and `JSON.stringify(arg)` as the key. So we measured that as well. For `new URL`, the lookup takes 0.15 µs and saves 0.18. You'd add ten lines and a cache to look after, for three hundredths of a microsecond.

Leave them alone. Look for the round trips.

## When Is a Second Query Waste?

We wrote this down before we read any code. All four have to hold:

1. **Both run in one run.** Not two branches, and not a second try after the first one failed.
2. **The answer is the same.** The same arguments, and nothing in between that could change it.
3. **It costs something.** A round trip, a read from disk, or at least 0.1 ms.
4. **It isn't on purpose.** Asking again after taking a lock is how you do it right.

## 2. The code we knew vs. the code we didn't

We built the rule on 51 applications from [the loops story](/blog/loops-detection-story). It reports the same read twice in one function if one run can reach both and nothing in between looks like a write. There it found nine. Six were real.

Then we ran it on code that we hadn't looked at. We'd set the bar beforehand: at least half of its findings real, or it doesn't run by default.

| | Repositories | Findings | Real |
|---|---:|---:|---:|
| Where we built it | 51 | 9 | 6 |
| Kept apart, first set | 1,096 | 6 | **0** |
| Kept apart, second set | 52 | 13 | **2** |

The first set was our mistake. It's mostly libraries and tools, and they don't have a database. So we wrote down 78 applications that do, and cloned the 52 that were left after checking.

There it made 13 findings, and nine were tests. Tests ask the same thing twice all the time, to see what has changed. Our rule knew `a.test.ts` and `a.spec.ts`. It didn't know `a.clienttest.tsx`, `a.integration.ts` or `conformance.ts`.

Two of 13. If we'd only shown you the first row, it would have looked like a good rule.

## 3. What the eight look like

The two reads are always close together, and still easy to miss.

**A value that went out of scope.** That's the Infisical example. There's [another one](https://github.com/Infisical/infisical/blob/baab7867228f2914d71093fd34d3c9e98a48a73a/backend/src/services/pki-sync/aws-certificate-manager/aws-certificate-manager-pki-sync-fns.ts#L466-L481) in the same application, inside a loop over certificates, so it's one extra query for each.

**Two questions about one thing.** Misskey loads the author of the note you reply to [for the list of mentions](https://github.com/misskey-dev/misskey/blob/152bf543d3f124627b097f4500a3d78d96f08f07/packages/backend/src/core/NoteCreateService.ts#L614-L627), and 13 lines later again for the list of recipients.

**A check, and then the real thing.** Civitai [reads the state of a challenge](https://github.com/civitai/civitai/blob/0306e9d677cbb3a25d3a7472b3609f1dc17594a9/src/server/games/daily-challenge/challenge-engine-rolling-swiss.ts#L207-L218) to see if it's empty, and then reads it. That's once per challenge.

**Two lines that look alike.** NocoDB does this in three places. [Here's one](https://github.com/nocodb/nocodb/blob/f6c61323547f6f8b516d17b961e50b7bd6ffd57f/packages/nocodb/src/services/columns.service.ts#L5674-L5679):

```ts
const parentCol = (await assocModel.getColumns(context))?.find((c) => c.column_name === columnName);
const childCol = (await assocModel.getColumns(context))?.find((c) => c.column_name === refColumnName);
```

`getColumns` asks a cache first. With Redis that's still a round trip. Without it, it's a lookup in the same process, and costs next to nothing.

Each of the eight costs one query. We'd fix them when we're in the file anyway.

## 4. One function vs. one request

So inside a function, people keep the result. Eight in 1,199 repositories says that clearly enough.

But our rule reads one function at a time. Think of a request that goes through a middleware that loads the user, a guard that loads the user to check a role, and a handler that loads the user. Each of the three is fine. You only see it when you follow the request, and no rule that reads one function will.

That's where we'd look now. And you don't need a scanner for it, because the running application knows.

## Rebuilding the Detector

Code Evolution Lab, the scanner I maintain, had two caching rules. On those 51 applications version 1.8.0 made 10,688 findings with them.

One reported a function called twice, if its name was `find`, `query` or `request`. `Array.find()` counts too, and that was 1,618 of them. It also took two different SQL statements for the same call. When we'd taken all of that out, 466 were left, and most of those were `DROP INDEX` in generated migrations. The other rule reported any request in a function called `handle` something, if the word "cache" wasn't near. We read a sample of 40. None was real, and for four we couldn't tell.

Both are gone. The new rule takes their place, but it doesn't run by default. We've taught it the test names and the writes that it had missed. We haven't scored it a third time. With those changes it reports three things in the 52 applications, and you can't call that a score.

## The Fix

**Count the queries of one request.** Node can carry a value along with a request through every `await`. That's `AsyncLocalStorage`, and it makes this short. For PostgreSQL:

```js
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

const requests = new AsyncLocalStorage();
const query = pg.Client.prototype.query;

pg.Client.prototype.query = function (sql, values, ...rest) {
  const seen = requests.getStore();
  const key = JSON.stringify([sql.text ?? sql, sql.values ?? values]);
  if (seen) seen.set(key, (seen.get(key) ?? 0) + 1);
  return query.call(this, sql, values, ...rest);
};

// the first middleware
app.use((req, res, next) => {
  const seen = new Map();
  res.on('finish', () => {
    for (const [sql, n] of seen) if (n > 1) console.warn(`${req.method} ${req.path}: ${n}x ${sql}`);
  });
  requests.run(seen, next);
});
```

It prints a line like `GET /profile: 2x ["SELECT * FROM users WHERE id = $1",[1]]`, whichever functions the queries came from. We tried it with plain `pg` and with Knex. Anything that uses `pg` underneath should work the same way.

Use it on your own machine, and send **one request at a time**. With 15 at once it missed every duplicate that went through a full connection pool, because a query that waits for a connection loses track of its request.

**Then pass the value on.** If the middleware has loaded the user, put it on the request and use it in the handler. If the functions are too far apart for that, keep the promise in a `Map` that lives as long as the request:

```js
const loaded = new AsyncLocalStorage();
app.use((req, res, next) => loaded.run(new Map(), next));

const once = (key, load) => {
  const map = loaded.getStore();
  if (!map) return load(); // a job or a script, not a request
  if (!map.has(key)) map.set(key, load());
  return map.get(key);
};

const getUser = (id) => once(`user:${id}`, () => db.users.findById(id));
```

It stores the promise and not the result, so two calls at the same time also share one query. And delete the key when you change the user, or the rest of the request sees the old one. That's the price of every cache, even one that lives for 50 ms.

Never make that `Map` global. That part of the June article still stands.

## Can You Trust These Numbers?

**The scan and the times are measured. What's real was read by AI agents.** One agent read all 28 findings, and a second one read them without seeing the first labels. They agreed on real or not for 26 (Cohen's kappa 0.85). Both corrections by the second one were right.

**And both of them were wrong once.** They'd called a ninth finding real, a list of secrets that Infisical looks up twice. The second lookup is in a branch for secrets that get a new name. While writing this, we looked at who calls the function, and nobody passes a new name. So it never runs.

**Three of the eight depend on the installation.** Those are NocoDB's, with and without Redis.

## Running This Yourself

The commits, the criteria, every label and the scripts are in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/11-caching). To run the rule on your own code:

```bash
npx code-evolution-lab@latest analyze . --category caching
```

You need 2.0 or later. Most likely it finds nothing. The counter above is the better use of your time.

## Frequently Asked Questions

**How do I find duplicate queries in a Node.js request?**
Count them while the application runs. Wrap the query function of your database client, keep a counter per request in an `AsyncLocalStorage`, and print every query that ran more than once. A static scan only sees duplicates inside one function, and there we found eight in 1,199 repositories.

**Should I memoize small functions like parseInt or new URL?**
No. `new URL` takes 0.2 microseconds, and looking the result up in a `Map` with a JSON key takes 0.15. A cache pays off when the call leaves the process, or when it takes at least a tenth of a millisecond.

**What is request-scoped caching?**
Keeping a result only until the current request is done. The second function that needs it gets the first one's answer, and no other user ever sees it. It doesn't need Redis. A `Map` per request is enough.

**When is it right to run the same query twice?**
When something may have changed. After a write, after waiting for a lock, or when you poll until a job is done. Our rule leaves those out where it can see them, and that's the hard part of it.

## Caveats

**Eight is what one rule found.** It has to see that the call is a query, by the client or by a name like `userRepository`. A read that's hidden in a helper with a name of its own isn't found.

**Only 103 of the 1,199 were chosen because they have a database.** The rest are mostly libraries and tools.

**Queries in a loop aren't in here.** That's the N+1 problem. It's a different rule, and [a much more common one](https://github.com/liangk/empirical-study/tree/main/stories/01-n-plus-1-query).
