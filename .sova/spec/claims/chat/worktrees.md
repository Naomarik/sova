# §chat/worktrees — Session-owned worktrees
> Part of the Sova design spec · [overview](../design/overview.md)

A session records the git worktrees it works in. pi's `worktrees` extension
(`pi-config/extensions/worktrees`) keeps the set in the session's own file, the subagents
extension lets workers start only in the session's cwd or in one of those worktrees, and Sova
shows the set in the session pane and each merge the session made as a card in the transcript.
It works the same in the TUI and in Sova, for sessions Sova holds and sessions it only watches.
One shared answer says whether a branch has anything of its own left to land
(§chat.worktrees/nothing-left). Once a branch has nothing left to land and nothing is using it, Sova
retires the branch and its folder by itself (§chat.worktrees/retirement), through one removal step
(§chat.worktrees/cleanup). A branch may commit its spec drafts; Land sets them aside on it, and only
the official spec they make ever reaches the main branch, never a draft
(§chat.worktrees/drafts-never-land).

## §chat.worktrees/entry — The set lives in the session

The set is a `worktrees` custom entry in the session file. Every change appends the **whole
set**, and the newest usable entry on the active branch wins, the same rule as the mode and
sandbox entries: tree navigation, a fork and a rewind move the set with the branch. Sova reads
the set from the file itself, so it shows it for sessions it holds and sessions a TUI owns. An entry
with another version or a malformed shape is skipped, never half-read. Opening a session writes
nothing.

Each worktree records its path, its branch, the commit it was based on, its status (`active`,
`dropped` or `merged`; a merge adds the target branch and the resulting commit), and who put it
there: the session id, and `created` or `attached`. Dropped and merged worktrees stay in the set
as history. A record whose path is a project's main checkout, attached before that was refused
(§chat.worktrees/tool), is left out of every list, count and reading, with the session's file
untouched: nothing can land from it, so no row ever offers it Land.

## §chat.worktrees/tool — The `worktree` tool

The parent session's agent manages the set with one tool, `worktree`, the same tool with the same
actions in every chat Sova runs, a Claude Code chat's included, and there is no command
and no pane control for the set: the user asks the agent (the pane's and composer's Land and Remove from Queue act on the queue, §app.merge-queue/approve, not the set). Workers and team members never have the tool (it
is not in their loadout, and a worker's `extensions` may not load it). The tool runs git itself,
by argument list with no shell, locally only (a remote session refuses it).

- **create** `{name, base?, path?}`: `git worktree add -b feat/<name>` from the session repo's
  main checkout, at `<parent of the main checkout>/.worktrees/<repo>-<name>` unless `path` is
  given, based on `base` or the session cwd's `HEAD`. The branch it is based on (`base` when it names a
  branch, else the branch the cwd has checked out; none for a commit or a detached HEAD) is kept as
  its base branch, which is where git first looks for it merged (§chat.worktrees/merged-state); it
  is not the `merge` default. It is tracked as `created`. In a project with a spec, each spec draft
  of the session's checkout that holds a record not yet official carrying `agreed` (a decision the
  user made there) is copied, whole, into the new worktree's drafts, unless one of that name is there
  already, so it becomes official when that branch lands; the answer names them, and the checkout
  keeps its copy.
- **attach** `{path}`: tracks an existing worktree top level (a subdirectory, or a detached HEAD,
  is refused) as `attached`; its base is its fork point from `master` (else `main`). A worktree
  another session created may be attached. A project's main checkout can't be: "That folder is the
  project's main checkout, not a worktree. Nothing was attached."
- **detach** `{path}`: marks it `dropped`. Nothing is deleted on disk.
- **merge** `{path, target?, withoutDocs?}`: merges the worktree's branch into `target` (default
  `master`, or `main` in a repository without `master`, whatever its base branch) and records the
  merge (§chat.worktrees/merge-card). Where `target` is checked out, that checkout must have no
  tracked changes, and the merge runs there (fast-forward when possible, else a merge commit; a
  conflict is aborted and reported, changing nothing). Where it is not checked out, only a
  fast-forward is done. In a chat Sova runs, in a repository the merge queue serves
  (§app.merge-queue/served), a merge into the branch others land into (the project's declared
  merge-queue target, its `.sova/project.json` `merge.target` as committed at the main checkout's
  head or on that branch; and always `master`, `main` and the branch the repository's main checkout
  has, §app/merge-queue) is refused, with nothing changed: the answer says branches reach it only
  through Sova's merge queue, and that the user may type "land it" or press Land. In a repository
  the queue doesn't serve (its queue switched off included, §app.merge-queue/switch), nothing is
  refused for that, and no answer of the tool tells the user to press Land or type "land it": a
  merge into `master` or `main` is a plain merge like any other, with no confirm beyond the
  sandbox's (§chat.worktrees/sandbox), except a setup branch's (§app.project-setup/land-gate),
  refused below. Which it is, the tool reads from Sova's shared answer at that moment
  (§app.merge-queue/served), never from what it read when the chat started. Any other merge needs no
  recorded go-ahead. In a project with a spec, the branch's own spec drafts (by the queue's own
  rule, §chat.worktrees/drafts-never-land: a draft the target already tracks is never landed, read
  or changed), committed or not, become official first, on its branch: the draft tool's
  `land --write` at the branch's head naming each of them (`--draft`, §tools.spec/land), then one
  commit of exactly the official spec files it wrote, never a draft, with its message and the
  trailer `Sova-Spec-Landing: worktree-tool`, and the answer says so with its counts. Into the
  repository's main branch (the one rule of §chat.worktrees/drafts-never-land) the branch's own
  drafts in Git are first set aside on it, whatever `withoutDocs` says, in the one guarded commit
  "Spec drafts set aside for landing: <names>", so each lands as it is on disk, an uncommitted edit
  of a landed draft included; each own draft it made official then stays in the folder as a local
  file, out of Git, marked landed in its own `draft.json`. The answer names the drafts set aside,
  says they are kept in the folder as local files so the target gets only the official spec, and
  that a kept draft is edited where it is, with no commit, and the next merge makes the newer text
  official. A folder that is busy at that moment (a commit arrived, or git is at work there) stops
  the merge with nothing changed: "Nothing was merged: … Try the merge again." A branch whose
  commits carried drafts is merged into the main branch with a merge commit, never a fast-forward;
  one whose drafts still differ from the target's gets a merge commit made beside the checkout and
  then fast-forwarded into it, its `.sova/spec/drafts/` exactly the target's less an old draft the
  branch removed whole, and a conflict only in spec drafts never stops it. Once the tool has found
  that the target is the main branch, a merge where git can't say whether the branch changed drafts
  is refused and nothing reaches it; a docs or set-aside commit already made on the branch stays
  there for the next try. An edit of an old draft the target already has is left out, and the answer
  says "Its change to <names> was left out: old drafts on main are only changed there." With End
  review and Spec on, a merge that would make a spec draft official in a branch that isn't the one
  the project lands onto (§tools.spec-agreed/check) is refused while that draft's review is owed
  (§tools.spec-agreed/check), saying what is missing, or while Sova can't tell, saying why, by the
  draft's name where its record can't be read: nothing is made official or merged. It isn't refused
  with `withoutDocs: true`, which makes nothing official, nor in a chat Sova didn't start. A limit:
  where nothing says which branch the project lands onto, and it is called neither `master` nor
  `main`, a merge into it is refused in the same way. In a project that lands onto another branch, a
  merge into `main` or `master` is refused in the same way, and drafts are set aside for it as for
  the one it lands onto. Into any other branch, an own draft whose `draft.json` Git tracks keeps
  that file as committed and its landing's mark in the worktree's receipt store
  (§app.merge-queue/land). Drafts that don't fit (`land` refuses), uncommitted changes in the spec
  outside the drafts (whatever the drafts), or a docs commit that would clash with the target stop
  the merge with what to fix and nothing changed: the docs commit and the set-aside are taken back
  and the drafts read as they did, byte for byte. A merge that can't run anyway gets no docs commit.
  With `withoutDocs: true`, which its description says to pass only on the user's word, nothing is
  made official, the drafts are left behind in the folder and the spec warnings name them.
- **land** `{path?}` (or several worktrees, with the set's order and each one's position,
  §chat.worktrees/land-set): records the user's go-ahead, typed in this chat ("land it", "merge it"), to
  land the worktree's branch, which approves it in the project's merge queue
  (§app.merge-queue/approve, §chat.worktrees/landing-answers). One that says "in strict order"
  ("land it in strict order") records it strict (§app.merge-queue/strict-order); any other lets
  others pass. It is taken
  only when the user's newest message in the chat says to land or merge (a message that says not
  to, such as "don't merge it" or "not yet", is refused), and only when the user typed that message
  themselves: one the Overseer, a baton or another session sent is refused
  (§chat.worktrees/land-own-word); one that also says "without specs" records the go-ahead
  without the branch's specs, and one that says "skip review" ("land it, skip review") without the
  review step (§app.merge-queue/review). One that asks for a pull or merge request ("open a PR",
  "create an MR", "open a merge request", "land it as a PR") is taken the same way and lands as a
  request on `origin`'s host (a pull request on GitHub, a merge request on GitLab, whichever word was
  typed), whatever the project's way of landing (§app.merge-queue/strategies); its answer says
  "Queued {branch} at {sha} to land as a request on origin's host (a merge request on GitLab, a pull
  request on GitHub)…". The worktree is one the session tracks, or by default the
  worktree the session's own folder is in; it must be on a branch with no uncommitted files, since
  the go-ahead is for its head commit. In a repository the merge queue serves it merges nothing
  itself: the queue checks the branch and lands it, exactly as on the Land button, and the answer
  says it was queued. Its answer also tells the chat to leave the branch alone until it lands
  (§chat.merge-queue/chat-turns). The tool itself doesn't ask what is left: a branch with nothing left
  and no draft to land is refused by the queue when it reads the go-ahead, as on the Land button, and
  the chat hears that at its next turn (§app.merge-queue/approve). In a repository the queue doesn't serve it records nothing and queues
  nothing: it merges the branch into the main checkout's branch itself, exactly as `merge` would
  (spec drafts made official first; "without specs" leaves them behind), and the answer says it
  merged; asked for a pull or merge request there, it merges nothing either: the answer tells the
  chat to open the request itself, as the user asked, with `gh pr create` or `glab mr create`, after
  pushing the branch. In a repository the queue doesn't serve, `land` and `merge` both refuse a setup
  branch (one that changes the project's setup, by the land gate's rule as Sova's server answers it,
  §app.project-setup/land-gate), merging nothing: "This branch changes the project's setup: press
  Merge Branch on its Setup card, which needs a passing dry run first. Nothing was merged." When Git
  can't tell, they refuse too: "Sova can't confirm whether this branch changes the project's setup, so
  nothing was merged. If it does, press Merge Branch on its Setup card, which needs a passing dry
  run first." The tool's description and guidance name no merge queue and no Land: they say `merge`
  merges into the main branch only as the turn's Sova landing note allows, and that on the user's
  typed "land it" or "merge it" the agent commits what's left and calls `land`, which lands the
  branch the way that note says (§chat.worktrees/landing-note). They also say that when a branch's
  work is finished and committed the agent calls `done` before telling the user it is finished, with
  `unchecked` naming what it didn't verify, then does what the landing note says; that it calls
  `undone` at once if it then finds a problem; and that a new commit of real work clears the mark, so
  it calls `done` again once that work is finished. They also say that one go-ahead may cover several branches,
  the agent judging which: it lands only those it marked done, all in one `worktree land` with
  `paths` in landing order, each after the branches it builds on, `strict` when a later one needs an
  earlier one in first and `any` when they are independent, the user's own words overriding its
  choice, then tells the user what was queued, in which order, and each branch it left out and why;
  and that `worktree reorder` puts the chat's waiting branches in a new order whenever it sees a
  better one, only among the places they already hold (§chat.worktrees/land-set). `merge`'s refusal into the queue's target says:
  "When the work is finished, mark it with worktree done, then tell the user they can type "land it"
  here (or press Land)."
- **done** `{path?, unchecked?}`: marks the worktree's branch done at its head commit, the chat's
  say-so that its work is finished and committed (§chat.worktrees/ready-to-land); `unchecked` is an
  optional short line saying what the chat didn't verify. The worktree is one the session tracks, or
  by default the one the session's own folder is in. It is refused, with the reason and nothing
  kept, when the worktree is on the branch others land into (`master`, `main`, the default branch:
  nothing to mark), when the session doesn't track it, when its folder has uncommitted files, when a
  commit on the branch has a temporary subject (§chat.worktrees/ready-to-land), when its work has to
  be reviewed and isn't (§tools.spec-agreed/check), when the branch has nothing left to land, when
  the chat isn't the branch's owner, or in a chat Sova didn't start ("Only Sova keeps a branch's
  done mark…"); each refusal ends "Nothing was marked.". The mark is kept by Sova's server, which
  decides ownership and answers; the tool prints its answer as given, and nothing retries.
  `unchecked` is one line (whitespace collapsed) of at most 300 characters. Its answer says at once
  what, if anything, still keeps the branch from Ready to land, read from the branch's own facts
  only (§chat.worktrees/blocks-landing), or, where the merge queue doesn't serve the repository,
  that it reads Done. Where the queue runs the project's tests and the chat's own newest check run
  that counts for the branch failed, the answer still reads Ready to land and adds that run as a
  caution, telling the chat to take the mark back with `undone` if it is still true. It approves,
  queues and merges nothing, in any repository, and writes nothing to `landing.json`; no card
  appears in the conversation for it.
- **undone** `{path?}`: takes the mark back; the branch reads as unmarked at once. A branch with no
  mark answers so, changing nothing.
- **reorder** `{paths, order?}`: puts the chat's own branches waiting in the merge queue in a new
  order, or switches a set between in order and any order, with no new word from the user
  (§chat.worktrees/land-set, §app.merge-queue/reorder).
- **list**: the set with each worktree's status.

`detach`, `merge`, `land`, `done`, `undone` and `reorder` take the worktree's path or its branch name. Every answer lists the
resulting set.

The tool never removes a worktree: `detach` deletes nothing and `merge` leaves the worktree where it
is. A branch with nothing left retires by itself once nothing is using it
(§chat.worktrees/retirement), and it stays in the set with no folder.

## §chat.worktrees/land-own-word — `worktree land` takes only the user's own word

- `worktree land` (§chat.worktrees/tool) never records a go-ahead when the chat's newest user
  message was sent by the Overseer, a baton or another session: one that a `sova-overseer-sent`,
  `sova-baton-sent` or `sova-session-sent` marker names (§app.overseer/sent-marker), whatever its
  words. It refuses, records nothing in `landing.json`, queues nothing, and says the newest
  message wasn't typed by the user, so the go-ahead must be the user's own word in this chat (or
  the Land button, §app.merge-queue/approve).
- An extension's message (§app.extensions/name-badge) is never the user's word either: it carries the
  `sova-session-sent` marker, so the refusal calls it another session's, and its text starts
  `[from session `, which is refused as not typed by the user whatever marker it has. So is a card's or an
  offer's press marked during an alignment's wait (§chat.alignment/session-mark).
- A merge queue message (§chat.merge-queue/chat-turns) is never the user's word either, in any
  chat: it carries another sender's marker, and a message whose text starts `[merge-queue` (in any
  form, `[merge-queue]` included) or `[overseer-brief]` is refused as not typed by the user whatever
  marker it has. A chat takes this
  at its next reload.
- No note on a chat queue (§chat/topics) is ever the user's word, whatever the queue is called
  (one named `merge-…` or `land-…` included) and whoever pushed it, the merge queue's requests
  (§chat.merge-queue/requests) included: a message whose text starts `[topic ` is refused as not
  typed by the user, and so is one the batch's delivery marker (`sova-topic-delivered`,
  §chat.topics/delivery) names, whatever its words; the refusal says the newest message was sent by
  a chat queue.
- A decision's held note (§chat.merge-queue/decision) reaches the chat in the same turn as the
  user's own answer: the user's message counts as their own word, and the note never does. When the
  user's message carries the held note (its last block, starting `[merge-queue held note`), only
  the user's own words before it are read for "land it", "without its specs", "skip review" and
  the order ("in strict order", "in order", "any order", "land A then B");
  a "land it" only the note contains records nothing.
- A line Sova writes from a pick on a transcript card or in an alignment (it starts `cd_N: `, `al_N: my answers: ` or
  `al_N: take your recommendation on `) is never the user's word: a message that starts with one is no go-ahead,
  whatever the rest of it says, and no "without its specs" or "skip review" is read from such a line.
- It never looks past that message to an older one: only the newest user message counts.
- The merge queue applies the same rule again (§app.merge-queue/typed-check): it counts the go-ahead
  this action recorded only when the chat's saved conversation shows the action's answer for that
  branch and commit, after a user message that passes every rule above. A go-ahead written without
  the action, or one whose message fails a rule, is never queued.
- The same holds in a repository the merge queue doesn't serve, where `land` merges plainly
  (§chat.worktrees/tool): a message the user didn't type merges nothing.

## §chat.worktrees/land-set — `worktree land` for several branches, their order, and `reorder`

**One message, several branches.** Any typed go-ahead may cover several of the chat's branches: the
chat judges from the user's words how many ("land it", "land them", "land all", "land feat/a and
feat/b"), and no plain message is refused for covering more than one. A go-ahead for several covers
only the branches the chat has marked done (`worktree done`, §chat.worktrees/ready-to-land): the
queue refuses a set with one not marked done at the commit it lands, or under it
(§app.merge-queue/land-set). The chat commits what is left on them first, as for one branch, and
tells the user which of its branches it left out and why (not marked done, uncommitted files, a
temporary commit).

**The chat decides the order.** It gives each branch its position, 1st, 2nd, …, putting a branch
after the branches it builds on, and marks the set **in order** (each strict, holding the ones
after it until it lands or you remove it, §app.merge-queue/strict-order) or **any order** (each lets
others pass). The user's words win over its choice: "in order", "in strict order" or "one after another" make the set
in order, "any order" or "let others pass" any order (said with the verb, never in "it looks in
order"), and "land A then B" puts B after A, in order, the branches named taking the places they
had. For one branch, only the user's words make it strict ("land it in strict order"); a plain
"land it" lets others pass, whatever order the chat passes.

**One action, one record.** The chat lands the set in one `worktree land` call naming each worktree
(`paths`, at most 20, 1st first) and the set's order (`strict` or `any`). The typed-word rules hold
for the message as for one branch (§chat.worktrees/land-own-word), and each worktree must be one the
chat tracks, not on the main branch, with no uncommitted files, all in one repository: one that
fails refuses the whole call, with its reason, recording nothing. The answer names each branch's
place ("2nd feat/a · after feat/b") with its commit, and the order, and says they go to the
queue together, whole or not at all (§app.merge-queue/land-set). It writes one go-ahead record
naming the set (§chat.worktrees/landing-answers).

**Reorder.** `worktree reorder` names two or more of the chat's own branches waiting in the merge
queue, in their new order, and may switch a set one go-ahead queued between in order and any order;
it needs no word from the user, and records one entry, with its own id, that the queue checks
against this answer. Naming one branch is refused ("Only the user's own word makes one branch hold
the line. Nothing changed."). The queue moves them only among the places they already hold
(§app.merge-queue/reorder); a reorder it refuses is told to the chat at its next turn.

**Where the queue doesn't serve the repository**, `land` of several merges them into the main
branch one after another in their positions, as `merge` would, stopping at the first that can't
merge; the order words change nothing else there, and `reorder` answers "No merge queue serves this
repo, so there is no line to reorder. Nothing changed."

## §chat.worktrees/landing-note — How each repository lands, told per turn

A chat Sova runs (not a merge thread or a reviewer) learns how each repository it works in lands
from a hidden line in its turn, never from its tool's fixed wording: one line for its folder's
repository and one for each repository of the worktrees it tracks. The block starts "From Sova
(not the user's words; nothing to answer):". It is said at the chat's first turn and again only
when a repository's answer changes (§app.merge-queue/served), never at every turn; after Sova
restarts, each chat hears its lines once more. A Setup chat's block may also carry the line telling it
to read its changed manual again (§app.project-setup/chat).
- A repository the queue serves: "Landing note for {root}: branches reach {target} only through Sova's merge queue.
  Never merge into {target} yourself. When the user types "land it" or "merge it" here, commit
  what's left and call worktree land (it queues the branch; the queue checks and lands it). When a
  branch's work is finished and committed, mark it done with worktree done (naming in unchecked what
  you didn't verify) before telling them they can type "land it" or press Land; if you find a
  problem after, take the mark back with worktree undone."
- Any other repository (not a registered project, not set up, or its queue switched off,
  §app.merge-queue/served): "Landing note for {root}: no merge queue here. Never ask the user to land
  or merge a branch, and never tell them what to type or press for it. When work on a branch is
  finished and committed, mark it done with worktree done, then end by saying where it is: the branch
  and its commits; if you find a problem after, take the mark back with worktree undone. When the
  user asks in their own
  words to merge a branch ("land it" included), commit what's left and merge it into the main branch
  yourself (worktree merge, or worktree land on their typed "land it")."

A chat with worktrees in both kinds of repository gets the right line for each, and a project
listed, set up, or whose queue is switched off or on while the chat is open changes its line at the
next turn, with no reload (§app.merge-queue/switch).

## §chat.worktrees/sandbox — With the sandbox on

While the session's sandbox is on (§chat/sandbox), `create`, `attach` and `merge` ask the user
first, with the path and branch named, and so does `land` where it merges plainly (a repository
the merge queue doesn't serve, §chat.worktrees/tool); a declined or unanswerable request (no UI) changes
nothing. Every active worktree of the set is a writable root of the session and of its workers
while the sandbox is on (one under a shadowed cache stays a real root, like the session's cwd),
and its `.agent` directory stays read-only inside it, like the session's own agent dir. A worktree
whose folder is gone is left out as a root, on every platform, so a missing root doesn't stop a command
from starting. A real Bubblewrap start with one is proved on Linux; Seatbelt hasn't been run with one, so
it isn't proved on macOS. So on Linux an idle chat with its sandbox on doesn't hold its worktree from
retirement, and on macOS it still does (§chat.worktrees/retirement). A
worker's sandbox scope also carries the parent's hidden list, proxy and environment
allowlists and `browser` setting (§chat.sandbox/policy-file), so a worker on a worktree's own agent dir (§chat.worktrees/worktree-config) is never
looser than its parent because of that dir's policy file.

## §chat.worktrees/workers — Where workers may start

A worker may start only in the session's own cwd (or below it), or inside one of the set's
**active** worktrees; any other cwd is refused at spawn with a message naming the session's
worktrees. A retired worktree (§chat.worktrees/retirement) stays active in the set with no folder. A
session whose own folder is in it has it back already: the message that began its turn brought it back,
and a resume brings it back by its own check (§app.worker-restore/resume). A session working elsewhere
that starts a worker in a tracked worktree whose folder is gone, retired or not, is refused:
"Worktrees: {path} is gone: its branch landed or the folder was removed. Open a new worktree with the
worktree tool, and start the worker there." The check is one gate every start goes through: `agent_spawn`, `team_create`,
`team_add`, a team successor and `agent_resume`, for pi and Claude Code workers alike. A remote
session is not checked (its worker cwds are paths on the target). A worker the parent picks back up after a reload or a server restart is kept even if its cwd is no longer allowed: `agent_list` flags it "outside this
session's worktrees", and nothing kills it.

A **pi** worker started inside an active worktree writes only inside that worktree (and its git
dirs, §chat.sandbox/what-on-enforces) unless the session's sandbox is Off
(§chat.sandbox/states): under On its sandbox scope is narrowed to the worktree; under Subagents
only it starts under the sandbox in **write-only** confinement: its writes go only to the
worktree, its git dirs, a private scratch tmp, its chat's shared folder (§chat.sandbox/shared-folder)
and the sandbox's private copies of the host caches and toolchain homes
(§chat.sandbox/what-on-enforces). Its reads are the host's, no secret is hidden, the network is the host's (its resolver
included) and the environment is passed as it is, but for `TMPDIR` (below) and the
sandbox's own git config, `GIT_CONFIG_SYSTEM` (§chat.sandbox/git-cleanup). No policy file is read
for it, except that it gets the parent's `browser` setting (§chat.sandbox/policy-file): the parent
reads its own policy file and its cwd's project file when the worker starts, and a file it cannot
read means no browser, never a refused start.

- **`/tmp`.** On Linux it gets a private `/tmp`, as under On (§chat.sandbox/what-on-enforces):
  its commands see only its own scratch mounted at `/tmp`, writable, and `TMPDIR` is `/tmp`, so a
  tool that writes a literal `/tmp` path (pnpm's locks, tmux's socket folder, a pid file) works,
  and a Unix socket made there fits the path limit. Its commands never see the host's `/tmp`, so
  no host service listening on a socket there (a terminal multiplexer, an ssh agent) is reachable
  from them, and nothing they write there reaches another chat. Its file tools map `/tmp` to that
  same private `/tmp` (§chat.sandbox/what-on-enforces): every write goes there, and a read (`read`,
  `ls`, `find`, `grep`) goes there when the private `/tmp` holds the path, else falls back to the
  host's `/tmp`, so a brief another session left there stays readable to the file tools, never to
  its commands. A file meant for another chat goes in the shared folder,
  never `/tmp` (§chat.sandbox/limits). On macOS Seatbelt never remaps `/tmp`: the host's is
  readable there, a write to a literal `/tmp` path stays refused ("Operation not permitted"), and
  `TMPDIR` points at its private scratch.
- **Still a sandbox.** `/run` is empty, so the Docker socket and the user's D-Bus and systemd are
  gone, and the worker runs in a user namespace, where root-owned files belong to the overflow
  user: ssh refuses a root-owned config file ("Bad owner or permissions"; `ssh -F /dev/null`
  works). A worker that needs Docker or the host's own ssh config needs Off.
- **Long jobs.** A background process ends with its command here (§chat.sandbox/limits). A write-only
  worker runs a long job through `background_job`, under this same confinement: the job writes only
  where the worker can, and it is listed and reported as any job is
  (§app.background-jobs/request). A worker under On has no such way (§app.background-jobs/where).

Under Off the worker starts unconfined, like one outside a worktree. Under On or Subagents only,
if the sandbox extension is missing or gives no scope for the worktree, the spawn is refused. A
Claude Code worker is a pi worker (§app.subagents-pane/claude-code-workers) and is confined exactly
as above.

## §chat.worktrees/worktree-config — A worker on the worktree's own agent dir

By default a worker runs on the session's agent dir. `agent_spawn {useWorktreeConfig: true}`,
valid only for a pi worker whose cwd is inside an active worktree that has a `.agent`
directory, runs it on `<worktree>/.agent` instead: `PI_CODING_AGENT_DIR` points there, its
session file is still written in the parent's sessions directory, its top-level chat's home's
`sessions/` for a chat with a home (§app.chat-homes/new-chats) (so Sova shows its
transcript), it runs in normal mode, with the spec minor mode only while the chat that started it
has spec on, and the project is trusted for the run (`--approve`). A Claude Code worker, being a pi worker, may use it too. It is refused outside an
active tracked worktree, or when the worktree has no `.agent`. Extension discovery stays off, and
the tree's subagents and worktrees extensions are never loaded. The model policy is still the
parent's, and so is which Claude logins it may use: where the session it follows runs only on logins
reserved for a group, or may use none, the worker's Claude turn is refused and says to start it without
`useWorktreeConfig` (§app.claude-logins/reserved-chats). The choice is recorded with the worker, so a
resume applies it again.

No mode extension is loaded from the tree and none needs to be there: Sova gives the worker its
modes itself (§chat.mode-menu/sova-runs-modes) whenever Sova started it, whatever the tree's
`.agent` holds, and it no longer looks at what its parent announces about its modes. A worker the
pi terminal starts, with no Sova behind it, has no modes (§chat.mode-menu/terminal): it loads no
mode extension from the tree, needs none there, and gets no mode flags. Its spec tools are the tree's own (§tools.spec/mode-reading).

Sova's modes know they run in a worker: they ignore the `mode` snapshots a `fork` copied
from the parent's branch and the tree's `mode.json`, so the worker is always in normal mode and
never strict, with spec as the chat that started it has it when the worker starts or resumes; it is
never offered a spec writer; and its spec block, when it has one, is the worker form
(§chat.mode-menu/workers). None of the parent's other worker modes are added.

## §chat.worktrees/inherit — Forks share the set

A fork (pi's `/fork` or `/clone`) starts with its source's set, because the entry is on the copied
branch. A worktree whose recorded session is another session is **shared** with that session;
the pane says so.

## §chat.worktrees/merge-card — A card for each merge this session made

A merge made with `worktree merge`, or with plain git during one of this session's turns, is
recorded: after each turn the extension checks every active worktree's branch with
`git merge-base --is-ancestor` against its target, and a branch that became merged during the
turn is recorded as `detected`. The record appends an extension message whose text the model
reads as one line — "Merged feat/x into master at abc1234, 5 commits, +120 −30" — and the
worktree's status becomes `merged`. In a project with a spec (`.sova/spec/`), the model also gets
"Spec warning: …" lines, only ones it can act on, and each only once: a `worktree merge` says them
in its answer, and its card's message carries the merge line alone; a merge seen after a turn says
them in its message. They are: the changed files no claim maps (spec any whose change a user
sees); a draft with records never promoted, in the worktree or in another worktree whose branch
the merge brings in, never one the merged worktree's branch didn't make (a draft the target already
tracks, §chat.worktrees/drafts-never-land), said once per draft in a session and again when its pending § change (the
merge made the worktree's own drafts official first, so its own left are ones the merge was told to
leave: into a branch other than the repository's default, copy the draft into that branch's
worktree so it lands with it; into the default branch, master or main: they didn't land with the
code, and stay in the worktree's drafts folder, out of Git, until that branch's next merge lands them
(or, the branch gone, a fresh branch from the default branch), never on it directly; another
session's land when its worktree's branch lands); a merge
commit that resolved § by hand (they differ from both parents); and that the spec warnings could
not be computed.
No line names the § the merge changed, deleted or renamed, or the § whose mapped code changed
under unchanged prose, and none asks for a line in the reply. Those lines never change the card. The message never starts a turn; one sent while a turn runs
lands when that turn ends. A branch with no commit of its own is never "merged",
one that only took in its target during the turn included (§chat.worktrees/merged-state); nor is a merge
recorded for a branch that was already in its target, at the same commit, when the turn began. The TUI
draws it as a card, and Sova's transcript renders a **merge card**: the worktree path, branch,
target branch, resulting commit, commit count, lines added and removed, and whether it was a
fast-forward or a merge commit; a detected one also says "seen after the turn". At the end of its
head (below it when the column is narrow) a **Review Changes** control, labelled with the branch
for a screen reader, opens the changes viewer on what the merge brought in (§chat.changes/entry);
a card in a transcript Sova can't tie to a session has none. Details Sova can't read render as the
plain text.

A tool merge's commit is the target's new tip, and its count and lines are the target's own change.
For a merge seen after a turn, the commit is the first one on the target's first-parent history
since the turn started that contains the branch: the branch tip itself when the target
fast-forwarded through it, which is then shown as a fast-forward. Its count and lines are the
branch's own commits and changes relative to the target at the turn's start, never the whole
turn's. Branches that arrive together, such as several merged into an integration branch that is
then merged into the target, each get their own card with their own numbers, and several may name
the same commit.

A merge this session did not make gets no card; the pane still shows the worktree as merged
(§chat.worktrees/pane). The merge card is for a merge a chat makes itself, into a branch no merge
queue manages, `land`'s plain merge in a repository the queue doesn't serve included: a branch that lands through a project's merge queue is shown by its queue card
instead (§chat.merge-queue/chat-card).

## §chat.worktrees/merged-state — When git finds a worktree merged

A tracked worktree counts as merged when its branch has commits of its own and all of them
are in its base branch or in the repository's main branch (master, else main), whether or not a
merge was recorded. Where the project's merge queue lands on another branch, being in master or main
doesn't read merged, by one rule for the Session tab (§chat.worktrees/pane) and a chat's branch rows
(§chat.worktrees/readiness). This is git's "already merged" answer, by ancestry and the branch's own history (below), never by
content. What else has nothing left to land reaches a row through the shared answer it carries (§chat.worktrees/nothing-left), not through
this one. A worktree made from another feature branch whose commits reached master but
never that branch is merged into master. The target it is merged into is its base branch when
that branch has it, else the main branch; one merged into neither is checked against its base
branch (the main branch when it has none). A check that names its target, such as the one after
a turn against the target seen at the turn's start, looks at that target only.

**A branch that only took in its target has no commit of its own.** By ancestry it looks just like
one that landed: its tip moved past its base and is in the target. Git's own history of the branch,
its record of every move of the tip, tells them apart. While that record is whole, from the making
of the branch through the start recorded for it to its tip, and shows the branch only ever followed
its target (the branch it was cut from or the one it lands on, or the remote branch that one
tracks), the branch is empty and reads as one that never moved: No commits yet everywhere, never
Merged, Landed or Done: the sidebar's open list and its marks, the control beside the message box,
the Worktrees window, the session pane, the project page with its Pipeline, and what the Project
Overseer is told. Once Sova's cleanup has removed it, its row reads Removed · no commits, never
Landed · cleaned up, by what the cleanup's ledger noted (§chat.worktrees/cleanup). A branch whose
tip isn't the commit it started at is never read as empty while it holds a commit its target lacks.

**Commits it took from elsewhere are its own.** A branch given its workers' commits by a
fast-forward is not merged until they land, and merged after. Where a worker's branch landed by
itself and the session's branch then only took in the target, the session's branch reads No commits
yet.

**With no proof, ancestry decides.** Git keeps that record for about 30 days. When it is missing,
expired or has a gap, or the branch was made again (restored, brought back after it was deleted,
moved from another computer), so that its record starts on top of what it held before, the branch
reads as git's ancestry says. So an old or restored empty branch can read Merged again, and work
that landed never reads as empty for want of the record. An empty branch that took in its target in
a rarer way, such as by a rebase, by merging a commit id or by a `git pull` that names no branch,
may read Merged too.

**A git that gave no answer proves nothing either way.** One that was killed, timed out or never
started is never taken for a no, and a history that is there but can't be read is never taken for
none. The project page then says it can't read the branch and asks again
(§app.project-overseer/coding-worktrees), and a turn's end records no merge from it. A chat's own
rows read as git's ancestry says when only the branch's history couldn't be read.

## §chat.worktrees/nothing-left — Does this branch have anything of its own left to land?

Sova has one answer to this question, worked out on the server from git, the queue's landings and
the branch's spec drafts, with no model call. These places read it and keep no rule of their own, so
no two of them can disagree about one branch: the composer's worktrees control
(§chat.composer/worktrees-control), the Worktrees section (§chat.worktrees/pane), the Merge Queue
tab's Ready to land list (§app.merge-queue/view), the project card's count
(§app.projects/home-cards), the Overseer's list (§app.overseer/roundup), the Agents board's
Unmerged chip and figure (§app.insights/subagent-cards) and Land (§app.merge-queue/approve). A further screen, a Merge
Queue tab among them, reads this answer too and works out none of its own.

**Automatic retirement and archive's folder removal read it too** (§chat.worktrees/retirement,
§app.overseer/tools), through §chat.worktrees/cleanup's one reading of which trees are finished, so a
branch whose leftover merge now conflicts reads Landed on its row and retires like any other. Clean Up
Merged is gone. Beside labels, lists, counts and Land, the answer now decides which branches may go from
disk, and everything §chat.worktrees/retirement holds a folder for still comes on top. An answer of unknown
never retires anything. A project page's Remove Worktree and a copy's teardown don't read it: they keep
their own rules (§app.project-overseer/coding-worktrees, §app.project-services/teardown).

**Three outcomes.** Every reader gets one of these for a branch's head against the branch it lands on:
- **Nothing** is left: any of the rules below holds.
- **Work** is left: git answered, and none of them holds.
- **Unknown**: git failed, or the branch's history can't be connected to the target. It is never
  nothing. A place with no way to say so reads it as something left, never as finished: a row keeps its
  own reading and its Land, the branch stays on Ready to land, and Land is not refused as nothing to
  land. The last stop of a landing (§app.merge-queue/run) still keeps a run that changes nothing off the
  target.

**Two readings.** The **whole** reading counts the code and the spec drafts; the **code-only**
reading counts the commits alone. Only the whole reading can say a branch is finished. The code-only
reading is what lets a row say its code has landed while drafts are left, and what lets Land carry
just those drafts.

**Nothing is left** when any of these holds:
- the head is on the target;
- every commit the target doesn't have is a merge;
- the head is exactly the commit that landed: an entry's approved commit, or one the queue moved the
  target to or the host merged, or, for a branch the host merged, the head Sova pushed for it (the
  approved commit with its spec docs on top, §app.merge-queue/publish);
- its only commits past a landing are merges on top of it, a landing the host squashed included;
- merging it would change nothing: a trial merge leaves the target's tree as it is.

They are asked in that order, cheapest first. A head that read nothing left because merging changes
nothing keeps that answer once the target moves on, even if the same merge would now conflict; while
the target stays at that commit the trial still decides. Those heads are kept in
`<state root>/nothing-left.json`, the newest 5,000.

**Spec drafts not proved landed always count as something left**, whatever git says. A draft the
target already tracks is never the branch's (§chat.worktrees/drafts-never-land), so it never counts. A draft is
proved landed when it has a landing receipt (§app.merge-queue/land), when it matches the target now
(§tools.spec/draft-official), or when it matches the target at the commit that landed it: the commit
whose subject says it landed that draft (`Spec: land draft <name> at …`, the newest 3 of them), or the
branch's own tip on the target. A subject that names no draft (`Spec: land {n} drafts at …`) proves
nothing: those drafts rest on a receipt or on matching the target now. A draft edited since is proved by
none of them. A branch with no commit left but such a draft still has something to land, and Land
lands just the drafts (§app.merge-queue/approve).

**How recently it landed doesn't matter.** The answer doesn't depend on when the branch landed, how
many landings came after it or which landings the queue's view still shows: it reads every entry in
the queue's list (its open entries and newest 60 finished ones, §app.merge-queue/history), and a host's landing is kept past its entry (per branch the newest 8, for the newest 500
branches); one from before they were kept is read in at load, from its landed entries still there. So it never changes by itself as newer landings
arrive. Only a new commit on the branch or an edited draft changes it.

**A merge that holds a hand edit reads as landed.** The answer looks at which commits exist, never
inside a merge. Work committed normally is a real commit and reads as new work.

**Nothing left isn't always Landed.** A branch that never had a commit of its own also has nothing
left of its code. It reads No commits yet on its row, never Landed or Merged, one whose head moved past
its base only by taking in the target included, for as long as git's history of the branch shows it
(§chat.worktrees/merged-state). One with a draft not
proved landed has something left whatever else it reads, so a chat drafting before its first commit
shows Drafts to land, with Land, and is on Ready to land.

## §chat.worktrees/drafts-reading — Reading a branch's drafts never holds up the server

The spec drafts that §chat.worktrees/nothing-left counts are read again for a folder only when a
file its answer rests on moved; otherwise its last answer stands. Answers are kept for up to 2,000
folders, more than the worktrees one machine holds, and past that the folder asked about longest
ago is forgotten first, one at a time, never all at once (which made the next pass read every folder
again). A folder whose drafts must be read again is read in a turn of its own, never back to back
with another's, so when many are asked at once (every branch after a start) other work runs
between them: a click, a request, a reply. The answer each folder gets is unchanged.

## §chat.worktrees/pane — The Worktrees section

The session pane's Session tab (§app.subagents-pane/tabs) shows a **Worktrees** section right after
Repository: a count line ("2 active · 1 merged · 1 removed · 1 dropped", a worktree tracked active
whose folder is gone counted as its status chip reads), then one row per worktree in recorded order,
dropped and merged ones included. When the branch tracks none the section stays, with one line:
"This session tracks no worktrees." While the insight's first load is out the section shows its
heading over a placeholder line as tall as that sentence (most sessions track none), never the
sentence itself. A row is the modal's row (§chat.composer/worktrees-control): the title of the chat
that owns the branch, as a link, then the branch, then "archived" when that chat is archived; that
line names no worktree folder. Under it comes the branch's place line, which unfolds to its folder
(§chat.worktrees/place). Under its facts it shows the branch's summary once written
(§app.merge-queue/branch-summary). It carries a status chip — Active, Dropped, or Merged with "into
<target> at <sha>" — plus, when true, `.agent`, the number of this session's workers with a live
process inside it, and "Shared with session <id>" linking the session it was inherited from. An
active worktree whose branch git finds merged (§chat.worktrees/merged-state) reads Merged too, with a
title saying this session didn't record it; one with no commit of its own stays Active. A worktree whose folder is gone never reads Active: its status chip
says what its work came to, by the same answer readiness gives (§chat.worktrees/readiness, removed),
the row's readiness when it has one: Landed when that work is merged, beside the row's
**Landed · cleaned up** and with no Land, and counted as merged in the count line; else Removed
(warn; neutral for one with no commits of its own), with the reason line "Removed
· not merged", "Removed · no record of a merge" or "Removed · no commits". A dropped or
merged-recorded worktree whose folder is gone keeps its status chip and adds Removed or Cleaned up.
A row with a readiness (§chat.worktrees/readiness) adds a chip after the status chip — Ready to
land, Done, Marked done · can't land yet, Marked done · checking its docs, Not marked done, In progress or Stale, with the reason as its `title` — and none while merged or
removed, which the status chip already says. Its tone follows mergeability: Ready to land and Done are
success, Marked done · can't land yet and Stale warn, Marked done · checking its docs info, Not marked done and In progress
neutral. A marked branch never reads In progress or Not marked done (§chat.worktrees/marked-held); a
Ready to land chip's `title` ends with the caution of its chat's failing check reading when it has one
(§chat.worktrees/check-caution). A setup branch's row also shows its dry run chip and line for its head, with the explainer's link
and its actions, Run Dry Run, Stop Dry Run, or Fix with Fix in New Chat (§app.merge-queue/dry-runs,
§app.merge-queue/fix); its branch card reads the newest commit, never an older one's dry run or
check run as current (§chat.worktrees/newest-commit). A worktree that is Ready to land (§chat.worktrees/ready-to-land)
reads **Ready to land** (success), and its line starts "Ready to land". No other worktree reads
it, and in a repository the queue serves none other
counts as ready or is green, and none reads Ready to merge, Waiting for your OK or Blocked: one whose
code facts hold but whose chat hasn't marked it done reads **Not marked done** (neutral), one with real
work otherwise says its own reading (Conflicts with {target}, In progress), with its reason,
and both keep Land, and one with no reading of the branch says No reading and keeps it too. A row of
real work shows the chat's say-so and the code facts on lines of their own, the Chat, Not checked,
Code and Not ready lines and the quiet note of the chat's other work, as the composer's modal does
(§chat.composer/worktrees-control). One whose code has nothing left but whose
spec drafts aren't proved landed (§chat.worktrees/nothing-left) reads **Drafts to land** (info), with
the line "Code landed · 2 spec drafts not landed" and Land, which lands just the drafts. One Landing
specs reads **Landing specs** (info; warn, with the session's reason as
its `title`, when it can't land them) with the line "Landing specs · docs don't fit" (or "· can't
land them: <why>"). When docs land with a Ready to land worktree its line ends with them: "Ready to
land · 3 commits ahead · docs: 2 new, 1 changed".

**In the merge queue**, a row reads its entry's state and offers the queue's actions, the modal's
own (§chat.worktrees/pane-queue).

**In a repository the merge queue doesn't serve** (§app.merge-queue/served: not a registered
project, not set up, or its queue switched off) a row never reads Ready, Landing specs or a queue
state, offers no Land and no Set Up Queue, and says nothing about how to land or merge it: a branch
its chat marked done whose code facts hold reads **Done** (success), with its Chat, Not checked and
Code lines and no reason line; an unmarked one with clean facts reads Not marked done (neutral),
with "Not ready: its chat hasn't marked it done" and no instruction line. It keeps its state,
its facts, its summary where its project is registered (§app.merge-queue/branch-summary) and Review
Changes. The section's **View Merge Queue** shows, as the modal's Merge Queue link does, only for a
repository the queue serves, and, as there, one link per project when the chat's branches are in
several (§chat.composer/worktrees-control). Switching a project's queue off or on changes its rows
at once (§app.merge-queue/switch). The pane, the
composer's control and the Merge Queue view read the same state and stay in sync; nothing in the
section shows live state or offers a restart. Under the facts, one visible muted line gives the
reason, so a phone gets it without hover: the readiness's `reason` ("Not marked done · checks passed
· 19 commits ahead", "Conflicts with master · 17 files"), else the chip's word and the why joined by
" · ", and no line when there is neither. It wraps; it never truncates. The section follows the file
and the queue: it updates as the session's file changes and as the queue moves, and its only
controls are the queue actions above and, where the server offers it, Remove Worktree (below).

**Remove Worktree**, last among a row's actions, shows only when the server sends `removable`, and the
row keeps no rule of its own: only on an install where automatic cleanup is off because it runs on an
agent directory of its own, or on the real install while automatic cleanup is switched off
(§chat.worktrees/retirement), for a worktree with nothing left, no-commit ones included. It asks once, as Land does and in the same place: "Remove {branch}?", "The folder {path}
and its branch go away. Its last commit stays, and Restore brings them back." (with the project's
**Delete branches when cleaning up** off, §chat.worktrees/retirement: "The folder {path} goes away and
its branch stays. Restore brings the folder back."), with Cancel, which takes
focus, and **Remove Worktree**, outlined. `POST /api/worktrees/remove` refuses it everywhere else, and
there goes through the same refusals and holds as retirement and the one removal step
(§chat.worktrees/cleanup), at once: only the 7-day wait, a restored branch's wait, the 10-minute wait
on a new folder and the hold for a test copy on a no-commit branch don't apply. A refusal shows under the row.

## §chat.worktrees/pane-queue — A Worktrees row in the merge queue

**In the merge queue** (§app/merge-queue) a worktree's chip and line read its entry's state instead,
in the words the composer's worktrees control uses (§chat.composer/worktrees-control): Queued · 2nd
(with "starts in ~N min · takes ~N min", and its place, "Lands 2nd · after {branch}", or "starts
once {branch} lands or you remove it" behind a strict branch holding the line, "Strict order"
on a strict branch's row at all times while its entry stands, and "Holding: {n} approved after
it wait" on one out of the line holding others, §chat.merge-queue/land-order), Checking, Conflict, Behaviour differs, Needs you, Can't
tell whose failure, Out of tries, Drafts changed, Approved · waiting for a fix, Approved · dry run first (with its
place), a dry run's own states (§app.merge-queue/dry-runs), Back with the chat
("try {n} of 3"), Waiting for the merge thread, Paused: you stopped the chat, and Landed with its
commit, the fix commits that landed with the user's Land and its notes (§app.merge-queue/note) under
it. A row reads Landed only while nothing is left (§chat.worktrees/nothing-left): a catch-up merge on
top changes nothing and is never mentioned, and a real new commit brings back the branch's own
reading, with Land and "1 newer commit not included" under it. A landed entry with no reading of the
branch (the Overseer's rows) stays Landed; with real newer commits it keeps that line, and Land where
the queue serves the repository: nothing of its own says otherwise. **The row's
action** is the modal's, from the same row: Land (with its menu, Discard Branch… last,
§app.merge-queue/discard-branch, and Land in Strict Order, §app.merge-queue/strict-order), which asks once before it queues
anything, its confirmation right-aligned under the row (§chat.composer/land-confirm), laid out as
the modal's rows are (§chat.composer/worktrees-control, "Row layout"), on Ready, Drafts changed, Drafts
to land, Out of tries, a row of real work reading Not marked done, Landing specs,
Conflicts with {target}, In progress or No reading, or a marked branch blocked for
something its chat can fix (approved as Approved · waiting for a fix, §app.merge-queue/approve); never while the user's Land stands and the chat fixes
it (§app.merge-queue/standing-approval). Remove from Queue on every row of an approval that stands, a queued one included, Accept (with a proposal) and Answer in Chat on Behaviour differs, Answer in
Chat on Needs you, Land Anyway and Try Again on Can't tell whose failure. No row offers Send Back,
Land This Commit Again or Land Newest Commit; each action counts only as the user's own click
(§app.access/your-click). While the branch's review runs, and after it ends, the row adds a line for
its run's newest reviewer chat: "Review running" or "Review: {verdict}" ("no verdict" when it
failed), then **Open Reviewer Chat**, or "· Reviewer chat cleared" with no link once the user
cleared it (§app.merge-queue/chats); the reviewer chat itself is never a row of any session list. A
project whose definition doesn't parse keeps Land, with the modal's line saying
so (§chat.composer/worktrees-control); the row keeps Review Changes and its workers and `.agent`
chips. A row's Review Changes, first among its actions, is the modal's own button: the branch as it
is now against the branch it lands on, its uncommitted files included and marked as uncommitted; a
merged branch shows what its landing or merge brought in (§chat.changes/entry).

**Land All**, as in the modal (§chat.composer/worktrees-control): the section's rows in the queue
come first in landing order, then its Ready to land rows in the order they would land after them,
then the rest; with two or more ready, **Land All ({n})** with its ▾ menu holding **Land All in
Order** sits under the rows, above View Merge Queue. Either asks once, its confirmation under the
rows in Land All's place, as the modal's does (§chat.composer/land-confirm), and queues the set all
or none on the user's own click.

## §chat.worktrees/place — A branch's place

A chat can hold branches of several projects, so every branch row in a chat says, by one rule, which
project the branch belongs to and where it merges. Every row has it, not only another project's.

**The place line.** On the composer's Worktrees modal rows (§chat.composer/worktrees-control), the
session pane's Worktrees rows (§chat.worktrees/pane) and the chat's queue card
(§chat.merge-queue/chat-card), one line under the branch reads `{place} · merges into {target}`: for
example "AmalMoney · merges into master", "~/code/tools · merges into main". It wraps rather than
cutting off.

**`{place}`** is the project's name when the branch's repository is on the Projects list and not
archived; otherwise that repository's main folder, written from home (`~/...`).
- An archived project, a repository not on the list, or a project with a blank name: the folder.
- Two projects with the same name: the name plus just enough of the folder to tell them apart, as
  Needs you does ("Notes · work/notes", §app.session-list/needs-you).
- A branch whose folder is deleted: the project's name if Sova can still work it out, else the folder
  as last recorded. The row keeps its Removed or Cleaned up state (§chat.worktrees/pane).
- A branch of a session on a remote target: `{target}:{folder}`, its folder there, never matched on
  this computer's list, and its paths aren't written from this computer's home.

A project's name wins over a folder because Land follows the branch's own folder, so the name always
agrees with where Land goes.

**`{target}`** is the branch the queue lands on in a repository the merge queue serves
(§app.merge-queue/served). In any other repository it is what the `worktree` tool merges into
(§chat.worktrees/tool): master when the repository has master, else main.

**The clause changes with the branch.**
- A merged branch says where it actually went, " · merged into {recorded target}", which can differ
  from the project's usual target. A landed branch reads the same, and so does a branch git found
  already merged (§chat.worktrees/merged-state), with the target git found it in.
- A dropped branch has no clause: the line is `{place}` alone.
- When the target can't be known the clause is left out rather than guessed, and a line that would
  name it says less.

**The exact folder is one tap away.** The line is a button with `aria-expanded`: tapping it, clicking
it or pressing it by keyboard unfolds, under it, `Branch folder: {~/path}`, `Merges into: {target} of
{~/main folder}` and a **Copy Folder** button, which copies the branch's folder. Hover is never the
only way to reach the folder; the row's existing folder hover may stay. The second line follows the
clause above: a merged branch's reads `Merged into: {recorded target} of {~/main folder}`, a line
with no clause has no second line, and with no main folder known it names the target alone.

**Beside a branch's name.** Where one line names a branch and says something about it, the place goes
right after the branch, in one form: `{branch} in {place}`. The merge queue's requests in the
transcript (§chat.merge-queue/requests), the "not sent yet" note above the message box
(§chat.merge-queue/decision), the hover of a sidebar session row's worktree count
(§app.session-list/content-rules "Row line 3") and the Overseer's roundup rows that show a branch
(§app.overseer/roundup) use it. With no place known (a card written before the line, a read that
failed) such a line names the branch alone.

**Left alone.** Pages inside one project (the Merge Queue tab's rows, run pages, the Running Copies tab)
show no place line, and old merged cards in a chat's history stay as they were.

## §chat.worktrees/readiness — Is it ready to merge, and what did a merge leave

Every worktree a session tracks and created or attached itself (not one it inherited, and not a
dropped one) gets a **readiness**, worked out on the server from git, the session's file and its
chat's done mark (§chat.worktrees/ready-to-land), with no model call (`server/merge-readiness.ts`).
It reads the branch's own facts only: a turn running, workers busy, open alignment questions and
whether the last reply asks something never change a worktree's state (they show as the row's quiet
note, §chat.composer/worktrees-control):

- **merged** — git finds the branch in its base branch, by ancestry or by content (a squash or a
  rebased merge train), or the shared answer finds none of its own commits left to land
  (§chat.worktrees/nothing-left), after at least one commit of its own (a branch that only took in its
  target has none, §chat.worktrees/merged-state), **and** the tree is clean. A
  worktree whose folder is gone reads as what its work came to (below, **removed**). Git is the
  source, never the merge card: a branch merged by someone else reads merged, and a card whose
  branch git no longer finds merged does not. A worktree still tracked active once git finds it
  merged is merged with a **cleanup** follow-up. A merged tree whose folder still holds spec
  drafts not proved landed (§chat.worktrees/nothing-left), as when a catch-up merge took the base's
  spec and the drafts were never promoted again, or the branch landed without its specs, is still
  merged, but it has something left and its reason never says plain Merged: it reads "Code landed ·
  2 spec drafts not landed", the count of those drafts. Drafts proved landed stay in the folder and
  never read that way, nor does a draft the target already tracks, which is never the branch's
  (§chat.worktrees/drafts-never-land). A draft set aside at Land is out of Git, so the landing's
  mark in its `draft.json` never makes the tree read as changed, and one a landing still found in
  Git keeps its mark outside the tracked tree (§app.merge-queue/land). Each reading of a merged
  tree also lets Sova settle its landed drafts (§chat.worktrees/drafts-never-land), at most once a
  minute per folder.
- **stale** — merged, but the tree has uncommitted changes while nothing runs in the session:
  never "merged". A branch with no commit of its own is never merged, dirty or not.
- **in progress** — the tree has three or more uncommitted files (or, merged, any uncommitted
  change while a turn runs in the session), the branch has no commit of its own yet, it **conflicts with
  its base** (the trial merge git already runs for an unmerged branch reports conflicts), a
  commit subject on the branch starts with `TEMP`, `WIP`, `fixup!`, `squash!` or `amend!`, or, only
  where the chat's own checks still hold (a repository the merge queue doesn't serve, or one whose
  merge checks include no test check, §chat.worktrees/ready-to-land), the
  newest check run of a kind placed in that worktree (a `bash` call running a test, typecheck or
  build in its folder), or a failing one not placed in any of the chat's worktrees with no newer
  run of that kind placed there (§chat.worktrees/newest-commit), failed at the
  head commit or at an earlier one with no newer evidence since (a new commit alone, or a pass of
  another kind, never clears it). A run in another of the chat's worktrees never counts. Where the
  queue serves the repository and runs the tests, a failing check run is the row's caution, never
  in progress. A branch its chat marked done at its head is never shown as in progress or Not marked
  done, whatever its state: something real that holds it reads Marked done · can't land yet
  (§chat.worktrees/ready-to-land).
- **removed** — the worktree's folder is gone, and what its work came to is said plainly, never
  "in progress" or "active". A folder with no `.git` left in it (what a delete that stopped part way
  leaves) counts as gone. Only a folder that is gone is ever called
  gone: one that is there and that git can't read says "Git can't read this worktree", never
  "worktree folder gone". It is **merged** instead, with the reason "Landed · cleaned up", when
  git still finds its branch in the project's real landing target, the one a live worktree is compared
  against (the merge queue's target when a queue is loaded, else master, else main), by ancestry or by
  the shared answer (§chat.worktrees/nothing-left), after at least one commit of its own past the
  recorded base; when Sova's
  own cleanup removed it (§chat.worktrees/cleanup's ledger), unless the ledger says the branch had no
  commit of its own, which reads "Removed · no commits"; when another session's file records
  the same path and branch merged (a record another chat made of a merge, which outlives a later
  `git branch -d`), as far as readiness has read that session; or when it is recorded merged. Otherwise it is removed: "Removed · not
  merged" when git finds its branch with commits of its own that are in neither, "Removed · no
  commits" when the branch has no commit of its own (an empty leftover, which changes no count
  or badge), and "Removed · no record of a merge" when the branch is gone too and nothing records
  a merge. Git is read from the session's folder, another of its trees still there, or a folder
  beside the gone one (a sibling worktree, or the main checkout the `worktree` tool's layout
  names), only in a repository that has the recorded base and where the branch descends from it;
  a branch git finds there decides over every record, but for one automatic cleanup kept
  (§chat.worktrees/retirement): while it stays at the commit it retired at, its ledger entry decides,
  merged however git reads the merge now (or no commits, for one that never had any, one that only took
  in its target included). Once it moves, git
  reads it as any other.
- **ready** — at least one commit ahead, and none of the above. One or two uncommitted files do
  not stop it: it is ready with a caveat that names them (a regenerated report file is the usual
  case). The newest check run of each kind that counts for it passing is recorded with it; a
  worktree no run counts for is still ready, and says so. Its word is its chat's mark
  (§chat.worktrees/ready-to-land): **Ready to land** (or Landing specs) where the merge queue serves
  the repository, **Done** where it doesn't, **Marked done · checking its docs** while Sova tries a
  marked branch's drafts, and **Not marked done** while its chat hasn't marked it done at its head, in
  every repository. No worktree reads Ready to merge, Waiting for your OK or
  Blocked any more: open questions block nothing, and a reply that asks the user something makes no
  worktree wait. The closing spec lines (`Also changes:`, `Also updates:`, `Deferred:`, `Plumbing:`,
  `Spec check override:`) are cut from the whole reply **before** its last 1,500 characters are kept
  for the follow-up check (§app.decisions/merge-followup), so a long spec line never crowds out the
  reply's body.

Each worktree carries a **reason**, one line a person reads without hovering (the Session tab
shows it under the worktree, §chat.worktrees/pane): its state and why, joined by " · " — "Ready to
land · 19 commits ahead", "Done · checks passed · 19 commits ahead", "Not marked done · checks
passed · 19 commits ahead", "Not marked done · 1 uncommitted file: NAIVE-RUN.txt", "Marked done ·
can't land yet: 2 uncommitted files", "Marked done · checking its docs", "Conflicts with
master · 17 files", "In progress · 3 uncommitted files: a.ts and 2 more", "Merged", "Merged · still tracked active", "Landed · cleaned up", "Code landed · 2 spec drafts not landed", "Removed · not merged", "Stale
· merged, with uncommitted changes". Uncommitted files are named by the first one and how many more.

Routine follow-ups, also mechanical:

- **restart pending** — a merge this session made (a merge card) landed in the branch this
  server's own checkout runs, changed a file the server runs, and happened after this server
  process started. The files the server runs are the ones Sova's merge thread restarts for
  (§chat.merge-queue/sova-restart): code under `server/`, `shared/` or `pi-config/` but not tests,
  test helpers, test-only fixtures or Markdown docs, a `src/` file the server itself imports, and `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml` and `mise.toml`. A merge of only other `src/` files, tests, test helpers, test-only fixtures or docs never
  asks for a restart. It reads file names only, so a release commit, whose `package.json` changes
  only its version, still asks for one, though the merge thread doesn't restart for it. The next
  start clears it.
- **not pushed** — the merge's commit is not yet on the target's `origin` branch. Said in the
  `title` (the row's worktrees, and the badge's on a `restart pending` row), never counted as a
  follow-up.
- **cleanup** — merged worktrees still tracked active.

Git is read in the background, at most every 20 seconds per session while the file doesn't change,
and only for session files that ever wrote a `worktrees` entry, so a listing never waits on git.
The same read also reads the branches the session's chat counts in its worktrees control
(§chat.composer/worktrees-control): every non-dropped worktree, its own and inherited ones, each with
its folder, git's "already merged" and its merge queue entry, which travel with the row
(`SessionSummary.branches`) for the row's branch status (§app.session-list/content-rules "Row line
3"). It reads them for every session but an Overseer or a project Overseer, a worker's, a baton's
and a target session's included, though readiness itself still covers none of those and they never
own a branch.

Each branch's queue entry is joined at listing time from its queue's newest view, with no git read,
and a change there re-lists the sessions, as does a queue's first view after a server start when it
holds entries. So a change the queue makes reaches the list within seconds, as the queue publishes
it. Reading a row runs no queue view unless the list has none of that queue yet. Every few seconds
while the list is being watched, a look that spawns no git catches what moves with no queue change:
the target's head, a sent-back branch or its worktree going, a project leaving the list. That reads
the view once; a read that failed counts for nothing and is tried again at the next look, and refs
moving during a read get it read again. A repo nothing can stamp has its view read every 20 seconds.

Git's "already merged" answer and a repo's merge setup are kept while the refs they rest on, and for
the first the branch's own history and the repository's configuration (§chat.worktrees/merged-state), don't
change, so sessions on one tree share a read and an idle row asks git nothing; refs moving during a
read are never taken as seen. Past that:

- each is kept 30 minutes at most, which bounds what no stamp sees (the queue's view has the same
  limit) and all a failed "already merged" read can last; one whose git was killed or timed out, or that
  couldn't read the branch's history, is never kept. A setup read that found no commit, or that
  failed outright, is never kept;
- where nothing can stamp them (a folder with no `.git` left, a reftable repo), an "already merged"
  answer stands five minutes and a merge setup isn't kept at all;
- a tree's project stands while its `.git` is unchanged, five minutes where it has none.

A row whose queue view failed is put right by its next read. Rows read before the queue started and
rows of a repo gaining service are read again then, archived ones too, and a queue leaving service
takes its facts off its rows. What this means for a row against its chat, and the known bounds, is
in §app.session-list/content-rules "Row line 3".

**What's left.** A worktree with commits and none left to land, or with no commits, also carries the
shared answer (§chat.worktrees/nothing-left): nothing left, or only {n} drafts. The chat's other branch
rows carry the same answer for a merged one.

**Merged, clean or not.** Each worktree's readiness carries, beside its state, whether git finds
its branch merged into its base (the merged rule above without the clean tree), clean or not, or,
its folder gone, whether it reads merged by the removed rule above (`merged: true`). A merged tree
with uncommitted changes carries it while its own state stays stale or in progress, as above: the
Session tab's chip, the badge and the attention digest still read that state. The session row
counts merged worktrees again, as landed: it shows how many of its worktrees haven't landed, one
mark per branch state, and a landed mark that counts the branches reading Landed, Merged or
Landed · cleaned up, each counted over the chat's own rows by the chat's own rule
(§app.session-list/content-rules "Row line 3", §chat.composer/worktrees-control). A merged
tree with uncommitted changes reads Stale there and is not counted as landed.

**The row's badge** (§app.session-list/anatomy) is one short phrase from the session's worktrees,
the first that holds: "ready" (a worktree reads Ready to land or Done; never one Not marked done)
— a state the row's branch status already says, and the one the Overseer's decide tier words
("Ready to land: {branch}", "Done: {branch}", §app.overseer/attention-digest) — none while another
worktree is in progress or stale, "restart pending", the follow-up count ({n} = only the
§app.decisions/merge-followup answer when it names small or significant work; leftover worktrees
— cleanup — are said only in the `title`, never counted), and "merged". **The row writes only the
one its branch status cannot**: "restart pending", after the branch status and the row's other facts (§app.session-list/content-rules
"Row line 3") — never the
follow-up count, never "merged", and never the ready phrase, which the status and its words carry.
The follow-up check still runs and its answer still travels with the row (§app.decisions/merge-followup):
what it finds is the "Open work ({weight}): {cue}" line in the `title` below and in the row's
details card while that is on (§app.session-list/hover-card), and, when significant, the digest's "Merged with open work" item, never a count on the row, so it never
changes a row's height. An **empty leftover
worktree** — no commit of its own, a clean tree, nothing running — never changes the badge. Its `title` names each worktree with its state ("feat/a: ready to land,
19 commits ahead", or landing specs, done, not marked done) and every
routine follow-up in words, one line each (on the row: the worktrees' `title`, and the badge's own
on a `restart pending` row); a marked branch something holds reads "marked done ·
can't land yet" (or "marked done · checking its docs") there, never in progress or not marked done.
The session's `readiness` travels with its row in the session list (`SessionSummary.readiness`),
so the Overseer reads the same answer. An open offer card (§chat.offers/card) is no reply that
asks: it never makes a worktree wait for your OK. Offers' conditions read readiness as it will be
once the turn ends (§chat.offers/conditions).

**The branch status line**, counted in code with no model call, for the session's newest merge:
"merged {sha7} · pushed (or not pushed) · live (or restart owed) · spec promoted (or {n} spec
draft(s) not promoted)". Merged and the commit come from the merge card; pushed from the target's
`origin` branch (left out when there is no `origin`); live when this server already runs the
merge (it started after it, or the merge changed no file the server runs, the set above), else
restart owed; spec from
the merged worktree's own `.sova/spec/drafts/`, while that folder still exists: a draft counts as
promoted when it is official (§tools.spec/draft-official), the one rule the merge queue's docs
step reads too, when it is marked landed: it carries the receipt of a queue landing
(§app.merge-queue/land), its `spec/` is unchanged since by hash, and the commit the receipt names
is on the receipt's target, or when it matches the target at the commit that landed it
(§chat.worktrees/nothing-left). A draft edited after its landing counts as not promoted again, as does
one none of these proves, and a draft that rule can't read. The
line is the first line of the badge's `title` on a `restart pending` row, follows the branches in
the row's worktrees `title` (§app.session-list/anatomy), and travels with the
row (`SessionSummary.readiness.status`).

Routine session-list and merge-readiness refreshes never run a spec tool, including for idle
merged worktrees.
The spec facts readiness carries are which drafts aren't promoted (an unreadable one included), for the status line's count,
a merged tree's reason and the landing (§chat.worktrees/ready-to-land), worked out by the draft
rule's own function in the server's process from the drafts' files and kept until one of them
changes; a receipt adds one ancestry question to Git and no spec tool. Readiness carries no other spec observation, and the row and its title display none. Ordinary git readiness, bash checks,
attention items, and routine follow-ups keep the rules above.

**In the attention digest** (§app.overseer/attention-digest), decide tier, never Needs you, a brief
or a phone notification: a worktree says its landing's word, "Ready to land: {branch}" or "Landing
specs: {branch}" (§chat.worktrees/ready-to-land), where the merge queue serves its repository, and
"Done: {branch}" where it doesn't, as its reason line does, whether or not the session is idle; one
its chat hasn't marked done gets no decide item; "Merged with open work:
{cue}" for a merge the follow-up check calls significant; and one "Restart pending" item for the
whole server, however many sessions' merges ask for it, naming how many merges and their
branches.

## §chat.worktrees/ready-to-land — Ready to land

Ready to land is the one reading behind the word **Ready to land**, on a chat's rows, in its "{n}
ready" counts and in its reason line. It rests on two things, shown apart on every row: **the chat's say-so**, an explicit
mark that the branch's work is done, and **the branch's own code facts**, which Sova knows exactly
from git and its drafts. No model reads a reply to decide it, and nothing else the chat is doing
counts. Where the merge queue runs the project's tests (below), what Sova reads from the chat's own
check runs, a guess over its shell commands, never holds a marked branch: it is a caution shown
beside the word, never the word.

**The mark.** The chat that owns a branch marks it done with `worktree done {path?, unchecked?}` and
takes the mark back with `worktree undone {path?}` (§chat.worktrees/tool). The mark is pinned to the
branch's head commit at that moment and kept per session and worktree in
`<state root>/ready-to-land.json`, with the branch, that commit, when it was made and, when the chat
gave one, a short **not checked** line saying what it didn't verify (one line, at most 300
characters, a longer one refused). A line from an older mark that starts with "checked;" is shown as
it was written, with a capital and without "Not checked: " before it; nothing is counted from it. It
is refused, with the reason and nothing kept, when the branch has nothing left to land
(§chat.worktrees/nothing-left), when its folder has uncommitted files, when a commit on the branch
has a temporary subject (`TEMP`, `WIP`, `fixup!`, `squash!` or `amend!`, §chat.worktrees/readiness),
when its head moved since the chat asked, or when the chat isn't the one that owns the branch (a
worker, an Overseer, a queue chat, a baton, a target session or another chat). It is also refused
while the work has to be reviewed and isn't, naming what has no review yet: which work that is, and
what it needs, is §tools.spec-agreed/check's. Any other work is marked done with no review. It
covers exactly the pieces of work it names: every such draft in the worktree at that moment, each by
its folder's name and its work together, so a copy of a reviewed draft isn't covered. It is kept
whole or not at all: one cut short, by a restart too, is finished or undone when Sova starts again,
and until then the branch isn't marked. It keeps the exact version of each promise it covers and
Sova's own counts of the review, how many match, differ and couldn't be checked, how many of this
work's differences are open, and how many of earlier work's its promises still list. The mark's
answer says them in the Spec tab's own words (§app.subagents-pane/spec-tab-work), such as "Reviewed.
4 differences from what you agreed are open. 2 couldn't be checked." The branch's row, on the Merge
Queue page too, says them as what was so then: "Reviewed when marked: 4 differences from what you
agreed are open. 2 couldn't be checked." The row isn't counted anew until the next mark; the tab
counts as things are now. The chat types none of them. It links to the reply it was made in once
that reply is there; one that was cut short has no link. What is kept beside a draft (`agreed.md`,
`first-wording/`, `reports/`) never counts as an uncommitted file (§tools.spec-agreed/never-lands).
Its answer comes at once, in the tool's result, read from the branch's own facts below: "Marked
{branch} at {sha7} done. It reads Ready to land: the user lands it with Land, or by typing "land it"
here (record that with the worktree tool's land action). The mark approves nothing."; where the
chat's own newest check run that counts for the branch failed (§chat.worktrees/newest-commit) and
the queue runs the tests, the same answer adds the caution: "Caution: this chat's last test run
failed at {sha7}: {what}. That doesn't hold it (the merge queue's checks run after Land), but if it
is still true, take the mark back with the undone action and fix it first."; where the queue doesn't
serve the repository, "… so it reads Done, with no Land: when the user asks, merge it with the
worktree tool's merge action."; or what still keeps it, "Marked {branch} at {sha7} done, but it
isn't Ready to land yet: {what}. …" (§chat.worktrees/blocks-landing). Each answer that holds repeats
the not checked line and says a new commit of real work takes the mark back. The mark approves
nothing and queues nothing: Land stays the user's own click or typed "land it"
(§app.merge-queue/approve), and no mark, answer or reminder is ever taken as one. A record Sova kept
before marks existed, of a head that read Ready to land, is read as a mark at that commit, with no
not checked line.

**What clears it.** Three things: a new commit of real work on the branch (or a rewrite that leaves
the marked commit off it), the chat taking it back with `worktree undone`, and, before the branch
has landed and in work that has to be reviewed (§tools.spec-agreed/check), a change to the words or
the record of a promise it covers, in any draft folder it names, or a promise the draft changes now
and didn't then, or no longer changes. **A draft there now that needs the review and that the mark
doesn't name** doesn't clear it, but the mark doesn't stand while that draft is there, and the row
says which; once the draft is gone it stands again. So it is while Sova can't tell whether a draft
there needs one. A mark records whether **End review** and Spec were both on when it was given. Only
such a mark, and only while both are on, is judged by its promises or by the drafts there, also one
that covered no draft then; any other, and one from before marks recorded that, stands as it did.
After a landing, a promise that is only reworded gets its short review but needs no new mark
(§tools.spec-agreed/differences-card). A decision added to a promise, its verification note, its
`authority` and `evidence` labels or its list of open differences clears nothing. A catch-up merge
of the target into the branch (a merge commit that brings in only the target's work, which the queue
already tells apart from real work, §app.merge-queue/after-approval) keeps the mark: it still holds
at the new head and keeps the commit it was made at, which the row names ("Chat: marked done at
{that sha7}"). Uncommitted files, a failing check run or a conflict don't clear it: uncommitted
files (and, where the queue doesn't run the tests, the chat's failing check run) keep the branch
from Ready to land while they last, its row reading Marked done · can't land yet (below), and the
mark counts again once they're gone. A branch with nothing left to land reads Landed or Merged, and
its mark no longer counts for anything.

A worktree a session tracks in a repository the merge queue serves (§app.merge-queue/served) is
**Ready to land** at its head commit when, worked out with no model call beside its readiness
(§chat.worktrees/readiness):

- **its chat marked it done** at that commit, or at an earlier one with only catch-up merges since;
- git can read it, it has commits of its own left to land (§chat.worktrees/nothing-left), it has **no
  uncommitted files at all** (the one-or-two-file caveat of ready doesn't apply; what is kept beside a
  draft never counts, §tools.spec-agreed/never-lands), at least one commit ahead and no temporary commit
  subject. A conflict with its base doesn't keep it from Ready to land,
  so a marked branch that only conflicts reads Ready to land, and its chat is never asked to resolve
  the conflict itself (§chat.worktrees/blocks-landing): once the user lands it, the merge thread judges
  the conflict in line (§app.merge-queue/conflicts). The worktree's own readiness still says it
  conflicts until it has a landing;
- and its spec drafts fit (else it reads **Landing specs**, below).

**The chat's own check runs** hold a marked branch only where the merge queue doesn't run the
project's tests; where it does, they are a caution (§chat.worktrees/check-caution).

**What an extension says of it** (§app.extensions/ready-ask) shows beside the word, for the marked commit only. It is no
part of this reading: it never keeps a branch from Ready to land or Done, and the mark's answer never waits for it.

**A marked branch
something real holds** reads Marked done · can't land yet, never In progress or Not marked done, and
Sova tells its chat what holds it (§chat.worktrees/marked-held).

**The chat's other work never blocks it.** Open alignment questions (the differences card's open
questions included), a turn running, workers busy: none of these keeps a marked branch from Ready to
land, in its row, in the mark's answer, or in the early read of its drafts
(§chat.worktrees/landing-specs). What the chat fixes before it marks the branch, and what goes on
the card instead, is §tools.spec-agreed/check's and §tools.spec-agreed/differences-card's. Sova's
done gate, readiness, the merge queue and Land never read the card's answers, and a branch is never
held for the card. A row shows them as one quiet, muted note ("Its chat has 4 open questions", "Its
chat is working now"), never as its state; the differences card's questions aren't in it
(§chat.alignment/session-mark). It reads the same whether Decisions is on or off and whether the
model that judges turns (§app.decisions/attention-signals) is answering or down; a turn's outcome
plays no part in it.

**Not marked done.** A branch of real work whose code facts hold but whose chat hasn't marked it
done at its head reads **Not marked done**, in a neutral tone, never green, in every repository; in a
served one it keeps Land (§chat.worktrees/nothing-left): the user may land it anyway. Ready to merge
and Waiting for your OK no longer appear anywhere (§chat.worktrees/readiness).

**When a chat says to land a branch it hasn't marked.** When a chat's reply tells the user to press
Land or type "land it" for a branch of a served repository that isn't marked done at its head, Sova
reminds the chat once per head commit, as a merge queue request in its chat
(§chat.merge-queue/requests): "Your reply tells the user they can land {branch}, but you haven't
marked it done at {sha7}, so Sova doesn't show it as Ready to land. If its work is finished and
committed, mark it with the worktree tool: action done, path {path} (add unchecked: "…" for anything
you didn't verify). If it isn't finished, tell the user so instead. Marking it approves nothing:
Land stays the user's." The
check is a plain match on the reply's words, no model: the reply names Land or "land it", and names
the branch, or the chat has exactly one branch of real work that isn't marked. That reminder is only
for a branch that isn't marked: when the reply tells the user to land a branch that is marked but
held (Marked done · can't land yet), the reminder it gets, once per head commit, is the message above
that names what holds it. The reminder is never an approval and changes nothing on the branch.

**Queue on or off: the same mark, two outcomes.** Where the merge queue serves the repository a
marked branch whose facts hold reads **Ready to land**, with Land. Where it doesn't (not a registered
project, not set up, or its queue switched off, §app.merge-queue/served) the same mark reads **Done**,
with no Land, and Sova sends its chat none of the reminders or requests above (what an extension
found failing reaches it as a hidden note, §app.extensions/ready-ask): the user asks the chat
to merge it. An unmarked branch there reads Not marked done, or its readiness, with no Land; a marked
one that something holds reads Marked done · can't land yet, with no Land. Switching a
project's queue off or on changes what its existing marks show at once, with nothing marked again
(§app.merge-queue/switch). The branch summary of a project with no queue follows its marked branches
(§app.merge-queue/branch-summary).

A setup branch (one that changes the project's pipeline settings) needs no passing dry run to read
Ready to land: Land runs its dry run first, then lands by itself (§app.project-setup/land-gate), so
its row says so beside Land, "Needs a dry run: {why}" (§app.merge-queue/dry-runs), and its chat is
never told to start a dry run itself, nor sent a blocker for it. Its row reads the dry run state of
its head (§chat.worktrees/newest-commit).

Ready to land is stricter than Land: Land is offered on every branch with something left
(§chat.worktrees/nothing-left) and no uncommitted files that isn't already in the queue, whatever it
reads, and the row says its true state beside it (§chat.composer/worktrees-control,
§app.merge-queue/view). A marked branch blocked only for something its chat can fix
(§chat.worktrees/blocks-landing) is approved as Approved · waiting for a fix; whether a standing
approval goes back in line by itself reads that branch's code facts, never its mark
(§app.merge-queue/standing-approval).

**Docs land with the branch** (§chat.worktrees/landing-specs): its spec drafts don't keep it from
Ready to land, but each promise in them needs its chat's verification note, and drafts that wouldn't
land read **Landing specs** instead. **What still blocks landing** a marked branch, and why a
branch back with its chat isn't going back in line, is told to its chat and shown on its row
(§chat.worktrees/blocks-landing).

**One word wherever it is written.** The worktree's reason line reads the landing word: "Ready to land · 3 commits ahead" (ending "· docs: 2 new, 1
changed" when drafts land with it), "Landing specs · docs don't fit" (with "· can't land them: <why>"
once the session said why), "Marked done · can't land yet: 2 uncommitted files", "Marked done ·
checking its docs", "Not marked done · 3 commits ahead" for a served branch its chat hasn't
marked, and "Done · 3 commits ahead" for a marked branch where the queue doesn't serve the
repository. Every reader that writes the reason shows it as is: the Session tab's chip and line,
`session_detail`, and the branch labels the Overseer's and the agents' session lists print ("branch
feat/x (ready to land)"), and so do the attention digest's decide item ("Ready to land: feat/x",
§chat.worktrees/readiness) and the Overseer's roundup (§app.overseer/roundup). The row's badge
reads ready only from a worktree that is Ready to land or Done (§chat.worktrees/readiness).
## §chat.worktrees/check-caution — The chat's own check runs: a caution where the queue runs the tests

Where the merge queue serves the repository and the project's required merge checks include a test
check (§app.merge-queue/broken-check; a project that declares no merge list but has a test command
counts, `"none"` or builds and typechecks alone don't), what Sova reads from the chat's own check runs (a guess over its
shell commands) never keeps a marked branch from Ready to land (§chat.worktrees/ready-to-land), in any order of passes and
failures of any kind: the queue's own checks judge the branch after Land
(§app.merge-queue/standing-approval). When the newest run of a kind that counts for the branch
failed (§chat.worktrees/newest-commit), its row shows it as a **caution**, one line under the word in
the warning tone, "Caution: Chat's last test run failed at {sha7}: 1 failing file." (also at the end
of the Session tab chip's hover), naming the run by the kind it is filed under; the mark's answer says the same and tells the chat to take the mark back if it is
still true (§chat.worktrees/tool), and Land's confirm and Land All's repeat it (§chat.composer/land-confirm). After
Land the queue never waits on that reading either (§app.merge-queue/approve,
§app.merge-queue/standing-approval). Where the queue serves the repository but its merge checks
include no test check, and where it doesn't serve it (a marked branch reads Done there), the chat's
own checks still hold, as before:
the newest check run of each kind (test run, typecheck, build) that ran in that worktree isn't
failing, and no failing run of that kind that isn't placed in any of the chat's worktrees is newer
than it (§chat.worktrees/newest-commit). A run in another of the chat's worktrees never counts for
it.

## §chat.worktrees/marked-held — Marked done · can't land yet, and what Sova tells its chat

**Marked done · can't land yet.** A branch its chat marked done whose mark stands at its head never
reads In progress or Not marked done. When something real still holds it (uncommitted files left
after the mark, a temporary commit, or, where the chat's checks still hold, its failing check run),
it reads **Marked done · can't land yet: {reason}**, in the warning tone, listed with the ready
branches (after them; in the project's Sessions tab its session is in Ready to land, counted as "{n}
can't land yet") but not counted in "{n} ready", naming the one thing that holds it ("Marked done · can't
land yet: 2 uncommitted files", "… temporary commit ("…")", "… this chat's last test run at {sha7}
failed: 1 failing file"). For the few seconds Sova tries its drafts (§chat.worktrees/landing-specs)
it reads **Marked done · checking its docs**, in the info tone; drafts that don't fit read Landing
specs. Land on a
Marked done · can't land yet row approves it as Approved · waiting for a fix (§app.merge-queue/approve).

**Sova tells a marked chat what holds it.** When a marked branch of a served repository is held by
something its chat can clear (Marked done · can't land yet), Sova tells its chat on its own, once
per head commit, when the chat goes idle (or at once, when its reply tells the user to land it), as a
merge queue request (§chat.merge-queue/requests): "You marked {branch} done at {sha7}, but it can't
land yet: {what}. On {branch}, {fixes}. Your mark stands at {sha7}: don't mark it again for this
commit. A fix that needs no commit (removing what is uncommitted) leaves it standing, and the branch
reads Ready to land by itself; a fix that is a new commit of real work, or rewrites the commit, takes
the mark back: mark it done again then. Until it reads Ready to land, don't tell the user it is
ready; then the user lands it with Land (or by typing "land it" in this chat, which you record with
the worktree tool's land action). Nothing has been landed or approved yet." It never tells a marked chat it hasn't marked the
branch, and never asks it to mark again for what holds it. A branch the user already approved hears
it the queue's way instead (§chat.worktrees/blocks-landing); Landing specs has its own request.

## §chat.worktrees/landing-specs — Landing specs: the drafts that land with a branch

Spec drafts in the worktree don't keep it from Ready to land: the merge queue makes them official in
its merge copy before the checks run (§app.merge-queue/run; whether a draft is official is
§tools.spec/draft-official). A draft proved landed (§chat.worktrees/nothing-left) has landed
already: on a branch with newer commits it is neither tried again nor counted as docs that land.
Each promise in them still needs its chat's own short verification note (the draft tool's
`evidence --note`, §tools.spec/land) before the head counts as Ready to land. Once per head commit
and set of drafts (their files and verification notes alike, so a note added later is tried again),
Sova tries the branch's own drafts the way the landing will (the draft tool's `land` without
writing, naming each of them with `--draft`, so a draft the target already carries never holds it or
answers for it, §chat.worktrees/drafts-never-land; in a process of its own for at most a minute,
never holding up readiness), on a head whose own code facts hold whatever else its chat is doing
(open questions, a turn running, workers busy), and keeps the answer per worktree, head and drafts;
until it has answered, the head isn't Ready to land yet, and a head its chat marked done reads
Marked done · checking its docs meanwhile, never Not marked done (§chat.worktrees/ready-to-land).
When they would land, the landing is Ready to land and carries its docs: how many drafts, how many
promises are new and how many changed, and their names. When they wouldn't (a promise with no
verification note, one that changed in the branch's spec since its draft was made, a proposal mixed
into a file that lands), the landing reads **Landing specs** instead (the Session tab's chip and its
line "Landing specs · docs don't fit"). Sova then tells the session once per head commit, when it is
idle, as a merge queue request in its chat (§chat.merge-queue/requests: marked as the queue's, never
as the user's), what doesn't fit and to fix it in its drafts, which needs no commit (never while
that commit is in line or already landed, §chat.worktrees/blocks-landing). What it says comes from a
new try of the drafts begun once the chat is idle, never from an answer read while it worked, and
when they fit by then nothing is sent. Before Land it ends "Once they fit, the user presses Land;
nothing has been landed or approved yet." The chat answers the request (§chat.merge-queue/answers):
Fixed (drafts), Needs you, or Can't with its why, which is shown on the chip ("can't land them:
<why>"); the free-text `Can't land specs: <why>` line is no longer read. Drafts whose files change
after the user approved the branch are the queue's to catch: a change that only makes them fit,
confirmed by the merge thread, is re-pinned with no new Land; any other waits for the user as
"Drafts changed since you approved" (§app.merge-queue/after-approval). A draft's files, here and
wherever Sova asks whether drafts changed, are the draft tool's own (`draft.json`, `base/`, `spec/`,
`evidence/`): what else sits in its folder, the reports kept beside it included
(§tools.spec-agreed/reports), is never read for what it holds and never counts as a change
(§tools.spec-agreed/never-lands). Whether its promises were reviewed is asked only at the done mark
and before the worktree tool merges into a branch that isn't the one the project lands onto
(§tools.spec-agreed/check, §chat.worktrees/tool), never by a landing.

**After a send-back for its drafts.** When the queue's docs step sent the branch back because its
drafts don't fit (§app.merge-queue/run), the sent-back commit can be Ready to land again with no new
commit: once its drafts have changed since it was sent back (adding a verification note counts), the
branch's head is still that commit, its worktree is still there, and Sova's try of the drafts as
they are now finds nothing that doesn't fit, the head reads Ready to land at that same commit. With
the user's Land standing and the merge thread's check of the fix, Sova re-pins the drafts and puts
the entry back in line by itself (§app.merge-queue/standing-approval); no Land is offered for it. An
edit that leaves something unfit keeps it with the chat. A branch sent back for any other reason is
never Ready to land at the sent-back commit; a newer commit is. "land it" typed in its chat is still
the user's approval of the head at that moment, with its drafts as they are then.

## §chat.worktrees/drafts-never-land — Spec drafts are set aside at Land, never landed on the main branch

While a branch is in progress, a spec draft is an ordinary file of it: a chat may commit its drafts
there, and a pushed branch or a pull request shows them among its changes, for review. Only the
official spec a draft produces ever reaches the main branch; the draft itself never does. The main
branch is the one others land into, by one rule for the queue, the chat's own merge, readiness and
the safety net (§chat.worktrees/drafts-safety-net): the merge queue's target, else the branch `origin`'s HEAD names, else
`master`, else `main`.

**On the main branch itself.** In the project's main checkout on the default branch, drafts stay
uncommitted, on this computer only. Every other worktree of the repository sees its drafts as
ordinary files of its branch (§tools.spec/main-checkout-drafts). A chat working there makes its
drafts official with the draft tool's `land --commit HEAD` before its last commit, and commits the
spec files it names (§tools.spec/mode-reading).

**Nothing is added to the project.** For any of this, Sova commits no ignore rule for drafts and
adds no tracked file, Git setting or `info/exclude` line to the project: each ignore file it writes
is untracked and ignores itself. A project without a spec, or one whose drafts Git never tracks,
gets no extra commit, ref move or network call from any of this.

Its parts:
- §chat.worktrees/drafts-set-aside — Land sets the branch's drafts aside
- §chat.worktrees/drafts-after-landing — What a landing leaves on the main branch and in the folder
- §chat.worktrees/drafts-safety-net — Landed drafts still in Git, or deleted by a catch-up, are settled

## §chat.worktrees/drafts-set-aside — Land sets the branch's drafts aside

**Which drafts are the branch's.** A draft the target already tracks is never the branch's own,
even one the branch edits. Of the others, a branch's own drafts are the ones Git doesn't track and
each one the branch adds or changes since its merge base with the target. Only those are set aside,
made official when it lands, tried for Ready to land (§chat.worktrees/landing-specs) and counted as
drafts left to land (§chat.worktrees/nothing-left). When git can't tell them, Land or the run stops
with that, never reading it as none.

**Set aside at Land.** When the branch is sent to land, Sova takes out of Git, on the branch, the
own drafts its head tracks that the target doesn't, in one commit whose only change is their
removal: "Spec drafts set aside for landing: <names>". The files stay in the chat's folder. Each
draft folder is kept out of Git by an untracked `.gitignore` of `*` of its own, which ignores itself
too, so the folder reads clean and a kept draft never counts as an uncommitted file. That happens:
- through the merge queue, when the user's Land (the button, or `worktree land` on their typed
  go-ahead, §chat.worktrees/tool) is accepted for the branch's tip. The set-aside commit is then
  the approved commit that lands, by every way of landing: a merge commit, one commit, a pull or
  merge request, or a pushed branch. The same holds for Land Without Its Specs, and for a checked
  fix the queue re-pins at the branch's tip (§app.merge-queue/send-back);
- in a repository the queue doesn't serve, by the chat's own merge into the main branch
  (§chat.worktrees/tool), just before it makes the drafts official.
The commit takes nothing else from the folder: it is made in a private index, and it moves the
branch only while the branch is still at the head Sova read. Then only those folders leave the
folder's own index. If the chat commits in that same instant, or git is at work there (its index is
locked), nothing changes, and Land is refused with the reason "… is busy (git is at work there): its
spec drafts couldn't be set aside, try again". An old draft the main branch already has is never set
aside. A project without a spec, or a branch with no draft folder in Git that the target lacks
(Sova's own project, whose drafts Git ignores), gets no commit and no git write.

**Committed or not.** The queue's Land still refuses a branch with uncommitted files, a draft never
committed included (§app.merge-queue/approve): the chat commits it first, and Land then sets it
aside. The chat's own merge takes the branch's drafts committed or not.

## §chat.worktrees/drafts-after-landing — What a landing leaves on the main branch and in the folder

**What reaches the main branch.** After a landing, the main branch's `.sova/spec/drafts/` holds
exactly what it held before, apart from an old draft the branch removed (below). No draft folder of
the branch's arrives, and each draft the main branch already had stays byte for byte as it was. What
the drafts say arrives only as official spec, in the landing's docs commit. A queue landing that
still meets drafts in Git leaves them out all the same (§app.merge-queue/run): an approved commit
below the branch's tip, or a re-pinned fix whose set-aside met a busy folder. The branch's own draft edits never
enter the merge, so Git can never carry one onto another file (an edit of a landed draft onto the
official claim it became). A conflict only in files under `.sova/spec/drafts/` never stops a
landing: Sova keeps the target's side and goes on, and it never reaches the merge thread, the chat
or the user as a conflict (§app.merge-queue/conflicts). Without a queue, a branch whose commits
carried drafts is merged into the main branch with a merge commit, never a fast-forward. So no
commit on the main branch's own line ever holds a draft.

**Pull and merge requests.** Sova pushes the branch exactly as the chat's folder has it, with the
set-aside commit and the spec docs commit, never a copy only the host has
(§app.merge-queue/publish). The request shows the official spec change and the set-aside, and the
drafts' own commits stay in its history. Whichever way the host merges it (a merge commit, a squash
or a rebase), no draft reaches the target. Once merged, the branch reads Merged, a squash or rebase
included. A request someone merges on the host without Land doesn't pass through Sova: the drafts it
brings to the main branch are left there like any old draft.

**After it lands.** The drafts stay in the chat's folder, out of Git, marked landed in their own
`draft.json` (§app.merge-queue/land), and the folder reads plainly Merged
(§chat.worktrees/readiness). Taking the main branch's newer work into the branch with plain git (a
merge or a pull) leaves them as they are. To change the spec again, the chat edits the kept draft
where it is, with no commit. Land Again makes the newer text official with no new set-aside, never
as a clash with the draft's own landing. It is still refused when something else changed the same
promise on the main branch since (§tools.spec/land). After Land Without Its Specs, the draft stays
in the folder, not landed, and the branch still has it to land: a later Land makes it official. A
kept draft put back in Git on purpose (`git add -f`) loses its ignore file at the draft tool's next
write to it, and the next Land sets it aside again (§tools.spec/draft-hygiene). A kept draft is a
local file: it isn't on other computers, later pushes don't carry it, and checking out in that
folder a commit from before the set-aside replaces it with the committed text.

**Old drafts on the main branch.** Sova itself never removes, re-promotes, sets aside or counts as a
branch's own a draft the project committed to its main branch earlier (by hand, or brought by an
older landing). A branch that removes one whole has that removal land. A branch that edits one has
the edit left out, by every route, and the landing says so. The queue's landed card, and a pushed
or requested branch's card, reads "Its change to <names> was left out: old drafts on main are only
changed there." The chat's own merge says the same in its answer. Before a pushed or requested
branch is published, Sova puts the target's version of that draft back on the branch, in the spec
docs commit or, with none, in a commit of its own ("Old spec drafts left as the main branch has
them: <names>"). The chat's folder then shows the target's version, and the edit stays in the
branch's history.

## §chat.worktrees/drafts-safety-net — Landed drafts still in Git, or deleted by a catch-up, are settled

Some branches still carry landed drafts in Git: an older commit of theirs
landed, or a re-pinned fix's set-aside met a busy folder. On other branches a catch-up deleted a landed draft from
the folder. Sova settles both. It runs right after a queue landing, after the host merges a request,
on each reading of a merged branch folder (at most once a minute per folder) and at the end of each
run of the chat that tracks the worktree. It acts only once the folder is at rest: nothing
uncommitted (what is kept beside a draft never counts as uncommitted: `agreed.md`, `first-wording/`,
`reports/`; §tools.spec-agreed/never-lands), and no merge in progress. It touches only drafts proved landed: a
landing receipt whose
commit the main branch contains, or recorded promotions whose commit of the draft the main branch
contains.
- A landed draft still in Git, last changed by a commit the main branch doesn't hold (after a
  one-commit landing), is set aside with the same guarded commit. A busy folder waits for the next
  time.
- After a merge-commit landing the main branch holds that commit, so the draft is left in Git. A
  set-aside there would make the next catch-up stop at a conflict. Instead a plain catch-up deletes
  the branch's copy cleanly, and Sova then puts it back as the branch last had it, untracked, with
  its own ignore file. It puts back only a deletion a merge or pull brought, read from the branch's
  reflog: a draft the chat removed itself stays removed.
- A request or pushed branch whose approved commit still carries its own drafts has them set aside
  in the chat's folder before anything is published, waiting while that folder isn't clean.
A folder without `.sova/spec` costs one check that the folder exists.

## §chat.worktrees/blocks-landing — What still blocks landing, and why a branch isn't back in line

**What still blocks landing.** When a chat marks a branch done (§chat.worktrees/ready-to-land) in a
repository the merge queue serves (§app.merge-queue/served) and the branch isn't Ready to land at its
head for reasons the chat can fix itself (a temporary commit subject or uncommitted files that
appear after the mark, which a mark itself refuses, §chat.worktrees/ready-to-land; its own last check
run failing, only where the chat's own checks still hold: a repository the queue doesn't serve, or
one whose merge checks include no test check; spec drafts that don't fit; never a conflict with its
base, which the merge thread judges once the user lands it, never the chat's other work, and, where
the queue runs the tests, never the chat's own check runs, which are a caution only), the mark's own
answer says what still blocks it, each blocker counted, and how to fix it: "Marked {branch} at {sha7}
done, but it isn't Ready to land yet: this chat's last typecheck at {sha7} failed: 2 type errors. On
{branch}, {fixes}. Fix that and the mark stands (a fix that is a new commit of real
work takes it back: mark it done again then). Nothing has been landed or approved." (where the
queue doesn't serve the repository the same answer says "isn't Done yet"; while Sova still tries
its drafts, it says so and that the row shows the answer). Before Land the chat hears it in that
answer and, when its marked branch is still held (or becomes held at the same head, as by files left
uncommitted after the mark) once the chat goes idle, in one merge queue request per head commit that
names what holds it (§chat.worktrees/ready-to-land, "Sova tells a marked chat what holds it"), never
more, and never one telling it to mark the branch. The row reads Marked done · can't land yet
meanwhile. The user may press Land already: the branch then waits as Approved · waiting for a fix and
goes in line by itself once nothing blocks it. After Land, what still blocks it goes as a merge
queue request in its chat (§chat.merge-queue/requests), once per head commit, and, when the branch
also conflicts, adds "It also conflicts with {base} in {n} files: don't resolve them yourself; once
the user presses Land, the merge thread judges them.": it is told to fix them
on its branch and answer the request (§chat.merge-queue/answers), that the user's Land stands and the
branch goes in line by itself, and never to ask the user to land it again. The request names no
card, and waits for the chat's turn to end; nothing is sent for an archived or terminal session.
Nothing is sent, either, while the branch sits at exactly a commit the user approved that is in line,
checking, waiting for the user's decision, open on the host or already landed: a change made now
would only move the branch off that commit. And nothing is sent when no commit of its own is left to
land (§chat.worktrees/nothing-left). A note comes again only once the branch has a new commit of real
work. A branch that is Approved · waiting for a fix or back with its chat isn't in line and still gets
its requests: they are how it hears what to fix. The Landing specs request
(§chat.worktrees/landing-specs) holds back the same way.

A failing check run is named as whose run it is and what failed, never as "a failing check run",
here and in the worktree's readiness reason alike, so the chat reruns or fixes it rather than taking
it for the queue's run: "this chat's last test run at {sha7} failed: 1 failing file,
server/x.test.ts", naming the commit it ran at; a failing run at an older commit than the head still
blocks until newer evidence clears it, where the chat's checks still hold, and is otherwise the row's
caution, worded the same way (§chat.worktrees/newest-commit). The run is a "test run", a
"typecheck" or, when its output doesn't say, a "check run"; what failed is what its output names:
"{n} failing files" with up to three named ("+{n} more" past them), "{n} failing tests", "{n} type
errors" with their files, or nothing ("this chat's last check run failed"). Only a run that counts
for that branch is named: one that ran in its worktree, or a failing one not placed in any of them.

**Why a branch back with its chat isn't going back in line.** A branch back with its chat whose fix
isn't Ready to land says why, on its row and card ("Not back in line yet: {why}.",
§app.merge-queue/view), and its chat is told the same in a request. {why} comes from the reading of
that worktree its owning chat last published, read only, never a fresh read, and kept for a few
seconds:
- the reading's own words when the branch's own facts don't hold: "temporary commit: …", "this
  chat's last test run failed: …" (only where the chat's checks still hold), or another of the worktree's reasons that is about the branch, never
  the chat's open questions or a turn running;
- "its spec drafts don't fit" when it reads Landing specs at that commit;
- "{n} uncommitted files in its folder: commit or remove them first", or "its chat hasn't marked it
  done", when the code conditions alone hold but it isn't Ready to land;
- nothing when it is Ready to land at that commit.

When no reading can say (no owning chat, an archived one, a chat not read yet, no such worktree in
the reading, a merged or gone worktree, or a reading that is Ready to land at another commit), the
queue's own checks answer: "its newest commit is a temporary commit ("…")" or "{n} uncommitted files
in its folder: commit or remove them first", else nothing.

## §chat.worktrees/newest-commit — A branch's row reads its newest commit

Every row and card that speaks for a branch (the session pane's Worktrees rows and their branch card,
the composer's worktrees control and its modal, the Merge Queue tab's rows and the chat's queue card)
reads the branch's **newest commit**, never an older one's state as its current one:
- **Its dry run.** The dry run state it shows (§app.merge-queue/dry-runs) is the one of the head
  commit: a dry run of an older commit, passed, failed or stopped, is never shown as the branch's, so a
  head with none reads Needs a dry run (or the dry run its Land waits for). An older commit's dry run
  shows only on the Dry runs tab and its own run page. A failure the target shares never says "fix
  it": it reads "Fails on {target} too: not this branch's" (§app.merge-queue/fix).
- **The chat's own check run, per branch.** Sova reads each check run (a `bash` call running a test,
  typecheck or build) with the folder it ran in: the folder a leading `cd <dir>` in its command names,
  else the chat's own folder. Only that one leading `cd` moves it: a run moved any other way (`pnpm
  -C`, `--dir`, `--prefix`, `--cwd`, a subshell, a second `cd`, a variable) isn't placed; quoted text
  (a grep pattern's `\(`, a message) moves nothing. A `project_verbs` `test` run (§app.project-services/test) isn't
  counted as a check run. A run whose folder is inside one of the chat's tracked worktrees is
  **placed** in that worktree and counts only for it: a failing run in one worktree never blocks
  another. This holds for every run Sova reads, old or new: one recorded before runs were placed is
  read from its command and its chat's folder the same way. For each worktree and kind, the newest
  run placed in it decides, whatever its result; so a failing run in A followed by a passing run in
  B leaves A blocked. A run Sova can't place (its folder in none of the chat's worktrees, or one it
  can't tell), old or new, counts for every worktree of that chat only when it failed: it blocks
  each of them until a newer run of that kind placed in that worktree replaces it. A passing run that
  isn't placed clears nothing.
  "this chat's last test run failed: …" (and its typecheck and check run forms,
  §chat.worktrees/blocks-landing) names the commit the run was at, "this chat's last test run at
  {sha7} failed: 1 failing test". A failing run **keeps blocking**, its line naming the commit it ran
  at, until there is newer evidence: a newer run of the same kind that counts for that worktree (a
  run's kind is its command's: a test run clears a test run, a typecheck a typecheck, a build a build,
  any other check run only another check run; a command that runs several checks, such as `pnpm run
  typecheck && pnpm test`, counts for each kind it runs: passing, it passes each of them; failing, it
  fails the kind its output names when the command runs that kind, else each kind it runs; a run is
  always named by the kind it is filed under), a passing merge-queue run of a later commit of the
  branch, or a passing dry run of a later commit that ran a check of that kind (for a test run, one
  that ran tests or the project's test command). A dry run of setup steps only, or of checks of
  another kind, never clears it; nor does a passing run of another kind, nor a new commit alone, since
  a chat runs its tests before committing what they tested. Until then, whatever commits came after
  it, what it does depends on the project (§chat.worktrees/ready-to-land): where the merge queue
  serves the repository and its merge checks include a test check, it is a **caution** only, shown on
  the row, in the mark's answer and in Land's confirm, and never keeps a marked branch from Ready to
  land or holds an approved one out of line; elsewhere it keeps the branch from Ready to land (a
  marked one reads Marked done · can't land yet, an unmarked one In progress) and counts as what
  still blocks landing. Once a passing dry run or merge-queue run of a later commit clears it, it shows only as history,
  "this chat's last test run at {sha7}, an older commit, failed: 1 failing test". When Sova doesn't
  know the run's commit, it says when the run was ("2h ago") and blocks the same way; a dry run or
  merge-queue run counts as of a later commit when its commit was made after the run (its committer
  date).
- **Its readiness and its notes.** A reason line, a "Not back in line yet" reason or a request text
  written for an older head is read again for the new head, never kept: a new commit makes the row
  read afresh within the time its reading takes (§chat.worktrees/readiness), and until then shows the
  new head's commit with no stale verdict.

## §chat.worktrees/landing-answers — The typed go-ahead, kept and handed to the queue

Sova keeps the user's go-ahead typed in a branch's own chat in `<state root>/landing.json`,
outside every repository. That chat's `worktree land` (§chat.worktrees/tool) records it for the
branch at its head commit (one record naming the whole set when it lands several,
§chat.worktrees/land-set), marked as typed in the owner's chat, with or without specs, with or
without review, and as a pull or merge request when the words asked for one
(§app.merge-queue/strategies), as the user said; the newest 200 are kept. Each one also keeps the branch's spec
drafts as they were: their names and one hash over the files under each draft's `spec/` (its
`draft.json`, where notes and evidence go, apart). Every writer holds one lock while it re-reads and
replaces the file, so two records written at once never drop each other. The file holds go-aheads
only: the Not Yet answers and docs entries an older file still lists are ignored, and the next write
drops them; older records' `by` values still read.

The merge queue reads each new typed go-ahead once (the go-aheads already in the file when it first
starts are never taken) and never takes the record's word for it: it counts only when the chat it
names is working on that branch and that chat's saved conversation shows, on its active branch,
this tool's answer recording that branch at that commit, after a user message that passes the same
typed-word rule as the tool (§chat.worktrees/land-own-word); each recorded answer approves once
(§app.merge-queue/typed-check). Then it turns it into an approval of that branch at
that commit, exactly as a Land would be (§app.merge-queue/approve): the same pinned commit and
drafts, the same refusals. With or without specs, with or without review, and a pull or merge
request come from the user's words in that message, never from the record; the order and each
branch's position come from the tool's answer in the saved conversation, never from the record
alone, and a set is queued whole or not at all (§app.merge-queue/land-set). A go-ahead the queue
refuses (one the chat's conversation doesn't show: "{branch} at {sha} couldn't be queued to land:
Sova found no "land it" typed by the user in this chat for that commit. They can type it here
again, or press Land."; uncommitted files, nothing to land, a repository
the queue doesn't serve, one whose queue is switched off included: "not a project the merge queue
serves: merge it into main from the chat", with no queue record made, §app.merge-queue/served; in a served repository, a commit that is
no longer its branch's head because the branch was amended or rebased since: "{branch} at {sha}
couldn't be queued to land: that commit is no longer the head of {branch}. Type "land it" again
to land its new head.", never the not-served sentence) is told to that chat's model with the reason, as a hidden line at its next turn,
never as a message drawn as the user's (§chat.merge-queue/chat-turns). Nothing else acts on
the file, and a go-ahead is never the user's agreement to the promises that land: no record is
stamped `agreed` by it.

**Enforced by the queue.** A served project's merge queue is the only way into its target: `worktree
merge` into it is refused (§chat.worktrees/tool), and the Project Overseer's Merge Branch reads
Land and approves the branch in the queue (§app.project-overseer/coding-worktrees). A merge into
any other branch needs no go-ahead. A commit made to the target from outside the queue is allowed,
and the queue pauses on it (§app.merge-queue/master-moved).

## §chat.worktrees/cleanup — The one removal step

Every way Sova removes one of your worktrees goes through one removal step on the server
(`server/worktree-cleanup.ts`): automatic retirement (§chat.worktrees/retirement), `sova_archive`
with `worktrees: "remove"` (§app.overseer/tools), a project page's Remove Worktree
(§app.project-overseer/coding-worktrees), a Worktrees row's Remove Worktree where retirement is off
for the install or switched off (§chat.worktrees/pane), the teardown of a copy whose worktree Sova cut
(§app.project-services/teardown) and a Setup chat's empty worktree (§app.project-setup/chat). No
button removes worktrees in bulk, nobody confirms a list of them, and a chat never decides what to
delete. Only the merge queue's own scratch copies go by another way (below), and the `worktree`
tool's merge stays non-destructive. Deleting archived work that never landed is a separate feature
and isn't this step. Discard Branch… (§app.merge-queue/discard-branch) removes a folder by the same
removal and proof, but keeps no backup: it pins nothing, writes no ledger entry and deletes the
branch at the tip you saw, whatever the Delete branches setting says.

- **Which trees.** Git's own list (`git worktree list`) for the repository: every linked worktree in
  it, wherever its folder is; the main checkout is never one. A remote session's folder has none.
  Each is **finished** (the shared answer's whole reading says nothing is left,
  §chat.worktrees/nothing-left, and its branch's tip has moved off the commit it was created at),
  **empty** (its tip is still the commit git's reflog says the branch was created at; with
  no reflog, a branch in the main branch counts as finished), or **has work** (anything else, a tree
  on no branch included). The merge queue's own scratch copies (§app.merge-queue/resolve-copy) are
  none of these: they are never counted, listed, held or removed here.
- **Finished is about removal, not the label.** The three kinds above decide only when and whether Sova
  removes a tree or its branch, and how it is counted here; wherever removal speaks of a branch with no
  commits of its own (§chat.worktrees/retirement, §app.overseer/tools), it means **empty** as defined
  there. What a row reads is §chat.worktrees/merged-state's to say. So a branch that only took in its
  target is finished here, its tip having moved, and goes when and as any finished one does, while its
  row reads No commits yet before and, by the ledger, **Removed · no commits** after, never Landed ·
  cleaned up.
- **Nothing left in the folders, on a git that can do it.** The trial merge behind "merging would
  change nothing" normally runs outside the project, so nothing it writes, a merge driver's temporary
  files included, is left in the main checkout or any worktree, even when git is stopped at its time
  limit. The exception is a project with a `.gitattributes` file on a git older than 2.43, or one
  whose version can't be read: that git can't read the attributes from outside, so the merge runs in
  the checkout. Its answers stay right, and a merge stopped at its time limit can still leave git's
  temporary files there.
- **The count.** `GET /api/worktrees/summary?path=<session>` answers the repository's linked total,
  how many are finished, empty or have work, how many are held, how many retired in the last 7 days,
  and why retirement is off here if it is (§chat.worktrees/retirement). While retirement is off it
  answers no held count and doesn't read retirement's working record. Worktrees a queue chat made
  are in no count. It is cached per repository for about 30 seconds, and a change to git's list of
  worktrees or a removal drops it.
- **What holds a tree.** What can't be rebuilt, by the one rule in §chat.worktrees/leftovers, and what
  is using it, by §chat.worktrees/retirement, each checked again right before its removal. Each tree
  held carries one reason. A tree with work is never removed.
- **No dry run, no list to confirm.** Nothing posts a list of paths any more. For one release
  `POST /api/worktrees/cleanup` removes nothing and answers "Sova retires finished worktrees on its
  own now. Nothing was removed.", or, while automatic cleanup is switched off, "Automatic cleanup is
  switched off for now. Nothing was removed.", so a page still open gets a plain answer, and then the route goes.
- **Removal.** The folder goes first, from the main checkout, with `git worktree remove -- <path>`,
  never `--force`, so git refuses a tree that changed under it; for a folder already gone the same
  command only drops it from git's list. The one `--force` in Sova is Remove Anyway's, at the user's own
  click, on exactly the listing they confirmed (§chat.worktrees/leftovers), which Discard Branch…
  uses the same way. What happened is read back
  from what git and the disk say, not from git's exit code. A folder with another registered worktree
  or the main checkout inside it is held. Then its last commit is pinned, whatever becomes of the
  branch: under a private reference of Sova's, which no branch list or screen shows and git's own tidy-up
  can't drop, so that commit stays restorable for good. Whether the branch then goes is the project's
  **Delete branches when cleaning up** (§chat.worktrees/retirement): off, it stays, and the ledger says it
  was kept. A project page's Remove Worktree and a copy's teardown don't read that setting. With no pin a
  branch stays. A branch on the main branch
  goes with `git branch -d`; any other, or one `-d` won't take, goes only at exactly the commit just
  pinned. A branch that moved in between, or that another folder has checked out, stays. A project
  page's Remove Worktree deletes only a branch merged by ancestry
  (§app.project-overseer/coding-worktrees), and a copy's teardown keeps it always. Git's
  refusals are reported, never forced. No session file is written.
- **A delete that stops part way.** Git can drop a tree from its list and still leave files behind, a
  writer inside it having refilled the folder. That is never reported as refused or kept. The step
  finishes it only under the proof for a leftover folder (below); otherwise the folder is held, with
  what remains named ("Git stopped part way ({git's words}). {why} Still in it: {files}."). A partial
  entry's branch finishes at its recorded commit once the folder is gone, unless the setting kept it or
  something newer in the ledger speaks for that path.

  Git can also die with `.git` gone and the tree still on its list. What is left then goes only under the
  same proof, and then that one registration is dropped, by `git worktree remove` of the gone folder,
  never `--force` and never a prune, which would forget every other worktree whose folder is missing. A
  stop mid-removal is finished this way at the next pass only from the removal's own intent, for that
  exact path, branch and tip, on a tree that isn't locked: a branch that moved, or a lock, holds with the
  reason. A folder git lists with no working `.git` and no intent of Sova's behind it is left untouched,
  and its Held row says how to mend it with `git worktree repair`. A removal killed before `.git` goes,
  with tracked files already gone, is a working tree with deletions: it holds as uncommitted files.
- **A leftover folder**, one left behind with no working branch, is found only from chats' worktree
  records and the ledger, never by sweeping a directory. A folder with no record is never touched. It
  is deleted only when all of this holds: a chat's worktree record or the ledger names its path; it
  is this repository's (§chat.worktrees/leftovers, "A folder left behind belongs to one repository"); it
  is a real folder directly inside the worktrees location, `<parent of the main checkout>/.worktrees`;
  it holds no `.git`, or only a stale pointer file whose admin directory is gone, which is what a
  partial delete leaves; git has no registration of it, or of another worktree or the main checkout
  inside it (a removal's intent for that exact path, branch and tip stands in for this and for being
  inside the worktrees location, while a project page's Remove Worktree and a copy's teardown, which
  have no intent, still need the location); its branch is gone, or has nothing left, with no open queue entry; no process's working
  directory or open file is inside it, and no live record; no chat with its folder there or tracking
  it is using it now; and every file in it is already in git, by content, or of a kind
  §chat.worktrees/leftovers lets go, judged by the repository's own ignore rules, and a spec draft not
  proved landed is never one. In git means a blob some ref reaches: a dangling one doesn't outlive git's
  own tidy-up. A chat is using it when it is running, open in a TUI, holding workers,
  active in the last 10 minutes, or, on macOS, has its sandbox on (§chat.worktrees/retirement). An
  archived or long-idle chat doesn't hold it: its next message brings the worktree back. A chat file
  that can't be read holds it, as any doubt does. A partial delete, a project page's Remove Worktree
  and a copy's teardown ask this same proof. Symlinks inside are deleted, not followed. Its branch's
  last commit is pinned before the folder goes, and the branch follows the project's setting. A chat's record or a ledger entry naming a branch that is
  never retired (§chat.worktrees/retirement) says nothing about that branch: only the folder goes, and
  that branch is neither pinned nor deleted.
- **The ledger.** Each removal by retirement, archive or a row's Remove Worktree appends `{v: 1, path,
  branch, commonDir, tip, merged: "ancestor" | "content" | "leftover" | "empty", branchDeleted, at}`,
  with when it applies `noCommits`, `target`, `retired`, `queueMade`, `pinned`, `partial`, `keptChats`, `branchKept`, `restoredAt`
  and `backAt`, to `<state root>/removed-worktrees.json`, written by atomic rename, the newest 2,000
  kept. `tip` is the last commit; `keptChats` is how many test chats moved aside before it went
  (§chat.worktrees/leftovers); `branchKept` says the setting kept the branch, so nothing later deletes it;
  `leftover` is a branch whose only commits past the target were
  merges, one at the commit that landed, or a folder left behind. `noCommits` marks a branch whose history,
  right before the removal, showed it had only followed its target from the start a chat records for it:
  the row then reads Removed · no commits, the branch deleted or not. An entry without it, because no
  chat records the tree, the history proved nothing or the entry is older, reads as its `merged` says:
  Removed · no commits for `empty`, else Landed · cleaned up. So work that landed stays Landed · cleaned
  up when its branch is restored, takes its target in and is cleaned up again. A partial entry is what the next
  pass looks at again, until its folder is gone. Readiness reads the ledger for a removed tree whose
  branch was deleted (§chat.worktrees/readiness). An entry trimmed from it loses the name, never the
  pinned commit. A project page's Remove Worktree and a copy's teardown write no entry, so
  once the first has deleted a branch with no merge recorded, the chat's own row reads Removed · no
  record of a merge.
- **The merge queue** removes no worktree of yours. A landing wakes retirement, and retirement asks
  the queue only whether a branch has an open entry. The queue removes only its own scratch copies,
  itself, once their attempt ends (§app.merge-queue/resolve-copy).

## §chat.worktrees/leftovers — What can't be rebuilt keeps a worktree, and Remove Anyway

Git's own `worktree remove` deletes, without asking, every file the tree ignores and every
repository nested in its folder, uncommitted work included. So at the one removal step
(§chat.worktrees/cleanup) Sova first reads what the tree holds, again right before the removal,
after the use checks. This section is the only answer anywhere in Sova to "what can't be rebuilt":
no project, list or other rule adds to it.

- **The read.** Git's status of every uncommitted and untracked file, its list of files flagged
  skip-worktree or assume-unchanged, which status doesn't show, and its list of ignored files, then a
  walk of the folder that never follows a symlink.
- **Rebuildable.** A file git lists by itself is judged by itself (an ignored `build/.env` in a
  tracked `build/` is work). The folders `node_modules`, `__pycache__`, `.pytest_cache`,
  `.mypy_cache` and `.ruff_cache` count at any depth, inside your own ignored folders too; `dist`,
  `dist-*`, `build`, `out`, `target`, `coverage`, `.cache`, `.turbo`, `.vite`, `.next`, `.nuxt`,
  `.svelte-kit`, `.parcel-cache`, `.cpcache`, `.shadow-cljs` and `.gradle` count only where git
  lists that folder itself as ignored. The files `.DS_Store`, `*.tsbuildinfo` and `*.pyc` count
  too. `node_modules` is never walked; the other rebuildable folders are walked only to find nested repositories. A
  top-level `.agent` is rebuildable only while every regular file in it is one a hermetic agent dir
  generates (its settings, trust, copied-sessions, models, keybindings and vision-delegate files,
  `sova/auth-token`, anything under `sandbox-policy/` or `extensions/`); otherwise its files are
  listed and it is named `.agent (sessions)`, `.agent (auth.json)` (an `auth.json` or
  `claude-accounts/` in it) or `.agent (server state)`.
- **Also lets a tree go**, and nothing else does:
  - a spec draft positively proved landed (§chat.worktrees/nothing-left), by its name; one not proved
    landed always keeps the tree, and so does a folder under the drafts that no proof can name, a
    dot-named one among them;
  - the spec tools' own review folders, `.sova/spec/reviews` and `.sova/spec/assessments`;
  - a folder `tmp` at the top of the tree, where git lists that folder itself as ignored;
  - a symlink, wherever it is: removing a link keeps its target;
  - in a finished or empty tree (§chat.worktrees/cleanup), or a folder left behind, what a test copy
    of Sova left (below).
- **What keeps it**: any ignored file that isn't let go above, any uncommitted or untracked file, a
  file flagged skip-worktree or assume-unchanged, which counts as uncommitted since an edit under the
  flag would go with the tree, and any nested repository or worktree, a folder below the top holding a `.git`, untracked, ignored or
  inside a rebuildable folder (never under `node_modules`), and any initialised submodule. Its one reason names them (copy:
  §design.copy-deck/worktree-cleanup); a tree with only uncommitted files keeps today's reason.
- **A sparse-checkout worktree holds until someone clears it.** The files it leaves out read as
  skip-worktree, so it never goes by itself.
- **A failed read keeps it**: git's status, flagged-file list, ignored list or submodule list fails, a folder can't be
  read, or the tree holds more than 200,000 entries.
- **Remove Worktree and teardown are stricter.** A project page's Remove Worktree and a copy's teardown let
  neither go: a spec draft, proved or not, and everything a test copy left keep the worktree there
  (§app.project-overseer/coding-worktrees, §app.project-services/teardown). Only a delete of theirs that
  stops part way is finished under a leftover folder's proof, which does let them go.

**What a test copy of Sova left.** In a finished or empty tree, and a folder left behind, these no
longer keep it:
- **Test chats**, under a top-level ignored `.agent` (`.agent/sessions`, its live records aside). Before
  the folder goes, each one no real chat holds in full is moved into one kept place,
  `<state root>/retired-test-chats/<folder name>/`, under its own path, and read back. A name taken there
  by other bytes gets `.2`, and the same bytes already there move nothing. A real chat holds a test chat
  in full when it has the same first line, whatever either file is called, and begins with every byte of
  it: the same file or one that continues it. Anything else under `sessions` moves too. Nothing Sova runs
  deletes that place. A test chat that can't be compared or moved, or real chats that can't be listed,
  keep the folder.
- **Login copies**, an `auth.json` or `claude-accounts/` in that `.agent`: deleted for good.
- **The rest of that `.agent`**, what the test copy's own server wrote (its state, usage records and
  caches): deleted for good.
- **Test logs**, ignored `*.log` files: deleted for good.
- **Recordings**, ignored video files (`.mp4`, `.webm`, `.mov`, `.mkv`). One goes for good only when
  the same bytes outlive this removal: as a blob some ref reaches, or as a file in the main checkout or
  in another of the repository's folders this removal isn't taking. A blob no ref reaches doesn't count,
  and nor does a copy in a queue's scratch copy, or under `.git`, `.agent`, a folder `tmp` or a rebuildable
  folder, since each of those goes with its own folder for free. Copies are counted one removal at a
  time, so the last copy of a recording is found nowhere else, and that holds its folder, with the reason
  naming it.

**A folder left behind belongs to one repository.** `.worktrees` is shared by every repository beside
it, so a folder another repository registers, or whose `.git` isn't this repository's (a pointer, live or
dead, into another repository, a repository of its own, or one that can't be read) is never this
repository's leftover. Neither is any folder while another project's list of worktrees can't be read. A
folder with no `.git` that only a chat's record names, whose base commit another project has too, can't
be told apart: exactly one of those repositories holds it, "Left behind: Another project shares this
one's history, so Sova can't tell whose it is.", and nothing is removed.

**A record alone says nothing about a branch.** A folder with no `.git` that only a chat's record names
(not this repository's ledger, and not proved the queue's own) goes under the proof above, but a branch of
the name that record gives is never pinned or deleted, whatever the project's Delete branches setting says.
Its ledger entry has the name and no last commit. So if a branch of that name exists, that chat's next
message gets "The branch name {branch} is in use." and it stays in the home folder; if none does, it comes
back fresh from the target. Restore refuses, "Sova has no last commit recorded for it.", and the Retired
list offers no Restore for it.

**Remove Anyway.** On the project page's Remove Worktree (§app.project-overseer/coding-worktrees), on
a worktree whose only reason is what it holds (never after a failed read, and never for a use
reason). Retirement, `sova_archive` and teardown only name the reason, and no Held row offers it.
Discard Branch…'s confirm shows the same listing and removes the folder the same way, on its digest
(§app.merge-queue/discard-branch). It
first lists exactly what goes: the uncommitted files, the ignored files that can't be rebuilt, each
nested repository (deleted whole) or worktree (its uncommitted work goes, its commits stay in its
repository), and the rebuildable folders that go with it, each list its first 500 and then the
count; focus starts on Back.
- The removal, the project page's route with the listing's digest (§app.project-overseer/coding-worktrees),
  answers only your own page: any other caller gets 403 and nothing is deleted.
- Sova runs every check again and removes the tree only when the use checks pass and the digest of
  the full listing now equals the one you confirmed, with `git worktree remove --force -- <path>`
  (one `--force`) from the main checkout; the branch is as for any removal
  (§chat.worktrees/cleanup). A nested worktree of another repository that went with it is then
  dropped from that repository's worktree list by name (`git worktree remove -- <path>` there, never
  a bare prune); its branch and commits stay. Otherwise nothing is deleted and the row shows why; a tree that is clean
  by then is removed as usual.

## §chat.worktrees/retirement — A finished branch and its folder retire by themselves

After a branch lands, Sova retires the branch and its folder once nothing is left and nothing is
using them, with no button and no chat involved, but only where it is switched on: for now it is
switched off by default, the real install included (**Switched off by default**, below). Everything
after that paragraph is what it does once switched on.

**One service, every listed project.** One background service in Sova does this for every project on
the Projects list, whatever its merge setup, apart from the merge queue; a repository no project lists
isn't read. It runs once per machine, with a lock per repository. It reads git and the chats again each
time and trusts no memory of its own, so a branch that landed long ago or by another route is treated
the same. If a repository's lock looks taken, nothing there is removed and it tries again at the next
wake-up; the Held list says so in one line (§app.merge-queue/view).

**When it looks.** It wakes when a branch lands, here or on its host, when a chat goes idle, when a
session's reading changes, when a process Sova started ends (a chat's or a test copy's), every 5 minutes, and about a minute after Sova
starts, once the chats a previous server left are taken back and the queue is read. Wake-ups within a
minute share one pass. Any other process ending has no signal of its own: the 5-minute pass notices it.

**Switched off by default.** Automatic cleanup is switched off until it is deliberately switched on:
on the real install it runs only with `SOVA_RETIRE=on`. Without it: "Automatic cleanup is switched off
for now." While it is off, for any reason below:
- **No pass runs** and nothing more is retired: no wake-up, no 5-minute pass, no first pass, no
  removal, no test copy stopped for it.
- **Nothing is held or waiting.** The Merge Queue tab, the queue's status, the Worktrees rows, the project
  cards and a new session's line show no held or waiting counts (§app.merge-queue/view,
  §app.projects/home-cards, §chat.transcript/empty-worktrees), and none of them reads cleanup's working
  record (`retire-pending.json` and its intents).
- **What is already there stays.** Files already on disk, that record included, and worktrees already
  retired are left as they are. The Retired list still reads the ledger of removals, and **Restore** (below)
  and a message bringing a retired folder back keep working from it.
- **Removing by hand stays.** On the real install a Worktrees row with nothing left offers Remove
  Worktree, as on an install of its own (§chat.worktrees/pane), through the one removal step. A test
  copy, `SOVA_RETIRE=off` and a server that can't tell offer none.

**Only on the real install.** Switched on, it runs only with the agent directory `~/.pi/agent`, no test
signal, and not from a linked worktree. Anything else is off, and fails closed: off, the service reads, writes
and removes nothing.
- **An install on a `PI_CODING_AGENT_DIR` of its own**, with nothing saying it's a test, is off, and no
  setting turns it on: it sees its own chats, but it can't tell which repositories others use. "Automatic
  cleanup is off for this install, because it runs on an agent directory of its own." A new session's
  line and the Merge Queue tab say so. Only there, and on the real install while switched off (above), a
  Worktrees row offers Remove Worktree (§chat.worktrees/pane), through the one removal step, for a tree
  with nothing left.
- **A test copy of Sova** never retires anything: a hermetic server sees only its own chats but shares
  git's list with the real repository, so every real worktree would look unused to it. "This is a test
  copy of Sova, so it retires nothing."
- **A server that can't tell which it is** counts as a test copy. "Sova couldn't tell which install this
  is, so it retires nothing."
- **The real install without `SOVA_RETIRE=on`** is off: "Automatic cleanup is switched off for now."
  **`SOVA_RETIRE=off`** says so in its own words: "Automatic cleanup is turned off here
  (SOVA_RETIRE=off)." Nothing turns it on anywhere else.

**A test copy stops itself when its folder disappears.** A server or chat process on an agent directory
named `.agent`, in a folder holding a `.git`, checks that folder at its start and every second, before
anything writes state, and ends itself with a signal so no exit handler writes back into the folder. So
it can't refill a folder being deleted. The real `~/.pi/agent` is never one.

**What must hold.** A branch retires only when all of this holds, checked again right before anything
is removed:
- it has nothing left, by the shared answer's whole reading (§chat.worktrees/nothing-left), so every
  spec draft in its folder is proved landed;
- it has no queue entry in line, checking, waiting for you or still needing a fix;
- every chat whose folder is in it or that tracks it as active has been idle for 10 minutes, has no
  workers, isn't waiting on an answer it asked for and isn't open in a TUI, and any chat file or list
  that can't be read counts against it ("Chat {name} couldn't be read."). A branch that only took in its
  target has no merge recorded for it (§chat.worktrees/merge-card), so its chat still tracks it as
  active;
- no process is running in it: no live process's working directory or open file is inside it, this
  server's own direct git children aside (a git with any other parent counts), no live
  record under its own `.agent/sessions/live` names a process still alive, and a process list that
  can't be read counts against it. The same holds are read on both systems: on Linux each process's
  folder and open files from `/proc`; on macOS one `lsof` of this user's processes asking for the same
  (each one's folder and open files, never the program file it runs or the libraries it loads, which
  `/proc` doesn't list as open files either), with no check of each file on disk;
- it isn't locked, it has no uncommitted change or untracked file (a skip-worktree or assume-unchanged
  file counts, so a sparse-checkout worktree holds until someone clears it), and no other registered
  worktree, nor the main checkout, is inside its folder;
- every ignored file in it is one the keep rule lets go (§chat.worktrees/leftovers).

**Never retired, whatever they read:** the branch its project lands on, `master` and `main`, the branch
`origin/HEAD` names, the main checkout's branch, and a tree on no branch. They are on neither list.

**A new folder waits 10 minutes.** Any folder under 10 minutes old waits, so a chat that made one and
hasn't recorded it yet can't make it look unused. This only delays a retirement and never deletes
anything. Archive and a row's Remove Worktree don't wait for it.

**A worktree with no commits of its own** waits longer, since its chat may have just made it and be
waiting on your answer: 7 days with every such chat idle. When no live chat uses it, meaning no chat
that isn't archived has its folder in it or tracks it as active, it has no wait beyond the 10 minutes
every new folder waits. All the rest above still applies.

**A test copy on the branch.** A copy registered with Sova (§app.project-services/instances), on a
branch with commits and nothing left, is stopped and its slot freed (§app.project-services/teardown) once
its chat has been quiet for 10 minutes, and everything above is asked again before the folder goes. Its
test data goes with it. Three kinds hold the folder instead: a copy with an active share link, a copy a
conformance run made, and a copy on a branch with no commits of its own, which may be someone trying the
main branch, unless Sova made that copy bringing the folder back. A copy started by hand in a terminal
is a plain running process: Sova never stops it, it holds the folder, and the Held list names it by its
command and pid.

**The sandbox.** On Linux an idle chat with its sandbox on no longer holds its folder: a missing root
is left out of its next command (§chat.worktrees/sandbox). On macOS and any other platform it still
holds, as a chat whose sandbox can't be read does, because a missing root isn't proved on Seatbelt. A
running command holds everywhere, as a running process.

A branch with commits of its own left to land is none of this: it neither waits nor is held.

**Not ready yet: it waits.** A branch with nothing left that isn't ready waits in a saved list, with
its reason, in `<state root>/retire-pending.json`, which survives a restart. Sova tries it again at each
wake-up and never forces it. The list is a report: the reading above decides, and losing the list loses
nothing. A removal cut off by a stop is finished at the next pass from the intents saved beside it
(`retire-pending.json.intents`), read back by what git and the disk say, never taken as authority.

**Anything unique: it's held.** A folder holding something that exists only there (uncommitted or
untracked files, an ignored file the keep rule keeps, a draft not proved landed, a recording found
nowhere else), or something Sova won't stop, is held with its reason shown (§app.merge-queue/view). What
holds is asked before what only waits, so the Held list says what needs someone even while a chat is
busy. A folder retires at the next wake-up after its reason clears. A branch held for its drafts keeps
Land, which lands just the drafts.

**The branch stays unless the project says otherwise.** Each project has one setting, **Delete branches
when cleaning up** (`merge.deleteBranches`, §app.merge-queue/settings), off unless turned on, read from the
project's definition at the target's head, never the main checkout's working copy, right before each removal. A definition that is missing or can't be read counts as
off, so a project with no definition keeps its branches. Off: the folder goes, the branch stays, and its
last commit is still pinned; the row reads the same. On: the branch goes after its folder. It applies from
when it changes: a branch kept while it was off stays kept when it is turned on later. The merge queue's
own copies, `feat/resolve-mq_*` among them, always lose their branch, since they aren't anyone's. Archive
and a row's Remove Worktree follow the setting too.

**What retiring does.** Every pass pins each last commit it is about to retire first, then retires at
most 3 at a time. Test chats that differ from the user's real ones move to their
kept place first (§chat.worktrees/leftovers). The removal step takes the folder, then, where the setting
says so, the branch, and writes the ledger (§chat.worktrees/cleanup). It never forces past git's checks.
The commit stays restorable for good. A branch the setting meant to delete and git kept is tried again at
each wake-up, at exactly that commit. Archive's
removals and a row's Remove Worktree go through this same step and count as retired: they get Restore,
and a message brings them back.

**The row afterwards** reads **Landed · cleaned up**, with no Land (§chat.worktrees/pane,
§chat.composer/worktrees-control). One that never had a commit of its own, one that only
took in its target included, reads Removed · no commits.

**Reading a chat never brings a folder back; a message does.** An old chat with a retired folder opens
as any chat whose folder is gone (§app.shell/missing-folder-home). A message, a steer or a delivery to a
chat whose own folder is in a retired worktree brings it back before the chat receives it, and so does
a worker's resume there, at the same place. Where its branch was deleted it comes back on the same branch
name, fresh from the newest target. Where its branch was kept it comes back on that branch as it was,
not moved. The
project's setup runs through `create` where its definition declares one, which registers a copy and
holds the message until it ends. A chat running in the home folder reopens there; one whose process was
already open just finds the folder again. The chat is told, once, in a line that isn't the user's words: at its next
turn or, when a turn is already running and the message queues behind it, as a hidden note that reaches
the model ahead of the message: "Your worktree was retired after {branch} landed. It's back at {path}, on {branch}, fresh
from {target} at {sha}." or, for a kept branch, "Your worktree was retired after {branch} landed. It's back
at {path}, on {branch} as it was at {sha}. It may be behind {target}.", adding "Its setup failed: {why}"
when it did. A kept branch that has been deleted since counts as deleted. A folder or a branch name in use by
then, or git refusing, leaves the chat in the home folder as before, and the message still goes on: "Your
worktree was retired after {branch} landed, and it couldn't be brought back: {why} You're in the home
folder." A chat that works from elsewhere and only tracked the worktree gets nothing back: it opens a new
worktree when it needs one. Only a retirement recorded in the ledger brings a folder back; one deleted by
hand doesn't.

**A partial delete still held keeps no chat among its files.** While files a stopped delete left wait for
their proof, a chat whose folder is there opens in the home folder instead (§app.shell/missing-folder-home),
and a quiet chat still open there moves to the home folder at its next message, told in a line that isn't
the user's words: "Your worktree was retired after {branch} landed, but files stayed in {path}, so you're in
the home folder for now." Once the proof holds and the folder is gone, however it went, that chat's next
message brings the worktree back like any other, an archived or long-idle chat's included, since neither
holds a leftover or partial folder (§chat.worktrees/cleanup). A folder with a live `.git` again isn't one of
these.

**Restore** (§app.merge-queue/view) is the other way back, for the old work itself: it puts the branch
back at its recorded last commit and its folder at its old place, and changes nothing else. A branch the
setting kept is still there, so Restore puts the folder back on it as it stands, never moving it, and
puts it back at its recorded commit only if it has gone since. A branch that was deleted and exists again,
one of a kept name that no longer holds the recorded commit, or a folder already there, refuses it, naming
which, with nothing changed. A restored branch waits 7 days, so
it doesn't retire again at the next wake-up; archive and a row's Remove Worktree don't wait for that.

**Old conflict-fixing branches.** Branches a merge thread made for itself, `feat/resolve-mq_*` among
them, retire under this same rule, folder and branch whatever the setting says, those that look unmerged included: every commit
they have but a merge is on the target (§app.merge-queue/resolve-copy). They appear on neither list and
in no count.

**The first pass.** Worktrees already finished when this ships clear by the same rule, on the first pass
after the restart that brings it, with no off step. The full list and every pinned commit are recorded
before anything goes, and it retires 3 at a time. Its report, `<state root>/retire-first-pass.json`,
puts every worktree and leftover folder in exactly one group: **retired**, **held**, **waiting**, **has
work** or **the queue's own**, and lists what went from each and what was moved aside. A repository
whose lock looked taken, or a pass that failed, isn't read, so the first pass goes on at the next pass
until every project has been. A stop in mid-pass ends with exactly the report an unbroken pass makes: each
removal is noted before it starts, and the next pass counts it only if the ledger says it happened. One
cut off with files left reads "Left behind: A stop cut its removal short." Nothing is migrated and no history is rewritten.

**What you see.** The Merge Queue tab has a **Held** tab, and a **Retired** list in its **Landed** tab
(§app.merge-queue/view). The project card counts held and recently retired worktrees
(§app.projects/home-cards), and so does a new session's line (§chat.transcript/empty-worktrees). After the
first pass, when it looked at any worktree, Sova posts one summary in the global Overseer's chat, starting
no turn: "Sova retired finished worktrees for the first time. Every branch's last commit stays restorable
from each project's Merge Queue tab.", then per project how many went in each group. It is saved and tried
again at each later pass until it is posted, and only one ever is.

## §chat.worktrees/dirty-freshness — How old a tree's uncommitted-changes reading may be

Readiness (§chat.worktrees/readiness) reads each worktree's uncommitted changes with `git status`,
and a reading stands for a while before it is read again:

- **10 seconds** while the session is running: a turn, or working subagents.
- **Until something moves or someone looks** while the session is idle, merged or not: nothing
  reads an idle session's trees again on a timer (§app/idle-git-cache, "Idle sessions"). An edit
  made through a chat shows at once (below). A hand edit made outside any chat in an idle tree
  shows when someone looks: opening the chat, opening its Worktrees window
  (§chat.composer/worktrees-control), its Session tab's Worktrees section or `sova_session`'s Merge
  facts, then reads "Stale · merged, with uncommitted changes", "In progress · 3 uncommitted
  files" or a caveat on ready. Until then its row may still read as it did.
- **Land reads the tree again when it is pressed**, before it approves, never from a stored
  reading, so a hand edit nobody has looked at yet is found then and Land refuses the uncommitted
  files as it always does (§app.merge-queue/approve): nothing lands on an old reading. A Land refused
  that way reads that tree again for every session that tracks it, so their rows say so too.
- Whatever the lifetime, a commit, `git add`, a checkout or a branch switch in the tree ends the
  reading at once: the tree's index and HEAD are part of what it was read from. While the session
  feed runs (§app.decisions/push), such a change, or its base branch moving, is noticed within
  5 s with no session-file write: that row alone is read again and the list says so.
- A removal through Sova's one removal step (§chat.worktrees/cleanup: retirement, or
  `sova_archive`'s removal) ends the reading at once for every session that tracks
  the removed tree: the cleanup answers only once those sessions are read again, so the very next
  look, the Session tab's or the session list's, reads the tree as removed ("Landed · cleaned up").
- A change of the session's file or of its row (its running state, last activity, TUI presence,
  archived flag, open questions or attention answer) reads every tree's changes again at once.
- An explicit look at the session's worktrees (the Session tab's Worktrees section,
  `sova_session`'s Merge facts, opening the chat or its Worktrees window) re-reads every tree's
  changes when the session is idle and its answer is 10 seconds old: that look returns the answer
  it has at once, and the re-read reaches the row and the open window when it answers
  (§app.decisions/push). A look at an archived, idle session re-reads them under its own rule
  (§app/idle-git-cache, "Archived-idle exception").
