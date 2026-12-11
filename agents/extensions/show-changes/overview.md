---
watches: ["pi-config/extensions/show-changes/**", "src/lib/changes-steps.ts", "src/lib/changes-view.ts", "src/components/ChangesViewer.tsx"]
alsoUpdate: ["pi-config/extensions/show-changes/README.md"]
---
# show-changes

The read-only `show_changes` tool: it opens Sova's changes viewer on uncommitted work, a worktree branch or one
commit, optionally as agent-written steps. The browser imports its details check.

## What lives here

- [`README.md`](../../../pi-config/extensions/show-changes/README.md).
- Tests: `cd pi-config/extensions/show-changes && node --test details.test.ts git.test.ts coverage.test.ts folders.test.ts && node tests/run.mjs`.

## What Sova relies on

- Each result's `details` `{v: 1, scope, title?, paths?, steps?}`, its scope named like `DiffScope` minus
  `sessionPath`. Sova reads it for the card that opens the changes viewer.
- `details.ts` (imports nothing): `SHOW_CHANGES_TOOL` and the strict check `normalizeShowChangesDetails`.
  `src/components/Thread.tsx` imports it at runtime; `src/lib/changes-view.ts` and
  `src/components/ChangesViewer.tsx` import only its types (`import type`, erased from the bundle). Vite bundles it
  for the browser, so it must import nothing at all.
- The tool refuses a diff of more than one hunk unless its steps place every hunk, with its own copy of the viewer's
  matching in `coverage.ts` (imports nothing). Sova places every hunk again when it draws the diff. The test
  `src/lib/show-changes-coverage.test.ts` imports `coverage.ts` to pin its matching to `src/lib/changes-steps.ts`'s.
- `git.ts` and `hunks.ts` take the worktree base and the limits from worktrees' `reviewBase` and `REVIEW_LIMITS`
  (see [worktrees](../worktrees/overview.md)), the rule and limits Sova's diff endpoint uses too, so a card never
  opens a viewer that refuses it or shows less.
- `folders.ts` (node builtins, `../worktrees/state.ts`, `../subagents/worker-transcript.ts`, `../remote/argv.ts`):
  the one rule for which folders the changes viewer opens for a session (`knownRoots`, `folderKnown`).
  `server/git-diff.ts` imports it for its folder check; the tool refuses any other folder with the same rule, so it
  never reports a card the viewer refuses. Each side reads the session its own way (the server through the harness
  reader, the tool from pi's entries via `sessionFolderCandidates`); `server/git-diff.test.ts` "the show_changes
  tool's roots are the viewer's" pins the two readings to one result.
- Saved details may carry a step's old `buildsOn`: the tool no longer takes it, but `normalizeShowChangesDetails`
  keeps accepting it forever so old cards open; no reader shows it.

- Slim tools ([modes](../../modes/overview.md) says who gets the flag): at `session_start` a `fold` chat (every main
  chat Sova hosts) gets the tool again with `SHOW_CHANGES_FOLD_DESCRIPTION`, no worked example; a coverage refusal then
  ends with `SHOW_CHANGES_EXAMPLE`. Workers get no flag and keep the long description with its worked example.

## When you change it, also update

- The tool's description: both forms, `SHOW_CHANGES_FOLD_DESCRIPTION` (main chats) and the long one (workers).

- The details shape: `normalizeShowChangesDetails`, the README, and the web's reader in the same branch.
- Which folders the viewer opens: `folders.ts` only, never a copy; a new kind of root needs both readings of the
  session (`knownFoldersOf` in `server/git-diff.ts`, `sessionFolderCandidates` here) and the pin test's cases.
- The review base or limits: change `reviewBase`/`REVIEW_LIMITS` in `../worktrees/git.ts`, never a copy here.
- Hunk matching in `coverage.ts` or `src/lib/changes-steps.ts`: the other one, then run
  `pnpm test -- src/lib/show-changes-coverage.test.ts`.
