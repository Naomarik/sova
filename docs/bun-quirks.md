# Bun quirks

Sova's server runs on Bun, and on Node only on request (see "Runtime: Bun; Node on request"
in `agents/server/overview.md`). This page lists
every place where Bun behaves differently from Node and Sova depends on the difference.

The rules:

- **One place.** A runtime workaround lives in `server/runtime-quirks.ts`. Call sites use its
  helpers and never mention a runtime. The workarounds probe for the broken behaviour; none of them
  reads `process.versions.bun`. (The launcher's runtime choice, `server/runtime-choice.ts`, and the
  canaries below are the only code that reads it.)
- **Fixed by design where possible.** When renaming a file or changing a test removes the
  dependency, no runtime code is involved.
- **Every quirk has a canary** in `server/bun-quirks-canary.test.ts`, or in
  `server/bun-quirks-canary.integration.test.ts` when it starts a Bun child, opens sockets or
  measures time. It asserts that the bug still exists, runs only under Bun and is skipped on Node. When a Bun
  upgrade fixes a bug, its canary fails. Then delete the workaround named below, the canary and
  this row.
- **Every quirk has a repro** in `bun-quirks/repros/`. It is standalone and ready to file
  upstream; none has been filed yet.

## The quirks

| Quirk | Bun | Upstream issue | Workaround | Canary | Repro |
|---|---|---|---|---|---|
| resolver-case | 1.4.2–1.4.4 | TBD | by design: no siblings that differ only by case (`src/vis/kinds/chart/Parts.tsx` → `PartsView.tsx`); `server/sibling-case.test.ts` keeps it so | `resolver-case` | `repros/resolver-case/` |
| homedir | 1.4.2–1.4.4 | TBD | `pnpm test` (`scripts/run-tests.mjs`, Bun) sets the throwaway HOME in the environment before bun starts; `hermetic-env.mjs` refuses to run when `os.homedir()` doesn't follow it | `homedir` | `repros/homedir.mjs` |
| assert-throws-empty | 1.4.2–1.4.4 | TBD | test-only: `server/mesh/address-identity.test.ts` doesn't pass `""` as the message | `assert-throws-empty` | `repros/assert-throws-empty-message.mjs` |
| fetch-read-size | 1.4.2–1.4.4 | TBD (and pi-ai upstream) | `useSlicedProviderReads` / `slicingFetch` in `server/runtime-quirks.ts`, installed once in `server/chat-manager.ts` (skips google-* adapters, which refuse a custom fetch) | `fetch-read-size` | `repros/pi-ai-runaway-tool-call.mjs` |
| event-loop-delay | 1.4.2–1.4.4 | TBD | `loopDelaySampler` in `server/runtime-quirks.ts` (used by `server/resource-monitor.ts`) | `event-loop-delay` | `repros/event-loop-delay.mjs` |

### resolver-case

`import "./parts"` in a folder that holds both `parts.ts` and `Parts.tsx` fails with
`ENOENT reading ".../parts.tsx"`. Bun matches the name case-insensitively and then reads the
file under the import's case, which doesn't exist on a case-sensitive file system. Node with tsx
loads `parts.ts`. Sova's fix is a rename. The repo test `server/sibling-case.test.ts` fails when
any two module files or directories in one folder under `src/`, `server/`, `shared/` or
`pi-config/extensions/` differ only by case once the extension is dropped. Stylesheets and other
assets are exempt, because they are always imported with their extension.

### homedir

`os.homedir()` ignores a change to `process.env.HOME` made after the process started; Node
follows it. The test preload `pi-config/extensions/claude-code/tests/hermetic-env.mjs` points HOME
at a throwaway directory in-process, so under Bun the tests would resolve the real `~/.pi`.
`pnpm test` (on Bun) creates the throwaway home and puts HOME, `USERPROFILE` and `SOVA_TEST_HOME` in
bun's environment. It also clears `PI_CODING_AGENT_DIR`, `CLAUDE_CONFIG_DIR`, the XDG dirs and the
other variables the preload clears. The preload keeps that home. If `os.homedir()` still
disagrees, it throws before any test runs, on any runtime. Never run a Bun test any other way.
Never rely on setting HOME in-process in code meant to run on Bun.

### assert-throws-empty

`assert.throws(fn, "")` passes on Node when `fn` throws: the string is the failure message. Bun
rejects it with `ERR_INVALID_ARG_VALUE` ("may not be an empty object"). This affects tests only.
The one test that did this (address-identity) is rewritten not to.

### fetch-read-size

Bun's fetch hands a streamed response body over in reads of 128–256 KiB; Node's are 64 KiB. That
is not a bug in itself. It met two pi-ai behaviours (upstream, not Bun):
- every SSE event of a read in hand is processed before the abort signal is consulted again;
- each tool-call delta re-parses the whole accumulated argument string (O(n) per delta).

When the stream guard (§chat.transcript/runaway-stream) stopped a runaway tool call at 8 KiB of
whitespace, Bun went on parsing ~670 more deltas where Node parsed ~75. The guarded turn took
~450 ms on Bun against ~95 ms on Node, all of it with the event loop blocked. The workaround is
`slicingFetch`, installed once per hosted session by `useSlicedProviderReads(session.agent)`
(`server/chat-manager.ts`). It re-slices every provider response body to reads of at most 64 KiB,
Node's own size, so nothing changes on Node. It passes every byte through unchanged (a UTF-8
sequence may be split at a slice edge, as at any read edge) and refuses the next read once the
request was aborted. A request that already names a fetch goes through unchanged, as does one to
a google-* adapter (pi-ai's Google adapters throw on a custom fetch). With it, the guarded turn on
Bun is back under the 250 ms bound. `repros/pi-ai-runaway-tool-call.mjs` is the repro for pi-ai
upstream, and it shows both behaviours on either runtime.

### event-loop-delay

`perf_hooks.monitorEventLoopDelay` on Node records each timer interval: the resolution plus the
lateness. Bun's records only the lateness. The resource monitor subtracts the resolution, as
Node's documentation implies, so on Bun every reading came out 0. `loopDelaySampler(resolution)`
runs a one-time probe: a 10 ms histogram gathers 20 samples (about 200 ms; it gives up after 10 s
and answers no), and the probe asks whether even the quickest of them includes the interval, at
least 5 ms. Not the median: on a busy machine lateness alone lifts Bun's median past 5 ms, while its
quickest sample stays under 0.1 ms and Node's stays near 10 ms. Where it does, the sampler uses the
histogram. Elsewhere it uses a timer-drift sampler that records each
interval in Node's form. Until the probe answers, the drift sampler is used, so the first readings
are never empty.

## Fixed upstream

Bun 1.4.4's built-in `ws` is the ws package's own code, not the shim it was up to 1.4.2, and its
refused fetch now carries `ECONNREFUSED`. These quirks' canaries failed on 1.4.4 (each still held on
1.4.2), so their canaries, rows and repros are gone. What each one leaves behind:

- **ws-max-payload.** `maxPayload` is enforced on both runtimes (1009), and the shim server's own
  16 MiB ceiling (a message over it dropped with 1006) is gone. `cappedWebSocketServer`,
  `cappedWebSocket` and `enforceMaxPayload` stay: every WebSocket in `server/` is still built
  through them, so a socket's cap holds whatever ws does, and where ws enforces it first the check
  never fires. Sova's chat cap (`CHAT_FRAME_MAX_BYTES` in `shared/chat-frame.ts`) stays 16 MiB; it
  was set to that ceiling and could now rise.
- **ws-handshake-timeout.** ws's own `handshakeTimeout` fires on Bun: one error ("Opening handshake
  has timed out"), one close. `cappedWebSocket`'s own timer and its close de-duplication are gone.
- **ws-deflate.** A ws server on Bun negotiates permessage-deflate, so `/ws/chat` and `/ws/watch`
  send to remote clients compressed, as on Node. The `wsNegotiatesDeflate` probe is gone;
  `server/compression.integration.test.ts` asserts compression on both runtimes.
- **fetch-refused.** A refused fetch carries `code: "ECONNREFUSED"` (its own; Node puts it on the
  cause). `connectionRefused` no longer accepts `ConnectionRefused`; it still reads the code, its
  own or its cause's.
- **ws-socket.** A ws WebSocket has `_socket` again. `server/compression.integration.test.ts` still
  counts bytes through a TCP relay; nothing in runtime code read it.
- **ws-stream.** The built-in `ws` upgrades a request on a plain stream. `streamWebSocketServer` and
  `streamWebSocket` keep the pure-JS ws inside the package, by design, on both runtimes.

## Other differences (no workaround in runtime code)

These differ between the runtimes but need nothing in `server/runtime-quirks.ts`. They have no
canary because they are test-harness or tooling facts, not bugs Sova works around.

- **A same-tick write goes out before a destroy (Bun 1.4.4).** `res.writeHead(…)`, `res.write(…)`
  then `res.destroy()` in one tick sends the headers and the partial body on Bun 1.4.4, then cuts the
  connection: the client gets a chunked response with no last chunk, which ends in the response's own
  error ("aborted"). Node (and Bun 1.4.2) send nothing and the request errors ("socket hang up").
  Either way nothing passes for a whole response (`offlineResponse` in `server/share/offline.ts`); a
  test client must listen on the response's `error` too (`server/share-offline.integration.test.ts`).
- **NODE_TEST_CONTEXT is unset under `bun test`.** `server/usage-helper/price-book.ts` turns its price
  refresh off when it sees Node's runner. Under `bun test` it would fetch models.dev, and the mesh
  tests' "no outbound request" checks would fail. The Bun runner sets `SOVA_PRICES_FETCH=off`.
- **Loader hooks:** `module.register` and `module.registerHooks` don't apply under Bun. Tests that
  install a loader hook need another seam.
- **`mock.method` on `fs` with `syncBuiltinESMExports`:** the mock doesn't reach ESM importers of
  `node:fs` under Bun. Tests that mock fs that way need a seam instead.
- **`bun test` sets TZ=UTC and NODE_ENV=test.** node --test keeps the host's time zone and sets
  neither. A test whose result depends on the local time of day can pass on one runtime and fail on
  the other; project-overseer's per-day counts did, near midnight.
- **mise tool paths:** tests that spawn `python3` or `node` need mise's tool directories on PATH. A
  shim refuses an untrusted config in a throwaway HOME. The runner puts the real node's directory
  and `mise bin-paths` first.
- **Per-test timeout:** `bun test` defaults to 5 s per test; node:test has no default.
  The Bun runner passes `--timeout=60000`.
- **One process per file:** without `--parallel`, `bun test` runs every file in one process with
  shared globals. The Bun runner runs one `bun test <file>` per file, each with its own throwaway
  home, as `node --test` isolates files.
- **mise shims in a throwaway HOME:** a shim refuses an untrusted config there, so tests that spawn
  `node` would fail. The Bun runner puts the real node's directory first on PATH.
- **Workers and tools stay on Node.** A pi worker a Bun server spawns runs the global `pi`, a Node
  install, which may be a different version from the pinned one (0.87.0 vs 0.87.1 at the time of
  writing). The spec tools, including census, always run on node. Only the server process
  changes runtime.

## Running on Bun (and Node on request)

- `pnpm test` (`node scripts/run-tests.mjs`) runs the unit suite under Bun, and so does
  `.sova/project.json`'s `test.run`, which calls the same runner (`pnpm run test:bun` is kept as
  an explicit Bun alias). `pnpm run test:node` (`--runtime node`), or `SOVA_RUNTIME=node` on any
  of them, runs it under Node; an explicit `--runtime` wins. No Bun found: the runner exits 2 with
  one line naming `pnpm run test:node`, before any file runs. Both runtimes run the same files in two passes: the main set, then `*.browser.test.ts`
  under `--conditions=browser`. A named file is routed to its pass. On Bun, each file runs in its
  own `bun test` process with its own throwaway home and `--timeout=60000`, half the cores at once
  (`TEST_BUN_JOBS=<n>` sets the width). Arguments that start with `-` go to the runner. Wrap it in
  `node scripts/test-sentinel.mjs -- …` to prove it touched nothing real.
- The server runs on Bun by default; for Node and the launcher's details, see README's "Run on
  Bun (or Node)" and the "Runtime: Bun; Node on request" section of `agents/server/overview.md`.
