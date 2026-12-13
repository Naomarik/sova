# §app/team-briefing — Settings → Experimental's team briefing switch
> Part of the Sova design spec · [overview](../design/overview.md)

One switch and one choice in Settings → Experimental decide how a team starts: off (the default),
a team is created exactly as before; on, its members start with their role and its coordinator
writes each member's brief (§app.teams/briefing). What the switch turns on is that claim's; this
one is the setting itself — where its one value lives, what a save writes, what the screen shows,
and what "off" promises.

It has one source, `<agent dir>/team-briefing.json`, read by the subagents extension where a team is
created and by Sova's server for the screen, following `team-defaults.json`'s precedent: Sova's own
settings file holds nothing of it, and no pi-config module reads Sova's settings file. The screen and
the server reach it through the same module (`pi-config/extensions/subagents/briefing.ts`), so there
is one parse and one write, and the wire's two mode words are the file's two words.

## §app.team-briefing/switch — Off until turned on, and one value for both readers

Settings → Experimental has a switch, **Team briefing**, with its hint
(§design.copy-deck/settings-experimental), stored as `on` in `<agent dir>/team-briefing.json`:

```json
{ "version": 1, "on": false, "mode": "all" }
```

- **Off** (the default, and what a missing, unreadable or foreign-shaped file reads as): every
  screen and every team is today's, byte for byte — `team_create` takes a task per member as it does
  now, each member's first message is that task plus the team header, every member's process starts
  at creation, and no member is ever waiting for a brief. No row, count or transcript of such a team
  is touched by this feature.
- **On**: a team is created from roles alone and its coordinator briefs it (§app.teams/briefing).
- **A switch, never a snapshot.** Nothing about a team, a member or a transcript is rewritten by
  turning it off or on: a team created while it was on keeps its waiting members and their word, and
  one created while it was off is unaffected. The value is read when a team is created, so a save
  takes effect at the next team a chat creates — and the chat-side text that describes teams is
  re-read on that chat's next turn.
- **The screen reads the file.** `GET /api/settings` carries `teamBriefing: { on, mode, file, error? }`
  beside the Experimental switches (which stay booleans, antigravity only), and `PUT /api/settings`
  takes `teamBriefing: { on?, mode? }`: only the keys it names change, the rest of the file is kept,
  and it is written whole and atomically by the extension's own writer. A file that exists and
  cannot be read is never overwritten by a save: the PUT is refused with the reason
  ("The team briefing setting can't be saved: {reason}"), nothing else in the same request is
  written, and the screen keeps the file's path (`file`) and its last saved value.
- **Refused shapes.** A `teamBriefing` that isn't an object, an `on` that isn't a boolean, or a
  `mode` that isn't `"all"` or `"one"` is a 400 naming the key; an unknown key inside the file
  (`version` and `on` and `mode` are the only ones) makes it malformed, which reads as off and
  refuses a save until it is fixed or deleted.
- **A member with no instruction yet reads honestly** while this is on: its row says **Waiting for
  brief** and never Working, its team's section head counts such members, and it is never counted as
  working (§app.subagents-pane/worker-rows); its transcript has no stamped first message — its role
  is standing text — so it stays empty until the coordinator's brief is its first row
  (§app.subagents-pane/transcript-view); and across a restart a member that never ran comes back
  **Restored**, never **Interrupted** (§app.worker-restore/restore).

## §app.team-briefing/mode — All at once, or one member at a time

The same tab has one choice for how a coordinator briefs, stored as `mode` beside the switch
(`all` the default):

| Value | On screen | What the coordinator does |
|---|---|---|
| `all` (the default) | All at once | Writes every member's brief in its first turn, so the team starts together. |
| `one` | One at a time | Writes a member's brief when the work needs one, so a later member can wait. |

- It is shown only while the switch is on (§design.copy-deck/settings-experimental); it is saved with
  it, and a stored mode with the switch off is kept, unread, for when it is turned back on.
- **A team keeps the mode it started with.** It is read once, when a team is created, and belongs to
  that team from then on; it changes what the coordinator is told to do (§teams.defaults/coordinator)
  and nothing else, and changing it never changes a team that already exists. It is recorded with the
  team (its create entry), so a reload keeps it, and `team_add` and a successor follow the team's
  mode, never the setting as it stands then.
- A missing or unknown stored mode reads as `all`; a save naming another value is refused as above.
