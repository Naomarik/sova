---
watches: ["pi-config/extensions/mode/**", "server/mode-state.ts", "server/first-start.ts"]
alsoUpdate: ["pi-config/extensions/mode/README.md"]
---
# Modes

The `mode` folder (`pi-config/extensions/mode/`): the per-session major mode (normal, Delegate or Create) and the minor modes (`align`, `spec`, `vis`,
`memory`; vis also carries the Lookbook), plus a project's own minor modes from `.sova/minor-modes/<id>/MODE.md`
(§chat.mode-menu/project-modes). It is no pi extension (no `index.ts`; pi never loads it, the installers don't link
it, and a plain pi terminal has no modes): it is the texts, shared rules and settings files Sova's engine runs. Sova
imports more of it than of any other pi-config folder, and the dev watcher watches all of it. This page is its guide;
each mode has its own below.

In Sova, every chat's modes run on Sova's own engine (`server/modes/`, its pi glue in `server/harness/pi/modes*.ts`,
loaded through `modes-entry.ts`; §chat.mode-menu/sova-runs-modes), which reads this folder's texts, shared rules and
settings files. The engine takes a discovered mode slot in place (an older install's link, a worker's listed mode
files), or is added where a `mode` link would sort among the agent dir's extensions when there is none. Keep every
file here pi-runtime-free where Sova imports it; nothing here may need a pi extension host of its own.

## What lives here

- [`pi-config/extensions/mode/README.md`](../../pi-config/extensions/mode/README.md) (usage, minor modes, alignments,
  Delegate routing, writing style and Visuals, the spec writer, workers, verification). The user-facing pages are
  `site/src/content/docs/modes/` (`index.md`, `delegate.md`, `create.md`, `spec.md`, `vis.md`,
  `project-modes.md`, `vis/lookbook.md`, `align/`).
- Guides: [delegate](delegate/overview.md), [create](create/overview.md), [align](align/overview.md), [spec](spec/overview.md),
  [vis](vis/overview.md), [memory](memory/overview.md), [lookbook](design/overview.md).
- Tests: the `mode` line of `pi-config/README.md` "Tests" (`cd pi-config/extensions/mode && node --test modes.test.ts …`;
  the README's Verification section says what each file covers). How the engine runs them is tested in
  `server/modes/` (`engine-hooks`, `engine-rules`, `engine-review`, `engine-project-tools`, the golden recordings).

## What Sova relies on

**Imports.** The server imports `state.ts`, `minor.ts`, `design-guide.ts`, `delegate.ts`, `spec.ts` and `align-settings.ts`:
`server/mode-state.ts`, `server/delegate.ts`, `server/spec-settings.ts`, `server/align-settings.ts` and
`server/sync/docs.ts` (the files' mesh registration). `server/vis-check.ts` and `server/chat-manager.ts` take
`visToolsWanted`, the one rule for the vis tools, from `minor.ts`. `server/transcript.ts`, `server/align-state.ts`,
`server/baton-view.ts`, `server/baton-loadout.ts` and `server/feature-chat-align.ts` (a feature request chat's
served `align` and its plan card, §app.project-assistant/feature-chats) import `align.ts`; `src/lib/plan-answers.ts`
words the owner page's plan answers with `src/lib/align-picks.ts`. Keep all of them pi-runtime-free: node builtins, each other, and (for `delegate.ts`)
claude-code's `catalog.ts`, which imports nothing. `minor.ts` also reads its
sibling `spec-mode.md` once at load and refuses to load if that file's shell block is malformed, so a malformed
guide stops pi and the server alike.

**A new user's starting modes.** `mode-first.json` beside `mode.json` holds delegate, align and vis for someone
new to Sova on this computer. `server/first-start.ts` decides it once, at the top of the first server start
(`server/first-start-boot.ts`, imported before anything writes the state root), from what an earlier Sova leaves:
saved modes, defaults, profiles, records of chats, `server-running.json`. It records the answer either way and
nothing asks again. `loadState` (`state.ts`) fills with it only the fields `mode.json` doesn't hold; the server
(`readMode`, `chatModeOf`) and the engine both read through it, so never read `mode.json` another way. `writeMode`
saves only the fields it is given and `clearModeFields` takes them out again, so an unchosen mode is never saved
or synced. An automation's or a schedule's new session never gets them: nobody is there to answer align.
`server/automation-session.ts` pins it to what its file or profile names, then what was saved (`readSavedMode`),
then normal, and refuses the run before its first message only if it would still be in the new-user modes. `SOVA_NEW_USER_MODES=off` skips the decision: the test runner, `startHermeticServer` and
`dev:hermetic` set it ([testing](../testing/overview.md)).

**The mode entry.** `mode.json` in the agent dir is the default mode for new sessions. The active mode is per
session, in the session's own `mode` custom entry; Sova restores it with `restoreActive` from `state.ts`. Sova also
writes that entry itself, `{mode, active: activeOf(state)}` (`pinEntryFor` in `server/mode-state.ts`), to pin the
sessions it starts with a mode: a project's coding sessions, and the Overseer's `sova_create_session` /
`sova_set_session`. So the entry's shape is a contract too.

**Switching modes.** The web's mode switch and typed mode commands call Sova's engine directly
(`ChatSession.applyMode` in `server/chat-manager.ts`, through the chat's modes handle). A chat with no engine (a loadout
that loads no extensions) refuses with "This chat has no modes."

**Project modes.** A separate namespace from the built-in minors: they never enter `minorModes` (that set stays
closed, and profiles, automations and coding sessions name only built-ins). `project-format.ts` holds the format
(the id and tool-name rules, `parseModeFile`, `projectModeBlock`, `projectToolName`, the hash input); it imports
nothing, so the browser can use it, and `shared/project-modes.ts` re-exports it for the server and the frontend
(pi-config never imports `shared/`). `project-discovery.ts` (node builtins only, no git spawn) reads a checkout:
`checkoutRootOf`, `discoverProjectModes`, `toolsHashOf`; the server imports it directly for the menu. The
checkout is the nearest folder with `.git`, never the main checkout `server/project-root.ts` gives profiles and
playbooks. A chat stores the on set as `projectModes: [{id, sha}]` on its `mode` entry and its note details, and
each mode's text and tools as a `mode-project-snapshot` custom entry at turn-on; while a mode is on it is rebuilt
from that entry, never re-read from disk. `/mode project:<id> on|off` is the command form Sova sends. A mode with
tools turns on only when the approval store (`server/project-mode-approvals.ts`, read by the engine through `project-tools-approval.ts`) holds its
`toolsHash` for that checkout; the tool runner (`project-tools.ts`) checks the hash on disk again at every call. A mode's
`commands` and `hooks` (§chat.mode-menu/project-mode-commands, …/project-mode-hooks) are parsed here and covered by
the same hash, and Sova runs them: `server/mode-commands.ts`, owned by the chat's ChatSession in
the chat's own process, from the copy on the branch, re-checking approval (hooks: the user's own) at every run. The user-facing page is
`site/src/content/docs/modes/project-modes.md`: a change to the format changes its worked example too.

**Modes an extension brings** (`server/modes/extension-modes.ts`; §chat.mode-menu/extension-modes and the two after
it). `registry.ts` lists them after the project's and the user's own, one entry per id. Their saved copy carries
`owner: {ext}`, and nothing trusts such a copy: every tool call (`project-tools.ts` `ProjectToolOptions.owned`, in the
chat's engine and in a worker's slot), command and hook (`server/mode-commands.ts`) asks `ownerStateForCall` who the
owner is now, and a copy with an owner and nobody to ask runs nothing. It reads files only (the list, the trust file, the
folders), since chats and workers are processes of their own. `ModeEngine.syncOwned` brings a chat in step between runs:
withheld (kept in the on set, applied nowhere) or moved to the approved version. Whether a saved copy applies is decided
in one place, `settle`, from that copy's own hash against the approvals held now (`OwnerState` lists the states): every
reader takes the copy to it, never an extension and a mode id, so a copy from before a Remove can't come back. An approval
holds in every chat, and `approvedElsewhere` (`shared/project-modes.ts`) says so wherever one is asked. What is approved of
one is its whole folder with `MODE.md`'s bytes, and the extension's code is its whole folder (`codeFoldersOf`, `brings`): sizes,
modified and change times are read at every look, bytes only when one moved, and a link out of what is read, or more than
20,000 files, is refused (`cantApprove`). `ownerStateForCall` answers `moved`: whatever starts the program passes it to
`runProjectTool`, which asks it last, with nothing awaited before the start.
In the server read them only in steps (`readExtensionModeInSteps`, `codeSig`), never `readExtensionMode` or
`discoverExtensionModes`. A turn-on reads the listing afresh and takes only the version its check saw (`offered`). Approvals are kept under `ext:<id>`;
`server/extension-mode-approvals.ts` carries them at an approved update and forgets them at Remove, and at an
approval of an extension that had none (the file has no lock, so a chat can write a forgotten one back). A copy without an
owner takes none of these paths: keep it so.

**Settings files** (agent dir), each with one strict parse, a tolerant reader and an atomic writer here, synced by
`server/sync/docs.ts` and edited per profile in Settings → Profiles' Models part
([subagents](../extensions/subagents/overview.md)): `mode-delegate.json` ([delegate](delegate/overview.md)),
`mode-spec.json` ([spec](spec/overview.md)), `mode-align.json` ([align](align/overview.md)). Each is re-read at every
turn boundary, never snapshotted into a session (align's Visuals only at session start). An old
`align-worker-card.json` is ignored and left on disk: the plan hand-off is standard — a worker gets the shortened card
with what was turned down, a team's coordinator the whole card, a plan the chat names by id as reference only
([align](align/overview.md)).

**Slim tools** (`slim-tools.ts`; no setting: the Experimental toggle is retired). Sova passes the extension flag
`slim-tools` = `fold` at each start and reload of every main chat it hosts (the merge thread, reviewers and the release
chat included; chat-manager.ts sessionFlags). Workers and team members get no flag and the engine forces them off
(`workerRole`), so their texts are byte for byte what they were (the worker recordings; the 13 underlying definitions
pinned in `pi-config/extensions/subagents/tests/agent-team-tools.json`); so do a special loadout (the Overseer)
and the pi terminal, which never set it. A saved `experimental.slimTools` is ignored. Each rule is said once, every helper
tool named by `foldToolNames` (agent_X → `agent_ops X`, team_X → `team_ops X`). Texts only a main chat reads have one
form: `alignInstructions`, `ALIGN_VISUALS_PARAGRAPH`, `buildDelegatePrompt`, `buildDelegateAlignBridge`, the compact
`align` tool with a guide op (`align-slim.ts`) and `worktree` ([worktrees](../extensions/worktrees/overview.md)).
Where a worker reads it too, the main chat's form sits beside the worker's long one: the spec and vis blocks
(`SPEC_INSTRUCTIONS_FOLD`, `visInstructions`), `show_changes` ([show-changes](../extensions/show-changes/overview.md)),
`vis_guide` and `vis_check` in one line. Also slim: the folded agent and team tools
([subagents](../extensions/subagents/overview.md)); an ordinary chat's `project_verbs` listing only its verbs
(`slimSessionVerbs`); pi's `docs` section from its path getters (`foldPiDocs`, server/harness/pi/modes.ts, QUIRKS
P53). The hand-off on spawn, the shared folder sentence and the review steps are never cut.
`server/modes/slim-tools-budget.test.ts` holds a default chat to 20,000 tokens by the A/B campaign's count; a text
that grows past it fails there.

**Restart.** The dev watcher (`scripts/dev-server.mjs`) watches this whole directory and restarts on an edit; the
live unit restarts on nothing (AGENTS.md's restart rules).

## When you change it, also update

- A contract above: the README section that documents it, and Sova's reader in the same branch.
- What a mode does for the user: its page under `site/src/content/docs/modes/`.
- The injected text of a mode: its guide below says what else moves with it.
- `spec-guard.ts`: the merge queue runs the spec replay suite ([spec](spec/overview.md)).
- A mode text a main chat gets: run `server/modes/slim-tools-budget.test.ts`. One workers also get (a worker's
  spec, vis and mode blocks keep their long form): its worker form too, or say why it needs no change.
