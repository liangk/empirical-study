---
title: "Fixing 9 of 10 lodash Imports Made the Bundle Bigger"
pubDate: "2027-01-01"
heroImage: "../../assets/bundle-size-detection-story.webp"
author: "Ko-Hsin Liang"
repo: "https://github.com/liangk/empirical-study"
description: "A bundler adds lodash once, so changing 9 of 10 imports saves nothing. We measured 38 real cases in 1,294 repositories. Here's how to find the last one."
excerpt: "In April I multiplied 3,637 imports by the size of the library and got 77 MB of dead code. A bundler doesn't work like that. It adds a library once, and it keeps all of it until the last import is gone. In 11 of 35 projects, that last import is the only one."
lastmod: "2027-01-01"
canonical_url: "https://stackinsight.dev/blog/bundle-size-detection-story"
twitter_card: "summary_large_image"
twitter_site: "@stackinsightDev"

# SEO
keywords:
  - lodash bundle size
  - lodash vs lodash-es
  - import lodash debounce
  - lodash tree shaking
  - reduce bundle size react
  - validator js bundle size
  - react-icons bundle size
  - lucide react bundle size
  - codemirror bundle size
  - next.js lodash import

# Structured Data (Article Schema)
schema_type: "TechArticle"
schema_proficiency_level: "Intermediate"
schema_dependencies: "esbuild, webpack 5 or Rollup"
schema_time_required: "PT10M"

# Taxonomy
categories:
  - "Frontend Performance"
  - "Software Engineering Research"
  - "Web Development"
tags:
  - bundle-size
  - lodash
  - tree-shaking
  - javascript
  - typescript
  - static-analysis
  - empirical-study

# Related
related_posts:
  - "bundle-bloat-empirical-study"
  - "loops-detection-story"
  - "redos-detection-story"
series: "Detector Application Reports"
series_order: 9
---

# Fixing 9 of 10 lodash Imports Made the Bundle Bigger

In April I counted [3,637 imports of lodash and moment](/blog/bundle-bloat-empirical-study) in open-source frontends, multiplied them by the size of the library, and told you it came to 77 MB of dead code. We've now gone back to the same code. Those 3,637 imports are 44 libraries in 29 applications, and by April's own sizes they add up to 0.8 MB at most.

A bundler adds a library once. The second import is free, and so is the hundredth. But it works the other way too: take out 99 of a hundred, and all of lodash is still there.

So we stopped counting imports. We looked for the ones that keep a whole library in, changed them, and weighed the bundle before and after. In 1,294 repositories we found 38 cases where it's worth doing. In 11 of them the whole library is there because of one line.

---

## The Pattern

This line is from Lightdash, an analytics tool:

```ts
import { toNumber } from 'lodash';
```

Ninety-one other files of the same application import `lodash/groupBy`, `lodash/uniq` and so on, one function at a time. Somebody did that work. Then there's [this file](https://github.com/lightdash/lightdash/blob/8c507d1f26a503d9746951eadf7c0d506febc16f/packages/common/src/visualizations/helpers/tooltipFormatter.ts#L8).

We bundled everything that needs lodash there, gzipped, and changed that one import. It went from 48 KB to 23 KB. One line weighed more than the other 91 files together.

It doesn't look wrong. It names one function, so you'd expect to get one function. But the main file of lodash is a single block of code, and a bundler can't take it apart.

## What Happens on the Way to Zero

We wanted to see what you get for doing half of the job. So we made a small project with ten files, each importing one lodash function: `debounce`, `isEqual`, `cloneDeep`, `get` and six more. Then we changed them to `lodash/debounce` and so on, one file at a time.

| Files changed | esbuild | webpack | Rollup |
|---:|---:|---:|---:|
| 0 of 10 | 27.0 KB | 25.0 KB | 25.2 KB |
| 1 of 10 | 31.8 KB | 27.5 KB | 29.4 KB |
| 5 of 10 | 40.6 KB | 33.4 KB | 37.0 KB |
| 9 of 10 | **41.5 KB** | **34.0 KB** | **37.7 KB** |
| 10 of 10 | **14.9 KB** | **10.6 KB** | **13.0 KB** |

Until the last file is changed, the bundle is bigger than when we started. `lodash/debounce` is a different file from the `debounce` inside `lodash`, so as long as one import of the whole library is left, you ship both.

If your bundle report didn't move after a cleanup like this, look for the import you missed.

## Re-running Study 07

We scanned the same repositories at the commits of April, and 294 of 298 gave exactly the same findings. (I wrote 500 in April. 197 of those could never be cloned, and five were scanned twice.)

Then we sorted the 3,637 imports I'd called "genuinely impactful bundle bloat":

| Where they are | Imports |
|---|---:|
| Tests, stories, examples, docs, scripts | 483 |
| Servers, tools and libraries, not an application that's sent to a browser | 1,285 |
| Only a type, gone after compiling | 32 |
| In an application that's sent to a browser | 1,837 |

Those 1,837 are 44 libraries: 22 times lodash and 22 times moment. The biggest group in my report was one library, imported a few hundred times.

April's benchmark holds, and we could extend it. An import like `import { Button } from '@mui/material'` costs nothing extra with webpack and Rollup either, not just with esbuild. We checked 16 component and icon packages. Leave those imports alone.

But I'd only tested `import _ from 'lodash'`. I never tried the line that Lightdash has, and my scanner didn't report it.

## When Is an Import Worth Changing?

We wrote this down before looking at any project. All four have to hold:

1. **It ships.** It ends up in code that a browser downloads. Not a server, a test or a script.
2. **There's a smaller import of the same code.** Switching to another library is a different decision.
3. **The rest really goes.** Nothing else in the application brings the whole library back.
4. **It saves at least 10 KB**, gzipped.

The last two can't be judged by reading. So we installed each application's packages at the versions in its lockfile, bundled them the way the application imports them, changed the imports of one library, and bundled again.

## What We Found

Let's start with 51 applications we already knew from [the loops story](/blog/loops-detection-story). My published scanner, version 1.8.0, reported 16,715 bundle findings there. They come from 68 libraries. For 41 of those, only another library would be smaller. Of the other 27, nine are worth changing.

Why not the other 18?

| | |
|---|---:|
| Runs on a server or in a script, or is an example | 6 |
| A build plugin or Next.js already rewrites the import | 4 |
| The application needs all of it | 4 |
| Another package brings it in anyway | 2 |
| Saves less than 10 KB | 2 |

Then we built new rules from that, and ran them on 1,243 more repositories. Here's what the real ones look like.

## 1. One line vs. all the others

In 11 of the 35 cases with a whole library, a single file imports it. In 16 of the 35, other files of the same application already import the parts one by one.

This is the best one, from JeecgBoot:

```ts
import { encrypt, decrypt } from 'crypto-js/aes';
import { parse } from 'crypto-js/enc-utf8';
import pkcs7 from 'crypto-js/pad-pkcs7';
import ECB from 'crypto-js/mode-ecb';
import md5 from 'crypto-js/md5';
import UTF8 from 'crypto-js/enc-utf8';
import Base64 from 'crypto-js/enc-base64';
import CryptoJS from 'crypto-js';
```

Seven careful imports, and then [the eighth](https://github.com/jeecgboot/jeecg-boot/blob/3105865cc070527bd866f55afac89ee527701f35/jeecgboot-vue3/src/utils/cipher.ts#L8). It's there for `CryptoJS.mode.CBC`, and it costs 19 KB. CBC is the default mode, so the line that uses it could go as well.

Elastic's component library [does it for one `uniqueId`](https://github.com/elastic/eui/blob/19739fd1c9ebbb08c531a24ccb34d660b1d53d8d/packages/eui-theme-common/src/services/vis_color_store.ts#L12), three lines below `import isEqual from 'lodash/isEqual'`. That's 26 KB, and it's a library, so other people's applications get it too. Both were still on the default branch on 31 December.

## 2. The import that looks right vs. the one that is

These all give you the same `debounce`. With esbuild, gzipped:

| Import | Size |
|---|---:|
| `import _ from 'lodash'` | 26.8 KB |
| `import { debounce } from 'lodash'` | **26.8 KB** |
| `import _ from 'lodash-es'` | **34.1 KB** |
| `import debounce from 'lodash/debounce'` | 1.6 KB |
| `import { debounce } from 'lodash-es'` | 1.4 KB |

The second line is the one we see most. The third is what you get if you follow half of my advice from April: replace `lodash` with `lodash-es`, and leave the rest of the line as it was. It's bigger than what you had.

lodash isn't the only one. Outline, a team wiki, uses `import { isUUID } from 'validator'` [to tell a custom emoji from a normal one](https://github.com/outline/outline/blob/c54194f97a49076e91e1b6356a7220dc60b0f188/app/components/Reactions/Reaction.tsx#L16). It gets every check in the package, for email addresses, credit cards, passport numbers and more than 80 others. 44 KB, where 3 would do.

## 3. A name you can see vs. a name you look up

In April I wrote that `import * as Icons` is harmless. That's true for `Icons.FaHome`, where the bundler can see which icon you want. It isn't true for this, from Maestro Studio:

```tsx
import * as IconList from "react-icons/ri";
// ...
const IconComponent = IconList[iconName];
```

[`iconName` can be anything](https://github.com/mobile-dev-inc/maestro/blob/645ce284060e0001f999cd84558bc19fdfb11ddf/maestro-studio/web/src/components/design-system/icon.tsx#L32), so the bundler has to keep all 2,538 icons. The application uses 21. The set weighs 341 KB, and the 21 weigh 3.

The largest one of all is an editor. Novu's dashboard highlights code in eight languages with a package that [loads a language by its name](https://github.com/novuhq/novu/blob/3248d0eabc76b716d645721884db1821333f5c36/apps/dashboard/src/components/primitives/code-block.tsx#L10):

```ts
loadLanguage('tsx');
loadLanguage('json');
loadLanguage('shell');
```

To be able to do that, it brings about 100 languages. The eight could come straight from the CodeMirror packages that it wraps. That saves **513 KB**, gzipped. Casdoor has the same package, for five languages.

## 4. A fix that works vs. one that changes nothing

Sometimes the import is exactly the bad one, and changing it does nothing.

**Next.js may have done it for you.** Since version 13.4.9 it turns `import { debounce } from 'lodash'` into `lodash/debounce` when it builds. You won't find that in your code. It doesn't touch `import _ from 'lodash'`, though. GrowthBook has 36 files with named imports, which are fine, and [one default import](https://github.com/growthbook/growthbook/blob/d728dd5dacf4b0d4fd849a208960cacd9a319b6c/packages/front-end/components/EventWebHooks/EventWebHookLogs/EventWebHookLogs.tsx#L2) that adds 23 KB.

**A dependency may undo it.** Hoppscotch has three imports of lodash in its application. We changed them and saved 66 bytes. It also imports `insomnia-importers`, which needs `apiconnect-wsdl`, which requires all of lodash.

**You may need all of it.** `_.chain(...)` only works on the whole library. So does handing `_` itself to other code.

## Rebuilding the Detector

Code Evolution Lab, the scanner I maintain, had two bundle rules. One reported 15 package names wherever it saw them, on servers too, and it also reported `lodash/debounce`. The other reported `import * as`, for which my own benchmark had found no difference.

We replaced them with one that asks different questions. Does this run in a browser? Which parts are used? Is something already taking care of it? It reports a library once per application, with a list of the functions. A second rule does the same for icon sets.

We'd written down what would turn a rule on by default: at least half of its findings real, on code we hadn't used to build it. The first version made 21 findings in 274 repositories. **Seven were real.** That's a third.

The main reason was Next.js, which we hadn't known about until a second reader pointed at it. So we changed the rules, and since we'd now seen those 274, we needed new ones. We took the 969 other repositories from the earlier stories in this series.

| On repositories kept apart | Findings | Real |
|---|---:|---:|
| First version, 274 repositories | 21 | 7 (33%) |
| Second version, 969 repositories | 31 | **18 (58%)** |
| Whole libraries only | 28 | **17 (61%)** |
| Icon sets only | 3 | 1 |

So the rule for whole libraries is on by default, and the one for icon sets isn't. On the 51 applications, a default scan now has 14 bundle findings.

It still gets four in ten wrong. Three of the 11 wrong ones are desktop applications, which look like web applications but don't download anything. Two are kept in by a dependency. The rule can't see that, so check before you spend an afternoon on it.

## The Fix

**First find out who needs the whole library.** Search for the main entry, not for the name:

```bash
grep -rnE "(from|require\()\s*['\"]lodash['\"]" src
```

Every line it prints keeps all of lodash in. Then see which of your packages need it:

```bash
npm explain lodash
```

Many of those only use single functions, which is fine. A bundle analyzer shows you if `lodash.js` itself is in there.

**Then change all of them, or none.** Use one function per import:

```ts
import debounce from 'lodash/debounce';
```

`lodash-es` with a named import is a little smaller, 11.0 KB against 14.9 for our ten functions. Take it only if nothing else in your bundle uses `lodash`, because the two don't share code. Half and half gave us 20.5 KB.

**And keep it out.** Most of these projects had already fixed it once. This ESLint rule stops the next one:

```js
'no-restricted-imports': ['error', {
  paths: [{ name: 'lodash', message: "Import one function: 'lodash/debounce'." }],
}],
```

It matches `lodash` exactly, so `lodash/debounce` passes.

For icons, list the ones you use:

```tsx
import { RiAlertLine, RiPlayLine } from 'react-icons/ri';
const icons = { RiAlertLine, RiPlayLine };
```

`icons[iconName]` works as before, and TypeScript tells you when a name is missing.

And moment? With webpack it's worse than I wrote: 76.7 KB, because webpack adds every locale. esbuild and Rollup don't. Four of the applications that we looked at already tell webpack to leave the locales out. If yours doesn't, [that's one line](https://webpack.js.org/plugins/ignore-plugin/) and saves more than the switch to dayjs would after it.

## Can You Trust These Numbers?

**The sizes are measured. The rest was read by AI agents.** Whether something ships, or whether a plugin rewrites it, comes from reading the configuration. One agent read every finding, and a second one read them again without seeing the first labels. On the first two sets they agreed on 30 of 36 (Cohen's kappa 0.64), on the last one on 28 of 31 (0.80). The rest were settled from the code or by bundling it.

**We bundled the packages, not the applications.** We didn't build each application with its own configuration. We installed the packages each one imports and bundled those with esbuild. Your bundler will give slightly different numbers, as in the first table.

**One label is a matter of taste.** The packages for single CodeMirror languages aren't the package that Novu and Casdoor import. The second reader called that a switch to another library. We count it, because it's the same code. Without Casdoor, the last score is 16 of 28.

## Running This Yourself

The commits, the criteria, every label and the scripts are in [the study repository](https://github.com/liangk/empirical-study/tree/main/stories/09-bundle-size). To run the rules on your own code:

```bash
npx code-evolution-lab@latest analyze . --category bundle
```

You need 2.0 or later. Expect about four in ten findings to need no change, and check the size of your bundle before and after.

## Frequently Asked Questions

**Does `import { debounce } from 'lodash'` import all of lodash?**
Yes. It adds about 27 KB gzipped, the same as `import _ from 'lodash'`, with esbuild, webpack and Rollup. Use `lodash/debounce`, which adds 1.6 KB. The exception is Next.js 13.4.9 or later, which rewrites the named import for you.

**Is lodash-es better than lodash?**
Only with named imports. `import { debounce } from 'lodash-es'` adds 1.4 KB, but `import _ from 'lodash-es'` adds 34 KB, more than lodash itself. If a dependency already uses `lodash`, adding `lodash-es` means shipping both.

**Why didn't my bundle get smaller after I changed the lodash imports?**
One import of the whole library is probably left, in your code or in a dependency. Until it's gone, the bundle has all of lodash plus the single functions. Search for `from 'lodash'`, and run `npm explain lodash`.

**Do barrel imports from MUI or antd make a bundle bigger?**
Not with esbuild, webpack 5 or Rollup. We measured 16 component and icon packages, and importing by name was never larger than importing by path. It only goes wrong when you look a component or icon up by a name that's in a variable.

## Caveats

**38 is what our rules found, not all there is.** They know lodash, validator, crypto-js, one CodeMirror package and the common icon sets. highlight.js and echarts are as large, and they aren't reported, because the code rarely shows which languages or charts you use.

**A saving isn't always on the first page.** Some of this code is loaded later. We counted what an application sends in all.

**They don't read `.vue` or `.svelte` files.** If only a component file has the import, they miss it.

**25 KB is small.** It's one compressed photo. We'd fix it because it's one line, not because your users will notice.
