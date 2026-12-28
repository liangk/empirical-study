# Labelling criteria — Resource Leaks

Written 2026-12-24, after the round 0 split (Step 2 item 1) and before any
sampled finding was read. A label is decided from the code at the scanned
commit, not from what either detector says about it (pattern, rule,
severity, bucket). The labeller sees the code and the call, not which bucket
the finding came from.

## The question

Every finding is a call that acquires something: a connection or pool, a
stream, a file descriptor, a timer, an event listener. It is a leak only if
**both** hold:

1. **Not released on some path.** There is a path through the code, the error
   path included, on which the thing acquired is never closed, released,
   ended, destroyed, cleared or removed, and nothing else (its owner, an
   auto-close, `{ once: true }`, an abort signal) does it either.
2. **Acquired more than once per process.** The call runs repeatedly while the
   process lives: per request, job, message, connection, component mount,
   object instance, loop iteration, or a public library function a caller can
   call any number of times. Something acquired once and kept for the life of
   the process is not a leak, however it is written.

## Labels

Every finding gets exactly one.

| Label | Meaning |
|---|---|
| `tp` | Both conditions hold. The note names the path on which the release is missed and what repeats the acquisition. |
| `fp-lifetime` | Acquired once and meant to live as long as the process, page or app: module top level, app bootstrap, a singleton, a server's own listener, a heartbeat interval in a long-running service. Includes a timer that is `unref()`ed. |
| `fp-released` | Released, by this code or by code it hands the thing to: closed or cleared in another method (`close()`, `destroy()`, `ngOnDestroy`, a `useEffect` cleanup), released in a callback or `finally`, returned to a caller that owns it, a stream consumed to its end (piped, `pipeline`, `for await`, read to `end`) so `autoClose` frees it, a pool method that acquires and releases internally, `{ once: true }`, an abort `signal`. |
| `fp-owned` | The thing and whatever holds it die together, so nothing accumulates: a listener on an element, request, socket, worker or emitter created in the same scope or owned by the same object; a timer that only touches state of an object that is discarded with it. |
| `fp-oneshot` | Timers only: a `setTimeout` that fires once, runs to completion and is not re-armed without a stop condition. A pending one-shot timer is not a leak. |
| `fp-tooling` | Runs in a process with nothing to accumulate in: a test, a script, a CLI command, a build step, codegen, an example, a benchmark, dev tooling. The process exits and takes everything with it. |
| `fp-not-resource` | Not an acquisition at all: react-redux's `connect()`, a router or middleware `connect`, a user-defined function that happens to be called `connect`, `open` or `createPool`; `window.open`; a dialog's `open()`; a `.pipe()` of a non-stream (RxJS `pipe`). |
| `unsure` | Cannot be decided from the repository: typically a library function whose release depends on how callers use what it returns, with no caller in the repository. Reported separately, never counted as `tp`. |

### Where the line falls

- **Order of questions.** First: is it an acquisition at all
  (`fp-not-resource`)? Then: does the code run in a test, script, CLI or
  example (`fp-tooling`)? Then: is it released or owned (`fp-released`,
  `fp-owned`, `fp-oneshot`)? Then: does it run once (`fp-lifetime`)? What is
  left, with a repeating acquisition, is `tp`.
- **Repeats, traced.** Whether a function runs more than once is traced as in
  Blocking I/O: level 0 is the function containing the call, level 1 a caller,
  level 2 a caller of that, found with `grep` in the repository at the scanned
  commit. A public API function (exported from the package entry, documented,
  or a method on an exported class) counts as callable repeatedly. No
  evidence within two levels either way: `unsure`.
- **Release elsewhere, traced.** A handle stored on `this` or in a
  module-level variable counts as released if the same class or module closes
  it in a method meant for teardown (`close`, `destroy`, `dispose`, `stop`,
  `disconnect`, `end`, `ngOnDestroy`, `componentWillUnmount`, `unmount`, a
  `useEffect` cleanup), even if nothing in the repository calls that method:
  the owner's API is the release.
- **Error paths count.** `const c = await pool.getConnection(); await
  c.query(...); c.release()` with no `try/finally` misses the release when the
  query throws: `tp` if it repeats.
- **Streams.** A stream consumed to its end closes its own descriptor
  (`autoClose`), so `fs.createReadStream(p).pipe(res)` is `fp-released`. A
  read stream piped with `.pipe()` keeps its descriptor if the destination
  errors first; that alone does not make it `tp` (Node's documented
  behaviour, and almost universal), but the note records `pipe-no-error`. A
  write stream that is never `end()`ed, or a read stream created and then
  abandoned on an early `return` or `throw`, is `tp` if it repeats.
- **Timers.** `setInterval` without a clear in a teardown, in code that runs
  per instance or per mount, is `tp`. `setTimeout` re-armed from its own
  callback (a polling loop) is a `setInterval` for this purpose. A plain
  one-shot `setTimeout` is `fp-oneshot` even if its delay is long.
- **Listeners.** A listener added to something that outlives the code adding
  it (`window`, `document`, `process`, a shared or module-level emitter, a
  long-lived client) by code that runs per instance, mount or call, with no
  removal in teardown, is `tp`. Added once at boot: `fp-lifetime`.
- **Browser and server alike.** A page, an SPA, an Electron window and a
  server are all long-lived processes; repeated acquisition counts in each.
- **Cost does not change the label**, and neither does how likely the error
  path is.

## Sampling

Seeded (`scripts/sample.js`, seed in `eval/sample.json`). Each bucket of the
round 0 split (`results/split-round0.json`) is drawn from on its own:

| Sample | Bucket | Size |
|---|---|---|
| A | core-engine `resource/unclosed-connection`, module level | 40 |
| B | `resource/unclosed-connection`, reported by both | 40 |
| C | `resource/unclosed-stream`, reported by both | 40 |
| D | Study 06 `unclosed_connection` with method `open`, which core-engine does not report | 40 |
| E | core-engine `memory/missing-timer-cleanup`, logic (Study 06 does not report) | 25 |
| F | Study 06 `unclosed_timer`, logic (core-engine does not report) | 25 |
| G | core-engine `memory/missing-event-removal`, logic | 25 |
| H | Study 06 `unclosed_event_listener` `addEventListener`, logic | 25 |

A location in more than one sample is labelled once and the label shared.
The two `memory/*` rules are measured, not changed, in this story (decision
2026-11-09); their samples E–H say how each side's cleanup test errs.

### Amendment 2026-12-24 (first pass, at R061): either end of a pipe

The stream rule above names a read stream piped with `.pipe()`. The same
holds for a write stream that is the destination of `.pipe()`: if the source
errors, `.pipe()` does not end the destination, and its descriptor stays open
until it is destroyed. Like the source case this is Node's documented
behaviour and nearly universal, so it alone does not make a finding `tp`: the
label is `fp-released` (the stream is ended on the normal path) and the note
records `pipe-no-error`. Labels before R061 were checked against this; none
changed.

### Amendment 2026-12-24 (first pass, at R008): vendored and generated assets

Not in the criteria when the first pass started, and applied from R008 on:
generated or vendored files that are not the project's own code, such as
documentation site assets (`docs/` bundles, typedoc `assets/main.js`,
highlight.js packs, a vendored swagger-ui) and a third-party tool's bundle
checked into the repository (a standalone yarn under `bin/`), are
`fp-tooling`, with the note `entry: path` and what the file is. They do not
run as part of the project's product. The exception is a call that is not an
acquisition at all (an `XMLHttpRequest.open()` in a vendored jQuery), which
is `fp-not-resource` by the order of questions. A minified build of the
project's own library (its `dist/` or `*.min.js` distribution) is labelled
like the source it was built from.

### Amendment 2026-12-24 (after the blind second labeller)

The second labeller relabelled 100 locations blind
(`eval/second-labeller-2026-12-24.tsv`; all 7 first-pass `tp` and 2 `unsure`
plus 91 at random). It named six places where these criteria left room. They
are settled here for later passes; no adjudicated label depends on a choice
below other than what `eval/adjudication-2026-12-24.tsv` records.

- **Vendored code that runs in the product** (a vendored library a product UI
  serves, such as oidc-client-ts in a management console) is labelled on its
  merits, not `fp-tooling`. The vendored-assets amendment covers
  documentation assets and third-party tools only.
- **When two labels fit, the order of questions decides**: the earlier
  question wins (`fp-not-resource` before `fp-tooling` before the release
  labels). Both labels are false positives either way.
- **A pass-through wrapper** that only returns the handle (a scheduler's
  `setInterval`, a provider's `setTimeout`) is `fp-released`: the caller
  owns it.
- **An automatic close counts as a release** when the code wires it: an idle
  timeout whose handler disconnects, a pool's idle reaping, `autoClose`. The
  note names the handler.
- **A project's own bundle that includes dependencies** is labelled by the
  code at the flagged call, whoever wrote it.
- **Long-running dev processes** (a dev server, a profiler session started
  from a CLI) are `fp-tooling`, as in Blocking I/O.

### Amendment 2026-12-27 (before the Study 06 sample): patterns core-engine never reported

Written before any finding of the Study 06 sample was read. That sample
(`eval/sample-study06.json`) covers every Study 06 pattern, including ones no
earlier sample had. They are labelled under the same two conditions:

- **`.on()` and `.addListener()`** are listeners, labelled exactly as
  `addEventListener` above: added to something that outlives the adding code,
  by code that runs repeatedly, with no removal in teardown, is `tp`. A
  listener on a request, response, socket, child process, stream or emitter
  created in the same scope is `fp-owned`. A `.on()` that is not an event
  subscription at all (a router's `.on(path)`, a query builder's `.on(a, b)`
  join, a jQuery `$(x).on` in a vendored copy) is `fp-not-resource`.
- **`.pipe()`** is labelled by the stream it pipes from: piped to a
  destination that consumes it to the end, it closes itself (`fp-released`,
  note `pipe-no-error`, as in the stream amendment). An RxJS or other
  non-stream `.pipe()` is `fp-not-resource`.
- **`new Worker`, `new WebSocket`, `new EventSource`, `new MessageChannel`,
  `new BroadcastChannel`, `new AbortController`** are acquisitions. An
  `AbortController` holds no resource and is `fp-not-resource`. The others are
  labelled like connections.
