---
watches: ["pi-config/extensions/sessions/**"]
alsoUpdate: ["pi-config/extensions/sessions/README.md", "pi-config/extensions/sessions/public/SCHEMA.md"]
---
# sessions

Live pi sessions on this machine find each other through a filesystem presence registry, `sessions/live/*.json`
in the agent dir; it also ships the `pi-sessions` CLI. Sova reads the registry to find TUI-live sessions, presence
and busy state.

## What lives here

- [`README.md`](../../../pi-config/extensions/sessions/README.md) and the record schema
  [`SCHEMA.md`](../../../pi-config/extensions/sessions/public/SCHEMA.md) (with the JSON schemas beside it).
- Tests: `cd pi-config/extensions/sessions && node --test test.mjs`.

## What Sova relies on

- The live registry `<agent dir>/sessions/live/*.json` is a contract Sova parses. Sova reads each record
  with `server/live-record.ts` (through `server/live.ts`, whose records `server/insights.ts` and the rest
  use): the owner (`session.pid`, `session.sessionFile`) leniently, the details strictly (`v` is 1,
  `schemaVersion` absent or at most `LIVE_SCHEMA_VERSION`, SCHEMA.md §4). A record with a newer
  `schemaVersion` or malformed details still marks its transcript live (fail closed), with no details;
  Sova never moves, rewrites or deletes anything in the folder. Its tests (`server/live.test.ts`) read
  `pi-config/extensions/sessions/public/examples/*.json` as data. (`server/worktree-remove.ts` only asks
  whether a worktree's own `.agent` registry names a live pid.) The extension also loads inside Sova's
  embedded runtimes and writes their records.
- Sova's archive guard reads these records (`presence.workerCounts.working`, `server/live.ts`). No restart
  waits on them any more.
- Sova imports no file from this directory.

## When you change it, also update

- A record field: `pi-config/extensions/sessions/public/SCHEMA.md`, its JSON schema, the README, and Sova's
  readers in the same branch.
- A new `schemaVersion`: `LIVE_SCHEMA_VERSION` in `server/live-record.ts` and its readers, else every
  record the new writer saves reads as live with no details; add its example to
  `pi-config/extensions/sessions/public/examples/` (`server/live.test.ts` lists the examples it knows).
