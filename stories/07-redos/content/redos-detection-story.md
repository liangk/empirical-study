---
title: "My ReDoS Scanner Was Counting Pipe Characters"
pubDate: "2027-01-01"
heroImage: "../../assets/redos-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "We tested all 127,588 regexes in 313 JavaScript repositories for ReDoS. About 5% hang, and my old scanner missed most of them. See which patterns to fix."
excerpt: "In May I reported 9,528 potential ReDoS patterns. My detector was flagging any group with a pipe in it. So we ran every regex in the same repositories, and found out which ones hang, and that four of the six safe versions I recommended hang too."
lastmod: "2027-01-01"
canonical_url: "https://stackinsight.dev/blog/redos-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - redos
  - regex denial of service
  - catastrophic backtracking javascript
  - regex nested quantifier
  - exponential vs polynomial backtracking
  - node.js regex blocks event loop
  - redos false positives
  - how to fix redos
  - trimEnd vs regex
  - regex performance javascript

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "Node.js"
schema_time_required: "PT12M"

# Taxonomy
categories:
  - "Software Performance"
  - "Software Engineering Research"
  - "Security"
tags:
  - redos
  - regex
  - performance
  - security
  - nodejs
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "redos-empirical-study"
  - "blocking-io-detection-story"
  - "memory-leaks-detection-story"
series: "Detector Application Reports"
series_order: 7
---

# My ReDoS Scanner Was Counting Pipe Characters

ReDoS is a regex that takes seconds, or years, to say no to the wrong input. In May I scanned popular JavaScript repositories for it and reported 9,528 potential cases. We've now gone back to the same commits and run every regex in them, all 127,588. About 5% can be made to hang.

My scanner wasn't finding those. It was flagging any group with a `|` in it. Of the regexes it points at in product code, 7.8% hang. Pick regexes at random and you get 5.1%.

And of the six safe versions I recommended in that article, four hang as well.

---

## The Pattern

A regex hangs when there are many ways to read the same text and none of them works. JavaScript's engine tries them one by one before it gives up. Here's the textbook case:

```js
/(a+)+$/.test('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
```

Four `a`s can be one group of four, two groups of two, a three and a one, and so on. Each extra `a` doubles the number of ways. The `!` makes every one of them fail, so the engine has to try them all.

Node.js runs your JavaScript on one thread, and a regex can't be interrupted from that thread. While it's working, the server answers nobody.

## 1. A pipe vs. a loop

We ran the May detector, unchanged, on patterns where we know the answer.

| Regex | Hangs | Reported |
|---|---|---|
| `/^(view\|edit)?$/` | No | **Yes** |
| `/^(a\|b)$/` | No | **Yes** |
| `/(a\|a)*$/` | Yes | Yes |
| `/(a+)+$/` | Yes | **No** |
| `/((a+)+)+$/` | Yes | **No** |
| `/(a{1,100})*b/` | Yes | **No** |

It reports a choice between two words and stays quiet about the textbook case. The checks for nested quantifiers were in the code, but they compared a number with a name, so they could never be true. That left one check that fired, "a group with alternatives", and it made up 9,516 of the 9,528 findings.

The article did have a warning sign. I'd also tested every finding with a long input, and got 0 timeouts out of 9,528. I called that the most important finding and explained it. The real explanation is that the test compiled the name of the check. It ran `/overlapping_alternatives/` 9,516 times.

A zero that clean deserved a control: one regex we knew would hang. This time we had one, and it paid off on the first day. A mistake in our new test made all 4,132 runs end in an error, which would have read as "nothing hangs".

So how many do?

## What We Found

We collected every regex in the 313 repositories (the 329 I published included 16 repeats). For each one, [recheck](https://www.npmjs.com/package/recheck) looked for a text that attacks it. Then we ran that text in V8, the engine inside Node. A regex counts as hanging if it takes over one second on 100,000 characters or fewer. That's about the size of the largest JSON body Express accepts by default.

| | All | Product code |
|---|---:|---:|
| Regexes | 127,588 | 37,819 |
| **Hang** | **6,414 (5.0%)** | **1,930 (5.1%)** |
| Repositories with one | 167 | 135 |

Product code leaves out tests, examples, docs, scripts, vendored code and bundles. There, my May detector finds 305 of the 1,930. It misses 84%.

Code Evolution Lab, the scanner I maintain, did better on precision and worse on coverage. In 1.7.0, 35% of what its general rule reported in product code hangs, and it found 94 of the 1,930. Its `critical` findings were the worst of the lot, at 27%.

One regex in twenty sounds bad. But they're not all the same kind of slow.

## 2. Doubling vs. squaring

There are two ways to hang. We timed one of each.

| Exponential: `/(a\|a)*$/` | Time | Polynomial: `/\s+$/` | Time |
|---|---:|---|---:|
| 20 characters | 0.09 s | 10,000 characters | 0.03 s |
| 24 characters | 1.4 s | 50,000 characters | 0.8 s |
| 28 characters | over 20 s | 100,000 characters | 3.3 s |

The first doubles with every character. A username field is long enough to stop a server. The second grows with the square of the length: ten times the text, a hundred times the work. It needs a very long run of spaces in the middle of a string, and most inputs can't be that long.

In product code the second kind is nearly everything:

| Hangs on | Regexes |
|---|---:|
| 100 characters or fewer | 20 |
| 1,000 or fewer | 70 |
| 16,384 or fewer, Node's default header limit | 271 |
| 100,000 or fewer | 1,930 |

Only 24 of the 1,930 are exponential. 1,659 need more than 16,384 characters, and many of those look as harmless as `/\s+$/`. You've probably written that one. I had recommended something very like it.

## 3. My safe version vs. the same attack

In May I paired each slow regex with a safe one and timed both. In three of the six pairs, I'd timed the safe one on a different input. The email validator faced its attack string, and its replacement got `test@example.com`. So this time every safe version gets the text that attacks its twin.

| My safe version | 10,000 characters | 100,000 characters | Accepts the same strings |
|---|---:|---:|---|
| `/a*$/` for `/(a*)*$/` | 34 ms | **3.4 s** | Yes |
| `/a*$/` for `/(a\|a)*$/` | 33 ms | **3.4 s** | Yes |
| `/a+b/` for `/(a{1,100})*b/` | 34 ms | **3.5 s** | **No** |
| `/a+$/` for `/((a+)+)+$/` | 33 ms | **3.7 s** | Yes |
| The email validator | 0 ms | 0.1 ms | **No** |
| `/^token+end$/` for `/^(token\|token)+end$/` | 0 ms | 0 ms | **No** |

Four of the six hang at 100,000 characters. They're far better than what they replaced, because they went from exponential to quadratic. But I wrote that they were linear, and they aren't. With no `^` in front, the engine starts again from every position, and each start runs to the end before it fails. (For the third pair I'd offered `/a{1,100}b/` as well. That one is fast, and it doesn't match the same strings either.)

The last column is worse. `/^token+end$/` doesn't repeat the word, it repeats the `n`. It rejects `tokentokenend`, which the original accepts, and accepts `tokennnend`, which the original rejects. Its perfect time came from an input it doesn't even match.

A slow regex shows up in a profiler. A regex that quietly started accepting something else shows up in a bug report, months later. That's the risk in every ReDoS fix, and it nearly caught us.

## 4. A fix that looked right vs. one that is

We wanted the scanner to suggest a rewrite. It makes small edits to the regex, dozens of them, and keeps one that's fast and matches the same. To check "matches the same", we compared old and new on generated texts. One run covered 22 million, with no difference anywhere.

Then we tried it on my own May example. For `/(a{1,100})*b/` it suggested `/(a{1,100})?b/`.

That's wrong. The two agree up to 100 `a`s and part ways at 101, because the original can start a second group and the new one can't. None of the 22 million texts had a run that long. The generator and the check drew their texts from the same place, so they were blind to the same thing.

More texts wouldn't have fixed it. So now the scanner proves it instead. It turns both regexes into state machines and walks them side by side until every pair of states has been visited. If they never disagree, they accept the same strings, at any length. On that bad pair it finds the difference immediately.

What a group captures can't be proved this way, so that part is still tested on thousands of texts. And if nothing passes, you get a note and no code.

## Rebuilding the Detector

The rules now ask the question I should have asked in May: does this hang? They parse the regex, look for two ways to read the same text, build that text, and count the steps a small matcher takes on it. They never run the regex, so a scan can't hang on what it's scanning.

We ran both versions over the 18,081 files that contain a regex.

| `redos/dangerous-pattern` | 1.7.0 | Rebuilt |
|---|---:|---:|
| Findings | 1,126 | **127** |
| Of those, hang | 395 (35%) | **125 (98%)** |
| Exponential ones found in product code | 9 of 24 | **23 of 24** |
| Hang on 1,000 characters or fewer, found | 18 of 70 | **62 of 70** |

It leaves out the `/\s+$/` kind on purpose. There are over a thousand of them, and in most places nobody can send enough spaces. The exception is a regex applied to request data, such as `req.body`. There, a second rule reports the slow ones too. That rule went from 1,255 findings to 6, because it used to report safe regexes as well.

Of all 133 findings, 59 come with a rewrite and 74 with a note. The 59 are 41 different rewrites. For 37 the proof went through, and the other 4 use features it can't handle. None gave a different answer on 10 million new texts, and none took a second at 2,000 characters when `recheck` attacked it.

## The Fix

**For the exponential kind, leave one way to read the text.** These are the scanner's own suggestions, and both are proved to accept the same strings:

```js
// A loop inside a loop: drop the inner one
/^(?:\w+\s?)*$/      →  /^(?:\w\s?)*$/

// Two alternatives that match the same thing: drop one
/^(token|token)+end$/  →  /^(token)+end$/
```

A length limit isn't much help here, because 24 characters are enough.

**For the polynomial kind, limit the length or skip the regex.** To trim trailing whitespace, use the method that does it. On 100,000 spaces followed by a letter:

```js
text.replace(/\s+$/, '')   // 3.3 s
text.trimEnd()             // 0.06 ms
```

If you're checking a whole string, anchor both ends. `/\s+$/` takes over 3 seconds on that text, and `/^\s+$/` takes 0.1 ms, because there's only one place to start. They don't mean the same thing, so only do it when you want the whole string.

Otherwise, check the length first:

```js
if (input.length > 1000) return false;
```

**Then test the fix on the attack, and on what should still match.** Those are the two things I skipped in May.

## Can You Trust These Numbers?

**"Hangs" isn't "vulnerable".** A regex that only reads your own config file can hang and hurt nobody but you. We planned to label which of the 1,930 an attacker can reach, and we dropped it. That kind of reading was done by an AI assistant, and its safety rules stop it from tracing how to attack named projects. So we don't know how many are real vulnerabilities, and nothing here should be read as a count of them.

**That's also why no project is named.** A regex that hangs might be a hole somebody can use. The counts are public and the list isn't.

**The second line was drawn on one machine.** A regex just under a second here may be over it on yours. 100 distinct ones missed by less than 0.2 seconds.

**5% is a floor.** `recheck` offers one attack per regex. If that one was fast, another might not be. And 5,844 regexes are built from variables, so we couldn't test them.

## Running This Yourself

The criteria, the scripts and the counts are in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/07-redos). To run the rules on your own code:

```bash
npx code-evolution-lab@latest analyze . --category redos --solutions
```

You need 1.8.0 or later.

## Frequently Asked Questions

**What is the difference between exponential and polynomial ReDoS?**
Exponential backtracking multiplies with every character, so a few dozen characters can stop a server. Polynomial backtracking grows with a power of the length, and usually needs thousands of characters. In 313 JavaScript repositories, 24 of the 1,930 hanging regexes in product code were exponential.

**Is a regex with `|` dangerous?**
Not by itself. `/^(view|edit)$/` is safe at any length. It's dangerous when the group repeats, two alternatives can match the same text, and something after it can fail, as in `/^(\w|\d)+$/`, where a digit is also a word character.

**Are nested quantifiers always a ReDoS?**
No. `/(a+)+/` with nothing after it never has to backtrack, because it succeeds on the first try. `/(\w+,)*/` is fine too, since the comma leaves only one way to split the text. The risk is a repeat inside a repeat with no separator, followed by something that can fail.

**Can I put a timeout on a regex in Node.js?**
Not on the main thread. An `AbortController` or `setTimeout` can't fire while the regex is running. You can run it in a worker thread and terminate the worker, or use a linear-time engine such as RE2.

## Caveats

**The rules were tuned on the code they're scored on.** Expect less than 98% on yours.

**They miss some.** Regexes built at runtime, request data that passes through a function, and slow loops over longer pieces are all out of reach. A clean scan means nothing obvious was found.

**`critical` never fired.** The scanner found no exponential regex applied to request data in these repositories, so only our own tests cover that case.

**Most polynomial rewrites are still quadratic.** They take a second at an estimated 10,000 to 32,000 characters instead of 2,000 or fewer. The suggestion tells you that, and a length limit is still a good idea.

**One corpus.** These are popular repositories. Yours may differ.
