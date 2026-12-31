# The `spec` minor mode, end to end

The spec minor mode is a discipline for coding agents. Behavior is written into `.sova/spec/` and agreed
before code, and every change goes through a draft. The mode has two halves:
- **Text.** It puts one short text into the agent's system prompt (finding your way) and hands the
  writing procedure over once, as a tool result, when the agent starts to change behavior or, for a main
  chat, when it first touches a draft holding an agreed list. A chat, never a worker, also gets one
  paragraph on the agreed list, and that list's procedure with the hand-over.
- **Mechanical checks.** It runs the census after tool calls, so the text holds without the model remembering it. Nothing runs at the end of a turn: a turn ends when the model stops.

Workers get a reduced copy of both. This page names each piece, where it lives, and how they connect.
The behavior itself is specified under §tools/spec (`.sova/spec/claims/tools/spec.md`). This page
describes the code, not the requirement.

Paths are relative to `pi-config/extensions/` unless they start with `.sova/` or `server/`.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| The guide | `mode/spec-mode.md` | The short part, injected while the mode is on: search, read, verify in the code, cite files, and where the writing procedure is. It is the only copy: everything else quotes or loads it. |
| The writing procedure | `spec/WRITING.md` | The second part: drafts, agreeing, evidence, promotion, a worker's duties (its `## Workers` section). Never in the prompt; the agent opens it as `$core/../WRITING.md`. The only copy. |
| The agreed list's procedure | `spec/AGREED.md` | For chats only: list what the user decided, build against it, have the result checked, take over work already built by running the check before changing code, fix simple differences back only after the check has reported, show the rest. Never in the prompt; `WRITING.md` names it as `$core/../AGREED.md`. The only copy, capped at 1,500 words (raise a cap before dropping a word that carries a rule). A chat taking over from another chat adds its own `Replies are message ids in chat ...` header line before its first new line. |
| The agreed-list paragraph | `mode/prompt.ts` (`SPEC_AGREED_PARAGRAPH`) | Follows the spec block in a chat's prompt, or in the note that turns spec on midway. Never a worker's, and never in a chat whose tools run on another machine. Capped at 180 words (raise a cap before dropping a word that carries a rule). |
| Hand-over | `mode/spec-guard.ts` (`CensusHook.takeProcedure`, `procedureToldIn`, `readsProcedure`, `touchesListedDraft`), Sova's mode engine, `mode/align-tool.ts`, `mode/spec-worker.ts` | Once per chat, the session's first census note of any kind, with align on the go-ahead's result, or a main chat's first tool call touching a draft holding an agreed list (`agreed.md`: a `.sova/spec/drafts/<name>` path in the call's input or result text, the drafts folder alone standing for any draft, or the draft tool on the named draft or the `spec` tool with that `draft` argument; a plain search, not shell parsing, with a relative path tried under the call's folders — its cwd, `cd`, `git -C`, `--root`, an edit's folder — and each active worktree the chat tracks) appends the procedure read from the installed copy, unless the agent read it itself. The draft touch is a main chat's alone, never a worker's, does nothing for a draft without an agreed list or once `AGREED.md` was read or handed, and does nothing with spec off. A compaction re-arms it; a reopened session restores it from its history. A worker's copy leads with its Workers section. A chat's hand-over is followed by `AGREED.md`, by the same rules but tracked apart (`agreedTold`), so a chat that has had only one is given the other. |
| Loading | `mode/minor.ts` | Reads `spec-mode.md` once at load (`SPEC_INSTRUCTIONS`, trailing whitespace trimmed) and extracts its one `sh` block as `SPEC_CORE_SHELL`, the line that finds the trusted tools. |
| Prompt composition | `mode/prompt.ts` | `composePrompt` appends minor blocks after the major mode's in registry order; a chat's spec block gains the agreed-list paragraph and, with a spec writer set, the writer paragraph (`buildSpecWriterPrompt`), including the handoff of project-safe tradeoffs from discussion, align or delegation. The writer keeps who chose and why separate from who recommended what and why, and from who recorded it. `composeWorkerPrompt` gives a worker the spec block plus `SPEC_WORKER_NOTE`. |
| Agree step | `mode/align-tool.ts` (`alignSpecAgreeText`), Sova's mode engine (`specOn`) | With align on too, the `align` call that sets an alignment implementing ends its result text (never its `details`) with the Agree step: write the decisions as promises in a draft, `agree` them (which promotes the ones that map no code). Neither mode's prompt block changes. |
| Session hooks | Sova's mode engine (`server/modes/`) | `before_agent_start` injects the block. `tool_call`/`tool_result` run the census. Worker modes are published on an event. |
| The census note | `mode/spec-guard.ts` (`CensusHook`, `CENSUS_SKIP_TOOLS`) | After a tool call that can write, it compares the work tree's `git status` with the last look. On the first changed file in the spec boundary, and on each new file, it runs `sova-spec.mjs census --changed` and appends a short `[spec census]` digest to that tool result. At the first call after the session's last edit it runs `census --changed --related` once and adds one line, `Unread § your change landed in`, naming the foreign § the session's own files landed in that it hasn't `read` (`specReads` over its shell commands and its `spec` tool reads, both from `bashCommands`), at most 10 marked read first (census relevance 0.036 or more, or a stale literal), the rest left, uncounted, to the census command that lists them ("lower-ranked: <command>"). |
| Forbidden writes | `mode/spec-guard.ts` (`SpecWriteGuard`) | It says so, in the same digest, when the current spec is written by hand, or when commits that a draft's evidence names are rewritten. |
| pi worker checks | `mode/spec-worker.ts` | The same census for a pi worker, a Claude Code worker included (it is a pi worker on the Claude Code provider). Workers start with `--no-extensions`, so the spawn path loads this file with `-e`. |
| The `spec` tool | `server/spec-coding-tool.ts`, `server/spec-runner.ts`, `mode/spec-guard.ts` (`SPEC_TOOL_NAME`, `specToolReadCommand`) | Sova's read-only tool in every ordinary chat and worker, mode on or off: `where`, `map`, `toc`, `read`, `impact` on the chat's own tree (or a tracked worktree, or a draft by name), run as `sova-spec.mjs` with an argument list. The census skips it and counts its `read` as the shell read; `spec-mode.md` and the worker brief each name it in one sentence. |
| Worker brief | `subagents/spec-brief.ts` | A fixed excerpt of both parts (`spec-mode.md`, then `WRITING.md`) for a code-writing worker whose prompt doesn't already carry the spec block. Each rule is found by an anchor and quoted whole, so the brief is generated, never hand-copied; it keeps every writing rule up front. |
| The agreed hand-out | `subagents/agreed-handout.ts`, `mode/agreed-watch.ts` | What a spec worker is given of a listed draft (one with an `agreed.md`, not official yet): the whole list, the changed promises its brief names (all when it names none), when to stop and ask, and its report file in the draft's `reports/` folder (`reports/division.md` for a coordinator), where Sova gives it write access. The watch tells a worker with a census once when either changed, and gives both again after a compaction. |
| What is kept beside a draft | `spec/core/agreed.mjs`, `spec/core/replies.mjs`, `sova-spec-draft.mjs` `first-wording` and `reworded` | Reads `agreed.md`, saves the promises as first written, compares them with the draft now, and looks up each cited message in the chat's saved conversation. `agreed.md`'s header line (`Replies are message ids in chat <id>.`) may appear again before lines from another chat: it applies to every line below it until the next such header, each line carries its `chat`, and `sections` cuts the list at each header (a header alone is a section of its own). `reworded` reads each section in its own chat — messages, typed times, alignments (so `al_1` in two sections is each section's own), uncited replies and the typed-before-shown check — and reports each section independently (`agreed.sections`), so an unreadable or missing chat doesn't silence the others. `first-wording --write` also prints the list whole, when it saves and when it had saved before, with one sentence telling the chat to show it to the user before any code: the ignore file is only for Git; what is kept beside a draft (`agreed.md`, `first-wording/`, `reports/`) never counts as uncommitted files in any project, tracked, staged, modified or untracked, with or without an ignore file. `reports/` holds each worker's report, the division (`division.md`) and the check (`check.md`), travels with the draft and is never read by landing (only readiness checks that `reports/check.md` exists and is non-empty). `reworded` also gives the user's messages no line cites per section, those before the first cited one included (the chat's first message and the newest 40, with how many it left out between); before there is a list, it takes the chat from `SPEC_AGREE_SOURCE`. |
| Landing a branch's drafts | `worktrees/own-drafts.ts`, `worktrees/spec.ts` (`landDocs`), `worktrees/git.ts` (`mergeKeepingTargetDrafts`), Sova's merge queue | Only the branch's own drafts are made official at a landing (`land --draft NAME…`); the main branch receives the official spec, never a draft folder, and keeps its old drafts as they are. One rule, `ownDrafts`, for the worktree tool's merge and the merge queue. `worktrees/draft-files.ts` says which files in a draft's folder are the draft's; anything else there, `agreed.md`, `first-wording/` and `reports/` included, is not read, copied for a landing or deleted, except readiness's existence-and-size check of `reports/check.md` before done; none of it counts as uncommitted files. In the main checkout on the default branch, `new --write` keeps drafts out of Git there (an untracked, self-ignoring `drafts/.gitignore`). |
| Merge note | `worktrees/spec.ts` | When a worktree merge is recorded, it adds the landing's warnings to the merge note: changed files no claim maps, draft records left behind, hand-resolved §, orphaned evidence. This applies in any project with a spec, mode on or off. |
| Spec writer setting | `mode/spec.ts`, `server/spec-settings.ts` | Which worker (backend · model · effort) writes draft claims and evidence while spec is on. The legacy file is `<agent dir>/mode-spec.json`; Sova's Settings → Profiles now edits it per profile, in its Models part. `null` means the session writes the spec itself. |
| The tools | `spec/core/*.mjs` | Read-only `sova-spec.mjs`, `sova-spec-draft.mjs` (drafts, evidence, promotion, `merge-manifest`, `migrate`), the review companion, and the modules they load. `layout.mjs` is the one reader and writer of records, in both layouts (one list in `manifest.json`, or one beside each claim file); Sova's server readers, the merge queue and the release check use it or `sova-spec.mjs records`. |
| Merge drivers | `.gitattributes`, `sova-spec-draft.mjs merge-claims`, `merge-manifest` | Claim files merge per declaration in Git, through a driver each clone defines once (below). Record files (`claims/**/*.json`, format 2) and `manifest.json` use Git's own line merge; `merge-manifest` finishes a merge across the two layouts, and is a format 1 project's manifest driver. |

## How they connect

1. **Load.** `minor.ts` reads `spec-mode.md` beside it at load; Sova's mode engine, the one host that runs
   modes, imports it (a plain pi terminal has no modes). If the file doesn't hold exactly one single-line `sh` block, or that line
   appears again outside it, the load throws. So a malformed guide stops both pi and the server from
   starting; it never ships half-read.
2. **Inject.** With spec on, Sova's mode engine's `before_agent_start` appends the composed block to the system prompt (`prompt.ts`). The block is `spec-mode.md` byte for byte, plus the agreed-list paragraph
   (not when the chat's tools run on another machine) and the writer paragraph when a spec writer is set. `mode/modes.test.ts` and `mode/spec-mode.test.ts` pin the text:
   - every flag it spells is parsed by the command it is paired with;
   - its `--doc-only` cases are the draft tool's own;
   - its word count is capped; raise a cap before dropping a word that carries a rule.
3. **Find the tools.** The guide's `sh` line resolves `$core` to `$SOVA_SPEC_CORE` when it is set, else to
   `<agent dir>/extensions/spec/core`, where `pi-config/install.sh` links these tools. A host sets
   `SOVA_SPEC_CORE` to the copy of these tools it runs (Sova: the chat's own copy of its code), so the guide's
   text never changes while the tools it names follow the host; `spec-guard.ts`'s `coreDir` reads it the same
   way. The agent runs only that trusted copy. A copy inside a
   project is foreign code, never run without asking; the installed extension is the only supported way to run the tools.
3a. **The writing procedure.** The short part tells the agent to read `$core/../WRITING.md` before its
   first edit that changes behavior. If it hasn't (a read tool on a file named `WRITING.md`, or a shell
   command that prints one), the session's first `[spec census]` note of any kind carries it, whole,
   after the digest, headed `Writing procedure (once; also at <path>)`, read from the trusted tools'
   copy (a one-line pointer when that file is missing); with align on, the go-ahead's result carries
   it after the Agree step if it comes first. A main chat's first tool call touching a draft holding an
   agreed list (`agreed.md`) carries it too, attached to that tool result before the next step: a plain
   search of the call's input text and its result text for `.sova/spec/drafts/<name>` (the drafts folder
   alone standing for any draft; a relative path tried under the call's folders — its cwd, `cd`, `git -C`,
   `--root`, an edit's folder — and every active worktree the chat tracks, deduplicated and capped), or running the draft tool on the named draft (with `--root`) or the
   `spec` tool with that `draft` argument. A path named by accident only hands it over early. That
   draft-touch hand-over is a main chat's alone, never a worker's; it does nothing for a draft without an
   agreed list, once the chat read `AGREED.md` or was already handed the procedure, or with spec off. It is said once per chat: a compaction re-arms it, and a
   reopened session restores whether it was told from its branch since the last compaction. It never
   enters the system prompt or the `<mode>` section, so a Claude Code chat never restarts for it.
3b. **The agreed list's procedure.** In a chat, `AGREED.md` follows the writing procedure in the same tool
   result (census note, align go-ahead or draft touch), headed `Agreed list procedure (once; also at <path>)`, with the same pointer when the file is
   missing. A compaction re-arms both. The list, first wording, worker hand-out and reports are the chat's to
   do; Sova enforces the end check before the done mark: when spec mode and End review are on, a listed
   draft holding both `agreed.md` and `first-wording/` (not official, and not documentation-only) must have
   a non-empty `reports/check.md` (existence and size only, never read; `server/merge-readiness.ts`), and
   drafts without both, documentation-only drafts, work exempt from drafts and chats with spec off or End
   review off mark done as before. A chat taking over work that is already built runs the check (§3) before changing any code, whatever the reports
   say. Only after the check has reported, before showing differences, the chat fixes a difference that only misses an
   agreed line and is simple to fix when it makes sense (restores agreed behaviour, no trade-off, lost feature or
   cost; if unsure it is simple it goes on the card); not simple, so on the card: it changes how saved data is kept,
   rebuilds a page or flow, or removes something that was built. If the user asked to see differences first (e.g. "don't
   change any code yet, show me first"), everything goes on the card and the chat fixes nothing automatically.
   The checker still reports every difference (simple or not), and someone other than the fixer rechecks what
   each fix touched (the check's worker where one ran updates `reports/check.md`, before done). Only differences
   that cannot be met, would cost something, or need the user's choice between agreed and built go on the card.
   The reply says plainly what was built and lists what it changed back under **Fixed back to what you agreed**,
   naming in a few words any reason a worker's report gave for building a difference differently so the user can
   still prefer the built way. The prompt paragraph (`SPEC_AGREED_PARAGRAPH`, 162 words, cap 180) says after the
   check, fix simple differences, recheck, and say what changed back; it keeps "never build a workaround and call it met"
   and that a draft begun without a list finishes as it began, with no list or check. The chat marks the branch done in the
   reply that shows the differences (the card, or with align off the reply itself): each differing promise first says what was built, then the fixed sentence, and the mark's
   line is `checked; N differences not settled` (1: `checked; 1 difference not settled`), N counting every difference not
   settled, answered-but-not-applied ones included. The card stays open and is optional: Sova never holds the mark,
   readiness or Land for card answers. The chat acts on the answers only once the card is finished: every question
   answered, or the user says to go ahead with what they answered; until then it changes no promise and sends no fix,
   before or after a landing. On this card a bare go-ahead accepts nothing: it means go ahead with what was answered.
   Never accept_all here unless the user says to accept them all. Land answers nothing. The procedure's three-row table
   covers accept (the promise says only what was built, with the decision and the agreed-list line), change (back to a
   worker, briefed with the agreed line; the promise keeps what was built and the fixed sentence until someone other
   than the fixer has checked again, updated `reports/check.md` and found that it matches; one that still differs is a
   new question) and left open (as marked). The chat records each change on the card with align's `fix` op (`sent`,
   `fixed`, then in a later call `matches` or `differs`; `mode/README.md`), which is all the Spec tab has to go by; with
   align off the same rules hold and nothing records it. Then it marks done again with the new count. While the branch's
   landing is queued or checking it changes no promise, since the approval pins the drafts; after a landing answers are
   follow-up work, on the same branch while its folder is there, else on a new one, and a change of words alone takes no
   mark. The fixed sentence is `It was agreed that <what was agreed>; this
   is not settled yet.` with `<what was agreed>` one sentence; `core/open-difference.mjs` matches only that exact
   pattern word for word, even hard-wrapped at single line breaks or inside a list item (never across a blank line,
   and never ordinary words like unanswered or unsettled), and an agreed stamp stays, shown older than the text
   only when it is there. The fixed sentence is only for an agreed line (`You said` or `You accepted`); a change to
   a choice left to us (`Left to us`) is not an agreed line and belongs under **Choices made**, not as a question on
   the card.
   All of this is governed by the normal per-computer **End review** setting (`end-review.json`,
   `mode/end-review.ts`, on by default): off, the done gate is skipped, the prompt paragraph
   (`SPEC_AGREED_PARAGRAPH_OFF`) and the hand-over say not to run the end check or show a differences card, and the
   affected promises are compared through `spec_review`; the list, first wording, hand-out and reports still run,
   and the prompt paragraph keeps its agreed-list steps (including the read instruction covering checking or
   finishing work with an agreed list and "A small change is one line").
4. **Census while working.** After each tool call (bash included), `CensusHook` compares `git status`.
   - Tools that cannot write are skipped by name (`CENSUS_SKIP_TOOLS`). A skipped call doesn't move the
     baseline.
   - Only changes made during the session's own calls count; changes between calls, a worker's commits
     included, are silent. A failed or denied call closes its census call too.
   - The census runs on the hook's own node, not the `node` on PATH.
   - The digest's "No draft yet" line prints once per session per work tree; a census that can't run is said
     once per cause per work tree, naming its stderr error line, a timeout, or the exit code.
   - At the first call after the last edit (a call that can write but changed nothing of the session's
     own), `unreadStep` ranks the touched foreign § by the changed lines (`census --changed --related`)
     and says the unread line once per set of landed §; § the session ran `sova-spec.mjs read` on, or read
     with the `spec` tool, drop out. This replaces the census the guide used to ask for by hand before finishing.
   - `PI_SPEC_CENSUS_HOOK=0` turns the census off.
5. **Agree, with align on too.** The user's go-ahead on an alignment is the spec's Agree step. The
   `align` result that records status implementing tells the agent to write each decision that changes
   behavior as a promise in a draft and run `sova-spec-draft.mjs agree` (it stamps `agreed: {by, at, source}`
   and, for records with no code, records doc-only evidence and promotes them when promote's plan is
   clean), before any code. The build updates the same records. `promote` notes `agreed-kept-on-change` when a later
   change edits an agreed record's numbers or backticked tokens and keeps the old `agreed`.
   A card of differences gets other words (`differenceRecordsText`), once every question is answered or on a go-ahead with
   some open: record each answer once, when its promise gets its settled words, not before any code.
5a. **Where the go-ahead is.** `spec-agree.ts`: before each tool call of a session that is not a worker,
   Sova's mode engine sets `SPEC_AGREE_SOURCE` to `pi-session:<session id>#<entry id>` of the latest user
   message while spec is on (and clears it while off), so the bash tool's `agree` records it as
   `agreed.source` (the tool refuses a `--source` that differs from a set variable, and a description). The subagents spawn path puts the same reference in each spec-on worker's environment,
   in `SPEC_AGREE_SOURCE` and in `SPEC_AGREE_GIVEN` (empty when it has none). Only `SPEC_AGREE_GIVEN`, which no
   session writes for itself, makes a process a worker: after an in-process `/reload` a session's own
   `SPEC_AGREE_SOURCE` is never read back as a given reference. A worker relays what it was given unchanged
   and never derives one from its own messages; the draft tool refuses any `--source` from a worker given none.
6. **Workers.** The subagents extension listens for the session's mode event. While spec is on, a
   code-writing worker gets these:
   - its mode prompt: the spec block plus `SPEC_WORKER_NOTE`, or, when that prompt doesn't carry the
     block, the generated brief;
   - its census: `spec-worker.ts` (every worker is a pi worker, a Claude Code one included).
   - a finished code-writing worker's completion ends with one line naming the § its own changes landed
     in.

   Any worker that gets the spec block, read-only ones included, and whose work tree holds a listed draft also gets the agreed hand-out: the
   list and the rules end its system prompt, the promises follow its brief. What it was given is kept in
   `<agent dir>/spec-hooks/agreed/`, named to it in `SOVA_SPEC_AGREED_FILE`, for the watch, a resume and a
   successor. A team whose members' work tree holds a listed draft is briefed by its coordinator in Sova's
   standard team briefing (the normal briefing mode setting is in the subagents README). With no list, a worker's prompt, brief and answer are
   what they were; only that file and its variable are there.
7. **Merge.** A recorded worktree merge names the changed files no claim maps and any draft records
   left behind.
   - Git merges `manifest.json` and `claims/*.md` through the drivers.
   - If a driver refuses, the procedure in `../PROMOTE.md` applies: take master's whole spec with
     `git checkout --no-overlay`, then promote the branch's drafts again (with records beside each claim
     file, format 2: only the areas that clashed).
   - After every merge (each time HEAD moves) the census note asks the core (`records`) whether the spec
     now holds records both ways, and if so gives the one command that finishes it (`layout-mixed`); the
     merge queue checks the same before each merge commit and finishes it with `merge-manifest --write`.

## Finishing review in Sova

`WRITING.md` directs the chat or its spec writer to compare each affected promise before landing. With spec on (and only then: the tool is registered inactive and added only while spec is on, never listed with spec off), `spec_review` records `intent` separately and opens a comparison with `begin` (root, draft when applicable, §id, any implementation files beyond the promise's own list). Report the version returned, the finding and `unchanged`, `updated`, `stale` or `disagreement`. A changed promise or implementation requires a fresh comparison. This is the caller's session history, not draft evidence, a promotion or a landing check. The read-only `spec` tool is unchanged.

## The merge driver, once per clone

```sh
git config merge.sova-spec-claims.driver \
  'node pi-config/extensions/spec/core/sova-spec-draft.mjs merge-claims --root . --base %O --ours %A --theirs %B --path %P --write'
```

`.gitattributes` routes `.sova/spec/claims/**/*.md` to `merge=sova-spec-claims`. Worktrees share the
clone's config. Without the driver, Git falls back to its line merge. Sova's spec is in format 2, so
`manifest.json` and the record files have no driver; a format 1 project also routes `manifest.json` to
`merge=sova-spec-manifest` (DRAFTS.md). A branch from before Sova's conversion still names that driver in
its own `.gitattributes`; the driver refuses the format 2 `manifest.json`, so the merge stops with a
conflict that `merge-manifest --write` finishes.

## Where the requirements live

| Piece | Claim |
|---|---|
| What the guide teaches about reading | §tools.spec/mode-reading |
| The writing procedure's hand-over, and `AGREED.md`'s | §tools.spec/writing-on-demand |
| Keeping what the user agreed | §tools/spec-agreed and the H2s under it |
| The census note | §tools.spec/census-note |
| The unread line after the last edit | §tools.spec/unread-landed |
| The census's ranking by changed lines | §tools.spec/census-rank |
| A turn ends when the model stops | §tools.spec/no-turn-end-check |
| Workers get the minor modes | §chat.mode-menu/workers |
| The merge note | §chat.worktrees/merge-card |
| The tools themselves | the H2s under §tools/spec |
