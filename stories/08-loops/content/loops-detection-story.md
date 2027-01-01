---
title: "The Slow Loops We Found Don't Look Like Loops"
pubDate: "2027-01-01"
heroImage: "../../assets/loops-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "We checked 365 loops from 71 JavaScript repositories. 23 were worth fixing, and most of them hide in find(), filter() or reduce(). See how to spot yours."
excerpt: "In February I told you to hunt for nested loops and replace them with a Map. We've now read 365 loops in real projects. 23 are worth fixing, and only two of those are nested for loops. Most of the others hide in places my scanner wasn't looking."
lastmod: "2027-01-01"
canonical_url: "https://stackinsight.dev/blog/loops-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - array find inside loop
  - javascript nested loop performance
  - map vs find performance
  - reduce spread performance
  - o(n^2) javascript
  - await in loop
  - promise.all vs await in loop
  - no-await-in-loop
  - array includes in loop
  - javascript group by map

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "Node.js"
schema_time_required: "PT11M"

# Taxonomy
categories:
  - "Software Performance"
  - "Software Engineering Research"
  - "Web Development"
tags:
  - loops
  - performance
  - javascript
  - typescript
  - nodejs
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "loop-performance-empirical-study"
  - "redos-detection-story"
  - "n-plus-1-query-detection-story"
series: "Detector Application Reports"
series_order: 8
---

# The Slow Loops We Found Don't Look Like Loops

In February I told you to [find your nested loops](/blog/loop-performance-empirical-study) and replace them with a `Map` immediately. We've now read 365 loops, sampled from 71 JavaScript repositories, to see which ones are worth fixing. 23 are. Two of those are nested `for` loops.

Fifteen are a `find()`, a `filter()`, an `includes()` or a `reduce()` that copies. There's a second loop in each of them, but it's inside a method call, and the scanner I used in February wasn't looking for those.

It did notice `Promise.all`, though. It reported the fix I recommended as a problem.

---

## The Pattern

A loop is worth fixing when it repeats work for every item and the number of items can grow. Here's one our new rules found in Activepieces, an automation tool with its own data tables:

```ts
records.map((record) => {
    record.cells = cells.filter((cell) => cell.recordId === record.id)
})
```

[It's one line](https://github.com/activepieces/activepieces/blob/f63b3ebab57b55ec54e97a5fa42595b638036af3/packages/server/api/src/app/tables/record/record.service.ts#L111), and it reads well. But `filter` walks every cell in the table, and it does that once for every record. A table can hold [10,000 records by default](https://github.com/activepieces/activepieces/blob/f63b3ebab57b55ec54e97a5fa42595b638036af3/packages/server/api/src/app/helper/system/system.ts#L57). With 10 fields, that's 100,000 cells walked 10,000 times: a billion comparisons.

We timed that line on made-up rows, 10 fields each:

| Records | As written | Cells grouped first |
|---:|---:|---:|
| 100 | 0.8 ms | 0.06 ms |
| 1,000 | 36 ms | 0.2 ms |
| 10,000 | **4,450 ms** | 3.2 ms |

For those 4.5 seconds [the server answers nobody else](/blog/blocking-io-detection-story). The project has since fixed it, by grouping the cells in a `Map` before the loop.

We ran my February scanner on that file too. It reports four things in it, and this line isn't one of them. Two are rated `high`: an `await` for each batch of rows, inside a database transaction, where waiting is the point.

It was wrong in both directions. So we went back to what it had found the first time.

## Re-running Study 04

We went back to the 20 JavaScript repositories at the commits I'd scanned, and got the same 2,238 findings. Then we sorted them.

1,395 of them (62%) are in tests, examples, docs or scripts. And 704 (31%) don't run once per pass of the loop. Most of those are an `await` inside a function that's only defined in the loop, or inside an array callback, where the calls don't wait for each other. `Promise.all(ids.map(async ...))` is exactly that.

The nested loops were worse. The detector wanted two loops *around* the loop, so it only reported loops three levels deep. It can't see the two-level loop from my own benchmark, the one with the 64× speedup. I'd measured one thing and counted another.

Those 20 repositories are also libraries and build tools. They don't handle many rows or requests. So we added 51 applications that use a database, among them n8n, Kibana, Cal.com and Rocket.Chat, and started reading.

## When Is a Loop Worth Fixing?

A loop counts as worth fixing only if three things hold. We wrote them down before reading any.

1. **The work repeats, and it doesn't have to.** Visiting every pair because you need every pair is fine.
2. **The number of items can grow**, past 100 or so. Rows, files, messages. Not the columns of a form.
3. **The fix keeps the behaviour.** Same output, same order, same errors.

Then we collected the places where a loop might repeat work, plus whatever else my scanner reports, and drew a random sample of each kind: 300 from the applications and 65 from the February repositories.

## What We Found

| In a loop | Places in the 51 applications | Read | Worth fixing |
|---|---:|---:|---:|
| `find`, `filter`, `some`, ... over another list | 5,965 | 75 | **9** |
| The result copied in a `reduce` | 1,895 | 35 | **4** |
| `await` | 17,084 | 75 | **5** |
| `includes`, `indexOf` over another list | 6,720 | 60 | **2** |
| A nested `for` over another list | 1,064 | 65 | **2** |
| `JSON.parse` or `new RegExp`, same input each time | 65 | 25 | **1** |
| Anything else my scanner reports | 17,997 | 30 | 0 |
| **All** | | **365** | **23** |

Nested `for` loops are rare in applications, and most of the ones we read are fine. Leave out the awaits, scale the rest by how common each kind is, and nested `for` loops come to about 4% of the slow ones in the applications. That's a rough figure from small counts, but it isn't close.

What about the other 342? In 179, one side stays small: a fixed list, or things somebody adds by hand. In 67 the work is needed. 43 are in tests or tools, 27 cost next to nothing, 13 depend on the order, and 13 don't run once per pass.

Size is the big one. And you can't see it in the code.

## 1. Ten items vs. ten thousand

These are my February benchmark's own numbers, for a nested loop against a `Map`, with the time to build the `Map` included:

| Items on each side | Nested loop | `Map` | |
|---:|---:|---:|---|
| 10 | 0.011 ms | 0.032 ms | `Map` is 3 times slower |
| 100 | 0.029 ms | 0.036 ms | About the same |
| 1,000 | 1.0 ms | 0.14 ms | 7× faster |
| 10,000 | 62 ms | 0.95 ms | 65× faster |
| 100,000 | 6,708 ms | 9.2 ms | 727× faster |

I published the 10,000 row. The first two matter just as much, because about half of the loops we read live there. A `find()` over a dozen roles is the right code. Turning it into a `Map` makes it longer and no faster.

"Refactor to Map immediately" was bad advice. Ask how long the list gets first.

## 2. A copy you meant vs. a copy every time

This one is from Kibana. It turns a list of index buckets into an object you can look things up in:

```ts
flattenedBuckets.reduce((acc, { pattern, indexName, ...remaining }) => ({
  ...acc,
  [`${pattern}${indexName}`]: { pattern, indexName, ...remaining },
}), {});
```

The [`...acc`](https://github.com/elastic/kibana/blob/9e28b5cff3c1126d3fc672ec4e7b78d22493d49b/x-pack/solutions/security/packages/ecs-data-quality-dashboard/impl/data_quality_panel/data_quality_details/storage_details/storage_treemap/utils/get_path_to_flattened_bucket_map.ts#L15) copies everything built so far, for every bucket. (We left out the type annotations.)

| Buckets | As written | Assigning to `acc` |
|---:|---:|---:|
| 100 | 0.18 ms | 0.03 ms |
| 1,000 | 98 ms | 0.18 ms |
| 10,000 | 12,200 ms | 2.6 ms |

Twelve seconds is the longest we saw. And the point of this code is to make lookups fast.

People write it this way to avoid mutating things. That's a good habit, but here the object was made on the last line of the same expression, and nobody else has seen it. You can change it as much as you like.

## 3. A search for every row vs. one search

AFFiNE's page history draws a list of versions, and marks how far each one is from the selected one:

```tsx
{historyList.map((_item, i) => {
  const historyIndex = historyList.findIndex(h => h.timestamp === ts);
  const distance = i - historyIndex;
  // ...
```

[Nothing in that `findIndex`](https://github.com/toeverything/AFFiNE/blob/42f2d2b337a657963e5a0ea5225a4eb7f04942bd/packages/frontend/core/src/components/affine/page-history-modal/history-modal.tsx#L154) depends on the row. Every row does the same search and gets the same answer. The fix is to move the line up, above the `map`.

At 1,000 versions it costs 2.8 ms per render. Nobody will file a bug about that. But it's a fix with no downside, and easy to miss in review, because each piece of it looks reasonable. Kibana's copy and this one were both still on the default branch on 31 December.

The next pattern is the opposite. It looks wrong, and it usually isn't.

## 4. Waiting by mistake vs. waiting on purpose

`await` in a loop is the most common thing my scanner reported: 22,085 times in the 51 applications, always as `high`. We read 75 of them, and five should change.

25 loop over a handful of items. 17 are in tests, scripts or migrations. 12 need the previous answer, like the cursor for the next page. Three cost next to nothing or never wait. And 13 depend on the order, in ways that aren't obvious.

In February I gave you a rule for this: if you can shuffle the input and the code still works, run it in parallel. It isn't enough. Take this:

```ts
for (const row of rows) {
  await save(row); // fails on the third row
}
```

Shuffle the rows and it still works. But when the third save fails, the loop stops, and the other rows are never written. With `Promise.all`, all of them have already been sent. Seven of the 13 are like that. Four more run inside a database transaction, which has one connection, so there's nothing to gain.

Of the five that should change, one is [a query per item](/blog/n-plus-1-query-detection-story) and needs a single query instead. The other four are independent, but they need a limit on how many run at once. None of the five is a plain `Promise.all`.

## Rebuilding the Detector

Code Evolution Lab, the scanner I maintain, had rules that came from the February detector. On the 51 applications, version 1.8.0 makes 37,230 loop findings, 23,869 of them `high`. About 4% are worth fixing. It reports none of the copies and none of the `includes()`.

We replaced them with two rules, one for a list searched for every item and one for a result copied for every item. They only report when the file shows that the lists grow, such as rows from a query, files on disk or the lines of a text. We tuned them on 26 of the applications and the February repositories. The other 25 we kept apart, to score once.

| On the 25 applications kept apart | 1.8.0 | New rules |
|---|---:|---:|
| Findings | 24,202 | **51** |
| Worth fixing | about 4%, as in all 51 | **24 (47%)** |

Before we ran the score, we'd written down what would turn the rules on by default: at least half of the findings real. 47% isn't half. So they're off, and so are the old ones. You have to ask for them.

They also miss a lot. Of the 18 slow loops of this kind that we found by reading, they report two. In most of the others the list arrives as a parameter or a prop, and nothing in the file says how long it is.

We can't fix that with a better rule. Whether `items` holds ten things or ten thousand isn't written in the code. But you probably know.

## The Fix

**Search your code for the method calls, then ask how long the list gets.** Look for `find`, `filter`, `some`, `includes` and `indexOf` inside a loop or a `map`, and for `...acc` or `acc.concat` inside a `reduce`. If both sides can pass 1,000, change it. Under 100, leave it alone.

For one match per item, build a `Map` first:

```ts
// Before: walks users for every order
orders.map((o) => users.find((u) => u.id === o.userId));

// After
const userById = new Map(users.map((u) => [u.id, u]));
orders.map((o) => userById.get(o.userId));
```

If two users could share a key, watch out: `find` returns the first one, and this `Map` keeps the last.

For several matches per item, group them. This is the Activepieces fix, in Node.js 21 or later:

```ts
const cellsByRecord = Map.groupBy(cells, (c) => c.recordId);
for (const record of records) {
  record.cells = cellsByRecord.get(record.id) ?? [];
}
```

For a membership check, use a `Set`. For a `reduce`, change the accumulator you started with:

```ts
rows.reduce((acc, row) => {
  acc[row.id] = row;
  return acc;
}, {});
```

And for an `await`, look for one call that takes all the ids. If there isn't one, run them together with a limit, but only if a failure halfway doesn't matter.

## Can You Trust These Numbers?

**The labelling was AI-assisted, like the earlier reports in this series.** An AI agent read each place against the written criteria. Two others then read 133 of the 365 again without seeing the first labels, including everything the first had called worth fixing. They agreed on 126 (Cohen's kappa 0.83).

For the new rules' 51 findings, a second blind reader took all of them. The first reading had 28 worth fixing and the second 24. They agreed on 43 (kappa 0.69), and the rest were settled from the code. The result is 24, and three are close calls. Whichever way those go, it stays under half.

**"Small" is a judgement.** We counted lists that people add to by hand as small, such as table columns, form fields and workflow steps. If every one of those could grow, up to 92 of the 365 would be worth fixing.

**The timings are from minimal copies on made-up data.** We ran 15 of the 23 that way. Every fix gave the same output and was at least 2.9 times faster at 1,000 items.

## Running This Yourself

The commits, the criteria, every label and the scripts are in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/08-loops). To run the rules on your own code:

```bash
npx code-evolution-lab@latest analyze . --category loop
```

You need 2.0 or later. Expect about half of what it reports to need no change. To see every `await`, regex and nested loop as well, use `--experimental`.

## Frequently Asked Questions

**Is `Array.find()` inside a loop slow?**
Only when both lists are long. At 100 items on each side it's as fast as a `Map`. At 10,000 the search takes about 60 ms and the `Map` about 1 ms, and the gap keeps growing. If one of the lists is a short, fixed one, leave it.

**When is a `Map` faster than `find()`?**
From somewhere above 100 items, if you look up every item of another list. In my February benchmark a `Map` was 3 times slower at 10 items, about even at 100, 7 times faster at 1,000 and 65 times faster at 10,000. That includes building it.

**Why is the spread operator slow in `reduce()`?**
`{ ...acc, [key]: value }` copies everything collected so far on every step. With 1,000 items that's about half a million copied properties. Assigning to `acc` and returning it gives the same result in one pass.

**Should I replace every `await` in a loop with `Promise.all`?**
No. Of 75 we read, five should change. Keep the loop if each step needs the last one, if it runs in a transaction, or if it should stop at the first failure. If the calls really are independent, run them with a limit, so a long list doesn't exhaust your connections.

## Caveats

**23 is a small number.** It tells you where to look. It doesn't give you exact rates.

**One file weighs a lot.** Lightdash copies a project with a search per chart, per tile and per tab, and that single file has 14 of the new rules' 51 findings. Without it, the score is 14 of 37.

**JavaScript and TypeScript only.** The February article also had a Python half. We haven't re-checked it.

**One corpus.** These are popular open-source projects. Yours may have longer lists.
