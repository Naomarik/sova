# Drafts: proposed spec changes, kept apart from current

`core/sova-spec-draft.mjs` keeps a proposed change to a project's `.sova/spec` apart from the
current docs until the change is implemented and verified. Then it promotes the selected part.
Like the other tools here, it needs only the Node standard library.

- `.sova/spec/manifest.json` and the claims tree are the **current** documentation.
- A draft is a **proposal**. Agreeing on a draft (alignment) approves intent. It doesn't make
  anything current.
- Promotion requires recorded evidence for each selected `§` ID: of its implementation and
  verification, or doc-only evidence that records a decision, not a build. Doc-only evidence covers
  three cases: a note or section; an agreed record not built yet; and a change to a behavior or
  surface record's `embeds`, `core` or `notOwned` field alone, unless it is agreed and maps code ("Field-only
  changes"; `about` belongs on notes).

```sh
d=core/sova-spec-draft.mjs   # or the installed copy; see README.md for the path rule
node $d new NAME [--purpose TEXT] [--all] [--write]      --root DIR [--json]
node $d status NAME                                     --root DIR [--json]
node $d diff NAME [--against base|current]              --root DIR [--json]
node $d check NAME [--base REV] [--all]                 --root DIR [--json]
node $d evidence NAME --id '§x' [--id …] --by WHO --verification TEXT \
        (--commit REV | --snapshot | --doc-only) [--path P]… [--log FILE] [--write]   --root DIR [--json]
node $d first-wording NAME [--write]                    --root DIR [--json]
node $d reworded NAME                                   --root DIR [--json]
node $d agree NAME --id '§x' [--id …] --by WHO --verification TEXT [--source REF] [--at ISO] [--write]   --root DIR [--json]
node $d promote NAME (--id '§x'… | --all) [--meta KEY]… [--file PATH]… [--plan SHA] [--write]  --root DIR [--json]
node $d land --commit REV --by WHO --verification TEXT [--draft NAME]… [--share-results FILE --prior SHA] [--write] --root DIR [--json]
node $d recover [--write]                               --root DIR [--json]
node $d drafts [--days N] [--worktrees]                 --root DIR [--json]
node $d prune --approved FILE [--write]                 --root DIR [--json]
node $d prune --official [--from DIR] [--write]         --root DIR [--json]
node $d merge-manifest [--base F --ours F --theirs F] [--write]   --root DIR [--json]
node $d migrate [--reverse] [--drafts | --draft NAME] [--write]     --root DIR [--json]
node $d merge-claims --base F --ours F --theirs F [--path P] [--write]   --root DIR [--json]
```

Nothing is written without `--write`. Quote IDs, because `§` is not a shell word character.

## Layout

```text
.sova/spec/drafts/NAME/
  draft.json    the draft's only machine state: its work's id, baseline hashes, evidence[], promotions[]
  base/         immutable literal copy of manifest.json + the whole claims tree at `new`
  spec/         the proposal: edit manifest.json and claim files here
  evidence/     tool-owned: objects/<sha256> snapshot bytes and logs
  attachments/  free-form, ignored by the tool and never promoted
  agreed.md     the agreed list, kept by the chat ("The agreed list and the first wording")
  first-wording/  the promises as first written, saved by `first-wording --write`
  reports/      worker reports, the division and the check, kept beside the draft
  .gitignore    untracked: keeps those three (or the whole kept draft) out of Git
.sova/spec/drafts/.lock   held while any command writes
.sova/spec/drafts/.txn/   exists only while a promotion is in flight or was interrupted
```

`new` copies everything: the manifest and **every** file under its `claimsRoot`. It never copies
a subset, so the draft graph is always complete. With no current spec, the baseline is empty, and
`spec/` starts in format 2 ("Record layouts and `migrate`" below) for you to author into: a
`manifest.json` of `{"formatVersion": 2, "claims": "records live beside each claim file, in
claims/**/*.json"}`, and each claim file's records go in the `.json` beside it
(`claims/a/top.md`'s in `claims/a/top.json`). This is how a
project with no docs documents existing behavior piecemeal as features are worked on. Nothing
else is required beforehand: no prior docs and no Git. Only the records you promote need an
`authority` label (see below). A `claims/` tree with no
`manifest.json` is refused (`orphaned-spec`, exit 2) rather than treated as "no spec". Restore the
manifest first.

Never edit `base/`, `draft.json` or `evidence/` by hand. If `base/` changes, every command exits
2 with `base-tampered`. Status lives only in `draft.json` plus the bytes themselves. Don't mirror
it into markdown. The core's optional `authority`/`evidence` record labels are declared text. This
tool never sets them, but `promote` reads `authority`. Every selected ID that stays current must
declare it explicitly, and a `candidate` value is refused. Set it in the draft record to what it
should say once current:

- `accepted` once the user adopted it.
- `migrated` for ported text. This is provenance, the text's historical origin. It isn't a claim
  of ongoing verification.

The machine can't tell which label is correct.

## Workflow

1. **`new NAME --write`**, then edit `spec/`. `new` reports the file count, bytes and one
   `treeSha256` over what it copies (`--all` lists each file). In a Git repository's main checkout on its
   default branch (origin's HEAD branch, else `master`, else `main`) it also writes an untracked
   `drafts/.gitignore` of `*` (`localRule`), unless Git ignores the drafts already: drafts made there stay
   uncommitted, and the rule ignores itself, so it is never committed either; draft folders that checkout already
   tracks (old drafts) are excepted by name when the rule is written, so `git add` of one still works (a folder
   committed there later needs `git add -f` once). It stays if that checkout later
   switches branch. A linked worktree's drafts are untouched: they are ordinary files of its branch, which may commit
   them, until Land sets them aside (Sova's landing takes them out of Git in one commit on the branch and keeps the
   files, each folder with an untracked `.gitignore` of `*`); the landing's receipt then goes in that draft's own
   `draft.json`. A kept draft the branch puts back in Git (`git add -f`) loses that ignore file at its next `evidence`,
   `agree`, `promote` or `refresh` with `--write` (a `kept-draft-tracked` note), so its new files show to Git again;
   the next Land sets it aside again. `check NAME` runs the core over the
   draft graph (`sova-spec.mjs check --spec .sova/spec/drafts/NAME/spec`) and splits its findings:
   `introduced` lists those the draft's base does not have (and `coreFindings`/`frontier` hold only
   those), `preexisting` counts the base's own by code (`--all` lists them too; with no loadable
   base, everything is introduced). The exit status is the core's, as before. `status` and `diff` compare
   the draft against the baseline, or against current with `diff --against current`. None of
   these writes, and current stays byte-identical. `check` also reports drift (`drift`):
   - `removed-phrase-elsewhere` (warn): a two- or three-word phrase the draft removed from one §
     that one to five other § still say. The same fact written twice and edited once. Also a
     quantity it removed (a number with a comparator or unit: `≥80%`, `90%`, `20s`) that another
     § states with a rare word near both (in at most a tenth of the §; one word for a comparison,
     two for a bare unit, reported as `near`), so a different meter's `80%` stays quiet. Rarity is
     the only tie, so it can miss a restatement worded differently, and on a very small spec it
     is weaker.
   - `cited-prose-unchanged` (warn) and `code-changed-prose-unchanged` (note): a § whose mapped
     `code` changed since the draft's base commit (`base.commit`, recorded by `new` in a Git
     project; `--base REV` overrides) while the draft leaves its prose as it was. It warns when a
     line the draft edited cites that §. `drift-base-unknown` (note): an older draft with no base
     commit and no `--base`.
   - `evidence-not-ancestor` (warn, `evidenceNotAncestor`): an active evidence commit that is gone
     or not an ancestor of `HEAD`, usually a rebase after evidence. The newest evidence entry
     for each ID is active. Superseded entries remain in history but no longer raise this warning;
     an older multi-ID entry remains active for IDs a newer entry has not replaced.
   - `declaration-over-cap` (warn, in `introduced`, with `bytes`, `cap` and `was`): a declaration
     the draft takes from at or below the size cap to over it, or makes larger while it is over. The
     size is its prose bytes in its claim file, never its record's; the cap is 6,144 B or the spec's
     top-level `declarationCap`. One over the cap that the draft leaves alone or shrinks counts under
     `preexisting`. Split such a claim by topic into sibling H2s declared right after it, the old §
     keeping a short summary that `requires` them and ends in one line per part, `- §part — <its heading>`
     (the views then read it and its parts as one topic: `core/README.md`, **Split topics**). It never
     refuses and never changes the exit status.
2. **Implement the change and verify it.** The tool never does this part.
3. **`evidence`** records, for each changed ID, what was verified and against which
   implementation bytes:
   - **Git project**: `--commit REV`. The commit must exist and be an ancestor of `HEAD`. Every
     input must be byte-identical in the working tree and at that commit. The inputs are the
     ID's mapped `code` paths plus any `--path`, and they may be absent in both for a deletion.
     Commit only the implementation, and name that commit. The tool itself never commits.
     `--snapshot` is refused in a Git project. A project root that an enclosing repository ignores
     and doesn't track, such as a home-directory dotfiles repo, counts as having no Git.
   - **No Git**: `--snapshot`. The exact input bytes are kept under `evidence/objects/`.
   - `--doc-only` is accepted only for `note` and `section` kinds, which carry no implementation,
     for an agreed behavior or surface that is not built yet (see "Agreed, not built" below), and
     for a field-only change (see "Field-only changes" below). Anything else is refused
     (`doc-only-refused`). The kind is judged as current has it too: a behavior or surface the
     draft turns into a note or section still needs commit or snapshot evidence, as deleting it would.
   - `--verification TEXT` says what was run or checked, and what it showed. `--log FILE` keeps
     a copy of a log as an object. Evidence becomes stale if that retained log is missing or its
     digest differs. Log paths may be outside the project, but every path component is checked
     for symlinks before the file is opened, and secret/hard-link/size refusals still apply.
   - Evidence binds to the proposed record and to the prose hash. Editing either later makes it
     `stale`, and so does changing an input in the working tree or at the commit.
   - Every `code` path the ID's record maps must exist (`evidence-code-missing`). `--path` adds
     inputs, but it can't stand in for a mapped path. An ID that maps nothing needs at least one
     present `--path`, except with `--doc-only`, which takes no paths. For a deletion, the inputs may be absent.
4. **`promote`** previews the change and prints a `plan` hash. Then run
   `promote … --plan <hash> --write`. `--write` without `--plan` is allowed, but `--plan`
   refuses the write (`plan-changed`) if anything moved since you looked. Preview and write both
   print `alsoChanges`: the foreign § the promotion changes, i.e. every selected ID current already
   has, plus each current H1 that gains a new H2 (`alsoChangesDetail: [{id, change, children?}]`,
   `change` one of `text`, `record`, `text+record`, `deleted`, `file`, `child-added`). That list,
   not memory, is what "Also updates" names. They also print `driftWarnings`,
   the `check` warnings above (never a refusal), so drift shows even when nobody ran `check`, and
   `sizeWarnings`: each selected declaration the promotion would take over the size cap or grow
   there (never a refusal, and never one of the findings that keep a landing from writing).
   Evidence on a commit that is gone or not an ancestor of `HEAD` (a rebase after evidence) is
   refused as `evidence-not-ancestor`: never rebase after evidence; re-record evidence on the
   current commit, or merge master in instead.
5. **Or let the landing do 3 and 4** (the usual path in a Git project). The chat records only its
   note on what it verified: `evidence NAME --id '§x'… --by WHO --verification TEXT --note --write`
   binds the text to the record and prose as the draft has them, with no implementation, and is never
   evidence a manual `promote` accepts. At the landing, `land --commit REV --by WHO --verification TEXT
   [--draft NAME]... [--write]` takes every draft of the project (with `--draft`, only the drafts it
   names: a landing passes the branch's own, so a draft already on the default branch is never read)
   and every record each changes that current doesn't say
   yet (pending, in conflict, or promoted before and said differently now), and:
   - leaves a draft whose every such record is `authority: "candidate"` (`left`, `why: "proposals"`);
     a proposal mixed into a landing draft holds it (`candidate-label`) and needs no note;
   - needs each other record's note from its chat, the newest entry naming it with a verification
     text (a note, or evidence recorded the old way) bound to its record and prose as they are now
     (`verification-missing`, `verification-stale`);
   - records evidence at REV for each, one entry per record (`landing: true`, the landing's
     verification then the chat's note): `doc-only` where doc-only evidence applies, else `commit`
     with the record's `code` as it is at REV (`evidence-code-missing`, `input-uncommitted`);
   - gives a record with new or rewritten prose and no `authority` the label `accepted` in current,
     never in the draft (the receipt names them: `promotions[].landing.authority`);
   - keeps, beside each promise it lands with a note, that note as the promise's kept check
     (§tools.spec/kept-check): who, when, at REV, the record's and the words' fingerprints, each code
     file's state there and the note's own text, in `checks/<area>.json` — never in the record, so a
     check can never certify itself, and `paths` names the check files it wrote. A record it leaves as
     a proposal, or one it removes, gets no check; a draft made from current carries none of current's;
   - refuses everything `promote` refuses, a declaration still holding `refresh`'s marker lines
     (`conflict-markers`) and two landing drafts changing the same file or record (`drafts-overlap`).
   Without `--write` it only answers. With `--write` it promotes every draft under the drafts lock,
   draft by draft through the same plan and transaction as `promote`, after writing a journal of every
   byte it may change (`drafts/.land/`): any refusal or failure puts the spec and each draft's
   `draft.json` back byte for byte, and an interrupted land is put back by `recover --write` (every other
   write refuses until then, `pending-transaction`). It never commits. Its answer: `drafts` (each with
   the § it adds, changes and removes), `left`, `findings` (`{draft, id, code, message, fix}`), `counts`,
   `checks` (each kept check it writes, `{draft, id, checked: "checked <date> by <who> at <sha7>"}`),
   `paths` (the spec files it wrote, to stage), `commitMessage` `{subject, body}`, `draftsHash` (one
   hash over every file under each draft's `spec/`, `draft.json` apart) and `sizeWarnings`, each
   landing draft's plan's size warnings as `promote` gives them (report-only: never a refusal, never
   the exit). With nothing pending it answers
   `nothingToLand` and writes nothing. Exit 0 when everything lands or there is nothing to land, 1 with
   findings, 2 when it can't read the drafts. It needs Git (`not-git`): without Git, promote by hand.
6. **`refresh NAME [--write]`** moves a draft onto the current spec: `base/` becomes current byte for
   byte (and `draft.json`'s `base.files` and `base.commit`), but for what only this folder has official:
   a claim this draft's own promotion or landing wrote, and that the folder's spec says otherwise than the
   default branch's, whatever was merged into it since. That stays the draft's own change: its base is the
   default branch's text as far as this branch has merged it in, never newer. The answer names it in `kept`,
   with why in `keptWhy`; once the default branch has it, the next refresh takes it into `base/`. The default
   branch here is the one the project lands onto: the `merge.target` its main checkout has committed in
   `.sova/project.json`, else the one `origin`'s HEAD names, else `master`, else `main`. Where none can be
   told, `base/` is current whole.
   `spec/` is the per-declaration
   three-way merge promotion computes. A declaration both sides changed is written as one block for the
   chat to rewrite as one text, then delete the marker lines:
   ```
   <<<<<<< current: <§id> changed here since the draft was made
   <current's text>
   =======
   <the draft's text>
   >>>>>>> draft
   ```
   A file that can't be merged per declaration gets the block around the whole file; a record or a
   manifest setting both changed keeps the draft's. Its answer: `rebased`, `merged` (current's changes
   brought in), `conflicts` (`{id, file, kind: "prose" | "file" | "record"}`). Exit 0 clean or nothing to
   do, 1 with conflicts. Notes and evidence stay bound to what the chat wrote.

## The agreed list and the first wording

A chat may keep three things beside a draft: `agreed.md`, what the user decided and the reply each decision came
from; `first-wording/`, the promises as written before building; and `reports/`, the workers' reports, the division
and the check, kept there by the chat and its workers (which Sova gives write access there). Only `first-wording`
and `reworded` read the list and first wording, and Sova's hand-out to workers reads `agreed.md`; no landing
command reads any of them. Missing, wrong or unreadable, they change no answer, exit code or fingerprint;
`refresh` leaves them where they are, and only deleting the draft deletes them. A folder where they and their
ignore file are all there is is not a draft to any command (with anything else in it, it counts as it would
without them), though `new` still refuses its name: run `new` first, then write `agreed.md`.

**`first-wording NAME [--write]`** copies each claim file and record file under `spec/` that holds a promise the
draft adds or changes to the same path under `first-wording/` (with `manifest.json` when the records live
there). Without `--write` it lists `ids` and `files`. It refuses, exit 1, with `first-wording-exists` (saved
once, never overwritten or added to) or `nothing-to-save` (the draft adds or changes no promise yet). With
`--write`, refused so or not, it also writes an untracked `.gitignore` in the draft's folder that ignores
`agreed.md`, `first-wording/`, `reports/` and itself (`localRule`), unless Git ignores them already; an ignore
file that is there is left as it is (`localRuleLeft`). The ignore file is only for Git's own sake: the list,
first wording and reports never count as uncommitted files in any project, tracked, staged, modified or untracked, with
or without an ignore file (the draft tool and Sova filter them from every `git status --porcelain` count:
`core/porcelain.mjs`). When it saves, and whenever it answers `first-wording-exists`, it also hands the
chat its list back (`agreed`: `show`, the sentence "Show this list to the user in a message now, before any code.", and
`text`, `agreed.md` whole; plain output prints both). A list that can't be read is said in one sentence
(`agreed.state` `unreadable`), as is an empty one (`empty`), and changes nothing else; a draft with no list answers without `agreed`.

**`reworded NAME`** never writes. `promises` has one `state` for each promise the draft or its first wording changes from
the base, with the prose's `diff` and the `decisions` recorded since: `same`, `reworded`, `added` (changed only
after the first wording was saved; its diff is from the base) or `removed`. Only prose counts: a change to a record
alone is `same`. With no first wording, or one that can't be read, `message` says so and every state is `unknown`;
so is one promise the draft deletes from a file the first wording doesn't hold (`why`).

`agreed` comes before `promises`, in both forms of the answer: whoever keeps only the start of a long one still has the list
and its replies. It gives whether the chat could be read (`chatState`), then each line of the list (`state`: `cited`, `unsourced` or `replaced`, a line struck through
whole) with each message id it cites and its own `chat`, looked up in that chat (its file in a Sova chat home or
pi's sessions, as `agree` finds one). A header line `Replies are message ids in chat <id>.` applies to every line
below it until the next such header. It counts only as a whole line at the margin with a real session id, outside a code
block; words in a quote or a code block are never the list's own header, number or head, but for a quote that copies a
whole header line. A quote or code block that is never closed is read as if it weren't one. `findings` names each part
of the list with a quote mark that pairs with none (`agreed-quote-unpaired`: a line's number, or `Left to us`, `Needs you`,
`Added`), and the numbered lines that stand inside a quote over several rows, closed or not (`agreed-line-quoted`), which are
then no lines of the list: write that quote on one line, closed. The review's division and the done mark refuse a list with
such a line. A list taken over from
another chat adds its own header before its first new line. `agreed.sections` gives each header's section
(`chat`, `chatState`, `why`/`message`, `lines`, `unlisted`, `unlistedLeftOut`, `early`), each looked up in its own chat for messages, typed times, alignments, uncited replies
and the timed check, so an unreadable or missing chat doesn't silence the others; top-level fields mirror the one
section's, and with several sections `lines` holds every line and `unlisted` every readable section's messages (each
with its `chat`). One header keeps the fields exactly as before.

| `sources[].state` | What is there |
|---|---|
| `user` | A message the user typed: `at` (the entry's time), `typedAt` (when the message record says it was typed, when it has one), `text`, and `before`: the end of what the agent had last said, and the alignment `questions` it had last shown, each with its time. `undone`: the chat was rewound past it. |
| `not-user` | Something else, with `by`: a wake-up, another session, a chat queue, the Overseer, the merge queue, a worker's brief, the agent itself. |
| `not-found` | No such message or chat, or an id several entries start with (`why`). |
| `unreadable` | The chat's file can't be read (`why`). |

Who sent a message is read from the marks a session file has: the sender marker beside it, or how a machine's
message starts. `unlisted` gives the user's messages no line cites, oldest first: the first they typed in the
chat and the newest 40; `unlistedLeftOut` (`count`, `afterFirst`, `message`) says how many were left out between, or
before them when a line cites that first message. With no `agreed.md` yet, `agreed.state` is `none` and `unlisted` gives what the user has
said so far in the chat `$SPEC_AGREE_SOURCE` names (`pi-session:<chat id>#…`); without it, `message` says it
can't tell which chat. Texts are cut at 2,000 characters (`cut` says so). It says what is there, never whether the
reply agrees, except timing: for each `You accepted` line, `findings` flags it `typed before this was shown`
(code `agreed-typed-before-shown`, naming the line and message) when the cited message's typed time is before
the alignment's creation or question time it replies to was shown in the session's align tool results; when
either time can't be found or compared it says nothing about the timing. A line struck through is listed as
replaced and owes nothing. Exit 0 whatever it finds; 2 when the draft can't be read.

`agreed.md` reads like this; ids go in parentheses, outside the user's quoted words:

```text
Replies are message ids in chat <session id>.

- A1. You said (ab12cd34): "their words"
- A2. You accepted (ef56ab78, "yes, b", replying to question 2): …
- ~~A3. You said (0a1b2c3d): …~~ (replaced 2026-12-23 by A4)

Replies are message ids in chat <another session id>.

- A4. You said (1122aabb): "their next words"
```

`core/agreed.mjs` reads the list and the promises a draft changes, for hosts too (`agreed.d.mts`); no
landing reads a draft through it.

## What promotion checks, all before any write

Promotion takes a **three-way** view, comparing base, current and proposed for each unit. A unit
is a claim file (compared as whole-file bytes), a manifest record (compared as canonical JSON per
ID), or a top-level manifest key. A claim file that both current and the draft changed is compared
again **per declaration** (see "Per-declaration merge" below); only what that finds is a conflict.

| Refusal (exit 1) | Meaning |
|---|---|
| `evidence-missing` / `evidence-stale` | A selected ID has no applicable evidence. The reasons are listed. |
| `conflict` | Both current and the draft changed the same declaration, gap or record, differently (or a file that can't be cut per declaration). The message names each one. Conflicting prose is never merged as text. Revert those declarations in the draft's `spec/` to their `base/` text and promote the rest, or start a new draft from current. |
| `spec-merge-conflict` / `current-invalid` | A Git merge left spec files unmerged in the index, or current's graph doesn't load (exit 2). The message gives the one recovery PROMOTE.md gives ("A spec conflict in a Git merge"). |
| `selection-incomplete` | A promoted file also carries changes to IDs you didn't select. Files move whole. |
| `candidate-invalid` / `candidate-dangling` | The merged candidate graph (current plus the selected units) doesn't load in the core, or gains a dangling edge that current doesn't have. |
| `candidate-label` / `authority-missing` | A selected ID that isn't being deleted is labelled `authority: "candidate"` in the draft, or declares no `authority`. This applies to a prose-only change too. |
| `agreed-invalid` / `agreed-rewritten` | A selected record's `agreed` is malformed or sits on a note or section, or the draft removes the `agreed` current already has, or replaces it without rewording the prose or with an earlier `at` (see "Agreed, not built"). `agree` refuses the same `agreed-rewritten` cases before it stamps, and refuses (`agree-refused`) an ID the draft has no prose for, or one that is a note or section. |
| `agree-unsourced` / `agreed-unsourced` | `agree` got no `--source` and `SPEC_AGREE_SOURCE` is unset or blank, so it stamped nothing (exit 1); or a promotion gives a record a new or replaced `agreed` with no `source` (a hand-written stamp). Get the reference to the person's go-ahead from whoever holds it; a worker without one reports the records ready to agree. An `agreed` current already has, kept as it is, needs no source. A hand-written `source` that is a description, not a reference, is refused the same way. |
| `agree-source-mismatch` | `SPEC_AGREE_SOURCE` is set and `--source` names something else (exit 1, nothing stamped). Omit `--source`: `agree` uses the variable, the go-ahead the runtime recorded. |
| `agree-source-not-reference` | The source (`--source`, or the variable) is a description, not a reference: a scheme, a colon and a locator with no spaces, such as `pi-session:<session id>#<entry id>` (both ids), a URL or `chat:c1#m3` (exit 1, nothing stamped). Pass the reference, or omit `--source` when the variable is set. |
| `agree-source-unresolved` / `agreed-source-unresolved` | A `pi-session:<session id>#<entry id>` source doesn't resolve: no session file in a Sova chat home's `sessions/` (under `$SOVA_CHAT_HOMES_ROOT`, else the homes root Sova uses) or under `$PI_CODING_AGENT_DIR/sessions` (else `~/.pi/agent/sessions`) is named `…_<session id>.jsonl` or carries that id in its header, or the entry isn't there, or it isn't a `message` by the `user` (exit 1, nothing stamped; at promotion, a hand-written stamp). Pass the reference of the user message that holds the go-ahead, or report the records ready to agree. Only `pi-session:` is resolved: any other scheme (a URL, `chat:…`) is checked for its form alone, for projects whose go-ahead lives outside pi. |
| `agree-source-not-given` | The process is a worker (its runtime set `SPEC_AGREE_GIVEN`) that was given no reference, and `--source` names one (exit 1, nothing stamped). A worker can't name the go-ahead itself: report the records ready to agree. |
| `conflict-markers` | A declaration in the draft still holds the block `refresh` wrote around a change both sides made. Rewrite it as one text and delete the marker lines. |
| `verification-missing` / `verification-stale` | (`land`) A record the landing would make official has no note from its chat, or changed in the draft after it. Record one: `evidence NAME --id '§x' --by WHO --verification TEXT --note --write`. |
| `drafts-overlap` | (`land`) Two drafts change the same claim file or record. Move one draft's change into the other, or delete it. |
| `base-untrusted` | The draft's baseline graph doesn't load in the core (exit 2), so changes can't be attributed to IDs. Start a new draft from a fixed current. |
| `draft-invalid` | The draft's own graph doesn't load (exit 2). Run `check NAME` and fix it. |
| `not-changed`, `plan-changed`, `nothing-to-write`, `pending-transaction`, `lock-occupied`, `race` | These mean what they say. |

Other rules:

- Units that only current changed are kept, because the candidate starts from current.
- A unit that is identical on both sides is a no-op.
- Deletions of records and files are ordinary selected changes, and they need evidence.
- `--meta KEY` selects a top-level manifest key such as `boundary`. It needs no evidence.
- `--file PATH` selects a changed claims-tree file that declares no ID.
- In a bootstrap, where no current manifest exists yet, every top-level key is taken.
- `--all` selects every change. Each ID still needs evidence.

A promoted file can carry changed bytes outside every declaration span. Examples are a pre-lede
blank line, trailing blank lines, and a CRLF-only change, since hashes use `\n`. For selection and
evidence, such a change is attributed to every ID in that file. The one exception is a file where
some span also changed: there the change goes along with the changed IDs.

### Per-declaration merge

When current and the draft both changed one claim file, the file is cut at the core's declaration
spans (an H1 lede, or an H2 up to its last non-blank line) in base, current and draft, and each
piece is merged three-way on its own:

- **A declaration's span.** Changed on one side only: that side's text. Changed on both, differently:
  `conflict`. Deleted on one side and changed on the other: `conflict`.
- **Bytes outside every span** belong to the gap they sit in: the bytes before the lede, or the blank
  lines after one declaration (the file's tail after the last). Each gap merges like a span; the
  same gap changed differently on both sides is a `conflict`.
- **New declarations** hang off the nearest declaration before them that base already had. When
  both sides add after the same one, each side's run stays together and the run whose first ID
  sorts first goes first, so the result is the same bytes whichever side landed first. A new
  declaration that follows one the other side deleted is a `conflict`, and so is one ID added on
  both sides unless both runs there are identical (then it is taken once). A declaration that ends
  up followed by one it never preceded on any side gets a blank line before it.

The merged file must read back, through the core, as exactly the declarations it was built from,
byte for byte, or it is refused as a `conflict`. If the draft's changes already read the same in
current, the file is `same` (nothing to write). A file whose kept declarations were reordered on
either side, that holds a carriage return, or whose graph on any side doesn't load, isn't cut: it is
compared as whole-file bytes, as before. The selection rule is unchanged: files move whole, so every
ID the draft changed in a merged file is selected (`selection-incomplete` otherwise). In the
`promote` output a merged file shows `merge: "merge"`; `status` shows the merged bytes' hash.

### Recording a decision

Write the promise and its behavior or surface record in the draft first. Preview with `decision`
(add `--write` to append to that record's `decisions` list). For example, with no alignment:

```sh
node core/sova-spec-draft.mjs decision export --root . --id '§files/export' \
  --decision '{"statement":"Keep the original format.","ask":"Which format?","chosenOption":"Original","basis":"stated","recordedBy":"writer"}' --write
```

`--decision JSON` needs a project-safe `statement` and `recordedBy`, the recorder. It creates no
alignment. The tool supplies `id` (`dec_` and a UUIDv4); `at` is an ISO date or timestamp, default
now. Add the rest only when it is known, never as a guess:

| Field | Holds |
|---|---|
| `ask`, `chosenOption` | The question, and the option chosen (needs `ask`) |
| `basis` | `stated`, `accepted-recommendation`, `delegated` (left to the agent: no `by`), `automatic` (needs `rule`) or `unknown` (the default, not an inference) |
| `by` | The person who decided |
| `decidedByModel` | The model that decided, only with `delegated` or `automatic`, without `by` |
| `reason`, `reasonBy` | Why this was chosen, and who gave that reason |
| `recommendation`, `rationale`, `recommendedBy` | What was recommended, whatever was chosen; why it was; who recommended it. The last two need the first |
| `recordedByModel` | The recorder's model, beside `recordedBy` |

A recommendation's `rationale` is never the `reason`, even when it was accepted. The two `…ByModel`
fields take one model id, from the runtime's record of the response that did the work. `$PI_MODEL` is
the selected model, which may not be the one that answered: leave the field out instead. Every value is one line. Never include a quote, transcript, private
reference, session or local id: the tool refuses local ids and home paths, in Markdown too, but can't
recognize a quote. A hand-written entry meets the same rule when its draft lands (`decision-unsafe`). No other keys are accepted. To replace a decision, pass
`supersedes` with its id: the old entry stays. A decision id belongs to one record and is never
reused. Earlier entries stay unchanged and in order. Changing, removing or filling in a `reason`
under an existing id is refused (`decision-rewritten`), even with fresh evidence. To record a
newly supplied reason, append a decision with `supersedes`, even if its statement stays the same.

With both modes on, use `--from-align JSON` instead, copying the export object `{spec, decision}`
from the go-ahead. This takes the recorded fields including `id`, `at`, `ask`, `basis` and
`target` without asking again. `spec`, `target` and `--id` must match one exact record and its
declaration in the proposed spec, including a new one in that draft. Missing, wrong or ambiguous:
`decision-unlinked`, no write. Wrapped text is put on one line. A `recommendation`, `rationale` or
`recommendedBy`, `reasonBy` or a `…ByModel` that can't be kept is left out and named (`decision-field-omitted`), so it never costs
the answer. An identical retry adds nothing. If the superseded decision isn't
on this record, the export omits `supersedes` and reports `decision-prior-unlinked`. The record
itself is the target: neither `target` nor `spec` is stored on the entry. Without a project spec,
the decision stays in the alignment and session. Recording history doesn't stamp agreement: use
`agree` below for the person's go-ahead.

`read` gives the current decisions on the passage and `read --history` the whole list; `where` finds a promise
by their words, and its JSON and `toc`'s list only the current ones' id, basis and date.
A decision-only change may take `--doc-only` evidence even where the record is agreed and maps
code. Evidence and the chat's note still bind the entire record: re-record them after an edit.
A landing that changes only a record's decisions preserves its check and test observations unchanged.

A behavior or surface record can name tests in `tests: [name, …]`. Use exact runner names: one
printable line each, at most 500 characters and no surrounding whitespace. A tests-only edit
on a built promise needs ordinary evidence, not `--doc-only`. Editing only test names or decisions
never replaces a check. An older check that fingerprinted the whole record only applies while that
fingerprint still matches; new checks exclude these lists and `openFindings`. When a landing writes a check, it adds
the record's names and any `--test NAME` entries on `evidence` to the names already kept. Names
never run a command or record an outcome.

### Differences still open

A record's `openFindings` lists the differences from what was agreed that are still open on it, each `find_` and a
UUID, sorted, and nothing else. The host that keeps the review writes it (Sova, at set moments); nobody edits it by
hand. It is part of the record, so a note binds it and it lands with the promise, but it is no change to the promise:
the hand-out, `first-wording` and `reworded` leave out a record whose list alone moved, that change takes `--doc-only`
evidence, writes no check and leaves the one there good.

Wherever two sides changed one list, `refresh`, `promote`, `land` and `merge-manifest` merge it by its ids, apart from
the rest of the record: what either side added stays, and one goes only when a side took it off. A list alone never
clashes. A draft that already landed is measured from what it landed (`promotions[].openFindings`: id to the list as it
said it and as it was written), so one it settles afterwards comes off at its next landing. Such a draft isn't official
until then.

### Sharing earlier test observations

On the next eligible ordinary landing, the trusted runner may supply `land --share-results FILE --prior SHA`.
`FILE` is an absolute path to a regular file outside the project, not a symlink, up to 2 MiB. It is
a non-empty JSON array of `{test, state, revision, day}`: exact runner name, `passing` or `failed`,
full lowercase commit id, UTC `YYYY-MM-DD`. Every row must name exactly `--prior`, the target
head this landing builds on. It must be a strict ancestor of `--commit`, never the landing revision itself. A bad batch refuses the whole landing before any
write (`results-not-carried`). The runner supplies observations, not a command in a record or note.

Each exact name matches every promise naming that test, even if it was first named at this landing.
A result at the prior revision is immediately **stale** at the new tip: it says what happened then,
not what passed now. Failure beats pass for the same test, revision and day; other observations and
every kept check survive. `unmatchedTests` names every test with no match. `sharedResults` counts
insertions and upgrades to failed across promises. The files returned in `paths` join the landing's
single docs commit. With new results alone those are just check files; without new results or draft
changes, there is nothing to land.

### Agreed, not built

A requirements chat can end with its promises in current before any code exists. Put
`"agreed": {"by": "<who agreed>", "at": "<ISO date>", "source": "<where the go-ahead is>"}` on each behavior or
surface record the person agreed to (`at` may carry a time: `2026-10-05T14:30Z`), with `authority: "accepted"` and no
`code`. `source` is an opaque reference no tool resolves (a transcript and message id, a review comment's address, a
meeting note), 1-200 characters on one line; promotion refuses a new `agreed` without it (`agreed-unsourced`).
Then `evidence --doc-only` (the `--verification` text says where it was agreed) and promote. That
records the decision, not that it was built.

`agree NAME --id '§x'… --by WHO --verification TEXT [--source REF] [--write]` does all of that in one call, once
the draft has the promise's prose. On each named behavior or surface it sets `agreed: {by, at, source}` (`at`
is now, in UTC to the minute, unless `--at` gives an ISO date or time; `source` is the environment variable
`SPEC_AGREE_SOURCE`, which the agent's runtime sets to the message holding the person's go-ahead, else
`--source`; with neither it refuses, `agree-unsourced`, and stamps nothing; while the variable is set, a
different `--source` is refused, `agree-source-mismatch`; a source is a reference, never a description,
else `agree-source-not-reference`; a `pi-session:` reference must resolve to a user message in pi's session
files, else `agree-source-unresolved`, while other schemes are checked for their form only; a worker given no
reference refuses any `--source`, `agree-source-not-given`) and `authority: "accepted"`;
a declaration with prose but no record gets one (an H1 is a surface, an H2 a behavior). For each
one that maps no code and isn't labelled `reviewed` or `verified`, it records `--doc-only` evidence,
with `--by` and `--verification` as given. It promotes nothing: the record becomes official when its
branch lands (`land`, step 5), the evidence's verification standing as the chat's note; its answer says so
(`lands`). A record that maps code is only stamped: its build records its note. An `agreed` this draft already gave, by the same
person from the same source, is kept, so running it again changes nothing. Without `--write` it previews. With the align
minor mode on too, the align tool's result for the go-ahead (status implementing) tells the agent
to do exactly this before building.

- **Built** means the record has `code` and the `evidence` label `reviewed` or `verified`. So
  `--doc-only` is refused (`doc-only-refused`) for an agreed record that maps code or carries one of
  those labels; a record with no `agreed` at all is refused as before.
- **It names who decided.** The build edits the same record: it adds `code` (and its label), keeps
  `agreed` as it is, and records commit or snapshot evidence of the code. A rewording may keep
  `agreed`; a change of meaning needs a new agreement: the go-ahead of the task that changes it is that
  agreement, with `by` set to whoever gave it, and it replaces `agreed` in
  the same promotion as the reworded prose, with an `at` not earlier than the old one. Changing
  `agreed` on unchanged prose, an earlier `at`, or removing `agreed` is refused (`agreed-rewritten`).
  Deleting the whole record is an ordinary deletion.
- **A kept `agreed` on changed numbers.** The tool can't tell a rewording from a change of meaning,
  so when a promotion changes an agreed record's prose, keeps the `agreed` current has, and adds or
  removes a number (any token with a digit: `60` → `64`) or a backticked token, `promote` adds a
  note to its output (`notes: [{code: "agreed-kept-on-change", id, agreed, removed, added,
  message}]`), never a refusal. Read it: if the meaning changed, stamp the go-ahead that changed it
  with `agree`; a rewording keeps `agreed` and needs nothing.
- **Shape.** `agreed` must be an object with a non-empty `by`, a real date `at` and, optionally, a
  `source` (1-200 characters, one line), and no other key, on a behavior or surface; anything else is refused (`agreed-invalid`) at `evidence` and at `promote`.
- It is a record field, not a label value: the core ignores record fields it doesn't know, while an
  unknown `authority` or `evidence` value makes it refuse the manifest (exit 2), so cores that
  predate `agreed` still load a manifest carrying it.

### Field-only changes

A change that only adds, changes or removes a behavior or surface record's `embeds`, `core` or `notOwned` field
rewires what a reader is handed, not what the code does, so it may take `evidence --doc-only`.
`about` belongs on notes (`check` warns when it sits elsewhere), and a note's `about` change takes
`--doc-only` as any note change does; a misplaced `about` on a behavior or surface counts like the
other two fields. Only means everything else about that record reads the same in the draft as
in its base: its prose (its span, and any bytes outside spans attributed to it), its `code` list, its
`authority` and `evidence` labels, and every other field. It must be an existing record: a new
record or a deletion is not field-only.

- **What `--verification` says.** What was read to decide the field: for an embed, both passages and
  the code that renders the embedded surface inside the embedding one; for `about`, the note and its
  target; for `core`, the passage and why every task needs it; for `notOwned`, the area, each owner
  and the code that puts each thing there. The tool checks only that the text
  is not empty (every `--verification` must have text), never what it says.
- **Bundled changes.** A field change together with any other change to the same record is refused
  for `--doc-only` as `doc-only-bundled`, naming what else changed (`prose`, `the code list`, `the
  evidence label`, …). Record `--commit` or `--snapshot` evidence for the whole change, or move the
  field change into a draft of its own. Field-only evidence binds to the record and prose as usual,
  so a later prose edit makes it stale, and `promote` names the bundle.
- **Agreed records** follow "Agreed, not built" alone: a field-only change to an agreed record that
  maps code is refused for `--doc-only` (`doc-only-refused`) and needs commit or snapshot evidence.
  Notes and sections take `--doc-only` as before.

## Transaction, rollback, recovery

The write works in this order:

1. Under the lock, the plan is recomputed from the current bytes. Every "before" hash is
   rechecked.
2. The old bytes, the new bytes and a journal are written to `drafts/.txn/`. The targets include
   both the selected current documentation and the promotion receipt in `draft.json`.
3. Each target is replaced by an atomic rename, or deleted. Before each step, the tool checks
   that the target still has its planned "before" bytes. The journal is retired only after the
   documentation and receipt have both been written and checked.

If a step fails, rollback inspects the actual target hashes, including a replacement that took
place before its syscall reported failure. Applied targets, the receipt included, are restored
and new directories are removed. A rollback that cannot safely complete keeps the transaction
and reports the need for recovery; a failed receipt write is never silently treated as publication
without a receipt.

If the process dies mid-way, `.txn/` stays, and every write command refuses with
`pending-transaction`. `recover` shows each target as `untouched`, `applied` or `foreign`.
`recover --write` rolls every applied target, including the promotion receipt, back to its
pre-promotion bytes and removes `.txn/`. Journals from older versions without a receipt target
remain recoverable.
If any file matches neither side (`foreign`), recovery touches nothing. Resolve it by hand from
`.txn/old-*` and `.txn/new-*`.

`recover --write` also takes over a lock whose holder PID is no longer running on this host. It
fails closed with `lock-occupied` if the lock's contents changed, or if another writer takes the
lock between the removal and the retake. The other writer's lock is left alone. No other command
ever removes a lock. If the holder is on another host, check by hand, then delete
`.sova/spec/drafts/.lock`.

## Drafts left behind

Drafts are local to their folder (a branch may commit its own, but a landing never brings one to the
default branch), so nothing removes one but a person.
`drafts` reports every draft of the project (`--worktrees`: of every Git work tree of the
repository too) and writes nothing. Each row has the draft's age in days since its last activity
(made, evidence recorded, promoted), one state, its reasons, a suggested action and
`draftSha256`, one hash over its `draft.json` and `spec/`:

| state | meaning | suggests |
|---|---|---|
| `landed` | an id is pending while its implementation is on the default branch: a commit its evidence names is in that branch, or this work tree's branch was merged into it after the draft was made | promote (the reasons name evidence to re-record first) |
| `promoted` | every id is already current, or this draft promoted it before current moved on, or the default branch already has it as the draft says it (its record and every claim file it is in, byte for byte: a work tree whose current lags the branch it was merged into) | delete |
| `superseded` | nothing pending, and current changed an id differently | delete |
| `empty` | changes nothing, older than the age limit | delete |
| `old` | pending, no activity for longer than the age limit (`--days N`, default 7) | keep: ask whether it is still wanted |
| `active` | anything else | keep |
| `unreadable` | `status` refuses it (corrupt, base tampered) | keep: look by hand |

### Official

One rule says whether a draft is official, in `core/official.mjs`, a function of its own that a
host may import (it reads files only: no Git, no process): `drafts`, `prune --official` and Sova's
readiness all call it. A draft is official in a work tree when every claim it changed reads, in
that tree's current spec, what the draft says or what a promotion recorded in that tree wrote for
it, other than the text the draft started from; prose also counts when its blocks carry the
draft's change (each block it added is there, each it removed is gone; blocks as `merge-claims`
merges them), as a Git merge of another change to the same claim leaves it. A claim is one § id's
record in `manifest.json`, or its prose (its declaration's span in its claim file); a claim file's
non-blank lines outside every declaration, and each other manifest key, are one claim more. Every promotion receipt records, beside
`after`, `claims`: `{unit: [hash as the draft said it, hash as written]}` for each claim it
wrote. So a draft whose claim a later draft of the same tree reworded and promoted is official; one
a catch-up merge overwrote with the base branch's text, or a hand edit changed, isn't; a merge that
changed only other claims of the same file, or other blocks of the same claim, changes nothing. A receipt from before `claims` counts,
for the ids it names, what its draft says now.

A record's list of open differences is apart from the rest of it. Until the draft landed it, the ids
the draft added have to be there and those it took off have to be gone. Once it landed it, what
other work adds or takes off changes nothing: the draft stays official. A change of the draft's own
list since then counts again.

In `drafts`, each draft carries the rule's verdict, `official` (true or false; false for one it
can't read), and the ids sort by it: an id the rule calls official counts as current; the others are
`pending`, `conflict`, or `promotedConflict` (in conflict, promoted by this draft before; counted
in `current` too, so its state may still be `promoted`). A draft made unofficial only by a manifest
key or lines outside any § names no id, and reads `active`. A merge process that holds a branch
until its drafts are official reads `official`. The default branch is the one `promote` uses: origin's HEAD, else `master`, else `main`. A
project without Git gets no `landed`. The exit is 1 when any draft is other than `active`.
A promotion preview or write adds one line (`staleDrafts`) when other drafts in its project had
no activity for longer than the age limit, with the `drafts` command to run.

`prune --approved FILE` deletes drafts only from a list the user approved: one draft per line,
`NAME` or `NAME draftSha256` (copy the hash from the report so a draft that changed after the
approval is not deleted), `#` starts a comment. Without `--write` it lists what it would delete.
A name with no draft, a hash that no longer matches, or an interrupted promotion (`.txn/`)
refuses the whole prune and deletes nothing. It deletes nothing it was not given.

`prune --official` needs no list: it deletes only drafts the tool confirms are already official
and keeps every other one, listed with why (`kept`). It reads each draft folder of the project's
own drafts folder, or with `--from DIR` of `DIR` (copies kept outside the project, such as the ones
a merge queue keeps when it removes a landed worktree), against the project's current spec by the
rule, without Git; in the project, under the same lock and the same refusal of an interrupted
promotion. A draft that changes at least one claim, every one official, is deleted; one not official yet, one that
changes nothing, and one it can't read are kept. Without `--write` it lists what it would delete.
No other command deletes a draft.

## A manifest conflict in a Git merge

`merge-manifest` merges `.sova/spec/manifest.json` record by record: each claim record and each
top-level key takes the side that changed it. The same key changed differently on both sides is
refused (`manifest-conflict`, exit 1, `conflicts: [{key, kind}]`) and nothing is written. Claim prose
files are `merge-claims`' (below); a `claims/` conflict, or a refused key, takes the one recovery in
PROMOTE.md ("A spec conflict in a Git merge"), which the refusal repeats. Keys keep ours' order, except
that a record only theirs has goes where promotion would put it (by its area and id), so the bytes don't
depend on which side landed first; the output is 2-space JSON, as promotion writes it.

- **During a conflicted `git merge`** (index stages 2 and 3 exist): `merge-manifest` previews,
  `merge-manifest --write` writes the merged manifest to the working tree. It never stages; run
  `sova-spec.mjs check`, resolve `claims/`, then `git add .sova/spec/manifest.json`. Outside a
  conflict it refuses (`not-conflicted`).
- **As a Git merge driver** (format 1 only), so the conflict never happens:

  ```sh
  echo '.sova/spec/manifest.json merge=sova-spec-manifest' >> .gitattributes
  git config merge.sova-spec-manifest.driver \
    'node "<core>/sova-spec-draft.mjs" merge-manifest --root . --base %O --ours %A --theirs %B --write'
  ```

  Git runs it at the repository top; it writes `%A` on success and exits 1 on a same-key conflict,
  which Git reports as a conflict with ours' bytes in place. Sides in different record layouts
  (format 1 on one side, 2 on the other) exit 1 (`layout-mismatch`) and write nothing, so Git keeps
  the conflict for the index mode below. A format 2 project routes neither `manifest.json` nor its
  record files through a driver, and drops that `.gitattributes` line when it converts: Git's own line
  merge merges them. A branch from before the conversion still names the driver in its own
  `.gitattributes`, and the driver refuses a format 2 `manifest.json` (its `claims` is a string), so that
  branch's merge of the converted default branch stops with a conflict for the index mode below,
  never a quiet merge.
- **Records beside each claim file (format version 2), or a merge across layouts.** When a side of the
  merge is in format 2, a `claims/**/*.json` record file is conflicted, or the merged tree holds records
  both ways, `merge-manifest` reads base, ours and theirs from the merge's own commits (merge-base, HEAD,
  MERGE_HEAD), merges per record and per setting as above, and `--write` writes `manifest.json` plus every
  record file in the default branch tip's layout (`layouts` and `files` in its output). Stage what it
  wrote, never the claims folder whole while a claim file still has markers. Without a merge in progress
  it refuses (`not-merging`). Two branches changing different fields of one record in a format 2 record
  file combine in Git's own line merge, and `foreign --landing` lists the record as `handResolved`.

## Record layouts and `migrate`

Records are kept one of two ways (`core/README.md`, "Record layouts"): format 1, every record in
`manifest.json`; format 2, each area's records in `claims/<path>.json` beside `claims/<path>.md`. Every
command reads both; a promotion writes in current's layout and `agree` in the draft's, so a format 1
draft promotes into a format 2 current with its evidence still valid. A tree holding records both ways
is refused (`layout-mixed`, exit 2) with the command that finishes it.

```sh
node $d migrate [--reverse] [--drafts | --draft NAME] [--write] --root DIR [--json]
```

`migrate` converts the current spec to format 2 (`--reverse`: back to 1), and with `--drafts` every
draft's `base/` and `spec/` (only the named one with `--draft NAME`, leaving current as it is). Without
`--write` it previews: `from`, `to`, `records`, `recordFiles`, `files[]` and `identity`. It refuses to
finish unless the converted form reads back with the same ids, records and settings and the core's
`check` of it (declarations, counts, frontier, code, findings) equals today's; with `--write` it reads
the written spec back through the core, and undoes the conversion if that differs. A converted draft's
`status` and `diff` must answer exactly as before; its old files are kept in
`drafts/<name>/.layout-backup/v<from>/`, and `--reverse` restores them byte for byte while the draft's
records still match. With `--write` it refuses (exit 1) while `.sova/spec` has uncommitted or untracked
changes (`migrate-dirty`), a promotion is pending, or the drafts lock is held; a spec already in the
target format is `already-v1` / `already-v2`. On a mixed tree it finishes the move (into the default
branch tip's layout), refusing a record that differs between its two places (`record-duplicate`).
Commit the result as one commit of its own; a `.sova/spec/.gitignore` that doesn't admit
`claims/**/*.json` is named in `next`. Converting to format 2, drop any
`.sova/spec/manifest.json merge=sova-spec-manifest` line from `.gitattributes` in that commit (keep
`merge=sova-spec-claims`); converting back, restore it. With the spec mode on, the census note calls
the converted files a direct write to the current spec: they are `migrate`'s own, so commit them; never
undo them.

## A claims conflict in a Git merge

`merge-claims` is a Git merge driver for one claim file. It merges per declaration exactly as
promotion does, with the merge base, ours and theirs as base, current and draft, so two branches
that changed different declarations (or added H2s at one spot) merge into the bytes the two
promotions give one after the other, in either order. It reads declarations from the file's own
H1/H2 headings and loads no graph. A declaration both sides changed differently merges block by
block (a list item with its wrapped lines, a nested item, a table row, a line of a fenced block, a
paragraph, a blank line): different blocks merge, neighbours included, and both sides' changes
stand. When both sides changed the same block, added blocks at the same place, or one added a block
directly before one the other changed, it writes that declaration with Git's markers around the
whole blocks and exits 1. When a gap changed differently on both sides, or the file can't be cut per declaration (no declarations, a carriage return, reordered
declarations), or the result doesn't read back as the declarations it came from, it writes Git's
own line merge (`git merge-file`), markers and all, so no side's prose is lost, and exits 1
(`claims-conflict`), which Git reports as a conflict, settled by the one recovery in PROMOTE.md.

```sh
echo '.sova/spec/claims/**/*.md merge=sova-spec-claims' >> .gitattributes
git config merge.sova-spec-claims.driver \
  'node "<core>/sova-spec-draft.mjs" merge-claims --root . --base %O --ours %A --theirs %B --path %P --write'
```

Without `--write` it only reports. It writes nothing but the `--ours` file.

## Limits, stated plainly

- **No semantic verification.** The tool checks commits, ancestry, bytes and graph structure.
  Whether the code implements the prose is the recorder's claim. So is what `--verification`
  says. A hand-edited evidence entry is still held to the same byte and revision checks.
- **Promotion conflicts are per declaration, not per line.** Two different edits to one declaration
  conflict in a promotion, even when they touch different sentences: promotion doesn't merge text
  inside a span, and falls back to whole-file comparison for reordered or CRLF files. Only the Git
  merge driver merges inside a declaration, by blocks.
- **The `claimsRoot` can't move** in a draft, and the tool refuses one that differs between base,
  current and draft.
- **Promotion rewrites `manifest.json` as JSON with 2-space indentation** whenever a record or
  key changes. Hand formatting of the current manifest isn't kept.
- **It refuses a draft whose baseline graph doesn't load**, and one whose own graph doesn't load.
  Fix the graph, or start a new draft from a fixed current.
- **Cooperating writers only.** The lock, the double capture and the per-file "before" checks
  keep cooperating writers apart. A writer racing between a check and a rename, or a parent
  directory swapped for a symlink, isn't fully prevented with portable fs calls. The Git calls
  are read-only plumbing (`rev-parse`, `cat-file`, `merge-base`). They run without a shell, with
  `core.fsmonitor=false` and the caller's `GIT_*` environment cleared. Before working-tree diffs,
  the tool inspects filter configuration and attributes without running filters. A configured
  executable clean/process filter selected for an inspected path is explicitly refused; an unused
  configured driver does not prevent inspection. Ambiguous boolean attributes with executable
  drivers named `set`/`unset` are conservatively refused too (see `core/README.md`, Safe inspection).
  No refusal includes the configured command text.
- **Limits on what it reads.** Symlinks, hard-linked files and files over 2 MiB are refused, both
  in the spec trees and as evidence inputs. A spec tree (current, base or draft: the manifest plus
  the whole claims tree) over 64 MiB in total is refused (`oversize`). The 2 MiB limit applies per
  file. The review companion's 32 MiB cap is a different limit, on one review capture. These secret
  and credential paths are refused too:
  - secret directories (`.git`, `.ssh`, `.aws`, …)
  - key extensions (`.pem`, `.key`, `.p12`, …)
  - files named like credential data (`.env*`, `id_rsa`, `credentials.json`, and `secrets` bare
    or with a data extension, such as `secrets.json` or `secrets.prod.yaml`)

  These rules apply everywhere, spec trees included. The name rule is narrow, so a source or
  prose file named after the topic, such as `lib/secrets.ts` or `claims/app/secrets.md`, is
  allowed. The patterns are the same as the review companion's secret patterns. Only the patterns
  are shared: which files each tool reads is its own business.
- **`.sova/spec` is never implementation evidence.** Any path under `.sova/spec`, or `.sova`
  itself, is refused as an evidence input (`path-refused`), whether it came from `--path` or from
  a record's mapped `code`. A record that maps its code there can't get evidence. Docs are not
  implementation.
- **It doesn't use the review companion.** `sova-spec-review.mjs` packets are separate evidence of
  a closure review. They are not a promotion gate.

Tests: `node --test tests/draft.test.mjs` (from this directory).
