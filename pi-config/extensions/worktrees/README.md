# worktrees

The git worktrees a session works in, kept in the session itself. Spec: `§chat/worktrees`.

## Contract

| Surface | Shape |
|---|---|
| Entry | `custom` entry `worktrees`: `{version: 1, trees: TrackedWorktree[]}` (`state.ts`), the **whole** set, appended on every change; `restoreActive(branch)` reads the newest usable one, so tree navigation, forks and rewinds move the set with the branch. A tree: `path` (canonical top level), `branch`, `base` (the commit it was created from, or its fork point from the default branch when attached), `baseBranch?`, `status` (`active` \| `dropped` \| `merged`), `merge?` (`{target, sha, at, how: "tool" \| "detected"}`), `session` (the id that created or attached it; another id means it was inherited, i.e. shared), `how` (`created` \| `attached`), `at`. Opening a session writes nothing. |
| Tool | `worktree {action, name?, base?, path?, paths?, order?, target?, withoutDocs?, unchecked?}`, the parent agent's only: `create` (`git worktree add -b feat/<name>` at `<parent of the main checkout>/.worktrees/<repo>-<name>` unless `path`; each main-checkout spec draft holding a record not yet official that carries `agreed` is copied whole into the new worktree's drafts, unless one of that name is there, so it becomes official when that branch lands; an agreed list, first wording or reports beside it go along, and one that can't be copied stops nothing; the main checkout keeps its copy, `carryAgreedDrafts` in `spec.ts`), `attach` (a worktree's top level; another session's is fine), `detach` (status `dropped`, nothing deleted), `merge` (into `target`, default `master`, else `main`; the branch's spec drafts are made official on it first, see **Merges**; into a branch that isn't the default one the tool first asks Sova's server whether they may be, the mark route's `official`, and a refusal, or no answer, merges nothing: not while their review is owed; not asked with `withoutDocs`, with no draft there or outside Sova; in a repo Sova's merge queue serves (see **Served**), a merge into `master`, `main`, the main checkout's branch, the queue's target or its declared target (`.sova/project.json` `merge.target`, as the main checkout's HEAD or that branch commits it) is refused: branches reach it only through the queue; in any other repo it is a plain merge), `land` (on the user's go-ahead typed in this chat, "land it": in a served repo it queues the branch in Sova's merge queue ("skip review" in it: `withoutReview`, no review step); in any other repo it merges the branch into the main checkout's branch (else `master`/`main`) as `merge` does, its spec drafts made official first unless the user said "without its specs", and records nothing; either way only when the user's newest message says to land or merge, `typedGoAhead`, and the user typed it: one a `sova-overseer-sent`, `sova-baton-sent` or `sova-session-sent` marker names is refused, `newestUserMessage`; the branch at its head, nothing uncommitted; default the worktree the session's folder is in; `paths`: several worktrees in one go-ahead, in landing order, 1st first, all in one repository, each at its head with nothing uncommitted, and `order` (`strict`: each holds the next in line while it is fixed; `any`: others may pass), the user's own words over the chat's choice (`userOrder`: "in order", "any order", "land a then b"), one branch strict only on the user's word ("land it in strict order"); served, one record names the set; unserved, each is merged in order and a refusal stops the rest), `reorder` (`paths`, two or more, `order?`: this chat's waiting branches in the merge queue in a new landing order, or switched between in order and any order, no new user word; served repos only; one record, `by: "chat-reorder"` with an `id`; the queue moves them only among the places they already hold), `done` / `undone` (the chat's own word that a branch's work is finished, or taking it back; see **Done mark**), `list`. git runs by argument list (`git.ts`, `execFile`), never a shell. Local sessions only. No command, no pane control. |
| Sandbox | While the session's sandbox is on (`sandbox:state`), `create`, `attach` and `merge` ask the user (`ctx.ui.confirm`); declined or no UI changes nothing. The sandbox makes every active worktree writable and its `.agent` read-only. |
| Event bus | `worktrees:state` (`{version: 1, active: string[]}`) on `session_start`, `session_tree`, every change, and in answer to `worktrees:discover`. The sandbox listens. |
| Served | `served.ts`. Which repos Sova's merge queue serves, `<SOVA_CHAT_STATE_ROOT or <agent dir>/sova>/merge-served.json` (`{v: 1, at, roots: [{root, target}]}`, each `root` a main-checkout root, realpath'd, `servedKey`), written by the server alone (a project on its Projects list whose merge setup is done and whose queue is switched on); the server imports `SERVED_FILE_NAME` and `ServedData` from here. `merge` and `land` read it afresh each call with the repo's main-checkout root (the folder above `git rev-parse --git-common-dir`), `queueServes` in `index.ts`: no `SOVA_CHAT_STATE_ROOT` → not served; the root listed → served (its `target`); not listed → not served; the file absent or damaged → served (fail closed). The tool's description and guidelines name no queue: they defer to the per-turn Sova landing note the server adds for each repo. |
| Setup branches | `setup-rule.ts` (builtins only): the one home of what makes a branch a setup branch, one that changes `.sova/project.json`'s `merge`, `release` or `deploy` section (a service only when a merge check requires it) or a file of the release playbook folder, read from Git at the two commits. Sova's merge queue imports it for its land gate and dry runs (`server/merge-queue/setup-branch.ts` re-exports it). Where no queue serves the repo, `merge` and `land` refuse a setup branch: "This branch changes the project's setup: press Merge Branch on its Setup card, which needs a passing dry run first. Nothing was merged." When Git can't tell, they refuse too (fail closed). |
| Landing answers | `landing.ts`. The user's go-aheads, kept in `<SOVA_CHAT_STATE_ROOT or <agent dir>/sova>/landing.json` (`{v: 1, goAheads: [{branch, commit, session?, at, by, withoutSpecs?, withoutReview?, in?, drafts?, set?, order?, id?}]}`), written by `worktree land` for the user's typed go-ahead (`by: "owner-chat"`; several branches: one record, `set` each branch at its commit, `branch`/`commit` the 1st's) and by `worktree reorder` (`by: "chat-reorder"`, `set` in the new order, `id`). Sova's merge queue reads each new one and queues that branch at that commit only when the named chat's saved conversation shows it: `worktree land`'s own result for that branch and commit (its `details.landing`) on the chat's active branch, and the user's own newest message before it read by `newestUserMessage` and `typedGoAhead` (`land-word.ts`; a line Sova composed from a card's or an alignment's picks is never the user's word), with the flags that message says, once per message (`server/merge-queue/ingest.ts`). The result, `details.landing`, is `{branch, commit, withoutSpecs, withoutReview, via?, order?, set?}` (`LandingDetails`; `set`: `[{branch, commit, position}]`, 1st first, present for several); the older shape (no `set`) still reads, as a set of one (`landingSetOf`). The set's landing order and `order` are taken from that result, never from the record, the user's words over them; a set is queued whole or not at all, and only when each of its branches is marked done by the chat. A reorder is queued when the chat's own `reorder` result (`details.reorder`: `{id, set, order?}`, `ReorderDetails`) with the record's id and branches is on its active branch; it needs no user word. A record written any other way is never queued. Other `by` values are older records, still read; an older file's `notYet` and `docsEntries` lists are ignored. Every writer holds `<file>.lock` (made with O_EXCL; a writer waits up to 5 s, and a lock older than 10 s is taken over) while it re-reads, merges and replaces the file (`withLandingLock`). |
| Done mark | `mark.ts` (builtins only). `worktree done {path?, unchecked?}` marks a branch done at its head commit, `worktree undone {path?}` takes the mark back; default the worktree the session's folder is in. The tool refuses, asking nothing, a worktree on `master`, `main` or the default branch, a name the session doesn't track, and for `done` any uncommitted file (what is kept beside a draft, `agreed.md`, `first-wording/` and `reports/`, never counts as uncommitted, whatever Git tracks or ignores; `draft-files.ts`, `spec/core/porcelain.mjs`). With End review and spec mode on, Sova's server also refuses the mark until each changed promise, each agreed line and the journey has a current review in the work's own record, for every draft that hasn't landed (on the work's record, or as the default branch's own committed spec says it; neither a receipt nor being official in its own branch is a landing) and holds both `agreed.md` and `first-wording/`, one that changes no promise included; no written report counts. A draft that lost its list or its `draft.json`, or holds something of the wrong kind or that can't be read, is refused by its name. The mark names the drafts it covers, and stops standing while another one there needs its review. Otherwise it asks Sova's server, `POST <SOVA_URL>/api/worktrees/mark` (`MARK_ROUTE`) with the operator token (`SOVA_TOKEN`, else `<agent dir>/sova/auth-token`) and the chat's own key (`x-sova-caller: $SOVA_CALLER_KEY`): `{action, path, branch, commit, unchecked?, call?}` (`MarkRequest`; `call` is the tool call's id; `unchecked` is one line of what the chat didn't verify, at most 300 characters, `cleanUnchecked`). The server keeps the mark, decides who owns the branch (the key alone names the caller) and answers `{ok: true, state: "ready" \| "done" \| "blocked" \| "cleared" \| "official", text, covers?}` or `{ok: false, error}` (`MarkAnswer`; `covers`, the drafts it covers by name, is there only where it was asked whether work was reviewed). The tool prints `text` as its answer, with `details.mark` (`{action, path, branch, commit, state, unchecked?, covers?}`), and throws `error` as its error. A chat with no `SOVA_URL` or key marks nothing (`NOT_IN_SOVA`). Nothing retries. The mark approves nothing. The server imports the route, the shapes and `parseMarkRequest` from here. |
| Merge card | `custom_message` `worktree-merge`, `display: true`, content the one line the model reads (`mergeNote`: "Merged feat/x into master at abc1234, 5 commits, +120 −30"; a detected merge's spec warnings follow it), details `WorktreeMergeDetails` (`path`, `branch`, `target`, `sha`, `commits`, `added`, `removed`, `fastForward`, `how`). Sent with `triggerTurn: false`: pi holds it to the end of the running turn. The TUI draws it with `registerMessageRenderer`; Sova renders it as a merge card. |

Merges: `worktree merge` records one directly. First it makes the branch's own spec drafts official on
the branch (`landDocs` in `spec.ts`): the draft tool's `land --draft <name>… --write` at the branch's
head, then one commit of exactly the spec files it wrote, with its message and the trailer
`Sova-Spec-Landing: worktree-tool`, and the answer says so with its counts. A draft is the branch's own
(`own-drafts.ts`, the one rule Sova's merge queue imports too) when the branch carries it uncommitted,
or adds or changes it since it left the target; a draft the target already tracks (an old draft
committed on the main branch), edited or not, is never landed, read or changed. Into the repo's main
branch (`mainBranch` in `git.ts`: the queue's target, else origin's HEAD branch, else `master`, else
`main`), the branch's own drafts in Git are first set aside (`setAsideDrafts` in `set-aside.ts`, before
the docs commit, and also with `withoutDocs`): one commit on the branch, "Spec drafts set aside for
landing: <names>", takes those folders out of Git, the files stay in the folder, each with an untracked
self-ignoring `.gitignore` (`*`), and the draft lands as it is on disk, committed or not, an uncommitted
edit of a landed draft included. Every own draft is then kept local the same way and carries its landed
receipt (its new `promotions`) in its own `draft.json`, so the folder reads clean and a later catch-up
with plain Git leaves it alone; the chat edits a kept draft in place, with no commit, and the next merge
makes the newer text official. Into another branch no draft goes in the docs commit: an own draft whose
`draft.json` Git tracks keeps its receipt in the receipt store, `<git-dir>/sova/landed-drafts.json` in
the worktree's own Git dir (`{drafts: {NAME: {promotions?, landed?}}}`, the file Sova's merge queue
writes too; the draft tool reads it with `draft.json`), and its `draft.json` is put back as it was. A
project with no spec, a worktree with no draft of its own, or a merge that can't run anyway gets no docs
commit. When the spec has uncommitted changes outside the drafts (`spec-uncommitted`, checked whatever
the drafts), `land` refuses, the folder is busy (a commit arrived during the set-aside), or the docs
commit would clash with what landed on the target meanwhile (the commit and the set-aside are taken back
and the own drafts put back byte for byte; what a chat keeps beside a draft, its agreed list `agreed.md`, `first-wording/` and `reports/`, is never read, copied or touched, `draft-files.ts`, and never counts as uncommitted, `spec/core/porcelain.mjs`), nothing is merged or changed and the answer names what
doesn't fit: the chat fixes its drafts (no commit needed) and merges again. `withoutDocs` skips making
them official, only on the user's word, and the drafts stay behind, not landed. Into the main branch
only the official spec arrives: when the branch's `.sova/spec/drafts/` still differs from the merge
base's (a draft in Git not set aside, an old draft removed or edited), the merge is always a merge commit
whose drafts folder is the target's (`mergeKeepingTargetDrafts` in `git.ts`: `git merge-tree
--write-tree`, the drafts subtree set back to the target's in a temporary index, `commit-tree` with both
parents), less an old draft the branch removed whole (the removal lands); an old draft it edited is left
out and the answer says "Its change to <names> was left out: old drafts on main are only changed there"
(`draftsLeftOut`). A conflict whose every file is a draft never stops it (a conflict in any other file is
refused, nothing changed); the target's checkout then fast-forwards to it, or, not checked out,
`update-ref` moves it. A branch whose commits since the target carried drafts (set aside since) is never
fast-forwarded onto the main branch: it gets a merge commit (`--no-ff`, or the same plumbing merge where
the target isn't checked out), so no commit on the main branch's own line holds a draft. Otherwise,
where the target is checked out, that checkout must have no tracked changes and the merge runs there
(fast-forward when possible, else a merge commit; a conflict is aborted). Where it is not checked out,
only a fast-forward (`update-ref`, guarded by
the old value). A merge made with plain git during a turn is detected when the run settles: each
active worktree's branch is probed at `agent_start` and at `agent_settled`
(`git merge-base --is-ancestor <branch> <target>`, and the branch has commits beyond its base), and
one that became merged in between is recorded with `how: "detected"`. A branch that only took its target
in is not one: `followed.ts` reads its reflog, and when that runs unbroken from its base and names only the
target (or its upstream) at every move, the branch holds no commit of its own and nothing is recorded.
With no such proof (a reflog expired, a move by commit id, a rebase) ancestry decides. A tool merge's card names
the target's new tip and its numbers are the target's own change. A detected card names the commit
that brought the branch in: the first commit on the target's first-parent history since the run
started that contains the branch tip (the tip itself when the target fast-forwarded through it,
shown as a fast-forward), and its numbers are the branch's own (`git diff --numstat
<before>...<branch>`), so branches that arrived together, say through an integration branch, each
show their own. A merge made outside this session's turns gets no card; Sova's pane still shows it
merged.

Spec warnings (`spec.ts`): when the project has `.sova/spec/manifest.json` before or after the
merge and the spec tools sit beside this extension (`../spec/core`), a recorded merge gives the
model one `Spec warning: …` line for each thing it can act on, from
`sova-spec.mjs foreign --base <target before> --head <target after> --landing --drafts <worktree>`
and the drafts' evidence: changed files no claim maps (spec any whose change a user sees); a draft
with records not yet official in the merged worktree or a worktree whose branch the merge brings in
(`pending`, or `conflict` never promoted; a draft of the merged worktree that isn't the branch's own,
such as an old draft on the main branch, gets no line; the merged worktree's own were left on purpose with
`withoutDocs`, since a merge makes them official first: into another branch, copy the draft into
that branch's worktree so it lands with that branch; into the default branch, they didn't land with
the code and the draft stays in the worktree's drafts folder until it lands with a fresh branch from
the default branch, never on the default branch itself; another worktree's are named with it and
land when that worktree's branch lands); a merge commit that resolved §
by hand (it differs from both parents; `git show --cc`); an evidence commit a draft names that the
branch doesn't contain (a rebase after evidence); and that the warnings could not be computed. Each
is said once: a `worktree merge` says them in its tool result and its card's message is the merge
line alone; a detected merge says them in its card's message (never the card's details, so the card
looks the same). A draft's warning is said once a session per draft and pending §, kept in memory
and cleared at `session_start`. No line names the § a merge changed, and none asks for a line in the
reply. The report is best-effort: a failure never fails the merge.

Workers never have this extension: the subagents extension refuses any copy of `worktrees` (and
`subagents`) as a worker extension. It enforces where workers may start itself
(`workerCwdRefusal` in `state.ts`, see `subagents/README.md` "Worktrees").

`state.ts` imports node builtins only: Sova's server (`server/worktrees-state.ts`) and the
subagents extension import it.

`git.ts` holds the one review-base rule and its limits, shared by the `show_changes` tool
(`show-changes/git.ts`, `hunks.ts`, `index.ts`) and Sova's diff endpoint (`server/git-diff.ts`), so
a card never opens a viewer that compares against a different base. `reviewBase(git, root, {head,
branch?, tracked?})` tries the tracked base branch, then `master`, then `main` (each skipped when it
is the branch itself, missing, or shares no history), then `origin/HEAD`, then the tracked
created-from commit ("<sha7> (created from)"); otherwise it refuses with `detached`,
`on-base-branch`, `no-history` or `no-base` (a merged branch's base is `mergedReviewBase`).
`REVIEW_LIMITS` (frozen) carries the git timeout (5 s), the 3,000-file cap and the patch and
untracked-file read caps both sides apply. Change either only with both callers; spec `§chat.changes/endpoint`.

## Tests

```sh
node --test state.test.ts git.test.ts spec.test.ts landing.test.ts landing.integration.test.ts served.test.ts mark.test.ts own-drafts.test.ts followed.test.ts set-aside.test.ts safety-net.test.ts   # the fold, the cwd rule; git, the spec report, go-aheads, the served file, the done mark's client, a branch's own drafts, setting them aside, the safety net
node tests/run.mjs                      # the extension against a fake pi: tool, approval, merge detection
```
