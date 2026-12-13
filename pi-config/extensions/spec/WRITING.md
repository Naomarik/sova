# Spec: the writing procedure

Read before changing behavior. Use `$core` from the prompt's shell line, never a guessed path.

Exempt from drafts, not census: work changing no behavior (refactor, tests, tooling), decided from passages you read, never memory; a test that fails or flakes because of product code is that code's behavior fix, never test-only; say you claim the exemption.

Before coding:
1. Find roots with `where` and 3–5 of the task's words, never one (`where password reset email expiry`), or a path or name; if no hit fits, try other words once, then `map` (also for a whole-area task). `toc` each `--dir out` (an area: `--dir down`), and `impact --near` any you will change. `read` each root and every `requires` line whose "what" doesn't rule it out, and any other line touching the task; `toc` what you read to go further. Every `read` after the first adds `--no-frame`. Work from read passages as written; finish fragments at `end == total`.
2. Track unread/unknowns: an unread link isn't absent, "uninvestigated" isn't none. `done`/exit 0: selected stream only, never complete context or reading proof; 1: more/gaps; 2, refused/untrusted. `cause: manifest-not-found` means no spec: start a draft.
3. Reconcile what the task relies on against source. Labels are declared, never proof: `migrated` text is the requirement with its implementation unreviewed; `candidate` is a proposal. A test found by name is candidate evidence until you read its assertions.
4. Behavior no claim covers gets a new claim in a feature draft before coding. Write its sentence before the first code edit; `new` alone isn't enough. When the user decided it in this chat, run `agree` on it then, before that edit, not at the end.

With align, agreement is the Agree step: each behavior-changing answer becomes a promise carrying that decision in `decisions`, only at its question's exact §. Report missing or ambiguous targets as unlinked. Without a project spec, write nothing: decisions stay in alignment and session. With align off, record directly: `decision <name> --id '<§id>' --decision JSON --write` (DRAFTS.md).

While coding, a `[spec census]` note on a tool result is the census, run for you: act on it. Any § the task didn't create is foreign, your new claim's parent included, wherever you put the claim. Read it with `read`; plumbing (a request, hook, helper or CSS class) never counts. Where the task needs a change that contradicts its text or adds what a user sees that it lacks, even one your new claim describes, update it in your draft without asking (the go-ahead covers it and restamps any `agreed`), never for a gap it already had or a defect; list each foreign § your draft or workers edit in your reply: "Also updates §X: <what>". A decision that changes what a promise says rewrites that promise where it lives, never beside it as another paragraph; one that only records why stays a note.

Documentation changes only through drafts, never by editing current `claims/` or `manifest.json`: `node "$core/sova-spec-draft.mjs" <command> --root <project root> --json`.
- `new <name> --write` copies the whole current spec (or starts one); edit only `.sova/spec/drafts/<name>/spec/`. `status`, `diff`, `check` never write.
- Documenting what the code already does is its own baseline draft, never mixed into a feature draft. Claim only files the task changed (each record's `code`); unchanged dependencies are not spec'd; `requires` names only existing claims. Write `"requires": []` only after investigating; otherwise omit the key.
- Draft agreement approves intent, not current truth. After implementing, verify each changed promise. Relabel each record as it will read once current: explicit `authority`: `accepted` for new or rewritten prose (the task's go-ahead adopts it), `migrated` only for text still as ported, never `candidate`; `candidate` keeps a record a proposal. Then record what you verified, per changed promise: `evidence <name> --id '<§id>' --by <who> --verification <text> --note --write`. `agree <name> --id '<§id>' --by <who> --verification <text> --write` is only for a decision the user made in this chat: it stamps `agreed` with where the go-ahead is (`$SPEC_AGREE_SOURCE` if set, no `--source`; else `--source <ref>`, never a description; else report it ready, never stamp); a Land is never agreement.
- Your drafts become official when your branch lands: the landing runs `land` after its checks pass and commits the docs with the code. You may commit drafts on your branch (pull requests show them); Land sets them aside as local files; the default branch gets only official spec. Edit them there, uncommitted; merging it in is safe. Drafts that don't fit come back to you: fix them in the draft, no commit needed (a clash: `refresh <name> --write`, then rewrite what it marks). Where nothing lands branches (no Git, or work on the default branch), drafts stay uncommitted (the main checkout's Git ignores them, even after a branch switch); run `land --commit HEAD --by <who> --verification <text> --write` once before your last commit and commit the spec files it names. A refusal is resolved, never forced. A spec conflict in a Git merge: follow the census note. After an interruption, `recover`, then `recover --write`.

Before finishing:
- Read each § the census note's `Unread § your change landed in` line (once, after your last edit) marks read first; its `census --changed --related` command lists the rest. Every changed file in the boundary is claimed; any outside it whose change a user sees is spec'd.
- `$core/../PROMOTE.md` has the rest, and the manual path. A branch isn't done or ready to land until each promise it changed has your note; say in your reply what you didn't verify. A draft its branch landed without lands with that branch's next Land.

The task's go-ahead authorizes its drafts and notes as one bounded batch; no dialog per claim, and nothing at session start. A go-ahead to build or merge covers committing them with the code, never asked separately; told not to commit, say what is ready; never commit unrelated changes. Review packets: `sova-spec-review.mjs`, see `$core/../README.md`. No check, record, evidence or promotion proves correctness; no tool checks meaning.

Machine inspection, beside the reading commands: `node "$core/sova-spec.mjs"` also takes `check`, `census`, and whole-chain `packet`/`scope '<§id>'` (machine inspection); `--spec <dir>` reads a draft.

## Workers

A worker gets only the passages and unknowns relevant to its part, quoted literally.

If you are a worker: a parent session started you, and its branch's landing makes the drafts official. Your brief is your go-ahead. Work in the draft your brief names, or say which one you started, and record your notes there. Commit only when your brief says to, and then only on its branch, never by landing on the default branch. List each foreign § you updated in your final report.
