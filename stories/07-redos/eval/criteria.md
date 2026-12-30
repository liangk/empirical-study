# Criteria — ReDoS

Written 2026-12-30, in Step 0, before any regex from the corpus was tested. What had
been read by then: Study 10's detector and probe, core-engine's `redos-rules.ts`,
aggregate counts, and the 12 published findings that are not alternations. Later
changes go under Amendments, dated, with what they affect.

## The question

"This regex looks dangerous" and "this can take a service down" are different claims.
A finding is a vulnerability only if all three hold:

1. **It hangs.** Some input makes V8 take over 1 second, at a length the code can
   receive. Measured, not judged.
2. **An attacker chooses the input.** It can come from outside the process: a request,
   an uploaded file, a message, a third-party package or repository, or the argument
   of a library's public function.
3. **Nothing caps the length first**, at a size below the one that hangs.

## 1 is measured

Every regex literal, and every `new RegExp()` or `RegExp()` with a constant string, is
given to `recheck`. For each one it calls vulnerable, the attack string runs in V8 in a
worker, at growing lengths up to 100,000 characters (Express's default limit for a JSON
body is 100 kB).

| Result | Meaning |
|---|---|
| `exponential` | Over 1 second at 100 characters or fewer |
| `polynomial` | Over 1 second at 100,000 characters or fewer |
| `slow-only-longer` | `recheck` calls it vulnerable, V8 stays under 1 second at 100,000 |
| `not-confirmed` | The attack string does not slow V8 down |
| `safe` | `recheck` says safe |
| `undecided` | `recheck` timed out or could not parse it. Reported separately, never counted as safe |

The regex runs with the method the code uses, because `/x/.test(s)`, `s.replace()` and a
sticky or global regex start in different places.

## 2 and 3 are read

Only for regexes that measure `exponential` or `polynomial`.

| Label | Meaning |
|---|---|
| `tp` | All three hold. The note names where the input comes from and the length that hangs. |
| `fp-tooling` | Runs on the developer's own files: tests, build scripts, CLIs, linters, examples, docs. |
| `fp-trusted` | The input is a constant, configuration, or produced by the program itself. |
| `fp-bounded` | The input is capped, or its shape is fixed, below the length that hangs. |
| `fp-client` | Runs in the browser on what that same user typed, so they can only hang their own tab. |
| `unsure` | Cannot be decided from the repository. Reported separately, never counted as `tp`. |

The first label that fits wins. A second, blind reading covers every `tp`, every
`unsure` and a random share of the rest.

## Disclosure

A `tp` is a vulnerability until the project says otherwise. Its repository, file and
attack string stay out of this repository and out of any article until the project has
been told privately and has fixed it, or 90 days have passed. Only counts are published
before that.

## Amendments

**2026-12-30, before any attack string ran in V8.** `recheck`'s counts were known (about
50 exponential in 34,000 regexes), no regex had been read.

- **`exponential` and `polynomial` are `recheck`'s names for the growth**, and V8 decides
  whether it hangs. The first draft called a regex exponential if it hung at 100
  characters, which the article's own `/^(token|token)+end$/` (exponential, hangs at 305)
  fails. The length at which it hangs is recorded on its own.
- **The lengths are 100, 1,000, 16,384 and 100,000 characters.** 16,384 is Node's default
  limit for request headers: a regex on a header hangs only if it hangs there.
- **The worker is killed at 1.2 seconds.** Longer says nothing more.
- **Constant patterns** also include templates without expressions, `String.raw` and
  constants joined with `+`. A pattern built from a variable is counted, not tested.

**2026-12-30, after Step 1, before any label was recorded.**

- **Conditions 2 and 3 are not evaluated.** The reading is done with an AI assistant, and
  its safety rules stop it from tracing how to attack named projects. The labels above
  are kept to show what was planned.
- **From here on a finding is right if condition 1 holds:** V8 takes over 1 second at
  100,000 characters or fewer, on `recheck`'s text or on the text core-engine counted
  steps on.
- **The disclosure rule covers every regex that hangs**, not only a `tp`, because nobody
  checked which ones are harmless. Only counts are published.
