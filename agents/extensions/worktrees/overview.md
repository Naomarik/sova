---
watches: ["pi-config/extensions/worktrees/**", "server/worktrees-state.ts", "server/git-diff.ts"]
alsoUpdate: ["pi-config/extensions/worktrees/README.md"]
---
# worktrees

The git worktrees a session works in: the parent agent's `worktree` tool (create, attach, detach, merge, land, reorder, done, undone, list),
kept in the session's `worktrees` entry. Workers may start only in the session cwd or an active tracked worktree,
and each merge becomes a card.

## What lives here

- [`README.md`](../../../pi-config/extensions/worktrees/README.md).
- Tests: `cd pi-config/extensions/worktrees && node --test state.test.ts git.test.ts spec.test.ts landing.test.ts landing.integration.test.ts served.test.ts mark.test.ts own-drafts.test.ts followed.test.ts set-aside.test.ts safety-net.test.ts && node tests/run.mjs`.

## What Sova relies on

- The session's `worktrees` custom entry: the tracked set, a whole snapshot, newest on the branch wins. Its
  `worktree-merge` extension message is the merge card. Sova reads both, and so does the subagents spawn gate.
- `state.ts` (builtins only): the entry, its fold and the merge card's details. `server/worktrees-state.ts`
  imports it, as do the server's worktree and readiness modules
  (`git grep -n "extensions/worktrees/" -- server`).
- `git.ts` (builtins only, git by argv): the extension's own "is this branch merged" probe, and the
  one review-base rule both diff engines share: `reviewBase(git, root, {head, branch, tracked})`
  (tracked base branch → master → main → origin/HEAD's branch, each skipped when it is the current
  branch or shares no history; a merged branch via `mergedReviewBase`; else the tracked created-from
  commit; else a refusal kind `detached | on-base-branch | no-history | no-base`) and
  `REVIEW_LIMITS` (git timeout, file cap, patch and untracked caps). `server/git-diff.ts` and
  show-changes' `git.ts` both import them (§chat.changes/endpoint, §chat.changes/show-changes-tool).
- `git.ts` `runGit`: a git killed, timed out or never started answers `NO_ANSWER` (-1, own-drafts.ts), never 1, which is
  git's own "no" to several questions. `probeMerge`, `branchInTarget` and `defaultTarget` throw on it; keep nothing made of it.
- `followed.ts` (builtins only, git through a passed runner): `onlyFollowed`, the one proof that a branch holds no commit
  of its own though its head moved past its base: its whole reflog, every move onto its target by name or that target's
  upstream. `probeMerge` uses it (`merged` is what a label or a merge record reads, `inTarget` git's ancestry alone;
  deleting a branch asks `branchInTarget`, which never reads the proof), and so does every reading of the server that says merged: `server/project-worktrees.ts`,
  `merge-readiness.ts`, `removed-worktrees.ts`, `worktree-retire.ts` (the ledger's `noCommits`, worked
  out once a removal is decided; `worktree-cleanup.ts` never asks it). Labels only: no removal and no branch deletion may rest on it. A kept answer resting on it stamps the
  branch's reflog and the repository's `config` too: a reflog expires with no ref moving.
- `own-drafts.ts` (builtins only, git through a passed runner): which spec drafts are a branch's own (`ownDrafts`:
  carried uncommitted, or added or changed since it left the target; never a draft the target already has, even one
  the branch edits) and which conflicts a landing resolves itself (`draftsOnly`, `nonDraftConflicts`: draft files
  alone). The one rule for every landing to the main branch: `spec.ts` `landDocs` and `git.ts`
  `mergeKeepingTargetDrafts` use it, and Sova's merge queue imports it (`server/merge-queue/`), so a change to it is
  a change to both: run the queue's tests too.
- `draft-files.ts` (builtins and `spec/core/layout.mjs` only): which files in a draft's folder are the draft's (`draft.json`, `base/`, `spec/`,
  `evidence/`) and every copy of a folder that keeps to that. An agreed list (`agreed.md`), a first wording
  (`first-wording/`), reports (`reports/`) or anything else beside them is never read by a landing, never counts as a
  change or an uncommitted file in any project, stops nothing whatever state it is in, and is never lost: a copy that leaves it out is put back file by file
  (`putBackDraftParts`), never by deleting the folder. A folder is no draft only when `agreed.md`, `first-wording/`, `reports/` and its ignore file are all it holds (`onlyKeptBeside`).
  Sova's server imports it (`spec-drafts-state.ts`, `draft-carry.ts`, `spec-draft-writer.ts`, `merge-queue/`): a new
  copy, restore or reading of a draft's folder goes through it.
- `set-aside.ts` (builtins only, git through a passed runner that applies `env`): `setAsideDrafts`, the one step
  every landing to the main branch takes first: the draft folders tracked at the branch's head that the target doesn't
  track leave Git in one guarded plumbing commit ("Spec drafts set aside for landing: <names>"), the files kept in the
  folder with an untracked self-ignoring `.gitignore` (`*`); busy (nothing changed) when the head moved or the index is
  locked. The queue's Land and `plainMerge` (`force`, so an uncommitted draft edit is taken) call it; the queue imports it.
- `git.ts` `mainBranch`: the one rule for which branch is the main one (the queue's target, else origin's HEAD
  branch, else `master`, else `main`); `plainMerge` and the merge report use it (`defaultTarget`, master else main,
  stays for the tool's other defaults, so a project without a spec behaves as before).
- `git.ts` `mergeWorktree` into the main branch (`targetDrafts`), after `plainMerge` set the drafts aside: a branch
  whose drafts still differ from the merge base's gets a merge commit keeping the target's spec drafts folder
  (`mergeKeepingTargetDrafts`), less an old draft the branch removed whole (q8); an old draft it edited is left out and
  named (`draftsLeftOut`, `leftOutText`). A branch whose history carried drafts never fast-forwards the target.
- `spec.ts`: when a merge is recorded, it adds the landing's spec warnings to the merge note (changed files no claim
  maps, draft records left behind, hand-resolved §, orphaned evidence), in any project with a spec, mode on or off.

- `landing.ts` (builtins only): the user's go-ahead typed in the branch's own chat, `<state root>/landing.json`
  (`by: "owner-chat"`, with `withoutSpecs` / `withoutReview` as said, and the drafts as they were,
  §chat.worktrees/landing-answers). `worktree land` writes it (only on the user's newest message, read by
  `typedGoAhead`, and never one a sent marker names, `newestUserMessage`, §chat.worktrees/land-own-word); Sova's
  merge queue reads each new record once and approves the branch at that commit only when the named chat's saved
  conversation bears it out (`server/merge-queue/ingest.ts`, `typed-word.ts`, `typed-check.ts`): the tool's own `land`
  result (`details.landing` with that branch and commit, or with exactly the record's `set` of branches) on its active
  branch, the user's newest message before it read by those same two functions, a chat working on every branch, each
  message taken once. A set's landing order and `order` come from that result (never the record), the user's words over
  them (`userOrder`); a set is queued whole or not at all, and only with each branch marked done. `worktree reorder`
  writes a `by: "chat-reorder"` record whose `details.reorder` result (`{id, set, order?}`) the queue checks the same
  way, with no user word. So the results' `details.landing` and `details.reorder` shapes, `landingSetOf`, `reorderOf`,
  `userOrder` and both functions are a contract with the queue (`typed-word.ts`, `typed-check.ts`, `ingest.ts`): change
  them together; the older single-branch result shape stays readable (a chat keeps its code until it reloads).
  Older records of other kinds stay readable. Only in a repo the merge queue serves: there `worktree merge` into the
  queue's target is refused; in any other repo `merge` into main is plain and `land` is that same plain merge, recording nothing.
- `mark.ts` (builtins only): `worktree done` / `undone`, the chat's own word that a branch's work is finished. The tool
  posts `{action, path, branch, commit, unchecked?}` to `<SOVA_URL>/api/worktrees/mark` with the operator token and
  the chat's caller key (`x-sova-caller`, which alone says who asks). The server keeps the mark, checks ownership,
  and answers `{ok, state, text}` / `{ok: false, error}`, which the tool prints. The server imports `MARK_ROUTE`,
  `UNCHECKED_MAX`, `MarkRequest`, `MarkAnswer` and `parseMarkRequest` from here, so the route and both shapes are a
  contract with it: change them together. The result's `details.mark` (`{action, branch, commit, state, unchecked?}`)
  is read too.
- `setup-rule.ts` (builtins only): what makes a branch a setup branch (the pipeline sections of `.sova/project.json`,
  a required service, the release playbook folder), its one home: `server/merge-queue/setup-branch.ts` re-exports it
  for the land gate and trials. Unserved, `merge` and `land` refuse a setup branch (merged only from its Setup card,
  after a passing trial), and refuse when Git can't tell.
- `served.ts` (builtins only): `<state root>/merge-served.json`, which repos the merge queue serves (`{v: 1, at, roots:
  [{root, target}]}`), written by the server alone (`server/merge-queue/served.ts`, which imports its name and type from
  here) and read afresh by `merge` and `land`; every chat Sova starts has `SOVA_CHAT_STATE_ROOT` (server/chat-host.ts); neither that nor `SOVA_CHAT_SOCK` (a terminal): not served; the socket alone, or a file absent or damaged: served (fail closed).

`create <name>` runs `git worktree add -b feat/<name>` at `<parent of the main checkout>/.worktrees/<repo>-<name>`
(AGENTS.md's worktree rule) and tracks it, so workers may start there. The dev watcher doesn't watch this directory: an edit reaches a running server only at
its restart.

- One form, the slim one (`WORKTREE_DESCRIPTION`, `WORKTREE_GUIDELINES`, `worktreeParameters`), whatever the
  `slim-tools` flag says: workers never load this extension, so only main chats and the pi terminal read it.

## When you change it, also update

- The tool's description, guidelines or a parameter: run `server/modes/slim-tools-budget.test.ts` (a main chat's size).

- The entry or the merge card's details: the README and Sova's readers in the same branch.
- `git.ts`'s `reviewBase`, `mergedReviewBase` or `REVIEW_LIMITS`: show-changes' tests too
  (`cd pi-config/extensions/show-changes && node --test git.test.ts`) and `server/git-diff.test.ts`; the
  tool and the viewer must keep choosing the same base and limits.
- `land-word.ts` (what reads as "land it", re-exported by `landing.ts`; the browser bundles it, so it imports nothing):
  the page refuses text an extension or a card's view offers by the same words (`saysLanding`, `src/lib/offered-text.ts`),
  and it knows by their start the lines the page composes from picks (`shared/transcript-cards.ts` `cardPickLine`,
  `src/lib/align-picks.ts` `picksMessage`): change them together.
- `landing.ts`'s file shape: the merge queue's reader (`server/merge-queue/ingest.ts`) in the same branch.
- `setup-rule.ts`: the merge queue's land gate and trials follow it (`server/merge-queue/setup-trial.test.ts`).
- `served.ts`'s file shape or name: its writer (`server/merge-queue/served.ts`) in the same branch.
- `mark.ts`'s route or shapes: the server's mark route in the same branch.
- `spec.ts`: [modes/spec](../../modes/spec/overview.md) (its MODE.md row).
- `followed.ts`: `server/empty-branch-labels.test.ts`, which holds every place that says merged to one answer.
- `own-drafts.ts`, `set-aside.ts` or `draft-files.ts`: the merge queue's use of it (`server/merge-queue/`) in the same branch.
