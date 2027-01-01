---
title: "My Layout Thrashing Benchmark Never Thrashed"
pubDate: "2027-01-01"
heroImage: "../../assets/dom-layout-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "In May I said layout thrashing is 2.3x slower. Measured right, it's 74x at 1,000 elements. We read 82 loops that could do it, and 5 are worth fixing."
excerpt: "The most famous DOM mistake got the most boring number in my study: 2.3 times slower. It should have made me suspicious. The benchmark wrote the same width back on every pass, so the browser had nothing to do. Done right, the same loop is 74 times slower. And in real projects it hardly ever matters."
lastmod: "2027-01-01"
canonical_url: "https://stackinsight.dev/blog/dom-layout-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - layout thrashing
  - forced reflow
  - forced synchronous layout
  - offsetHeight performance
  - getBoundingClientRect performance
  - innerHTML in loop
  - insertAdjacentHTML vs innerHTML
  - appendChild vs documentfragment
  - layoutcount playwright
  - truncate text in the middle javascript

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "Chromium, Playwright"
schema_time_required: "PT10M"

# Taxonomy
categories:
  - "Frontend Performance"
  - "Software Engineering Research"
  - "Web Development"
tags:
  - dom
  - layout-thrashing
  - reflow
  - javascript
  - chromium
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "dom-manipulation-empirical-study"
  - "bundle-size-detection-story"
  - "loops-detection-story"
series: "Detector Application Reports"
series_order: 10
---

# My Layout Thrashing Benchmark Never Thrashed

In May I measured [layout thrashing](/blog/dom-manipulation-empirical-study), the best-known mistake you can make with the DOM, and told you it's 2.3 times slower than doing it right. We've measured it again. At 1,000 elements it's **74 times** slower, and at 5,000 it's 500 times.

The old benchmark had a bug. It wrote the same width back on every pass, so the browser had nothing to work out. However many passes it made, it did one layout.

So it's far worse than I told you. It's also far rarer. We went back to the 2,789 findings of that study, and then read every loop in 147 repositories that could thrash. There are 82. Five are worth changing.

---

## The Pattern

Layout thrashing is reading a size and changing a size in turn, so that the browser has to work out the layout again for every read. It looks like this:

```js
for (const el of items) {
  el.style.height = el.offsetHeight + 10 + 'px';
}
```

A browser is lazy, in a good way. When you change a height, it only takes a note. It works out where everything goes later, once, when it draws the page. But `offsetHeight` asks for a number that has to be right. If there's a note, the browser has to stop and do the layout now.

Here every pass leaves a note, and the next pass asks. A thousand elements, a thousand layouts.

## What I Measured in May

This was my benchmark:

```js
for (let i = 0; i < n; i++) {
  el.style.width = (el.offsetWidth + 0.001) + 'px';
}
```

`offsetWidth` is a whole number. Say the box is 100 pixels wide. The first pass writes `100.001px`. The second one reads 100 again, and writes `100.001px` again. Nothing has changed, so there's no note, and no layout.

I wrote it that way so that the box wouldn't grow. I didn't check what the browser did. It keeps count, so I could have.

This time we counted, in Chromium 159:

| | 100 elements | 1,000 | 5,000 | Layouts at 1,000 |
|---|---:|---:|---:|---:|
| My benchmark from May | 0.1 ms | 0.4 ms | 1.8 ms | 1 |
| Read a height, write a height, in turn | 2.9 ms | **214 ms** | **7,398 ms** | 1,000 |
| All reads first, then all writes | 0.4 ms | 2.9 ms | 14.7 ms | 1 |
| Append a row, read `scrollHeight` | 2.0 ms | 118 ms | 4,555 ms | 1,000 |
| Only read, 1,000 times | 0 ms | 0.3 ms | 1.4 ms | 0 |

It grows with the square, because each layout is about all the elements. And look at the first column. At 100 elements you'd save 2.5 ms.

The last row matters too. Reading costs nothing if nobody has changed anything.

## Re-running Study 08

We scanned the same repositories at the commits of May, and got the same findings in all of them. (I wrote 275 repositories. 73 of my 300 were never found, and in seven the scanner crashed half way. So 220 were scanned to the end.)

My article said that the scanner reports a read "after a style write inside a loop body". It doesn't. It reports any read, and never looks for the write.

| What the 859 "forced layout" findings are | |
|---|---:|
| Tests, examples, vendored code | 313 |
| Only read, and write nothing | 481 |
| Don't run once per pass | 4 |
| Have a read and a write in the loop | 61 |

And it's blind to the most common way to write the loop. It stops looking at the first function it meets, so nothing inside `items.forEach((el) => { ... })` was ever reported. That's how I'd written the example in the article.

## When Is a Loop Worth Changing?

We wrote this down before we read any code. All four have to hold:

1. **It runs on a page**, on elements that are attached to it. Not a canvas, not a copy in memory.
2. **The browser repeats the work.** Something in the loop reads the layout after something in it has changed the layout.
3. **The number of passes can grow** past 100 or so. If it runs on every scroll event, 20 is enough.
4. **The fix keeps the behaviour.**

## What We Found

Of the 82 loops with a read and a write, in 147 repositories:

| | |
|---|---:|
| Few passes | 58 |
| **Worth changing** | **5** |
| All reads come before the first write, or the write doesn't change a layout | 6 |
| Repeats, but costs next to nothing | 6 |
| Not on the page | 3 |
| Tests and tools | 4 |

One `innerHTML +=` came on top of that, on a copy that isn't on the page.

## 1. Ten buttons vs. a thousand rows

58 of the 82 are toolbars, tabs, the columns of a table, the labels of an axis. They thrash. Nobody will ever notice, because there are eight of them.

And the lists that do get long are mostly taken care of. Tables and editors in this set draw only the rows you can see. So you get 20 to 60 rows on the page, however many there are in the data.

That's why we can't give you a rule for this. The code of a loop over ten buttons and of a loop over ten thousand rows is the same. You have to know your page.

The best one that we found is in pdf.js, the PDF viewer in Firefox. When you drag the pages you've selected in the sidebar, [each one gets a placeholder](https://github.com/mozilla/pdf.js/blob/3b8f55603d3ed60e6a13f35416662ee9cf5d4812/web/pdf_thumbnail_viewer.js#L697-L705):

```js
for (const selected of this.#selectedPages) {
  // ...
  placeholder.style.height = getComputedStyle(imageContainer).height;
  imageContainer.after(placeholder);
```

Read a height, insert something, read the next height. With a few pages it's fine. You can select all pages of a document, though, and some have a thousand. A small copy of this loop takes 257 ms for 1,000 pages, and 13 ms if it reads all the heights first.

## 2. Once vs. on every scroll event

Small loops count when they run all the time. Highcharts Grid [measures each visible row](https://github.com/highcharts/highcharts/blob/2e55dd24492d838d26f253e751afd963209a8dc4/ts/Grid/Core/Table/Actions/RowsVirtualizer.ts#L811-L842) right after it has set the height of the one before, while you scroll. Tabulator [inserts new rows one by one](https://github.com/olifolkerd/tabulator/blob/fe38eb7fa32467d553ca18d167570e917c273210/src/js/core/rendering/renderers/VirtualDomVertical.js#L400-L421) and measures each.

| Copy of the loop | Before | After |
|---|---:|---:|
| Highcharts Grid, 60 rows | 1.8 ms | 0.8 ms |
| Tabulator, 90 rows | 3.4 ms | 1.1 ms |

We count these two as real, because you have 16 ms for a frame and they take one to three of them. But it's close. If someone told us it isn't worth a pull request, we wouldn't argue.

Tabulator also shows that they know. When the same file draws the table for the first time, it inserts all the rows and measures them afterwards.

## 3. One letter at a time vs. half of what's left

CSS can shorten a text at the end. It can't do it in the middle, so Trigger.dev [does it in JavaScript](https://github.com/triggerdotdev/trigger.dev/blob/8c56d85f9039901d65e7ed053ae30cafb7f40620/apps/webapp/app/components/primitives/MiddleTruncate.tsx#L66):

```ts
while (startChars + endChars < text.length) {
  measure.textContent = testStart + ellipsis + testEnd;
  if (measure.offsetWidth > targetWidth) break;
  startChars++;
  // ... and the same for the end
}
```

It adds a letter, measures, adds a letter, measures. Reading first and writing later won't help, because each step needs the answer to the last one. But you can take fewer steps. Try half of the letters. If that fits, try three quarters. A name of 80 letters needs about six measurements and not 44.

For 100 labels that's 4,400 layouts against 600, and 48 ms against 6. All five loops were still there at the end of December.

## 4. The warning vs. the code

In May I wrote: never use `innerHTML +=` in a loop, ever, for any reason. The cost is real. 1,000 elements take 256 ms, against 3 ms when you set `innerHTML` once.

My scanner had found "innerHTML in a loop" 127 times. This time we looked at what's in those lines. 90 are in tests, examples and vendored files. **Of the other 37, none adds to `innerHTML`.** They set it, mostly on an element that was made on the same pass, and that's fine. Three of the 127 do add to it, in demo pages.

So we wrote a rule that finds the real thing, in `forEach` too, and ran it on 1,204 repositories. It found two. One builds [the rows of an on-screen keyboard](https://github.com/GitSquared/edex-ui/blob/04a00c4079908788b371c6ecdefff96d0d9950f8/src/classes/keyboard.class.js#L62), and a keyboard doesn't have many rows.

You can stop looking for this one.

## Rebuilding the Detector

Code Evolution Lab, the scanner I maintain, had three DOM rules in version 1.8.0. One reported `appendChild` in a loop, although my own benchmark had shown that it costs nothing extra. It even reported the loop that fills a `DocumentFragment`, which was its own advice. One reported `innerHTML` when a variable was called `data` or `value`, as a security problem. We read 28 of those, and two were real. The third reported `document.write`, and both of its findings were fine.

All three are gone. In their place is the rule for `innerHTML +=`. We'd set the bar before scoring: at least half of its findings real. With zero of two it doesn't run by default.

There's no rule for layout thrashing. We could have written one that finds these loops. It would have been wrong 15 times out of 16.

## The Fix

**Count, don't guess.** Chromium tells you how many layouts it has done. In a Playwright test:

```js
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const layouts = async () =>
  (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;

const before = await layouts();
await page.getByRole('button', { name: 'Select all' }).click();
console.log(await layouts() - before);
```

One or two is normal. If it's about as many as there are rows, you've found it. By hand, record the click in the Performance panel of DevTools and look for a long row of Layout entries inside one task.

Do it with as much data as your largest customer has. With ten rows everything looks fine.

**Then read first and write after:**

```js
const heights = items.map((el) => el.offsetHeight);
items.forEach((el, i) => {
  el.style.height = heights[i] + 10 + 'px';
});
```

If you insert things and have to measure them, insert all of them and then measure all of them.

**If each step needs the last answer, take fewer steps.** Fitting a text, a font size or a number of items into a box is a search, so halve it.

**And leave these alone:**

| | 1,000 elements |
|---|---:|
| `appendChild` in a loop | 4.8 ms |
| The same with a `DocumentFragment` | 3.0 ms |
| `getElementById` on every pass | 0.4 ms |
| Set five styles on each element | 11.0 ms |
| Add one class with the same five | 5.2 ms |

Which one of the first two is ahead changes from run to run. A class is about twice as fast as five styles here, not three times as I wrote in May. My clock had stopped before the browser did the work.

## Can You Trust These Numbers?

**The times are measured. The rest was read by AI agents.** One agent read the 82 loops and decided which are worth changing. A second one read 31 of them and the two `innerHTML` findings, without seeing the first labels. They agreed on real or not for 29 of 33 (Cohen's kappa 0.53). That's not great. Most of the disagreement was about how many passes there can be. Those four were settled from the code, or by measuring.

**The four "before and after" times are from small copies**, with made-up content. We didn't change pdf.js and measure it.

**It's one browser**, Chromium 159, without a window, on a server. We haven't measured Firefox or Safari. The number of layouts doesn't depend on the machine, but the milliseconds do.

## Running This Yourself

The commits, the criteria, every label and the scripts are in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/10-dom-manipulation). `runtime/patterns.js` has the benchmark, so you can check it this time.

To run the rule for `innerHTML +=` on your own code:

```bash
npx code-evolution-lab@latest analyze . --category dom
```

You need 2.0 or later. Expect it to find nothing.

## Frequently Asked Questions

**What is layout thrashing?**
Code that reads a size such as `offsetHeight` and changes the layout in turn, so that the browser has to compute the layout for every read. In Chromium 1,000 elements take 214 ms this way, and 2.9 ms when all reads come first.

**Does reading offsetHeight cause a reflow?**
Only if something has changed since the last layout. We read it 1,000 times with nothing changed, and that took 0.3 ms and caused no layout. The same read after a write forces one.

**Is appendChild in a loop slow?**
No. The browser computes the layout once, after your loop. In our measurements 1,000 `appendChild` calls and a `DocumentFragment` both took 3 to 5 ms. It only gets slow if you measure something after each one.

**Is innerHTML += really that bad?**
Yes, on long lists. It turns everything into text and parses it again on each pass, so 1,000 elements take 256 ms and 5,000 take 7 seconds. `insertAdjacentHTML('beforeend', html)` does the same without touching what's there, in 3.4 ms for 1,000.

## Caveats

**We read loops, not components.** If React or Vue draws a list and every item measures itself in an effect, there's no loop in the code, and we didn't see it. That may be where layout thrashing lives today.

**A read in one function and a write in another** that take turns are missed too, if one calls the other from a loop.

**These repositories were chosen because they do a lot with the DOM.** Charts, editors, tables. In an ordinary application there's less of this, not more.
