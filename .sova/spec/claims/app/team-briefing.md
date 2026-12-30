# §app/team-briefing — Team briefing is Sova's standard way a team starts
> Part of the Sova design spec · [overview](../design/overview.md)

Team briefing is Sova's standard way a team starts: a member named without a task starts with its
role alone and waits for its coordinator's brief, while a member named with a prompt starts with
that task as before, and an agreed-list team sends the chat's tasks to its coordinator
(§app.teams/briefing). There is
no on/off switch and no per-computer flag. One normal setting decides how the coordinator briefs —
**How the coordinator briefs**, All at once (the default) or One at a time (§app.team-briefing/mode).
It is saved per computer and read when a team is created. The old Experimental switch is gone; its
old file's saved values are ignored and left on disk (§app.team-briefing/switch).

The setting lives in a normal settings store on this computer, read by the subagents extension
where a team is created and by Sova's server for its Settings screen, following `team-defaults.json`'s
precedent: Sova's own settings file holds nothing of it, and no pi-config module reads Sova's
settings file. The screen and the server reach it through the same module in the subagents
extension, so there is one parse and one write, and the setting's two words are `all` and `one`.
The old file `<agent dir>/team-briefing.json` is read only for the mode carry-over below and is
never written, rewritten or deleted.

## §app.team-briefing/switch — Always on, with no switch; old saved choices are ignored and left

Team briefing has no on/off switch in Settings: every new team starts briefed (§app.teams/briefing).
Settings → Experimental no longer shows **Team briefing** or its order choice; Experimental keeps
Antigravity (Google) only (§app.settings-dialog/experimental). The old per-computer choice in
`<agent dir>/team-briefing.json` no longer turns anything on or off:

```json
{ "version": 1, "on": true, "mode": "one" }
```

- **A computer that had the feature off gets the new default.** A missing file, a saved `on: false`,
  or any other foreign or unreadable old file leaves team briefing on: every new team is briefed,
  All at once unless the normal setting says otherwise (§app.team-briefing/mode).
- **A saved One at a time carries over, only when the switch was on.** When the old file had
  `on: true` and `mode: "one"`, that deliberate choice is read as the normal setting's initial
  value, so new teams on that computer use One at a time until you change the setting. A file with
  `on: false` never had its mode in use, so it reads as the default All at once. Old on/off values
  are otherwise ignored.
- **The old files are left on disk.** `<agent dir>/team-briefing.json` is never rewritten or deleted
  and no migration changes it; once the normal setting has its own saved value, that value wins and
  the old file is no longer needed for anything. `<agent dir>/align-worker-card.json` is ignored
  entirely and likewise left in place (§chat.alignment/worker-handoff).
- **Older pages and clients are tolerated.** `GET /api/settings` stops returning the retired
  `teamBriefing` field. `PUT /api/settings` accepts an old body that still names `teamBriefing` (or
  `experimental.alignWorkerCard`), ignores those keys without an error, and writes the rest
  normally.
- **A team keeps the way it started.** Nothing can rewrite a team that already exists: a team
  created before this change keeps its recorded briefing and its members as they started — a team
  recorded with no briefing (the old off default) keeps its assigned-task members, a team recorded
  One at a time finishes One at a time, and a running member keeps what it started with
  (§app.teams/briefing).
- **A member with no instruction yet reads honestly**: its row says **Waiting for brief** and never
  Working, its team's section head counts such members, and it is never counted as working
  (§app.subagents-pane/worker-rows, §app.subagents-pane/worker-status); its transcript has no
  stamped first message — its role is standing text — so it stays empty until the coordinator's
  brief is its first row (§app.subagents-pane/transcript-view); and across a restart a member that
  never ran comes back **Restored**, never **Interrupted** (§app.worker-restore/restore).

## §app.team-briefing/mode — How the coordinator briefs: a normal setting, All at once by default

**How the coordinator briefs** is a normal setting on the Settings page, not in Experimental, saved
per computer with two choices and their hints (§design.copy-deck/team-briefing-mode): **All at
once** (the default) or **One at a time**. It is read when a team is created; changing it takes
effect at the next team a chat creates and never changes a team that already exists.

| Value | On screen | Hint | What the coordinator does |
|---|---|---|---|
| `all` (the default) | All at once | The coordinator briefs everyone in its first turn, except a member waiting for an answer that would change its work. | Writes every member's brief in its first turn, so the team starts together, except a member waiting for an answer that would change its work. |
| `one` | One at a time | It writes a member's brief when the work needs one, so a later member can wait a while. | Writes a member's brief when the work needs one, so a later member can wait. |

- **A team keeps the mode it started with.** It is read once, when a team is created, and belongs to
  that team from then on; it changes what the coordinator is told to do (§teams.defaults/coordinator)
  and nothing else, and changing the setting never changes a team that already exists. It is
  recorded with the team (its create entry), so a reload keeps it, and `team_add` and a successor
  follow the team's mode, never the setting as it stands then. A team recorded One at a time before
  this change stays One at a time; a team recorded with no briefing (the old off default) keeps its
  assigned-task start.
- **What an old file carries over.** A computer whose old `<agent dir>/team-briefing.json` had
  `on: true` and `mode: "one"` starts the normal setting at One at a time; every other old file
  (missing, `on: false`, `mode: "all"`, or unreadable) starts it at the default All at once. Once the
  normal setting has its own saved value, that value is what new teams use.
- A missing or unknown stored mode reads as `all`; a save naming another value is refused as any
  setting's validation refuses a value it doesn't take.
