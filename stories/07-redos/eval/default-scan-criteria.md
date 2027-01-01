# Criteria: does `redos/*` belong in a default scan?

Written 2027-01-01, before any finding was read for this question.

Stage 2 asked whether a reported regex hangs: 131 of 133 did, on the corpus that the rules were tuned on. A regex that hangs
in a build script, or that only ever sees a constant, is not worth changing. So two things have to hold.

1. **It hangs.** V8 takes over a second on a text of at most 2,000 characters (100,000 for `regex-user-input`), with the method that
   the code uses. This is run, not judged.
2. **It can meet such a text.** The code runs in the product, and the text it gets is not fixed or short by construction.

| Label | Meaning |
|---|---|
| `tp` | Both hold. |
| `fp-fast` | It does not hang. |
| `fp-tooling` | Tests, scripts, build steps, generated or vendored code, tools for developers. |
| `fp-fixed-text` | The text is a constant, a name or version that the code itself makes, or is cut to a length that is safe. A reason in the code is needed. |
| `unsure` | The code does not say where the text comes from. |

This says nothing about whether somebody can attack the application. That is not looked into, as in Step 2 of the README.

- **Held out:** the 52 applications of the caching story, without any in Study 10's corpus.
- The rules are frozen as they are.
- Up to 60 findings, at most 4 from one application. The same regex in several files of one application counts once.
- A second reader labels condition 2 without seeing the first labels.
- **The bar:** `tp` is at least half. `unsure` counts as not real.
