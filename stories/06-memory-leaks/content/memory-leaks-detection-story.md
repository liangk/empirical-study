---
title: "20 of the 31 Memory Leaks I Found Already Had a Cleanup"
pubDate: "2026-12-30"
heroImage: "../../assets/memory-leaks-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "I re-checked my scan of React, Vue and Angular repositories for memory leaks. About 3.5% of the reports leak, and 20 of 31 leaks had a cleanup that failed."
excerpt: "In February I counted 55,864 missing cleanups in 500 frontend repositories. I went back, read a sample twice, and found 31 real leaks. In 20 of them somebody had written the cleanup. It just didn't remove the right thing."
lastmod: "2026-12-30"
canonical_url: "https://stackinsight.dev/blog/memory-leaks-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - frontend memory leak
  - removeEventListener not working
  - removeEventListener capture
  - useEffect cleanup not working
  - react memory leak event listener
  - removeEventListener bind this
  - vue watch memory leak
  - angular subscription memory leak
  - abortcontroller addEventListener signal
  - memory leak static analysis false positives

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "React, Vue or Angular"
schema_time_required: "PT15M"

# Taxonomy
categories:
  - "Frontend Performance"
  - "Software Engineering Research"
  - "Web Development"
tags:
  - memory-leaks
  - event-listeners
  - react
  - vue
  - angular
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "memory-leak-empirical-study"
  - "resource-leaks-detection-story"
  - "blocking-io-detection-story"
series: "Detector Application Reports"
series_order: 6
---

# 20 of the 31 Memory Leaks I Found Already Had a Cleanup

In February I scanned 500 frontend repositories for memory leaks and reported 55,864 missing cleanups. I've now gone back to the same commits and read a sample of 440 locations, every one of them twice. About 3.5% of what that scan reported is a leak.

I found 31 leaks in the sample. In 20 of them, the cleanup was there. Somebody had written the `removeEventListener`, the `unsubscribe` or the teardown method, and it missed the thing it was supposed to remove.

My detector looked for missing cleanups. It was looking for the smaller group.

---

## The Pattern

A failed cleanup is a removal that runs and removes nothing. Here's one from Mattermost's search box:

```ts
document.addEventListener('click', handleClick, {capture: true});
return () => {
    document.removeEventListener('click', handleClick);
};
```

One add, one remove, same event, same function. It reads as correct, and it leaks a listener on `document` every time the component unmounts.

The browser matches a listener on three things: the event, the function and the capture flag. This one is added with capture and removed without. Nothing matches, so nothing is removed. There's no error, no warning and no return value to check.

## Re-running Study 03

Study 03 cloned each repository, scanned it and deleted the clone, without recording a commit. But it worked through its list in order and logged how long each scan took, which puts every clone inside a known window. I took the last commit before each window closed, and re-ran the original detectors on it, unchanged. For 19 repositories that was the wrong commit, and I searched their history for the right one. A repository counted as reproduced only if every finding and the number of files came back the same.

| Step | Findings |
|---|---:|
| Study 03, as published | 55,864 |
| In rows that list a repository again | −9,370 |
| Distinct | **46,494** |
| In a repository that has since been deleted | −39 |
| Reproduced exactly, 396 repositories | **46,455** |

The 500 repositories are really 420. 79 rows repeat a URL already on the list, one more is a renamed repository, and 22 of the 420 had nothing scanned at all.

Re-running it also showed me what the detector was doing. Outside `useEffect`, the React detector never looked for a cleanup. A `setTimeout` cleared on the next line was reported. That accounts for 29,587 of the 55,864 findings, 53%. It missed code too: 26,856 files failed to parse and were counted as clean, including most `.vue` files with TypeScript in them.

So the published count is wrong in both directions. The next question is how many of the findings matter.

## When Is It a Leak?

A missing cleanup is a memory leak only if three things hold. I wrote them down before reading any sampled finding.

1. **It isn't removed on some path.** Not by this code, not by the framework, not by `{ once: true }`, an abort signal or a stream that completes.
2. **Something that outlives the component holds it.** `window`, `document`, a store, a root service, the timer queue.
3. **It repeats.** Once per mount, per render, per call. Something registered once for the life of the page isn't a leak.

Study 03 never asked the second question. A listener on a component's own button goes when the button goes, whether you remove it or not.

I sampled by framework and by kind, 420 locations in product code and 20 in tests, examples and docs. The sample draws on both detectors: Study 03's, and the rules in Code Evolution Lab's core engine, which descend from it.

## What I Found

| Kind | Locations | Sampled | Leaks | Estimated leaks |
|---|---:|---:|---:|---:|
| Event listener | 8,111 | 75 | 11 | 1,408 |
| Subscription | 5,273 | 75 | 7 | 333 |
| `useEffect` | 4,251 | 35 | 1 | 121 |
| Mount hook or class | 963 | 45 | 5 | 106 |
| Animation frame | 1,114 | 35 | 1 | 54 |
| `setTimeout` | 10,300 | 60 | 1 | 53 |
| `setInterval` | 962 | 60 | 3 | 21 |
| Observer | 574 | 35 | 2 | 16 |
| **Product code, both detectors** | **31,548** | **420** | **31** | **2,113 (6.7%)** |

The estimate weights each kind and framework by its size, and the rows are rounded. For Study 03 alone it's 6.3% of the product code it flagged, with a 95% interval of 2.0 to 10.5%. Count the tests, examples and Vue watchers it also reported and it comes to about 3.5%, an estimated 1,588 of 44,834 locations.

Event listeners are where the leaks are. They're a quarter of the locations and an estimated two thirds of the leaks. `setTimeout` is the opposite: the biggest group by far, and I found one leak in 60. That one re-arms itself. An ordinary timeout holds its callback until it fires, then lets go. In February I told you to audit timers first. That was the wrong advice.

The rest are mostly code doing its job. Of the 440, 163 are released properly, often in another method. 78 are one-shot timers, and 76 are in code where nothing accumulates, such as tests, demos and build scripts. 40 are registered once for the life of the page.

That leaves the 31. In 11, nothing tries to clean up. In 20, something tries and misses.

How firm is that split? Weight each leak by how much of the population it stands for and failed cleanups come to about 67%. But only 16 of the 31 happen in ordinary use. The other 15 need something less common, like unmounting in the middle of a drag. In ordinary use the split is even: 8 failed, 8 missing. So a failed cleanup isn't rarer than a missing one, and it's the one my detector never looked for.

They fail in a few recognisable ways. You've seen one, Mattermost's capture flag. Here are seven more. All eight come from the sample or from the rebuilt detector's findings, shown as the code stood in February.

## 1. PostHog: the same function, written twice

```tsx
useEffect(() => {
    const element = ref.current
    document.addEventListener('scroll', () => element && scrolling(element))
    return () => document.removeEventListener('scroll', () => element && scrolling(element))
}, [ref.current])
```

Those two arrow functions [look identical](https://github.com/PostHog/posthog/blob/daab6132f6b62dcb3470c913da1ae125106c3df2/frontend/src/lib/components/VisibilitySensor/VisibilitySensor.tsx#L19). They're two different objects, so the removal is asking for a listener that was never added. The listener stays on `document`, holds the element, and keeps running on every scroll for a component that's gone.

`.bind(this)` does the same thing, because every call returns a new function. It's easier to miss there, since the add and the remove are usually in different methods. Next, a cleanup with the right function in the wrong place.

## 2. HedgeDoc: added to window, removed from document

```ts
window.addEventListener('focus', onFocus)
window.addEventListener('blur', onBlur)
return () => {
  document.removeEventListener('focus', onFocus)
  document.removeEventListener('blur', onBlur)
}
```

The names match, the functions match, [the target doesn't](https://github.com/hedgedoc/hedgedoc/blob/6d964c33d2147731c96d4149bda56c8c3e7a6a84/frontend/src/hooks/common/use-is-document-visible.ts#L19). I mounted and unmounted this hook 50 times in Chromium and it left 100 listeners on `window`. I found the same mistake the other way round in rxdb, in [the resource leak study](/blog/resource-leaks-detection-story).

At least both lines are there. The next one is short by one.

## 3. Dify: three added, two removed

```ts
element?.addEventListener('mousedown', handleStartResize)
document.addEventListener('mousemove', handleResize)
document.addEventListener('mouseup', handleStopResize)
return () => {
  if (element)
    element.removeEventListener('mousedown', handleStartResize)
  document.removeEventListener('mousemove', handleResize)
}
```

[`mouseup` is missing](https://github.com/langgenius/dify/blob/ba12960975ab4ed750bb0b7e737d96a60829f835/web/app/components/workflow/nodes/_base/hooks/use-resize-panel.ts#L105). The handlers are also the effect's dependencies, so it can lose one whenever they change, not only at unmount. A cleanup that's two thirds right passes any check that asks whether a cleanup exists.

## 4. Signal Desktop: the cleanup that adds

```ts
window.addEventListener('mouseup', onMouseUp);
window.addEventListener('click', onClick, { capture: true });

return () => {
  // ...
  window.removeEventListener('mouseup', onMouseUp);
  window.addEventListener('click', onClick, { capture: true });
};
```

Read [the last line](https://github.com/signalapp/Signal-Desktop/blob/2557e1d5216ab795e118d90ddd88810f8db84e4f/ts/components/fun/base/FunLightbox.dom.tsx#L102) again. It's `add`, not `remove`. The browser ignores a listener that's already registered, so this does nothing at all, and the `click` handler stays. BigBlueButton has the same slip in two files.

All of these are visible in a few lines, if you read them slowly. The next two aren't.

## 5. Typebot: cleaned up before it started

```ts
const startRecording = async () => {
  stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // ...
  recordTimeInterval = setInterval(/* ... */, 1000);
  // ...
  animationFrameId = requestAnimationFrame(draw);
};

onCleanup(() => {
  stopRecording();
});
```

`stopRecording` is thorough. It stops the stream, closes the audio context, clears the timer and cancels the frame. But `getUserMedia` waits for the user to answer a permission prompt. If the component goes away while the prompt is open, [the cleanup runs first](https://github.com/baptisteArno/typebot.io/blob/75eaf4b0166ab004a4609e46c75ffbc31e725939/packages/embeds/js/src/features/blocks/inputs/textInput/components/VoiceRecorder.tsx#L88), with nothing to stop. Then the user clicks Allow, and recording starts for a component that no longer exists.

It's an uncommon path. It also applies to every `await` that comes before a registration.

## 6. Hoppscotch: the handle that got overwritten

```ts
function startListeningToSubscriptions() {
  // ...
  stopSubscriptions = startSubscriptions?.()
}
```

There's a matching `stopListeningToSubscriptions`, and it works. But the start function [runs on login and on every token refresh](https://github.com/hoppscotch/hoppscotch/blob/ff906b7c969c84dd42f913fed594fbd96d16463d/packages/hoppscotch-selfhost-web/src/platform/history/web/index.ts#L60). Each refresh opens a new set of subscriptions and overwrites the only function that could stop the old set. For request history alone that's six subscriptions per refresh, and logging out stops only the last six.

Slow leaks like these take a long session to notice. The last one doesn't.

## 7. BigBlueButton: 2 listeners, then 512

```js
handleVisibilityChanged() {
  if (document.visibilityState === 'visible') {
    this.request();
  }
}

async request() {
  // ...
  document.addEventListener('visibilitychange', this.handleVisibilityChanged.bind(this));
  document.addEventListener('fullscreenchange', this.handleVisibilityChanged.bind(this));
}
```

This keeps a phone's screen awake during a meeting. The removal elsewhere in the class passes the unbound function, so [it never matches](https://github.com/bigbluebutton/bigbluebutton/blob/7fe1c8bff374afec868441a9743060d720298afa/bigbluebutton-html5/imports/ui/components/wake-lock/service.js#L65). And the listener calls `request()`, which adds two more listeners, both of which call `request()`.

So it doesn't grow, it doubles. I ran the file in Chromium with a stand-in for the wake lock API. It started with 2 listeners. After switching away and back eight times it had 512, and that last return alone made 128 wake lock requests.

## What a Reader Told Me About Vue

Vue stops a watcher by itself when it's created in a component's setup. A reader wrote to say so after the February article, and pointed out that a leak needs a watcher created somewhere else, which is uncommon. I had counted 3,989 watchers as potential leak sites.

I sorted all of them by where they're created. They're 2,927 distinct locations. Vue stops 2,217 of those, 76%, counting composables as called from setup. Another 198 aren't Vue's `watch` at all, but things like chokidar's file watcher. Of the rest, I read every one in product code that throws its stop handle away. Two leak.

The reader was right. The exceptions share a pattern: a watcher or a VueUse call made after an `await` or inside a callback, where Vue has no component to tie it to. VueUse is the one to watch there, because `useEventListener` looks like it cleans up after itself, and in setup it does.

## Where They Stand Now

I checked all eight against each project's default branch on 29 December.

| Leak | On the default branch |
|---|---|
| PostHog, scroll listener | Fixed |
| Dify, `mouseup` | Fixed |
| Mattermost, search box | Still there |
| HedgeDoc, `focus` and `blur` | Still there |
| Signal Desktop, `click` | Still there |
| Typebot, voice recorder | Still there |
| Hoppscotch, sync subscriptions | Still there, moved to another package |
| BigBlueButton, wake lock | Still there |

Both fixes are the kind this article is about. PostHog gave the handler a name and passed it to both calls. Dify added the missing line. None of the eight throws an error, which is probably why six are still there.

## Rebuilding the Detector

Code Evolution Lab's memory rules asked whether a cleanup word stood nearby. They now ask the three questions from the criteria, and report only when the file answers all of them. A removal counts only if it can work: same target, same event, same function, same capture flag.

| | Findings | Leaks |
|---|---:|---:|
| core-engine 1.6.0 | 24,347 | about 8% of those in product code |
| Rebuilt rules | **108** | **87 (81%)** |

I labelled all 108, not a sample. 87 are leaks, in 35 repositories, and 59 of the 87 happen in ordinary use. In at least 32 there's a cleanup that misses, a smaller share than in the sample. The 21 findings that aren't leaks are mostly components that mount once and stay for the life of the page, which one file can't tell you.

The price is what it misses. Of the 31 leaks in my sample, the rebuilt rules report 6. Typebot and Hoppscotch aren't among them, because you can't see either from one file with rules like these. I'll take that trade. A short list you can trust gets read, and 24,347 findings don't.

The rules also suggest a fix now. For 59 of the 108 it's a rewrite you can paste in, each one checked by applying it and scanning the file again. I ran seven of them on the projects' own files in Chromium, 50 mounts each. Before the fix they left 50 or 100 listeners. After it, none.

## The Fix

The safest removal is one that can't mismatch. Pass an abort signal when you add, and abort when you clean up:

```ts
useEffect(() => {
  const controller = new AbortController();
  const { signal } = controller;

  window.addEventListener('focus', onFocus, { signal });
  window.addEventListener('blur', onBlur, { signal });
  document.addEventListener('click', onClick, { capture: true, signal });

  return () => controller.abort();
}, []);
```

You never name the target, the function or the capture flag a second time, so you can't get them wrong. That covers Mattermost and the first four cases. In Angular, `takeUntilDestroyed()` does the same job for subscriptions.

For an `await`, check whether you're still wanted when it returns, and release what you were given:

```ts
const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
if (signal.aborted) {
  stream.getTracks().forEach((track) => track.stop());
  return;
}
```

For a start function that can run twice, stop first:

```ts
stopSubscriptions?.();
stopSubscriptions = startSubscriptions();
```

And in review, don't stop at seeing a `removeEventListener`. Put it next to the `addEventListener` and compare the target, the event, the function and the options.

## Can You Trust These Numbers?

The labelling was AI-assisted, like the earlier reports in this series. An AI agent read each location, its callers and its cleanup, and labelled it against the written criteria. Then separate agents read all 440 again, blind, with the criteria and the code but not the first labels.

The second reading mattered more than I expected. The first pass had found 8 leaks and marked 2 as unsure. The second brought it to 31, after I checked each new claim against the code. The first reader kept making the mistake this article is about: it saw a cleanup and moved on.

| Check | Set | Agreement on "is it a leak" | Cohen's kappa |
|---|---|---:|---:|
| Sample | 100 of the 440 | 94 of 100 | 0.77 |
| Rebuilt rules' findings | 111 | 88 of 111 | 0.47 |

On the other 350 sampled locations, the two readings gave the same label 286 times. The second row is only moderate agreement. Nearly all of it is one question: does a component that's usually mounted once count as repeating? I settled those from the code, mostly the second reader's way. That's why I give both numbers, 87 leaks and the 59 that don't depend on it.

I also ran 19 of the 31 leaks in Chromium, 50 mounts and unmounts each, some from the projects' own files and most as minimal copies. All 19 left something behind, and the same code with a working cleanup left nothing.

## Running This Yourself

Everything is in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/06-memory-leaks): the commits, the criteria with every amendment, both readings of every label, the browser tests and the scripts.

To run the rules on your own code:

```bash
npx code-evolution-lab@latest analyze . --category memory --solutions
```

You need 1.7.0 or later. It doesn't read `.vue` files, so in a Vue project it only sees the `.ts` and `.js` ones.

## Frequently Asked Questions

**Why doesn't my removeEventListener work?**
The browser only removes a listener if the event, the function and the capture flag all match the ones you added, on the same target. The usual causes are an inline arrow function or `.bind(this)` written twice, `capture: true` on the add only, or adding to `window` and removing from `document`. It fails silently in every case.

**Do I need to clear every setTimeout when a component unmounts?**
Not to prevent a memory leak. A one-shot timeout holds its callback until it fires, then lets go. In my sample of 60 timeouts, the only leak was one that re-armed itself. You may still want to clear it, so it doesn't act on a component that's gone.

**Does an uncleaned listener always leak?**
No. It leaks if something that outlives the component holds it, and it's added again each time. A listener on `window` or `document` added per mount leaks. A listener on an element the component renders goes away with the element.

**Do Vue watchers leak memory?**
Rarely. Vue stops any watcher created synchronously in setup. Of 2,927 watchers my scan flagged, 2 leak. The risk is in watchers and VueUse calls made after an `await` or inside a callback.

## Caveats

**31 leaks is a small number.** The split between failed and missing cleanups rests on it, and the grouping is one reader's. The intervals on the leak rates are wide for the same reason: 2.0 to 10.5% for Study 03 in product code.

**A few leaks are probably still unlabelled.** I hid 15 known leaks in part of the second reading as a control, and it caught 13. If the estimate is off, it's likely a little low.

**The rebuilt rules were tuned on the code they're scored on.** Expect less than 81% on yours.

**One corpus.** These are popular, well-reviewed repositories. Code with fewer reviewers may well leak more.

**Not every leak is the same size.** Most of the ones I ran keep the whole component in memory. Two leave only a listener. The 8 KB per cycle in [the February article](/blog/memory-leak-empirical-study) came from a synthetic benchmark with a fixed payload, and it doesn't tell you what any of these cost.
