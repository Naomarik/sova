# Changelog: the spec system, from a95768b7 to master 3239c26a

One entry per change that reached master, oldest first, from the pinned baseline master `a95768b7`.
[EVOLUTION.md](EVOLUTION.md) tells the story; this file is the ledger. Every hash here is a master
commit, except in the "Integration → master" table and in harness data file names. The work reached
master in two parts:
- **Through 96ab3014.** The work branch `feat/spec-integration` up to 96ab3014 merged onto master as
  83dd1240. Its merges and the branch tips they merged are part of master's history, so the entries
  in "Integration history" keep those hashes.
- **After 96ab3014.** Every later integration merge was re-applied on `feat/spec-landing`, one commit
  each, and master fast-forwarded to it (3239c26a). Those entries cite the master commit. The
  integration merges they came from are not on master; "Integration → master" maps them.

Each entry gives:
- **Merge** or **Commit:** the master commit, and the branch it brought in.
- **§:** the § it changed or created, computed by `sova-spec.mjs foreign --base <first parent>
  --head <commit>` ("+" marks a § created).
- **Numbers:** any numbers it moved, with the scorecard that measured them (candidate @ harness). A
  number marked **pre-landing** was measured on the integration branch, with the harness of the time,
  and was not re-measured on master. Where the landing card of record (scorecard landing-3239c26a,
  harness as at 3239c26a) measured the same thing, its figure is the current one.

## Integration history, through 96ab3014

### 2026-10-05

- **M0, the yardstick.**
  - Merge: 0db6e4cc ← `feat/spec-replay` @ 56c93084.
  - Changed:
    - replay scenarios f and g;
    - the agent-arm runner;
    - the baseline scorecard and its data;
    - `GOALS.md`;
    - `.gitattributes` and the `merge-manifest` driver, documented in `.sova/spec/USAGE.md`.
  - §: none.
  - Numbers: the baseline: g 93.5 / 138, packet median 79,738 B, frontier 143, rubric 63 / 120.
- **M4, span-level promotion.**
  - Merge: 1ff217fa ← `feat/spec-span-promotion` @ 165b2187.
  - Changed: promotion merges three-way per declaration (H1 lede, H2 span, gap).
  - §: +§tools.spec/span-promotion; §tools/spec gains a child.
  - Numbers: hand re-applies 1 → 0; same-spot inserts byte-identical in both orders (8d1491f5 @ 56c93084).
- **M1, `toc` and `read`.**
  - Merge: 0dfa4817 ← `feat/spec-toc` @ c67a1ae2.
  - Changed: the one-hop contents view and the single-passage read, each in its own module.
  - §: +§tools.spec/contents-view, +§tools.spec/single-read; §tools/spec text.
  - Numbers:
    - toc median 9,841 B per comparison against packet's 79,738 B (d65042ae @ 56c93084);
    - shown one hop out 106 / 138 (0e7e5f0c @ 60a12ffc).
- **Harness update.**
  - Merge: 945fc963 ← `feat/spec-replay` @ 31ed5a53.
  - Changed:
    - grading rules and a probe-order fix;
    - M3 and M8 rows;
    - the ratchet floor 106 / 138;
    - the agent arm reads the tree's own spec-mode text.
  - §: none.

### 2026-10-06

- **Harness fix.**
  - Merge: a03caa87 ← `feat/spec-replay` @ c8fa9c3e.
  - Changed: the no-toc check runs on the pinned tree; the sabotage patches fit M5's packet.
  - §: none.
- **M3: `map`, `where`, `impact --near`, `graph --json`.**
  - Merge: 5ebdd5e3 ← `feat/spec-map` @ 9756335c.
  - §: +§tools.spec/graph-payload, +§tools.spec/near-impact, +§tools.spec/spec-map,
    +§tools.spec/where-lookup; §tools/spec text.
  - Numbers: composer frontier 143 → 19; `where --all` 74 / 74 (63813d7a @ c8fa9c3e).
- **M8 draft-tool part.**
  - Merge: 70d6696e ← `feat/spec-agreed` @ 4512c4a5.
  - Changed: `agreed: {by, at}`; an agreed record with no code promotes on doc-only evidence.
  - §: +§tools.spec/agreed-promotion.
  - Numbers: agreed promoted 0 → 1 (043524ae @ c8fa9c3e).
- **M5.**
  - Merge: 3d01a8ba ← `feat/spec-frame` @ b4df7d6f.
  - Changed: the optional `embeds`, `core` and `about` fields; the frame stream (cap 12,000 B); `--no-frame`.
  - §: +§tools.spec/frame, +§tools.spec/record-fields; §tools.spec/contents-view,
    §tools.spec/context-packets and §tools.spec/single-read text.
  - Numbers: f frame 89 B; core and about arrive unasked (b4df7d6f @ c8fa9c3e).
- **M8 follow-up.**
  - Merge: 82d53cf5 ← `feat/spec-agreed` @ 04565abf.
  - Changed: `agreed` names who decided and when, not that anyone read the current words.
  - §: §tools.spec/agreed-promotion text.
- **M5 follow-up.**
  - Merge: 86a36d46 ← `feat/spec-frame` @ 868952cd.
  - Changed: claim wording.
  - §: §tools.spec/frame, §tools.spec/record-fields and §tools.spec/single-read text.
- **M1 fix.**
  - Merge: 4f7f4d3f ← `feat/spec-toc` @ e95409f1.
  - Changed:
    - toc's what is the whole first sentence;
    - a why is clipped around its own target;
    - a thematic break is never a what.
  - §: none.
  - Numbers: whats cut 413 / 800 (70d6696e @ 488b4da3) → 0 / 797 (e95409f1 @ 1873fb86).
- **Harness update.**
  - Merge: fe9fd1a1 ← `feat/spec-replay` @ 05c24054.
  - Changed:
    - what-whole guards;
    - agent-arm grading fixes;
    - a neutral pull prompt;
    - an empty what fails.
  - §: none.
- **M3 follow-up D32.**
  - Merge: 207c80b7 ← `feat/spec-map` @ 0986e979.
  - Changed:
    - near, map and graph read `embeds` and `about`;
    - agreed-not-built counts;
    - no duplicate frontier claim.
  - §: §tools.spec/graph-payload, §tools.spec/near-impact and §tools.spec/spec-map text and record.
- **M8 comment follow-up.**
  - Merge: b1843900 ← `feat/spec-agreed` @ 6c663cbe.
  - Changed: code comments say `agreed` names who decided.
  - §: none.
- **toc/read second batch.**
  - Merge: 8b0cb323 ← `feat/spec-toc` @ f5a22d88.
  - Changed:
    - in/out reach through H1s and follow embeds;
    - unknown dependencies stay unknown;
    - read names code files;
    - agreed display.
  - §: §tools.spec/contents-view, §tools.spec/record-fields and §tools.spec/single-read text.
  - Numbers: impact --near lines 99 → 83 (f5a22d88 @ 3927b08a).
- **Harness update.**
  - Merge: e89db37b ← `feat/spec-replay` @ 3927b08a.
  - Changed:
    - a what ending inside brackets is cut;
    - the agent-arm footer accepts call|read;
    - quoted subcommands are graded.
  - §: none.
- **Frame-empty follow-up.**
  - Merge: 96ab3014 ← `feat/spec-toc` @ cc388538.
  - Changed: `read --frame` says the frame is empty when no record is core.
  - §: §tools.spec/frame text.

## Landing on master, 2026-10-06

- **Integration through 96ab3014.**
  - Merge: 83dd1240 ← `feat/spec-integration` @ 96ab3014, onto master d0bee4d3. 96ab3014 is the work
    branch just before it merged pre-scrub master; it carries none of the commits the scrub removed.
  - Changed: everything in "Integration history" above.
  - §: +§tools.spec/agreed-promotion, +§tools.spec/contents-view, +§tools.spec/frame,
    +§tools.spec/graph-payload, +§tools.spec/near-impact, +§tools.spec/record-fields,
    +§tools.spec/single-read, +§tools.spec/span-promotion, +§tools.spec/spec-map,
    +§tools.spec/where-lookup; §tools.spec/context-packets text; §tools/spec text; §tools/spec gains
    a child.
- **Field-only promotion rule.**
  - Commit: 56d0609b ← `feat/spec-span-promotion`.
  - Changed: an `embeds`/`about`/`core`-only record change lands on doc-only evidence.
  - §: +§tools.spec/field-promotion; §tools/spec gains a child.
  - Numbers: field-only doc-only 0 → 1 (pre-landing). Landing card: the h target is 1.
- **Harness update.**
  - Commit: 3facc0b6 ← `feat/spec-replay`.
  - Changed:
    - field-only rule rows;
    - a copy-deck pull row;
    - the M6 rows' baseline recorded on the spec of the time (the harness data file
      `g-baseline-b1de66b1.json`).
  - §: none.
- **Harness update.**
  - Commit: 792b2578 ← `feat/spec-replay`.
  - Changed:
    - the M6 measurement: per-arm specs, anchored needs, a moved-answer guard, frame and copy-deck rows,
      and the what-sheet;
    - named refusal codes.
  - §: none.
- **M2, the spec-mode reading path.**
  - Commit: 604ff3fb ← `feat/spec-mode-text`.
  - Changed:
    - `spec-mode.md` reads by `map`/`where` → `toc` → `impact --near` → `read`, with `--no-frame` after
      the first read;
    - the worker brief, the census note and USAGE.md follow;
    - the docs agree with the tools.
  - §: +§tools.spec/mode-reading; §tools.spec/context-packets text; §tools/spec text; §tools/spec
    gains a child.
  - Numbers, agent arm on all 24, run 1 / run 2 (pre-landing; not re-measured on master):
    - pull answered 96 / 97.5, agent packet 90 / 89.5;
    - bytes median 98,626 / 107,852.5 against 134,459 / 156,301.
  - **Post-landing agent arm on master 3239c26a: deferred: not re-run after landing.**
- **DRAFTS.md summary.**
  - Commit: 9b4a7042 ← `feat/spec-span-promotion`.
  - Changed: the three doc-only routes in the summary.
  - §: none.
- **M2 field-only doc batch.**
  - Commit: 28065b1d ← `feat/spec-mode-text`.
  - Changed:
    - spec-mode names the `embeds`/`about`/`core`-only doc-only case;
    - a test checks the guide's doc-only cases against the draft tool.
  - §: §tools.spec/mode-reading text and record.
- **D43 docs batch.**
  - Commit: 14d1aa6e ← `feat/spec-mode-text`.
  - Changed:
    - the acceptance playbook's rows match the tools;
    - the spec review playbook reads with toc, then read;
    - the docs agree with the tools.
  - §: §tools.spec/review-playbook text and record.
- **Field-promotion wording.**
  - Commit: c7b55e1d ← `feat/spec-span-promotion`.
  - Changed: `embeds`/`core`-only takes doc-only; `about` belongs on notes; an agreed record that maps
    code is refused.
  - §: §tools.spec/field-promotion text.
- **TEST-PLAYBOOK CORE-BUD-5.**
  - Commit: adbcb194 ← `feat/spec-mode-text`.
  - Changed: the row checks page bytes and refuses out-of-range budgets.
  - §: none.
- **Map: rule A.**
  - Commit: 558a816a ← `feat/spec-map`.
  - Changed: packet carries the `about` notes of every claim it delivers; toc why fixes; the core's
    usage text lists every command.
  - §: §tools.spec/contents-view text and record, §tools.spec/context-packets text and record,
    §tools.spec/record-fields text.
- **M6 slice 1, spec content.**
  - Commit: f9069bbb ← `feat/spec-content`.
  - Changed: code lists, `about` links, ledes and whats, the frame with voice, and fixes.
  - §: 73 product § changed and +§chat.model-menu/favorites.
  - Note: with rule A, this broke the real-spec check in `packet-acceptance.test.mjs` (428 against
    417 when first merged). That equality was only the old test's assertion: no claim promised it. Rule
    A carried M6's `about` notes into packet. 85f4e788 fixed the test. See EVOLUTION.md, "Lessons".
- **R1 and the seam fix.**
  - Commit: 85f4e788 ← `feat/spec-map`.
  - Changed:
    - `toc --dir down` lists the notes about an H1's H2s;
    - `packet-acceptance.test.mjs` expects scope's passages plus the `about` notes of the claims packet
      delivers.
  - §: §tools.spec/contents-view text, §tools.spec/record-fields text.
- **Harness update.**
  - Commit: 3239c26a ← `feat/spec-replay`.
  - Changed:
    - the about-growth guard;
    - the blind rubric runner;
    - the C23:0 family-rule test;
    - the D49 copy-deck needs;
    - per-arm spec grading;
    - R1 rows.
  - §: none.
  - Numbers: the landing card of record (landing-3239c26a, harness as at 3239c26a), against a95768b7:
    - packet answered 93.5 → 99.5 / 138 on master's own spec, unchanged at 93.5 on the pinned spec;
    - C23 0.5 → 2.5/6: C23 2.5/6 (41.7%): meets the plan's 2.5/6 benchmark (42% was that number
      rounded);
    - the frame 4,526 B in 5 passages (cap 12,000);
    - pull shown one hop out 110 / 138 (floor 106);
    - copy-deck needs (D49) 4/5 in packet and 4/5 in pull: not met.
  - Final comparison of master 3239c26a against a95768b7, computed part (scorecard final-3239c26a):
    - green: 544 tests, 542 pass, 0 fail, 2 allowed skips; 0 guards failed in the primary and control
      scorecards;
    - packet answered 93.5 → 99.5 / 138, packet median 79,737.5 → 91,611.5 B;
    - pull shown 110 / 138; the frame 4,526 B; C23 2.5/6 (41.7%): meets the plan's 2.5/6 benchmark
      (42% was that number rounded);
    - copy-deck needs 4/5 per arm and sections 8 / 17: neither target met.
    - The agent arm and the rubric: deferred: not re-run after landing.

## After the landing

### 2026-10-07

- **Spec noise cut: no closing lines.**
  - Commit: efc64e64 (the promotion), branch `feat/drop-closing-lines`.
  - Changed:
    - replies carry no spec lines: the `Also changes:`, `Plumbing:`, `Deferred:` and `Spec check
      override:` lines, the turn-end check, its re-prompts and toasts, the worker ledger and the spec
      card are gone, in pi sessions, pi workers and Claude Code workers;
    - the guide (`mode/spec-mode.md`) drops the last-line bullet, the one-file-per-tool-call rule and
      the census run by hand while coding; one `census --changed` before finishing stays, and a flag
      is asked as "This also changes §X: <what>. OK?";
    - the `[spec census]` note drops its `Foreign §:` and `Rule:` lines; the merge note keeps
      actionable warnings only;
    - `census.foreignNote` no longer says what a last line names; `promote`'s human output says
      "Foreign § this promotion changes: …" (the JSON keys are unchanged);
    - spec mode no longer relies on a merge round.
  - §: +§tools.spec/no-turn-end-check; −§tools.spec/runtime-accounting; §tools/spec (child added),
    §tools.spec/census-note, §tools.spec/mode-reading, §tools.spec/assessment-observations,
    §chat.merge-round/driver, §chat.merge-round/round, §chat.worktrees/merge-card,
    §chat.sandbox/claude-state, §chat.sandbox/limits reworded.

### 2026-10-08

- **A foreign § is updated, never asked about.**
  - Commit: 529ce1ce (the promotion), branch `feat/spec-auto-foreign`.
  - Changed:
    - the guide (`mode/spec-mode.md`) no longer asks "This also changes §X: <what>. OK?": a change
      that contradicts a foreign § or adds what a user sees there is written into the task's draft
      without asking (the go-ahead covers it, `agreed` records included) and listed as "Also
      updates §X: <what>"; workers list them in their final report;
    - the `touched-foreign`, `child-under-foreign` and `foreign-summary` notes and
      `census.foreignNote` say "update … in your draft without asking, and list it" instead of
      "flag"; the worker brief carries the new sentence;
    - `GOALS.md` says a consequence of the ask is written into the promises it changes without
      asking, and a clash the ask doesn't need is a defect in the code; this serves Goal 1, "a
      settled decision is rarely asked about again";
    - a task's go-ahead is the new agreement for an `agreed` record it changes (`DRAFTS.md`), and
      `PROMOTE.md` asks for each `alsoChanges` § in the reply as "Also updates §X: <what>";
    - align's plan detection skips a trailing "Also updates" line as it does "Also changes:".
  - §: §tools.spec/no-turn-end-check, §tools.spec/agreed-promotion, §chat.mode-menu/workers,
    §app.decisions/asks-user, §chat.worktrees/readiness reworded.

### 2026-10-09

- **Measurement: the agent-arm baseline on master (wave 0).**
  - Commit: none; measured on master bd597e20 (scorecard data in the lane folder `baseline/`).
  - Changed: nothing; this is the baseline the 2026-10-09/10 lanes are compared against.
  - §: none.
  - Numbers: pull arm, all 24 comparisons run twice, `zai/glm-5.3:medium`, prompt `neutral-1`, spec
    pinned a95768b7, the tree's `spec-mode.md`: answered 97.5 / 99.5 of 138; bytes received median
    94,441 / 100,328.5 B (p90 152,032 / 144,899 B); calls median 15 / 15; lost against packet, unshown:
    1 (C01 need 2) in both runs; C23 0 in both runs. Packet (computed, not run): 93.5 / 138.

### 2026-10-10

These came out of a session audit (2026-10-09, three buckets of spec-on sessions) and a tool trial,
split into lanes, each with a builder and a measurer. BEFORE is master bd597e20 unless said otherwise.
The § lists of landed merges are computed by `foreign --base <master before the merge> --head
<merge>`: the merges' first parents are lane branches that had taken master, so the first parent
would list master's changes instead.

- **Quiet hook notes: only the session's own calls count (lane A).**
  - Commit: 1176737d (the promotion), branch `feat/spec-quiet-notes`.
  - Changed:
    - the census hooks (pi and Claude Code) count only changes made during the session's own calls;
      a commit by another process or a worker between calls is silent, and a skipped call no longer
      "reports every change since";
    - the census runs on the hook's own node (`process.execPath`), not the `node` on PATH, so an
      untrusted `mise.toml` no longer breaks it;
    - the incomplete note names the census's stderr error line, "timed out", or the exit code;
    - the write guard (direct writes to `claims/` or `manifest.json`) judges file state: a promote
      through a wrapper script, `git merge` and `git checkout` of committed bytes are silent; `sed -i`
      and an Edit of a current claim are still flagged. The promote receipt gains an optional
      `promotions[].after` hash map; old receipts fall back to the old checks.
  - §: +§tools.spec/write-guard; §tools.spec/census-note reworded; §tools/spec (child added).
  - Numbers (fixture bench, pi | Claude Code): census notes on read-only calls after another
    process commits 1 | 1 → 0 | 0; census failures with an untrusted mise and mise shims first on
    PATH 20/20 | 20/20 → 0/20 | 0/20; direct-write notes for a scripted promote and for a merge
    checkout 1 | 1 → 0 | 0 (guards hold). Audit re-score, zero-edit sessions with notes
    (landing / post1007 / post1008): 6 / 5 / 7 → 1 / 0 / 1.

- **Census: § created in the range are the task's own; the boundary takes in site/ (lane B1).**
  - Merge: 8450314b, branch `feat/spec-census-fixes`.
  - Changed:
    - `census --changed --base` leaves § created in the range out of `census.foreign`, as `foreign
      --base` does; a pre-existing § it touched, or one deleted and re-created, stays foreign;
    - Sova's manifest boundary includes `site/` (excluding `site/pnpm-lock.yaml`);
    - the census timeout was measured, not changed: the "no output" notes were the mise shim
      (fixed in lane A), not timeouts.
  - §: +§tools.spec/census-created; §tools/spec (child added).
  - Numbers: own new claims in `census.foreign` after promote + commit 1 → 0 (this branch, `--base
    bd597e20`: 14 → 13 foreign); changed site files treated as outside 3/3 → 0/3; census p95 at 10 /
    50 / 200 changed files 92–100 → 97–103 ms, 0/120 runs over the 5,000 ms timeout, output
    byte-identical.

- **Honest, short tool output; one merge-conflict recovery (lane C).**
  - Merge: c2211283, branch `feat/spec-tool-output`.
  - Changed:
    - `where --json` names hidden results (`notShown`, a `--token --all` hint, exit 1) and an absent
      path (`file.state: "absent"`, a note, exit 1);
    - `draft check` separates what the draft `introduced` from `preexisting` warnings (counted by
      code); `new` lists files only with `--all` (`fileCount`); `promote` adds
      `warningsIntroduced`;
    - one recovery for a spec conflict a Git merge leaves: `git checkout --no-overlay master --
      .sova/spec/manifest.json .sova/spec/claims`, never `--ours`, then promote the drafts again; the
      `promote` refusal and `PROMOTE.md` say the same words.
  - §: +§tools.spec/draft-output, +§tools.spec/conflict-recovery; §tools.spec/where-lookup,
    §tools/spec reworded.
  - Numbers: `where` results hidden with no signal 2 of 12 → 0; `draft check --json` on the real
    spec with nothing new 43,627 → 1,270 B (text 11,862 → 395 B); `new` 14,295 → 730 B; `promote`
    1,671 → 1,700 B; `check` exit after the documented recovery, branch with its own claims file 2 →
    0.

- **The site's docs boundary (site-docs).**
  - Merge: 5ef88948, branch `feat/spec-site-docs`.
  - Changed: the boundary covers the site's docs only, with 28 excludes, each with a reason; the
    docs frame and chrome get claims.
  - §: +§site.docs/frame, +§site.docs/chrome; §site/docs (child added), §site/landing reworded.
  - Numbers: none measured.

- **Claim files merge per declaration; manifest keys land in claim order (lane F).**
  - Merge: 6f98ff2f (with lane G), branch `feat/spec-claims-merge`; its tool-fake fix f66f1b0e.
  - Changed:
    - new `merge-claims` merge driver for `claims/*.md`, reusing promotion's per-declaration merge;
      the same declaration changed differently on both sides still conflicts, with both sides' prose;
    - new manifest records are placed in claim order, so the manifest is the same whichever draft
      lands first;
    - the hook's conflict note takes the lane C recovery wording, and covers a claims-only conflict.
  - §: +§tools.spec/git-merge; §tools.spec/conflict-recovery, §tools.spec/census-note reworded;
    §tools/spec (child added). Computed together with lane G.
  - Numbers (bench, both merge orders): conflicted claim files 1 / 1 → 0 / 0; merged claims equal
    in-tree promotion no → yes (the hand path took 11 calls); manifest bytes AB vs BA differ →
    identical.

- **Failed calls close their census call; a worker names where it landed (lane G).**
  - Merge: 6f98ff2f, branch `feat/spec-hook-failure`.
  - Changed:
    - Claude Code spec hooks register `PostToolUseFailure` (runs the post-call census) and
      `PermissionDenied` (closes the call); pi closes a call blocked or aborted before running;
    - a finished code-writing worker's completion ends with one line, "Spec: this worker's changes
      landed in §a, §b (+N more)", from its own changes only, and none when it changed nothing.
  - §: +§tools.spec/worker-landed; §tools.spec/census-note, §tools.spec/no-turn-end-check,
    §tools/spec reworded.
  - Numbers (fixture bench): Claude Code failed call then a foreign commit, 1 false note + 1 "No
    draft yet" → 0; pi blocked call 1 → 0; landed line 0 → 1 per code-writing worker, 0 when nothing
    changed (13/13 checks; 8 failed before). Exposure: 71 of 240 Claude Code sessions since 10-08
    had a failed Bash call.

- **The Agree step made real; agreed kept across a meaning change is noted (lane D).**
  - Merge: 2afd0aba ← `feat/spec-agree-step` @ 717dfad7.
  - Changed:
    - new draft command `agree NAME --id §x… --by WHO --verification TEXT [--at ISO] [--write]`:
      creates a missing record from the draft's prose heading, stamps `agreed {by, at}` and
      `authority: accepted`, records doc-only evidence for records with no code, and promotes those
      only when promote's plan is clean (else exit 1 `agree-not-promoted`, nothing written); records
      that map code are stamped only; a second run is a no-op;
    - with align and spec both on, the align call that sets status implementing carries the Agree
      step instruction; `spec-mode.md` gains a one-line pointer to `agree`;
    - `promote` notes `agreed-kept-on-change` (never a refusal) when an agreed record's prose changes
      a number or backticked token while `agreed` stays the same.
  - §: +§tools.spec/agree-command, +§tools.spec/align-agree; §tools.spec/agreed-promotion,
    §tools.spec/mode-reading, §site.docs/spec-mode, §chat.alignment/tool reworded; §tools/spec
    (child added). Base: the previous master tip 6f98ff2f (the first parent is the lane branch).
  - Numbers: agree path 6 → 3 steps (5 → 3 minimal); agreed-kept notes on a 60 → 64 change 0 → 1;
    `agreed` records on master 0 (review 2026-10-24: none means cut `agreed`).

- **Drafts left behind are reported, and only an approved list is pruned (lane E).**
  - Merge: 0134bf2c ← `feat/spec-draft-hygiene` @ 63c03607.
  - Changed:
    - new read-only `drafts [--days N] [--worktrees]`: each draft's age, one state (`landed`,
      `promoted`, `superseded`, `empty`, `old`, `active`, `unreadable`), reasons, a suggested action
      and a hash over `draft.json` and `spec/`; exit 1 when any draft is not `active`;
    - new `prune --approved FILE [--write]`: deletes only the drafts the file names (`NAME [hash]`);
      a missing name, a changed hash or a pending `.txn/` refuses the whole prune;
    - a promotion preview or write carries `staleDrafts` when other drafts are past the age limit;
      `DRAFTS.md` "Drafts left behind" and `PROMOTE.md` say what to do with it.
  - §: +§tools.spec/draft-hygiene; §tools/spec reworded. Base: the previous master tip 2afd0aba
    (the first parent is the lane branch).
  - Numbers: fixture checks 0/4 → 4/4; the main tree's 48 drafts in one read-only call (~21 s):
    promoted 24, superseded 20, landed 2, old 1, unreadable 1 (before: none reported); every Sova
    work tree (`--worktrees`, 255 drafts, 4 min 19 s): landed 18.

- **Ranked finishing census and the unread line (lane B2).**
  - Merge: 52afd0a8 ← `feat/spec-ranked-finish` @ cd8301e7, inside `feat/spec-unread-trim` (869f3141).
  - Changed:
    - `census --changed --related` ranks the foreign § a change touched by its changed lines (names,
      string and number literals from `git diff -U0`, added and removed) and adds `census.rank`,
      `census.readFirst` (≤ 5) and `census.named` (the rest, never dropped); a removed literal a §
      still states is `stale` and ranks that § first;
    - the census hook (pi and Claude Code) adds one line, "Unread § your change landed in: read
      first …; named …", at the first call after the session's last edit, leaving out the § already
      `read`, and says nothing again until an edit changes that set;
    - `spec-mode.md`: the finishing census rule becomes "read each § marked read first; the rest are
      named".
  - §: +§tools.spec/census-rank, +§tools.spec/unread-landed; §tools.spec/census-note,
    §tools.spec/mode-reading, §site.docs/spec-mode reworded; §tools/spec (two children added).
    Base: the previous master tip e4449e4a; computed together with the unread-line trim below.
  - Numbers: trial task (d), a rename: relevant § at ranks 1 and 3 of 25 (unranked before); the read
    first set is 5 § / 28.8 KB, down from 25 § / 116.3 KB. Probe (g), 12 → 16 MB: the § rank 1 of 7,
    flagged stale (before: listed 7th, not flagged). 0 touched § dropped in either.

- **A shorter unread line.**
  - Merge: 52afd0a8 ← `feat/spec-unread-trim`.
  - Changed: the unread line names at most 5 read-first § then "+N more: <the exact census
    command>", and that command lists the rest; `spec-mode.md` says so.
  - §: §tools.spec/unread-landed, §tools.spec/mode-reading reworded. Base: the previous master tip
    e4449e4a; computed together with lane B2 above.
  - Numbers: 25-§ fixture, line 432 → 290 characters; all 25 § still listed by the command.

### 2026-10-11

- **`where` also ranks claims by the words of a topic.**
  - Commit: 1ecd9cf9 (the promotion), branch `feat/spec-search`; master fast-forwarded to 8d26139c.
  - Changed:
    - `where` reads several unquoted words as one query, the same as those words quoted, and beside
      its name and path rows ranks claims and areas by field-weighted BM25 over the heading, the first
      sentence, the backticked names, the prose and the area's heading (`core/topic.mjs`; computed on
      each call, nothing stored); a single argument that is a file keeps the path reading;
    - topic rows are a section of their own: `type: "topic"` lines with `score` and `matched`,
      `counts.topic`, `topicTerms` and a `topicNotice`; name rows keep their top ten and topic rows
      fill only the places left free;
    - a token query with no name match but topic matches exits 0 (was 1);
    - a search bench (`tests/search/`): 52 dev queries from real asks, 48 held-out, a leak check and
      the CLI harness.
  - §: +§tools.spec/where-topic; §tools.spec/where-lookup, §tools/spec reworded. Base: 67d6803b, master
    before the fast-forward.
  - Numbers (search bench, `tests/search/experiments/REPORT.md` and `tests/search/results/REVIEW.md`):
    dev (52 queries) R@3 0% → 59.6%, MRR 0 → 0.532 against the a9b87037 baseline; held-out (48, run
    once at 0b43feb9) R@3 64.6%, MRR 0.552; 110 name and path lookups (80 tokens, 25 `code` paths, 5
    edge cases) identical to a9b87037 on rows, counts and exit, no JSON key lost. Agent A/B with the
    old mode text (GLM 5.3 medium, 24 questions × 2 reps, the same tools in both arms): no measurable
    difference, because agents rarely used it (`map` in every run, `where` nearly always with one
    word): correct 90 of 96 with the old search and 87 with topic search, about 55k tokens per run in both. Hence the mode text change below.

### 2026-10-12

- **Spec mode finds roots with a word search first (M2b).**
  - Commit: 6f33e2ac (the promotion), branch `feat/spec-where-first`; on master since 2026-10-12 11:52
    (fast-forward to a0c9da53).
  - Changed:
    - `mode/spec-mode.md` step 1: find roots with `where` and 3–5 of the task's words, never one, or
      a path or name; if no hit fits, try other words once, then `map` (also for a whole-area task);
      the tools line lists `where <path|name|topic words>` before `map`; the guide's word cap
      834 → 868;
    - the site docs (`modes/spec.md`) and `.sova/spec/USAGE.md` say the same.
  - §: §tools.spec/mode-reading reworded (it now requires §tools.spec/where-topic). Base: 8d26139c.
  - Numbers (agent arm, blind-graded, 36 questions × 2 reps, GLM 5.3 high and DeepSeek Flash 4.1 low,
    the same tools, only the mode text differing): median tokens per run −27% to −37% in all four sets
    (GLM 46.1k → 29.1k and 59.3k → 41.0k; DeepSeek 78.1k → 51.2k and 91.1k → 66.1k); correct 265 / 288
    against 270 / 288 for master's text; wrong answers 2 against 1. The misses cluster on questions
    worded unlike the spec, where a plausible wrong hit replaces the overview the area list gave. A
    titles-only area list (`map --titles`, read once per task beside `where`) was tried and dropped:
    −11 / 288 correct, 3 wrong (ad3a61e3, reverted in 9116abae).
- **The installed extension is the only way to run the spec tools.**
  - Commit: fb07ef5f, branch `feat/spec-single-source`; on master since 2026-10-12 15:18 (fast-forward
    to 41802297).
  - Changed:
    - bundled copies are no longer supported: agents run the tools only from the installed extension
      (`$core`), and a copy inside a project is that project's code, read and never run without asking;
      `README.md`, `docs/MODE.md` and the UPGRADING steps say so;
    - Sova removed its own copy, `.sova/spec/tools/` (it lagged `core/`), with its hash check in
      `.sova/spec/USAGE.md` and the playbook's T-VENDOR and CAN-1 rows.
  - §: none.
  - Upgrade: a project holding a copy of the tools deletes it and runs the installed extension.

### 2026-10-18

- **Whole-tree `census` leaves out what Git ignores (audit #2, P7).**
  - Commit: this entry's, branch `feat/spec-x-census`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - `census` without `--changed`, in a Git work tree, does not count a boundary file Git ignores
      (`git ls-files --others --ignored --exclude-standard --directory`) unless a record's `code` maps
      it; `census.ignored` counts what was left out, with a `census-ignored` note. A tracked file is
      always counted (even one an ignore pattern matches, even inside an ignored directory), and so is
      an untracked file Git does not ignore. Outside Git, when Git cannot answer, or under an
      enclosing repository that ignores the whole project, nothing is left out (`ignored: 0`). No
      project-specific list: the rule is Git's own;
    - `core/README.md` and `.sova/spec/USAGE.md` say so; `tests/census-ignored.test.mjs` is the fixture.
  - §: +§tools.spec/census-ignored (draft `census-ignored`, not yet promoted). Base: 9c3f949b.
  - Numbers: Sova's tree at 9c3f949b (clean, with `site/node_modules`, `site/dist`, `site/.astro`
    present): unclaimed 10,410 → 913, of them 9,497 ignored (9,352 `site/node_modules`, 140
    `site/dist`, 5 `site/.astro`); the 913 are exactly the tracked unclaimed files before (0 untracked
    unignored in that tree); claimed 2,193 and mapped-outside unchanged; ~215 ms either way. Fixture:
    1/5 tests pass on 9c3f949b, 5/5 after.

- **A declaration both sides changed merges block by block (audit #2, P8).**
  - Commit: on branch `feat/spec-x-merge`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - `merge-claims` no longer conflicts on every declaration both sides changed: it merges that
      declaration by blocks (a list item with its wrapped lines, a nested item, a table row, a line of
      a fenced block, a paragraph, a blank line), and conflicts only when both sides changed the same
      block, added blocks at the same place, or one added a block directly before one the other
      changed;
    - such a conflict leaves Git's markers around the whole blocks; before, a declaration changed on
      both sides in lines Git merges cleanly left a conflicted file with no markers at all.
  - §: §tools.spec/git-merge reworded (draft `claims-merge-blocks`, not promoted yet).
  - Numbers (merge replay: the 30 merges since 6f98ff2f whose sides both changed a claim file, 56
    files, each redone in a throwaway clone with each side's own `.gitattributes`; the 5 Claude Code
    sessions with a claims conflict are all among them): conflicted claim files 20 / 56 (11 merges)
    → 7 / 56 (4 merges), against 7 / 56 (5 merges) with Git's line merge alone; conflicts Git's line
    merge doesn't have 13 → 0; files merged cleanly that carry exactly both sides' changes (blank
    lines aside) 36 / 36 → 49 / 49 (Git alone 48 / 49: it drops two of theirs' lines in one). With the
    driver set for every file, 20 / 56 → 6 / 56 (3 merges), each both sides rewriting one bullet or
    paragraph. Tool tests 554 pass, 0 fail.

- **Each area says what it does not own (P4, Goal 3).**
  - Commit: on branch `feat/spec-x-notowned`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - a new optional record field, `notOwned: [§id]` on an area (H1): the claims elsewhere that own
      what a reader might expect the area to own; `[]` says it was looked at. The manifest stays
      relations only: the map prints each owner's own heading. `check` errors on a value that is not
      an array of § ids and warns on `not-owned-not-area`, `not-owned-inside` and a dangling owner;
    - `map` shows a `doesn't own` line under each area's what line (owner ids in the overview, so all
      areas keep fitting one text page; `title (§id)` in `map '§area'`), counts `doesn't own: written
      for k of n area(s)`, and prints `(not written)` for an area without the field once any area in
      view has it; with none, one line says so and nothing else changes;
    - a `notOwned`-only change lands on `--doc-only` evidence like `embeds` and `core`
      (`FIELD_KEYS`), with the same agreed-record and bundling refusals;
    - Sova's spec: all 87 areas carry the field (253 owners), each owner a § the area requires or
      names, whose own code lies outside the area's code list (250 of 253; the other 3 are design
      docs with no code).
  - §: §tools.spec/record-fields, §tools.spec/spec-map, §tools.spec/field-promotion reworded; the
    87 area records gain `notOwned`. Base: 9c3f949b.
  - Numbers: the result is exposure. Areas whose map line says what they don't own 0/87 → 87/87
    (L0, `map` text on master 9c3f949b vs this branch). Question arm (all 87 areas × 2 reps,
    claude-opus-5-5 medium, blind grader on a source-only 9c3f949b), BEFORE / map-only b84d34b9 /
    read-toc c7d9aabe: runs that saw the owners 0 / 2 / 174 of 174; answers citing a listed owner
    149 / 151 / 174. Correctness did not move beyond grader noise: correct (≥1 not-own statement, 0
    wrong) 135 / 132 / 139 of 174 and areas with both reps correct 58 / 59 / 64 of 87, where a
    reordered regrade agreed with the first grading on 45 of 60 verdicts (75%) and shifted the
    correct count by 3-5 of 20 per arm, more than the +4 of 174. 3 of
    c7d9aabe's 41 wrong statements come from a listed owner; 15 areas carry the same wrong statement
    in every arm, from spec prose that contradicts code.
  - Page fit: `map --json` was already 32,374 of its 32,768-byte page on master. With owner ids in
    each overview JSON line it paged (71 of 97 lines on page 1, then a cursor); the overview JSON now
    leaves them out, keeping the count and a `not-owned-per-area` note pointing at `map '§ns/area'`:
    32,497 B, one page. The text map is 29,808 B, one page, 87/87 lines.
    - `read` and `toc` of an area's H1 show the same line, with each owner's title, so it sits where
      agents land (where → read → toc; measure-agent found `map` in 0/174 question-arm runs): one
      line, median 166 B, max 252 B on Sova's spec; an H2 never shows its area's.

- **An agreed stamp says where the go-ahead was given (P2).**
  - Commit: branch `feat/spec-x-agree`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - `agree` stamps `agreed: {by, at, source}`: `source` is `--source <ref>`, else the environment variable
      `SPEC_AGREE_SOURCE`; with neither it refuses (`agree-unsourced`, exit 1) and stamps nothing. A kept
      stamp needs the same `by` and `source`. The text output names the source;
    - `agreed` may carry `source` (an opaque reference, 1-200 characters on one line); promotion refuses a
      new or replaced `agreed` without one (`agreed-unsourced`). An `agreed` current already has, kept,
      needs none;
    - pi side: `mode/spec-agree.ts`. While spec is on, a session that is not a worker sets
      `SPEC_AGREE_SOURCE=pi-session:<session id>#<latest user entry id>` before each tool call, and the
      subagents spawn path passes it to spec-on workers, which relay it and never derive one from their own
      messages;
    - `mode/spec-mode.md`: the agree sentence names the source and says not to stamp without one; the
      guide's word cap goes from 868 to 884. Also updated: `DRAFTS.md`, `PROMOTE.md`, `README.md`, `docs/MODE.md` and the lane-D bench.
  - §: §tools.spec/agree-command, §tools.spec/agreed-promotion reworded; +§tools.spec/agree-source-relay.
    Base: 9c3f949b.
  - Numbers (L0, `.spec-exp/l0.mjs`, 7 fixed fixtures, no model): stamps written by `agree` or landed by
    `promote` that carry a source: 0 / 4 on master 9c3f949b, 4 / 4 after. Unsourced stamps written: 4
    → 0 (the unsourced `agree` and the hand stamp are now refused). A legacy unsourced `agreed` kept on a
    reword still promotes. The L2 agent arm (agree before first code edit, traceable share) is pending.
- **Spec mode agrees at the claim step, before the first code edit (P2, iteration 2).**
  - Commit: 25a98ee7, branch `feat/spec-x-agree`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed: `mode/spec-mode.md` step 4 adds "When the task's go-ahead already agrees to it, run `agree`
    on it then, before that edit, not at the end."; the worker brief carries it (3 sentences of that rule);
    the guide's word cap goes from 884 to 906.
  - §: §tools.spec/mode-reading reworded. Base: 5a0b41c9.
  - Numbers (L2, measure-agent, claude-opus-5-5 medium, 7 tasks × 2 reps, parent-only, outcome grading
    pending): agree before first code edit 0/12 (5a0b41c9) → 4/12 (95% CI 10-65%; 4 more within 2-3 calls
    after it); runs with any `agree --write` 7 → 11 of 14; stamps sourced and resolved to a typed turn
    15/15 → 17/17; upkeep 24.6% → 25.1%. The L2 AFTER for the first entry (5a0b41c9 vs master): sourced
    0/4 → 15/15, agree before code 0/13 → 0/12, upkeep 25.1% → 24.6%.
  - Upgrade: a project that points its agents at `mode/spec-mode.md` gets the new step 4 sentence.

- **The unread line asks for the § the change's lines name, not every § a broad file maps (audit #2 P1).**
  - Commits: f8385574, cc421ef7, 184082c0, 1fcd0871, 9ec90f28 (lane tip), branch `feat/spec-x-unread`;
    landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - `census --changed --related` divides each touched §'s score by its `fanIn` (of its changed files,
      the fewest foreign touched § any one lands in) and ranks by that `relevance`; rank rows and
      foreign `touched` entries carry `fanIn` and `relevance` (score ÷ fanIn ÷ ln(passages + 1), so it
      means the same in any spec size); `readFirst` holds up to 10 at relevance ≥ 0.036 or with a stale
      literal (was: the first 5 with a score or a stale literal, stale first);
    - the hook's line follows it and no longer counts the rest: "read first …; lower-ranked:
      <command>", and "none read first; lower-ranked: <command>" when none qualifies (was "+N more:
      <command>" / "N unread: <command>"), so it asks for the § it names and no others;
    - `README.md`, `core/README.md`, `docs/MODE.md` and the site page say the same. The mode text is
      unchanged.
  - §: §tools.spec/census-rank and §tools.spec/unread-landed reworded (draft `unread-short`). Base: 9c3f949b.
  - Numbers (L1 history replay of the audit's 99 worker sessions, 93 replayed; 62 Claude sessions labelled by
    Opus for which landed § mattered, labels fixed before any rule was compared): § the line asks for, median
    5 → 6.5, at most 10 (it no longer adds "+N more", median 74); mattered § among them 56/148 = 38% →
    84/148 = 57% (held-out 17/35 → 25/35); precision flat at 23%; lines with nothing read first 7 → 10 of 69. `EVOLUTION.md` (the unread line) has the iterations.

- **Spec mode names `notOwned`-only among the doc-only cases (integration fix of `feat/spec-x-notowned`).**
  - Commit: on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0). Base: the merge of the five lane tips.
  - Changed: the notowned lane added `notOwned` to the draft tool's doc-only field keys but not to the
    guide, so `mode/index.test.ts` ("the guide's doc-only cases are the draft tool's") failed on the lane
    tip. `mode/spec-mode.md` now says `` `embeds`/`about`/`core`/`notOwned`-only changes `` (one token,
    word count unchanged at 899 of the 906 cap); the test's rule pattern accepts a mixed-case field name;
    `tests/fixtures/flag-off-master.json` is regenerated (the only difference is that token);
    `pi-config/README.md`'s spec row says the same.
  - §: §tools.spec/mode-reading reworded (draft `notowned-mode`, not promoted yet). Draft `agree-source`
    rewords the same § in another paragraph: whichever promotes second takes the other's text first.
  - Upgrade: a project that points its agents at `mode/spec-mode.md` gets the sentence with this upgrade.

- **A spawn no longer fails when the host's session manager has no branch (integration fix of `feat/spec-x-agree`).**
  - Commit: on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed: `mode/spec-agree.ts`'s `goAheadRef` called `getBranch()` and `getSessionId()` unguarded, so
    `agent_spawn` with spec on threw `session.getBranch is not a function` through a session manager
    without them; two `subagents/tests/run.mjs` tests failed on the lane tip (466/468, master 468/468).
    It now reads them as the rest of `subagents/index.ts` does (`getBranch?.()`), and gives no
    reference when either is missing, so `agree` in that worker is refused (`agree-unsourced`), as
    §tools.spec/agree-source-relay says of a worker given none. `spec-agree.test.ts` pins it.
  - §: none (the draft `agree-source` already covers it).

### 2026-10-19

- **`agree` takes the runtime's reference, and only a reference (fix of the relay defect found in phase 2 of `feat/spec-x-agree`).**
  - Commit: on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed: in phase 2, relay workers held the right go-ahead reference in `SPEC_AGREE_SOURCE` but ran
    `agree --source "<a description>"`, and `agree` took it: 4 of 42 stamps did not trace to a typed user
    turn (2 of 3 relay runs). The mode text offered `--source <ref>` first, and the tool accepted any
    string. Now:
    - while `SPEC_AGREE_SOURCE` is set it is the source; a `--source` that differs is refused
      (`agree-source-mismatch`, exit 1, naming the reference and saying to omit `--source`);
    - a source from either place is a reference, never a description: `scheme:locator` with no spaces
      (`pi-session:<session id>#<entry id>` needs both ids; a URL; `chat:c1#m3`), else
      `agree-source-not-reference`, exit 1; both refusals write nothing;
    - promotion refuses a new or replaced hand-written `agreed` whose `source` is a description
      (`agreed-unsourced`), as it already did one with none;
    - `mode/spec-mode.md`: `` (`$SPEC_AGREE_SOURCE` if set, no `--source`; else `--source <ref>`, never a
      description; else report it ready, never stamp) `` (906 words, the cap); `mode/index.test.ts`'s pin
      and the review-smoke fixture follow; the worker brief quotes no agree source text and is unchanged.
    - DRAFTS.md (two refusal rows), PROMOTE.md, README.md and docs/MODE.md say the same.
  - §: none promoted. Draft `agree-source` rewords §tools.spec/agree-command, §tools.spec/agreed-promotion
    and §tools.spec/agree-source-relay (all already in that draft).
  - Numbers: L0, `tests/agree-command.test.mjs`: 4 new cases fail at 196989b0 (a different `--source`
    with the variable set; descriptions in `--source`; a description in the variable; a hand stamp with a
    description at promotion) and pass after; the accepted cases (variable alone or repeated; a reference
    with no variable) pass on both. Not re-measured on the L2 relay arm.
  - Upgrade: see UPGRADING step 10, "`agree` takes a reference".

- **Tidy-ups after the integration (replay scenario h, stale `agreed` text, the map's placeholder).**
  - Commits: e553d239 and the next commit, on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - replay scenario h's hand stamp carries a reference `source` when the tool's `agree` usage says
      `[--source REF]`, so `h.target.agreed-promoted` covers an agreed, unbuilt record landing again
      (`run.mjs --only h`, master 9c3f949b vs this tree: 1 → 0 before, 1 → 1 after);
    - `agreed: {by, at}` now reads `{by, at, source}` in PROMOTE.md, the draft tool's comment and
      `tests/agreed.test.mjs`; UPGRADING step 3's field table gains `notOwned` and the source;
    - `map`'s help, its `not-owned-per-area` note and core/README write the area argument as
      `'<area §id>'`, a placeholder that can't be read as a spec id (was `§ns/name`, `§ns/area`).
  - §: none promoted. Draft `agree-source` adds `notOwned` to §tools/spec's field list; draft `map-trim`
    quotes the note's new text in §tools.spec/spec-map.

- **`map --json` has room under its one-page cap again.**
  - Commit: on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed: the overview's JSON was 32,497 B of the 32,768 B page on Sova's spec (271 B to spare), so the
    next area or a longer lede would have pushed it to a second page. Its area lines now leave out what is
    derivable or default, and every `labels` count in `map` is flat:
    - `labels` is `{<label value>: n, …}`, authority values then evidence values (they share no name), with
      `unlabelled` only when non-zero (was `{authority: {…}, evidence: {…}, unlabelled: n}`), in the area
      lines, `counts.labels` and the one-area view's counts;
    - an area line has no `namespace` (its id names it; `counts.namespaces` keeps the totals), and
      `whatSource` only when it is not `prose`.
    The text output is byte-identical (29,808 B before and after); the `not-owned-per-area` count and note stay.
  - §: none promoted. Draft `map-trim` rewords §tools.spec/spec-map.
  - Numbers: `map --json --root .` on this branch's spec (87 areas, 1,031 claims): 32,497 B → 25,449 B
    (−7,048 B, −21.7%; headroom 0.8% → 22.3% of 32,768 B). Per field, dropping `namespace` saved about
    1.6 KB, `whatSource: "prose"` 1.7 KB, flat labels with no zero `unlabelled` the rest.
  - Upgrade: see UPGRADING step 10, "`map --json` area lines".

- **A pi-session go-ahead must be a real user message, and only the spawn path makes a worker (review blockers B1, B2 of the agree fix).**
  - Commit: on branch `feat/spec-x-integration`; landed on master at a82af2c8 (fast-forward, base f14dbab0).
  - Changed:
    - B1: `mode/spec-agree.ts` took whatever `SPEC_AGREE_SOURCE` held at module load as a reference it was
      given. The session writes that variable itself before each tool call, and pi re-runs extension modules
      on `/reload` in the same process, so after a reload a top-level session stamped every later `agree`, and
      every worker it spawned, with its old message. The spawn path now also sets `SPEC_AGREE_GIVEN` (the
      reference, or empty for none), which no session writes for itself, and only that makes a process a worker.
    - B2: `agree` checked a reference's shape only. A `pi-session:<session id>#<entry id>` source must now
      resolve: a session file under `$PI_CODING_AGENT_DIR/sessions` (else `~/.pi/agent/sessions`) named
      `…_<session id>.jsonl` or carrying the id in its header, holding that entry as a `message` by the `user`;
      else `agree-source-unresolved` (exit 1), and `agreed-source-unresolved` at the promotion of a
      hand-written stamp. Other schemes stay form-checked, for projects whose go-ahead lives outside pi. A
      worker given no reference (`SPEC_AGREE_GIVEN` empty) refuses any `--source` (`agree-source-not-given`).
    - DRAFTS.md (two refusal rows), PROMOTE.md, README.md and docs/MODE.md say the same. The mode text is unchanged.
  - §: §tools.spec/agree-command, §tools.spec/agreed-promotion and §tools.spec/agree-source-relay reworded (draft `agree-resolve`).
  - Numbers: L0. `mode/spec-agree.test.ts`: 2 new tests fail at 7a5c32d8 (after a cache-busted re-import with
    `SPEC_AGREE_SOURCE=pi-session:s-1#u1` and no `SPEC_AGREE_GIVEN`, `setAgreeSource` over [u1, u2] gave u1, now u2;
    the spawn env helper). `tests/agree-command.test.mjs`: 4 new tests fail at 7a5c32d8 (unresolved
    pi-session refs from `--source` and the variable, among them `pi-session:nope#nope`; resolution by file
    name, header and `PI_CODING_AGENT_DIR`; the worker marker; promotion of an unresolved hand stamp).
    The existing stamps' source on this branch resolves to a user message.
  - Upgrade: see UPGRADING step 10, "`agree` resolves pi-session references".

### 2026-10-22

- **Docs land with the code they describe, with no separate permission.**
  - Commit: on branch `feat/spec-lands-with-code` (folds in the unlanded `feat/promote-before-landing`,
    d202e854); not on master yet: the merge round folds it in.
  - Why: since 42c63467 nobody made a branch's drafts official at landing. Sessions were told their
    go-ahead didn't cover committing and to promote on the default branch after landing; the merge round
    promoted none and removed the worktree, so about 1 in 4 landings since 2026-10-08 left docs
    unpromoted, and sessions asked the user for a second, docs-only merge.
  - Changed:
    - `mode/spec-mode.md`: "A branch isn't done or ready to land until its drafts are promoted on it,
      by you, after its checks pass; nothing at landing promotes for you." The go-ahead paragraph: "A
      go-ahead to build or merge covers committing them with the code, never asked separately; told
      not to commit, leave evidence pending". It names no project's merge process (constraint 1);
      word cap 906 → 944 (942 words). The worker note: the parent promotes on its own branch; a
      worker promotes, commits or records `--commit` evidence only when its brief says to, and then
      only on its brief's branch, never by landing on the default branch;
    - `PROMOTE.md`: the go-ahead covers committing the docs; promote on your own branch before you call
      it ready; a draft whose branch landed without it is promoted on a fresh branch, never on the
      default branch itself; drafts are deleted with `prune --official` or an approved list;
    - `sova-spec-draft.mjs prune --official [--from DIR]`: deletes only drafts the tool confirms are
      already official (own drafts read `promoted`; with `--from`, copies kept outside the project read
      against the current spec alone, every changed record already current); keeps and lists the rest.
      The `git-requires-commit` refusal no longer says "without permission to commit";
    - `worktrees/spec.ts`: a merge into the default branch with the worktree's own drafts unpromoted
      says they didn't land with the code and stay in the worktree's drafts folder until promoted on a
      fresh branch, never on it directly (was "so promote them now"); into another branch, promote
      them on it before it lands;
    - the merge round (Sova's playbook, `round.mjs`): `ask` names drafts not confirmed promoted; a
      `READY` with them left, or a `check` that finds them (`docs not promoted: …`, a need), is handed
      back to the owner with the text to send; a merge of master that conflicts in the spec
      (`claims/*.md`, or a manifest `merge-manifest` refuses) is aborted and handed back to re-promote
      on top of master (was "resolve, commit, then check"); `landed` keeps a copy of drafts not
      confirmed promoted under `<state root>/playbooks/merge-round/drafts/<head>/`, withholds the clean
      up if the copy fails, and prunes earlier copies the draft tool confirms official. The captain
      never promotes; a branch whose owner is gone stays the user's call;
    - GOALS.md gains the rule "Docs land with their code" and a goal-4 measure; the site page says the same.
    - review B1 (c0639814): `drafts` rows list `promotedConflict` (ids the draft promoted before that current
      now says differently; state unchanged). The merge round's hold-back counts them as not promoted, so a
      branch that took master's spec in a conflict without promoting again is handed back, and
      `prune --official` keeps such a draft. §chat.merge-round/driver, §tools.spec/draft-hygiene (draft
      `b1-promoted-conflict`, f8a6f806).
    - A/B B7 (e96c8470): `mode/spec-mode.md` "Before finishing" adds "A draft whose branch already landed is
      promoted on a fresh branch from the default branch, never on the default branch itself." (it was only
      in PROMOTE.md; 1 of 8 runs promoted on master). Word cap 944 → 966 (964 words). §tools.spec/mode-reading
      (draft `landed-draft-fresh-branch`).
  - §: §tools.spec/mode-reading, §tools.spec/no-turn-end-check, §tools.spec/draft-hygiene, §tools/spec,
    §chat.merge-round/round, §chat.merge-round/driver, §chat.worktrees/merge-card,
    §chat.mode-menu/workers reworded (draft `spec-lands-with-code`, promoted on the branch at 005f437f;
    `foreign --base 11459693 --head 005f437f`). Base: 2aa27857.
  - Goal 4 (code and spec agree after building), measured L0: the merge round's tests on master's
    `round.mjs` with this branch's tests: 6 of 38 fail (the hand-back of a READY with drafts left, the
    check need, the spec-conflict hand-back for claims and for a refused manifest, the kept-copy prune,
    the notice wording); 38/38 on this branch. `tests/draft-hygiene.test.mjs`: 3 new tests (the prune
    mode). Constraint 5 (light): the mode text grows 37 words.
  - Upgrade: see UPGRADING step 11.

### 2026-10-26

- **Each area's records may live beside its claim file; every tool reads both layouts** (al_6, landing 1:
  the tools; the conversion of Sova's own spec is a later landing).
  - Commit: on branch `feat/spec-store`; not on master yet.
  - Why: one 787 KB `manifest.json` holds all 1,165 records, so 304 of 678 merges since 2026-09-23 changed
    it on both sides; a merge driver, about 100 re-apply commits and 4 take-master's-whole-spec merges
    followed. With a record list per area, the same replay puts both-sides changes at 98 of 678 (14%) and
    Git conflicts at 30 (from 118). This landing ships the tools only: Sova's spec stays in format 1.
  - Changed:
    - format version 2: `manifest.json` keeps every setting (`grammar`, `boundary`, `_`, …) and
      `"claims": "records live beside each claim file, in claims/**/*.json"` (a string, so an older
      branch's `merge-manifest` driver refuses it and Git reports a conflict instead of merging a format 2
      master quietly); records move to `claims/<path>.json` beside `<path>.md`, placed by id, sorted,
      2-space JSON. Format 1 is unchanged and stays the default (`new` on a project with no spec still
      starts format 1);
    - `core/layout.mjs` (+ `layout.d.mts`) is the one reader and writer of records in both layouts; the
      core, the draft tool, review, assessment, Sova's spec lookup, draft writer and conversation drafts,
      the merge round, the release check (`docs-drift.mjs`) and the simulation's look-up probe go through
      it or through the new read-only `sova-spec.mjs records [--at REV] [--id §x]… --json`; a guard test
      (`tests/layout-guard.test.mjs`, `server/spec-layout-boundary.test.ts`) fails new code that reads the
      records file directly, against an allowlist that only shrinks;
    - a spec holding records both ways is refused by every command (`layout-mixed`, exit 2) with the one
      command that finishes it (`merge-manifest --write` during a merge, else `migrate --write`); new
      format 2 check findings `record-misfiled`, `record-duplicate`, `records-orphaned`,
      `records-unreadable`;
    - `sova-spec-draft.mjs migrate [--reverse] [--drafts | --draft NAME] [--write]`: previews, converts
      under the drafts lock as one journalled write, and refuses unless ids, records, settings and the
      core's check read back the same (it undoes a write that doesn't); drafts keep their old files in
      `.layout-backup/` and `--reverse` restores them while their records match;
    - `merge-manifest`: as a driver, sides in different layouts exit 1 (`layout-mismatch`) and write
      nothing; in index mode a format 2 side, a conflicted record file, or a mixed tree during a merge is
      merged per record from the merge's commits and written in the default branch tip's layout;
    - a spec conflict in a format 2 spec recovers per area (take master's copy of only the clashing areas,
      claim file and record file together, and promote again only those areas), in the draft tool's
      refusals, the census note, the merge round's hand-back and PROMOTE.md; format 1 keeps the whole-spec
      recovery word for word;
    - the census note asks the core whether the spec is mixed each time HEAD moves (once per HEAD); the
      merge round merges master with `--no-commit`, finishes a mixed result with `merge-manifest --write`
      before the merge commit, stages the record files merge-manifest wrote, and aborts the merge (the
      worktree as it was) when the records don't read or the tool gives no answer;
    - `.sova/spec/.gitignore` admits `claims/**/*.json`.
  - §: + §tools.spec/record-layout; §tools.spec/git-merge, §tools.spec/conflict-recovery,
    §tools.spec/census-note, §chat.merge-round/driver reworded, §tools/spec (its new child) (drafts
    `spec-store`, `spec-store-2`, promoted on the branch at 8729de33 (9eca2773 before the history rewrite), and `spec-store-3` at
    1f530638 (ede39a14 before the history rewrite); `foreign --base f16b237e --head 1f530638` gives the same list).
  - Numbers: every read command (check, map, map app, graph, where by words and by path, toc out/in/down,
    read, read --whole, scope, impact, impact --near, packet, census, foreign) gives byte-identical JSON on
    Sova's spec at f16b237e (9b7297f8 before the history rewrite) in format 1 and converted to format 2 at the same path (17 of 17); `migrate`
    converts it into 101 record files (1,167 records) with every identity check passing, and back.
    Median latency over 15 runs, old core on format 1 → new core on format 1 → new core on format 2:
    check 125 → 132 → 138 ms, map 175 → 180 → 177, where (3 words) 465 → 452 → 474, read 78 → 79 → 86,
    census 131 → 127 → 137. Merge-collision numbers after the conversion: at 1 and 2 weeks after landing 2.
  - Upgrade: see UPGRADING step 12.

- **The mode text splits: finding your way for everyone, the writing steps when behavior changes.**
  - Commit: on branch `feat/spec-slim` (alignment al_3); not on master yet. Round 3 passed its
    pre-registered rule (KEEP), the condition for landing.
  - Why: in round 2 of the context test (spec-ctx-2026-10-25, 12 real requests), briefs with the spec
    found 60% of the facts that mattered against 67% without it. They spent 26 items on documentation
    process against 9, and 52 items named no file against 15. But that round changed the content and
    the instructions together. About two thirds of the 964-word text rode every turn but mattered only
    once an agent changed behavior.
  - Changed:
    - `mode/spec-mode.md` is now the short finding-your-way part: search, read, verify in the code,
      cite files, report the product. It also says where the writing procedure is. 964 → 306 words,
      cap 966 → 320.
    - New `spec/WRITING.md` holds the writing procedure (drafts, agree, evidence, promotion, machine
      inspection and a `## Workers` section). Its sentences are today's, word for word, so the meaning
      is the same. 976 words, cap 990.
    - The procedure reaches a session once per chat, as text appended to a tool result. It comes with
      the session's first `[spec census]` note of any kind or, with align on, the go-ahead's result,
      unless the agent read it first. A compaction re-arms it; a reopened session restores it from its
      history. It never enters the prompt, so a Claude Code chat doesn't restart for it.
    - A worker's hand-over (`spec-worker.ts`) leads with its Workers section.
    - The fallback worker brief is generated from both parts and keeps every rule it carried, plus the
      finding-your-way steps and the Workers paragraph. Its commands gain `where` and `map`.
    - `SPEC_WORKER_NOTE` is unchanged, and a test pins it to the Workers paragraph.
    - The replay agent arm copies `WRITING.md` into its work directory.
    - A codemode script's call that hands the procedure over passes it whole to the script's result, the
      one the model reads (`mode/tests/codemode-handover.mjs`).
  - §: +§tools.spec/writing-on-demand, §tools.spec/mode-reading, §tools.spec/census-note,
    §tools.spec/align-agree, §chat.mode-menu/workers, §site.docs/spec-mode, §tools.spec/context-packets,
    §tools.spec/agree-source-relay, §tools/spec, §chat.alignment/tool, §chat.mode-menu/codemode (draft
    `spec-slim-guide`, promoted on the branch at 83b3ef82 (526e0a07 before the history rewrite); `foreign --base f16b237e
    --head 83b3ef82`, after merging al_6 landing 1 `foreign --base 27019745 --head c0a7dfd3` (ca8ab14e,
    814d49a8 before the history rewrite), and after merging landing 2 `foreign --base c0d556a4 --head 0985bc61` give the
    same list). Base: c0d556a4 (was f16b237e, then 27019745).
  - Numbers: round 3 of the context test (pre-registered, PREREG-ctx3 sha256 a67ad622…fbca; report
    sha256 0eaa5cfd…9ffb). Three arms on the same 12 real requests × 2: A no spec, B today's text
    (f16b237e; 9b7297f8 before the history rewrite), C the short part (brief runs at 18f97803, edit check at 5a776cbe;
    328788c3 / 07265a27 before the history rewrite); graded item by item
    with the arms pooled. Verdict under its rule §7.2: **KEEP** (not worse than B).
    - Recall A / B / C: 60.6 / 55.2 / 56.6. C − B +1.5 [−4.1, +7.2]; B − A −5.4 [−9.0, −1.3];
      C − A −3.9 [−9.3, +0.9].
    - Wrong items per brief, C − B: −0.04 [−0.38, +0.25]. Misled 0 / 0, reinvented 0 / 0.
    - Process items per brief B 1.79 → C 1.58 (A 1.00); items naming no file B 3.50 → C 2.71 (A 0.79).
    - Tokens per brief (geometric mean) B 204k → C 189k.
    - Edit check (t02 t03 t04 t05 t08 t09, real builds): claim before the first code edit B 5/6,
      C 5/6. In 5 of 6 C builds the agent read `WRITING.md` itself before any code edit; in t02 the
      procedure arrived once with the first census note (the safety net, counted a miss), and that
      agent called its change a defect fix with no claim, as B's t02 agent did. A draft with no error
      finding: 5/6 in both arms (`check` exit 0: 0/6 in both, since it exits 1 on any note).
    - Blinding: tell check 40%, grader arm guesses 35%, double-grade κ 0.87.
    - Constraint 5 (light): 964 → 306 words ride every turn; the 976-word procedure is sent once per
      chat. The verdict holds for spec-mode.md sha256 bd4831dc… and WRITING.md 95381eb5… only: a
      change to either needs a new measured run.
    - WRITING.md: measured text 95381eb5…; changed one sentence for the record layout at 25ac47f4 ("A
      `manifest.json` conflict" → "A spec conflict in a Git merge", both "follow the census note";
      now c8f4b273…). round 3's measures don't read that sentence; spec-mode.md is unchanged.
  - Upgrade: see UPGRADING step 15.
- **One rule says whether a draft is official, and Sova and the merge round both call it.**
  - Commit: on branch `feat/landing-dependable`; not on master yet: the merge round folds it in.
  - Why: Sova's readiness called a draft promoted when any promotion wrote its files after its last edit
    (so a catch-up merge that took master's spec read the same as a reword), while `drafts` marked an id in
    conflict whenever any file it sits in had a file-level conflict, so the merge round handed back
    branches whose drafts were official (steer-keys, flow-legibility, owner-page-sova).
  - Changed:
    - `core/official.mjs` (new, Node builtins and `sova-spec.mjs`'s `declarationSpans` only; types in
      `official.d.mts`): `draftOfficial(specDir, draftDir, draftsDir)` compares per claim (a record, a
      declaration's prose, the non-blank lines outside every declaration): official when current says what
      the draft says or what a promotion recorded in the tree wrote, other than what the draft started from,
      or, for prose, its blocks carry the draft's change (as `merge-claims` leaves a claim both sides
      changed). `blocksOf` moved here from `sova-spec-draft.mjs`, which imports it.
    - `promote --write`: each receipt also records `claims` (`{unit: [said, wrote]}`); older receipts count
      what their draft says now, for the ids they name.
    - `drafts`: an id current says differently counts current when the rule calls it official;
      `promotedConflict` keeps only the ones it doesn't. Output shape unchanged.
    - `prune --official --from DIR` reads each copy with the rule (no temp copy of the spec, no `status`);
      `deleted`/`wouldDelete` entries from `--from` no longer carry `draftSha256`.
    - The merge round: `go <branch> [without-specs]` records the user's word as a go-ahead; `landed` tidies
      official drafts out of a worktree whose check passed, after copying them to `tidied/<head>/`.
  - §: §tools.spec/draft-official (+), §tools.spec/draft-hygiene, §chat.worktrees/readiness,
    §chat.worktrees/ready-to-land, §chat.merge-round/round, §chat.merge-round/driver,
    §chat.schedules/merge-ready (draft `landing-dependable`).
  - Goal 4 (code and spec agree after building), measured on the live worktrees: `drafts` on
    `sova-project-page-copies` read 44 ids in `promotedConflict` across 4 drafts (each record and prose
    equal to current, checked by hand on §app.merge-queue/card); with the rule, 0. On `sova-spec-sidebar-scroll`
    (master's spec taken in a catch-up merge, never promoted again) both readings keep its 2 drafts unofficial
    on §app.session-list/content-rules and /search. 62 drafts across Sova's worktrees: about 70 ms each.
  - Upgrade: see UPGRADING step 13.

- **One verdict: `drafts` reports the rule's `official`, and every reader holds on it.**
  - Commit: on branch `feat/landing-dependable`; not on master yet: the merge round folds it in.
  - Why: `drafts` turned the rule into per-id lists and dropped a claim outside any § (a manifest key,
    a claim file's lines outside its declarations), so a draft the rule called not official read with
    nothing pending, and the merge round's check passed what Sova's readiness held (review F1).
  - Changed:
    - `drafts`: each row carries `official` (false for an unreadable draft); its ids sort by the verdict, and
      one made unofficial only outside any § reads `active` with a reason. The default-branch shortcut that
      counted an id current when it was byte-equal on the default branch is gone.
    - `prune --official` reads each folder by the rule directly, in the project as with `--from`: one loop,
      `kept` states `pending`, `empty` or `unreadable`, and no `draftSha256`.
  - §: §tools.spec/draft-official, §tools.spec/draft-hygiene (draft `landing-dependable-2`).
  - Goal 4 (code and spec agree after building): `tests/draft-official.test.mjs` "one verdict" (a draft
    changing only a manifest key, current holding a third value) failed before (`drafts` gave no verdict,
    `pending: []`) and passes after. Tool tests 587 pass, 0 fail.
  - Upgrade: see UPGRADING step 13.

- **Sova's spec keeps each area's records beside its claim file; new specs start that way** (al_6, landing 2:
  the conversion).
  - Commit: on branch `feat/spec-convert`; not on master yet. The conversion is one commit of its own:
    first 516ca52b (`.sova/spec/manifest.json`, 101 new `.sova/spec/claims/**/*.json`, `.gitattributes`).
    Master then moved seven times; each merge of master (2bf59cab, 012d7940, 8d463940, 8d463e94, c4def502, 42fb09cc, then b51a7d22) finished the spec with
    `merge-manifest --write`, which writes the default branch's layout (format 1, with every record master
    had changed: 36, 1, 1, 9, 15, 6, then 77), and each was followed by a fresh conversion; the last, e5b1b647,
    converts the merged spec again: plain `migrate --write` output, `manifest.json` and 102 record files,
    nothing else. e5b1b647 is the conversion that lands.
  - Why: landing 1 shipped the tools with Sova's spec still in format 1; this converts it, so two branches
    meet in one record file only when they change the same area.
  - Changed:
    - Sova's spec is format 2 (`migrate --write`): 1,187 records leave `manifest.json` for 102 record files
      beside their claim files; `manifest.json` keeps the settings and the `claims` string;
    - `.gitattributes` drops `.sova/spec/manifest.json merge=sova-spec-manifest` (kept:
      `merge=sova-spec-claims` for `claims/**/*.md`); `manifest.json` and the record files merge with Git's
      line merge. The protection against an older branch's driver stays: its own `.gitattributes` still
      routes `manifest.json` to `merge-manifest`, which refuses format 2's string `claims`, so its merge of
      master stops with a conflict that `merge-manifest --write` finishes, never a quiet merge;
    - `sova-spec-draft.mjs new` in a project with no spec starts format 2 (`{"formatVersion": 2, "claims":
      "records live beside each claim file, in claims/**/*.json"}`), and its first promotion writes format 2;
      an existing spec keeps its format until someone runs `migrate`;
    - `tests/bench/merge-collisions.mjs`: replays a repository's merges (`--since DATE|REV`) and counts, per
      layout period, both-sides changes and Git line-merge conflicts on the record files as they were and
      re-laid one file per area, the same record changed two ways, merges that took one side's whole spec
      (or one area's pair), and re-apply commits per week; it reads history through `layout.mjs`, so it
      spans the cutover;
    - tests that read the real spec's records from `manifest.json` read them through `records` or
      `layout.mjs` (`toc`, `packet-acceptance`, `layout`); `worktrees/spec.test.ts` gains two landings
      across the cutover with nothing to report;
    - docs: `.sova/spec/README.md`, `USAGE.md`, `DRAFTS.md`, `core/README.md`, `spec/README.md`, `MODE.md`,
      the site page.
  - §: §tools.spec/record-layout, §tools.spec/git-merge (both agreed again under the al_6 go-ahead),
    §app.requirements/drafts-with-provenance reworded; §app.requirements/decisions,
    §app.requirements/conversation-drafts, §tools.spec/record-fields: "manifest record" becomes "record"
    (draft `spec-convert`, promoted on the branch at 8c5a9359; `foreign --base 24973451 --head 8c5a9359`
    gives the same list; `foreign` over either conversion alone, 27019745..516ca52b or b51a7d22..e5b1b647,
    gives none).
  - Numbers: the identity check at e5b1b647 against its parent, the merge: `records` equal (1,187),
    settings equal but `formatVersion`; `check`, `graph`, `map`, `census`, `where`, `toc`, `read`, `impact`,
    `scope` and `packet` JSON byte-identical before and after; `foreign --base b51a7d22 --head e5b1b647`
    gives `foreign`, `changes` and `created` empty; `git check-ignore` ignores none of the 102 record files
    and `git ls-files` tracks all 102. Every record the merges took from master reads at
    e5b1b647 with master's values (`records --at master` against `records`). Size, measured at e5b1b647:
    one `manifest.json` of 823,298 bytes at the merge (793,538 at 27019745, the plan's "787 KB") becomes a
    4,305-byte `manifest.json` and 102 record files (768,369 bytes in all): median 5,061 bytes (between
    `mesh/remote-sessions` 5,025 and `app/project-costs` 5,097), largest 39,802 bytes (`app/overseer`, 56
    records), then `app/project-overseer` 32,761 and `app/insights` 26,991; an agent editing a draft's
    records edits one of those instead of the whole list. Latency (median of 15 interleaved runs, Node, 27019745's tools on its
    format 1 spec against this branch's tools on the converted spec, both as plain copies, on a loaded
    machine), after `freshOrder` in `layout.mjs` dropped its comparator sort (same order, byte-identical
    output): records +6 ms (+12–17%), all other commands ≤ +7% (check, map, where, read, toc, impact,
    packet, scope, census). This misses the plan's ±10% latency target for `records`; the main thread
    accepted the miss. Merge collisions before the conversion (`merge-collisions.mjs --since 2026-09-23 --until 27019745`,
    688 merges, all format 1): both sides changed the records file in 309 (45%), Git's line merge
    conflicted in 118 (17%); re-laid one file per area, both sides changed one area's file in 100 (15%)
    and Git conflicted in 30 (4%); the same record changed two ways in 29; 27 merges took one side's whole
    spec, dropping the other side's own change, and 7 took one area's pair; 34 re-apply commits in 32.9
    days (7.2 a week). After: at 1 and 2 weeks (`--since <conversion commit>`).
  - Rollback: revert the conversion commit (e5b1b647) to get the format 1 `manifest.json` back byte for
    byte as the merge b51a7d22 left it, and restore the `.gitattributes` line (516ca52b dropped it) in the
    same commit. Once anything has been promoted in format 2, `migrate --reverse --write` on a fresh
    branch rebuilds it instead, with the same records and values and the same identity check, but the ids
    grouped by area rather than in the old file's order; restore the `.gitattributes` line in that commit.
    The tools read both layouts, so neither needs a tool change.
  - Upgrade: see UPGRADING step 14.

- **A claim over 6 KB is warned about; a conversation's decision goes official with its build's branch; the
  assessment tool is retired** (al_5, first part: the warning, decision a7 and decision a8; the claim migration
  waits for al_6's conversion).
  - Commit: on branch `feat/spec-size`; not on master yet.
  - Why: claims over 8 KB were 23% of reads and 56% of the bytes read (goal 6). Decisions agreed in a
    conversation were published on the main line before their build existed, so a reversal took a second spec
    change (goal 1, constraint 5). The assessment companion had served no goal since 10-03.
  - Changed:
    - size cap: one claim's size is its prose bytes in its claim file, as `read`/`toc` count it, never its
      record's, so both record layouts agree. The cap is 6,144 B, or the spec's top-level `declarationCap`
      (`declaration-cap-invalid` warns on a bad value). `check` gives `counts.cap`, `counts.overCap` and each
      declaration's `bytes`, with no finding per declaration, so its exit never moves. `draft check` warns
      `declaration-over-cap` (in `introduced`, with `bytes`, `cap`, `was`) when a draft takes a claim over the
      cap or grows one that is over; an unchanged or shrinking one counts under `preexisting`. `promote` gives
      `sizeWarnings` for the selected claims. Nothing refuses, and `agree`'s clean-plan test ignores it. The
      warning says how to split (by topic into sibling claims, the old § keeping a summary that requires its
      parts); the mode text is unchanged (al_3 holds `spec-mode.md`);
    - Sova's server: Build of a conversation's draft copies that draft into the coding session's new worktree
      after the cut and before the session starts (only where Git ignores the drafts folder). Its items
      record the branch (`buildBranch`). Approve and the reconciler's promotion leave such items to that
      branch until its records are in the main line's spec, so they become official when the branch lands. A
      build with no branch (a folder outside Git, a worktree named later) changes nothing: Approve still
      publishes directly;
    - retired: `core/sova-spec-assess.mjs`, its tests, `mode/spec-assessment.ts` (+ test,
      `tests/assessment-absence.mjs`), `server/tests/spec-assessment.mjs`, the bench case, the core's and the
      draft tool's `assessment` read policy, `inputSources` and `sourceHashes()`. `createInspection` and
      `inspectDraft` keep `default` and `review`, and their tests moved to `tests/inspection-reader.test.mjs`.
      The review tool's tests pass alone (58/58). The local packets are archived, not deleted (36 in the main
      checkout, 130 in 4 older worktrees).
  - §: + §tools.spec/declaration-cap; − §tools.spec/change-assessments, − §tools.spec/assessment-observations;
    §tools/spec, §tools.spec/review-playbook, §tools.spec/record-layout, §tools.spec/context-packets,
    §tools.spec/inspection-safety (code), §app.requirements/draft-approval, §app.requirements/promotion,
    §chat.worktrees/readiness, §app/idle-git-cache (draft `spec-size`).
  - Numbers: Sova's spec at ca8ab14 has 124 claims over 6,144 B; a draft that changes none introduces 0
    warnings (`preexisting: declaration-over-cap 124`). `check` keeps its exit (1, as before) and its JSON
    grows 2.1% (1,155,126 → 1,179,463 B, the `bytes` field). `draft check` text on an unchanged draft:
    31,798 → 31,824 B. The read-cost measures (median/p90 bytes per read) move only with the migration.
  - Upgrade: see UPGRADING step 16.

- **Landing makes a branch's drafts official; chats no longer promote** (al_4).
  - Commit: on branch `feat/spec-land`; not on master yet: the merge round folds it in.
  - Why: 615–667 commits since 09-23 (18%) were docs-only, 483 of them promote commits a chat made a median
    83 s after its code commit; about 2,000 bookkeeping calls in 14 days; 100+ re-apply commits after master
    merges; 1 in 4–5 product landings left docs behind; 195 agree stamps the user never gave.
  - Depends on: the shared record layer (al_6 landing 1, `layout.mjs`).
  - Changed:
    - `sova-spec-draft.mjs land --commit REV --by WHO --verification TEXT [--write]`: every draft's pending
      records in one all-or-nothing step under the drafts lock, each needing its chat's verification note
      (`verification-missing`, `verification-stale`), evidence recorded at REV (doc-only where that applies),
      new or rewritten prose with no label landing `accepted` (never edited in the draft), proposal-only
      drafts left, a journal (`drafts/.land/`) that puts everything back on any failure and that `recover
      --write` puts back after an interruption; it never commits and returns the paths and a commit message;
    - `evidence --note`: the chat's note, bound to the record and prose, never evidence for a manual promote;
    - `refresh NAME [--write]`: re-bases a draft on current, a declaration both changed one marked block,
      refused by land and promote while it holds the markers (`conflict-markers`);
    - `agree` stamps and records doc-only evidence but no longer promotes; the branch's landing does;
    - the merge round's `check` runs every check first and only then lands the drafts as one docs commit
      with the trailer `Sova-Spec-Landing: <round>` (a failing check writes nothing about the docs); Land It
      carries across that recorded commit only; a Land It whose drafts changed since (its drafts hash) holds
      the branch; drafts that don't fit hold it with a hand-back; `ask`/`reply` no longer hand back drafts;
      `"specLanding": "off"` in the round's settings brings back the old hold;
    - the `worktree` tool's merge lands the drafts first (one docs commit, taken back when it would clash
      with the target), `withoutDocs` on the user's word; its create carries the main checkout's agreed drafts;
      the orphaned-evidence warning goes;
    - Sova: drafts no longer keep a branch from Ready to land; Sova tries them once per head and set of
      drafts; Landing specs only for drafts that don't fit or changed since Land It; the Landing card's
      docs line with the promises one click away; Land It records the drafts it showed;
    - PROMOTE.md leads with the landing and keeps the manual path; GOALS.md: "Docs land with their code"
      is now done by the landing, and Agree is only for the person's own decision.
    - the mode text's promote instructions (approved wording, applied on top of al_3): WRITING.md's step 4
      agree sentence, the evidence/agree paragraph (a note per promise; `agree` only for the user's own
      decision; Land It is never agreement), the promote bullet (the landing makes drafts official; one
      `land` before the last commit where nothing lands branches), the finishing bullet, the go-ahead
      paragraph and the worker paragraph; the worker note (mode/prompt.ts) and the worker brief's pin
      follow; align-tool.ts's result no longer says `agree` promotes; AGENTS.md's Landing bullet.
    - Hashes: WRITING.md 95381eb5… (round 3, measured) → c8f4b273… (al_6 landing 2's merge sentence) →
      e1c22f58… (this change; 980 → 1023 words, its cap 990 → 1030); spec-mode.md unchanged, bd4831dc….
      Round 3's verdict covers 95381eb5… only: these sentences need their own measured run to extend it.
  - §: computed at landing with `sova-spec.mjs foreign --base <first parent> --head <commit>` (expected
    §chat.worktrees/ready-to-land, §chat.worktrees/pane, §chat.worktrees/landing-answers, §chat.merge-round/round,
    §chat.merge-round/driver, §chat.offers/conditions, §chat.offers/sova-landing, §tools.spec/agree-command,
    §tools/spec, + §tools.spec/land).
  - Numbers: before (09-23..10-23, the baseline frozen for this build) spec-only commits 18%, median 83 s,
    bookkeeping calls ~1,970/14 days, landings without docs 20–25%; after: filled in 14 days after landing.
  - Upgrade: see UPGRADING step 17.

### 2026-11-04

**`draftOfficial` takes an optional `io`: a host judging many drafts shares the work** (branch `feat/readiness-perf`, not on master yet).

Changed: `draftOfficial(specDir, draftDir, draftsDir, io)` takes `read`, `hash`, `cut`, `json` and `seen`, each answering as the default does for the same bytes; no `io` reads directly, as before, and the rule itself is unchanged. `seen` names every file and folder the answer rests on, which is more than `read`: a draft's files it didn't change. The server's readiness (`server/spec-drafts-state.ts`) uses them: one read per file per pass, one cut per file name and content, one hash per file while its stat stands.

§: none.

Numbers: on a copy of 70 real worktrees with drafts, the same 70 answers; every draft judged cold 4.3 s to 1.25 s; the costliest folder (46 drafts) cold 2.8 s to 0.35 s, and after one `draft.json` changes 1.5 s to 0.17 s. Not from a scorecard: `~/.cache` scratch benches, deleted.

### 2026-11-05

**The spec tools' reading commands as a tool: `spec` in every Sova coding chat and worker** (branch `feat/sova-modes`, alignment al_1; not on master yet).

- Goal: 6, the builder chooses what it reads (and 2): the same reading commands, with no shell recipe to
  get right first, in every chat and worker whether or not spec mode is on. No constraint moves: the tools
  stay standalone (Sova runs them as a child process with an argument list), the shell line stays for the
  write tools and for any project outside Sova, and the mode text grows by one sentence.
- Changed:
  - Sova's `spec` tool (`server/spec-coding-tool.ts`, runner `server/spec-runner.ts`): `op` where, map,
    toc, read or impact with the commands' own arguments, `cursor`, and `draft` (a draft's name). Read only;
    root confined to the chat's folder or its tracked worktrees; refused on a remote target; "This project
    has no spec here." where there is none.
  - `mode/spec-guard.ts`: `SPEC_TOOL_NAME`; `bashCommands` spells each `spec` tool `read` as the shell read
    it stands for, so `specReads` counts it for the unread line; `CENSUS_SKIP_TOOLS` gains `spec`.
  - `mode/spec-mode.md`: one sentence after the reading commands, "A `spec` tool, if offered, runs these
    same reads without a shell." 306 → 318 words, cap 320 unchanged; hash bd4831dc… → 3fc86bdb…. The
    pins (`mode/index.test.ts`) and the review-smoke fixture follow.
  - `subagents/spec-brief.ts`: the worker brief names the tool after its Trusted tools line; no carried
    rule or anchor moved (`missingRules` stays empty).
- §: computed at landing with `sova-spec.mjs foreign` (expected + §app.spec-lookup/spec-tool,
  §tools.spec/unread-landed, §tools.spec/census-note, §tools.spec/mode-reading).
- Numbers: **not measured.** The al_3 rule asks for a context-test arm for any `spec-mode.md` change; the
  main chat chose to land this one sentence without it. Round 3's verdict covers bd4831dc… only.

### 2026-11-12

**A host can name the trusted tools: `$SOVA_SPEC_CORE` first, then the agent dir's** (branch `feat/sova-owns-modes`, alignment al_1; not on master yet).

- Goal: 1, one copy of the tools a chat's instructions, checks and commands agree on. A pi folder whose
  `extensions/spec` linked into an older Sova copy made a Sova chat, its helpers and the merge queue's landing
  run that copy's tools (one with no `land` command failed the landing, and an older reader called new drafts
  corrupt). No constraint moves: the tools stay one copy and standalone, and outside a host the line resolves
  exactly as before.
- Changed:
  - `mode/spec-mode.md`'s shell line ends `core="${SOVA_SPEC_CORE:-$core/extensions/spec/core}"` instead of
    `core="$core/extensions/spec/core"`. The same text in every chat and every version, so no prompt changes at an
    update. 318 words, unchanged; hash 3fc86bdb… → 3bf9affe…. The pins and the review-smoke fixture follow.
  - `mode/spec-guard.ts` `coreDir` reads `SOVA_SPEC_CORE` first, as the line does, so the census, the writing
    procedure's hand-over and a worker's checks use the same copy.
  - Sova sets `SOVA_SPEC_CORE` in each local chat process to its own copy's `spec/core`, passes it to helpers
    and through the sandbox, never to a remote target or a worker on a worktree's own agent dir, and ignores one
    it was started with; its merge queue and spec check run the server's own copy; the release's docs-drift reads
    the variable first.
- §: computed at landing with `sova-spec.mjs foreign` (expected §tools/spec, §tools.spec/mode-reading,
  §tools.spec/writing-on-demand, §app.merge-queue/run, §app.merge-queue/checks, §app.release/sova).
- Numbers: **not measured.** A `spec-mode.md` change asks for a context-test arm (al_3); the words are the same
  but one shell expression, so the main chat decides whether to measure.

### 2026-11-20

**Search reads a split topic as one topic** (branch `feat/spec-search-ranker`, alignment al_7; not on master yet).

- Goal: a claim cut into parts to fit the size cap stays findable as the claim it was. A split topic is one row
  that names its best part in every place that ranks or lists claims: topic search, name and file lookups, the
  census's ranking and its Unread § line, Sova's `spec` tool, and the Overseer's and side assistants'
  `spec_lookup`. No constraint moves. Nothing is stored and no record field is added. A spec with nothing split
  gives byte-identical answers.
- Changed:
  - `core/parts.mjs` (new). A claim is a split topic when its prose ends in at least two `- §part — <heading>`
    lines. They must name, in order, the H2s declared right after it in the same file; each needs a record, must be
    required by it and have its heading repeated word for word, and none may be a split topic itself. `check`
    counts them (`counts.split`). It warns `split-summary-broken` when a list was meant as a summary but breaks
    the shape. Fenced, commented and ordinary lists stay silent. One known limit: a dependency list in its own
    words that names exactly the next claims, in order, warns too. It changes `check`'s exit code, never a search
    answer.
  - `core/topic.mjs`. A split topic is one search unit, scored on its claim's text from before the cut: its own
    text without the summary lines, then each part's text without its heading line, in summary order, with a
    repeated table head dropped. Its first sentence and names come from that text. Word statistics count topics.
    A row gains `part` (text: `best part:`), the part that scores best on its own text.
  - `core/where.mjs`. A name lookup gives one row per topic (`part`, text `in part:`). A part's heading or first
    sentence counts as the topic's, so the topic defines a name a part defines: the rule unsplit claims follow
    (the user's ruling). A file lookup lists a topic once when it or any part lists the file. Its tokens are the
    topic's and its parts' together, its weights count topics, and its row gains `parts: {listing, of}` (plus
    `topic: false` when only parts list the file). A topic is never listed twice.
  - `core/sova-spec.mjs`. `census --changed --related` ranks once per topic: the row carries `part`, `parts`
    and `files`, and the touched list keeps each part.
  - `mode/spec-guard.ts`. The Unread § line names a topic once, "§U (best part §P)", and a read of the topic or of
    any touched part counts. By the user's ruling, the census note's `New: <file> → §…` line and a finished
    worker's "landed in" line stay as they were and name each touched part.
  - `core/toc.mjs` and `core/read.mjs`. `toc --dir down` lists a topic's parts first. `--dir up` gives a part's
    topic. `read --json` gives a topic's `parts`.
  - `server/spec-lookup.ts`. `find` puts "best part: <ref> — <title>" under a topic's row. A `read` of a topic
    ends with "Its parts (read each by its ref):" and their refs. `outline` of a topic lists its parts. This part
    goes live only after a restart.
  - `core/sova-spec-draft.mjs` and `DRAFTS.md`. The `declaration-over-cap` warning names the summary shape
    search reads.
  - `tests/parts.test.mjs`, `tests/search/split-units.mjs` (compares a split spec's scored units with the
    unsplit spec's), `server/spec-lookup-parts.integration.test.ts`.
- §: computed at landing with `sova-spec.mjs foreign`. Expected: +§tools.spec/split-topics,
  §tools.spec/where-topic, §tools.spec/where-lookup, §tools.spec/census-rank, §tools.spec/unread-landed,
  §tools.spec/single-read, §tools.spec/declaration-cap, §app.spec-lookup/tool.
- Numbers: ranker 0d285c56d on the claim split re-cut be530827e (168 topics, 555 parts), against master c5cc013
  with today's core. Whole-tree copies, code files present; rule `PREREG-al7.md` (102cb87d…6436). R@1 / R@3 /
  MRR / R@3-any:
  - Unsplit master: 0 of 5,970 answers differ (100 queries × JSON + text, 4,920 file lookups, 200 unmapped files,
    648 names, census, check).
  - Bench rule (BENCH-RULE, with the q8 "before" re-taken on c5cc013): dev 52 PASS and public 48 PASS. Both
    equal the before on every metric: dev 26.9 / 51.9 / 0.414 / 67.3, public 37.5 / 54.2 / 0.494 / 66.7. The
    public 48 are **seen**, not held-out: the fix below was made after a public-48 result.
  - Hidden set, the only unseen evidence (42 new questions from recent real asks, locked by sha256 28967479…e9ce9
    before anything was scored on it, run once): PASS, the split equal to master, 38.1 / 66.7 / 0.544 / 73.8, with
    the result order identical on 42/42 queries and no hit through a part. Today's core on the same split, without
    this change, FAILS: raw 31.0 / 47.6 / 0.407 / 59.5, re-resolved 35.7 / 61.9 / 0.497 / 71.4, 15 queries worse.
    Leak caveat: the set's leak median is 0.5, above the public held-out's 0.4.
  - Recorded finding: the previous build, d2122951c (part headings counted in a topic's text), on re-cut
    45cafadc1 FAILED public 48 on MRR, 0.49343 against 0.49441 (a30 5 → 6, a76 8 → 9, near-ties). Its top-10
    order moved on 12/52 dev and 12/48 public queries. Build 4 then scores a topic on its pre-split text only.
  - Topic fidelity: topic rows (id, score, order) identical to the unsplit spec over every page of all 100 queries
    (6,341 rows), and in 615 name lookups. Top-10 movement 0/52 dev, 0/48 public. Scored fields equal for
    168/168 topics and 1,503/1,503 other units. The rebuilt text is word-equal but not byte-equal (blank lines,
    line wrapping).
  - File lookups: 5,120 of 5,120 identical row by row (ids mapped, type, score, order, counts); 3,659/3,659 part
    counts right. No topic listed twice in 5,359 answers.
  - Name lookups: 125 rows in 95 of 615 lookups move mentions → defines. None moves the other way, and no row is
    added or lost. In a sample of 11, 8 were right and 3 weak, all generic names (`1`, `title`, `GET`).
  - Best part: 185 rows, each a part of its topic. Judged on the 22 queries whose primary is a split topic in the
    top 3 (one judge): 12 answer it, 8 partly, 2 no.
  - Assistants' `find` → best part → `read`: 370/370 in the full and outsider views (in-process, on a copy).
  - Census: the Unread § line names no part. Its read-first set equals pre-split in 30/30 change sets, its order
    in 29/30. The ungrouped lines: `New:` lists a part beside its topic for 114 of 193 changed files, and the
    landed line names a topic twice in 30/30 sets.
  - Speed: one search +6.7% against today's search on the same split spec (rounds +5.0 to +7.8%, A/A noise
    +0.6%), under the +10% limit. On master +0.3%. File lookups on the split +8.7%. New core on the split
    against today's core on master, from separate runs: about +14%.
  - Not measured: agents' behaviour with best-part rows; the live server path.

### 2026-11-26

**`agree` finds a go-ahead in a Sova chat's home** (branch `feat/chat-home-spikes`, alignment al_7; not on master yet).

- Goal 1 (decide before building): a chat agrees the promises its user decided. Since chat homes, a Sova chat's
  conversation (and its helpers') is in `<homes root>/<chat id>/sessions/*.jsonl`, never under the agent dir, so
  every such chat's own `pi-session:` source failed `agree-source-unresolved` and nothing could be stamped.
  Constraint 1 holds: the homes root is one more place looked in, never instead of the agent dir; where Sova never
  ran it is absent and the answer is as before.
- Changed:
  - `core/sova-spec-draft.mjs`. A `pi-session:` source resolves in the chat's own home first (its id names the
    home), then any other home's flat `sessions/` (a helper's file is in its top chat's home), then
    `$PI_CODING_AGENT_DIR/sessions` as before. The homes root is resolved as Sova does, without importing it:
    an absolute `$SOVA_CHAT_HOMES_ROOT`, else `$SOVA_CHAT_HOMES`; else the folder the state root's
    `chat-homes.json` names (state root `$SOVA_CHAT_STATE_ROOT`, else `<agent dir>/sova`); else
    `~/.local/state/sova/chats/<12 hex of sha256(canonical state root)>`. The refusal names both places.
  - `DRAFTS.md` (`agree-source-unresolved`), `tests/agree-command.test.mjs` (each of the four ways to the root, a
    helper in another home, the agent dir beside homes, a relative root ignored; the fixture drops Sova's
    chat-home variables).
- §: computed at landing with `sova-spec.mjs foreign`. Expected: §tools.spec/agree-command.
- Numbers: none; a resolver fix with no ranking or size effect.

### 2026-12-06

**Drafts never land on the main branch** (branch `feat/spec-drafts-never-land`, alignment al_1; not on master yet).

- Goal: only agreed, verified promises become official, and only through a landing. Outside Sova's own repo
  `.sova/spec/drafts/` isn't ignored, so chats commit drafts on their branch; landings then carried the raw draft
  folders to the main branch, and the worktree tool's merge ran `land` over every draft in the worktree, old ones
  inherited from the main branch included, refusing merges over drafts that weren't the branch's. Constraint 1
  (any project, not just Sova) holds: the rule is Git's alone (the main worktree, its default branch from origin's
  HEAD, else `master`, else `main`); no Sova name, server or file is read, and a project needs no new file.
- Changed:
  - `core/sova-spec-draft.mjs`. `land --draft NAME` (repeatable) lands only the named drafts; every other draft
    is neither read nor written, and `draftsHash` covers the named ones. A named draft that isn't there:
    `draft-missing` (exit 1). `new --write` in a Git repository's main worktree on its default branch writes an
    untracked `drafts/.gitignore` of `*` (answer: `localRule`) unless Git ignores the drafts already: drafts made
    there stay uncommitted, the rule ignores itself, and a linked worktree's drafts stay ordinary files of its
    branch. It stays if that checkout later switches branch. A landed draft edited afterwards lands again: a unit
    (declaration, record, manifest key) that current says exactly as the draft's own last promotion wrote it
    (`promotions[].claims`) takes current as its base, so the edit applies instead of clashing with the draft's own
    landing; a real change on current still refuses. Every reader of a draft's promotions (`analyze`, `status`,
    `drafts`, `prune --official`) also takes those kept in the worktree's receipt store
    (`<git-dir>/sova/landed-drafts.json`, written by Sova's merge queue and the worktree tool's merge for a draft whose
    draft.json Git tracks). `drafts` and `status` read a draft the merge queue landed (its `landed` receipt, in the store or
    draft.json) whose hash is still the draft's own as promoted, never pending: the branch folder's own spec never
    got that landing's docs commit (`status`: each id `already-current`, and `landed {target, commit}`); `prune
    --official` stays as it was and never deletes on a receipt alone. Usage line and header updated.
  - `worktrees/own-drafts.ts` (new): the one rule of a branch's own drafts (`ownDrafts`) and of a draft-only
    conflict (`draftsOnly`, `nonDraftConflicts`), shared with Sova's merge queue; a draft the target already tracks
    is never the branch's, edited or not. `worktrees/spec.ts` `landDocs` lands only the branch's own drafts, keeps
    the receipt of a tracked one in the receipt store (`<git-dir>/sova/landed-drafts.json`, never a commit) with its
    draft.json put back, and `mergeSpecReport` warns of no draft the branch didn't make. `worktrees/git.ts` `mergeWorktree` into the main
    branch keeps the target's drafts folder exactly (`mergeKeepingTargetDrafts`); a draft-only conflict never
    stops it.
  - Revision 2 (al_1 q5/q6: drafts may be committed on a branch; Land sets them aside). The worktree tool's merge into
    the main branch (`git.ts` `mainBranch`: the queue's target, else origin's HEAD branch, else `master`, else `main`)
    sets the branch's own drafts aside first (`worktrees/set-aside.ts`, one guarded commit "Spec drafts set aside for
    landing: <names>", files kept with an untracked `.gitignore` of `*`), lands them as they are on disk (an
    uncommitted edit included), keeps the receipt in the untracked `draft.json`, never fast-forwards a branch whose
    history carried drafts, lets a branch's removal of an old draft land and names an edit of one it leaves out.
    `worktrees/safety-net.ts` `settleLandedDrafts`: a landed draft a plain catch-up deleted is put back as a local
    file, and one still in Git after a one-commit landing is set aside, once the folder is at rest. The draft tool:
    the own-promotion base is per declaration, not per file (another landing's change to a different § of the same
    claim file no longer refuses Land Again); a kept draft put back in Git (`git add -f`) loses its `*` ignore file
    at its next `--write` (note `kept-draft-tracked`).
  - `WRITING.md` (you may commit drafts on your branch, a pull request shows them; Land sets them aside as local
    files; edit them there uncommitted, merging the default branch in is safe; a draft its branch landed without
    lands with that branch's next Land; on the default branch drafts stay uncommitted, also after a branch switch),
    `PROMOTE.md`, `DRAFTS.md`, `MODE.md`, the site page; `mode/modes.test.ts` pins the new sentences and the
    procedure's cap moves from 1030 to 1060 words (1060 now). Tests: `tests/land.test.mjs` (`--draft`, land again after an edit), `tests/main-branch-drafts.test.mjs`,
    `worktrees/own-drafts.test.ts`, `worktrees/spec-committed-drafts.test.ts`.
- §: computed at landing with `sova-spec.mjs foreign`. Expected: §tools.spec/land, §tools.spec/mode-reading,
  §chat.worktrees/tool.
- Numbers: none; no ranking or reading change. The procedure grows by 37 words.

### 2026-12-11

**Freshness, the kept check, and rewriting a promise where it lives** (branch `feat/spec-freshness`, alignment
spec-freshness; not on master yet).

- Goal: a reader can tell how far a promise's words are from its code, and what a "verified" label rests on, without
  trusting a claim file's date or a label alone (goal 1: the spec a reader can trust; goal 4: light, one pass).
  Constraint 1 (any project) holds: both readings come from the project's own Git history and spec; a tree without
  Git answers `unknown`, never `fresh`, and nothing here needs Sova.
- Changed:
  - `core/freshness.mjs` (new). Each promise from its own words against its own code, never its claim file: one
    `git log --first-parent -p --unified=0` walk over the spec replays its hunks backwards onto the committed text, so
    each commit says which of today's lines it wrote (and where the lines it didn't write stood before it), and one walk
    serves every promise where a `git blame` per claim file would be a process per file. A change made on a branch is
    dated at the commit that brought it into the first-parent history, the newest commit that changed those words all the
    same. The commits that changed the files its record lists (every commit, on a branch as on the main line) and the
    ones that re-pointed its `code` list (a commit that touched the record's own code lines, confirmed by value against
    the version before it, its first parent's) date the code. `current`, `out of date` (`code moved`, `code list
    re-pointed`, with how many commits) or `unknown` (no Git, no commit holding the words or a code file). `check`
    prints the counts and the worst ten, `map`'s counts carry the same, and the label spot of a promise's line (`map`,
    `where`, `toc`, `read`) says `out of date` or `unknown`. It never changes an exit, and it never refuses.
  - `core/layout.mjs`: `recordsIn`, the records a parsed record file or a format 1 manifest holds, so a reader outside
    the layout module never reaches into `claims` itself (`layout.d.mts` gains it).
  - `core/checks.mjs` (new, with `checks.d.mts`). The kept check (§tools.spec/kept-check): a landing writes, beside
    each promise it makes official, `{by, at, commit, recordSha, wordsSha256, files: [{path, state, sha256, oid}],
    note}` into `checks/<area>.json` — outside the records, so the record layout never reads it and the record's
    fingerprint never covers it, and a check can never certify itself. A promise shows `checked <date> by <who>` while
    both fingerprints still bind the record and the words read now, else `unchecked`; `check` counts
    `{checked, unchecked, unbacked}` and `map`'s gaps gain `unbackedChecks` (promises labelled `verified` with no
    check behind them: the debt is counted, never paid by inventing one, and no existing record is rewritten). A draft
    made from current carries none of current's checks.
  - `core/sova-spec-draft.mjs`: `land --write` writes those checks (from the spec as it wrote it) and names their
    files in `paths`; they are in the landing's journal, so a failure puts them back. A deleted promise and a
    proposal get none.
  - `core/toc.mjs`, `core/read.mjs`, `core/where.mjs`, `core/map.mjs`, `core/sova-spec.mjs`: the label spot's two
    marks (`marks: {check, at?, by?, freshness?}`), `check`'s `freshness` and `checks`, `map`'s freshness count and
    worst few.
  - `WRITING.md`: one rule more (a decision that changes a promise rewrites it where it lives, never beside it as
    another paragraph) and one sentence fewer (the chat no longer sets a record's `evidence` label by hand: the
    landing's kept check says what was checked). `mode/modes.test.ts` pins both; the procedure's cap moves from 1060
    to 1085 words (1084 now).
  - Sova's landing card: `server/spec-freshness.ts` (new) counts the promises a branch's changed files carry whose
    kept check no longer covers them, and those with no check at all; `WorktreeReadiness.specFreshness` carries the
    two numbers (additive), and every Land confirm ends with one line more (`src/lib/worktrees.ts`): the Worktrees
    window's, the session pane's and the Merge Queue tab's, each from its own row's reading. A caution only: it never
    holds, delays or reorders a Land, adds no question, step or button.
- §: `sova-spec.mjs foreign --base 0a4e5ed5d8 --spec .sova/spec/drafts/spec-freshness/spec` on the draft:
  created §tools.spec/freshness, §tools.spec/kept-check, §tools.spec/rewrite-in-place (§tools/spec gains three
  children); changed §tools.spec/land, §tools.spec/contents-view, §tools.spec/spec-map, §tools.spec/mode-reading,
  §chat.composer/land-confirm, §design.copy-deck/merge-queue.
- Numbers: none the readings move in the harnesses; the tool's own weight, measured on this repo's 1,830 promises
  against the core at 0a4e5ed5 (git children, cold page cache): `check` 0.20 s → 1.41 s, `map` 0.24 s → 1.42 s,
  `where` 0.19 s → 0.67 s, `read` 0.11 s → 0.48 s, `toc` → 0.65 s. One walk of the spec's first-parent history
  (0.39 s), one name-only walk of the whole history for the code (0.24 s) and the hunks replayed onto the committed text
  are what remains; a `git blame` per claim file (131 children, 1.8 s) or a per-file patch walk (which cannot be exact
  through a merge) is what it replaces. The reading: 222 current / 1,608 out of date / 0 unknown, and 1,225 promises
  labelled `verified` with no kept check — the debt the label already carried, now visible, unchanged in every record.
  A first run in any project shows a large out-of-date count, because nothing was ever dated before (`UPGRADING` 22).

## Integration → master

The integration merges after 96ab3014 and the master commits that re-applied them. The integration
hashes are not on master; they are listed only to map old references.

| Integration merge | Master commit | What |
|---|---|---|
| b1de66b1 | none | pre-scrub master into integration; master already has its own changes |
| 3c41e48b | 56d0609b | field-only promotion rule |
| 51883b8b | 3facc0b6 | harness update |
| a3bb64ab | 792b2578 | harness update |
| 63a00591 | 604ff3fb | M2 |
| afb105f2 | 9b4a7042 | DRAFTS.md summary |
| 0d019e32 | 28065b1d | M2 field-only doc batch |
| 4d239376 | 14d1aa6e | D43 docs batch |
| ded67a56 | c7b55e1d | field-promotion wording |
| e55553cb | adbcb194 | TEST-PLAYBOOK CORE-BUD-5 |
| 31719760 | 558a816a | map rule A |
| 9d74f690 | f9069bbb | M6 slice 1 |
| c8b27686 | 85f4e788 | R1 and the seam fix |
| 30175581 | 3239c26a | harness update |

### 2026-12-14

- **Keep a decision on the promise it shaped** (Goal 1).
  - Branch: `feat/alignment-spec-pilot` (not on master yet).
  - Changed: `decision` records history directly or from the exact question target. `read` projects
    the list; `where` and `toc` give only id, basis and date. A decision change still invalidates
    draft evidence but never invalidates or replaces a kept check. `evidence --test` adds names,
    not results. The writing procedure distinguishes projects without specs and describes the step.
  - §: +`§tools.spec/decision-entries`, `§tools.spec/align-agree`, `§tools.spec/kept-check`,
    +`§tools.spec/named-tests`.
- **Named tests and what a runner observed, beside the check** (Goal 4).
  - Branch: `feat/alignment-spec-pilot` (not on master yet).
  - Changed: a check file may keep, under the reserved key `tests`, the tests each promise names and
    every result a trusted runner handed in for them: `{test, state, revision, day}`, an observation
    kept for good (a later run never replaces an earlier one; one test at one revision on one day is
    one result, and a failure there beats a pass in any order). The check file holds what a landing
    shared; the runner's local store (`keepLocalObservations`, `readLocalObservations`, a file the
    host chooses) holds each observation at once, and `localResultsOf` reads a promise's unshared
    ones as `local`, never as shared or current.
    `core/named-tests.mjs` (no imports) holds the one derivation, `testStateAt(entry, revision)`:
    passing, failed, stale (naming the revision it ran at), missing, partial or no tests linked; any
    failure at the revision read wins, in any order, and a missing or stale result never reads
    passing. `checks.mjs` reads and writes them (`readCheckData`, `nameTestsInCheckFile`,
    `recordResultsInCheckFile`, `resultsBetween`); `mergeCheckFile` writes only promise ids, so a new
    check never discards them. They are evidence, not a check: no fingerprint reads them.
    `bindingOf` fingerprints a record's behavior (`canonBehavior`), which is the whole record's text
    when it carries no `decisions`, so every check kept before this still binds.
    A spec or `checks` folder reached through a symbolic link is not read and is reported
    (`spec-not-a-directory`, `checks-not-a-directory`); a check file is never written through one.
    Inside `checks`, a link, an unreadable folder or file and a `.json` file that is not a JSON object
    are reported too (`checks-link-not-read`, `checks-unreadable`, `checks-not-json`) and the rest is read, so a tree that was not read never reads as "no checks".
    Nothing in the tools runs a test or records a result by itself: no command writes one yet.
  - §: +`§tools.spec/named-tests`, `§tools.spec/kept-check`.
  - Numbers: none measured; `tests/named-tests.test.mjs` and `tests/check-fingerprint.test.mjs` hold the rules.

- **Share earlier observations at the next eligible landing** (Goal 4).
  - Branch: `feat/alignment-spec-pilot` (not on master yet).
  - Changed: `land --share-results FILE --prior SHA` accepts the trusted runner's observations
    at the carried target head, not the new tip. Exact names include those added in this landing. A results-only
    landing returns just the affected check files, without changing a check, record or passage.
  - §: `§tools.spec/named-tests`, `§tools.spec/land`.

- **Keep each decision's supplied reason intact** (Goal 1).
  - Branch: `feat/alignment-spec-pilot` (not on master yet).
  - Changed: promotion and landing reject a changed, removed or backfilled reason under an
    existing id. A superseding entry can record a new reason without replacing the kept check.
  - §: `§tools.spec/decision-entries`.

- **Keep named tests through a landing by an older tool** (Goal 4).
  - Branch: `feat/alignment-spec-pilot` (not on master yet).
  - Changed: a behavior or surface may carry `tests`. Readers and observation matching combine
    those names with the check file's names. A landing writing a check adds the names to the file.
    New checks exclude both `tests` and `decisions`; older whole-record checks require an exact
    match. Editing only the lists writes no check. Draft notes still cover both lists.
  - §: `§tools.spec/named-tests`, `§tools.spec/kept-check`.

### 2026-12-15

**feat/promise-pane (not on master yet).** Changed: the finishing procedure in `WRITING.md` and Sova's `spec_review` tool give the chat or its writer a per-promise comparison step (goal 4: code and spec agree after building). Record why separately. No new gate; no CLI change. § +§app.subagents-pane/spec-tab. Numbers: the same worker draft edit without an explicit review has zero review outcomes; with one it has one, kept after cleanup. Code-only and wording-only edits both invalidate a review (`server/spec-review*.test.ts`).

- **Find the current rule and the reason behind it** (Goals 1, 2 and 6).
  - Branch: `feat/spec-tradeoffs` (not on master yet), baseline `1c35314e3`.
  - Changed: `GOALS.md` puts fast, accurate retrieval by a fresh agent first and judges visibility by
    whether someone spots missing or mistaken information. The independent rebuild test remains.
    `WRITING.md` and the writer handoff cover new choices in discussion, align and delegated work.
    An accepted recommendation keeps its own rationale; it never supplies a missing choice reason.
    The tools search tradeoffs and present current decisions before replacement history. The `spec`
    tool takes `history` on a read, matching the CLI's `--history`.
  - Limit: ordinary discussion and direct writes usually have no reliable id for the model that
    answered. Omit it unless the runtime supplied it for that action. A selected model may not have
    answered, and neither a model's self-description nor the writer's own id identifies another actor.
  - §: `§tools.spec/decision-entries`, `§tools.spec/mode-reading`, `§tools.spec/align-agree`,
    `§tools.spec/where-topic`, `§tools.spec/single-read`, `§chat.alignment/decision`.
  - Cost: the writing procedure grows from 1,185 to 1,288 words (cap 1,188 → 1,290) to separate
    choice, advice, sources and explicit delegation. It still arrives on demand. The short guide is
    unchanged; only chats routing to a writer have a longer handoff in their prompt.
  - Numbers: `tests/bench/tradeoffs.mjs` on the same synthetic shop, five identical tasks, one
    paired run reported (baseline → branch). `where`'s first hit was right on 3 → 5. Both gains used
    words from stored reasons, not fresh agents' own phrasings. With one rephrase
    on a miss and a `read` of the top hit, correct rules 5 → 5, correct reasons 5 → 5 (including
    one correctly absent), elapsed 2,103 → 1,590 ms, calls 12 → 10, JSON bytes 11,203 → 10,536.
    Taking an unreplaced answer gave 0 → 0 mistaken reversals; a replaced answer appeared first
    on 2 → 0 tasks. Separate reads: no decision 798 → 798 bytes, one 982 → 982, a chain of 24
    4,920 → 1,110. Three branch-only cases for new fields (accepted advice, delegation and a
    different choice) returned the right rule and attribution on 3/3. The old tool rejects those
    fields. These are scripted lookups and CLI times including startup, not a speed guarantee,
    a test of human visibility, or evidence that an agent would have made or avoided a reversal.
  - Final topic search dev run (`tests/search/bench.mjs`), same project spec and 52 queries: no ranking
    regression or gain. R@1 25.0%, R@3 50.0%, MRR 0.399 and R@3 any 65.4% were unchanged. Mean
    output rose from 3,254 to 3,292 bytes. This spec had only nine decisions.
  - Held-out set (48 queries): R@1 33.3%, R@3 54.2%, MRR 0.469 and R@3 any 66.7% were also
    unchanged. Mean output rose from 3,339 to 3,376 bytes. The first branch run timed out without
    output and was repeated without tuning. Unlike the final dev run, the held-out run preceded
    the fix that lets `where` find test names recorded only in check data.

### 2026-12-23

**Spec mode keeps what the user agreed** (branch `feat/spec-agreed`, alignment al_1; not on master yet).

- Goal: 1 (decide what we build before we build it) and 4 (code and spec agree after building). A chat lists what
  the user decided, each line with the message it came from, builds against it, and shows each difference
  before it calls the work done. Constraint 1 holds for the texts and the tools, which name no project; the hand-out to
  workers and the lookup of cited messages read Sova's and pi's own files. Constraint 5: the three things kept
  beside a draft never land, and nobody keeps them up to date.
- Changed:
  - `AGREED.md` (new, chats only, its 1,200-word cap): the list, the first wording, the division, the check, the card
    of differences. `WRITING.md` names it and drops a few words to stay under its cap (1,290 of 1,290).
  - `mode/prompt.ts`: `SPEC_AGREED_PARAGRAPH` (148 words, cap 150) after a chat's spec block; never a worker's, nor where
    the chat's tools run on another machine. `spec-mode.md` is unchanged.
  - `mode/spec-guard.ts`: a chat's hand-over is `WRITING.md`, then `AGREED.md`, tracked apart; a compaction re-arms both.
  - `core/sova-spec-draft.mjs`: `first-wording NAME [--write]` saves the promises as first written, once, and keeps
    the list and that copy out of Git with an untracked `.gitignore` in the draft's folder; `reworded NAME` compares them
    with the draft now and shows the real message behind each agreed line (`core/agreed.mjs`, `core/replies.mjs`,
    new). It also gives the user's messages no line cites: the chat's first message and the newest 40, saying how many
    it left out between, also before there is a list (the chat is then the one `SPEC_AGREE_SOURCE` names).
    `first-wording --write` prints the list with one sentence: show it to the user before any code. A folder that holds only these files is no draft to any command (`core/layout.mjs` `onlyKeptBeside`).
  - `subagents/agreed-handout.ts`, `mode/agreed-watch.ts` (new): Sova hands each spec worker the list and its
    promises, word for word, and tells a worker with a census when they change. A team that builds from a list is always
    briefed by its coordinator, whatever the Team briefing setting is; the setting's hint says so.
  - `worktrees/draft-files.ts` (new): what counts as a draft's own files. Landing, readiness and the merge queue read
    and copy only those, and no copy or restore of a draft loses the rest. Rebuilding a conversation's draft used to
    delete its whole folder; it now keeps them too.
  - `DRAFTS.md`, `README.md`, `core/README.md`, `MODE.md`, `.sova/spec/USAGE.md`, the site's Spec and Teams pages.
- The user may ignore the card of differences and land. The chat marks the branch done once the check has run and the
  card is shown, or it has said why it couldn't check; it doesn't wait for the answers, and the mark's line says
  how many are missing, when some are. Until a difference is answered, its promise says what was built and, in one sentence, what was
  agreed and that the user hasn't answered; it is never recorded as accepted, and the question stays open on the card.
  (The first build, 1bb104b31, waited for the answers and kept the agreed wording alone.) Sova shows
  that line as "Checked; {n} differences not settled", without the "Not checked: " it puts before a line that doesn't
  start with "checked;". What Land allows is unchanged. `WRITING.md` now lets a promise be updated for a difference
  shown to the user as well as for an approved change, and says never to weaken one silently. The description of Sova's `spec_review`
  tool says the same; it is the one text given to a chat that also changes with spec off, since the tool is offered then too.
- The first run with a real model (DeepSeek V4.1 Flash), on the first build (1bb104b31), found three faults:
  - The list left out the user's opening request, and `reworded` didn't show it: it gave only messages from the first
    cited one on, and none before there was a list. It now gives earlier ones too, and `AGREED.md` starts the list with
    the request and each point the user said mattered.
  - The user handed the remaining choices back ("the rest is up to you"), and the list gained six "You accepted" lines
    for them. The likely cause: align's instructions let a go-ahead take the chat's recommendations, so the chat ran
    `accept` on those six questions. `AGREED.md` now says that handing a choice back accepts nothing: those choices are
    Left to us, and the chat runs `decide` on them as `delegated`, never `accept` or `accept_all`; "your recs" accepts
    what was shown. Align's own text is unchanged; changing it is a possible follow-up.
  - The chat didn't show the user the list in a message before code. `first-wording --write` now prints it and says to.
  - No model has run the changed texts and commands yet, so whether the fixes work is open.
- Limits:
  - Everything asked of a chat or a worker is instruction, and nothing enforces it.
  - Where a project keeps drafts in Git, the list counts as an uncommitted file until `first-wording --write` has run,
    and still does where the draft's folder already has an ignore file that doesn't cover it.
  - A coordinator whose members' work trees hold two differing copies of one draft isn't told of a later change to the second.
- §: 34, by `sova-spec.mjs foreign --base 7fa24482a --spec .sova/spec/drafts/spec-agreed/spec` on the draft.
  - Created: +§tools/spec-agreed, +§tools.spec-agreed/check, +§tools.spec-agreed/differences-card,
    +§tools.spec-agreed/division, +§tools.spec-agreed/every-spec-chat, +§tools.spec-agreed/first-wording,
    +§tools.spec-agreed/handout, +§tools.spec-agreed/list, +§tools.spec-agreed/never-lands,
    +§tools.spec-agreed/reports, +§tools.spec-agreed/stop-and-ask.
  - Changed: §app.requirements/conversation-drafts, §app.subagents-pane/spec-tab, §app.team-briefing/mode, §app.team-briefing/switch,
    §app.teams/briefing, §app.teams/requests, §app.worker-restore/resume, §app/teams, §chat.alignment/worker-handoff,
    §chat.mode-menu/team-briefs, §chat.mode-menu/workers, §chat.worktrees/drafts-safety-net,
    §chat.worktrees/landing-specs, §chat.worktrees/ready-to-land, §design.copy-deck/settings-experimental, §site.docs/spec-mode, §site.docs/teams,
    §teams.defaults/coordinator, §teams.defaults/coordinator-assigns, §tools.spec/main-checkout-drafts,
    §tools.spec/mode-reading, §tools.spec/no-turn-end-check, §tools.spec/writing-on-demand.
- Numbers: none measured; no ranking or reading command changed. The replay suite was not run on the branch.

### 2026-12-29

**Worker reports beside the draft** (branch `feat/spec-agreed`, al_2 q1; not on master yet).

- Goal: 4 (code and spec agree after building). Worker reports, the division and the check now live in the draft
  folder's own `reports/` directory (`.sova/spec/drafts/<draft>/reports/<role or name>.md`, `division.md`,
  `check.md`), where Sova gives them write access as part of the worker's work tree, instead of the chat's shared
  folder. They travel with the draft when it is carried, rebuilt, set aside or put back, are never read or copied
  for a landing, and `first-wording --write`'s ignore file covers `reports/` too. `reports/` is kept beside the
  draft like `agreed.md` and `first-wording/`: alone with them and its ignore file it is no draft, and a folder
  holding only it is not one either. `agreed-handout.ts`, `mode/agreed-watch.ts` (old state with one shared
  `reportsDir` still reads safely), `subagents/index.ts` (shared-folder line no longer says reports go there),
  `spec/core/layout.mjs`, `sova-spec-draft.mjs`, `worktrees/draft-files.ts`, `safety-net.ts`, `spec.ts`,
  `server/draft-carry.ts`, `spec-drafts-state.ts`, `spec-draft-writer.ts`, `sandbox/shared-folder.ts` (comment),
  `AGREED.md` (still within its 1,200-word cap), docs (`DRAFTS.md`, `core/README.md`, `MODE.md`, `subagents/README.md`,
  `worktrees/README.md`, subagents and spec overviews, the Spec and Worktrees site pages) and their tests changed;
  mode recordings re-taken.
- §: 11 for this decision, by `sova-spec.mjs foreign --base b1005d078 --spec .sova/spec/drafts/spec-agreed/spec` on
  the draft: created `§tools/spec-agreed`, `§tools.spec-agreed/handout`, `§tools.spec-agreed/reports`,
  `§tools.spec-agreed/division`, `§tools.spec-agreed/check`, `§tools.spec-agreed/never-lands`; changed
  `§chat.worktrees/landing-specs`, `§chat.worktrees/drafts-safety-net`, `§app.requirements/conversation-drafts`,
  `§app.worker-restore/resume`, `§chat.sandbox/shared-folder`.
- Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**Team briefing and plan hand-off are standard; their Experimental switches retired** (branch `feat/spec-agreed`, al_3; not on master yet).

- Goal: 1 (decide what we build before we build it) and 4 (code and spec agree after building). Team briefing is now
  Sova's standard way every new team starts: members are created from their roles alone, wait for their coordinator's
  brief and are started by it. One normal per-computer setting, **How the coordinator briefs** (Settings → General →
  Teams; All at once by default, One at a time), is read when a team is created (`<agent dir>/team-briefing-mode.json`,
  owned by the subagents extension). A team started before keeps the way it started (recorded One at a time, or a legacy
  team recorded without briefing); an old `team-briefing.json` with `on: true` and `mode: "one"` carries over as the
  setting's initial value, every other old file (`on: false` included) is ignored, and old files are never rewritten or
  deleted. Plan hand-off is always on: a chat building an implementing alignment hands it to each worker it starts
  (`workerCardText`, `workerCardPlan`, `workerCardHeldText`), and its own text carries `WORKER_CARD_PARAGRAPH` (in the
  Delegate+align bridge's clause place) once; the old `align-worker-card.json` is ignored and left on disk. Settings →
  Experimental keeps only Antigravity (Google); `GET /api/settings` stops returning `teamBriefing` and
  `experimental.alignWorkerCard`, and `PUT /api/settings` drops old bodies' retired keys without error. The agreed-list
  rule is the ordinary path (coordinator always divides and briefs). Chats and team tools no longer mention the switches;
  prompts, tool descriptions, docs (`teams`, `align`, `spec` site pages; subagents/mode READMEs and overviews), the copy
  deck and the shared recordings were updated.
- §: added `§design.copy-deck/team-briefing-mode`; changed `§app/team-briefing`, `§app.team-briefing/switch`,
  `§app.team-briefing/mode`, `§app/teams`, `§app.teams/briefing`, `§app.teams/requests`, `§app.teams/inbox-lifecycle`,
  `§teams.defaults/coordinator`, `§teams.defaults/coordinator-assigns`, `§teams.defaults/member-kinds`,
  `§teams.defaults/routing`, `§chat/alignment`, `§chat.alignment/worker-handoff`, `§chat.mode-menu/team-briefs`,
  `§chat.mode-menu/workers`, `§app.settings-dialog`, `§app.settings-dialog/experimental`, `§app.settings-dialog/save-bar`,
  `§app.claude-code-provider/always-on`, `§app.worker-restore/resume`, `§app.chat-processes/workers`,
  `§app.subagents-pane/worker-status`, `§app.subagents-pane/transcript-states`, `§design.copy-deck/settings-experimental`,
  `§design.copy-deck/subagents-pane`, `§design.copy-deck/subagents-view`, `§site.docs/teams`, `§site.docs/align`,
  `§tools.spec-agreed/division` (from the draft's changed records; `sova-spec.mjs foreign --base 7f1eb0f41 --spec
  .sova/spec/drafts/spec-agreed/spec`).
- Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**End-of-work check, kept-beside files, the differences card and spec review; End review a normal setting** (branch `feat/spec-agreed`, al_2 q4-q10 and al_4; not on master yet).

- Goal: 4 (code and spec agree after building). With spec mode on and **End review** on, Sova refuses the done mark until every listed draft holding both the agreed list (`agreed.md`) and its first wording (`first-wording/`), not official and not documentation-only, has a non-empty `reports/check.md`; it reads only existence and size (`server/merge-readiness.ts`, `core/agreed.mjs` `checkRequiredDrafts`). Drafts begun without both, documentation-only drafts, work exempt from drafts, chats with spec off and End review off mark done as before. **End review** is a normal per-computer switch on by default in Settings → General → Spec (`general.end-review`, `<agent dir>/end-review.json` `{version: 1, on: boolean}`, owner `pi-config/extensions/mode/end-review.ts`, server adapter `server/end-review.ts`, GET/PUT `/api/settings/end-review`, `EndReviewInfo`); a missing, old, unreadable or unknown-version file reads as on, only a stored off turns it off. Off, no end check or differences card runs and the done gate is skipped: the prompt paragraph (`SPEC_AGREED_PARAGRAPH_OFF`) and agreed-list hand-over tell the chat not to run the end check or show a card and to compare affected promises through `spec_review`; the agreed list, first wording, worker hand-out and reports still run. Settings proof covers the setting×places (`general.end-review`, open-chats: `server/modes/engine.ts`, `server/merge-readiness.ts`). What a chat keeps beside a draft (`agreed.md`, `first-wording/`, `reports/`) never counts as uncommitted files in any project, tracked, staged, modified or untracked, with or without an ignore file: one porcelain reader (`core/porcelain.mjs`) filters every status count (done mark, readiness, merge queue, Land, publishing, safety net, cleanup, setup map, observations); `first-wording --write` still writes `.gitignore` for Git's convenience only. The chat waits while any card question is unanswered, until every question is answered, the user explicitly says to go ahead with what they answered (the rest stay open), or the user asks to land or lands; Sova never holds the mark, readiness or Land for card answers, and a bare land applies no answer (no fix, decision or other promise change), gives each open difference's promise what was built then the fixed sentence `It was agreed that <what was agreed>; this is not settled yet.` word for word, says the answers so far were not applied, keeps the card open, marks done with `checked; N differences not settled` (1: `checked; 1 difference not settled`; N counting every open difference including answered-but-not-applied ones) and lands. Open differences' promises say what was built then carry that fixed sentence word for word, with `<what was agreed>` one sentence (go-ahead left-open too); an agreed stamp reads older than the text only for that exact sentence pattern (`core/open-difference.mjs`, matching hard-wrapped prose at single line breaks or list-item indentation, never across a blank line, and never ordinary words like unanswered or unsettled; `older: true` in `toc`/`read`/`map`/Spec tab). `spec_review` is registered inactive and listed only while spec is on, for chats and workers; the mark line's count phrase lives in `shared/mark-line.ts` (`checkedMarkLine`). `AGREED.md` (still within its 1,200-word cap: a three-row differences table and chat-only waiting rule), the prompt paragraph (its off variant keeps "A small change is one line"), `WRITING.md` (still 1,290 words), docs and site pages were updated, and the mode recordings re-taken.
- §: from the draft's changed records (al_2 q4-q10): `§tools.spec-agreed/check`, `/differences-card`, `/never-lands`, `/first-wording`, `/every-spec-chat`, `§tools/spec-agreed`; `§chat.worktrees/ready-to-land`, `/landing-specs`, `/drafts-safety-net`; `§app.spec-lookup/spec-tool`, `§app.subagents-pane/spec-tab`, `§app.organizations/project-spec`; `§tools.spec/mode-reading`, `§tools.spec/contents-view`, `§tools.spec/spec-map`, `§tools.spec/single-read`, `§tools.spec/agreed-promotion`; `§chat.composer/worktrees-control`, `§design.copy-deck/merge-queue`, `§site.docs/spec-mode` (`sova-spec.mjs foreign --base f80aa3f31 --spec .sova/spec/drafts/spec-agreed/spec`).
- Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**Team start instructions, the whole card for coordinators and no objective limit** (branch `feat/spec-agreed`, team start proposal; not on master yet).

- Goal: 1 (decide what we build before we build it) and 4 (code and spec agree after building). Team start texts T1–T4, T7
  are in place and read only by their own audience: the chat (T1) names each member with a role and no prompt, states what
  the objective must carry because its coordinator has not seen the conversation, and checks it against the user's limits;
  T1's team part also reaches every main chat outside Delegate and Create once, and the `/team` message carries its
  unconditional line. The coordinator reads the objective, files it names, any plan or agreed list and its roster,
  looks only for what briefs need, asks the chat with `team_ask` and holds only the members that depend on the answer,
  copies the chat's limits, decisions and turned-down ideas under "From the chat:", and its first task has no mode branch
  (T2–T4). Planning & Investigation members may write reports in the chat's shared folder or the draft's reports folder
  (T7); every briefing coordinator sees each member's kind of work in its header, roster and `team_add` notice (choice 4).
  A standalone worker gets the shortened card plus "Turned down: do not build these" (choice 5); a team's coordinator gets
  a whole card from a new sibling renderer (`coordinatorCardText`, T6's opening, every field labelled, decisions first,
  taken letter only when recorded, earlier answers and dropped questions void, reviews with open/closed blockers, no id
  counters, `toMarkdown` unchanged; S2); a non-implementing plan the chat names by id attaches as reference only under
  its own heading and opening (choice 6), with at most 3 cards in full (choice 7). The 4,000-character objective limit is
  gone from the schema, `checkObjective` (creation and restore), `/team` truncation and docs (S1); the Subagents pane's
  team chip tooltip is cut to 300 characters (choice 10). Dead switch flags (`teamBriefing`, `workerCard`) and their
  duplicate texts are gone; `TEAM_START_INSTRUCTIONS` reaches normal main chats via `composePrompt`. Team tool
  descriptions, guidelines, the objective field and the `/team` message carry the standard wording without on/off
  phrases; tests, pinned tool definitions, the review fixture, docs/site pages and mode goldens were updated.
- §: `+§chat.alignment/coordinator-card`, `+§app.teams/objective`; changed `§chat.alignment/worker-handoff`,
  `§teams.defaults/coordinator-assigns`, `§teams.defaults/member-kinds`, `§app.teams/briefing`, `§app.teams/requests`,
  `§chat.mode-menu/team-briefs`, `§chat.mode-menu/delegate-teams`, `§chat.mode-menu/workers`,
  `§tools.spec-agreed/reports`, `§app.subagents-pane/transcript-head`, `§site.docs/teams`, `§site.docs/align`,
  `§app.team-briefing/mode` (from the draft's changed records; `sova-spec.mjs foreign --base b2f696af6 --spec
  .sova/spec/drafts/spec-agreed/spec`). The replay suite was not run.

**Partner review fixes: fixed open-difference sentence, chat-only wait, named reference line** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). An open difference's promise says what was built then carries the exact
  fixed sentence `It was agreed that <what was agreed>; this is not settled yet.` (with `<what was agreed>` one
  sentence); an agreed stamp reads older than the text only for that exact pattern, never for ordinary wording
  (`core/open-difference.mjs`; negative test over the repo's current official claims, positive, hard-wrapped,
  list-item and ordinary-wording tests). `AGREED.md` §4 is a three-row table (all answered / go ahead with these /
  land) with the shared rule that the chat waits and does not mark done while questions are open, while Sova never
  holds the mark, readiness or Land; bare land applies no answer and no other promise change, gives each open
  difference's promise what was built then the fixed sentence, says the answers so far were not applied, keeps the
  card open, marks done `unchecked`: `checked; N differences not settled` (1: `checked; 1 difference not settled`) with N counting every open difference
  including answered-but-not-applied ones, then lands. `SPEC_AGREED_PARAGRAPH_OFF` keeps
  the agreed-list steps including "A small change is one line"; the off hand-over says so too. A team's coordinator
  wording now says it divides promises before anyone builds, then briefs members. A coordinated team's member handed only a named reference plan gets
  `workerCardReferenceHeldText` ("The chat named a plan for this team, for reference only and not to build from...")
  instead of the builds-to holder line; an implementing plan plus a named one keeps the builds-to line. Behavior tests
  in `scenarios-unanswered-difference.integration.test.ts` cover bare land, go-ahead and every-answer promises and
  decisions; docs, site pages, READMEs, mode tests and goldens updated.
- §: from the draft's changed records (partner review 3/4): `§tools.spec-agreed/differences-card`,
  `§tools.spec-agreed/every-spec-chat`, `§tools.spec/agreed-promotion`, `§tools.spec/contents-view`,
  `§tools.spec/spec-map`, `§tools.spec/single-read`, `§app.organizations/project-spec`,
  `§chat.worktrees/ready-to-land`, `§site.docs/spec-mode`, `§app.settings-dialog/end-review`,
  `§chat.alignment/worker-handoff`, `§site.docs/teams` (`sova-spec.mjs foreign --base 3562f29fe --spec
  .sova/spec/drafts/spec-agreed/spec`). The replay suite was not run.

**Partner review 5 fixes: built then fixed sentence, hard-wrapped open-difference matcher** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). When a difference stays open (left open after go-ahead, or any bare land with the card open), its promise now says what was built, then the fixed sentence `It was agreed that <what was agreed>; this is not settled yet.` word for word; nothing else in the promise changes (`AGREED.md` §4 kept within its 1,200-word cap, MODE.md, site Spec page, docs and behavior tests). `core/open-difference.mjs` collapses single line breaks and indentation as whitespace before matching the fixed sentence (still within one sentence, never across a blank line, never ordinary wording), so hard-wrapped claims and list-item prose read as open; `toc`/`read`/`map`/Spec tab show the agreed stamp older than the text only for that sentence. Mode goldens re-recorded from the changed `AGREED.md` hand-over.
- §: from the draft's changed records (partner review 5): `§tools.spec-agreed/differences-card`, `§tools.spec-agreed/check`,
  `§chat.worktrees/ready-to-land`, `§site.docs/spec-mode`, `§app.settings-dialog/end-review`,
  `§app.organizations/project-spec`, `§tools.spec/contents-view`, `§tools.spec/single-read`, `§tools.spec/spec-map`
  (no draft edits here; spec writers own the draft). The replay suite was not run.

**Run 4 card fixes: singular mark example, bare go-ahead accepts nothing on the differences card** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). `AGREED.md` §4 (then 999 words) restores the singular mark-line example in both rows (`checked; N differences not settled`, 1: `checked; 1 difference not settled`) and adds: "On this card a bare go-ahead accepts nothing: it means go ahead with what was answered. Never accept_all here unless the user says to accept them all." — overriding align's default accept_all when a late go-ahead about the agreed list arrives while the differences card is open. `MODE.md`, the site Spec page and this changelog mirror the wording; `spec-mode.test.ts` pins the rule and both singular examples (word cap still enforced). Mode goldens re-recorded.
- §: from the draft's changed records (Run 4 follow-up): `§tools.spec-agreed/differences-card`, `§tools.spec-agreed/check`,
  `§chat.worktrees/ready-to-land`, `§site.docs/spec-mode`, `§app.settings-dialog/end-review`,
  `§app.organizations/project-spec`, `§tools.spec/contents-view`, `§tools.spec/single-read`, `§tools.spec/spec-map`
  (no draft edits here; spec writers own the draft). The replay suite was not run.

**AGREED cap raised to 1,200 words; restored sentences and delegated-choice rule** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). `AGREED.md` is 1,091 words under a raised 1,200-word cap (test, `MODE.md`, `agents/modes/spec/overview.md`). The squeeze that broke prose is undone: `Every behavior change has a list of the user's decisions.`; `A small ask is one line, in the reply saying what you'll do, without asking or waiting.`; `Tasks go to it, not members; tell the user of any promise nobody can take.`; `Start one worker that didn't build, coordinate or write its promises, with these steps in its brief`; and the other abbreviated lines around §1–§3 are clear again. §4 adds the delegated-choice rule: the fixed sentence is only for an agreed line (`You said` or `You accepted`); a change to a choice left to us (`Left to us`) is not an agreed line and belongs under **Choices made**, not as a question on the card. `MODE.md`, the site Spec page, `agents/modes/spec/overview.md` and pinned tests mirror it; mode goldens re-recorded.
- §: from the draft's changed records (cap/restore follow-up): `§tools.spec-agreed/differences-card`, `§tools.spec-agreed/check`,
  `§chat.worktrees/ready-to-land`, `§site.docs/spec-mode`, `§app.settings-dialog/end-review`,
  `§app.organizations/project-spec`, `§tools.spec/contents-view`, `§tools.spec/single-read`, `§tools.spec/spec-map`
  (no draft edits here; spec writers own the draft). The replay suite was not run.

**Run 4 `reworded` time check: flags `You accepted` lines typed before the choice was shown** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). For each `You accepted` line in `agreed.md`, `reworded` now compares the cited message's typed time (the session message record's `timestamp`, exposed as `typedAt`) with when the alignment or question it replies to was shown (the align tool result's doc `createdAt`/`updatedAt` or entry time, with the assistant's align tool call as fallback) and adds a `warn` finding (`code: agreed-typed-before-shown`, `id` the line) whose message names the line and message id and says `typed before this was shown` when the typed time is earlier; when either time can't be found or compared (no typed time, unknown alignment or question, ambiguous alignment) it says nothing. `core/replies.mjs` returns `early` timing entries, `sova-spec-draft.mjs` turns them into findings, `DRAFTS.md` documents `typedAt` and the finding, and `tests/agreed-list.test.mjs` covers typed before, typed after, a question shown later, an assistant-call-only session and missing times.
- §: from the draft's changed records (Run 4 follow-up): `§tools.spec-agreed/list`, `§tools.spec-agreed/first-wording`, `§tools.spec-agreed/check`, `§site.docs/spec-mode` (no draft edits here; spec writers own the draft). Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**Takeover chat's first draft touch hands over the procedure; read instruction covers checking work** (branch `feat/spec-agreed`, not on master yet).

- Goal: 4 (code and spec agree after building). A main spec-on chat that takes over a draft without editing code now gets the writing procedure and `AGREED.md` on its first tool result touching a draft holding an agreed list (`agreed.md`) — a plain search of the call's input and result text for `.sova/spec/drafts/<name>` (or the drafts folder), a relative path tried under the call's folders (cwd, `cd`, `git -C`, `--root`, an edit's folder) and every active worktree the chat tracks, deduplicated and capped, running the draft tool on the named draft (or one naming no draft, with `--root`) or the `spec` tool with that `draft` argument — attached like the census note, once, and again after compaction. Never a worker, nothing for a draft without an agreed list, nothing once `AGREED.md` was read or the procedure handed, and nothing with spec off; End review off still adds its notice. `SPEC_AGREED_PARAGRAPH` and `SPEC_AGREED_PARAGRAPH_OFF` now say "Before code for a behavior change, or before checking or finishing work that has an agreed list, read ..."; both stay within the 150-word cap (150 and 147 words). `mode/spec-guard.ts` (`touchesListedDraft`, `CensusHook.after`), MODE.md, mode README, spec README, site Spec page, agents overview, pinned tests and mode goldens updated.
- §: from the draft's changed records (takeover draft touch follow-up): `§tools.spec/writing-on-demand`, `§tools.spec/mode-reading`, `§tools.spec-agreed/every-spec-chat`, `§app.settings-dialog/end-review`, `§site.docs/spec-mode` (no draft edits here; spec writers own the draft). Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**Taken-over agreed lists: a second header line starts its own chat section** (branch `feat/spec-agreed`; not on master yet).

- Goal: 4 (code and spec agree after building). A chat that takes over an agreed list adds its own `Replies are
  message ids in chat <session id>.` line before its first new line; that header applies to every line below it until
  the next such header. `parseAgreed` gives each line its `chat` and returns `sections` (each header's chat and its
  lines; a header alone is a section of its own), keeping one header's `chat` and `lines` as before; `readAgreed`
  carries `sections` (`agreed.d.mts` updated). `reworded` reads each section in its own chat for messages, typed
  times, alignments (so `al_1` in two sections resolves to each section's own alignment), uncited replies and the
  typed-before-shown check, and reports each section independently (`agreed.sections`, each with `chat`, `chatState`,
  `why`/`message`, `lines`, `unlisted`, `unlistedLeftOut`, `early`; top-level `lines` holds every section's lines and
  `unlisted` every readable section's messages when several), so an unreadable or missing chat doesn't silence the
  others. `AGREED.md` adds the takeover sentence (1,112 words, cap 1,200); `MODE.md`, `DRAFTS.md`, `spec/README.md`,
  the site Spec page and mode goldens updated.
- §: from the draft's changed records (handover follow-up): `§tools.spec-agreed/list`,
  `§tools.spec-agreed/first-wording`, `§tools.spec-agreed/check`, `§site.docs/spec-mode` (no draft edits here; spec
  writers own the draft). Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

### 2026-12-30

**Fix simple differences back before the card and say so** (branch `feat/spec-agreed`, new user decision and partner review; not on master yet).

- Goal: 4 (code and spec agree after building). Before showing differences, the chat fixes a difference that only
  misses an agreed line and is simple to fix when it makes sense (restores agreed behaviour, no trade-off, lost
  feature or cost; if unsure it is simple it goes on the card), and rechecks what each fix touched. If the user
  asked to see differences first (e.g. "don't change any code yet, show me first"), everything goes on the card
  and the chat fixes nothing automatically. The checker still reports every difference (simple or not). The card
  carries only differences that cannot be met, would cost something, or need the user's choice between agreed and
  built. The reply says plainly what was built and lists what it changed back under **Fixed back to what you
  agreed**; when a worker's report gave a reason for building a difference differently, the line names that reason
  in a few words so the user can still prefer the built way. A fix back to an agreed line is rechecked by someone
  other than the fixer (the check's worker where one ran updates `reports/check.md`, and it is updated before
  done). `AGREED.md` (1,198 words, cap 1,200) adds the rule and updates §3's check report; `SPEC_AGREED_PARAGRAPH`
  (150 words, cap 150) says to fix simple differences before the card, recheck, and say what changed back;
  `MODE.md`, the mode and spec READMEs, the site Spec page, pinned tests and mode goldens mirror it.
- §: from the draft's changed records (fix-it-and-say-so follow-up): `§tools.spec-agreed/check`,
  `§tools.spec-agreed/differences-card`, `§tools.spec/mode-reading`, `§tools.spec/writing-on-demand`,
  `§site.docs/spec-mode`, `§app.settings-dialog/end-review` (no draft edits here; spec writers own the draft).
  Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

### 2026-12-30

**Raise agreed-list caps; restore trimmed rules; keep fix-and-say-so** (branch `feat/spec-agreed`, partner review 13; not on master yet).

- Goal: 4 (code and spec agree after building). Raise a cap before dropping a word that carries a rule: `AGREED.md`
  goes from 1,200 to 1,500 words (1,262 words now), and each chat paragraph (`SPEC_AGREED_PARAGRAPH`,
  `SPEC_AGREED_PARAGRAPH_OFF`) from 150 to 180 words (162 and 147 now). The rule is noted where caps are described
  (`mode/modes.test.ts`, `mode/spec-mode.test.ts`, `MODE.md`, `agents/modes/spec/overview.md`, this entry). The
  9885 trims that damaged rules are undone against 9fbfc58ed: the first paragraph again exempts a draft begun with
  promises but no list or first wording (`Work changing no behavior, a doc draft, or one with promises but no list
  or first wording needs neither.`); `"Go" covers only what the message it replies to showed, never a question
  asked elsewhere or not shown.`; `wake-ups, other sessions' messages, queue notes and briefs aren't replies.`;
  check step 1 keeps `typed by the user after seeing the choice` and `Anything they decided the list lacks is a
  difference.`; check step 4 keeps `A rewording that changes the promise, unasked by any reply, is a difference.`;
  `SPEC_AGREED_PARAGRAPH` again says `never build a workaround and call it met.`, `before calling the work done,
  showing the user each difference` and `no list or check`. The takeover line, the fix-and-say-so rule (simple
  differences fixed back before the card, the user's "show me first" wins, rechecked by someone other than the fixer,
  **Fixed back to what you agreed** named in the reply, card only for cannot-meet/cost/choice), the singular mark
  line, the chat waits / Sova never holds rule and End review on/off all stay. `MODE.md`, the site Spec page,
  `agents/modes/spec/overview.md`, pinned tests and mode goldens mirror it.
- §: from the draft's changed records (review 13 follow-up): `§tools.spec-agreed/check`,
  `§tools.spec-agreed/differences-card`, `§tools.spec/mode-reading`, `§tools.spec/writing-on-demand`,
  `§site.docs/spec-mode`, `§app.settings-dialog/end-review` (no draft edits here; spec writers own the draft).
  Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

### 2026-12-30

**Check before changing code when taking over built work; fix simple differences only after the check; define simple** (branch `feat/spec-agreed`, partner review of fix-and-say-so; not on master yet).

- Goal: 4 (code and spec agree after building). `AGREED.md` §1 adds the takeover line: "Taking over work that is already built: run the check (§3) before changing any code, whatever the reports say." §4's fix rule now starts "Only after the check has reported:" and adds the testable definition: "Not simple, so on the card: it changes how saved data is kept, rebuilds a page or flow, or removes something that was built." Everything else stays (caps 1,500/180; takeover header line; fix-and-say-so rule; fixed sentence; bare go-ahead; singular mark line); `AGREED.md` is 1,311 words (cap 1,500). `SPEC_AGREED_PARAGRAPH` (162 words, cap 180) now says "After the check, fix simple differences, recheck, and say what changed back." (`SPEC_AGREED_PARAGRAPH_OFF` unchanged at 147). `MODE.md`, the mode and spec READMEs, the site Spec page, `agents/modes/spec/overview.md`, pinned tests and mode goldens mirror it.
- §: from the draft's changed records (fix-after-check follow-up): `§tools.spec-agreed/check`,
  `§tools.spec-agreed/list`, `§tools.spec-agreed/differences-card`, `§tools.spec/mode-reading`,
  `§site.docs/spec-mode` (no draft edits here; spec writers own the draft). Numbers: none measured; no ranking or
  reading command changed. The replay suite was not run.

**Team-start and coordinator-brief wording: user decisions quoted under "The user said:", briefs copy chat limits word for word** (branch `feat/spec-agreed`, partner T1/T2 wording strengthening; not on master yet).

- Goal: 1 (decide what we build before we build it) and 4 (code and spec agree after building). `TEAM_START_INSTRUCTIONS` (T1) now tells the chat: Copy the user's decisions and limits word for word under "The user said:", and keep anything you add or assume outside it. Add what applies: findings, attempts, what was turned down and why; open questions and who decides. The coordinator's standing brief line (T2) now says: Copy every limit, decision and turned-down idea that bears on it under "From the chat:", word for word, never summarised. Keep what is marked as the user's marked that way, and mark nothing else as theirs. Team-start and team-briefing docs (`site/src/content/docs/teams.md`, `site/src/content/docs/modes/spec.md`), the review fixture and pinned test, and mode/harness goldens were updated.
- §: from the draft's changed records (partner T1/T2 wording): `§app.teams/briefing`, `§chat.mode-menu/team-briefs`, `§teams.defaults/coordinator-assigns`, `§site.docs/teams` (no draft edits here; spec writers own the draft). Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

**The card of differences is marked; the list read whole; one comparison with the first wording** (branch `feat/spec-tab-layout`; not on master yet).

- Goal: 4 (code and spec agree after building). For Sova's Spec tab, which shows a piece of work from its agreed list to
  its landing. `AGREED.md` §4: the card is made with `differences: "<draft name>"`, which the `align` tool requires under
  the card's title, its one title is now "5 places where this work differs from what you agreed" (1: "1 place where …"), and every
  question names its promise's §. §2: whatever a brief asks for in a report, it keeps one `## §id` heading per promise. 1,358 words (cap 1,500). `core/agreed.mjs`: `parseAgreed` and `readAgreed` also give
  `blocks` (every line of the file that isn't blank, in order), `needsYou` reads its open entries, and `rewordedPromises`
  moved there from the draft tool, with `only` to read a few files; `reworded` prints what it did, byte for byte. The hand-out to workers says a
  `team_ask` about an agreed line opens `Stopped: A<n>` or `Stopped: §id`, and that a coordinator keeps that opening. It also says that a brief may name the report's file
  and ask for more in it, but never takes the place of those headings (only the end check's `check.md` has its brief's form), and a
  coordinator is told not to ask for another form.
- §: from the draft's changed records: `§tools.spec-agreed/differences-card`, `§tools.spec-agreed/stop-and-ask`, `§tools.spec-agreed/reports`,
  `§chat.alignment/document`, `§chat.alignment/tool`, `§site.docs/spec-mode`. Numbers: none measured; no ranking or reading command changed.
  The replay suite was not run.

### 2026-12-31

**Differences come after the done mark; a change on the card is recorded and checked again** (branch `feat/spec-tab-layout`; not on master yet).

- Goal: 4 (code and spec agree after building). The end check's differences are an optional tail of the work, not a step before
  the mark. `AGREED.md` §4: the chat marks the branch done in the reply that shows the differences, each differing promise already
  saying what was built and then the fixed sentence, with `checked; N differences not settled`; "The chat waits" and the
  all answered / go ahead / Land table are gone. It acts on answers only once every question is answered or the user says to
  go ahead with what they answered, before or after a landing. The new table is accept / change / left open: a promise to be
  changed keeps what was built and the fixed sentence until someone other than the fixer found that it matches, so a landing
  in between never makes a false promise official. Each change is recorded on the card with `align`'s new op
  `fix {q, step: sent | fixed | matches | differs, worker?}`; the second check never in the fix's own call, nor by the fixer. While
  the branch's landing is queued or checking no promise changes (the approval pins the drafts); after a landing answers are
  follow-up work, and a change of words alone takes no mark (there is no new commit to mark). Kept: the three paragraphs before
  that one, the fixed sentence, a bare go-ahead accepts nothing, no `accept_all`, Sova never holds the mark or Land.
  1,499 words (cap 1,500). `MODE.md`, the mode README, the site Spec page and the pinned tests mirror it.
- §: from the draft's changed records: `§tools/spec-agreed`, `§tools.spec-agreed/check`, `§tools.spec-agreed/differences-card`,
  `§chat.alignment/document`, `§chat.alignment/tool`, `§chat.alignment/slim-tools`, `§app.settings-dialog/end-review`,
  `§site.docs/spec-mode`. Numbers: none measured; no ranking or reading command changed. The replay suite was not run.

### 2027-01-01

**The end check is a review of each changed promise, on record; the fixed sentence is gone** (branch `feat/promise-reviews`; not on master yet).

- Goal: 4 (code and spec agree after building). `AGREED.md` sections 2 to 4: every changed promise, agreed line and the whole
  journey is reviewed by someone who built none of it, one worker for one group and a review team for more, and never by the
  chat itself, a one-line change included. The end goes in one order: reviews, simple fixes, rewording to what was built,
  second reviews, the lists of open differences, notes, mark. One card per piece of work; each question names its recorded
  difference, and one that is still there after a fix is a reopened question, not a new one. The chat can ask once for a second
  look at a difference it thinks is none, and never sets one aside itself. Gone: the fixed sentence, the
  counts typed into the mark, the chat checking a small change itself, the reviewer's four
  steps (they are in the reviewer's own instructions, `subagents/review-brief.ts`). Each agreed line is written unwrapped.
  1,493 words (cap 1,500). The chat's paragraph says the same: 171 words, 147 with End review off (cap 180).
- The done mark looks for no `reports/check.md` any more (8e0d6073c). In its place it waits for a current review of each
  changed promise, each agreed line and the journey, in the record Sova keeps of the work, and for each promise's list of
  open differences to be up to date. A draft with an agreed list and its first wording needs it also when it changes no
  promise. The mark covers the drafts it names, and one there since takes the branch from Ready to land. What is missing or
  of the wrong kind is refused by name (5369b4025).
- `WRITING.md`: `spec_review` is `begin`, compare, `report` with `matches`, `differs` or `unchecked`. Each record's `code` list
  is complete before the review; labels may change after it. 1,290 words (cap 1,290).
- The hand-out: a builder records its results and questions with `spec_review`; its report keeps Built, Chose and Not checked.
  A reviewer gets the list, the titles and its own rules, and no report file.
- A change of End review reaches every running chat with spec on at its next turn, once.
- §: `§tools/spec-agreed`, `§tools.spec-agreed/every-spec-chat`, `/check`, `/differences-card`, `/handout`, `/reports`,
  `/stop-and-ask`, `/division`, `/review-division`, `/review-team`, `/list`, `§tools.spec/mode-reading`,
  `§app.settings-dialog/end-review`, `§chat.mode-menu/minor-toggle-keeps-prompt`, `§site.docs/spec-mode`. Numbers: none
  measured; no ranking or reading command changed by these texts.

**A promise's record lists the differences still open on it** (branch `feat/promise-reviews`, 37e153deb; not on master yet).

- Goal: 4 (code and spec agree after building). An optional record field `openFindings` holds the ids of the differences open on
  a promise or an area's heading. `map`, `toc` and `read` say how many ("2 differences open"; JSON `open`, and `counts.differing`
  in `map`) and show an `agreed` stamp there as older than the text. No wording of a promise does that any more. `check` refuses
  a list of another shape. `refresh`, `promote`, `land` and `merge-manifest` merge two sides' lists by their ids, so a list alone
  never clashes; a change to it alone takes `--doc-only` evidence and writes no check, and a kept check leaves it out, so it
  stays good. The reader of the old fixed sentence, `core/open-difference.mjs`, is gone (d32ea78f7). `new` writes `work: "wk_<uuid>"` in `draft.json`. `reworded` names every quote mark in
  the list that pairs with none (`agreed-quote-unpaired`), and a numbered line that a quote over several rows takes in
  (`agreed-line-quoted`). In `core/agreed.mjs`, `isOpenDraft`, `listFaults` and `takenWords` are new, `checkRequiredDrafts` is
  gone, and a list has `lone` and `taken` where a line had `loose`. Exit codes are unchanged.
- A landed draft stays official whatever other work does to its records' lists afterwards (`core/official.mjs`): one whose
  only open difference was settled later read as not landed, because its record was again what the draft began from.
- §: `§tools.spec-agreed/open-findings`, `/list`, `/first-wording`, `§tools.spec/record-fields`, `/spec-map`, `/contents-view`,
  `/single-read`, `/kept-check`, `/draft-refresh`, `/agreed-promotion`. Numbers: the replay suite
  passes 25 of 25 with no expectation changed; no reading size was measured.

**What the first whole check of it mended** (branch `feat/promise-reviews`, from ecc462d19 on; not on master yet).

- Goal: 4 (code and spec agree after building). In the spec tools: a landed draft stays landed when only the open
  differences on its records changed since (b5ca11a26). The labels `authority` and `evidence` put no review out of date and
  end no mark (fba61c490).
- In `spec_review`: with alignments off, `shown` takes `questions`, each `ask` as the chat put it, and an accepted answer is
  recorded with that question and "Keep what was built.", never with a reviewer's or the user's words (7f8f923c0). `result`,
  `nobody` and `intent` sent again add nothing; `again: true` records them anew (0aba791e2, 003f6e518). A difference no promise
  covers waits for its area's heading, which the answer names (7061fc8fa). What later work settled stands once that has
  landed, or while its draft is there and carries it (9894d41b9).
- Work made official by `land --write` itself, with no merge queue, counts as landed by that receipt in its draft, once the
  default branch's spec says what it wrote (9c3345f7d).
- On a card of differences, what was answered and released is read from the work's record, also after going back in the
  chat (7690c9069).
- A chat with nothing on record of what it was told of End review is told once (ecc462d19).
- §: `§tools.spec-agreed/review-record`, `/open-findings`, `/check`, `/differences-card`, `/review-team`,
  `§tools.spec/draft-official`, `§app.settings-dialog/end-review`. Numbers: none measured.

**What the second whole check of it mended** (branch `feat/promise-reviews`, from dd8dfc02c on; not on master yet).

- Goal: 4. In the spec tools: `refresh` keeps as the draft's own change what only this folder has official, by the draft's
  own landing, while the default branch's committed spec doesn't have it; its answer has it in `kept`, with why in `keptWhy`
  (b8eb9b663). Before, `land --write` and then `refresh --write` in a branch left nothing to review.
- The done mark asks for no review only once the work has landed: its record holds a landing of the very version each
  promise has now, or the default branch's own spec says what the draft says, decisions and named tests included. Official in
  its own branch, or a receipt alone, is no landing (9021dc955, c26730dd0). The worktree tool asks the same before it merges
  into a branch that isn't the default one (92c87868f). A landing by the draft tool is put down to the commit at which the
  default branch came to say all of it (8bb3e6a3b). Landed work that caught up and was refreshed stays landed (ecfaf526b,
  72c3e6e0a).
- In `spec_review`: a worker names a question it asked before by its number, and a stop in words on the same promise or line
  is refused with both ways on (535fc4115). A number that fits two works is refused, naming each (f89d7484f). While one
  question that nobody can take a promise is open, another is refused (06b0df2b2). A review that names a difference found by
  mistake is owed again (8ec039cee). A question for the user with words in quotes or backticks stays out of the published
  decision (4f1782506).
- A record of reviews goes only when its draft is seen to be gone, never when a project or disk is away (dd8dfc02c).
- A worker's note of changed promises stays within what one tool result carries; the rest is named with its file (2ca2c33c7).
- Where a worktree the chat tracks holds an agreed list and a worker starts outside it, the answer says that nothing was
  handed over and names the folder, and how to start it anew there (004980454, a8959f089).
- The Spec tab of a second chat on the same work goes by the work's record for a mark another chat gave, and says "by another
  chat". Before, it said that there was newer work since (2b117e7d0).
- The texts: `AGREED.md` and `WRITING.md` put the review before `land` (bd823d176). A reviewer judges an agreed line by the
  user's own words, and only their own reply is an answer (ad50911b9, d122f90a5).
- §: `§tools.spec/draft-refresh`, `§tools.spec-agreed/check`, `/review-record`, `/stop-and-ask`, `/handout`, `/division`,
  `§tools.spec/mode-reading`, `§chat.worktrees/tool`. Numbers: none measured; no ranking or reading command changed.

**What the last checks of it mended** (branch `feat/promise-reviews`, from 0475ab3d9 on; not on master yet).

- Goal: 4. In the spec tools: one rule, `landsOn` in `core/layout.mjs`, says which branch a project lands onto: the merge
  queue's target when the caller knows one, else the `merge.target` the main checkout has committed, else `origin`'s HEAD,
  `master`, `main`. `refresh`, the done mark, the landing receipts and the worktree tool's merge all ask it (62d13669c,
  d9800b41a). `refresh` keeps what the folder made official also after other work on the same promise was merged in; its
  base is the default branch's text as far as the branch has merged it in (67f0dc7c4).
- The done mark: an agreed line added since the last mark is reviewed at the next one, also where the work landed in between
  (60a9c77ef). A change made after the landing for one of the work's differences is reviewed too, in code alone as well
  (4b4761622), whatever its answer becomes once the code was changed (5c854c153). The mark, `status` and End check give one
  answer (81662049a), with no count where what landed isn't on record (d44c88557). Work the draft tool landed and refreshed
  in one turn is on its record as landed (911b3a4fa).
- In `spec_review`: the last reviewer waits only for what the mark waits for, never for a promise that landed and that the
  draft no longer changes (0475ab3d9); a promise that depends on a landed one can be taken (e7e1f057e). `status` counts the
  agreed lines and the journey too, in the page's words (1fcfb14d3, d49530a37). A difference accepted after the landing isn't
  settled by a draft that was thrown away (1414aca80).
- On a branch's row: "Reviewed when marked: …", since those counts are the mark's (a666d32b8), its own lines once the rows
  move (665947899), and an open Land confirmation that is never the next branch's (53276d979, 4b3cf3b1c).
- From the real jobs: what was reviewed before and has to be reviewed again is given to nobody until the chat calls `again`;
  `plan`, `status` and the refusal of `take` now say so (2306d8013). `AGREED.md` tells a chat that builds alone to record a
  result for each promise it finished (a0c3fd41b), and the Built step says "1 of 5 promises recorded as met" (c880ba81f).
- After a landing: a change for a landed work's difference, made in a follow-up whose draft leaves that promise alone, is
  reviewed there, with the journey (cfa6c82d0). Work marked done again since is shown as of that mark (102522323), and a line
  with a review made since shows it once the draft is gone (ef5c9f186). A landing, commit and refresh in one turn goes on
  record only where the folder's spec says the version saved before it (62efc9640). The answer that gives an accepted
  difference's decision to record names `write_open` as the step after it, in `spec_review` and on a card of differences (64ca61ee6).
  The decision goes on its promise first, then `write_open`, both before the next done mark (a84839bb7).
- The Built step says "1 of 1 promise recorded as met" (3785a402b).
- A reviewer reads the replies its agreed lines cite before it gives any of them a result, and `take` says so (9d6625f4b).
  `reworded` gives the agreed list, with its replies and whether they could be read, before the promises: on a large draft they
  came last, where a reviewer that kept the start of the answer never saw them. Only the order changed.
- A difference from an agreed line stays one where the promise's review has it too: `report` takes it under `still` also where
  `begin` didn't show it, as long as this work found it, it is open and it has no fix in its present round. Naming it changes
  nothing of it. Before, it was refused and recorded a second time, and the card asked about one thing twice.
- Two promises that say opposite things are a difference for every reviewer, also inside one group. The last part says it when no
  link crosses the groups and when they share no changed code, where a reviewer looked for them elsewhere.
- §: `§tools.spec/draft-refresh`, `§tools.spec-agreed/check`, `/review-record`, `/review-division`, `/reports`,
  `§app.subagents-pane/spec-tab-review`, `§chat.worktrees/ready-to-land`. Numbers: none measured; no ranking or reading
  command changed.

## UPGRADING another project

- 2026-12-15: pick up `WRITING.md` with the tools. The finishing comparison works without Sova; recording its outcome uses `spec_review` only when offered.
26. **The end check, kept-beside files and `spec_review`** (branch `feat/spec-agreed`; 31 and 32 replace what it says of
    `reports/check.md` and the fixed sentence). Copy every `core/*.mjs`
    again, including the new `porcelain.mjs`, and take `AGREED.md` and `WRITING.md`.
    A host that counts uncommitted files from `git status --porcelain` needs `porcelain.mjs`'s filter to keep
    `agreed.md`, `first-wording/` and `reports/` out of every count; a host that enforces the done mark reads
    `checkRequiredDrafts` from `agreed.mjs` and only checks that `reports/check.md` exists and is non-empty.
    `toc`/`read`/`map` items gain `agreed.older: true` only when the promise's prose contains the fixed sentence
    `It was agreed that <what was agreed>; this is not settled yet.` word for word (with `<what was agreed>` in one
    sentence, even hard-wrapped at single line breaks or inside a list item, never across a blank line); ordinary
    wording never triggers it.
    `spec_review` is listed only with spec on. No command's exit codes changed.
27. **Taken-over agreed lists** (branch `feat/spec-agreed`). Copy every `core/*.mjs` again, `agreed.mjs`,
    `replies.mjs` and `agreed.d.mts`, and take `AGREED.md` with its takeover sentence. `parseAgreed`/`readAgreed` now
    return each line's `chat` and `sections`; `reworded`'s `agreed` adds `sections` and reads each section's chat
    separately (a single header's top-level fields are as before; with several, `unlisted` aggregates readable
    sections' messages with their `chat`). A list taken over from another chat adds its own
    `Replies are message ids in chat <id>.` header before its first new line. No command's exit codes changed.
28. **Fixing simple differences back** (branch `feat/spec-agreed`). Take `AGREED.md` and the updated
    `SPEC_AGREED_PARAGRAPH` with the rest of the mode text: before showing differences (or the card), the chat fixes
    those that only miss an agreed line and are simple to fix when it makes sense, rechecks them through someone
    other than the fixer, and says what it changed back; a user request to see differences first wins. A project
    that copies the prompt paragraph gets the new sentence (150 words at the time; the cap is 180 now). No command or exit code changed.
29. **Agreed-list caps raised** (branch `feat/spec-agreed`). Take `AGREED.md` and the prompt paragraph with the rest
    of the mode text. The caps are 1,500 words for `AGREED.md` and 180 words for each chat paragraph
    (`SPEC_AGREED_PARAGRAPH`, `SPEC_AGREED_PARAGRAPH_OFF`): raise a cap before dropping a word that carries a rule.
    No command or exit code changed.
30. **Check before changing built work; fix only after the check** (branch `feat/spec-agreed`). Take `AGREED.md`
    and the updated `SPEC_AGREED_PARAGRAPH` with the rest of the mode text: a chat taking over work already built
    runs the check before changing any code, whatever the reports say; a chat fixes simple differences only after
    the check has reported; and a difference is not simple, so on the card, when it changes how saved data is kept,
    rebuilds a page or flow, or removes something that was built. No command or exit code changed.

The tools are Node standard library only. Nothing is installed.

1. **Install the extension.** Run `pi-config/install.sh`; agents run the tools from `$core`, never
   from a copy inside the project. A project still holding a copy deletes it. The entrypoints load
   sibling modules, all in `core/`:

   | Module | Role |
   |---|---|
   | `sova-spec.mjs` | Read-only core: `check`, `census`, `foreign`, `scope`, `impact`, `packet` |
   | `packet.mjs` | Packet paging |
   | `toc.mjs`, `read.mjs` | The pull path |
   | `map.mjs`, `where.mjs`, `topic.mjs`, `graph.mjs` | The look views and `impact --near`; `topic.mjs` ranks `where`'s topic rows |
   | `fields.mjs` | The optional record fields and the frame |
   | `official.mjs` | The one rule for whether a draft is official (`drafts`, `prune --official`, a host's own readiness) |
   | `sova-spec-draft.mjs` | Drafts, evidence, promotion, `merge-manifest`, `merge-claims` |
   | `sova-spec-review.mjs` | The review companion |

2. **Set up the merge drivers, once per clone.** Add these two lines to `.gitattributes`:

   ```
   .sova/spec/manifest.json merge=sova-spec-manifest
   .sova/spec/claims/**/*.md merge=sova-spec-claims
   ```

   then:

   ```sh
   git config merge.sova-spec-manifest.driver \
     'node <tools dir>/sova-spec-draft.mjs merge-manifest --root . --base %O --ours %A --theirs %B --write'
   git config merge.sova-spec-claims.driver \
     'node <tools dir>/sova-spec-draft.mjs merge-claims --root . --base %O --ours %A --theirs %B --path %P --write'
   ```

   A format 2 spec (step 14; every spec started since then) adds only the `claims/**/*.md` line and
   the `merge-claims` driver: its `manifest.json` and record files take Git's line merge.
   Two branches that change different records, or different declarations of one claim file, then
   merge without a conflict, and the result doesn't depend on which landed first. One record or one
   declaration changed differently on both sides still stops; a claim file keeps Git's conflict
   markers with both sides' prose. A clone without the drivers gets Git's line merge, as before.
3. **Optional record fields.** A project may add any of these:

   | Field | On | Means |
   |---|---|---|
   | `embeds: [§id]` | any record | surfaces drawn inside it, read whole |
   | `core: true` | any record | part of the always-on frame |
   | `about: [§id]` | notes | the claim a note serves |
   | `notOwned: [§id]` | areas (H1s) | the claims elsewhere that own what a reader might look for in it |
   | `agreed: {by, at, source}` | behaviors and surfaces | who decided, when, and where the go-ahead was given (`source`, a reference; required on a new stamp since the 2026-10-18 round) |

   None is a new kind, label value or top-level key, so an older core loads the same manifest and
   ignores them. A spec with none of them gets the same output it got before. Older draft tools don't
   apply the agreed or field-only promotion rules.
4. **The new commands.** These are read-only:
   - `map [namespace | '<§id>']`
   - `where <path|name> [--token] [--all]`
   - `toc '<§id>' --dir out|in|down|up|mentions`
   - `read '<§id>' [--whole] [--no-frame]`, and `read --frame`
   - `impact '<§id>' --near`
   - `graph --json`
   - `packet --part frame`

   `--budget` applies to scope, packet, toc, read, map, where, impact --near and graph only.
5. **Promotion changes behavior.**
   - It merges per declaration: a conflict is the same declaration, or the gap after one, changed
     differently on both sides.
   - Decisions land on doc-only evidence: notes, sections, agreed records not built yet, and field-only
     changes.

   Re-read `DRAFTS.md` and `PROMOTE.md`.
6. **The mode text.** A project that points its agents at `mode/spec-mode.md` gets the pull reading
   path with this upgrade. Its shell line finds the tools at `<agent dir>/extensions/spec/core`.
7. **No closing lines.** Replies no longer end with an `Also changes:` line and nothing checks one;
   `census.foreignNote` no longer mentions it. Drop the line from your own agent instructions.
8. **The 2026-10-10 round.** Copy every `core/*.mjs` again (step 1), then:
   - **The claims merge driver.** Add the `claims/**/*.md merge=sova-spec-claims` line to
     `.gitattributes` and run its `git config` once per clone (step 2). A clone with only the manifest
     driver still gets Git's line merge for claim files.
   - **New and changed output.** `where --json` gives `notShown` and a `--token --all` hint when it
     hides results, and `file.state: "absent"` for a path that isn't a file; both exit 1 (was 0).
     `draft check` splits `introduced` from `preexisting`; `new` lists files only with `--all`.
     `census --changed --base` leaves out § created in the range.
   - **New commands** (lanes D, E and B2, now on master): `drafts [--days N] [--worktrees]` and `prune
     --approved FILE [--write]`; `agree NAME --id §x… --by WHO --verification TEXT [--write]`;
     `census --changed --related` gives `census.rank`, `census.readFirst` and `census.named`.
   - **Hooks.** The census hooks count only the session's own calls: changes made between calls,
     a worker's included, are silent. They run the census on their own node, and a Claude Code
     worker's settings register `PostToolUseFailure` and `PermissionDenied`. The hook's unread
     line ("Unread § your change landed in: read first …", then "+N more:" and the census command
     that lists the rest) replaces the finishing
     census run by hand; update your agent instructions to read the § marked read first.
   - **Merge recovery.** A spec conflict a Git merge leaves is resolved one way only: `git checkout
     --no-overlay <default branch> -- .sova/spec/manifest.json .sova/spec/claims`, never `--ours`,
     then promote the branch's drafts again (`PROMOTE.md`).
9. **The 2026-10-11/12 round.** Copy every `core/*.mjs` again (step 1), `topic.mjs` included, then:
   - **`where` takes a topic.** Several unquoted words are one query (the same as quoted), and the
     answer adds ranked topic rows in their own section: `type: "topic"` lines (`score`,
     `matched`), `counts.topic`, `topicTerms` and `topicNotice`. Name and path rows, their counts
     and their exits are unchanged, except that a token query with no name match but topic matches
     now exits 0 (was 1).
   - **The mode text.** Step 1 of `mode/spec-mode.md` now finds roots with a multi-word `where`
     first, tries other words once, then `map`. A project that points its agents at
     `mode/spec-mode.md` gets it with this upgrade.
10. **The 2026-10-18 round** (branches `feat/spec-x-census`, `feat/spec-x-merge`,
    `feat/spec-x-notowned`, `feat/spec-x-agree` and `feat/spec-x-unread`, landed on master at a82af2c8, fast-forward, base
    f14dbab0). Copy every `core/*.mjs` again (step 1), then:
    - **Census** (`feat/spec-x-census`). Whole-tree `census` in a Git work tree leaves out what Git
      ignores and reports it as `census.ignored` with a `census-ignored` note; tracked files always
      count. Nothing to configure.
    - **Claims merge** (`feat/spec-x-merge`). The merge driver lines don't change. Two branches that
      changed different bullets, rows or paragraphs of one declaration now merge cleanly. A claim
      file still in conflict has Git's markers around the whole blocks both sides changed.
    - **`notOwned`** (`feat/spec-x-notowned`). Changed output: `map` prints one new line, `doesn't
      own: no area here carries notOwned`, until an area record carries `notOwned: [§id]`; then each
      area gets a `doesn't own` line and the JSON `counts.notOwned`, and `read`/`toc` of that area's
      H1 print the line (`notOwned` in JSON). Nothing else changes. To adopt it, add `notOwned` to
      each area's record in a draft and promote it on `--doc-only` evidence (`--commit` or
      `--snapshot` for an agreed record that maps code). The mode text names `notOwned`-only among the
      doc-only cases.
    - **`agree` needs a source** (`feat/spec-x-agree`). Pass `--source <ref>`, a reference to where the person agreed (a
      message, a review comment, a meeting note), or have the agent's runtime set `SPEC_AGREE_SOURCE`. Without
      either, `agree` exits 1 (`agree-unsourced`) and writes nothing. Scripts that call `agree` must add
      one.
    - **Promotion refuses a new unsourced `agreed`** (`agreed-unsourced`). Stamps already in your current
      spec stay valid as they are; an unpromoted draft holding a hand-written or older `agree` stamp is
      restamped with `agree --source …` before it promotes.
    - **The mode text.** A project that points its agents at `mode/spec-mode.md` gets the changed agree
      sentence with this upgrade.
    - **`agree` takes a reference** (`feat/spec-x-integration`, 2026-10-19). A source is
      `scheme:locator` with no spaces (a URL, `chat:c1#m3`, `pi-session:<session id>#<entry id>`); a
      description is refused (`agree-source-not-reference`), at promotion too for a hand-written stamp. While
      `SPEC_AGREE_SOURCE` is set, omit `--source`: a different one is refused (`agree-source-mismatch`).
      Scripts passing a free-text `--source` change it to a reference.
    - **`agree` resolves pi-session references** (`feat/spec-x-integration`, 2026-10-19). A
      `pi-session:` source must name a user message in a session file under `$PI_CODING_AGENT_DIR/sessions`
      (`agree-source-unresolved`, `agreed-source-unresolved`); other schemes are form-checked only. A runtime
      that spawns workers sets `SPEC_AGREE_GIVEN` beside `SPEC_AGREE_SOURCE` (empty for none); a worker given
      none refuses `--source` (`agree-source-not-given`).
    - **`map --json` area lines** (`feat/spec-x-integration`, 2026-10-19). `labels` counts are flat
      (`{accepted: 6, reviewed: 4, verified: 2}`; `unlabelled` only when non-zero), area lines drop
      `namespace` (take it from the id) and carry `whatSource` only when it isn't `prose`. A script reading
      `labels.authority`/`labels.evidence` or `namespace` from `map` changes; the text is unchanged.
    - **The unread line** (`feat/spec-x-unread`). `census --changed --related` rank rows gain `fanIn`
      and `relevance` and are ordered by relevance; `readFirst` holds up to 10 (was 5) at relevance ≥
      0.036 or stale. A hook of your own that parses the unread line reads "; lower-ranked: <command>"
      (was "; +N more: <command>") and "none read first; lower-ranked: <command>" (was "N unread:
      <command>"): no count.
11. **The 2026-10-22 mode text** (branch `feat/spec-lands-with-code`). Copy `core/sova-spec-draft.mjs` again
    (step 1). A project that points its agents at `mode/spec-mode.md` gets the new rule: a branch isn't
    done or ready to land until its drafts are promoted on it, and the go-ahead to build or merge covers
    committing them. A merge process of your own that promoted drafts at landing stops doing so; one that
    removed worktrees should keep a copy of their unpromoted drafts first. New: `prune --official [--from
    DIR]` deletes only drafts the tool confirms are already official.
12. **Records beside each claim file** (2026-10-26, branch `feat/spec-store`). Copy every `core/*.mjs` again,
    `layout.mjs` (and `layout.d.mts` for TypeScript callers) included. Nothing else is required: format 1
    specs keep working, byte for byte. To move to per-area records, run `sova-spec-draft.mjs migrate
    --root . --json`, then `--write` (and `--drafts` to convert open drafts) in a tree with `.sova/spec`
    committed, add `!/claims/**/*.json` to `.sova/spec/.gitignore`, and commit `.sova/spec` as one commit.
    Scripts that read records from `manifest.json` switch to `sova-spec.mjs records --json` (or import
    `layout.mjs`). A merge process of your own that runs `merge-manifest --write` on a `manifest.json`
    conflict should also run it on a conflicted `claims/**/*.json`, and stage the `files` it lists.
13. **One rule for official drafts** (branch `feat/landing-dependable`). Copy `core/official.mjs` with the
    tools (step 1). Promotions now record `claims` in their receipt; nothing else changes shape. A merge
    process of your own that judged drafts by `promotedConflict` gets fewer false hand-backs; one that reads
    `draftSha256` from `prune --official --from` reads the name instead. A process that holds work until a
    draft is official reads the `drafts` row's `official`, never its state or lists; `prune --official`
    without `--from` now keeps drafts as `pending`, `empty` or `unreadable`, without `draftSha256`.
14. **New specs start in format 2** (2026-10-26, branch `feat/spec-convert`). Copy
    `core/sova-spec-draft.mjs` again (step 1). Nothing is required of an existing spec: it keeps its
    format until you run `migrate`. A project with no spec now gets format 2 from its first `new`: its
    records go in `claims/<path>.json` beside each claim file, so if `.sova/spec/.gitignore` denies
    everything under `claims/` but `*.md`, add `!/claims/**/*.json`; give it only the `merge-claims` line
    of step 2. Converting an existing spec (step 12): in the same commit, drop any
    `.sova/spec/manifest.json merge=sova-spec-manifest` line from `.gitattributes` and keep the
    `merge=sova-spec-claims` one; branches from before the conversion still carry the old line, so their
    next merge of the default branch stops with a conflict that `merge-manifest --write` finishes. With
    the spec mode on, the census note calls the converted files a direct write to the current spec; they
    are `migrate`'s, so commit them as its `next` says. Instructions of your own that tell agents to edit
    records in `manifest.json` now point at the `.json` beside each claim file.
15. **The 2026-10-26 split mode text** (branch `feat/spec-slim`). The spec extension ships a new file,
    `spec/WRITING.md`, beside `PROMOTE.md`; `install.sh` links the whole `spec` directory, so it arrives
    with the tools. A project that points its agents at `mode/spec-mode.md` now gets only the short
    finding-your-way part. Its own agent instructions must also name the writing procedure, before
    behavior-changing edits: `$core/../WRITING.md` for the installed copy, or the path in this repo, as
    Sova's `AGENTS.md` does. Without the mode on, nothing hands it over. With the mode on, the first
    `[spec census]` note carries it once. A hook of your own that parses census notes sees it after the
    digest, from its `Writing procedure (once` head.
16. **The size cap and the retired assessment tool** (2026-10-26, branch `feat/spec-size`). Copy every
    `core/*.mjs` again and delete `core/sova-spec-assess.mjs` from any copy. `check --json` declarations
    gain `bytes` and its `counts` gain `cap`/`overCap`; `draft check` may list `declaration-over-cap`
    warnings and `promote` gives `sizeWarnings`. No exit code changes. A project that wants another cap sets
    a top-level `declarationCap` (bytes) in `manifest.json`. A script that ran `sova-spec-assess.mjs` or
    passed `readPolicy: "assessment"` to `createInspection`/`inspectDraft` loses it: use the review tool.
17. **Landing makes drafts official** (branch `feat/spec-land`). Copy every `core/*.mjs` again. A merge process
    of your own runs `sova-spec-draft.mjs land --commit <branch head> --by <who> --verification <text> --write`
    in the branch's worktree after its checks pass and before merging, and commits exactly the `paths` it
    returns with the `commitMessage` it returns; when it exits 1 nothing was written: hand the branch back
    with its `findings`. Chats record a note per promise (`evidence --note`) instead of evidence and
    promotion; `agree` no longer promotes, so a project with no landing step runs `land --write` once before
    its last commit. Scripts parsing `Landing specs`, `docs not promoted`, `agree-not-promoted` or the
    orphaned-evidence warning change.
18. **The `spec` tool sentence** (2026-11-05, branch `feat/sova-modes`). A project that points its agents
    at `mode/spec-mode.md` gets one more sentence: "A `spec` tool, if offered, runs these same reads
    without a shell." Outside Sova no such tool is offered and the shell line works as before; nothing to
    copy. A hook of your own that counts `sova-spec.mjs read` in shell commands may also count a `spec`
    tool call with `op: "read"` (`specToolReadCommand` in `mode/spec-guard.ts`).
19. **`$SOVA_SPEC_CORE` names the trusted tools first** (2026-11-12, branch `feat/sova-owns-modes`). A project
    that copies `mode/spec-mode.md`'s shell line into its own agent instructions or scripts takes the new line:
    `core="${SOVA_SPEC_CORE:-$core/extensions/spec/core}"` as its last assignment. With the variable unset it
    resolves as before. A host of your own that runs chats may set it to the tools it ships, and should not pass
    it to a machine where that path doesn't exist. A script of yours that resolves `$core` itself reads
    `SOVA_SPEC_CORE` first too (`coreDir` in `mode/spec-guard.ts` does).
20. **Split topics** (2026-11-20, branch `feat/spec-search-ranker`). Copy every `core/*.mjs` again, the new
    `parts.mjs` included. Nothing changes for a spec with no split topic. A claim you split stays findable as one
    topic only in the shape §tools.spec/split-topics names. Its prose ends in one `- §part — <its heading>` line
    per part, and the parts are declared right after it as H2s it requires. Run `check` and fix any
    `split-summary-broken`. Scripts reading `where --json` may see `part` and `parts` on rows, and `census
    --json` rank rows may carry `part`, `parts` and `files`. The unread line may read "§U (best part §P)".
21. **Drafts never land on the main branch** (2026-12-06, branch `feat/spec-drafts-never-land`). Copy every
    `core/*.mjs` again. A merge process of your own passes `land --draft <name>` for each of the branch's own drafts
    (one it carries uncommitted, or adds or changes since it left the target), never an old draft the target
    already has, and keeps the target's `.sova/spec/drafts/` exactly in what it merges. `new --write` in the main
    checkout on the default branch may now write an untracked `.sova/spec/drafts/.gitignore` (never committed); a
    script that lists the drafts folder skips dot entries already (`.lock`, `.txn`). A project that points at
    `WRITING.md` picks up one changed line (drafts may be committed on a branch; on the default branch they stay
    uncommitted).
22. **Freshness and the kept check** (2026-12-11, branch `feat/spec-freshness`). Copy every `core/*.mjs` again, the new
    `checks.mjs` and `freshness.mjs` included (and `checks.d.mts` if a TypeScript host imports the check reading), and
    `layout.mjs`/`layout.d.mts` for its new `recordsIn`. A reader of `check`'s freshness sees a change made on a branch
    dated at the merge that brought it in, not at the branch's own commit.
    Nothing to change elsewhere: a spec with no `checks/` reads every promise `unchecked`, and a tree without Git
    reads every promise `unknown`. `check --json` gains `freshness` and `checks`, `map --json`'s `counts` gain
    `freshness` and `gaps.unbackedChecks`, and every claim line of `map`, `where`, `toc` and `read` gains `marks`;
    no exit code changes. A landing now writes `checks/<area>.json` beside the records and lists those files in
    `paths`: commit them with the spec. Your first `check` shows most promises out of date, because none was dated
    before; nothing is refused for it. A project that points at `WRITING.md` picks up one rule (a decision rewrites
    the promise it changes where it lives) and loses the hand-relabelling sentence about `evidence`.
23. **Decisions and test names** (branch `feat/alignment-spec-pilot`). Copy all of `core/*.mjs`
    together (including `named-tests.mjs`) and `WRITING.md`. No data migration: readers add
    `decisions` only for records that have them. Whole-record checks still bind on an exact
    match. Readers use `withRecordTests` to include names on records even before a new writer
    has added them to check data. A check file may now hold a
    `tests` key beside its promise ids (names and observed results); an older reader ignores it and an
    older writer keeps it. A script of yours that calls `readCheckFile` or `writeCheckFile` must
    expect a thrown error with code `checks-not-a-directory` where the path runs through a symbolic
    link, and one that reads checks should read `readCheckData(...).problems` too.
24. **Tradeoffs and attribution** (branch `feat/spec-tradeoffs`). Update every copy of `core/*.mjs`
    together and take `WRITING.md` before writing any new decision fields or the `delegated` basis:
    older tools reject them. No migration or backfill. `read --json` now returns current decisions
    newest first, not a recent slice of the whole list. For replacement history use `read --history`,
    separate from `--whole`. Don't write derived `replacedBy` back into records. `where` and `toc`
    references are current too.
    A `where` topic row can carry `because` for matches on decision text or a named test.
25. **The agreed list** (branch `feat/spec-agreed`). Copy every `core/*.mjs` again, the new `agreed.mjs` and `replies.mjs`
    included (and `agreed.d.mts` if a TypeScript host imports it), and take `AGREED.md` together with `WRITING.md`, which now
    names it. No data migration, and no existing command's exit codes change: a draft with no `agreed.md`, `first-wording/` or
    `reports/` is an ordinary draft. A project that points its agents at `WRITING.md` without the mode sends its chats to `AGREED.md` too; its
    hand-out to workers is Sova's, so elsewhere the chat pastes the list and the promises into each brief. A merge process
    of your own reads and copies only a draft's own files (`draft.json`, `base/`, `spec/`, `evidence/`) and never deletes the
    rest of its folder. In a project that keeps drafts in Git, `first-wording NAME --write` writes an untracked
    `.gitignore` in that draft's folder ignoring `agreed.md`, `first-wording/`, `reports/` and itself; never commit
    it, `agreed.md`, `first-wording/` or `reports/`.
26. **The card of differences is marked** (branch `feat/spec-tab-layout`). Copy every `core/*.mjs` again (`agreed.mjs` and
    `sova-spec-draft.mjs` go together) and take `AGREED.md` only with an `align` tool that knows `differences`: an older one
    refuses the field. Nothing to migrate.
27. **Differences after the done mark** (branch `feat/spec-tab-layout`). Take `AGREED.md` with an `align` tool that knows the op
    `fix`. A chat handed the older text keeps it until its next compaction: it goes on waiting for the card's answers before it marks
    done and records no `fix`, which stays valid. Nothing to migrate.
31. **Reviews in place of the end check's report** (branch `feat/promise-reviews`). Take `AGREED.md` and `WRITING.md` only where
    `spec_review` takes the ops they name (`plan`, `take`, `begin`, `report`, `again`, `write_open`, …) and `align` takes
    `finding` and `outcome`: Sova's server keeps the record they write to. Elsewhere keep the older two, or do the
    comparison without them. A chat handed the older text keeps it until its next compaction. Promises that carry the old
    fixed sentence need nothing: it is ordinary text until they are next reworded. A done mark of your own stops looking for
    `reports/check.md`.
32. **Open differences on a record** (branch `feat/promise-reviews`). Copy every `core/*.mjs` again together: older tools don't know
    `openFindings` and don't join two sides' lists by their ids. Nothing to migrate, and no new merge driver line. A reader of
    your own takes `open` for "differs from what was agreed" and stops looking for the old fixed sentence. Delete a copied or
    linked `core/open-difference.mjs` and `.d.mts`: they are gone (d32ea78f7), and nothing imports them. A host
    that called `checkRequiredDrafts` asks `isOpenDraft` and looks for `agreed.md` and `first-wording/` itself.
33. **A refresh keeps what only the folder has official** (branch `feat/promise-reviews`). Copy every `core/*.mjs` again together.
    `refresh` answers a new list, `kept`, with why in `keptWhy`; no exit code changed and nothing to migrate. A host that holds a done
    mark for a review must not take `isOpenDraft` for "has landed": a draft made official in its own branch isn't open any more,
    and nobody reviewed it. Ask the default branch's committed spec. Take `AGREED.md` and `WRITING.md` with it: both put the
    review before `land`.
