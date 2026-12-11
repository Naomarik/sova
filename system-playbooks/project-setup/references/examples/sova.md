# Worked example: Sova's own setup, and a Change Setup on it

Sova is a set-up project: its `.sova/project.json` declares every half, and its own config folders under
`.sova/playbook-config/` add to Sova's general methods. A Setup chat on it is always a **Change Setup**.
Read the files themselves before you rely on a line here: they are what runs, this page is how to
read them.

## What it declares, and why each part is there

**Services** (kept, never changed by a pipeline change): three `setup` steps (`mise-trust`;
`node-modules`, `scripts/copy-node-modules.mjs`: one step that copies the main checkout's `node_modules`
with `scripts/copy-tree.mjs`, then runs `pnpm install --frozen-lockfile` in the copy so a test copy
runs its branch's packages (downloading what the shared store lacks), keyed on `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `package.json` and both scripts; in the merge queue's landing copy
(`SOVA_VERB=merge`) it skips that install, leaving `merge.install` the one place a Land installs; `agent-dir`, the copy's own hermetic `.agent`), and one service, `server`
(`pnpm run dev:hermetic`, port base 4810 stride 10, ready on `/api/health`). Its slot 0 **adopts**
`sova-runtime.service`: the live server, which Sova only reads; `up`, `down`, `reset` and `teardown`
of slot 0 are refused, and you never restart it. `test` is `node scripts/run-tests.mjs` with the
smoke selection `shared/project-contract.test.ts`. `share: {"allow": false}`.

**Landing** (`merge`): target `master`, `push: true`, the review kit `.sova/playbook-config/review`, and an
offline install keyed on `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json`
(`pnpm install --frozen-lockfile --offline`). Ten required checks, in this order: `typecheck`,
`unit` (`rerun: true`), `integration` (the landing set: `--integration --landing --base
${merge.base}`, `rerun: true`), `extensions` (only the changed extensions' suites), `playbook-tests` (each changed user playbook's
own `tests/`), `spec-replay` and
`statecharts` (each skips itself unless its paths changed), `build`, `spec`, `leak-scan`. Two
optional: `e2e` (a build, then the browser walkthroughs named by the pick's `select`) and
`integration-group` (`--integration --picked-groups`: one slow group per pick; with none picked, as in a
trial, the slow groups a landing runs for the branch's changes, or Skipped "no slow group applies to
this branch's changes"). The heavy test checks run under `scripts/nice.mjs`, at
lowered CPU priority, so a landing never starves the live server. Every limit is at most 1800 s. No
`regenerate`: Sova declares no regenerated files, so every conflict goes to the merge thread.

Why it reads this way: fast, broad checks first (a typecheck fails in a minute, before a 25-minute
suite); checks that would be wasted on most branches skip themselves from `$SOVA_MERGE_CHANGED`
instead of being optional, so they still run when their paths change without anyone picking them;
truly slow, path-specific work is optional and run by a folder rule.

**The merge thread's additions** (`.sova/playbook-config/merge-queue/`): what is worth noting on a Sova
landing (`references/noting.md`), what each check costs and when to add one (`references/picks.md`),
and "When the queue is idle", the one place anything restarts Sova (`scripts/restart-sova.mjs`). The
folder rules live in `.sova/project.json` (`merge.rules`: path globs → a check id, an optional
`select`, a `why`). A new optional check gets its rule in the same branch, or it runs only by the
thread's judgement.

**Releases** (`release`): the playbook `.sova/playbook-config/release`, tag `v${version}`, `semver`, the one
channel `stable` (the installer follows it), a release commit, and seven release-only checks declared
in the section itself (`release-notes`, `release-integration` with every group, `release-extensions`
with every suite, `release-spec-replay`, `release-site`, `release-spec`, `release-leaks`; what each
covers: `.sova/playbook-config/release/references/checks.md`). `release.json`: `version`, `notes`, `bump`,
`stamps`, `docs`, `commit` before publish; `try-live` (held: the operator applies the release on the
live server, then Continues); after publish `release-page` (`gh release create --verify-tag`) and
`outside-checks` (held); `release-page-withdrawn` after a Withdraw.

**Deploy** (`deploy`): one target, `site` (the landing page and docs on Cloudflare Pages), on `master`,
`releases: "only"`, `requires: {tests: "none"}`; credentials `cloudflare` (`tool-login`, checked by
`wrangler whoami`) and two `env` credentials (`SOVA_SITE_PAGES_PROJECT`, `SOVA_SITE_VIDEO_DIR`)
checked by the release driver's `env-set`; build `video`, `install`, `site`; one step `pages`; a
`verify` of the public site; rollback `redeploy-previous`.

`project-setup.mjs draw` draws all of it; `check --base master` passes, with one note it carries over:
the site target's verify URL (and its `site` build step's `SOVA_SITE_URL=` argument) name the public
site's address literally, and the deploy lint flags the verify URL (a public site's own address is not private; changing it to a `${host.…}` name is
the user's call, never a side effect of another change).

## A Change Setup, step by step

The user opens Change Setup from Settings → Merge Queue. The merge queue is set up, so the chat opens
quietly (`## How this chat opens`): you do nothing until they write. They pick Change the Merge Checks
and finish its sentence: "Check that the docs site still builds when a branch touches it, not only at
release time."

1. **Read the note's blocks**, then say in a sentence or two what you understood and what you'll look
   at. No drawing of the current setup: the user saw it on the card, and didn't ask for one.
2. **Investigate.** The site is `site/` (Astro, its own `pnpm-lock.yaml`, build = `astro build` plus
   its docs leak check). It already runs at release as `release-site`
   (`sova-release.mjs site-check`: an offline-first install of `site/`, the build, then checks on the
   built landing that are about the release). `merge.install` doesn't cover `site/pnpm-lock.yaml`.
3. **Measure in your worktree.** Run the site's install and build as a check would, from the
   worktree's root with the clean environment (`investigate.md`), cold then warm; note whether the
   install needs the network (a cold store does) and whether `site-check`'s release-specific checks
   pass on master between releases. Record the argv, both times and the exits.
4. **Ask** (one interview), each with your recommendation:
   - required or optional: recommend **optional**, picked by a map rule on `site/**` and `docs/**`,
     since most branches never touch the site and the build costs minutes;
   - which command: recommend a landing check that installs offline and builds only
     (`pnpm --dir site install --frozen-lockfile --offline`, then `pnpm --dir site run build`, in a
     `scripts/merge-checks/` script that writes `SOVA_OUT` and skips with a reason when nothing under
     its paths changed), because `site-check`'s release-tag assertions belong to a release;
   - its limit: twice the warm time you measured.
5. **Draw the change**: `draw --worktree --base master` after writing, the "Optional checks" and
   "Folder rules" rows marked changed.
6. **Write on your branch**: the check appended to `merge.checks` (`optional: true`), its script,
   a rule in `merge.rules` and a line in `.sova/playbook-config/merge-queue/references/picks.md`. Nothing else changes: the services half, the release and the deploy stay byte
   for byte.
7. **Check**: `fmt`, then `check --base master` (exit 0; the carried-over deploy note stays a note);
   commit by explicit path.
8. **Trial**: `merge.try` on your branch's head, then end your turn until its wake. The trial runs
   every merge check in full, optional ones too, as though every file changed, so the new check
   builds the site there even though its script skips on a landing that doesn't touch `site/`. A
   failed step: read `merge.logs`, fix, commit, try again.
9. **Propose**: the drawing, what you measured, the trial's result (the new check's time in it), the files changed, and that Land is on the branch now that its head passed; once it lands, the next landing that touches the
   site builds it.

## A landing review on Sova

The user picks Review How Landing Is Going. You change nothing until they pick fixes
(`references/review.md`).

1. `merge.history` (the last 30 days). Quote its headline numbers; where `eventsFrom` is later than
   the period's start, say the counts start there.
2. Open the worst cases of each section (`merge.status {entry}`, `merge.logs {run, step}`,
   `merge.events {entry}`) and read what the thread wrote on them.
3. Read master's `merge` section and `.sova/playbook-config/merge-queue/PLAYBOOK.md`: its
   "Conflicts: Sova's usual cases" and "Failures: Sova's usual causes" are where Sova's conflict rules
   and failure hints already are, and `references/picks.md` what each check costs.
4. Sort each finding by the map, against what those files already say:
   - `pnpm-lock.yaml` conflicts are **never** regenerated files: the lockfile is an `install` input,
     and the notes already send them back to the chat ("merge master and regenerate the lockfile on
     the branch"). If they recur, the finding is how often, not a new rule.
   - `shared/commands-ids.json` and `scripts/test-groups.mjs` conflicts are hand-written lists the
     notes already settle (list extensions): say whether the thread followed the rule in the cases;
     a rule missed is the thread's, not a new rule's.
   - A file that conflicts again and again and that a script writes (its header says so, nobody edits
     it by hand): a candidate for `merge.regenerate`, only if every conflicted file in its cases is
     such a file. Ask; measure the command; it needs a `.sova/bin/` script only if the user agrees.
   - The thread picking `e2e` or `integration-group` by hand for the same paths: a folder rule in
     `merge.rules`.
   - A test red on master or flaky: a hint under "Failures", the `unit` or `integration` check's blame
     settings as they are (both already `rerun`), and a brief for a coding chat. Never a skip.
   - Cards waiting on the user, a full `/tmp` (the machine's), a queue step that misbehaved (Sova's):
     not setup's.
5. Write the landing review, ask which fixes to write, end your turn. Each picked fix: drawn or shown,
   on a fresh `setup-<what>` branch, `fmt`, `check --base master`, a trial when it changes a setup
   section, proposed; it lands on the user's Land.

Never in this example: editing `.sova/project.json` on master, calling `merge.setup`, restarting or
applying the live server, running `site-pages` or any deploy step, touching the release's own
`release-site` check without the user's word.
