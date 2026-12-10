# §design/copy-deck — Copy deck
> Part of the Sova design spec · [overview](overview.md)

These are the exact strings to use. `{…}` is a value. Machine facts (paths, pids, model ids,
times) go in `<code>` or `.text-mono`. `~` stands for `$HOME` in displayed paths: this computer's
home folder as its Sova server reports it, known before the session list first paints
(§app.shell/home-folder); until it is known, paths show in full. Another host's paths are
shortened with that host's own home only where §mesh.remote-sessions/host-picker says so, and a
Remote target's paths never are. The merge queue's
words, in the composer, the session pane, the chat's queue cards and the project page, are one table
(§design.copy-deck/merge-queue). The Lookbook's Setup card and its open view on a phone have theirs in
§design.copy-deck/lookbook-setup.

## §design.copy-deck/sidebar — Sidebar

| Where | Copy |
|---|---|
| Pane resizer (§app/shell) | `aria-label` "Resize the sessions pane" · `title` "Drag to resize · Double-click to reset" — the title is the only place the two gestures are named, and it is pointer-only copy for a pointer-only control |
| Search label (visually hidden) | Search sessions |
| Shut-down chat with a job running (§app.background-jobs/pane) | `job running` |
| Search placeholder | Title, folder, or tag (model still matches; the placeholder must fit the 320px field) |
| Count (visually hidden: the search field's description and live region, never printed) | `{n} sessions` · filtered: `{visible} of {total} sessions` |
| Search field (toolbar line, always shown, §app.session-list/search) | `/` focuses it · Esc clears the query, then on an empty field leaves it for the list · Clear Search `×` (`aria-label` "Clear Search") while there is a query |
| Row TUI chip (rail) | `TUI`, static, no dot · `aria-label` (replaces the visible word in the accessible name): "Open in a TUI. Pid {pid}, status {status}." · `title`: "Open in a TUI · pid {pid} · {status}" · tap: the `title` as a toast |
| Row Busy dot (rail) | wordless, pulsing · `aria-label` and `title`: "pi is replying in this session", or while its request waits on a provider's limit the waiting sentence, "Waiting for zai · 5 of 5 in use" (§app.provider-limits/waiting-shown) · tap: the same as a toast |
| Row worker count (rail) | `{n}` + worker icon · `aria-label` and `title`: "{n} subagents working now" |
| Row link hidden suffix | ", open in a TUI" · ", pi is replying in this session" (waiting: ", Waiting for zai · 5 of 5 in use") · ", {n} subagents working now" |
| Folder head, an agent at work in it | Busy's dot, wordless, pulsing · `title`: "An agent is working in this folder" · hidden clause in the heading: ", an agent is working here" |
| Row unread dot (line 1) | wordless accent dot · hidden: "New activity. " |
| Row turn-error mark (line 1, in the unread dot's place; §app.overseer/seen) | wordless alert circle in error · hidden: "Turn failed. " · `title`: "The last turn stopped with an error: {message}" · without a message: "The last turn stopped with an error." |
| Row needs-you mark (line 1, after the unread dot or turn-error mark; one per row, §chat.alignment/session-mark, §app.decisions/attention-signals) | open questions: the accent count `{n}` alone, no glyph (the count is aria-hidden) · hidden "{n} open questions. " (1: "1 open question. ") · `title` "{n} open questions in {m} alignments" (1 alignment: "{n} open questions in {al_N} {title}") · otherwise a wordless glyph · hidden: a reply that asks "Asks you something. " · a reply done but unchecked "Done, not checked. " · a team gone quiet "Waiting on a quiet team. " · `title`: "The last reply asks you something." (with an ask kind: "The last reply waits on your decision." / "… your approval." / "… information from you.") · "The last reply says it's done, but names something it didn't run or check." · "Waiting on subagents that have gone quiet." · each `title` then names its source: "Guessed by {Jev or the model's name}." for a decision's answer, "From code." for open questions and a quiet team · an ask and a quiet team are muted ink, never the accent: neither is a Needs you item |
| Row branch status (line 3, after the time; §app.session-list/content-rules, §chat.composer/worktrees-control) | no words: a 12px symbol and the composer control's bare figure, the first that holds · needs you: exclamation circle, warn · needs a fix: warning triangle, error · ready: check circle, success · checking: progress mark, accent, still · queued: clock, info · {n} worktrees: branch glyph, muted · never wrapped · nothing when the session tracks no worktree or before its branches are first read, never "0" · the figure is aria-hidden; hidden text and `title`: the control's words ("2 ready", "1 needs a fix"), then one line per branch in the Worktrees window's words, "{branch} in {place}: {state} · {detail or reason}" ("feat/x in AmalMoney: Queued · 2nd"; §chat.worktrees/place), then the branch status line and the routine follow-ups: "A merge changed the server since it started: restart it to run the new code." · "The merge isn't pushed yet." · "{n} merged worktree(s) is/are still tracked active." · "Open work ({weight}): {cue}" |
| Row readiness badge (line 3, after the branch status and before the model, muted text, no tone) | restart pending · {n} follow-up(s) (lowercase), where {n} counts only the follow-up check's named work, never a leftover worktree · never the word "merged", and never the ready or waiting phrase, which the branch status says · `title`: the status's |
| Untitled row | Untitled (muted) |
| Draft row (a never-sent session with a stored draft) | title Untitled (muted) · line 2: `pencil` icon, then the draft's first non-empty line, about 80 characters · image-only: `1 image` / `2 images` · accessible name and `title`: Draft: {preview} |
| Needs you region head (§app.session-list/needs-you) | Needs you · {n} where n = its rows · `title`: "The {n} sessions waiting on you, newest first." (1: "The 1 session waiting on you.") |
| Needs you row (both lists, §app.session-list/needs-you) | one line: title (cut with "…") · {name}, muted, at the right · no chip: its kind word is for screen readers only · `title` on the name: the folder · `title` on the row: its whole title, then every sentence, newest first ("2 open questions in al_3 Autonomy settings", "Waiting on a dialog.", "1 subagent ended in an error.") · same name, other folder: "Notes · work/notes" · a failed Publish: title "Publish failed", its sentence "{tag}: Publish failed: {why}" |
| Needs you Dismiss (a chat's row, §app.session-list/needs-you-dismiss) | wordless `close` · `aria-label` "Dismiss {title}" · `title` "Dismiss" · toast "Dismissed." with `Undo` · failed: "Couldn't dismiss it." and the reason · a failed Undo: "Couldn't undo it." and the reason |
| Needs you kind words (no chip: said only to a screen reader, after the row's words, and kept on `data-kind-word`) | `Your turn` (a dialog, the baton, an offer or card, a roster proposal, a stakeholder, a conflict, a held release step, a Setup proposal waiting for a dry run) · `Failed` · `Finished` · `Draft` · `Queued` · `Nearly full` · `Working` · `Quiet` · `Question` · `Looping` · `Held` · `Sign in` · `Ready` · `Asked` · `Not sent` · `Down` · `Unchecked` · `Open work` · `Restart` · `Request` · `Outage` · `Closed` · `Ended` · on a proposal row (§app.project-runtime/review) also `Running` · `Blocked` · `Proposed` |
| Needs you titles, no session | "Pick a main stakeholder" · a held act: what waits · "Deploy failed" · "Asked to deploy" · "Ready to publish" · "Asked to release" · "Release chat gone quiet" · "Release step held" · "Release step failed" · "Message not sent" · "Sending is down" · "Settle a conflict" · "Restart waiting" · an owner's item: its request |
| Needs you actions | no words for what a row opens · beside the link: `Merge Branch` (a Setup proposal: its own button) · `Cancel` |
| Needs you cut note | Some sessions may not be listed: this list stops at the 30 most urgent items. |
| Needs you spine door | wordless `alert-circle` over {n} · `aria-label` and `title`: Needs you · {n} sessions (1: "1 session") |
| Overseer entry button | toolbar line (§app.session-list/search): `eye` + "Overseer" + {unread} as an inline pill, then ▾; spine: wordless `eye`, {unread} at its top-right corner · "99+" past 99 · `aria-label`: Overseer / Overseer · {n} new messages (1: "1 new message") · `title`: the same + " (Alt+O)", the key as the key table has it (§app.keyboard/hover-text) |
| Project overseers ▾ (§app.overseer/entry-button) | `aria-label`/`title`: Project overseers (+ " · {n} overseers with new replies" (1: "1 overseer with new replies"), " · {n} with failed last turns" (1: "1 with a failed last turn")) · list title: Project overseers · row: {project}, "In {organization}" under it in an organization · state: Working / Last turn failed / {n} as a number pill ("99+" past 99; no count or 0: New reply) · row `aria-label`/`title`: {project} · in {organization} · {n} new replies (1: "1 new reply"; no count: "New reply") · last row: All Projects |
| Projects region head (§app.projects/list) | Projects · {n} where n = **projects** · searching: Projects · {matching projects} of {all projects} |
| Folders region head (the top region) | Folders · {n} where n = **folders** · searching: Folders · {folders with a hit} of {all folders} |
| Folders spine door | wordless `chat` over {n} · `aria-label` and `title`: Folders · {n} folders (1: "1 folder") |
| Archive head | Archive · {n} · searching: Archive · {hits} of {total} |
| Organizations region head (§app.session-list/organizations) | Organizations · {n} · searching: Organizations · {hits} of {total} · `title`: "Hand-offs, project overseers, and the coding sessions they started, by organization and project." |
| Organizations waiting chip (region head, warn, dot and word, while k ≥ 1) | {k} waiting · `title`: "{k} sessions waiting on you." (1: "1 session waiting on you.") |
| Organizations working dot (collapsed region head or org) | Busy's dot, wordless, pulsing · `title`: "An agent is working in one of these sessions" · hidden: ", an agent is working here" |
| Organizations Needs you label | Needs you, then its count · `title`: "The {k} organization sessions waiting on you, newest first." (1: "The 1 organization session waiting on you.") |
| Organizations Needs you row | `title` on the row, each sentence newest first: the digest's, else "{from} → you: {question}" · "Send {to} their link: {question}" · "Approve {name} ({role}) proposed by {by}?" · name: {org} · {project} (no project: {org}) |
| Org section head | {org}, wordless warn dot with hidden ", {k} waiting on you", then its count · `title`: "{n} sessions in {org}." + " {k} waiting on you." when k ≥ 1 |
| Org page link (org head) | wordless `arrow-right` · `aria-label` and `title`: Open the {org} page |
| Project label | a muted `folder` icon, {project} as a link to its page (Other: plain text), then its count (0 for a project with no session) · `title`: the project root (from its overseer's folder, else the project list's), else {project} · Unknown project · Other |
| Project overseer eye (project heading, §app.session-list/organizations) | wordless `eye`, one mark at most: Busy's pulsing dot · the turn-error mark · the unread dot · `aria-label` and `title`: Open the {project} overseer, + " · working" / " · last turn failed" / " · new reply" |
| Project groups (in order, each only with rows) | `Conversations` {n} · `title`: "Gathering sessions and offers sent to people." · `Conflicts to settle` {n} · `title`: "Sessions asking someone to settle two decisions that disagree." · `Sessions` {n} · `title`: "Coding sessions this project started, and the other sessions in its folder." · Projects region: no group heading, the rows sit under the project heading |
| States (Conversations, Conflicts to settle) | `Not started` {n} · `In progress` {n} · `Done` {n} (collapsed) |
| Done (every group) | Done {n} · `title`: Conversations and Conflicts: "Done or closed, and the ones you archived." · Sessions: "Merged, archived, or ended in a terminal." |
| Projects region, a project's finished rows (§app.projects/list) | one quiet line at the end of its list: `{n} done` (a twist before it, closed) · `title`: "Merged, or ended in a terminal." |
| Projects region, a project heading's fold | a small `chevron-right` twist before the folder icon · `aria-label` and `title`: "Show {project}'s sessions" / "Hide {project}'s sessions" · `aria-expanded` |
| Projects region, no project | "No projects yet. Add one on the " + link `Projects page` + "." |
| Not started row, line 2 | "Link not sent yet" · "Not opened yet" · "Opened, no reply yet" · none while you hold it |
| Settle row, line 2 | "In conflict: {area}" · not started: "In conflict: {area} · {hint}" |
| Organizations spine door | wordless `building` over {n} · `aria-label` and `title`: Organizations · {n} sessions (1: "1 session"), + " · {k} waiting on you" while k ≥ 1 |
| Org archive toasts | "Archived. Find it in {project}, under Done." · "Moved back to {project}." · no project: "Archived. Find it in {org}, under Done." · "Moved back to {org}." · a project with no name left: {project} = "its project" |
| Org group refusal (drop, Move into group reason, server 400) | Organization sessions stay with their project. |
| Archive date sections | Today · Yesterday · Last 7 days · Last 30 days · Older (each with its count) |
| Groups region head (§app.session-list/groups) | Groups · {n} where n = **groups** · searching: Groups · {matching groups} of {all groups} |
| Open Groups button (on the Groups region head) | wordless `external` · `aria-label` and `title`: Open Groups · no groups: `title` "No groups yet. Drag a session to start one." |
| Group picker (§app.session-list/group-picker) | title **Groups** · hint "Open one as a workspace." · `Close` · a group: {name}, then "{n} sessions" (1: "1 session") · empty: {name} with an `Empty` chip, then "Nothing is in it yet. Drag a session into it first." (wrapped, never truncated) · no groups: "No groups yet. Drag a session to start one." |
| Group name field (Rename, and New group in the session pane's Move into group) | placeholder Group name · `aria-label` "New group name" / "Rename “{name}”" · button `Save` · Enter saves, blur saves, Escape cancels |
| Group section label | {name} (own case, no eyebrow), then its count · `title`: {name} |
| Empty group | No sessions yet. Drag a session to file it here. |
| Groups region, no groups | No groups yet. Drag a session to start one. |
| Open workspace (group tool row, §workspace/groups) | `Open workspace` · `title`: Open “{name}” as a workspace — every member side by side |
| Group tool row | `Rename` · `Delete group` · asking: with sessions "Delete “{name}”? Its {n} sessions stay in the list." (1 session: "… Its 1 session stays …"), empty "Delete “{name}”? Nothing is in it." — with `Delete group` · `Cancel` |
| Group toasts | "Added to “{name}”." · "Moved to “{name}”." · "Removed from “{name}”." · "Deleted “{name}”. Its {n} sessions are ungrouped." (1: "… Its 1 session is ungrouped.") · "Deleted “{name}”. It had no sessions." · failures: "Couldn't create the group. {server message}" · "Couldn't rename the group. …" · "Couldn't delete the group. …" · "Couldn't move this session. {server message}" |
| Drop overlay (§app.session-list/drop-overlay) | head "Move “{title}”" · hint "Drop it on a group or on Archive. Let go anywhere else to cancel." · announced on open: "Moving “{title}”. Drop it on a group, Archive, New group, or Cancel." |
| Drop overlay tiles | `New group` · `Remove from “{name}”` (grouped rows only) · a group: {name}, then "{n} sessions" (1: "1 session"; 0: "Empty") · the row's own group: {name}, then `Current` · `Archive` · `Cancel` · under the pointer a tile is highlighted (accent tint + outline; Archive the error tint and outline; Cancel the sunken look) and its words never change; the line under the floating card says what a drop does |
| Drop overlay, no groups yet | `New group`'s second line: "No groups yet. Drop here to start one." |
| Drop overlay floating card (under the dragged row's copy) | "Move to “{name}”" (a grouped row) / "Add to “{name}”" · "Remove from “{name}”" · "Into a new group" · "Archive" · "Cancel" · refused or inert: "Already in “{name}”" · "Can't drop here" · "Can't archive" · over nothing: "Let go to cancel" |
| Drop overlay, unavailable | groups (head note, once): "Organization sessions stay with their project." · "Groups hold this host's sessions only. That one lives on {host}." · Archive, under its label: "Can't archive: {reason}" (archiveBlockReason's words) · "Already archived." · "Already in the Archive." · dropped on anyway: the same words as a toast (Archive: "Can't archive this session: {reason}.") |
| New group dialog (a drop on New group) | title **New group** · "“{title}” moves into it." · field placeholder Group name, `aria-label` "New group name" · buttons `Cancel` · `Create and Move` (disabled while empty, `title` "Type a name first.") |
| Move into group (session pane, §chat/transcript) | trigger: folder icon only, `aria-label` and `title` "Move into group" · rows: No group, then every group, `New group…` · Identity fact: Group: {name} / None · popover failure: "Couldn't move this session." then "This session's group is unchanged." |
| Archive cleanup toolbar | eyebrow "Delete" · buttons `Older Than 7 Days` · `Older Than 30 Days` · `Empty Sessions` (`aria-label` "Delete Sessions Older Than 7 Days", …) · pending "Checking…" |
| Archive cleanup dialog | **Delete {n} sessions?** {scope} This permanently deletes their transcript files — this can't be undone. · skipped "{n} skipped: {a} open in a TUI, {b} mid-turn, {c} just written. They stay as they are." · buttons `Delete {n} Sessions` ("Deleting…") · `Cancel` · none: **0 sessions to delete.** · `Close` |
| Archive cleanup toasts | "Deleted {n} sessions." (+ " {skipped}.") · "Couldn't check what to delete. Nothing was deleted. {server message}" · "Couldn't delete sessions. Some may be gone; the list is refreshed. {server message}" |
| Empty Folders note | No sessions outside your projects. The archive below has the rest. |
| Loading | skeleton only, no text |
| Error banner | **Couldn't read your sessions.** Nothing in `~/.pi/agent/sessions` or your chats folder was changed. Check the server is running, then retry. · button: `Retry` |
| Empty (0 on disk) | **0 sessions in `{the server's sessions folder}`.** (`~/.pi/agent/sessions` on a default host; once the chats folder exists: **0 sessions in `{sessions folder}` or `{chats folder}`.**; before the server says: **0 sessions yet.**) Start one here, or run `pi` in a terminal. It'll show up in this list. · button: `New Session` |
| No matches | **0 of {total} match “{query}”.** We search titles, folders, models, and tags. · button: `Clear Search` |

## §design.copy-deck/archive-compression — Compressing archived chats (§app.session-list/archive-compress, §app.session-list/archive-compression)

| Where | Copy |
|---|---|
| Archive cleanup Compress (§app.session-list/archive-compress) | picker line "Pick what to delete or compress. You'll see how many sessions match first." · one-session heading "Or pick one archived session to delete or compress." · button `Compress` beside Older Than 7 Days, Older Than 30 Days and each one-session row (`aria-label` "Compress Sessions Older Than 7 Days", "… 30 Days", "Compress “{title}”") · confirm **Compress {n} sessions?** {scope} They stay in the Archive, marked Compressed. Sova won't open or search them again, and you can still delete them. (one: "It stays in the Archive, marked Compressed. Sova won't open or search it again, and you can still delete it.") · buttons `Compress {n} Sessions` ("Compressing…") · `Cancel` · none: **0 sessions to compress.** · `Close` · toasts "Compressed {n} sessions." (+ " {skipped}.") · "Couldn't compress sessions. Some may be compressed; the list is refreshed. {server message}" · a bad `action` (400): "action must be delete or compress" |
| Compressed chat (§app.session-list/archive-compression) | row line 2: "{time} · Compressed" · opened: "This chat is compressed. Sova keeps it for the record and doesn't open it." · a route that would read it: "This chat is compressed, so Sova doesn't open it." · no Regenerate title (in its row menu too: no Regenerate Title row) and no Share session on it |

## §design.copy-deck/chats-folder — The Chats folder (§app.chat-homes/chats-folder)

| Where | Copy |
|---|---|
| Settings row (§app.settings-dialog/general) | label **Chats folder** · the folder (as `~/…`) · `Change…` · hint "Every chat's home is kept here, its helpers' conversations and records with it. Chats from before chat homes stay in pi's own folder." · set by a variable (no `Change…`): "{VAR} sets your chats folder, so it can't be changed here. Change the variable and restart Sova instead." · moving: "Moving your chats to {folder}. {progress}" · stopped partway (warn): **The move stopped partway.** "Sova stopped while your chats were being copied to {to}. They're still in {from}, and Resume Move goes on from the files already checked." `Resume Move` · failed (error): **Your chats didn't move.** {reason} · done: "Moved from {from} {when}. That folder is still there, untouched; delete it yourself once you've checked your chats." |
| Missing folder (Settings row, top of the chat list) | warn: **Your chats folder is missing.** "{path} isn't there, so the chats kept in it aren't listed. Reconnect the disk or put the folder back; until then, new chats are kept the way they were before chat homes." |
| Folder not known: the file that remembers it (`chat-homes.json`) can't be used (Settings row, top of the chat list; §app.chat-homes/location) | the row's folder reads "Not known", no `Change…` · warn: **Sova can't tell where your chats folder is.** "{file}, the file that remembers it, {is damaged \| was saved by a newer version of Sova \| can't be read}. Chats with their own folder are hidden until {it's fixed and Sova restarts \| you update Sova}. New chats are kept the way they were before chat homes." ("you update Sova" for a newer Sova's file) |
| Move dialog | title **Move your chats to this folder?** · "Choose a folder on this computer. Every chat stops while its files are copied and checked, then opens from the new folder. Nothing in the old folder is deleted." · `Choose Another Folder` · a folder with no subfolders: "No subfolders in {folder}. You can still move your chats here." · **New folder** {target} · "{n} chats · {n} files · {size}. {free} free there." · live-sync (warn): "This folder is in {service}. A sync service can copy a conversation while a chat is writing it and leave conflicting copies. You can still move here." · progress: "Stopping every chat…" · "{n} chats · every chat stopped until the move is done" · "Copying and checking · {done} of {total}" · "Checking the last changes and switching to the new folder…" · foot `Cancel` · `Move Chats` (primary); while it runs `Cancel Move`; at the end `Done` · done: **Your chats are in {to} now.** "They open from there. The old folder, {from}, is still there with nothing deleted." · cancelled: **Move cancelled.** "Your chats stay in {from}, and the partial copy is gone." · failed: **Your chats didn't move.** "{reason} Your chats stay in {from}." |
| Refusals (dialog, routes) | "Pick a folder." · "Your chats are already moving to {to}." · "Your chats folder {from} is missing, so there's nothing to move. Reconnect it, then try again." · "Your chats are in that folder already." · "That folder is inside your chats folder. Pick one outside it." · "Your chats folder is inside that folder. Pick an empty folder, or a new one." · "That folder is inside pi's own sessions folder, where every chat would be listed twice. Pick another." · "That folder is inside Sova's own settings folder ({folder}), or holds it. Pick one outside it." · "That folder is inside a repository ({repo}), where your chats would show as changes. Pick one outside it." · "{folder} already holds files. Pick an empty folder, or a new one." · "Sova can't write in {folder}. Pick a folder you own." · "That disk has {free} free, and your chats need {size}. Nothing was moved." · "{n} chats are working: {names}. Wait for them to finish or stop them, then move." · "{n} background jobs that chats started are still running: {commands}. They write in your chats folder, so stop them in their chats, then move." (one: "1 background job that chats started is still running: {command}. It writes in your chats folder, so stop it in its chat, then move.") · "A Transport of {title} is under way. Finish or cancel it first, then move." ({n}: "{n} Transports of {titles} are under way. Finish or cancel them first, then move.") · "A chat can write in that folder ({root}), so it could change your chats there. Pick one outside it." · "Sova couldn't check which folders your chats may write, so nothing was moved. Try again in a moment." · "{Compressing {title} | Moving {title} back to {device}} is running in your chats folder. Moving waits until it's done." (with more: "… and {n} more are running …") · a chat, a compression, a Move Back or a new Transport during the move: "Your chats are moving to {to}. Chats open again when the move is done." · a stopped chat's pane: "Sova is moving your chats to a new folder. This chat opens again when the move is done." · a move asked by anything but your click (403): "Only the user moves the chats folder. Ask them to do it in Settings → General. Nothing was moved." |

## §design.copy-deck/transport — Transport (§app/transport)

| Where | Copy |
|---|---|
| Menu item and pane button | `Transport…` · disabled `title`: the refusal's sentence |
| Dialog | title **Transport This Chat** · tabs `Move` · `Copy` · Move: "Hands the chat to that device. Here it becomes a Moved row." · Copy: "Leaves this chat here as it is." · `Device` · `Folder on that device` · section headings TRAVELS · PRIVATE FILES GIT IGNORES · LARGE NEW FILES · STAYS HERE · THAT DEVICE STILL NEEDS (eyebrow) · `Model` · buttons `Cancel` · `Start Transport`, at the foot's end; each size at its line's end |
| Travels rows | "Conversation, title, tags, images, memory" {size} · "Code: {branch} and unfinished changes" {size} · "Team: {n} helpers and their inboxes" · "Scratch folders" {size}, its folders under it (mono): "{a}, {b}" |
| Stays here rows | "Build output and dependencies: rebuilt there" {size}, its folders under it (mono): "{a}, {b}" · "Share links to this chat end" · "Background job {name}: stopped at the switch" · "Running copy {name}: stopped at the switch" |
| That device still needs, the project from here | "The project comes from this device: its history and branches · {size}" (first in the list) · then the sub-heading AFTER IT ARRIVES (eyebrow, no colon) over one line each: "{tool} isn't installed for this user" · "{folder} is missing: {how to install it}" · "host value {NAME} isn't set on this device" |
| A large untracked file | under LARGE NEW FILES: "Over 50 MB, so each stays here unless you tick it." · a row each: {path} (mono) {size}, unticked |
| Refusals | "Only you start a transport, from this device's page. Nothing was sent." · "Its branch is in the merge queue. Transport it once it leaves the queue." · "{kind} can't be transported." · "This chat is from before chat homes, so it can't be transported." · "{device} needs an update first." · "{device} is offline." · "{device} doesn't let this device start chats there." · "This chat is already being transported." · "This chat moved to {device}; it runs there now. Transport it from there." · "A compressed chat can't be transported." · "A chat open in a terminal can't be transported." · "It has {nested repositories \| a merge in progress \| a rebase in progress}: finish or remove that first." · the same in a submodule: "Its submodule {path} has {a merge in progress \| a rebase in progress \| …}: finish or remove that first." |
| Busy helpers (Move) | "{n} helpers are working." · `Safe Transport`: "They wrap up now and go idle; the Move waits for them." · `Interrupt and Move`: "They stop now and carry on there." · waiting: "Waiting for {n} helpers to finish" |
| Progress (§app.transport/progress) | steps: "Preparing {device}" · "Waiting for helpers" (Move, its helpers busy; the Waiting row's line and Interrupt and Move under it) · "Stopping jobs and running copies" (Move) · "Packing" · "Sending" · "Checking on {device}" · "Opening on {device}" · a stopped step's reason under it · the meter: label "Sent", "{received} of {total} {unit}", then "{speed} · {time left}" (time left: "a few seconds left" under 10 s, "{n} s left" rounded up to 5 s, "{n} min left", "{h} h {m} min left") · cancelled: "Cancelled. Nothing moved." · the chat's head: "Moving to {device} · {step}" (Copy: "Copying to {device} · {step}"), sending: "Sending {received} of {total} {unit}", stopped: "Needs you" · done: "Moved to {device}." · "Copied to {device}." · done while the Transport agent sets up there: "Moved to {device}; setting up {a and b \| a, b and {n} more} there…" (Copy: "Copied to …") |
| Transport agent card (in the chat) | **Transport agent on {device}** · chip `Working` · `Ready` · `Needs you` · the agent's chat title · "Setting up:" or, needing you, "Still missing:" over what is left · ready: "{device} has what this project needs." · before its first finding: "Checking what's left to set up." · unknown here: "Its progress shows on {device}." · button `Open Agent Chat` · the note the chat reads: before arrival "The Transport agent \"{title}\" is getting {device} ready for this chat." · after arrival "The Transport agent \"{title}\" is setting up this project on {device}.", with only host values to ask "This project needs {n} host value(s) set on {device}.", with no confinement "The Transport agent couldn't start on {device}." · host values (arrived chat): "This device doesn't have this host value (these host values) for this project yet. Each holds {source}'s; keep it or change it." · a field per value, its label the name · button `Save Values` · after: "Saved on this device." · no confinement: chip `Needs you` · "{device} can't confine the Transport agent to the project's folders ({reason}), so it didn't start. Set up Sova's sandbox there, then press Retry." · downloads (chip `Needs you`): "It needs to download {n} tool(s) from sites its sandbox doesn't reach. Nothing downloads until you allow it." · a row each "{tool} {version}" · "from {site}" (mono) · the agent's reason, when it gave one · button `Allow Downloads` · after: "Allowed from {site, site}." (each such line after one of your answers ends "The agent carries on." only while the chip reads `Working`, never at `Ready` or `Needs you`) · a command to run (chip `Needs you`): "This needs administrator rights, which the agent doesn't have. Run it yourself in a terminal on {device}:" · a program for your PATH (chip `Needs you`): "This puts a program on your PATH, which the agent can't write to. Run it yourself in a terminal on {device}:", the same command, `Copy Command` and `Done` as an administrator command · the command (mono, selectable), button `Copy Command` beside it (its icon a check for a moment, toast "Copied the command.") · its reason · button `Done`; with more than one command, each opens "Command {n}." and its button reads `Done With Command {n}` · after: "You ran it. The agent carries on." · a file outside the project (chip `Needs you`): "It needs a file that lives outside the project on {source}. Bring that one file from there, or place it yourself in {folder} on {device}:" · the path (mono, selectable), button `Copy Path` beside it (toast "Copied the path.") · its reason · buttons `Bring From {source}` · `I Placed It Myself`; with more than one file, each opens "File {n}." and its buttons read `Bring File {n} From {source}` · `I Placed File {n}` · after: "Brought {path} from {source}. The agent carries on." · already there: "{path} was already on {device}, so it was kept and nothing was brought. The agent carries on." · placed: "You placed {path}. The agent carries on." · the running copy (arrived chat): ready "{device} has what this project needs. Its running copy {name} runs here." with button `Open App` (its entry page, in a new tab) · no definition: "… This project has no running-copy definition, so no copy was started." · with no agent: "Starting its running copy here." (chip `Working`), then "Its running copy {name} runs here." (chip `Ready`) · its note "This project's running copy is starting on {device}." · under "Still missing:": "Its running copy {name} starts once the rest here is set up" · "Its running copy {name} didn't start: its step {step} failed ({reason})" (or "its service {name} failed") · "Its running copy {name} runs, but its entry page {path} (port {port}) answered {status}" (or "didn't answer") · refused: the server's sentence, under what it answers · the buttons: one row at the card's foot, wrapping as one group, the answers first (`Allow Downloads`, `Done`, `Bring From {source}`, `I Placed It Myself`, `Save Values`; the first of them primary), then `Open App` (primary when nothing is asked), then `Open Agent Chat` |
| Failure | Needs you, the banner's only line: "Transport to {device} stopped: {reason}. The chat carries on here." (after the switch was decided: "… The chat opens there once it is finished: press Retry.") · buttons `Cancel` · `Retry` |
| Moved row | line 2 "Moved to {device}" · opened here: "This chat moved to {device}." (its heading), under it "It runs there now." (after a turn there: "It has changed on {device}, so Copy Back brings it here as a new chat."; Move Back refused: the reason) with `Open There` · while it can come back: `Move Back`, `title` "Bring it back here. Nothing has happened to it on {device} yet." · after a turn there: `Copy Back`, `title` "It has changed on {device}, so this copies it back as a new chat." · Move Back refused: "{device} is offline." · "{device} doesn't let this device start chats there." · Bring From of a file in a download cache: "{path} is in a download cache (~/{cache}): the project's build tools fetch what it holds on each device from their registries, so nothing in it travels. Run the project's install (its package manager, Maven, Gradle, cargo, go, the Clojure CLI) instead." · "The safety copy was refused: {why}. Nothing was restored. It still runs on {device}." · refused while unpacking: "Move Back from {device} stopped: The safety copy was refused: {why}. Nothing was restored. Press Move Back again to continue." · arrival note, a tree changed there before a Retry: "{name} changed here after it arrived and before the chat opened; it was kept as it is." · the dialog's error banner: a failed start **Nothing was sent.** over its reason; a refused Cancel, Retry or interrupt: its reason alone · Cancel here once the chat is going in there: "It is opening on {device} right now, so it can't be cancelled; it arrives in a moment." · "Part of it is already in place on {device}, so it can't be cancelled; press Retry to finish it." · "It already arrived there." · "{device} didn't cancel it ({reason}); it may hold the chat already. Try again." · offline after the decision: "{device} is offline; it may hold the chat already. Try again once it is back." · done: "Moved back from {device}." |
| A prompt during a Move's switch, or to a chat moved away | "This chat is moving to {device}. Nothing was sent." · after the decision: "This chat is moving to {device} and opens there once that finishes: press Retry on its transport if it stopped. Nothing was sent." · moved: "This chat moved to {device}; it runs there now." |
| On arrival (note in the chat) | "Moved from {device}." (+ " Stopped there: {jobs and copies}.") · a branch renamed: "Its branch was {name} there; that name was taken, so it is {name-2}." · a file already there that differs: "{tree}/{path} was already here and differs, so it was kept; the one from {device} is {tree}/{path}.from-{device}." · a submodule never checked out there: "Its submodule {tree}/{path} wasn't checked out on {device}, so it arrived as its commit's link only, not checked out here either." (several: "Its submodules {a}, {b} weren't checked out on {device}, so they arrived as their commits' links only, not checked out here either.") |

## §design.copy-deck/main-pane — Main pane

| Where | Copy |
|---|---|
| No session selected (the overview) | Title: **Overview** (no count and no body line; the Sessions card has the count) · eyebrow `Start`, then action cards, title and line: `New Session` "Start a chat with pi in any folder or on any host." · last, eyebrow `Organizations`, a card titled `Organizations` "Keep each client's people, projects, and hand-off sessions together.", totals `Organizations` · `People` · `Projects` · `Open hand-offs` · `Needs you`, rows `{n} people · {n} projects · {n} open hand-offs` · `Needs you · {n}` · `Active {relative time}`, `View all {N}`; with no org, `Create Your First Organization` · a phone's list-head button to it: icon-only, `aria-label` and `title` "Overview" (§app.shell/overview) |
| No session selected, Explanations card | section head: `Explanations` · card title `Explanations`, chip `{n}` · line `Latest · {topic} · {relative time}`, or "No explanations yet. Run `/explain` in a session to write one." (the page's own copy is §app.insights/explanations-page) |
| Transcript load error (a watched TUI session) | **Couldn't load this transcript.** The file at `{path}` wasn't changed. {server message} · button: `Retry` · a chat that can't open says §app.shell's open-failure words instead |
| New empty session | **New session in `{cwd}`.** · the setup card (the rows below) · then the footnote: Your first message becomes its title. |
| New empty session, setup card figures | a file row or a section total: `{size} · {n} lines · ≈{tokens} tokens` (the token figure only when the server sent one) · under Context: "Loaded into the prompt." then, with token figures, "Token counts are estimates: 4 characters per token." · under Skills, with token figures: the same sentence after its note · commits: `{short oid} {subject} {age}` per row, or "The last commits couldn't be read." |
| New empty session, setup card | `aria-label` "Session setup" · aggregate line `System context` · "{f} files, {s} skills on" · "{n} new, off" · "{c} changed" (the last two only when some) · `≈{t} tokens`, `title` "Everything pi loads into the prompt, plus the skills it offers." · in place of Context and Skills, a remote session: "Skills and context files are read on {target}, so they aren't listed here."; an unreadable folder: the server's sentence, e.g. "This session's folder no longer exists: {cwd}." · a failed request: "Couldn't read what pi loads here. {message}" · "Couldn't read this session's repository. {message}" |
| New empty session, setup card Context | heading `Context · {n}` · roles "replaces the system prompt" · "appended to the system prompt" · none: "No context files. pi loads AGENTS.md or CLAUDE.md when a folder has one." (its note is in the figures row above) |
| New empty session, setup card Skills | heading `Skills · {n}` · beside it "{on} of {n} on · ≈{t} tokens of descriptions" · note "Offered to this session. Only a skill's description is in the prompt until the skill is used.", then "Skills an extension adds aren't listed." when Sova's own loader built the list, then the token sentence · none: "No skills offered to this session." (+ the same caveat, on the same condition) · group switch `aria-label` "All skills" (Context's: "All context files") · after a group flip: "Turned {n} {skills | context files} {on | off}." with Undo · a row's marks: New · "Changed since you turned it on" with Accept Change · a switch's word: On · Off (a group's also Mixed) · size popover: Description "in every chat" · SKILL.md "when used" · under the lists: "Kept for this project on this computer. New items start off." ("… on."; "this folder") with Open Project Settings or Edit Folder List · manual-only skills apart: `Slash commands · {n}`, "Not in the prompt. They load only when you type the command.", rows `/skill:{name}` · under the list, only when some skill didn't load: Not loaded: `{name}` (no description) · `{name}` (its front matter can't be read) · `{name}` (same name as `{path}`; no path known: same name as another skill) · `{name}` (couldn't be read) |
| New empty session, setup card Repository | heading `Repository` · head `{branch}` · `{branch} · no commits yet` · `Detached at {oid}` · `Detached` · upstream `Level with {upstream}` · `{a} ahead, {b} behind {upstream}` · `{upstream} is gone`, `title` "Counted against the upstream as this repository last fetched it. Sova never fetches." · changes `Clean` · `{n} conflicted · {n} staged · {n} unstaged · {n} untracked` (non-zero only) · `At least {tallies}` · `Not fully read` · `+{added} −{removed}` · notes "Line counts stopped at the size limit. Paths past it say "not counted"." · "Counting lines took too long in this repository. Rows say "not counted"." · "Git couldn't count lines here. Rows say "not counted"." · "Git status was cut short, so these counts are lower bounds." · no repository: "{folder} isn't inside a git repository." · unavailable: the server's sentence |
| Focus button (§chat.transcript/focus-view) | icon only, `aria-label` and `title` "Focus"; its state is `aria-pressed`, never words |
| Archive button / toasts | icon only, `aria-label` and `title` "Archive Session" · "Unarchive Session" · disabled `title` "Open in a TUI. It stays on top while live." · toasts "Archived. Find it under Archive." · "Moved back to Folders." (back with a project of this computer: "Moved back to {project}.") · error "Couldn't archive this session. {server message}" |
| Copy output button / toast | `Copy Output` · toast "Copied output." |
| Unknown entry | Unrecognized entry `{raw.type}` · disclosure label "Raw entry" |
| Long tool output | `Show All {n} Lines` |
| Tool chips | Running · Done · Failed · No result |
| Tool output label | Output · on error: Error |
| Tool card opened before its content came (§chat.transcript/slim-rows) | after 0.3 s: "Loading arguments and output…" · a failed fetch: "Couldn't load this call's arguments and output. {error}" · button `Retry` · gone from the branch: "This call is no longer on the session's branch, so its arguments and output can't be shown." |
| Stopped turn (info row) | Stopped by you at `{HH:MM}`. |
| Report row, closed | {id} · {name} · chip · {first line} (hidden prefix "Report from ", or "Message: " without an agent) |
| Report chips | Failed · Stopped · Aborted · Success · Done · Starting · Running · Waiting · Stopping |
| Report, open | Error: {message} · Session `{path}` · No output. · Truncated at 4000 characters. Use agent_transcript for the rest. |
| Wake nudge card, closed | `Wake nudge {id}` · {reason, or blank} · `fired {HH:MM}` (· `{late} late`, only when overdue) |
| Wake nudge card, open | the fired message, verbatim, all four lines |
| Wake nudge in Inputs Only / the Timeline | {reason}, or `Wake nudge {id}` when it carries none |
| Background job card, closed (§app.background-jobs/end-card) | `Background job {id}` · {what ran} · `ended {HH:MM}`, the time the job ended, from the card's `Ended at` line (a card without that line: the time it arrived) (· `{late} late`, only when late) |
| Background job card, open | the sent message, verbatim |
| Background job in the Timeline | `Background job {id}` |
| Alignment card, answerable (§chat.alignment/card) | button `Go With Recommendations` · hint "Or pick some answers and type the rest below." · its reasons: the composer's blocked reason · "Wait for the turn to end." · "Send or clear your draft first." · checkbox name "Take the recommendation for {qN}." · sends `{al_N}: go with your recommendations for every open question, and go ahead.` · ticks send `{al_N}: take your recommendation on {q1}, {q2} and {q3}.` · option picks send `{al_N}: my answers: 1b — {label}; 3b — {label}.`, after ticks `… {q3}. My answers: 2b — {label}.` (one line per alignment) · option radio name "Answer {qN} with {letter}: {label}" · staged row above the composer (group "Staged answers") `Answering: {al_N} q1 b, q2 rec; {al_M} q2 rec` · `Clear Picks` |
| Alignment card (§chat.alignment/card) | eyebrow `{al_N} · Alignment · v{rev}` · status chips (none while aligning) Confirmed · Implementing · Done · Dropped · meta `{k} of {n} open` (none: `No questions yet`; none left open: `All {n} decided`) · `· {change line}` · question chips Open · Decided · Dropped · option letters `a` `b` `c`… · `Recommended` (small caps, no colon) `{letter} — {label}`, `{why}` on the next line (names an option) / `Recommended` `{choice}`, `{why}` on the next line · `Decided: {text} · you` / `· accepted recommendation` · `Dropped: {why}` · sections `Findings · {n}` · `Approach · {n}` · `Rejected · {n}` |
| Alignment revision row | `{al_N} v{rev} {title} · {change line}` · change words (the extension's `changeLine`, joined by " · "): created · created from file · +q11 +f4 · q3, title edited · −f2 −a1 · q1, q3 decided · q1, q2 accepted · q3 reopened · q3 dropped · → implementing · → done · → open · dropped |
| Alignment exempt row | No alignment needed: {why} |

## §design.copy-deck/message-actions — Message actions (§chat.transcript/message-actions)

| Where | Copy |
|---|---|
| Strip `aria-label` | Actions for your message · Actions for this reply · Actions for your queued message |
| Button `aria-label` (also the `title` when enabled) | `Copy message` · `Share from here` · `Rewind to before this message` · `Regenerate this reply` · `Fork from here` · `Remove this queued message` |
| Copy landed | icon flips to the check for 1.5s · toast "Copied message." · clipboard failure keeps the existing "Couldn't reach the clipboard. Nothing was copied." |
| Rewind armed | note "This message and every reply after it leave the branch. The session file keeps them." · buttons `Rewind Here` · `Cancel` |
| Regenerate armed | note "The message that started this reply, and everything after it, leave the branch. The session file keeps them." — "this REPLY", never "this turn": the server rewinds to the nearest user message, and a MID-TURN STEER is one, and the leaf moves to that message's PARENT: in `u1 → a1 → tool → s1 → a2`, regenerating a2 drops s1 and a2 while u1/a1/the tool call stay, and regenerating a1 drops a1, the tool call, s1 and a2 · buttons `Regenerate Here` · `Cancel` |
| Regenerate landed | SR "Regenerating from your message." (the rewound message's own copy stays §chat/timeline's) |
| Blocked, mutating actions (`title`) | Stop the current turn first. · Wait for the compaction to finish. · This session is open in a terminal, so Sova won't write to it. · Only a chat open in Sova can rewind. / …can regenerate. · A rewind is already in progress. / A regenerate is already in progress. · a message still on its way out (server refusal `queued`, which happens with isStreaming FALSE — the client cannot pre-check it): the server's own sentence, "A message is still on its way out. Wait for it to send, or press Stop, then rewind." / "…then regenerate." · a reply to a wake nudge: "That reply answered a scheduled wake-up, not a message you sent, so there's nothing to send again." (permanent — it outranks every state that clears on its own, and the server refuses it too with `regenerate_refused` reason "wake") · a reply to a tour's sign-in notice: "That reply answered a tour's sign-in notice, not a message you sent, so there's nothing to send again." (permanent the same way; the server refuses it too, reason "wake", naming the notice) · "That reply answered a playbook's request to open its alignment, not a message you sent, so there is nothing to send again." (permanent the same way) · the composer's own reason while the chat can't write (Switching model…, Reconnecting. Your draft is kept., This session is archived. Unarchive it to send.) |
| Blocked Share (`title`) | Sova is still reading this session's details. Share enables itself once they load. |
| Queued message head | `Sending…` (nothing holds it yet, or the server has handed it to the agent as a follow-up (a worker's report, a wake-up, a playbook's step, the Overseer's turn-end message) or as a steer that starts a turn of its own: no Remove in any of these, not even a disabled one) · `Queued` (the server says it holds it, or it is a steer, what you type while the agent works, handed into the running turn and not taken yet, its images being described included: Remove until the agent takes it), each a dot AND the word · the author is `You`, `Overseer` (eye icon) for a message the Overseer sent (`sova_send`), or `Sent by Sova` for a message the session queued for itself (a group send, a remote status probe) |
| Remove blocked (`title`) | Already sent. It can't be removed now. · Removing… · Only a chat open in Sova can remove a queued message. |
| Remove landed | SR "Removed from the queue." in every tab, including the one that asked. Delete is a DISCARD: the message does NOT come back to the composer (that is Stop's job, §chat/composer "Stop"), so no sentence claims it did |
| A queued message that will never be sent (`queue_item_gone`) | dropped (an extension handled it instead): SR "That message was handled without being sent. It's back in the composer." · failed (the hand-off was refused): SR "That message couldn't be sent. It's back in the composer." — both only in the tab that sent it, which is the only one with a composer to put it in · an Overseer card's click, here or wherever an unsent message would come back: toast and SR "Your click didn't reach the Overseer. Click again.", its card's buttons back, nothing in the composer (§app.overseer/confirm) |
| Remove refused | Already sent. It can't be removed now. (the agent took it, even in the same instant) · That message isn't in the queue anymore. · a follow-up handed to the agent meanwhile: "Couldn't remove it from the queue. It's already with the agent, which takes it at its next step. Stop takes it back." · Sova can't name the one message a handed steer is (server reason `shared_queue`): "pi queued work of its own alongside this message, so it can't be taken back on its own. Press Stop to clear the queue." (NOT transient: that row's Remove stays off from then on, so the copy never invites a retry that cannot succeed) · The session is busy right now. Try again in a moment. · unknown code: "Couldn't remove it from the queue. {server message}" |
| Fork landed | SR "Opened a fork. The original conversation is unchanged."; opens the independent session, with no model prompt |
| Blocked Fork (`title`) | Open this session as a chat in Sova to fork it. · This session is open in a terminal. Fork it from an idle chat in Sova. · A session action is already in progress. · Stop the current turn first. · Wait for the compaction to finish. · the composer's own reason while paused; server refusals stay on the selected reply |

## §design.copy-deck/live-watch — Live-watch

| Where | Copy |
|---|---|
| Head TUI chip `title` (static, no pulse) | Open in pi in a terminal · pid {pid} · {live.status} (the persistent "Live from TUI" banner was removed) |
| TUI closed | **The TUI closed this session.** You can chat in it here now. · button: `Open for Chat` |
| Jump button | Jump to Latest · `{n} new` (the count is omitted when 0) |
| SR announce (throttled 5s) | {n} new entries. |

## §design.copy-deck/connection — Connection (either socket)

| State | Surface | Copy |
|---|---|---|
| Connecting (first time), or the chat starting | chat: a note floating over the transcript's end (`clock`); no composer reason, since Send works meanwhile (§chat.transcript/instant-open, §chat.transcript/send-while-starting) | Connecting to chat… |
| Lost, retrying (a chat's start that failed for now too) | chat: the same floating note (`clock`), and the composer reason for assistive technology only · watch: `.banner-warn` | chat: "Reconnecting. Your draft is kept." · watch: **Stopped watching. The connection dropped.** What's shown is up to `{HH:MM}`. Reconnecting… |
| Gave up (its tries, about 18 s, ran out; coming back to the page, hidden or unfocused before, tries again at once with fresh tries, so a reader who comes back sees it only once those run out too, §chat.transcript/instant-open) | `.banner-error` at the top of the transcript; composer reason "Not connected." | **Lost the connection to the Sova server.** Nothing in the session changed. Check `pnpm run dev:server` is running, then retry. · button: `Reconnect` |
| Reconnected | nothing. The banner or reason simply disappears; no toast | — |

## §design.copy-deck/composer — Composer

| State | Copy |
|---|---|
| Label (visually hidden) | Message |
| Placeholder, idle | Enter sends: Enter sends · touch mode (§chat.composer/behavior) and read only: none |
| Placeholder, streaming | Enter sends: Steer the current turn… Enter sends · touch mode: Steer the current turn… · a box too narrow for either (§chat.composer/behavior): the key hint goes, then the caption size, then the string cut back to its last whole word with an ellipsis |
| Placeholder, shell mode (§chat.shell-mode/box) | Run a command in {folder}… Enter runs (the hint only when Enter runs; {folder} the folder's last part, else "this chat's folder") · `!!`: Run a command in {folder}, not shared with the model… |
| Buttons | `Send` · streaming: `Steer` + `Stop` (`title` "Stop · Esc in the composer", §chat.composer/esc-stop) · after Stop or `Esc` is pressed: "Stopping…" in run status · an archived chat: `Unarchive` (undo icon) in place of Send (§chat.transcript/instant-open) · shell mode: `Run`, while streaming too, beside the `Stop` that stops only the reply |
| Shell mode (§chat.shell-mode/box) | marker `!`, or `!!` for a command kept from the model · foot chip `Shell mode` (terminal icon) · label `Shell command` · said: "Shell mode on." · "Shell mode on, not shared with the model." · "Shell mode off." · "Command started. Shell mode off." · reason line: "Not connected. Run it again once the chat reconnects." · "Not connected yet. Run it again once the chat connects." · "The connection dropped before the chat answered. Check the chat before you run it again." · "The chat was closing, so your command didn't run." · the chat's own refusal, as it words it |
| Command card (§chat.shell-mode/card) | running bar: `aria-label` "Running command" · "{n} running commands" · chip `{n} running` · "{command}: {latest line}" or "{command}: No output yet." · 1 running: `Show Output` + `Stop Command` · 2 or more: `Show All` · `Hide` · `Stop All {n}` (list open) · "Stopping…" · list row: `aria-label` "Running: {command}" · `$ {command}` · elapsed `0:09` · `12:30` · `1:02:05` · latest line or "No output yet." · `Not shared with the model` · `Show Output` · `Stop Command` · transcript card: `aria-label` "Command you ran" · `$ {command}` · ended: `Exit {code}` · `Stopped by you` · `Stopped` (the Stop Command entry) · `Stopped when the chat closed` · `Stopped at the 1 GB output limit` (error tone) · `Ended` (no exit code given) · `took {m:ss}` · `!!`: `Not shared with the model` · run beside a reply, until it ends: "The model gets this after its reply." · `Show Full Output` · window: title `Command Output` · `Close` · `Stop Command` · "No output yet." · "Loading the output…" · "Showing {shown} of {total}" + `Load More` ("Loading…") · "No output." · archived (info): "The whole output is gone." "It's deleted when its chat is archived. The card still shows its last lines." · failed (error): "Couldn't load the output." "{reason}. What's shown so far stays. Try again." + `Try Again` ("Loading…") · size limit (caution): "Stopped at the 1 GB output limit." "It printed more than 1 GB, so Sova stopped it. The output up to the limit is here." |
| Run status | Wide composer (≥ 620px): `Working` + detail: `· thinking` / `· writing` / `· running {tool}`, and beside it the subagents trigger: `2 of 5 subagents working` (team members among them: `2 of 5 team members working` · `3 of 5 workers working`, the split `1 subagent · 2 team members` in the tooltip), `5 subagents` while none works (the figure counts live workers only, never the ended), `18 subagents, all ended` when none is live. Narrow: no visible words, the dot and the step's icon, and the trigger as its ring and a count (`2/5`, none working `5`, all ended `18`); the same words are the tooltip and accessible name, plus the ended note `· 18 ended: 16 stopped, 2 failed` (§app.subagents-pane/trigger) · in both: `Stopping…` · `Compacting context` · `Retrying after a provider error` · `Updating memory…` (§chat.composer/memory-status) · `Waiting for zai · 5 of 5 in use` (+ ` (lowered after a rate limit)`, §app.provider-limits/waiting-shown) · trigger name: `2 of 5 subagents working — show subagents` · none working: `5 subagents — show subagents` · with ended ones: `2 of 5 subagents working · 18 ended: 16 stopped, 2 failed — show subagents` · all ended: `18 subagents, all ended: 16 stopped, 2 failed — show subagents` |
| Waiting badge (§chat.composer/waiting-badge) | numeral: `I` `II` `III` `IV` `V+` · no number at 0 · `aria-label` and hover text "Context: {n}% used, as of the last reply · {q} questions open in {n} alignments, {c} cards waiting — show what's waiting" ({n}% as the head words it, `<1%` under 1%; the context part left out with no reading; 1: question, alignment, card; empty parts left out: "1 card waiting — show what's waiting"; nothing undecided: "All questions decided in {n} alignments — show what's waiting"; nothing waiting: the context part alone, "Context: {n}% used, as of the last reply — show what's waiting" (no reading either: "Nothing waiting — show what's waiting"); the `title` is the name without " — show what's waiting") |
| Waiting on you dialog (§chat.composer/waiting-dialog) | title `Waiting on you · {n}` (no item: `Waiting on you`) · close `aria-label` "Close" · groups `Option cards`, `Alignments` · alignment: `{decided}/{total}` meter, `Next: {topic}` (none open: `All decided`) · `Show in Chat` · empty, and opened from a badge with nothing waiting: "Nothing is waiting on you in this chat." · off-screen toasts: "That alignment isn't in the transcript on screen." / "That card isn't in the transcript on screen." |
| Staged answers (§chat.alignment/card) | `Answering: {al_N} q1 b, q3 rec` (alignments joined by "; ") · group label "Staged answers" · `Clear Picks` |
| Model indicator (§chat.composer/behavior) | visible: the effort ring (mark: none · dot · `L` · `M` · `H` · `X` · bolt) and the model's short name (`Opus 5.5`, `gpt-6.1-sol`), no provider · no model: Choose model · `aria-label` "{provider/id}, thinking {level} — Change Model & Thinking" · desktop `title` "{provider/id} · thinking {level} · Change model & thinking (Ctrl+P)" (no effort choice: the thinking part left out; the key as the key table has it, §app.keyboard/hover-text) |
| Login indicator (§app.claude-logins/active-login) | visible: the avatar's letters (`o`, `ow`) or number (`2`); at a composer 620px or wider, the email beside it · `aria-label` "Claude login: {email}" · `title` as that claim says |
| Reason: TUI-live | Read only while this session is open in the TUI. |
| Reason: archived | This session is archived. Unarchive it to send. |
| Reason: busy (server `code:"busy"`) | the session reopens read only: Read only while this session is open in the TUI. |
| Reason: connecting / reconnecting / gave up | see Connection above |
| Busy fallback, when the message was already typed and rejected | the draft stays in the textarea (not cleared), plus the busy reason. No banner |
| Too big to send (§chat.composer/message-limit) | reason line and announcement, on a Send, Steer or `/compact` over the limit, a shell-mode Run over it (as its refusal), and messages handed back after the chat's socket closed for size: That message is too big to send (over 16 MB). It's still in the composer. · an extension dialog's answer over it (toast and announcement, the dialog stays open): That answer is too big to send (over 16 MB). The dialog is still open. · a send refused because a starting chat already holds the limit (reason line and announcement, §chat.transcript/send-while-starting): That message is too big to send while this chat starts (over 16 MB waiting). It's back in the composer. · anything else refused for that (toast and announcement): This chat is still starting with over 16 MB waiting, so that wasn't done. Try again once it's open. |
| Turn error banner (in thread; goes once a newer turn starts) | **The turn stopped with an error.** {message}. Your messages are kept. Send again to retry. |
| Start failure banner (in thread, §chat.transcript/states) | **This chat didn't start.** {message}. Your message is back in the composer. Send again to retry. · more than one: Your messages are back in the composer. · none came back: {message}. |
| Mic (§chat/voice) | `aria-label`/`title`: Dictate · recording: Stop Recording · transcribing: Transcribing · setting up: `Dictate — setting up voice, {n}%` · not set up: `title` "Dictate · Voice isn't set up on this host yet" · unsupported: `title` "Voice needs HTTPS or localhost." (no microphone API: "This browser can't record audio.") |
| Dictation strip | Starting the mic… · `Recording {m:ss}` · `Recording {m:ss} · {s} s left` · `Transcribing {m:ss}…` · Cancel Recording · group label "Dictation" |
| Dictation errors (strip; `Try Again` where the clip is kept, then Dismiss) | Mic blocked: "The browser blocked the microphone. Allow it for this site, then try again." · no mic: "No microphone found." · didn't start in time (§chat.voice/capture): "The microphone didn't start within 10 seconds. Quit and reopen Sova or your browser, then try again." · other: "Couldn't start the microphone. {message}." · nothing heard: "Didn't catch any speech. Nothing was inserted." · empty transcript: "Heard audio but no words. Nothing was inserted." · failed: "Couldn't transcribe the clip. {reason}. Your recording is kept." · voice removed meanwhile: "Voice isn't set up on this host anymore." |
| Dictation, backgrounded (toast and announcement) | Recording stopped when the app went to the background. Transcribed {m:ss}. |
| Dictation announcements | Recording. · Recording cancelled. · Transcribing. · `Inserted {n} words.` (1: `Inserted 1 word.`) · `{s} seconds left.` at 0:30 |
| SR announcements | Working. · Reply finished. · The turn stopped with an error. (once per error, and it replaces that turn's "Reply finished." — an errored turn still settles, and two endings would read as two turns) · This chat didn't start. Your message is back in the composer. (once; the second sentence only when one came back) · Stopped. Your message is back in the composer. (a Stop that took a message back before its chat started, §chat.transcript/send-while-starting; never "Removed from the queue.") |

## §design.copy-deck/composer-flyout — Composer flyout

| Where | Copy |
|---|---|
| Trigger | `aria-label`: More Actions · `title`: More Actions (Ctrl+K), the key as the key table has it (§app.keyboard/hover-text) |
| Trigger opens | the command palette on its Actions tab, on this chat: search "Search sessions, projects, views and actions" (§app.command-palette/opening); `aria-haspopup="dialog"` |
| Palette's chat actions (among the Actions, §app.command-palette/rows) | Attach images · Hide tool calls (hidden: Show tool calls) · Hide thinking (hidden: Show thinking) · Playbooks |
| Chat actions, off | the composer's own reason · Playbooks with no Sova chat: Only a chat open in Sova can send a playbook. · no message box: This chat has no message box on screen. (§app.command-palette/disabled) |
| Model panel `aria-label` | Model and thinking |
| Model panel summary (its first line) | {model} · {backend} · {effort}, e.g. Opus 5.5 · claude-code-cli · high (no effort choice: {model} · {backend}) |
| Model panel rows | Model · the Thinking group |
| Model row | {id} · {provider} (`title`: {provider/id}) · no model: Choose model |
| Thinking group label | Thinking |
| Thinking rows | the model's levels, verbatim and in ladder order: off · minimal · low · medium · high · xhigh · max |
| Thinking disabled `title` | Thinking changes wait until this turn finishes. · else the composer reason for that state |
| Back from the picker (to the model panel) | `Back` |
| Login panel `aria-label` | Claude login |
| Login panel rows | a group per account (its email · Unknown account), then This device; each login's name, and "Borrow" · "After this reply" · or the disabled reason; the waiting line, Cancel switch, and the resend note, per §app.claude-logins/switch-login, /switch-queue and /switch-cost |
| Thinking error title | Couldn't set thinking to `{level}`. |
| Thinking error: running | Thinking changes wait until this turn finishes. You're still on `{level}`. |
| Thinking error: unknown level | pi doesn't know this thinking level. You're still on `{level}`. |
| Thinking error: timeout | The server didn't confirm the change. You're still on `{level}`. |
| Thinking error: other | {server message}. You're still on `{level}`. |
| Thinking error action | Dismiss |

## §design.copy-deck/sandbox — Sandbox (§chat/sandbox)

| Where | Copy |
|---|---|
| Flyout group label | Sandbox |
| Flyout rows (`menuitemradio`, checked on the reported state) | Off · Subagents only · On |
| Row `title`, Off | Off: nothing is confined, neither this session's tools nor its subagents. Applies from the next tool call, and to subagents started or resumed from now. |
| Row `title`, Subagents only | Subagents only: this session's tools run unconfined; subagents in its worktrees write only there. Applies from the next tool call, and to subagents started or resumed from now. |
| Row `title`, On | On: this session and its subagents. Applies from the next tool call, and to subagents started or resumed from now. |
| Composer shield word | (On with full enforcement, Subagents only, Off: none) · Partial · Unavailable · Not enforced · Turning on… (On while it is still starting) |
| Status line while turning on | Sandbox turning on… |
| Composer shield `title` / accessible name | {status}: the extension's status line (below, TUI `/sandbox`) |
| Toast and announcement on a change | {status}. Running subagents keep theirs until resumed. |
| Toast when the state did not change | {status} (the extension's own line) |
| Off asked of a host without it (an older server) | This host's Sova has no Off; its sandbox stays {status}. |
| Flip refused: another writer | Sandbox unchanged: another writer has this session. Nothing was written. |
| Flip refused: other | Sandbox unchanged: {server error} |
| Flip refused: server errors ({server error}) | Invalid or missing ?path= (must be a .jsonl under the pi sessions dir) · Expected JSON body { state: "off" \| "subagents" \| "on" } or { on: boolean } · state and on disagree · Session file not found · why the chat couldn't open (a TUI holds it, its remote placeholder folder is gone) |
| TUI `/sandbox` usage | usage: /sandbox on \| subagents \| off \| clean [all] |
| TUI `/sandbox` caches line (after the status line, §chat.sandbox/cache-cleanup) | Caches {size} of {limit} ({reason}) · cleaned {when}, freed up to {freed} · over the limit: Caches {size}, over the {limit} limit ({reason}): everything left was used recently · never cleaned: Caches: not cleaned yet · cleanup off: Caches: automatic cleanup off · {reason}: your maxSizeGB setting · 5% of the disk · 5% of free space · the 2 GB minimum |
| TUI `/sandbox clean` result | Caches cleaned: freed up to {freed}; {size} left of {limit} |
| TUI `/sandbox clean all` result | Caches cleared: freed up to {freed}; kept only what was used in the last hour |
| TUI `/sandbox clean` refused (another cleanup running) | Caches: a cleanup is already running. Nothing was removed; try again later. |
| TUI `/sandbox clean` failed | Caches: the cleanup failed ({error}). Nothing more was removed. |
| Invalid `caches.json` (notice) | Sandbox: `caches.json` is invalid ({error}); cache cleanup is off. The sandbox is unaffected. |
| TUI footer | sandbox on (and its suffixes, §chat.sandbox/toggle) · Off: sandbox off · Subagents only: nothing |
| Unavailable refusal (tool error) | Sandbox unavailable: {reason}. Nothing ran. Turn the sandbox off to run tools unconfined. |
| Denial note (end of a tool result) | [sandbox: a write or connection outside the policy was refused] |
| Hidden results omitted (end of find/grep output) | [sandbox: {n} result line(s) under hidden paths were omitted] |
| Worker `/sandbox off` refused | Sandbox: this session was started with --sandbox on (a worker inherits it from its parent); it cannot be turned off here |
| Proxy refusal (403 body) | sova sandbox: {host} is not in the sandbox proxy allowlist |
| Proxy refusal, port (403 body) | sova sandbox: port {port} is not in the sandbox proxy allowlist |
| Proxy refusal, local address (403 body) | sova sandbox: {host} resolves to {address}, a local address, which is not in the sandbox proxy allowlist |
| Per-project loosening ignored | Sandbox: `.sova/sandbox.json` can only tighten; ignored `{key}`. |
| TUI `/sandbox` (describeActive) | Off: Sandbox off · workers unconfined · Subagents only: Sandbox subagents only · workers in tracked worktrees write only there · Sandbox on · {level} · full enforcement · Sandbox on · {level} · partial enforcement ({reasons}) · Sandbox on · {level} · unavailable: {reasons} (tools refuse) · not enforced (a remote session): Sandbox on · {reasons}, e.g. Sandbox on · not enforced on remote; with no reasons, Sandbox on · not enforced |
| TUI transcript marker (terminal only; Sova's transcript shows none) | Sandbox → on · {level} · {enforcement} enforcement (not full adds: · {reasons}) · not enforced: Sandbox → on · {reasons} (no reasons: not enforced) · Sandbox → subagents only · Sandbox → off |
| `agent_list`, per worker | sandbox: on · sandbox: on, narrowed to {path} · sandbox: write-only to {path} · sandbox: none |
| Overseer, lowering refused (`sova_set_session`) | Lowering a session's sandbox needs the user's approval: ask with sova_card, listing the session, and set it in the turn the user's click starts. Nothing was changed. |
| Overseer, lowering refused (`sova_create_session`) | Starting a session with its sandbox lowered needs the user's approval: ask with sova_card first (say the session starts with its sandbox lowered, and to what), and create it in the turn the user's click starts. No session was created. |
| Overseer, results | `sova_set_session`: sandbox {Off \| Subagents only \| On} (from its next tool call; running subagents keep theirs until resumed) · `sova_create_session`: Sandbox: {state} (this session only). |

## §design.copy-deck/playbooks — Playbooks (§chat/playbooks)

| Where | Copy |
|---|---|
| Flyout row (§chat/composer) | Playbooks · chat sessions only, absent in a watch view · while the composer is blocked: `aria-disabled`, described by the composer's reason |
| Modal title | step 1: Playbooks · step 2: {title}, the playbook's own |
| Group headings | This project · Yours · Sova (a group with no rows has no heading) · Sova's heading is its fold toggle: the arrow and the word Sova, no count; its accessible name is Sova, its open or folded state given by `aria-expanded` |
| Row | {title} · under it {description}, one line, truncated, the full text in the row's `title` · no description: the title alone · frontmatter `title`, else `name`, else the id (each skipped when missing, empty or whitespace-only) |
| Step 1 foot | `Close` |
| Loading | skeleton rows after 300ms, no words |
| Load failed | `.banner-error` **Couldn't load the playbooks.** {error} · action `Retry` |
| Empty (no rows in any group) | No playbooks yet. |
| User folder unreadable | We couldn't read your playbooks folder, so yours aren't listed. {error} |
| This project, remote | the server's message: This session's files live on {target}. Project playbooks are read from local folders only · client fallback, no message sent: This session's files live on its target, so project playbooks aren't listed. |
| This project, missing | the server's message: cwd must be an absolute path · {path} doesn't exist · {path} is not a folder · Sova can't read {path} ({code}) · Sova couldn't read {path}/.sova/marketing/playbooks: {error} · client fallback, no message sent: We couldn't read this session's folder, so project playbooks aren't listed. |
| Step 2 body | {description} (the title is in the modal head, not repeated) · textarea label: Anything to add · hint: {promptHint} verbatim, or no hint |
| Buttons, step 2 | `Back` · `Send Playbook` (the label never changes; there is no in-flight label) |
| Send blocked | the composer's reason for that state, with its icon, beside `Back` (§design.copy-deck/composer, §design.copy-deck/connection) · model turned off: {ref} is turned off in Settings → Models. Pick another model, then send this again. |
| Row, description unreadable | {exact file and fault}, with the attention icon, in warn |
| Step 2, a playbook with a description in a chat that runs none | `Send Playbook` off, reason: This chat runs no playbooks. |
| Step 2, description unreadable | warn banner: Its playbook.json can't be read, so it can't run. {fault} · `Send Playbook` off, reason: Fix its playbook.json first. |
| The sent turn (verbatim, §chat/playbooks) | Playbook: {title} — {absolute dir} / Every relative path in this playbook is relative to that directory; read its files as the playbook directs. / blank line / {body} · with your text: then a line `---`, a blank line, {your text, trimmed} |

## §design.copy-deck/playbook-card — The playbook card (§chat.playbooks/run-card)

| Where | Copy |
|---|---|
| Strip | `aria-label` Playbook · the strip: {title}: {state}. Open its card. · second line: in the conducting chat: the sentence under the card's head · otherwise: Revision {n}, started {HH:MM} in this chat · in {chat title} · in another chat · its tooltip: that line in full |
| State | Ready to start · Can't start yet · Starting · Started · Running · Needs you · Idle |
| Card head | Minimize (title: Minimize the card (Esc)) |
| Under the head, started run | This chat is working. · This chat is working, with {n} helper(s) working. · {n} helper(s) working; this chat picks up when they report. · Needs you: the session list's own reason · This chat's turn ended and no helper is working. The run goes on when you answer. |
| At a wait, on the strip and in the card's foot | Continue · Stop Here · on the strip, each button's title: Sends "Continue" as your message to this chat. / Sends "Stop here" as your message to this chat. (or Send's blocked reason) (they send "Continue" / "Stop here") · Sends that word as your message to this chat. Or answer in the message box. · or Send's own blocked reason |
| From another chat | Open the Chat · The run is in {chat title} / another chat; its state shows there. |
| Putting it away | Close Card, title: Puts this run's control away. The run goes on, and Open Card on its row in the conversation still shows this record. · Close Card puts its control away. The run goes on. · on a put-away record: You put this card away. The run was not changed. |
| Eyebrow | Playbook · Sova · Playbook · Yours · Playbook · This project · then, when it changed: · changed since your last run |
| Record | inline, in the conducting chat: The card as you set it up: revision {n}. · put away: The card as you set it up: revision {n}. You put its strip away; the run was not changed. · inline, in a chat that started it elsewhere: Started {time} as revision {n} in {chat link}. This is the card as you started it. · head button: Show Card / Hide Card · floating: Started {HH:MM} as revision {n} in this chat. Progress comes in the chat's messages. · in {chat title} or a new chat, the title linking to it · 24-hour clock |
| Sections | Your choices · More options · {n} · Who runs · Steps · {n} · How it runs |
| Choice origin | Default · Same as last time · Your standing answer · From your message · Looked up · From the chat · From your alignment · empty and required: Needed · a choice you set: no label · a choice the chat fills, empty: Waiting for the chat to fill this in. (Needed beside it when required) · filled by the chat: its words, From the chat |
| Choice controls | Pick one · On / Off · One per line · Add Model (Add a model to {choice}) · Remove {model} from {choice} · record: None · On / Off · a long answer: Show All / Show Less (spoken: Show All: {choice} / Show Less: {choice}) |
| Cycle | Step 3 repeats · Steps 3, 4, and 5 repeat · Steps {a, b} repeat as a cycle: up to [n] cycles, at most {cap}; asks you after every [n] cycle(s). (Most cycles, Cycles before it asks you) · Keep going until: the stop rule is met / all cycles have run · The stop rule: {rule} · record: Up to {n} cycles; asks you after each cycle. · Stops early when {rule} · Runs every cycle, whatever the stop rule says. |
| How it runs | the server's sentence (Runs in a new chat, in a new worktree.) · May also run these Sova commands: {labels}. |
| Buttons | Start (Starting…) · Save as My Defaults (Saving…) · Repeat…, off, with a Coming tag, title: Repeats come in a later release. · Close Card |
| Foot hint | the reason Start is off · Starting… · Wait for the card to finish. · Saved as your defaults for this playbook. · Saving your changes… · Revision {n}. Start runs exactly this card. · The card changed in another tab; your change was added on top. |
| Errors | Your change wasn't saved: {why} · the server's error · toast: The playbook's card didn't open: {why} · `/` row of a broken playbook, toast: The playbook's description can't be read: {exact file and fault} |
| Announcements | {title} started. · Saved as your defaults. · opened: {title}: its setup card is in the conversation. · aligning first: {title} starts with an alignment: its setup card comes once you decide it. · Open Card on a started run: {title}: its card is open over the conversation. · Sent "{word}" to this chat. |

## §design.copy-deck/playbook-who-runs — Who runs, on the playbook card (§chat.playbooks/run-card)

| Where | Copy |
|---|---|
| Folded line | Who runs · {n} teams · {m} required members (1 team · 1 required member · no required members) · plus · {k} can't run · no teams: Who runs · the main chat alone, body: No helpers: this chat does every step itself. |
| Team block | eyebrow: {label} team · step {n} / · steps {a} and {b} / · steps {a}, {b}, and {c} (named by no step: {label} team) · heading: its goal |
| Member row | {label} · {label} × {n} · One for each of {choice} · {model} · {provider} · {effort} · Off for this run · None of its models can run · No model · why: the resolver's reason ({model} is turned off in Settings → Models, so {next} · {model} isn't one of this member's models (only these models) · None of this playbook's models can run, so your profile's model, {model}), else (a model you picked: nothing) First choice · Your profile · This chat's model, plus · Only these models · hover: Then: {model · effort}, … · its brief on its own line |
| Member controls | Change (Change the model for {member}) · only-these list: Model for {member}, only these, an option that can't run ending ({why}) or (can't run) · Runs ({member} runs) · Add Note (Add a note for {member}) → Note for {member}, placeholder Your note, for this run only · record: Your note: {note} |
| Under the members | The team adds anyone else it needs. · none: No required members: the team adds whoever it needs. · Add Team Note (Add a note for the {label} team) → Note for the {label} team, placeholder Your note for the team, for this run only · record: Your note for the team: {note} |
| A run from before teams | folded: Who runs · {n} groups · {m} roles · started before teams (1 group · 1 role · no roles; no groups: Who runs · the main chat alone) · Started before teams had goals: these are the helpers it ran with, grouped as that run grouped them. · block eyebrow: its steps only (Step 3 · Steps 1 and 3 · none) · Other helpers |
| Under the blocks | Starts with {n} helpers, each team's coordinator and monitor included; a chat runs up to {limit} at once. (1 helper) |
| Steps | who works in it: The main chat · Its own team (its one team has the step's own title) · {label} team · {a} and {b} teams · {a}, {b}, and {c} teams · its goal on its own line under its title · stops: Stops for you · Stop for me here |

## §design.copy-deck/playbook-run — A playbook's run (§chat.playbooks/start, §chat.playbooks/ways-in)

| Where | Copy |
|---|---|
| Conversation row | Playbook {title} started · revision {n} · Show What Was Sent · {time} · Open Card · record gone, toast: That run's card isn't here any more. |
| Start off for a choice the chat fills | Work out {label} with the chat first. |
| Start, while a required alignment is open | Waiting for the alignment to be decided in the chat. |
| Sova's note when /name opens a playbook that requires an alignment | row: Playbook alignment · "{title}" starts with an alignment; its card waits for your decisions. · message: [playbook_align {id}] The playbook "{title}" starts with an alignment. / Reason: "{title}" starts with an alignment; its card waits for your decisions. / Open the alignment now with the align tool, with these questions in this order, each question's topic exactly its id; recommend an answer to each from what the person asked. · one line per question: {qid}: {ask} · The person's words with the playbook: {text} · Once the person has decided every question, Sova fills the card from the decisions and shows it; don't fill its choices yourself and don't start anything. If the alignment is dropped, the card shows with those choices for you to work out with the person. |
| The page editing a choice the chat fills, refused | {label} is worked out with the chat: ask it there. Nothing was changed. |
| A chat that already runs a playbook | refusal (toast on open, the card's error line on Start): This chat already runs the playbook {title}, and a chat runs one playbook. Start this one in a new chat. · its `/` rows, in place of the description: This chat already runs {title}. Opens in a new chat. · Playbooks dialog notice: **This chat already runs {title}.** A chat runs one playbook. A playbook with a card opens in a new chat. · announcement: {picked title} opened in a new chat: this chat already runs {title}. · toast, no chat made: The playbook didn't open in a new chat: {why} · a chat made: A new chat was made, but the playbook didn't open in it: {why} |
| A value the chat set | From the chat, beside a member's model, beside Runs on an optional member, after a member's or team's note, beside an optional stop's Stop for me here, under the cycle line and beside Keep going until (record: after Stops early when …); gone once you change it |
| Refused to a chat or a script | closing: Only the person closes a playbook card, on the card in Sova's page. Nothing was closed. · another chat or a script setting more than choices: Only the person, or the chat showing this card, changes its models, members, notes, stops and cycle settings. A script or another chat may fill in its choices. Nothing was changed. · an off-list model for an only-these member: {label} runs only on the models its playbook lists. |
| A new chat a run starts in | {title} (playbook) |

## §design.copy-deck/playbook-flow — The playbook's flow (§chat.playbooks/flow)

| Where | Copy |
|---|---|
| Section title, folded | Flow · {n} steps · steps {a}, {b}, and {c} repeat · Flow · {n} steps · step {a} repeats · no cycle: Flow · {n} steps · Flow · 1 step · states: Flow · states and the moves between them |
| Under the drawing | before Start: Drawn from this card: change a stop or the cycle's settings and the drawing follows. · after Start: The plan as it was at Start. Progress comes in the chat's messages. |
| A step | {title} · its teams, or Main chat · stops for you · optional stop: on / off |
| The cycle | again: at most {n} · asks you after each / every {k} / at the end · or until its stop rule |
| A state machine | each move: {event} · with a limit: {event} (at most {n}×) · a quiet end: ends quietly |
| Caption of a started run | Started · which step it's on isn't tracked yet |

## §design.copy-deck/images — Images

| Where | Copy |
|---|---|
| Attach row (composer flyout) | Attach images |
| Pending list `aria-label` | Attachments |
| Pasted image name | Pasted image |
| Remove / Dismiss `aria-label` | Remove {name} · rejected: Dismiss {name} |
| Rejected: wrong type | Unsupported type (the meta line fits about 18 mono characters; the full reason is in the announcement) |
| Rejected: too large | Over 5 MB |
| Rejected: too many | Over 8 images |
| Drop overlay | Drop images to attach · reject: Only images can be attached |
| Announce: added | {n} images attached. (1: "1 image attached.") |
| Announce: rejected | {name} wasn't attached. {reason}. |
| Thumb list `aria-label` | {n} images |
| Alt, user row | Image in your message · Image {i} of {n} in your message |
| Alt, tool result | Image from tool result {toolName} · Image {i} of {n} from tool result {toolName} |
| Alt, pending attachment | attachment |
| Path attachment summary | Attachment {name} · {size} |
| Path attachment, file gone | No longer on disk · over the cap: Too large to show · {size} |
| Alt, path attachment | Attachment {name} in your message |
| Path chip `aria-label` | Open image {name} · gone: Copy path {path}, no longer on disk |
| Path chip, gone | · No longer on disk (`title`: "{path} · No longer on disk. Select to copy the path.") · on copy: Copied path. |
| Tool card section label (paths) | Attachments · {n} |
| Lightbox counter | {i} / {n} |
| Lightbox buttons | Close Image · Previous Image · Next Image · a drawing's picture only: Save Image |

## §design.copy-deck/model-menu — Model menu

| Where | Copy |
|---|---|
| Opened from | the Model row on the composer flyout's model panel (see "Composer flyout" above) and `Ctrl+P` / `⌘P` |
| Menu `aria-label` | Choose model |
| Search placeholder / label | Search models · on one provider's step: Search {provider} |
| Listbox `aria-label` | Models · on one provider's step: {provider} models |
| Group labels | Favorites · Providers · while searching on Providers: each provider's name |
| Provider row caption | {n} models · 1 model |
| One provider's head | {provider} |
| Foot (≥768) | `↑` `↓` to move · `Enter` to choose · `Esc` to close |
| No matches | 0 models match “{query}”. |
| No models | 0 models have credentials. Log in with `pi` in a terminal to add one. |
| Load failed | **Couldn't load models.** Your current model is unchanged. · `Retry` |
| Blocked, running | **Model changes wait until this turn finishes.** Stop or wait, then pick one. |
| Composer reason while pending | Switching model… |
| Announce on success | Model changed to {id}. |
| Toast on success | Model changed to {id}. |
| Error title | Couldn't switch to `{id}`. |
| Error: no credentials | {provider} has no credentials set up. Log in with `pi` in a terminal, then try again. You're still on `{current}`. |
| Error: unknown | pi doesn't know this model. It may have been removed from your config. You're still on `{current}`. |
| Error: running | Model changes wait until this turn finishes. You're still on `{current}`. |
| Error: timeout | The server didn't confirm the switch. You're still on `{current}`. |
| Error: other | {server message}. You're still on `{current}`. |
| Error action | Dismiss |

## §design.copy-deck/mode-menu — Mode menu

| Where | Copy |
|---|---|
| Trigger (composer foot, right end) | icons: the major mode's (normal: sliders), one per minor mode on, a letter in a rounded square per project mode on; folded where the foot is too tight for them (§chat.mode-menu/trigger): the first icon, then +{n}, the other modes' count (+3); then the chevron; words beside them only at a composer 620px or wider: {mode} · {minor} · {project mode} …, or "Mode" before this chat's state arrives (`aria-label`/`title`, always: "Mode: {label}", plus ", applies after this turn" when pending) |
| Menu `aria-label` | Mode |
| Group labels | Major mode · Minor modes · This project · {name} ("This project" with no name; only with project modes) · Your modes (only with personal modes, §chat.mode-menu/personal-modes) · Profile |
| Personal mode row | as a project mode's row and states; a personal mode that replaces a project mode of its id adds to its state line: Replaces this project's {id}. · its approval panel's lead reads {id} comes from your modes folder. in place of {id} comes from {project}'s files. |
| Project mode row (§chat.mode-menu/project-modes) | {id} (mono) / its `MODE.md` `description`; the state line under it: broken: Can't turn on: {problem} · removed: Removed from the project. This chat keeps it until you turn it off. · changed: Changed since you turned it on. Turn it off and on to load the changes. · on, files broken now: Its files have a problem now: {problem}. This chat keeps the version it turned on. · needs approval: Asks before turning on: it runs {n} tool(s). (with commands or hooks, what it runs: it runs 1 tool, 1 command and 1 hook.) · on, tools changed since approval: Its tools changed since you approved them, so they won't run. Turn it off and on to approve them again. · on, hooks waiting for you (§chat.mode-menu/project-mode-hooks): Hooks need your approval. Its tools and commands run; its hooks wait for you. · on, hooks over their budget: Hooks paused: a hook ran 10 times in 10 minutes. |
| Trigger with project modes | {mode} · {built-in minors} · {project modes}, e.g. delegate · spec · deploy-notes |
| Approval panel | Back · title: Turn on {id}? · {id} comes from {project}'s files. Turning it on lets the model run this tool / these {n} tools in this chat's folder. · one card per tool: {name} (mono), {description}, {command argv as one line} (mono) · foot: Runs from {dir}. Approval covers its tools and every file in this folder. We ask again when any of them changes. · when a tool starts a bare program: {node} is this machine's own program, so the approval doesn't cover it. (two: {node and sh}; three or more, with the serial comma: {node, python3, and sh} are this machine's own programs, so the approval doesn't cover them.) · buttons: Approve and Turn On (primary; while saving: Turning On…) · Cancel |
| Approval panel, a mode with commands or hooks | lead: {id} comes from {project}'s files. Turning it on lets the model run {n} tool(s), you and scripts run {n} command(s), and {n} hook(s) run after things happen in this chat, in this chat's folder. (each part only when it has some) · a command card: mode.{id}.{name} (mono), {description}, {command argv} (mono) · a hook card: After each reply / When a reply starts, {command argv} (mono) · foot: Runs from {dir}. Approval covers what it runs and every file in this folder. We ask again when any of them changes. |
| Approve Hooks chevron | icon only; `aria-label`/`title`: Approve Hooks (opens the hooks panel; switches nothing) |
| Hooks panel | Back · title: Approve {id}'s hooks? · {id}'s hooks run these programs after things happen in this chat, without asking. Someone other than you turned it on, and only you can approve its hooks. · one card per hook · buttons: Approve Hooks (primary; while saving: Approving…) · Cancel · announced: {id}'s hooks approved. · refused: **Couldn't approve the hooks.** {reason}. Nothing was approved. |
| Mode command refused (to the caller) | mode.{id}.{name} wasn't run: project mode {id} is off in this chat. · …: project mode programs don't run while the sandbox is on. Turn the sandbox off to use {id}'s commands. · …: this version of {id} isn't approved. Approve it in the mode menu. · …: the files of {id} changed since it was approved. Approve {id} again in the mode menu. · …: 4 mode commands of this chat are already running. Try again when one finishes. · {id} has no command {name}. |
| Approval out of date (warn banner in the panel) | Its tools changed while this was open. These are the tools it has now. Check them again before you approve. |
| Project tool refused (to the model) | {tool} wasn't run: the files of {id} changed since it was approved. Ask the user to approve {id} again in the mode menu. |
| Project tool refused under the sandbox (to the model) | {tool} wasn't run: project mode tools don't run while the sandbox is on. Ask the user to turn the sandbox off to use {id}'s tools. |
| Typed: mode needs approval (§chat.mode-menu/typed-commands) | Minor mode {id} not turned on: {id} runs the project's own tools: approve it from a Sova chat's mode menu first |
| Typed: anything else | Usage: /mode [normal\|delegate\|strict on\|strict off\|subagents <profile>\|{minor} [on\|off] …\|<project mode> [on\|off]\|project:<project mode> [on\|off]] · for `/align`: Usage: /align on\|off |
| Worker turning a project mode on | a worker gets its project modes from the session that started it |
| Mode rows | each row's name follows its icon, the same icon the trigger uses (the menu is the trigger's legend) |
| Profile row / Delegate detail | subagents icon (branching nodes) · Profile · {name} / Profile: {name} — while the chat's model was changed by hand: {name} (edited) (§chat.profiles/edited) · a chat with no profile: Profile / Delegate's own description |
| Profile picker | Back · Profiles · Search profiles · each profile (yours, this project's, then the built-in ones): {name} / {footprint} · no Off · a project profile needing approval, disabled: Approve it in Settings first · empty: No profiles yet. Save Current as Profile makes one. (a chat with no profile: No profiles yet. Make one in Manage Profiles…) · Manage Profiles… · Save Current as Profile (not on a chat with no profile) |
| Descriptions | from pi-config `MODE_DESCRIPTIONS` (state.ts): normal: Pi as usual · delegate: Orchestrate: route planning, investigation and implementation to workers by profile · create: Configure and extend Sova: everything Delegate does, plus every way to make Sova yours. · minors, from pi-config `MINOR_DESCRIPTIONS` (minor.ts): align: Align with the user on what to build (architecture, UX, scope) before building · spec: Scope work from the project's .sova/spec documentation, propose changes in drafts, and promote them once implemented · vis: Draw small inline visuals (vis fences: flow, sequence, tree, timeline, chart, …) when a picture explains faster than prose, and Lookbooks when asked: one page from several models, side by side · memory (§chat.mode-menu/memory-panel): the chosen type's row description, from `MEMORY_TYPE_INFO` (shared/memory.ts), not `MINOR_DESCRIPTIONS`: UniiChat: Endless chat: the model works from a summary of the whole chat and opens any part of it word for word · Zoomable compaction: Compaction the model can undo: when the chat compacts, older turns become summary lines it can open word for word; while memory is on, the detail line under it: UniiChat — by Victor Taelin · Zoomable compaction — Sova |
| Delegate gear | icon only; `aria-label`/`title`: Configure Delegate (opens Settings → Profiles on the profile whose helpers this chat runs, at its Models part; switches nothing) |
| Create gear | icon only; `aria-label`/`title`: Configure Create (opens Settings → Profiles on the profile whose helpers this chat runs, at its Models part; switches nothing) |
| Spec gear | icon only; `aria-label`/`title`: Configure Spec (opens Settings → Profiles on the profile whose helpers this chat runs, at its spec writer's row; switches nothing) |
| Memory type chevron | icon only; `aria-label`/`title`: Memory type (opens the Memory type panel: Back · title: Memory type · Type: {type} · {by} / its description (no design link and no size: Settings → Memory holds each type's Summary size) · foot: This chat only. Kept while memory is off. · refused pick: **Couldn't change memory.** {reason}. Your memory choice is unchanged.) |
| Foot (§chat.mode-menu/save-for-new-chats; the first that applies) | strict: {on\|off} · then: just after a press: the Saved line below · in Create: the Foot in Create row · an older server: A switch here is this chat's own. New chats start from the default profile. · this chat's profile isn't the default: New chats start from {default}. Choose the default in Settings → Profiles. · this chat differs from a new chat on its profile: New chats start in {mode · add-ons}. (with ", on {model} · {effort}" when the model or effort differs) · otherwise: A switch here is this chat's own. New chats start from {default}. ({default}: the default profile's name; the default profile while unknown or with none) |
| Foot after Update (announced, polite) | Saved. New chats start in {mode · add-ons}. · this chat's profile isn't the default: Saved to {name}. New chats still start from {default}. (worded from what the save wrote) |
| Foot in Create | strict: {on\|off} · Create is chosen in each chat, so no profile starts in it. Update {name} saves {mode · minors}. |
| Create row, a chat that can do less (also under the setup card while the chat is in Create; both when both apply) | With its sandbox On, this chat can't write files on this computer, reach Sova's commands, or run project tools. · On a remote machine, this chat can't use project modes or cards. |
| Default button | none: `Make {name} the Default` and `Already the default` are gone; the default is chosen with Make Default in Settings → Profiles |
| Older button | Save as default (an older Sova's): title New sessions will start from {mode · strict · minors}. · already (when this chat's mode, strict flag, minors and subagent profile match): New sessions already start from {mode · strict · minors}. · announced: Default saved: {mode · strict · minors} · Subagents: {name}. · its foot in Create: Save as default saves {mode · strict · minors}. |
| Save failed (`saveDefault`, scripts and older pages only) | **Couldn't save the default.** {reason}. The server reason states which default was written on a partial failure; no blanket "Nothing was saved" suffix contradicts it |
| Pending | **Applies after this turn.** This turn keeps the old mode, and so do messages queued during it. Your next message follows the new one. |
| Can't switch | **This chat can't switch.** Modes aren't available in this chat, or another program wrote this session. |
| Switch failed | **Couldn't switch the mode.** {reason}. Your mode is unchanged. |
| Load failed | **Couldn't load the modes.** Your mode is unchanged. Close this and try again. |
| Transcript marker | Mode → {mode} · Minor mode: {minor} on\|off (a project mode by its id, the same way) · Strict mode on\|off (shown as recorded) |
| Toast (a switch, from the menu or typed) | Mode: {mode} · Minor mode: {minor} on\|off (a project mode by its id) |

## §design.copy-deck/your-click — What only your own click passes (§app.access/your-click)

Each refusal is the route's answer to a chat, a script, an extension or the Overseer, and says where
the person clicks.

| Approval | Refusal |
|---|---|
| A project's run buttons | Only the user approves a project's run buttons. Ask them to press Approve Run Buttons on the project page's Offers list. Nothing was approved. |
| A profile's powers | Only the user approves a profile's powers. Ask them to press Approve in Settings → Profiles or on the profile picker. Nothing was approved. |
| A schedule | Only the user approves a schedule. Ask them to press Approve in the Playbooks dialog or the Overseer's Approvals & Schedules. Nothing was approved. |
| A Project Overseer power | Turning on a Project Overseer power needs the user's own click. Ask them to turn it on in the project page's Settings tab. Nothing was changed. |
| Lowering a sandbox | Only the user lowers a chat's sandbox. Ask them to pick it from the Sandbox rows in that chat's composer. Nothing was changed. |
| Going back past a sandbox raise, not from the page | Only the user lowers a chat's sandbox. Ask them to rewind this chat in the page. Nothing was changed. |
| A project tool | Approving a project mode's tools needs the user's own click. Ask them to turn {id} on in that chat's mode menu. Nothing was turned on. |
| A schedule through a mesh peer, its proof failed or missing | This computer couldn't confirm your click with the one the schedule is on. Try Approve again, or approve it on that computer's page. Nothing was approved. |
| Trusting a network | Only the user trusts a network. Ask them to press Trust on the Access page. Nothing was trusted. |
| Restarting Sova | Only the user restarts Sova. Ask them to press Restart Sova in Settings → General. Nothing was restarted. |
| Updating Sova | Only the user updates Sova. Ask them to do it in Settings → General. Nothing was changed. |
| How much CPU agents may use | Only the user changes how much CPU agents may use. Ask them to do it in Settings → General. Nothing was changed. |
| Turning on public links | Only the user turns on public links. Ask them to press Turn On in Settings → Public links. Nothing was turned on. |
| Downloading cloudflared | Only the user downloads programs. Ask them to press Download in Settings → Public links. Nothing was downloaded. |
| The Cloudflare Account token | Only the user saves or removes the Cloudflare token. Ask them to do it in Settings → Public links. Nothing was changed. |
| Sharing a session by public link: create, add a recipient, relink, update, extend, edit | Only the user shares a session by public link. Ask them to do it from the Sharing tab in that chat's Session detail. Nothing was shared. |
| Sharing a session through a mesh peer, its proof failed or missing | This computer couldn't confirm your click with the one the chat is on. Try again, or share it on that computer's page. Nothing was shared. |
| Making or extending a preview link | Only the user makes or extends a preview link. Ask them to do it on the project page's Previews card. Nothing was changed. |
| Starting a setup chat for public links | Only the user starts a setup chat. Ask them to press Set Up With a Chat in Settings → Public links. Nothing was started. |
| Choosing where links open (a chat, the Overseer, an extension) | Only the user changes where links open. Ask them to pick it in Settings → Public links. Nothing was changed. |
| A design run's Start | Only your own click on the Lookbook's brief in Sova's page starts the designs. |
| A design run's brief, and answering a Lookbook Creative Director | Only your own click on the Creative Director's card or the Lookbook's brief in Sova's page answers this. |
| Bringing in a design image, or a signed-in capture | Only your own click on the Lookbook card in Sova's page answers this. |
| A design image's note, or Describe Again | Only your own click on the image in Sova's page changes this. |
| Apply of Sova's own checkout | Only the user restarts Sova. Ask them to press Restart Sova in Settings → General. Nothing was restarted. |
| A card's click, not from the page | Only the user answers a card. Ask them to click it in that chat. Nothing was sent. |
| A card owner's trust | Only the user trusts a project's or an extension's cards. Ask them to press Trust {name}'s Cards on the card. Nothing was trusted. |
| Linking a computer an extension proposed | Only the user links a computer or gives it more access. Ask them to answer the dialog Sova shows in its page. Nothing changed. |
| The same, from an extension's page | An extension's page can't answer Sova's dialog. Answer it in Sova's own page. Nothing changed. |
| Proposing, not with an extension's key | Only an extension's program proposes a link. Pair a host on the Mesh page instead. Nothing changed. |
| Letting an extension link computers without asking, on or off | Only the user lets an extension link computers without asking. Ask them to turn it on in Settings → Extensions. Nothing changed. |
| Adding or changing an extension | Only the user changes extensions. Ask them to do it in Settings → Extensions. Nothing was changed. |
| The same, from an extension's page | An extension's page can't change extensions. Open Settings → Extensions in Sova itself. Nothing was changed. |
| A playbook run's Start | Only the user starts a playbook run. Ask them to press Start on its card in Sova's page. Nothing was started. |
| A playbook's defaults | Only the user saves a playbook's defaults. Ask them to press Save as My Defaults on its card in Sova's page. Nothing was saved. |
| Opening a link in your browser (a chat, a script, an extension, the Overseer, or not from this computer's own page) | Only the user's own click on a link in Sova's page opens it in their browser. Nothing was opened. |
| The same, from an extension's page or a frame | A link opens in your browser only from Sova's own page. Nothing was opened. |
| Through a mesh peer, any of the others | Only the user approves this, on the page of the computer it belongs to. Open Sova on that computer. Nothing changed. |

## §design.copy-deck/create-mode — Create (§chat/create-mode)

| Where | Copy |
|---|---|
| Asked to change Sova's own code | Create doesn't change Sova's own code. It can change this project's settings, as it can on any project. |
| Nothing supported can do it | Sova can't {what they asked} today. The nearest ways are {ways}. |
| Naming Create where it can't be named | Create is chosen in a chat's own mode menu, so {a profile \| an automation \| the Overseer \| a project overseer} can't name it. Nothing was changed. |
| Saving it as the default | Create is chosen in each chat, so no default holds it. |
| `/mode create` in a terminal, or sent as text to a chat | Mode not changed: Create is chosen in a Sova chat. |
| `/mode create` sent to a chat from anywhere else | Create is chosen in the chat itself, so a message sent to it can't switch it. Nothing was sent. (the Overseer and a project overseer get the deck's refusal, naming them) |
| A chat that can't take the switch yet | This chat can't switch to Create: it runs older code or is open somewhere else. Reload it, then try again. |
| A topic that isn't listed | No topic {topic}. Topics: {topics}. |
| A setting no card holds (each names where to make the change) | Public links stay on their own screen, so no card holds them. Name it for the person: Settings → Public Links, Where links open. · Voice stays on its own screen, so no card holds it. Name it for the person: Settings → Voice, Set Up Voice. · Updates stay on their own screen, so no card holds them. Name it for the person: Settings → General, Update from. · Links between computers stay on their own screen: they are conversations and file offers, not settings. Name it for the person: the session pane's Agents tab, Remotely linked agents. · Claiming a login stays on its own screen: Create doesn't handle sign-ins or keys. Name it for the person: the Mesh page, Sync, Logins. · An internet relay stays on its own screen: it needs an accept process installed by hand. Name it for the person: the Mesh page, Dial-out pairings. |
| A setting that is a credential | Create doesn't handle sign-ins or keys. {where the person signs in} If this isn't a key, name the place for the person, who can make the change themselves: {the screen or file}. |
| Undo of a merge queue change | Change it back in Settings → Merge Queue: a save there is its own commit. |
| A card's place, eyebrow | Where it lands |
| A Sova-wide card, a check failing at Apply | {label}: {why} Nothing changed. |
| A Sova-wide card, part of it took effect | warning chip: Partly applied · banner: Partly applied: {labels} took effect. {label} didn't: {why}. Nothing else was saved. · foot: Partly applied: see above. · toast: Partly applied {id}: the card says what took effect. |
| A Sova-wide card's place | Sova-wide (on a card, where it lands) · Sova-wide, and your other computers by sync, when it spreads |
| A card waiting (a merge queue card, or any card that commits files) | chip: Waiting to save · Saves when the current branch finishes. · Saves once release {version} is published or cancelled. (the same words are Apply's toast) · button: Cancel Save |
| Apply, a grant not recorded | a warning banner, one line per approval still needed (the server's words, e.g. The schedule of {id} still needs approving, in the Playbooks dialog.) · toast: Applied {id}. 1 approval still needs you: the card says where. · {n} approvals still need you · on the folder's edits it starts Landed the folder's settings edits. · never Applied and approved |
| Cancel Save on the folder's edits, toast | Cancelled the save. The folder's edits stay. |
| A queue card's rows, heading | Merge queue |
| A mesh card's access | eyebrow: Every computer's access after this · changed: {label}: {before} → {after}, chip Changes · unchanged: {label}: {after} · shell row adds: Shell-level: it can run anything here. |
| A pairing card's field | labelled by the server · hint: This computer's own fingerprint is on the Mesh page, under Dial-out pairings. · link: Open Mesh Page |
| A card's notes, while it waits | drawn as given, above the buttons, from a live read only |
| A held Save that failed | chip: Save failed · {reason, ending "Nothing was saved."} · button: Cancel Save on a queue card and the folder's edits, Dismiss on a project card (no Saves when… line) |
| A Sova-wide card where nobody may act | Waiting for you: apply it in the chat that prepared it. |
| Settings history | by a Create chat |

## §design.copy-deck/context-window — Context window

| Where | Copy |
|---|---|
| Head ≥720px, beside the ring | `{tokens} / {window}` (e.g. `222k / 1M`) · window unknown: `{tokens}`, no ring |
| Head <720px, beside the ring | `{tokens}` (e.g. `222k`) · window unknown: `{tokens}`, no ring |
| Percent | never shown in the head; only in the Title / AT sentence below |
| Compacted | compacted (no ring) |
| Title / AT, with a window | Context: {tokens, comma thousands} of {window} tokens ({pct}%), as of the last reply. |
| Title / AT, window unknown | Context: {tokens} tokens, as of the last reply. This model's limit is unknown. |
| Title / AT, compacted | Context was compacted. The next reply reports the new size. |
| No reply yet | (nothing shown) |

## §design.copy-deck/markdown-and-code — Markdown and code

| Where | Copy |
|---|---|
| Code block button | Copy Code |
| After copying (1.5s) | Copied |
| Copy failed (1.5s) | Couldn't copy |
| Announce | Copied code. |
| Language label, no info string | text |
| Link suffix (visually hidden) | (opens in a new tab) |
| Remote image link | Image: {alt} · no alt: Image: untitled |
| Inline data image alt | {alt} · no alt: Image in this reply |

## §design.copy-deck/slash-commands — Slash commands

| Where | Copy |
|---|---|
| Menu head | Commands · {n} |
| Listbox `aria-label` | Commands |
| Row name | /{name} |
| Source chip | ext · prompt · skill · playbook |
| Empty | 0 commands match “/{query}”. Enter sends it as a message. · touch mode (§chat.composer/behavior): 0 commands match “/{query}”. |
| Foot (≥768) | `Enter` or `Tab` to insert · `Esc` to close |
| Announce | {n} commands available. · empty: 0 commands match. |
| Thread row after sending | Ran `/{name} {args}` |
| Needs TUI (thread row) | `/{name}` needs the terminal UI. Run it in pi in a terminal. |
| Needs TUI (menu line 2, if the contract gains a flag) | Needs the terminal UI |

## §design.copy-deck/new-session-dialog — New Session dialog

| Where | Copy |
|---|---|
| Title | New Session |
| Field label / hint | Folder · pi runs in this folder and can read and change files in it. |
| Field, nothing chosen | Choose a folder |
| Recent label | Recent folders |
| Picker | group label "Choose a folder" · breadcrumb `aria-label` "Path" · buttons `Home`, `Recent`, `Use This Folder` · checkbox "Show hidden folders" · filter placeholder "Filter", `aria-label` "Filter folders in {name}" / "Filter recent folders" · list `aria-label` "Subfolders of {name}" / "Recent folders" · symlink tag "link" |
| Picker notes | Loading folders… · No subfolders in {name}. You can still start the session here. · 0 of {n} match “{filter}”. · Showing the first 500 folders, A to Z. Filter to narrow them. · Sova can't read this folder. Pick another one. · This folder doesn't exist. Pick another one. · Couldn't list this folder. {server message} · No recent folders yet. Sessions you start add theirs here. |
| Buttons | `Create Session` (pending: "Creating…"; `title` "Create Session (Ctrl+Enter)", "(⌘Enter)" on a Mac) · `Cancel` |
| 4xx error | {server message}, or: That folder doesn't exist. Pick one that does. |
| Other error | **Couldn't create the session.** Nothing was written. Try again. |
| Recent list header | checkbox "Show hidden folders" (the picker's own preference, not a second one) · caption "1 hidden folder is not listed." / "{n} hidden folders are not listed." — one line, only when rows were dropped |
| Tabs | `Project` (branch icon) · `This Computer` (folder) · `Remote` (terminal), in that order |
| Project tab | label "Project" · row: the project's name · its root with `~` · chip: the organization's name, or "Standalone" · hint "pi starts in the project root. When it makes a worktree, the project tracks it." |
| Project tab states | Loading projects… · Couldn't read the projects. {message} · No projects on this host yet. Add one from Projects. |
| Project tab, started (toast) | Coding session started in the project root. · mode not set: Started, but its mode could not be set. Set it from the chat's mode menu before you send. |
| Project tab, 4xx (`.field-error` under the list) | {server message} |
| This Computer, a folder in a project (§app.projects/folder-sessions) | second hint "This folder is in {project}: the session starts as one of its coding sessions." · toast: Coding session started in the project root. (the root) · Coding session of {project} started in {folder}. (a folder inside it or its worktrees) · 4xx: {server message} under the Folder field |

## §design.copy-deck/insights — Insights (§app/insights)

| Where | Copy |
|---|---|
| Foot row 1 (→ `#/usage`) | Glance: `C` `O` `OL` `Z`, each with its pace meter and no number, then `DS {amount}` (DeepSeek has no quota, so it shows the money left, rounded to whole units: `DS $4` for a $4.29 balance) · Claude login with no current reading: `C` with empty tracks (muted) · no data: Usage · `title`: Usage, then a line per provider · `aria-label`: Usage: {lines joined by ". "} · a line: {Provider} {window}: {pct}% used · day {n} of {total} (under a day: {2h 10m} of {5h}) · resets {6:59 PM \| Oct 9 10:00 PM}, a two-window provider's bars joined by "; " · DeepSeek balance $4.29 (exact amount) · pending Claude: Claude ({login}) reading pending · then each other Claude account: Claude ({email}) {its bars} |
| Foot row 2 (→ `#/agents`, §app.session-list/working-now) | `{n} agents` (1: `1 agent`), the bare number whenever known (a floor too: no `+`, no `~`) · unknown: Agents — then the readout `{5m} tok/min` (§app.insights/token-velocity; unknown: `–`), and under them the chart's muted `30m` · `title`/`aria-label`: Agents: {working sentence}. {velocity sentence} (each ending in one full stop) — working sentence: {n} agents working now: {s} sessions and {m} subagents (1: 1 agent working now: 1 session; a part at 0 left out) · known 0: No agents working now · floor: At least {n} agents working now: … . Work on {host} isn't counted: it isn't answering. (2+: Work on {host} and {host} isn't counted: they aren't answering.; floor of 0: No agents seen working now. …) · unknown: Agents working now: not known yet |
| Token velocity (§app.insights/token-velocity) | readout `48k tok/min` (phone bar: `48k /min`), the figure the 5-minute mean — under 1,000 whole (`840`), 1,000–9,999 one decimal (`8.4k`), 10,000 up no decimal (`48k`), a million up one decimal (`1.2M`) · chart label: `30m` · unknown: `–` · sentence: Output tokens a minute: {5m} over the last 5 minutes, {30m} over 30. Replies still being written aren't counted yet. · partial: Output tokens a minute: at least {5m} over the last 5 minutes, {30m} over 30. Some calls' tokens can't be seen. Replies still being written aren't counted yet. · unknown: Output tokens a minute: not known yet. |
| Provider names | Claude · OpenAI · Ollama Cloud · Z.ai · DeepSeek |
| Usage page title / head meta | Usage · Updated {rel} · never read: Not read yet |
| Agents page title / head meta | Agents · `{w} working · {n} pi sessions running` ("{w} working · " dropped at 0; "1 pi session running") · 0 live: No pi sessions running |
| Agents tabs and Costs tab (§app.insights/cost-history) | tabs: Board · Costs · Performance · Time Spent · range chips: 7d · 30d · All (default 30d) · filters: Provider · Model (none picked: every one) · stats: Total · Main sessions · Workers · One-shots · under each stat's figure: `{p}% from cache` (`<1%`, `>99%` at the edges) · no cache use: No cache use reported · tables: By provider (`Provider` · `Tokens` · `Hit rate` · `Cost`) · By model (`Model` · `New input` · `Cache reads` · `Hit rate` · `Output` · `Cost`) · New input's `title`: `{uncached} uncached · {writes} written to cache` · a hit rate cell's `title`: `{reads} of {new input + reads} input tokens read from cache` · no cache use: `—`, `title` No cache use reported for this model. (a provider: … for this provider.) · an opened model row: §design.copy-deck/cost-breakdown · By kind · By project (§app.insights/cost-by-project: a project by its name, an archived one with an `archived` mark · a checkout by its folder's name · Overseer · Other folders, last · `title`s: {root}, then Every session in this project's folders, worktrees included. (archived: … Archived.) · {path}, then Every session in this checkout, worktrees included. · The Overseer's and your organizations' conversations. · {n} folders that are no project or checkout, and calls with no folder. (1: 1 folder …) · an older server's row with neither project nor directory: "No project") · Top sessions (a worker: "{ag_01} in {parent title}", opening its parent; under a row's name, the re-sent line (§app.insights/usage-resend-display): `Re-sent history {n}× · {$x} · {p}% of {its spend | the main thread}` (under 1%: `under 1%`; unpriced: `{n} tokens`, no share) · open: Each time, a new Claude process was sent the whole conversation again. · a row: `{reason} · {n}× · {$x}`, a reason one of Server restarted or chat reopened · Set aside while idle (too many idle Claude chats) · Claude's process ended · Model changed · Effort changed · Instructions changed · Tools changed · Working folder changed · History rewound, branched, or compacted · Fell out of step with Claude · A stopped turn hadn't settled · Tool results didn't line up · Nothing new to send · Claude login changed (it was leaving | you picked another | limit or sign-in) · Forked from another chat · New chat · One-off call (unknown: as written), then `; couldn't pick up its saved copy: {login moved | the history changed since | settings changed | memory mode rebuilds its history | picking up failed}` · last: Picked up Claude's saved copy instead `{n}`×.) · a fully unpriced row's cost: "unpriced" · button: Refresh Prices · foot: "This device only, at API prices, subscriptions included." · "Prices as of {Mon D} · last change {Mon D}: {n} prices changed, {m} model added." · pulling off: "Pulling prices is off on this device." · never pulled: "Prices from the starter list: not pulled on this device yet." · error: "Couldn't load costs." · helper not running: "The usage counter isn't running yet. Nothing was lost: calls keep being recorded, and the figures come back when it starts." · head meta spend: `${x} today` |
| Performance tab (§app.insights/performance-tab) | the Costs tab's range chips and filters · card: By model, then "Medians per reply. Bars show 10–90% of replies, on one scale." · sort menu: trigger `Sort: {Most replies | Fastest | Quickest first token}` (screen readers: "Sort models: {…}"), rows Most replies · Fastest · Quickest first token · table caption (screen readers): Measured reply speeds and thinking times by model · columns: Model · Overall speed · Reply speed · Thinking · First token · model line: `{provider} · {n} replies` · a cell's one muted line: `avg {x}` (beside the 10–90% bar) · `{lo} to {hi}` · `{n} of {m} thought` · `slow {t}` (first token: the 90th percentile) · speeds `84 tok/s`, times `1.4 s` · under 5, the figure's own count: `{n} long enough for a speed` (a speed) · `{n} thought` (thinking time) · `{n} counted` (thinking tokens) · `{n} replies` (first token) · dash reasons: `not counted` · `tool calls only` · `none thought` · `too short yet` (screen readers: "Provider doesn't count thinking tokens" · "Every reply wrote tool calls" · "No reply thought" · "No reply long enough yet") · open control (screen readers): ", show effort levels" / ", hide effort levels"; phone: Show Effort Levels / Hide Effort Levels · opened: Effort levels · `Thinking speed {n} tok/s` (or `—` and a reason; its line as a cell's) · effort table: Effort · Replies · Thinking per reply · Thinking tokens · Overall speed; thinking per reply's line `avg {x} · {lo} to {hi}` · level switch (screen readers: "Charts for effort level, {model}"): `All levels · {n}` · `{level} · {n}` · charts: Thinking time per reply · Overall speed (tok/s), each headed `median {x} · 10–90% {lo} to {hi} · {n} replies`, axis `{lowest}` · `median {x}` · `{highest}`, a bar `{lo} to {hi}: {n} replies` · a replaced chart: `{chart}: median {x} · {own count}. A chart needs 5.` (no median: `{chart}: — · {too short yet | short reason}. A chart needs 5.`; at one level, then " All levels pools them.") · none thought: "No reply thought." / "No reply at this level thought." · no chart area: "Charts appear from 5 measured replies; this model has {n}. Its medians are in the lines above." · foot: "This device only · measured since {Mon D}." · "A range needs 5 replies; fewer show their count. A speed needs 100 tokens over 1 s." · empty: "No measured replies yet." then "Speeds appear here as models answer." (with a range or filters: "No measured replies {in the last 7 days | in the last 30 days} [with these filters]." then "Widen the range or clear the filters to see more.") · error: "Couldn't load performance." · helper not running: "The usage counter isn't running yet. Nothing was lost: replies keep being measured, and the figures come back when it starts." |
| Reply timing card (§app.insights/reply-timing-hover) | Effort {level} · headline Overall speed `{n} tok/s`, under it `{1.2k} tokens, written in {8.1 s}` · too short: Written in `{145 ms}`, under it `{17} tokens, too few for a speed` (under 100 tokens) or `{n} tokens, too quick for a speed` · then First token `after {1.8 s}` · Thinking `{n} tok/s` \| `{12 s}` · Reply `{n} tok/s` \| `{8.1 s}` · times read 640 ms · 1.8 s · 12 s · 2m 05s |
| Board rows (§app.insights/team-cards) | one row with the project Sessions tab: the same words on both pages, the third line apart · search placeholder (unchanged): Search title, gist, path, branch · groups, their names and counts, the row's age, branch, Land and Land confirm words: the project Sessions tab's (§design.copy-deck/project-sessions), plus `Archived` · "{n} sessions" · title glyph, before the title (no words on the row): `aria-label` and `title` "Context: {n}% used, as of the last reply · {q} open questions" (1: "1 open question"; either part alone; `<1%` under 1%), its number "99+" past 99 · a needs-you row's second line: its reason ("Waiting on your input.", "A dialog is waiting on you.", "Stopped on an error: {error}", "Last turn failed: {message}", or the decision mark's sentence ending with its source); other rows: the summary, or "No summary yet" · where line (one line, `title` the folder): "{project}" or "{org} · {project}", then " · started by the overseer" · " · Project verbs playbook run" · " · overseer" when they apply · an org's file no project claims: "{org}" · "No project · {folder}" · activity cell `title`: "No activity for 7 days or more" · the no-figure reason · "Last active {time}" · no facts line (no model, workers or team chips; no context ring, no question count) · activity cell's third line, muted: "{$x} spent" (`title` "{$x} spent: this session and its workers at any depth, at API prices"), none with nothing spent · no column header · hidden state word after the title: the row's state word; in Ready to land, Old and Landed, the group's name · ⋯ button `aria-label` "Actions for “{title}”" (both pages) |
| Board row tokens (§app.insights/session-token-rate) | in the activity column, with the live dot: figure `48k tok/min` (the token velocity's dense format) · `title`: Output tokens a minute: {5m} over the last 5 minutes, {30m} over 30 (this session {own}, its workers {workers}). Replies still being written aren't counted yet. · partial: Output tokens a minute: at least {5m} … Some calls' tokens can't be seen. Replies still being written aren't counted yet. · no figure: "active {time}"; the age cell's `title` then adds its reason: No output in the last 5 minutes. · Open in a terminal pi: Sova can't see its tokens. · On another host: its tokens aren't counted here. · This server doesn't report tokens per session. |
| Refresh `aria-label` | Refresh Usage · Refresh Agents |
| Section heads (Agents page) | Teams · {n} active · Subagents · {n} working |
| Agents page, 0 live (whole body) | **No pi sessions running.** Teams and subagents show up here while the pi session that started them runs. |
| Window labels (`5h`, `7d`, `7d opus`, `month`, `pri`, `mcp`) | 5-hour · 7-day · 7-day Opus · Monthly · Primary · MCP uses. Other Z.ai plan windows: `{n}m` → {n}-minute, `{n}h` → {n}-hour, `{n}d` → {n}-day, `{n}w` → {n}-week |
| Scoped window (`scope` set) | `{window} {scope}`, with any " scoped" suffix dropped: `7d scoped` + `Fable` → 7-day Fable |
| Active window badge (`active:true`) | Active (neutral `.chip-count` in the meter label) · `title`: The window your current model counts against |
| MCP uses context | {used} of {limit} uses, e.g. "0 of 1,000 uses" (comma thousands). Shown when the window carries both `used` and `limit`, otherwise left out |
| Meter value | `{pct}%` used |
| Zero-only first recorded period (compact, no past period) | 0% used · {period title} (same period title as the chart stepper) |
| Balance (DeepSeek) | label Balance · value `$4.29` (currency of the balance) · context: the non-zero parts of Granted `$0.00` · Topped up `$4.29`, joined by ` · `, omitted when both are 0 |
| Out of credit note | This balance can't fund calls. They'll fail until it's topped up. |
| Meter context | Resets in {2h 17m} (under 24h) · Resets {Sep 25} · with a tick, then ` · day {4} of {7}` (under a day: ` · {2h 43m} of {5h}`) · reset already passed: Reset at `{HH:MM}`. New reading at the next refresh. · a free login's figures: Reset at `{HH:MM}`. Not read while it is free. |
| Ollama activity (Usage row and `/usage` detail) | Activity · Reported USD · Requests · Input tokens · Cached input tokens (included in input) · Output tokens · actual from/until interval in local time: `Oct 2 12:00 PM → Oct 9 12:00 PM · end exclusive · self` (ISO in `title`) · as of: `As of {12:00 PM \| Oct 8 3:12 PM}` (ISO in `title`) · daily list: `{Fri Oct 2} · {$1.20}`, the provider's UTC calendar day · missing metric: Unknown · chart: Daily reported USD · unfinished/in-progress day: Partial · usage may be delayed |
| Ollama included credits | Included remaining · Included allowance · exact provider period in local time: `Oct 1 3:30 PM → Nov 1 3:30 PM · end exclusive` (ISO in `title`) · Purchased remaining (separate) · absent/invalid: Unknown · kept after failure: Previous reading · as of {time} · {error} · exhausted: Ollama Cloud's included credits are used up. |
| Usage summary, no attention sentence | All providers under limits. (only with current interpretable quota readings) · activity but no current included-credit reading: No reported limit needs attention. Ollama Cloud's included credits are unknown. · with attention sentences, append: Ollama Cloud's included credits are unknown. · other unavailable/stale readings without an attention sentence: No reported limit needs attention. Some readings are unavailable or stale. |
| `/usage` with an argument | Usage: /usage |
| Usage chips | Near limit · Rate-limited · Quota used · Included credits used (Ollama's current included credits, warning: purchased credits remain separate) · Out of credit (DeepSeek, `available:false`) |
| Stale usage (banner-warn; only after a failed Refresh Usage) | **Usage is {42m} old.** Couldn't refresh: {message} · button: `Retry` |
| Usage file missing (`reason:"missing"`) | **No usage data yet.** Nothing has fetched provider usage on this machine. Refresh Usage fetches it now. · button: `Refresh Usage` |
| Usage file corrupt (`reason:"corrupt"`) | **Couldn't read usage.** `usage-status.json` isn't valid JSON right now. Nothing was changed. It's rewritten at the next refresh. · button: `Retry` |
| Request failed | Usage: **Couldn't load usage.** (poll) · **Couldn't refresh usage.** (Refresh Usage, data not stale) · Agents: **Couldn't load agents.** Then: Nothing was changed. {server message} · button: `Retry` |
| Provider `nologin` | Not signed in. Run `claude /login` and it'll show at the next refresh. (OpenAI: Not signed in. Sign in under Settings → Accounts and it'll show at the next refresh.) |
| Provider `expired`, token timed out (refresh token not known expired) | Sign-in token expired {2h ago}. It renews the next time Claude Code runs; usage updates after that. (OpenAI through pi: … the next time pi uses OpenAI; …) |
| Provider `expired`, otherwise (refresh token expired, no sign-in data, or revoked early) | Sign-in expired. Run `claude /login` to renew it. (OpenAI: Sign-in expired. Sign in again under Settings → Accounts.) |
| Sign-in caption (OAuth rows, `.usage-caption`) | Sign-in renews by `{11:09 PM}` · last renewed {3h ago} (second part only when known; `Sep 27 11:09 PM` on another day) · Codex CLI only: Sign-in last renewed {Jul 29} · token expired, row still showing a reading: the timed-out sentence above · refresh token expired: Sign-in can't renew. Run `claude /login` to sign in again. (OpenAI: Sign-in can't renew. Sign in again under Settings → Accounts.) · API keys: none |
| Provider `nokey` | No Ollama Cloud key in `~/.pi/agent/auth.json`. · Z.ai: No Z.ai API key in `~/.pi/agent/auth.json`. |
| Provider `badkey` | Ollama Cloud refused the key in `~/.pi/agent/auth.json`. · Z.ai: Z.ai refused the API key in `~/.pi/agent/auth.json`. |
| Provider `na` | This account doesn't report usage. |
| Provider `error`, no windows | Couldn't fetch usage: {error}. We'll try again at the next refresh. |
| Provider `error`, windows kept | No note: the row shows the kept windows (or balance) as an ordinary reading; exception: Ollama activity and balance each mark their own kept reading, time and error, never taking freshness from the other endpoint |
| Provider key dropped by an older pi | No note: the reading we last stored for it (at most 24h old) is shown as an ordinary reading |
| Team card | {name} · `{id}` · foot: Started {rel} in {parent title} · ended (parent session only): chip "Ended" |
| Member status chips | Starting · Working · Idle · Stopping · Done · Failed · Stopped · No report yet |
| Member meta | `{workerId}` · `{model}` · reported only: as of `{HH:MM}` · idle after a failure: last task failed |
| Orchestrator badge | Orchestrator |
| Teams empty, some sessions live | **{n} pi sessions running. None of them has a team.** (n = 1: **1 pi session running. It has no team.**) Teams you create in pi show up here while their session runs. |
| Teams empty, none live | not shown: the whole Agents page is the 0-live empty state above |
| Subagents empty | Section omitted |
| Aggregate chips | sidebar rail: `{n}` + worker icon · session head: none |
| Current goal summary | Current goal · {now} · {n} topics (1 topic) |
| Current goal state line | Updated {rel} · stale adds: " · behind the latest messages" · failed-keeping-last adds: " · the last update failed, so this is the previous summary" · updating/drafting: "Updating" + live dot |
| Current goal jump | Jump to Message |
| Compaction | Compacted · `{tokens}` tokens summarized (no count: Compacted · earlier messages summarized) · Files read · Files changed |

## §design.copy-deck/subagents-pane — Session detail pane (§app/subagents-pane)

| Where | Copy |
|---|---|
| Trigger | `{n}`: the live workers, never the ended (done, failed, stopped) · `{w} of {n} subagents working` (1 of 1: `1 of 1 subagent working`), the same while the parent's turn runs · narrow: `{w}/{n}` · none working: `{n} subagents`, narrow `{n}` · none live: `{e} subagents, all ended` (1: `1 subagent, ended`), narrow `{e}` · accessible name: `{w} of {n} subagents working — show subagents` · none working: `{n} subagents — show subagents` · ended note, after the words when any have ended: ` · {e} ended: {s} stopped, {f} failed, {d} done` (a kind at 0 left out; `{e} ended` alone when the list doesn't name them all) · all ended: `{e} subagents, all ended: {s} stopped, {f} failed — show subagents` |
| Background jobs section (§app.background-jobs/pane) | heading `Background jobs` · row: {what is running} · {how long} · {output file, or `No output file`} · {worker id, if any} · button `Stop`, `aria-label` "Stop job {id}" · a failed Stop's toast: "Couldn't stop job {id}. {error}" |
| Pane | label and title: Session detail · tab strip `aria-label`: Session detail tabs · chip: `{w} working` (omitted at 0) · Close `aria-label`: Close session detail |
| Row meta | `{provider}` · `{model}` · settled: `{model} · as of {HH:MM}` · idle after a failure adds: · last task failed (the provider leads: `claude code`, `zai`, …) |
| Row status chips | Working · Starting · Queued (its `title` the waiting sentence) · Idle · Stopping · Done · Failed · Stopped · Restored · Interrupted · beside any of them, for a team member whose seat was released: Ejected · beside a settled one, when its newest done report doesn't say it ran tests or checks: Untested (its `title` "Says it's done, but the report doesn't say it ran tests or checks. Guessed by {provider}.") |
| Restored workers (§app.worker-restore/restore) | note: Not running since a server restart. · interrupted: Not running since a server restart; it was mid-task at `{HH:MM}`, and that turn never finished. |
| Usage tab | tab: Usage · headline: `{n}` tokens in and out · `$x` · `{p}%` from cache (left out with no cache use) · columns: Model · Where · New input · Out · Cache reads · Hit rate · Cost · New input's `title`: `{uncached} uncached · {writes} written to cache` · hit rate: `{p}%` (`<1%`, `>99%` at the edges), its `title` `{reads} of {new input + reads} input tokens read from cache` · an opened row: §design.copy-deck/cost-breakdown · no cache use: `—`, `title` No cache use reported for this model. · Where: Main thread · Side calls · Subagents · footer: Main thread Σ · workers: `{n}` subagents · `{w}` working (1: `1 subagent`) · under the headline, the re-sent line (§app.insights/usage-resend-display, its words in the Costs tab's row) · nothing spent: Nothing spent in this session yet. · head chip: `{n} tokens`, accessible name `{n} tokens — show usage` |
| View head modes chip | on the title row, right before the status chip: `{a}` / `{a}, {b}` — the mode names, comma-joined (only when it was given one; hover: "The modes this worker was given when it started.") |
| View head id | beside the title, muted mono: `{id}` (e.g. `ag_02`) |
| View head meta | `{model}` (hover: `{provider} · {model id}` — an older native claude-code worker's provider reads `claude code`) · `{level}` (only when the worker has an effort; hover: "effort {level}") · `{tokens} tok` (hover: the usage breakdown) · `{context fill}` — compact, last, at the line's right edge with no `·` before it: the context ring + "`{pct}%`", hover: the §chat/context-window sentence; "Context `{tokens}`" when the window is unknown, "Context compacted" after a compaction, nothing before a reply has measured one |
| Transcript section `aria-label` | {name} transcript |
| Team member's inbox (§app.subagents-pane/member-inbox) | row chip: `{n} open` (hover: `{n} open items in its inbox`, 1: `1 open item in its inbox`) · tabs: Transcript · `Inbox · {n} open` (none open: Inbox) · urgent: Urgent · kinds: Message · Question · Report · Handover · Notice · Instruction · `from {role}` · statuses: New · Read · Addressed · Closed automatically · Returned to sender · summary: `{o} open · {m} closed by {role} · {a} closed automatically` (a part at 0 left out) · moved: `Moved from {role}` · section `aria-label`: `{name} inbox` · empty: **0 items in {role}'s inbox.** Messages and notices sent to it show up here. · more: `The newest {n} of {total} items.` · failure (banner-error): **Couldn't read {role}'s inbox.** Nothing in it changed. {reason} · Retry |
| Workers the live record doesn't list (§app.subagents-pane/hidden-workers) | line: `{shown} of {total} shown` · button: Show `{n}` More (`{n}`: every hidden worker, all added at once) · while loading: Loading… · failure: the reason, in the button's `title` |
| No workers | **0 subagents in this session.** Workers it starts show up here while they run. |
| None selected | **{n} subagents, {w} working.** Pick one to read its transcript. |
| No session yet (Claude Code) | **Its transcript isn't available in Sova.** `{name}` is starting — no Claude session yet. Latest: {preview} |
| No session file (pi) | **Its transcript isn't available in Sova.** `{name}` runs on a pi that doesn't publish its session file yet. Latest: {preview} |
| File gone, first load | **Couldn't find this worker's transcript.** `{path}` is gone. Nothing else changed. |
| File gone after loading (banner-warn) | **This transcript's file is gone.** What's shown is up to `{HH:MM}`. |
| Transcript file empty (just started) | **0 entries in {name}'s session so far.** Entries show up here as it writes them. |
| Pane's session-insight fetch failed (banner-warn) | **Couldn't load this session's subagents.** {message} Your workers keep running. We'll retry on our own. |
| Transcript socket and load errors | the §app/subagents-pane state table: Live-watch and Connection copy above, and Main pane's transcript load error |

## §design.copy-deck/time-spent — Time Spent tab (§app.subagents-pane/time-spent)

| Where | Copy |
|---|---|
| Head | tab: Time Spent (no heading in the panel) · figures: You · Agent · word: Counting · Paused · Not Recording |
| Durations | whole seconds: `1h 12m 08s` · `14m 08s` · `8s` |
| Breakdown | no heading · rows: Reading (opens to Main Thread · Alignments · Workers) · Typing · Dictating · Scrolling · Reviewing Changes · Reviewing Screenshots (opens to what followed it, §design.copy-deck/message-labels) · Viewing Tours · Other |
| Your Messages | §design.copy-deck/message-labels |
| Alignments | heading: Alignments · line: {title} · `{t}` on screen · `{t}` to read · `{t}` from first shown to decided (left out when it has none) |

## §design.copy-deck/agents-time-tab — Agents page · Time Spent tab (§app.insights/time-tab)

| Where | Copy |
|---|---|
| Controls | range chips: 7d · 30d · All (default 30d) · menu: `Project: {All projects \| name}`, items All projects, then each row by name |
| Headline | You (under it: `{t} a day you were here`; none: No day of yours recorded) · Agents (under it: `{p}% by workers`; none: No agent time) · Agent Hours Per Your Hour, `{x.x}×` or `—` (under it: On the days you were here; `title`: `{t} of agent time over {t} of yours, on the {n} days your time was recorded.`) · While You Were Away (under it: `{p}% of agent time`; none: No agent time) |
| Durations | `3h 05m` · `45m` · `0m` |
| Daily chart | heading: Hours per day (weeks: Hours per week) · legend: You · Agents · head: Highest `{t}` · a bar's accessible name: `{Mon D} · You {t} · Agents {t}` (a week: `{Mon D} – {Mon D} · …`) |
| Sections | Your Time · Your Messages · Agent Time · By Project · Top Sessions |
| Your Time | the Time Spent breakdown's rows (§design.copy-deck/time-spent), Reading opening to Main Thread · Alignments · Workers |
| Agent Time | Who Worked (Workers · Main Threads · Overseer) · On What (Waiting For The Model · Thinking · Writing · Running Tools) · By Model (the Costs tab's model names) · then Waiting On Workers, under it: Not in Agents. · note: Running Tools is counted from {Mon D}; earlier days count reply time only. (none yet: Running Tools isn't recorded yet: agent time is reply time only.) |
| By Project | Project · You · Agents · Agent Hours Per Your Hour · Cost (rows, names and `title`s as the Costs tab's By project) · no time of yours: `—` |
| Top Sessions | Session (its project under its title) · You · Agents · Cost |
| Your Messages | Specifying · Directing · Reworking · Asking · Unsorted, each `{n}` · {time} · older labels: Messages labelled before {Mon D} count on the day they were labelled. · none: No labelled messages in this range. |
| Foot | This computer only. Your time is counted since {Mon D}, agent time since {Mon D}, tool time since {Mon D}. |
| Empty | "No time recorded {in the last 7 days \| in the last 30 days \| yet}." then "Figures appear here as you work." |
| Error | Couldn't load time spent. (with Retry) |
| Helper not running | The usage counter isn't running yet. Nothing was lost: your time and the agents' keep being recorded, and the figures come back when it starts. |
| Never, anywhere on the tab | a target, a warning, a score or a sentence judging a figure |

## §design.copy-deck/context-tab — Context tab (§app.subagents-pane/context-tab)

| Where | Copy |
|---|---|
| Tab | Context |
| Picker | label: Whose context · This chat · Everyone · each worker by its name |
| Top line | heading: Context window · `{n}` of `{window}` tokens · `{p}`% · `{free}` left · no window: `{n}` tokens · this model's limit is unknown · before a reply: Nothing sent yet |
| Note | As of the last reply. Each part is an estimate (≈); Other is what the estimates don't explain. · before a reply: Each size below is an estimate (≈). · a chat not running here, added: This chat isn't running here, so its mode, rules and tools are unknown and fall under Other. |
| Lines | Instruction files · Mode · Rules and docs · Skills offered · Tools · Conversation; sizes `≈{n}` · apart, below them: Other, under it: What the estimates don't explain, such as Claude Code's own prompt. |
| Fill bar | under the top line, no words: a part per line, the room left as its empty end |
| Line's short line | Instruction files: `{n}` loaded · `{m}` not yet loaded (none not yet loaded: `{n}` loaded) · Skills offered: `{n}` skills · `{r}` read (`{r}` counts whole reads only; 1: 1 skill) · Tools: `{n}` tools (1: 1 tool) · Rules and docs: `{n}` sections (1: 1 section) · Mode: its parts' names, joined with · · Conversation: Since the last compaction · `{n}` messages (no compaction yet: `{n}` messages; 1: 1 message) |
| Instruction files | each file by its path (relative in the chat's folder, `~/...` under home, else whole) · its folder: This chat's folder · Your home folder · `{folder}/` · chip Loaded · heading: Not yet loaded · not counted · note: Each loads the first time the agent reads, edits or writes a file in its folder. · size `+≈{n}` · cut walk: This list may be incomplete. |
| Skills offered | each skill by its name · its description under it · chip Read (the whole SKILL.md) · Partly read (part of it), beside it as plain text: `{n}` of `{total}` lines · Used (only other files of its folder) · beside the chip: loaded ≈`{n}` tokens from `{m}` files (1: 1 file) · Not read yet (none of it) · on its sheet: Description, in every chat · SKILL.md, when used · Loaded, in this chat: ≈`{n}` tokens, from `{m}` files, or not used; each loaded file: `{read}` of `{lines}` lines · ≈`{n}` tokens · on the sheet's top: `{r}` read · `{p}` partly read (only when some are) · `{m}` not read yet (only when some are) · heading: Not read yet · note: Each is in the window by its name and description, so its size counts. · size `≈{n}` · subfolder skills: `{folder}/ · {description}` · line and sheet top, added: `{k}` not offered yet · heading: Not offered yet · not counted · note: Each is offered the first time the agent reads, edits or writes a file in its folder. Manual-only skills are never offered. · size `+≈{n}` · chip Manual only |
| Skills offered, compacted | chip: Read before the last compaction |
| Everyone | heading: Skills read · note: Counts every opening in each chat's whole history, not only what its window holds now. · a row: the skill's name · its description under it · size `≈{n}` · `{n}` openings · `{c}` chats (1: 1 opening, 1 chat), then · `{path}` when one name was opened at two paths · nothing opened yet: This chat and its workers haven't opened a skill yet. · heading: Not read by anyone · its row: the skill's name · its description · size `≈{n}` · a skill's sheet: breadcrumb Context › Skills read › `{skill}` · title: the skill's name · size `≈{n}` · on top: its description · `{n}` openings · `{c}` chats · row: Open Skill (only when a full path to the skill is known) · each chat: its name (this chat as This chat) · `{n}` openings · last `{when}` (relative time; no time: the count alone), accessible name Show `{name}`'s context |
| Conversation | Tool results, `{n}` results · Replies, `{n}` replies · Your messages, `{n}` messages · Other messages, `{n}` messages, only while there are some (1: 1 result, 1 reply, 1 message) · Compaction summary, Kept from the compaction at `{HH:MM}` (local 24-hour time; no readable time: Kept from the latest compaction) |
| Sheet | breadcrumb (accessible name Breadcrumb): Context › `{group}` › `{part}`, the current step not a button · Back (an arrow button, accessible name Back) · title: the row's name · size `≈{n}` · subtitle: the full path (a file, a skill) or the group's name · Source · Copy |
| Sheet notes | a file not yet loaded: Not counted yet. It loads the first time the agent reads, edits or writes a file in `{folder}`. · a skill not offered yet: Not counted yet. The model is offered it the first time the agent reads, edits or writes a file in `{folder}`. · a manual-only skill: The model is never offered it. `/skill:{name}` runs it, and adds its text to Conversation. · a skill run without being offered: `/skill:` ran it, so its text counts under Conversation. No listing of it is in the window. · a skill: Its size counts only what the model is offered: name and description. The full SKILL.md loads when the agent reads it, then counts under Conversation. · a failed read (toast): Couldn't open that file. `{reason}` |
| States | Reading this chat's context. · This chat runs on another machine, so its context can't be read here. · Couldn't read this chat's context. `{reason}` |

## §design.copy-deck/cost-breakdown — Where a model's cost went (§app.insights/cost-history, §app.subagents-pane/tabs)

The words of an opened model row, the same on the Costs tab's By model table and the session pane's Usage tab.

| Where | Copy |
|---|---|
| Open control (screen readers, after the name) | , show where {model}'s cost went · open: , hide where {model}'s cost went |
| Heading | Where `{model}`'s cost went |
| Bar (screen readers) | `{model}'s cost: Cache writes {p}, Cache reads {p}, Output {p}, Input {p}` · a part's `title`: `{part}: {$x}, {p}` |
| Legend, in this order | Cache writes · Cache reads · Output · Input, each `{$x}` · `{p}` (whole percent, `<1%`, `>99%` at the edges) · `{n} tok` (no price or free: the tokens only) |
| Cache writes `title` | `1-hour writes: {$x} · {n} tokens`, then `5-minute writes: {$x} · {n} tokens` (no price or free: the tokens only) |
| No price | No price on record, so no cost split. |
| Free | a local model: It runs on this device, so it costs nothing. · otherwise: It costs nothing, so there is no cost split. |
| Partly priced | `{n}` tokens had no price: the dollars split the priced calls, the token counts cover every call. (1: 1 token …) |

## §design.copy-deck/settings-modes-delegate — Settings · Profiles: the Models part's worker rows (§app/settings-dialog)

| Where | Copy |
|---|---|
| Tab / part | Profiles / Models (beside When a Chat Starts) |
| On an older Sova | Tab / section title: Subagents / Subagent profiles · Editor head: ‹ Subagent profiles · Profile name · {saved footprint} or Not saved yet · footer: Subagents: {name}'s Delegate rows each need a model and an effort. · Subagents: a Members row whose default needs a model and an effort, in that row's own words · Footnote: Stored in `<agent dir>/subagent-profiles.json`, shared with pi in the terminal. |
| Models part lede | A chat can switch to these any time. |
| Editor head | Profile name · Default (chip) or [Make Default] · tabs: Models · When a Chat Starts |
| Editor sections (collapsible, summary when closed) | Delegate routing — {distinct primary models} · {n} fallback(s) / no fallbacks · Teams — Coordinator on {model} · monitor on {model} / Coordinator + monitor on the default model · members on {model} / members on the lead's model (both an older Sova's only) · Spec writer — {model}[ · 1 fallback] / Off · the session writes it · Reviewer — {model}[ · 1 fallback] / Off · no review |
| Work-kind legends | Planning & specs · Investigation · Routine implementation · Complex implementation |
| Row labels | Primary (only while a fallback is set) · Fallback · [Add Fallback] · [Remove Fallback] on the route's head line · Backend · Model · Effort, the selects' accessible names, not shown |
| Section ledes (no fallback, said once) | Delegate: Without a fallback, the agent asks you which model to use when a route's primary can't run. · Teams: Without a fallback, a role whose primary can't run uses the chat's own model. With one, a role whose primary runs out of usage during the team moves to it. · Spec writer: Without a fallback, the session writes the spec itself when the writer can't run. · Reviewer: Without a fallback, the review is recorded incomplete when the reviewer can't run. |
| Jump to (top of the Models part, under its tabs) | Jump to · [Delegate] · [Teams] · [Review] · [Alignment] |
| No helpers of its own (yours) | [Choose Helpers] · [Open {default profile's name}] |
| Teams | Coordinator and Monitor, always shown · lede under the heading: Members run on the Delegate model for their kind of work. · with no models chosen, each: Uses the chat's own model (an older Sova: Uses the default model) · [Choose Models] · once chosen: [Use Default Model] · Instructions fold: Instructions — {role name} · extra instructions set / no extra instructions; Role name; {Role} instructions, hint "Added to the {role}'s standing instructions in every new team." · Handover: Retire timeout (minutes) · no Members row: members run on their work kinds' models (§teams.defaults/member-kinds); an older Sova's Members row, for its old default: Choose a model for ordinary members, off hint "A member nobody gave a model runs on its team lead's model." |
| Spec writer | Use a spec writer while spec is on · off hint: The session writes the spec itself. |
| Reviewer (only while adversarial review is on) | Review alignments with a reviewer · off hint: No review. |
| Select placeholders | Choose a model (Checking… while asking) · Choose |
| Model option suffixes | — off for subagents · — not offered · — not verified |
| Row notes | Choose a model. · Choose an effort. · {backend} doesn't offer {model}. · {model} doesn't take {effort} effort. · {policy reason}. Delegate uses the fallback, or asks. · Not verified: {backend} couldn't list its models. · Not verified: {provider} models exist only in sessions started with that provider on. · Same as the primary. Choose another worker, or no fallback. |
| Checking | Checking which models each backend offers… |
| Backend can't list | Stored choices remain in their rows as not verified; a save's notes name the affected slots and reason |
| Options request failed (banner-warn) | **Couldn't check which models are offered.** Your saved choices stay, marked not verified. [Check Again] |
| Load failed (banner-error) | **Couldn't load profiles.** {reason}. Your profiles are unchanged. [Try Again] |
| Save failed (banner-error) | **Couldn't save profiles.** {server reason}. A half saved before the other's write failed is reported as partial |
| Saved with notes (banner-warn) | **Saved, with notes.** {warnings as sentences}: "Not verified, because {backend} couldn't list its models ({reason}): {slot}, {slot}…" once per backend, then one per other slot |
| Close held (banner-warn, above the dialog foot) | **Your Profiles changes aren't saved.** Save them, or discard them and close. [Keep Editing] [Discard and Close] — every Save-gated tab shares it, naming each form with unsaved changes ("Your Models and Decisions changes aren't saved.", §app.settings-dialog/save-bar) |
| Section heading button (small, ghost) | Reset to Defaults — Summaries only; it fills the draft and saves nothing |
| Dialog footer (every tab) | {status line} · Save Changes (Saving…) · Cancel (discards and closes) — with nothing unsaved: {status line} · Close. The one Save for every Save-gated form on every tab (§app.settings-dialog/save-bar) |
| Footer status line (first match; the outcome of a save is also announced in the same words) | Saving… · {why Save waits} · Saved {forms}; {forms} failed. · {forms} failed. · Unsaved: {Form}, {Form} · Saved {forms}. · (nothing) — {forms} joined with commas and "and", "Unsaved:" with commas only |
| Why Save waits (footer status, error; Save Changes disabled) | Profiles: {name}'s {section} rows each need a model and an effort. · Profiles: {name}'s {section} fallback is its primary; choose another worker, or none. · Profiles: {a name, role, instructions or team box's sentence} (§chat.subagent-profiles/settings, §chat.profiles/profile-name) · Profiles: {name}'s coordinator and monitor need different role names. Other forms retain their own problem sentences (§app.settings-dialog/save-bar) |
| Discarded (announced only) | Discarded your {forms} changes. |
| Changed by another device (banner-info, list only, §chat.subagent-profiles/replaced) | **Replaced by {device}'s copy at {stamp}.** or **{device}'s copy added {names} at {stamp}.** {Added {names}; changed {names}; removed {names}.} Your previous library is kept on this device. [Restore Previous Library] (Restoring… while it runs) |
| Restore failed (banner-error) | **Couldn't restore your previous library.** {reason}. Your library is unchanged. |
| Footnote | Stored in `session-profiles.json` and `<agent dir>/subagent-profiles.json`. [File Format] |

## §design.copy-deck/profiles — Profiles: the list, the editor and a switch (§chat/profiles, §app.settings-dialog/profiles)

| Where | Copy |
|---|---|
| Update button (whenever saving would change something: this chat's model, effort, mode or add-ons differ from what a new chat on its profile starts with, §chat.mode-menu/menu; a profile of yours or a built-in one) | `Update {name}` · `title`: Save this chat's model and modes into {name}. (the same on a built-in one) · while saving: `Saving…` · failed: **Couldn't update {name}.** {reason}. The profile is unchanged. · done: the foot's Saved line (§design.copy-deck/mode-menu) |
| Profile switch waiting (info line in the thread, above the composer, §chat.profiles/switch) | Switching to {name} when this chat is free. Moves this chat's model, its {n} helpers, and alignment settings. Tools and modes stay. [Cancel Switch] |
| Profile switched (success line in the thread, above the composer; also announced) | This chat and its helpers are on {name}. |
| Limit row (§chat.subagent-profiles/limit-row) | {model} is at its usage limit. · only when the reset time is known: It resets in {time}. · up to 2: [Switch This Chat to {profile}] · with none, in place of the buttons: [Manage Profiles] (opens Settings → Profiles) · after a switch, the thread's success line (above) |
| Shared helpers (§chat.profiles/joined) | Also used by {name} · Also used by {name} and {name} · Also used by {name} and {n} others |
| Profile switch refused (banner-error) | **Couldn't switch to {name}.** {reason}. This chat's model and helpers are unchanged. |
| Set All To (§app.settings-dialog/profile-set-all) | Set All To · Pick a model |
| Models rows | This chat · Delegate: Planning · Investigation · Routine · Complex · Teams: Coordinator · Monitor · Review: Spec writer · Reviewer — each a model and an effort (`aria-label`: {row} model / {row} effort) |
| When a Chat Starts lede | Mode and add-ons are where a chat begins; you can still change them in its mode menu. Tools and powers lock at the first message. |
| When a Chat Starts labels | Mode · Add-ons: Align · Spec · Visuals · Tools · Session powers: Reads and messages sessions · One at a time |
| A project's profile (banner-warn) | This profile is a file in the project, so an agent or you change it there. {It asks to read and message sessions.} [Approve Profile] |
| A built-in profile's editor (§chat.subagent-profiles/builtins) | Built in for your {Claude · OpenAI · Ollama Cloud} account. Your changes make it yours. · its models naming none or several: Built in. Your changes make it yours. · [Make Default] (Make It Yours and "{name} is built in, so it can't be updated here. Make It Yours first." are gone; Off's editor, "Built in. A chat keeps its own model and modes, and the agent picks every worker.", is gone) |
| An edited built-in profile (§chat.subagent-profiles/edited-builtin) | chip: Yours · editor line: Yours, changed from the built-in {name}. Sova's updates to {name} no longer reach it. · [Reset to Built-in] · [Make Default] |
| This chat (§app.settings-dialog/profiles) | chip, info tone: This chat · the editor's line: This chat's helpers run on this profile. |
| List | [New Profile] · groups: Yours · This project ({name}) · Built in (only with a row) · each row: {name} / {footprint}, chips Default · This chat · Needs approval · Hidden · why the default isn't the chosen one (muted, §chat.profiles/default): The default, "{id}", isn't a profile here, so new chats start on {name}. · default-profile.json can't be read ({error}), so new chats start on {name}. ({name}: no profile, with none) |
| New chat line (§chat.profiles/default) | New chat in {project}. The default is already picked. · outside a project: New chat. The default is already picked. · none with no default at all · none while the default couldn't be applied, which shows instead (its own line under the empty screen's title, warn tone, attention icon): This chat didn't start on {profile}: {reason}. · with no reason: This chat didn't start on {profile}. |
| New chat cards (§chat.profiles/picker) | What changes · Standard tools: {n}. Show All · no profile picked: Standard tools: {n}. No session powers. · Custom… board head: {profile}, edited · while a pick applies: Applying {name}… · caption words: helpers: {footprint} · details: Helpers: {name} ({models}) ("vs Off", "Same as Off: {n} tools", "Off, edited" and Off's card are gone) |
| Mode menu, no profile (§chat.subagent-profiles/no-helper-profile) | Profile (the row, alone) · Delegate's own description in place of Profile: {name} · picker, empty: No profiles yet. Make one in Manage Profiles… · Make Default refused: This chat has no profile to make the default. |
| "off" asked for (§chat.subagent-profiles/off) | No profile is named "off"; the profiles here are {A, B and C}. · with none: … the profiles here are none. · Overseer adds: Nothing was changed. / No session was created. |
| Profile name "Off" (§chat.profiles/profile-name) | Profile name can't be "Off". |
| Edited (§chat.profiles/edited) | {name} (edited) |

## §design.copy-deck/settings-decisions — Settings · Decisions (§app.settings-dialog/decisions)

| Where | Copy |
|---|---|
| Tab | Decisions (icon `shield`) |
| Intro | Sova can ask a small classifier about your sessions, for the features switched on below. Nothing is sent until Jev or a fallback model can answer. |
| What is sent (above the switches) | Each check sends a short, redacted excerpt of one session — at most its title, the last exchange, and recent tool names — to Jev (TypeSafe) or your fallback model; never whole transcripts, images, or files. The Overseer's own sessions are never checked. |
| Load failed (banner-error) | **Couldn't load the decision settings.** Nothing was changed. [Try Again] |
| Jev (legend · hint) | Jev · TypeSafe's classifier. Fast and cheap — about $0.0001 a check. |
| Jev switch | Use Jev |
| Jev chip (dot and word) | Working · Not checked · Checking · Off · No key · Rejected · Out of credit · Paused |
| Jev fact | No key stored. · Key ending {last4} · checked {2h ago}. · Key ending {last4} · not checked yet. · Key ending {last4} · couldn't check it: {reason}. · Jev rejected this key. Replace it, or turn Jev off. · Jev says this account is out of credit. · Checking the key… · env: "Key ending {last4} (from SOVA_JEV_KEY) …" |
| Key field | label Jev key · placeholder Paste a key · `Save Key` · stored: `Replace Key` · `Remove Key` · issues: Paste a key. · A key has no spaces. · That doesn't look like a Jev key. |
| Key from the environment | The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here. |
| Remove Key, asking | The stored key is deleted from this machine. Jev stays switched on but can't answer until you save another. · `Remove Key` (Removing…) · `Cancel` |
| Rejected key | Jev didn't accept that key, so it wasn't saved. {server reason} |
| Fallback model (legend · hint) | Fallback model · Answers when Jev is off or can't. Its provider bills it — a local model keeps every check on this machine. |
| Fallback choice | None · A model · then the row labelled Fallback model · Suggested: `{model} ({backend})` buttons |
| Refused fallback (under the row, error) | {server reason}. Your saved fallback model is unchanged. |
| Fallback notes (under the row, warn) | {server note, without its "Fallback model:" label}. · Not verified, because {backend} couldn't list its models ({why}): Fallback model. |
| Options failed (banner-warn) | **Couldn't check which models are offered.** Your saved choice stays, marked not verified. [Check Again] |
| Features (legend) | Features · Flag sessions that need you — After a turn, checks whether the reply waits on you (a decision, an approval or information) or says it is done without checking, notices a team gone quiet and whether a merge left work open, and marks the row. The Overseer and Needs you list them too. · Label your messages — Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label. |
| Unavailable (replaces a switched-on feature's hint, warn) | Unavailable: Jev is off and no fallback model is set. Nothing is checked. · Unavailable: Jev can't answer ({reason}) and no fallback model is set. Nothing is checked until one of them can. |
| Features note (under the switches, warn, when they don't already say it) | {server reason} The features stay unavailable and send nothing until one is. |
| Never send (legend) | Never send · switch Never send TUI sessions — Sessions started in the pi terminal stay on this machine. · Folders — One per line. Sessions in these folders, and their subfolders, are never checked. · issue: "{line}" isn't a full path. Start it with / or ~/. · That's {n} folders. Use at most 100. |
| Chain sentence (ends Fallback model) · Test (Jev key row) | Asks Jev, then {model}. · a paused provider: Jev (paused, retrying in {n} s) · `Test Decisions` (Asking…) |
| Test result | Answered by Jev in 0.4 s. · Answered by {model} in 4.1 s, after Jev {was rate-limited / rejected the key / was out of credit / was overloaded / timed out / was unreachable / was sent too much to read / gave an unusable answer / had a server error / couldn't be used}. · a model without auth: {model} had no auth · No answer. {why} |
| Saved with notes (banner-warn, notes that name neither the fallback nor the features; replaced at the next save) | **Saved, with notes.** {server warnings as sentences} |
| Buttons | none in the form — the dialog footer's Save Changes · Cancel (§design.copy-deck/settings-modes-delegate) |
| Save failed (banner-error at the end of the form; the unsaved changes stay) | **Couldn't save the decision settings.** {reason}. Your saved settings are unchanged. |
| Footnote | Stored in `~/.pi/agent/sova/decisions.json`. The key is stored separately, readable by you only. |

## §design.copy-deck/message-labels — Time Spent tab · Your Messages (§app/message-labels)

| Where | Copy |
|---|---|
| Tab | Time Spent |
| Heading | Your Messages |
| Rows, in order | Specifying · Directing · Reworking · Asking · Unsorted · Not Labelled · Before An Action · Since Your Last Message |
| A row | {label} · `{n}`, a bare number in its own column before the time (Since Your Last Message: none) · {time}, in the Time Spent durations (`1h 12m 08s` · `14m 08s` · `8s`) |
| A message line | {the message's first words, at most 120 characters, then …} · {time} · from a fallback model, under them: Labelled by {model id} |
| Reviewing Screenshots opens to | Followed By Reworking · Followed By Specifying · Followed By Directing · Followed By Anything Else |
| Never, anywhere on the tab | a word for a mood or feeling (unhappy, frustrated, satisfied and the like), a score, a warning, or a sentence explaining a row |

## §design.copy-deck/forms — Forms · the shared sentences (§design/forms)

One sentence per rule, the same under the box, in a Save's status line ("{Form}: {sentence}") and
in the server's refusal. {Label} is the field's label, or the form's own name for one of many
("Quick action 2's label"). Every number in a sentence, a range's ends included, is written with
en-US separators ("from 0 to 1,000", "at most 8,000 characters").

| Rule | Copy |
|---|---|
| A whole number (blank, half-typed "1e", "1.", "-3", a fraction, or out of range) | {Label} must be a whole number from {min} to {max}. |
| Text, blank where it's needed | {Label} can't be empty. · or the form's own sentence ("This host needs a name.") |
| Text, too short · too long | {Label} must be at least {n} characters. · {Label} can be at most {n} characters. |
| A fixed set of values | {Label} must be one of {a}, {b}. |
| A time of day | {Label} must be a time from 00:00 to 23:59. |
| The count under a limited text box | `{n} / {max}` · grey, red past the most |

## §design.copy-deck/settings-overseer — Settings · Overseer and Notifications (§app.settings-dialog/overseer, §app.notifications/settings)

| Where | Copy |
|---|---|
| Tab | Overseer (icon `eye`) · Notifications (icon `bell`), the next tab, holding Phone Notifications |
| Intro | The Overseer watches every session and acts on them for you. Open it with the eye beside the session search, or Alt+O. (The key is the set's: a rebind shows its own key, and with no key the sentence ends at "session search".) |
| Group order (legends) | Proactivity · Model and thinking · Limits · Quick actions · Standing notes · Advanced (folded) |
| Model and thinking | labels Model · Thinking · options pi's default · Model default · {ref} (not available) · hint: Applies when the Overseer is idle. It never changes the model new sessions start with. |
| Limits lede | Before acting, the Overseer checks these. When one is reached it stops and asks you instead. "Per message" counts restart each time you message it. |
| Running at once (full width) | label Running at once · live line beside the field Now: {n} of {limit} running. · hint: How many sessions the Overseer started or messaged may be working at the same time. Starting a session, or messaging one that isn't already counted, needs a free slot; when none is free, the Overseer waits or asks you. Sessions you started count only once the Overseer messages them. |
| Per-message limits (folded head · state) | Per-message limits · All at default · {n} changed from default |
| Per-message fields (label · hint) | Sessions created · New sessions it may create, per message you send. — Prompts to other sessions · Messages it may send to other sessions, per message you send. — Sessions archived · Sessions it may archive, per message you send. — Ideas explored · Idea explorers it may launch, per message you send. — Links made · Sessions it may link across hosts, per message you send. — Organization changes · Changes it may make to organizations, projects, rosters and project overseers, per message you send. — Gathering sessions started · Gathering sessions and offers it may start, per message you send. — Extension commands run · Extension commands it may run, per message you send. |
| Notes each way, per pairing (below the Per-message limits fold, outside it, under its sub-heading) | sub-heading Between paired chats · label Notes each way · beside the box a 44px `∞` button, `aria-label` "Unlimited: Notes each way, per pairing", `title` Unlimited, pressed: the box greyed out, reading No limit · hint: How many notes each chat in a pairing may send the other before that direction pauses. 80 by default. |
| Quick actions hint | The Quick Actions button in the Overseer's composer foot lists these. Picking one sends its prompt. |
| Quick action line | {label} · {description} (none: No description) · `Edit` / `Done` · opened: Label · Description · Prompt · `Move Up` · `Move Down` · `Remove` · a blank label reads Untitled action |
| Quick actions buttons | `Add Quick Action` (under the list, beside it {n} of at most 12.; disabled at 12) · `Reset to Defaults` (head row) |
| Counts (Standing notes · Extra instructions, under the hint) | `{n} / 8,000` · `{n} / 8,000`; red past the most |
| Standing notes hint | The Overseer reads these every turn and can add to them. They survive /clear. |
| Advanced (folded head · summary) | Advanced · Idea explorer, extra instructions, resume after a restart |
| Idea explorer (legend · hint) | Idea explorer · When you keep working on an idea, the Overseer can launch an agent to plan it with you. It reads, never edits a repository, and reports back to the Overseer. |
| Extra instructions (label · hint) | Extra instructions · Added after the Overseer's own prompt. Applies from its next run. |
| After a restart (switch · hint) | Resume interrupted sessions · A session whose turn the server's restart cut off gets one message to continue. Sessions a usage limit or you stopped stay stopped. |
| Reset buttons (Limits, Quick actions, Idea explorer; small ghost, at the end of the group's head row) | `Reset to Defaults` — fills the draft, saves nothing; disabled while the group already shows the defaults |
| Counts (a quick action's Label · Description · Prompt, under each box) | `{n} / 40` · `{n} / 120` · `{n} / 2,000`; red past the most |
| Why Save waits (under the box, and the footer's "Overseer: {issue}", first in page order; the explorer's under the Idea explorer row) | {limit} must be a whole number from 0 to 1,000. · Notes each way, per pairing must be a whole number from 1 to 1,000. · There can be at most 12 quick actions. · Quick action {n}'s label can't be empty. · Quick action {n}'s prompt can't be empty. · Quick action {n}'s label can be at most 40 characters. · Quick action {n}'s description can be at most 120 characters. · Quick action {n}'s prompt can be at most 2,000 characters. · Standing notes can be at most 8,000 characters. · The idea explorer needs a model and an effort. · Extra instructions can be at most 8,000 characters. |
| Save refused by the server (the strict PUT's reason) | the same sentence as the box's, word for word: {limit label} must be a whole number from 0 to 1,000. (never `caps.{key}`) · Notes each way, per pairing must be a whole number from 1 to 1,000. (never its field name) · Quick action {n}'s label can't be empty. · Quick action {n}'s label can be at most 40 characters. · … (every line of Why Save waits but the explorer's) |
| Footnote | Stored in `~/.pi/agent/sova/overseer.json`. |

## §design.copy-deck/settings-models — Settings · Models (§app.settings-dialog/models)

| Where | Copy |
|---|---|
| Load failed (banner-error) | **Couldn't read the model policy** The list below may not match the server. Nothing was changed. [Retry] |
| Buttons | none in the tab — the dialog footer's Save Changes · Cancel (§design.copy-deck/settings-modes-delegate) |
| Save failed (banner-error at the end of the tab; the unsaved switches stay) | **Couldn't save the model policy.** {reason}. Your saved policy is unchanged. |

## §design.copy-deck/mcp-servers — MCP servers (§app/mcp)

| Where | Copy |
|---|---|
| Settings tab · intro | MCP Servers · "Servers on this computer. Each project's own servers are on its project page." · Add Server |
| No servers yet | "No servers yet. Add one to give your chats more tools." |
| Load failed (banner-error) | **Couldn't read the MCP servers.** Nothing was changed. {reason} |
| Row | {name} · Address · {n} tools (1: 1 tool) · Command · {n} tools · then one state: Connected · Needs Sign-in · Failed · Off · Waiting for You · No Check yet (chip, with Check Again on the row) · switch: New Chats |
| Opened row | heading Tools · each tool's switch, `aria-label` "Use {tool}" · heading Last Error Lines (none: "No errors from the last Check.") · buttons: Check Again · Sign In · Edit · Remove |
| Computer row replaced in a project | "Replaced in {project} by that project's {name}." (several: one line each) |
| Remove (inline confirm) | "Remove {name}? Its approval, secrets and sign-in go with it." · Remove · Keep |
| Add Server | title Add Server · tabs Address · Command · Paste from Another Tool · fields Name · Address · Command · Secret · Secret's Name (Command only) · Secret hint: "Saved on this computer only. Never shown again and never copied to your other computers." · Cancel · Add and Check · after Add and Check: Close |
| Add Server refused (the last two also under their field before the press, the press disabled) | "Give the server a name." · "Give the server's address, starting with https://." · "Give the command that starts the server." · "That isn't an entry Sova can read: {reason}" · "This paste has {names}, and none is named {name}. Use one of those names." · "There's already a server named {name}." · "A secret's name is letters, digits and underscores." |
| Edit | title Edit {name} · Cancel · Save and Check |
| Reserved name (field error, and a file entry's row) | "The name sova is Sova's own. Pick another." · in a file: "This entry uses the name sova, which is Sova's own, so it won't run." |
| Check failed | "{name} didn't start." · its error lines · Check Again |
| Waiting for You, opened | "This server runs nothing until you approve it." · Runs {command and arguments} · Address {address} · Values {names} · Secrets {names} · unpinned: "Runs the newest version each start." · Approve · changed: "This server changed, so it needs your approval again." |
| Approve refused (it changed since you looked) | "This server changed since you looked. Check what it runs, then approve it again." |
| Refused to any caller but the page | add, edit and approve: "Only you can approve a server, on the page." · sign-in: "Only you can sign in to a server, on the page." · switches, secrets, remove and check: "Only you can change a server, on the page." |
| Sign In | title Sign in to {name} · "The sign-in page opens in a new tab. If it ends on a page that won't load, paste that page's address here." · field Address from the browser · Cancel · Open Sign-in Page · paste button: Finish Sign-In |
| Secret field | button Save Secret · saved: "Saved on this computer." · Replace · Remove · needed: "{NAME} isn't saved yet." · bad value (row): "{NAME} isn't a saved secret, so this server won't start." · unusable entry (row): "{field} can't be used, so this server won't start." |
| Project page section | heading MCP Servers · "From this project's .mcp.json. Each checkout approves its own copy." · a group per checkout, by its folder's name · no file: "No servers yet. Add a .mcp.json to this project to declare one." · broken file: "This project's .mcp.json can't be read: {reason}." |
| Setup card group | heading MCP Servers · row: {name} · ≈{n} tokens · switch, `aria-label` "Use {name}" · no switch: Waiting for You. Approve it in Settings → MCP Servers. (project: … on the project page.) · "No Check yet." · "Address servers stay off while the sandbox is On." |
| Setup card, one line (remote and profile only when this computer has a server or the folder declares one) | remote: "MCP servers don't run in remote chats: they would run here while this chat's files are on {target}." · profile: "{profile} removes MCP servers." · no project: "This folder isn't a project, so its .mcp.json won't run." |
| Tool row | {server} · {tool} · the transcript's tool row carries {server, tool} from the server · the chat's status line while it runs: running {server} · {tool} |
| Chat note | "{server} failed: {reason}." (reasons include "it needs a sign-in" and "it was removed from Sova") · link Open Its Settings · inside the sandbox: "{server} failed inside this chat's sandbox. It may need something the sandbox blocks." · under write-only confinement, in the chat that started the worker: "{server} failed under {worker}'s write-only confinement. It may need to write outside its worktree." · address under On: "{server} is off while the sandbox is On." · changed: "{server} changed and is waiting for your approval." · another computer, drawn by the page: "{server} failed on {host}. Check it in Sova on {host}." |
| Row error line from a chat | "In {chat}, inside its sandbox: {line}" (write-only: "In {worker}, under write-only confinement: {line}" · no sandbox: "In {chat}: {line}") |
| Worker refused | "{chat}'s servers are {names}, so a worker can't have {name}." · on `useWorktreeConfig`: "{worker} uses its worktree's own config, so it can't have MCP servers." |
| Profile capability | MCP Servers |

## §design.copy-deck/settings-extensions — Settings · Extensions (§app.settings-dialog/extensions)

| Where | Copy |
|---|---|
| Tab · intro | Extensions · "On this computer, for every project and chat. Install only what you trust." · Add Extension |
| Cards note (any extension declares cards) | "New chats can use an extension's cards. Open chats keep the cards they started with. Its page, chips and commands work everywhere right away." |
| No extensions yet | "No extensions yet. Add one by choosing its folder." |
| Load failed (banner-error) | **Couldn't read the extension list.** Nothing was changed. {reason} |
| Row | {title} · {folder}, with `~` for the home folder · then one state: Not Usable · Folder Not Found · Needs a Newer Sova · Waiting for You · Changed · Off · Stopped · Starting · Running · switch: `aria-label` "Turn on {title}" |
| State lines | Not Usable: "This can't be used: {reason}." · Folder Not Found: "This folder is gone: {folder}. Its program is stopped." · Needs a Newer Sova: "This needs a newer Sova. Nothing is running." · Waiting for You: "Added or edited outside this screen. Nothing runs until you approve it." · Changed: "Changed since you approved it. It is still running the old code, and its page is off." · Stopped: "Its program exited." or "Its program isn't answering." or "Couldn't find {program}." · A program you run yourself: "You run this program yourself, so Sova doesn't start or stop it." |
| Row buttons | Review · Start · Restart Program · View Log · Choose Folder · Remove · Restart Sova · Open Updates |
| Linking without asking (rows that are on, §mesh.lan/proposal-trust) | switch "Let {title} link computers without asking" · under it: "It may then add or widen links to other computers, full access included, with no dialog." |
| Choose folder | title "Choose the extension's folder" · hint "Folders on the computer Sova runs on" · found: "Found an extension: {title}" · from Choose Folder, another id (Review disabled): "This folder describes {other id}, not {id}." · a description changed to another id: "This folder now describes {other id}, not {id}." · Cancel · Review |
| A folder that can't be used (field error, in the order of §app.extensions/folder) | "This folder has no extension description (sova-extension.json), so it can't be added." · "Its description can't be read: {reason}." · "Its description doesn't say which Sova it needs." · "This needs a newer Sova ({needs}; this one has {has})." · "Its description has a key Sova doesn't know: {key}." · "Its description can't be used: {field} {reason}." · "Its {page or program} is in {folder}, which approval doesn't check, so this can't be added. Move it to another folder." · "The name project is Sova's own, so this can't be added." · "There's already an extension named {id}, from {folder}." · "It lists commands or screens but no program to answer them." |
| Review | title "Add {title}?" (Waiting for You and Changed: "Approve {title}?" · Choose Folder on an installed row: "Use this folder for {title}?", its button still Approve) · changed: "This extension changed, so it needs your approval again." · It runs: "{program and arguments}, on this computer, as you, with no sandbox." · Its page: "Runs on Sova's own address and can do what you can, including adding other extensions." · Its key: "Opens nearly all of Sova. Its calls are recorded under its name." · It adds: its cards · its commands · what it offers the Overseer · Rules: "Needs extension rules {needs}. This Sova has {has}." · Left out: "{what}: {why}", such as "1 of its commands: a command needs a name of lower-case letters, digits and dashes, and a label" · with a program: "If it stops while Sova isn't running, it comes back when Sova starts, not by itself at login." · "Install only what you trust." · Cancel · Install and Turn On (Waiting for You and Changed: Approve) |
| Approve refused (it changed since you looked) | "This extension changed since you looked. Check what it asks for, then approve it again." |
| Toast once on | "{title} is on." · with cards: "{title} is on. New chats can use its cards; open chats keep what they started with." |
| Remove (inline confirm) | "Remove {title}? Its program stops and its key stops working. Old cards say it's no longer installed. Your folder stays." · checkbox Also delete its data · Remove · Keep |
| Refused: not on | a view's command: "{title} isn't on, so this card's view can't do that." · starting a program: "This extension isn't on, so its program won't start." |
| Refused: the list can't be written | "Sova can't change the list: it can't be read whole. Nothing was changed." · "Sova can't change the list: it's a link into a git checkout. Edit it there. Nothing was changed." |
| Other computers | heading On Other Computers · row: {title} · Not Installed Here · "From {computer}" |
| Through another computer | "These extensions are on {computer}. To change them, open Sova on that computer." |
| Old cards | "{title} is no longer installed" · "{title} is turned off" · "{title} can't run right now. Settings → Extensions says why." · a view's card or drawing while Changed: "{title} changed and is waiting for your approval." |
| Its page | no page: "{title} has no page of its own." · Changed: "{title} changed, so its page is off until you approve it." · Open Settings |

## §design.copy-deck/settings-mesh — Settings · Mesh (§mesh.ui/settings)

| Where | Copy |
|---|---|
| Load failed (banner-error) | **Couldn't read the mesh settings.** Nothing was changed. {message} |
| Host name hint · issue (replaces the hint, blocks Save; the footer: "Mesh: This host needs a name.") | Shown beside its sessions on every host, and in New Session's Host field. · This host needs a name. · This host's name can be at most 80 characters. |
| Front door issue (replaces its hint, blocks Save; the footer "Mesh: {issue}"; the server's 400 says the same) | The front door must be a web address, like https://sova.example.ts.net. · The front door must start with http:// or https://. · The front door is a scheme, host and port only, with no path. |
| Buttons | none in the tab — the dialog footer's Save Changes · Cancel (§design.copy-deck/settings-modes-delegate); Enter in a field does nothing |
| Save failed (banner-error at the end of the tab; the unsaved changes stay) | **Couldn't save the mesh settings.** {reason}. Your saved settings are unchanged. |

## §design.copy-deck/settings-experimental — Settings · Experimental (§app.settings-dialog/save-bar)

| Where | Copy |
|---|---|
| Intro | Unfinished features, off until you turn them on. |
| Slim tools switch (§app.settings-dialog/slim-tools) | Slim tools |
| Slim tools hint | Chats get shorter tool descriptions, with rarely needed rules a lookup away. Applies to each chat at its next start or reload. |
| Load failed (banner-error) | **Couldn't read the experimental settings.** Nothing was changed. [Try Again] |
| Save failed (banner-error at the end of the tab) | **Couldn't save the experimental settings.** {reason}. Your saved choice is unchanged. |
| Buttons | none in the tab — the dialog footer's Save Changes · Cancel (§design.copy-deck/settings-modes-delegate) |

## §design.copy-deck/settings-alignment — Settings · Alignment (§app.settings-dialog/alignment)

| Where | Copy |
|---|---|
| Intro | How the align mode plans with you. |
| Group headings | Eagerness · Writing style · Visuals · Review |
| Eagerness options | **Eager** Opens an alignment card for any request that implies work, and leans toward asking first. · **Careful** Opens one when you want something changed; questions get their answer in chat. |
| Eagerness hint | Either way, nothing is built until you confirm a card. Reaches open chats at their next message. |
| Style options | **Project manager** Screens, wording and behaviour only; no code. Technical detail folded into notes. · **Simplified** Short sentences in everyday words, fewer items. · **Technical** Files, code and technical trade-offs in the plan. |
| Style hint | Reaches open chats at their next message. |
| Visuals switch · hint | Draw when it helps · The align mode draws a wireframe or a flow on the alignment card when a picture explains faster than words. Applies to sessions you start after saving. |
| Review switch · hint | Adversarial review · In align sessions, a read-only reviewer checks the plan and the diff of risky work, at most once each per alignment. Applies to sessions you start after saving. |
| Profiles line | A profile can set its own eagerness, writing style and visuals, in its Models part (Settings → Profiles). |
| Load failed (banner-error) | **Couldn't read the alignment settings.** Nothing was changed. |
| Save failed (banner-error at the form's end; the draft stays) | **Couldn't save the change.** {reason}. Your saved setting is unchanged. |
| Card meta mark | · Project manager style · · Simplified style · · Technical style (none on an older card that recorded no style) |
| Card section | Technical notes · {n} |
| Profile Models part control (was the Subagents profile control) | Alignment · Eagerness: Use host default · Eager · Careful — Writing style: Use host default · Project manager · Simplified · Technical — Visuals: Use host default · On · Off |

## §design.copy-deck/settings-themes — Settings · Themes (§app/settings-dialog)

| Where | Copy |
|---|---|
| Tab | Themes |
| Panel intro | A pick in the list that's showing applies at once; the other list's pick shows when its mode does. The choice is remembered in this browser. |
| Appearance legend | Appearance |
| Appearance options | `Light` · `Dark` · `Auto` |
| Appearance hint | Auto follows your system's light or dark setting. |
| Appearance announcement (polite region) | `Appearance is now {Light\|Dark\|Auto}.` |
| List headings, in this order | `Dark theme` · `Light theme` |
| List `aria-label`, one per list | `Dark theme` / `Light theme` |
| List note, beside its heading | `Showing now` on the list the window wears; on the other `Shows in Light mode` · `Shows in Dark mode`, or under Auto `Shows while your system is light` · `Shows while your system is dark` |
| Row accessible name | `{name}, {base} base, {source}` — e.g. "Catppuccin Mocha, dark base, built-in". Field names are `shared/protocol.ts`'s: `base`, `source` (`builtin`\|`user`), `path`, `replacesBuiltin` |
| Row meta | `{Dark\|Light} base · {Built-in\|User}` · a user file holding a built-in's id adds a third clause: `Dark base · User · replaces the built-in` |
| Row `title`, user themes | the file's full path — e.g. `~/.pi/agent/sova/themes/dracula.json` |
| Swatch strip `aria-label` | Page, surface, accent, error, and text colors |
| Font sample | `Aa 0x1F` — `Aa` in the theme's body face, `0x1F` in its mono face |
| Broken row, name slot | `{filename}` in mono — e.g. `sunset.json` |
| Broken row, meta slot | `We couldn't read this theme. {reason}` — `{reason}` is the parser's own message, quoted as it comes: "We couldn't read this theme. Expected double-quoted property name in JSON at position 15 (line 3 column 1)." V8 names a line for most syntax errors and not for all, so the copy never promises one |
| Broken row, meta slot — a value we won't emit | `{key} is {value}. A color is a hex value, or one call to rgb, rgba, hsl, hsla, oklch, oklab, lab, lch, color-mix, or color.` — e.g. "accent is image-set(…). A color is a hex value, or one call to rgb, rgba, hsl, hsla, oklch, oklab, lab, lch, color-mix, or color." The accepted list is the one in §design/ground-rules, and stays in step with it |
| …the same, other key families | shadows: `{key} is {value}. A shadow takes lengths, an optional inset, and a color.` (`scrim` and `skeleton-sweep` use the color message) · font stacks: `{key} is {value}. A font stack takes names, quotes, and commas — no parentheses.` · sizes: `{key} is {value}. That takes a px or em length, or 0.` · `lh-*`: `…takes a plain number.` · `fw-*`: `…takes a number from 100 to 900.` |
| Broken row, hidden suffix | `, can't be used` |
| Typography heading | Typography |
| Typography intro | Fonts for this browser, over whichever theme is on. Theme default is the theme's own fonts. |
| Typography fields | `Text` (hint: Everything you read: the sidebar, messages, and headings.) · `Code` (hint: Paths, ids, diffs, and code blocks.) — first option in each: `Theme default`; then the catalogue's labels (`src/lib/typography.ts`) |
| Typography hint, IBM Plex Mono | Static weights: medium and display text render one step heavier. |
| Typography reset action | `Use Theme Fonts` (disabled on Theme default) |
| Typography preview `aria-label` | Preview of the current fonts |
| Typography preview copy | heading `Changed 7 files in src/api` · body "The run stopped at step 4 and nothing was merged. 3 runs are waiting on you — review them, or discard the one that failed." · mono `+ id: 0x1F  path: src/api/runs.ts  ok` / `- id: 0x2A  path: src/api/jobs.ts  ok` |
| Typography, pick on (line under the preview) | `Text: {label} · Code: {label}` — `theme default` where a kind has no pick |
| Typography announcements (polite region) | `Text is now {label}.` / `Code is now {label}.` / `… is now the theme's font.` / `Back to the theme's fonts.` |
| Footer | Drop a `.json` file in `~/.pi/agent/sova/themes/` and it shows up here. |
| Footer action | `Refresh` (icon `refresh.svg`; `aria-busy` while a refresh it started is in flight) |
| Folder unreadable (banner) | We couldn't read `~/.pi/agent/sova/themes/`. Your own themes aren't listed; the built-in ones still work. Retry or check the folder's permissions. |
| A pick fell back (banner) | It names the list that fell back and why. Its file is gone: `{id}` isn't there anymore, so your dark theme is back on the built-in Dark. · It can't be read: We couldn't read `{id}`, so your dark theme is back on the built-in Dark. · It now stands on the other base: `{id}` is a light theme now, so your dark theme is back on the built-in Dark. The same for a light pick: `…, so your light theme is back on the built-in Light.`, and `{id}` is a dark theme now for the third |
| Theme list didn't load (banner) | title `Couldn't load the theme list` · body `The theme you're wearing is unchanged. {message}` · action `Retry` |
| Loading | skeleton rows — no copy |


## §design.copy-deck/settings-voice — Settings · Voice (§app.settings-dialog/voice)

| Where | Copy |
|---|---|
| Tab | Voice |
| Sheet title (from the mic) · tab heading | Set up voice · Voice |
| Before setup | "Dictation runs on this Sova host, not in the browser. Setup builds whisper.cpp for {Vulkan · device} (a few minutes), downloads the 574 MB speech model, and tests it. Audio never leaves this host." · no GPU backend: "Dictation runs on this Sova host, not in the browser. Setup uses a prebuilt whisper.cpp for the CPU (no prebuilt: builds whisper.cpp for the CPU (a few minutes)), downloads the 574 MB speech model, and tests it. No GPU backend was found, so each clip takes longer; the self-test shows how long. Audio never leaves this host." · primary `Set Up Voice` |
| Unsupported host | Voice setup supports Linux and macOS hosts. This host runs {os}. |
| Steps | Detect this host · Check packages · Get whisper.cpp · Build whisper.cpp · Get the model · Self-test · Finish · state words: Waiting · Running · Done · Skipped · Failed |
| Step notes | `{done} of {total} MB` · `{n}%` · Copied from {folder} · Already done · Prebuilt CPU binary |
| Installing | `Setting up voice · step {i} of 7` · `Cancel Setup` |
| Needs packages | **This host needs {n} packages to build whisper.cpp.** Run this on the Sova host, then check again. Sova never runs sudo. · `Copy Command` (after: "Copied.") · `Check Again` (primary) · `Use CPU Instead` · no known package manager: "Install these, then check again: {list}." |
| Failed | **Setup stopped at {step, lowercase}.** {error}. Everything before it is kept. · `Retry` · `Use CPU Instead` · `Show Log` / `Hide Log` |
| Cancelled | Setup cancelled. Everything done so far is kept; Set Up Voice picks up where it stopped. |
| Ready status line | a success chip `Ready`, then `{Vulkan · device} · self-test {s} s · {engine} {active model}, e.g. whisper.cpp large-v3-turbo q5_0 · {size} on disk · {Loaded \| Loading \| Not loaded}` |
| Ready (sheet) | Voice is ready. Tap the mic to dictate. · `Close` |
| Test Microphone | `Test Microphone` · recording: `Stop ({s} s)` · then `Transcribing…` · result: "Heard: “{text}” ({s} s)" · nothing: "Heard nothing." |
| Repair | `Repair` — "Checks every file again, every model included, and reruns the self-test." |
| Uninstall | `Uninstall Voice` · confirm (banner-warn): **Uninstall voice?** "The voice folder ({size}) goes away: whisper.cpp, {transcribe.cpp, }{n} models, the calibration clips, and the logs. System packages stay installed." (1 model: `the model`) · `Cancel` · `Uninstall` (destructive) |
| Models heading · caption | Models · "One model runs for the whole host. Each device keeps its own settings for each model." |
| Model row | `{name} · {quant}` · caption `{size} · {English only \| English and 99 more} · {state}` · default row chip `Recommended` |
| Model row states | Not downloaded · `{done} of {total} MB` · Checking the file… {n}% · Copied from {folder} · Downloaded · chip `In Use` with `self-test {s} s` · `Testing…` |
| Model row actions | `Download` · `Cancel Download` · `Use This Model` · `Delete Model` · `Retry` |
| Parakeet row | name as any row, `Parakeet TDT 0.6B v2 · q8_0` · caption `730 MB · English only · transcribe.cpp · No prompt or voice detection · {state}` · needs packages: **Parakeet needs {n} packages to build its engine.** Run this on the Sova host, then check again. · `Copy Command` · `Check Again` · no known package manager: "Install these, then check again: {list}." |
| Download disabled | Another download is running. · Needs {size}; this disk has {free} free. |
| Download meter label | Downloading |
| Use This Model disabled during a sweep | Stop Calibration first. |
| Download failed | The download didn't match its checksum and was deleted. Download it again. · other errors: **Couldn't download {name}.** {error}. Nothing else changed. |
| Switch failed | {name} didn't pass the self-test (heard "{text}"). Still using {old name}. |
| No Delete on the model in use (`title`) | Switch to another model first. |
| Delete confirm (banner-warn) | **Delete {name}?** "Its {size} file goes away. Its calibration results stay, in case you download it again." · `Cancel` · `Delete` (destructive) |
| Disk line | `{n} models · {size} on disk · {free} free on this disk` (1: `1 model`) |
| This Device heading | This Device · "This device: {label}" (installed app: `{label} (app)`) |
| This device, not calibrated | {model} uses the defaults on this device. Calibrating takes a few minutes: you read 6 sentences, then we try {12 \| 4} settings on them. · `Calibrate This Device` |
| This device, calibrated | Calibrated {date} on {n} clips · {p}% word error · {s} s per clip. · `Calibrate Again` · `Delete Clips` · confirm (banner-warn): **Delete this device's clips?** "Its {n} recorded sentences and their results go. Its saved settings stay." · `Cancel` · `Delete Clips` (destructive) |
| This device, Parakeet active | Parakeet has no settings to tune. Calibrating scores it on your clips, to compare with the whisper models. · scored: "Scored {date} on {n} clips · {p}% word error · {s} s per clip." · `Calibrate This Device` (or `Calibrate Again`) |
| Other devices | Other devices · row `{label}` · caption `seen {relative time} · calibrated for {models}` · `Forget` · confirm: **Forget {label}?** "Its settings and calibration clips go. It dictates with the defaults until it's calibrated again." · `Cancel` · `Forget` (destructive) |
| Sentence step | eyebrow `Sentence {i} of {n}` (the passage: `Passage`, "Optional. About 35 seconds.") · `Record Sentence` · recording: `Stop Recording`, `Recording {m:ss}` · after: "Got {s} s." · `Next Sentence` · `Record Again` · `Skip Sentence` · top right `Cancel Calibration` |
| Sentence problems | Didn't catch any speech. Record it again. · the clip check's sentence (§app.settings-dialog/voice-clip-check) · Recording stopped when the app went to the background. Record this sentence again. · At least 4 clips are needed. |
| Find Best Settings | `Find Best Settings` · estimate: "{n} settings × {c} clips ≈ {time} on {backend}" |
| Sweep progress | Trying setting {i} of {n} · clip {j} of {c} · `{p}%` · About {time} left. · Best so far: {p}% word error · {s} s per clip. · Paused for dictation. · "You can close Settings; the run keeps going on this host." · `Stop Calibration` |
| Sweep on Parakeet | the run button reads `Score This Model` (not `Find Best Settings`) · Parakeet has no settings to try. Scoring it on your {c} clips. · progress `Clip {j} of {c}` · its results show no sort caption |
| Another device sweeping (`Find Best Settings` disabled) | Calibration is running for {label}. |
| Host busy (banner-warn on the results) | **The host was busy during calibration.** Timings may be slower than usual; word error isn't affected. Run it again when the host is quiet for truer times. |
| Results caption | Sorted by word error, then jargon, then time. |
| Voice detection skipped (results, caption) | Couldn't get the voice-detection model, so the {n} settings that use it were skipped. |
| Results row | `{settings in words, e.g. beam 5 · hotword sentence · voice detection on · no fallback}` · `{p}% word error` · `{h} of {n} jargon` · `{s} s per clip` · labels `Best` · `Current` · open: "Read: {reference}" / "Heard: {text}", missed words `−`, extra words `+`, a jargon word heard in the wrong case `~` (`title`: Heard in the wrong case) |
| Applied | Saved the best settings for this device on {model}. · `Revert to Previous` · other rows: `Use These Settings` · after a revert: "Back to the previous settings." |
| Current won | No setting beat your current ones by 3 words or more. Nothing changed. · `Done` (returns the section to rest) |
| Stopped | Stopped after {i} of {n} settings. Nothing was saved; pick a row to use it. |
| Parakeet score | a results row labelled with the row name, `Parakeet TDT 0.6B v2 · q8_0` · `{p}% word error` · `{h} of {n} jargon` · `{s} s per clip` · "Parakeet has no settings, so nothing is saved." |
| Sweep failed | **Calibration stopped at setting {i} of {n}.** {error}. Your clips are kept; Find Best Settings tries again. (on Parakeet: **Scoring stopped at clip {j} of {c}.** {error}. Your clips are kept; Score This Model tries again.) |
| Crashed too often | whisper-server stopped 3 times in a minute. Repair to try again. |
| Load failed (banner-error) | **Couldn't read the voice status.** {message} |
| A press refused (banner-error) | **That didn't work.** {server message} — e.g. "Setup is already running." |

## §design.copy-deck/timeline-tab — Timeline tab (§chat/timeline)

| Where | Copy |
|---|---|
| Tab | Timeline · list `aria-label`: Session timeline (filter on: `Session timeline, your messages only`) |
| Filter toggle | `Inputs Only` (`aria-pressed`; pressed adds a `check` icon before the words) |
| Current goal strip button | `Open Timeline` |
| Composer trigger | `{n} inputs` (1: `1 input`) · accessible name: `{n} inputs in this chat — show them on the Timeline` (1: `1 input in this chat — show it on the Timeline`) · absent at 0 |
| Row name prefix (visually hidden) | `Jump to this message: ` (an alignment row: `Jump to this alignment: `) |
| Images-only row | `1 image` / `{n} images` |
| Sender line, another session | `From {title}` (the title links to that session) `· hop {n}` · no title: `From another session` |
| Sender line, Overseer | `From the Overseer` |
| Sender line, teammate | `From {name}` (unknown: `From Someone`) |
| Row action | Rewind · confirming: `Rewind Here` + `Cancel` · in flight: `Rewinding…` |
| Confirm note | This message and every reply after it leave the branch. The session file keeps them. |
| Another rewind in flight | A rewind is already in progress. |
| After it lands (composer) | Rewound. Your message is back in the composer. (nothing to hand back: `Rewound.`) |
| Boundary note | Rewound to just before this message. Its text is in the composer. |
| Abandoned rows (visually hidden) | Left behind by the rewind. |
| Off: streaming | Stop the current turn first. |
| Off: compacting | Wait for the compaction to finish. |
| Off: TUI-live | This session is open in a terminal, so Sova won't write to it. |
| Off: watching, or no chat open here | Only a chat open in Sova can rewind. |
| Refused: not on the branch | That input is not on this chat's current branch anymore. |
| Density line | `{n} replies · {n} tools · {duration}` — e.g. `3 replies · 14 tools · 6m`; 1: `1 reply` / `1 tool`; a clause at 0 is dropped, and the row with it |
| Idle gap | `idle {duration}` — e.g. `idle 38m` (`duration()` in `src/lib/format.ts`, the one the density line uses) |
| Chapter fallback | `summary time` (after the topic, in the row's meta; the clock dims with it) |
| Marker run (2+ identical in a row) | `{copy} ×{n}` — e.g. `coordinator finished ×31` · under it: `{from}–{to}` — e.g. `2:37–3:00 PM`, across noon `11:50 AM–12:10 PM`, same minute: one time · spoken: `{copy}, {n} times, {from} to {to}` (button: after `Jump to this message: `) · clock `title`: `{oldest absolute} to {newest absolute} · {relative}` |
| Marker: compaction | `Compacted · {n} tokens summarized` |
| Marker: rewind | `Rewound to an earlier message` |
| Marker: subagent | `{name} started` · `{name} finished` · `{name} stopped` (errored or killed) |
| Marker: settings | `Model → {model}` · `Thinking → {level}` · `Mode → {mode}` |
| Marker: alignment | `Alignment {al_N} started · {title}` · `… implementing · {title}` · `… done · {title}` · `… dropped · {title}` · `… reopened · {title}` · `title`: the drop reason (dropped), else the alignment's one-line summary |
| Marker: past summary | `Goal · {now}` (no `now`: the first line of `overall`) · `title`: the snapshot's `overall` · the newest snapshot gets no row |
| State line | Updated {relative} ago · behind the latest messages · (current: `Updated {relative} ago · current`; a summarizer running: `Updating`) — §app/insights's words, unchanged |
| Time `title` | `{absolute} · {relative}` — e.g. `2026-09-19T14:06:11Z · 2d ago` |
| Row foot | Newest first, active branch only. A row jumps to its message; Rewind takes the chat back to just before it. (filter on: starts `Your messages only, newest first,`) |
| Row foot, below 1280 | Newest first, active branch only. A row jumps to its message and closes this pane; Rewind takes the chat back to just before it. |
| Jump with no row on screen (toast) | That message isn't in the transcript on screen. |
| Empty | **0 messages in this session yet.** The timeline draws itself as you and the agent work. |
| Empty, filter on, other rows exist | **0 messages from you in this session yet.** Turn off Inputs Only to see the rest of its timeline. |
| `/timeline` | Timeline open. |
| `/tree` | Timeline open, your messages only. |

## §design.copy-deck/workspace — Workspace (§workspace/groups)

| Where | Copy |
|---|---|
| Skip link | Skip to Group Composer while Send to All is on · otherwise (off, or no members): `Skip to Transcript`, targeting the focused pane |
| Main landmark | `aria-label`: Workspace: {name} |
| Title and meta | {name} · `{n} members` (1: `1 member`) · `·` · the cwd when every member shares one, else `{n} folders` · after a shared send: `{r} of {t} replied` (then `· {w} still working` while any of them runs, and `· {e} errored` whenever a member's turn failed — the failure is always named, so the count can never hide a broken member) |
| Back | `aria-label`: Back to Sessions |
| Head buttons | `Tabs` (`aria-pressed`; pressed reads the same word) · `Fit All` (split only, 2+ members) · `Send to All` (`aria-pressed`; pressed reads the same word; `title`: "Write one message to every member, in place of each pane's own composer.") · `Dissolve` · collapsed under 640px into `More Actions`, whose first row is `Send to All` (checked while on) |
| Send to All, in the group composer | chip `All {n} members` (1 member: `1 member`; {n} is the group's size) · the `×` before it: `aria-label` and `title` "Back to One Member" · announce on: "Send to All on. One message goes to all {n} members." (1: "… goes to 1 member.") · off: "Send to All off. Each member has its own composer again." |
| Unknown group id (toast) | That group is gone. |
| Tab | {label or title} · `aria-label`: the pane's own name, byte for byte (label/title or the repeat's `{model} #n` — one rule for strip and pane, so they can never disagree about which #2 is which) |
| Pane name | {label} · {model}, or {title} · {model} with no label · repeats of one model: {model} #1, #2, #3 — numbered in member order, shared with the tab rule, and never followed by "· {model}": the suffix already names it, and saying it twice makes the name stutter · `title`: the full string, then the cwd, then the session's whole spend (`{cost} this session`, `SessionUsage.total` — the same field the session pane's Usage tab headlines) when the server reports one |
| Pane tools | one menu: trigger `aria-label` "Pane actions · {pane name}" · rows `Rename…` · `Open` (link, `title`: Open this session on its own) · `Wider` · `Narrower` · `Move Left` · `Move Right` · `Focus` · `Promote` · `Remove From Group` · `Archive` (absent when the session wasn't started in Sova) |
| Pane tool `aria-label`s | Rename {pane name} · Open {pane name} · Make {pane name} wider · Make {pane name} narrower · Move {pane name} left · Move {pane name} right · Focus {pane name} · Promote {pane name} · Archive {pane name} — the pane NAME (suffix included), because the menu says which member it acts on and three same-model members are three menus |
| Promote `title` | Take it out of “{name}” and open it on its own. Nothing is archived and nothing is deleted |
| Archive `title` | Take it out of “{name}” and archive it. The transcript stays; unarchiving brings it back |
| Archive off | TUI-live: "This session is open in a terminal." · mid-turn: "It's mid-turn. Stop it or wait, then archive it." |
| Remove From Group `title` | Take it out of “{name}” and stay here. Nothing is archived and nothing is deleted · when Archive is absent: This session wasn't started in Sova, so removing it is all we can do — nothing is archived |
| Member chips | `Working` (live dot, mid-turn — the split row's only at-a-glance sign of who is still running; the tab strip's dot covers tabs mode) · `TUI` (accent, static) · `Archived` (neutral) · `Can't open` (error) · `Busy` (warn) |
| Member composer reasons | "This session is open in a terminal, so Sova won't write to it." · "This session is archived. Unarchive it to send." · "This session can't be opened. The banner above says why." · "Another program is writing to this session." |
| Member file gone | **This session's file is gone.** Its transcript was deleted outside Sova, so there's nothing left to read. Removing it from the group is all that's left. · button `Remove From Group` |
| Group composer label and placeholder | `aria-label` "Message every member" · placeholder "Ask all {n} members…—Enter sends, Shift+Enter adds a line" (in touch mode, where Enter adds a line: "Ask all {n} members…"; 1 member: "Ask this member…"; a box too narrow for the whole string: the key hint goes, then the caption size, then the ask cut back to its last whole word with an ellipsis — §chat.composer/behavior) · **{n} is the group's size, never the available count**: availability belongs in the foot, where it can change without rewriting a placeholder under the caret, and "Ask this member…" in a 3-member group would be false |
| Group composer Send | `Send to All` · in flight `Sending…` · 1 member: `Send` |
| Group composer targets line | `{n} of {m} members` then the excluded reasons, counted: `· 1 mid-turn` · `· 2 open in a terminal` · `· 1 archived` · `· 1 can't be opened` · `· 1 busy` · `· 1 file gone`. All available: `{n} members` alone |
| Group composer off | 0 available: Send is `aria-disabled`, reason "No member can take a message right now." · 0 members: the composer isn't rendered |
| Refusal reason per member | rendered from `code`: `{member} is mid-turn` · `{member} is open in a terminal` · `{member} is archived` · `{member} can't be opened` · `{member} is busy` · `{member}'s file is gone` · `internal`, or a code this build doesn't know: `{member} couldn't be prompted.` then the server's `message` as the detail — Sova keeps the claim in its own voice and hands the server the part only it knows |
| Refusal banner | **Nothing was sent.** {n} of {m} members can't take a message right now: {member} is mid-turn, {member} is open in a terminal. Wait for them, or send to the other {k}. · buttons `Send to the Rest ({k})` · `Cancel` |
| Partial send banner | **Sent to {k} of {n} members.** {member} was taken by another program between the check and the send, so it didn't get this message. The {k} that did are answering now. (several missed out: {members} **were** taken … so **they** didn't get this message — the verb agrees with its own subject) · one button per member that missed out: `Send to {member}` — re-sends to **that member alone**, the message as it was sent, not as the box now reads (a button's label names exactly who its own press reaches; one label over every failed id would promise one thing and do another) · the composer keeps its text here (it clears only on a clean send) |
| Announcing a banner | A banner is `role="status"` and speaks for itself: **never** announce beside one. The clean-200 path announces because it has no banner |
| Sent (live region) | Sent to {n} members. (1: Sent to 1 member.) |
| Promote toast | Took **{title}** out of “{name}”. · failure: "Couldn't take this session out of the group. {server message}" |
| Archive toast | Removed **{title}** and archived it. · remove-only: "Removed **{title}** from “{name}”. It wasn't started in Sova, so nothing was archived." · failure: "Couldn't remove this session. {server message}" · archived half failed: "Removed **{title}** from “{name}”, but couldn't archive it. {server message}" |
| Dissolve vs Delete group | The same route (`DELETE /api/session-groups/:id`) under two words: `Delete group` in the sidebar's tool row, `Dissolve` in the workspace head, where it sits above open transcripts and "Delete" would read as deleting them (§workspace/groups) |
| Dissolve, asking in place | Dissolve “{name}”? Its {n} sessions stay in the list. (1: "… Its 1 session stays …"; 0: "Dissolve “{name}”? Nothing is in it.") · buttons `Dissolve` · `Cancel` |
| Dissolve toast | Dissolved “{name}”. Its {n} sessions are ungrouped. (1: "… Its 1 session is ungrouped.") · "Dissolved “{name}”. It had no sessions." |
| Empty workspace | **“{name}” has no sessions yet.** Drag a session from the sidebar onto this group, or use Move into group in its details. · no button |
| Member announcements (live region) | {pane name} — working. · {pane name} — replied. · {pane name} — stopped with an error. (the turn-error banner's own title, said once; the settle that follows an errored turn announces nothing — two endings would read as two turns) · {pane name} — stopped by you. · {pane name} — can't be opened. · {pane name} — open in a terminal, so it stays read-only. |
| Pane focus keys | no visible copy · the workspace's keyboard help lives in `Move Left` / `Move Right` `title`s: "Swap {pane name} with its left-hand neighbour. Ctrl+Alt+← moves focus, not the pane." |
| Fit All | `Fit All` · `title`: "Make every pane narrow enough to stand in the row side by side. Below 440px a pane trades solo reading for comparison; Wider steps back to the floor." · announce: "Fitted {n} members at {w} pixels each." (below the floor: "… each, below the 440 floor a single pane keeps.") · a fitted width is memory-only, like every width; `Wider` from below the floor lands on 440 and `Narrower` is a no-op there — never a button that says "narrower" while widening |
| Rename member | menu row `Rename…` · `title`: "Give this member your own name — the useful one is only known after reading its output" · the menu's one input: `aria-label` "Name {pane name}", starts from the current label, `maxlength` 40 · empty CLEARS (note under the field: "Empty clears the label — the pane shows the title again.") · Enter saves, Escape cancels and closes · toasts: "Renamed to “{label}”." / "Label cleared — the pane shows the title again." · announce: "{new pane name} — renamed." / "{new pane name} — label cleared." — the NEW name, which is true from that moment |
| Member gone, removal | the `.empty` pane's button `Remove From Group` removes by session id (`{ id, groupId: null }` — there is no file to resolve a path through) · toast "Removed {pane name} from “{name}”." |
| Completion roll-up | the meta line's "{r} of {t} replied" is anchored to the last ACCEPTED shared send (a box send replaces the set; a partial banner's retry unions it, so the straggler is counted with the ones already answering) · errored members are counted "errored", never "replied" · memory-only: a reload genuinely does not know about the last send, and shows nothing rather than a guess |

---

## §design.copy-deck/project-coding — Project page · coding sessions (§app.project-overseer/coding-mode, §app.project-overseer/coding-worktrees)

| Where | Copy |
|---|---|
| Mode line (read-only, beside the coding sessions' model and thinking) | label `Coding sessions' mode` · no picker · hint (`.field-hint`): "Coding sessions start on {profile}, in {mode}: this computer's default profile. Make Default in Settings → Profiles changes it." (an older Sova: "…, with the {profile} subagent profile: …") · with no default profile to name: "Coding sessions start on this computer's default profile, in {mode}. Make Default in Settings → Profiles changes it." (it never says Off) — `{mode}` in mono, the mode ids in lower case joined by " · " (`vis` said as "visuals") |
| …a PATCH naming `codingMode` (400) | "Projects have no coding mode: coding sessions start on this computer's default profile. Make Default in Settings → Profiles changes it." |
| List heading | `Coding sessions` on the Sessions tab (§design.copy-deck/project-sessions) — gathering sessions and offers keep their own list, "Sessions the overseer started", on Requirements |
| Above the list, when the project can't have worktrees | "Coding sessions run in the project root: {reason}" — `{reason}` one of "it isn't a Git repository." · "the repository has no commits yet." · "its checkout is on a detached HEAD." |
| …a row in the root | "In the project root: {reason}" — no branch, no buttons |
| …a row started from New Session's Project tab, before its worktree | "In the project root until it makes a worktree." — no branch, no buttons · Merge or Remove asked of it anyway (server): "It runs in the project root until it makes a worktree." |
| …after | "Landed {relative time}" (a recorded merge) · "Already in {target}" (git finds it there with no recorded merge) · "Worktree removed" · "Worktree folder missing" · merged before, with commits since: its landing words again, and Merge Branch or Land again |
| Merge | `Merge Branch` in the row's ⋯ menu, for a project whose merge queue isn't set up; once it is: `Land` on the row while exactly one branch is ready to land, asked first, and the row then reads its queue state in the merge queue's words (§design.copy-deck/merge-queue) in Land's place · disabled reasons: "Session working" · "Workers running" · "On another host" · done (toast): "Merged {branch} into {target}." · Land done: "Queued {branch} to land on {target}." |
| …refused (`.field-error` under the row) | "The project root has {branch} checked out, not {target}. Check out {target} there, then merge." · "The project root has uncommitted changes to tracked files. Commit or stash them, then merge." · "The project root is in the middle of a {merge/rebase/cherry-pick}. Finish it, then merge." · detached root: "The project root's checkout is on a detached HEAD, not {target}. Check out {target} there, then merge." · uncommitted in the worktree: "The worktree has uncommitted changes in {n} files ({first file}). Commit them in the session first, then merge." · nothing to merge: "sova/{name} has nothing to merge into {target}." · conflict: "sova/{name} conflicts with {target} in {n} files. Nothing was merged. Resolve it in the worktree, then merge again." · busy (server): "The session is working." · "Its workers are running." · another host: "On another host: its worktree is there." |
| Remove | `Remove Worktree` (destructive, outlined) · disabled reasons as Merge's · confirm, merged: "The folder `{path}` and the merged branch `sova/{name}` go away. The session and its transcript stay." · unmerged: "The folder `{path}` goes away. The branch `sova/{name}` keeps its commits, and the session and its transcript stay." · buttons `Remove Worktree` · `Cancel` · done: "Worktree removed." · refused: "The worktree has uncommitted changes in {n} files ({first file}). Nothing was removed. Commit or discard them first." · refused for anything else it holds, or an unreadable read: "{reason} Nothing was removed." (the reasons of §design.copy-deck/worktree-cleanup) · then `Remove Anyway`, its listing and buttons as in §design.copy-deck/worktree-cleanup's Remove Anyway row · another caller (403): "Only the user removes a kept worktree anyway. Ask them to press Remove Anyway on the project page. Nothing was deleted." · twice: "Its worktree was already removed." |
| List heading, empty | `Coding sessions` is always shown · "No coding sessions yet. Yours and the overseer's are listed here." · a row with no title yet: "Untitled coding session" |
| Loading (no row known yet) | placeholder rows (`.skeleton-line`), no words; the heading and New Coding Session are already there |
| …failed (`.field-error` under the heading, with `Retry`) | "Couldn't read the coding sessions." · rows already shown stay |
| A row before its branch facts | its landing words from the session list; with none there, the recorded branch in mono and "Reading its branch" · Merge Branch and Remove Worktree… disabled: "Reading its branch" |
| …the branch read failed (`.field-error` under the heading, with `Retry`) | "Couldn't read the branches. {reason}" · the branch gestures stay disabled |
| New Coding Session | `New Coding Session` (primary, `plus` icon) at the right of the `Coding sessions` heading · toast as Start Coding Session's, then the session opens · mode not set (`.field-error` under the heading): "Started, but its mode could not be set. Set it from the chat's mode menu before you send." · refused (`.field-error`): "{reason} No session was started." |
| Start Coding Session (toast) | "Coding session started on sova/{name}." · in the root: "Coding session started in the project root." · mode not set (`.field-error`): "Started, but not prompted: its mode could not be set. Open it and send the message yourself." · no worktree (`.field-error`): "No session was started: its worktree could not be made ({git's first line})." |
| Promote (Decisions tab, after a promotion) | "Promoted {n}. Committed {short sha} on {branch}." · skipped: the reason as §app.requirements/promotion-commit words it ("Not committed: …") · no Git: no second sentence |
| Overseer tool refusals (the model reads them; the activity list shows them) | "Unknown mode {x}: use normal or delegate." · "Unknown minor mode {x}: use align, spec or vis." · "Unknown profile: {x}. sova_list_profiles lists them." · "Unknown subagent profile: {x}. sova_list_subagent_profiles lists them." · "It waits on the operator's alignment answers; align stays on until they answer." · "{run title} is waiting on the operator's answers to its alignment questions. Tell the operator; never answer them. Nothing was sent." · "Its worktree was removed, so it has no folder to work in." |

## §design.copy-deck/project-sessions — Project page · Sessions tab and head (§app.project-overseer/sessions-list, §app.organizations/project-page)

| Where | Copy |
|---|---|
| Heading | `Coding sessions` · "Sorted by what needs you first. {quiet mark} marks a session with no activity for 7 days or more." · `New Coding Session` (primary, `plus` icon; archived: disabled, "Archived") · empty: "No coding sessions yet. Yours and the overseer's are listed here." |
| Groups (name · count) | `Needs you` · "{n} waiting on you" (name and count in the home page's needs-you amber, the warn family: a subtle tint on the words, no filled band) · `Working` · "{n} sessions" (1: "1 session") · `Ready to land` · its kinds joined: "{n} ready · {n} checking · {n} in line · {n} stuck · {n} can't land yet", each only when above 0 · `Idle` · "{n} sessions" · `Old` · "{n} idle for 7 days or more" · `Landed` · "{n} sessions", closed: "Latest: {title} · landed {relative time}, and {n} more" with `Show Landed` (ghost); open: the first 50, then `Show {n} More` · the same on the Agents board (§app.insights/team-cards) |
| Row | the Agents board's row and its words (§design.copy-deck/insights, Board rows): the title glyph before the title ("Context: {n}% used, as of the last reply · {q} open questions") · the title, a plain bold link (on this host), never underlined · hidden state word after the title: the board's word, or this tab's group name in Ready to land (`Done` without a merge queue), Old, Landed and wherever the two pages group it differently · under it a Needs you row's reason, or the summary, one line, or, muted, "No summary yet" (a landed row too) · third line, without the project's name: "Started by the overseer" only when it did · "Project verbs playbook run" · "In the project root: {reason}" · writing in the last 5 minutes: live dot and "{n} tok/min" · else "active {relative time}" over "started today" or "{n}d old · {date}"; a finished row: "started {date}" over "{n}d old", or "started today" alone · then "{$x} spent" · quiet mark, `title` "No activity for 7 days or more" · branches in mono, up to 3, "+{n} more" / `Show fewer`, none: "No branch" · info button "Session details of “{title}”" · no facts line (no model, workers or team chips; no context ring, no question count) |
| Row, landing words (always some; the Agents board's Branch column too) | "Ready to land" (with its caution, "Caution: Chat's last test run failed at {sha7}: 1 failing file.", when it has one; Land's confirm repeats it) · "Marked done · can't land yet" (warn), with what holds it ("2 uncommitted files."), or "Marked done · checking its docs" (info) (a marked branch something real holds; never "In progress" for a marked branch) · "In line · {nth}" · "Checking" · "Stuck in the queue" + the queue's words for why · "Landed {relative time}" · otherwise its own state: "{n} files not committed" · "No commits yet" · "Conflicts with {target}" · "Uncommitted changes" · "{n} commit(s) ahead" · "Already in {target}" · "Worktree removed" · "Worktree folder missing" · "Reading its branch" — never a bare "Not ready" · several branches: "{words} · {branch}" · a Ready to land branch: a small green dot before its name and "Ready to land" in green, the Worktrees window's Ready chip's green (success) |
| Ready branch's popover (here and on an Agents board row) | a Ready to land branch the chat tracks: its name, a button with a chevron (`aria-label` "{branch}: ready to land. Show its summary"), opens it under the name (a bottom sheet at phone width): the Worktrees window's own row (§chat.composer/worktrees-control), its words as the window has them: the `Ready` chip, commits ahead, lines added and removed, when it last changed, the place line · its bullets (§app.merge-queue/branch-summary) · `Review Changes` · `Land` ▾ with its confirm, as under Land below · after a confirmed Land: "Queued · {nth}" with `Remove from Queue` · closes on Escape, its ×, the name again or a press outside; nothing inside closes it · other branches' names, and a ready branch the chat doesn't track: plain text |
| Land (here and on an Agents board row, §app.insights/team-cards) | `Land` (primary, small; `aria-label` "Land {branch}") · asks first, the Worktrees window's confirm (§chat.composer/land-confirm): "Land {branch}?" · "{n} commits go to the merge queue; {target} moves once checks pass." · `Not Yet` · `Land {n} Commits` (`Land 1 Commit`, `Land Branch`) · done (toast): "Queued {branch} to land on {target}." |
| ⋯ menu | `aria-label` "Actions for “{title}”" (the board's, §design.copy-deck/insights) · the board's items, then `Merge Branch` ("{branch} into {target}"; no queue only; done: "Merged {branch} into {target}.") · `Remove Worktree…` |
| Overseer state in the page head, loading · failed | no state word until read; Open Overseer disabled, "Not read yet" · banner, on every tab, "Couldn't read the overseer." with the reason and `Retry` |
| Overseer state word (page head, only when it applies) | `Working` (live dot) · `Paused` (`title`: the brake's reason) · `Not watching` · a watching, idle overseer: none |
| Open Overseer | the `eye` icon · `Open Overseer` / `Start Overseer` · unread: a count chip, ", {n} unread" for a screen reader |

## §design.copy-deck/gathering-abilities — What a gathering session can do (§app.baton/abilities, §app.baton/read-link)

| Where | Copy |
|---|---|
| Project page, under the gathering sessions' model | label `Gathering sessions can` · options `Automatic` · `Draw` · `Draw and read links` · `Read links` · `Neither` |
| …its hint (`.field-hint`) | "Every gathering session this project starts gets this, unless its start says otherwise. One started now: {now}." — `{now}` one of "draw", "draw with interactive drawings", "draw, read links", "draw with interactive drawings, read links", "read links", "nothing extra" |
| …saved (toast) | "Gathering sessions: {option}." — e.g. "Gathering sessions: Draw and read links." |
| …under the select | checkbox `Interactive drawings (HTML)` (disabled while the select is `Automatic`, `Read links` or `Neither`) · saved (toast): "Gathering sessions: interactive drawings on." · "Gathering sessions: interactive drawings off." |
| Start a Session form | `It can:` · checkboxes `Draw` · `Interactive drawings (HTML)` (disabled while Draw is unticked) · `Read links`, checked as the project's set |
| Baton strip | `It can:` · checkboxes `Draw` · `Interactive drawings (HTML)` (disabled while Draw is off) · `Read links` · saved (toast): "Drawing on from its next reply." · "Drawing off from its next reply." · "Interactive drawings on from its next reply." · "Interactive drawings off from its next reply." · "Reading links on from its next reply." · "Reading links off from its next reply." · refused: the server's words |
| Share and owner pages, a drawing that can't be drawn there | "A drawing couldn't be shown here." (muted, one line, never the source) |
| Overseer tool refusals (the model reads them) | "Reading links is off for this project's gathering sessions; the operator can allow it on the project page." · "Interactive drawings are off for this project's gathering sessions; the operator can allow them on the project page." |
| `read_link` refusals (the model reads them) | "Only a link someone wrote in this conversation can be opened." · "That address can't be opened from here." · "Not a text page: {content type}." · "This conversation has already read 10 links." · "The page didn't answer in time." · "The page answered {status}." |

## §design.copy-deck/gathering-images — Photos in gathering chats (§app.baton/images)

| Where | Copy |
|---|---|
| Share page, paperclip button `aria-label` and `title` | Attach Photos |
| Pending strip `aria-label` | Photos to send |
| Pending photo, being processed on the device | Preparing |
| Pending photo, uploading (the size shows once it's up) | Uploading {p}% |
| Pending photo, failed (meta; the button) | Upload failed · `Retry` (`aria-label` "Retry {name}") |
| Pending photo, Remove `aria-label` | Remove {name} |
| Pasted photo name | Pasted photo |
| Send while an upload runs (hint under the composer) | Waiting for photos to finish. |
| Refused on the device | This photo's format can't be sent. · Over {n} MB. · Up to {n} photos per message. |
| Refused by the host | This conversation has reached its photo limit. · Photos can't be taken right now. · This conversation can't take photos right now. · Too many photos. Wait a minute. |
| Announce: added | {n} photos attached. (1: "1 photo attached.") |
| Announce: refused | {name} wasn't attached. {reason} |
| Thread, photo `alt` | Photo from {name} · Photo {i} of {n} from {name} (the viewer's own: "you") |
| Thread, photo list `aria-label` | {n} photos (1: "1 photo") |
| Lightbox buttons | Close Photo · Previous Photo · Next Photo · counter {i} / {n} |
| Owner page, Preview as, overseer reads (count instead of pixels) | 1 photo · {n} photos |
| Operator's strip and the project page's gathering-model picker, a model without vision | This model can't see photos: people won't get an attach button. |
| Settings → Organizations, section | Photos in gathering chats · `People can send photos` · `Per message` (1–8) · `Largest photo (MB)` (1–10) · `Per conversation` (1–200) · hint "Applies to every gathering session on this host, from its next message." · invalid (under the box; the footer "Organizations: {sentence}"): "Photos per message must be a whole number from 1 to 8." · "Largest photo (MB) must be a whole number from 1 to 10." · "Photos per conversation must be a whole number from 1 to 200." |

## §design.copy-deck/gathering-files — Files from people (§app/file-intake, §app.baton/files, §app.organizations/files-card)

| Where | Copy |
|---|---|
| Share page, paperclip `aria-label` and `title` while files can be sent | Attach Files |
| Pending strip `aria-label` while it holds a file | Files to send |
| Pending file, uploading | Uploading {p}% |
| Pending file, failed | Upload failed · `Retry` (`aria-label` "Retry {name}") |
| Pending file, Remove `aria-label` | Remove {name} |
| Send while an upload runs (hint) | Waiting for files to finish. |
| Refused on the device | Over {n} MB. · Up to {n} files per message. |
| Refused by the host | This conversation can't take files right now. · You've sent the most files this conversation takes. · Files can't be taken right now. · Too many files. Wait a minute. |
| Announce: added | {n} files attached. (1: "1 file attached.") |
| Thread, a sent file's row `aria-label` | File {name}, {size} |
| Strip, ability checkbox | Receive files |
| Settings → Organizations, section | Files in gathering chats · `Largest file (MB)` (1–25) · hint "Applies to gathering sessions that take files, from the next upload." · invalid (under the box; the footer "Organizations: {sentence}"): "Largest file (MB) must be a whole number from 1 to 25." |
| Project page, card heading | Files |
| Files card, empty | Nothing yet. Files people send in a gathering session with files on list here. |
| Files card, row meta | from {person} · {gathering title} · {time} · {size} |
| Files card, status chips | Received · Confirmed |
| Files card, buttons | Download · Delete (`aria-label` "Download {name}", "Delete {name}") |
| Files card, bytes elsewhere | Not on this host. |
| Files card, delete confirm | Delete {name}? Its bytes go; the gathering's transcript keeps its line. · `Delete File` · `Cancel` |
| Files card, failed | Couldn't delete {name}: {reason} |

## §design.copy-deck/project-limits — Project page · limits and pace (§app.project-overseer/limits)

| Where | Copy |
|---|---|
| Section | legend `Limits` · hint "Past a limit it stops and tells you. Your own coding sessions and Send to Person aren't counted." |
| Table columns and hint | `Limit` · `Per message` · `Per day` · `At once` · under the table: "Per day resets at midnight on {host}. At once never goes Unlimited: it's what stops a burst." · editing, the pace group's legend `Pace` |
| Table (read-only) | columns `Per message` · `Per day` · `At once` · a limit that doesn't exist: `—` · Unlimited: `∞` (`title` and hidden text "Unlimited") · pace line: "Looks at most every {gap} · Within {soon} after a session finishes · Hold: {hold}" (Off: "No sooner look after a session finishes") · button `Edit Limits` (secondary) |
| Allowance fields (editing) | `Gathering sessions started` · `Decisions promoted` · `Coding sessions started` · `Prompts to coding sessions` · per day also `Looks` · each with an `∞` toggle, `aria-label` "Unlimited: {label}, {column}" |
| At-once fields | `Gathering sessions open` (0–20) · `Coding sessions running` (0–10) · no Unlimited |
| Pace | `Looks at most every` [`2 min` · `5 min` · `10 min` · `30 min` · `1 hour`] · `After a session finishes, it looks within` [`30 s` · `1 min` · `2 min` · `5 min` · `Off`] |
| Buttons | `Save Limits` (secondary, like the other saves on the card) · `Reset Limits` (ghost: the defaults into the form, not saved) · `Cancel` (ghost: the saved values back, read-only) · saved (toast): "Limits saved." |
| Problems (`.field-error`, before sending; the server's 400 says the same) | "{Label} must be a whole number from 0 to 1000, or Unlimited." · "Gathering sessions open must be a whole number from 0 to 20." · "Coding sessions running must be a whole number from 0 to 10." · server only: "Coding sessions running can't be Unlimited: it's what stops a burst." |
| Watch hint (built from the pace) | "When a session finishes, a conflict appears, or you promote, it looks on its own: within {soon} for the important ones, otherwise at most every {gap}." · soon Off: "When a session finishes, a conflict appears, or you promote, it looks on its own at most every {gap}." |
| Readout (under the status line; only kinds used) | "Today on its own: {n} of {max} gathering sessions, {n} coding sessions (no limit)." · "Your last message: {n} of {max} prompts to coding sessions." |
| Waiting (one line each) | "Waiting until midnight: today's {max} {what} are used." · looks: "Waiting until midnight: today's {max} looks are used." |
| Refusals (activity list; the operator's sentence only) | "Today's allowance is used: {n} of {max} {what} on its own. It looks again at midnight." · "This message's allowance is used: {n} of {max} {what} per message you send." · "{n} of its gathering sessions are open, and the limit is {max} at once." · "{n} of its coding sessions are running, and the limit is {max} at once." |
| Reasons it gets back (the model reads them; "Waiting to look at:" shows them) | "Today's allowance is back: it may start {what} again (refused {time})." · "Today's looks are back (refused {time})." · "The operator's last message reached its limit on {what}; it may go on within today's allowance." · "You raised the limit on {what}." |

## §design.copy-deck/project-powers — Project page · What may happen without you

The Settings tab's switches, in place of the old level picker and approval checklist; the overseer's
chat head draws the same rows in its menu (§design.copy-deck/project-overseer-head). There is no
level (`L0`–`L3`), no Approve or Decline and no "Waits for the overseer's approval" anywhere on
either. The switches show what is set; while a brake holds them all Off, the Paused banner says so.

| Where | Copy |
|---|---|
| Section | heading `What may happen without you` · under it: "Anything you tell it yourself always runs. These switches cover only what happens without you." |
| Always allowed (above the switches) | one line: "Some acts are always allowed, whatever the switches say." · under it a disclosure, `What it can always do` (closed on every open), that opens the full list, one item per row, as the server names them (reading the project and its sessions, keeping notes and ideas, asking you with a card, …) |
| Column headers | `Overseer on its own` · `Project Assistant from a client` (only while an organization places the project; a standalone project shows the first column alone) · where the grid is narrower than 480px: `On its own` · `From a client` |
| Groups, in order | `People` · `Spec` · `Code` · `Running copies` · `Release`, each with its acts under it, labelled as the server's power table names them (in the Project Assistant column a power's `assistantLabel` where it has one: `gather` reads `Open feature request chats with the owner` there) · a standalone project lists no act only an organization has (gatherings, WhatsApp, owner updates, the roster), so it has no People group |
| Group row | a chevron, the group's name and "{n} acts" (1: "1 act"; hidden below 480px), then one switch per column · the name is a button (`aria-expanded`), `aria-label` "Show the {n} acts in {group}" / "Hide the {n} acts in {group}" · opened: one row per act, each with its own switches |
| Switch | Sova's standard switch, drawn as on Settings > General · its state as a word before the box: `On` · `Off` · a group whose acts differ in that column: `Mixed` (the standard switch's mixed state: the knob in the middle of the track with a dash in it; the input is indeterminate, so it reads as mixed) · `aria-label` "{group or act}, on its own" / "{group or act}, from a client", + ", mixed" while Mixed · pressing a group's switch while Off or Mixed turns On every act in it that the column can set; while On, Off · a group's Project Assistant switch counts only the acts the assistant can set |
| A cell the Project Assistant can't set | `—` (muted, no switch) · on hover, keyboard focus and tap, a tooltip: "Not available to the client" · hidden: "{act}, from a client: not available to the client" |
| Saved (toast and announce) | "{group}, on its own: all on." / "…: all off." · one act: "{act}, from a client: on." / "…: off." · refused: the server's sentence, the switch as it was |
| Paused (a warn banner above the switches while a brake holds every switch Off) | title `Paused` · body: the server's reason, then "Until you resume, every switch acts as Off. What you set is kept." · `Resume` (secondary), for either brake (an attach on this host, an empty roster) · done: "Resumed. The switches are in force again." · meanwhile every switch is drawn greyed, still showing what is set, and still changes it when pressed |
| The Project Assistant's switches on the owner page card (§app.owner-page/controls) | one block per project of the organization: the project's name, then the `From a client` column alone, listing only the acts the assistant can ever set · one line under the last block: "{first} sees what these let the assistant do, in plain words, on their page." · saved: "{project}: {group or act}, from a client: …" · while braked: "Paused: {reason}" (Resume stays on the project page) and the switches drawn greyed, as above · unread: "Couldn't read {project}'s switches." with `Retry` |
| Needs you and the Pipeline, an act in its waiting period | `Cancel` only; no line says it waits for the overseer's review |

## §design.copy-deck/project-costs — Project page · Cost card, org page · totals (§app/project-costs)

| Where | Copy |
|---|---|
| Card | heading `Cost` · total `$12.48` (mono) then "at API prices" · under it: "What these sessions would cost at each provider's API prices. Your subscriptions bill differently." |
| Money | two decimals with thousands commas, mono: `$1,240.00` · `$0.56` · above 0 and under a cent: `<$0.01` · nothing: `$0.00` |
| Tokens | the short figure used elsewhere: `940` · `12.3k` · `2.8M` |
| By who started it (one line, only starters with a cost) | "Started by the overseer {usd} · by you {usd} · by Sova on its own {usd}" |
| By kind (table) | heads `Kind` · `Cost` · rows `Overseer conversations` · `Gathering and offers` · `Settling` · `Wrap-ups` · `Coding sessions` · `Their workers` · `Reconciler` |
| By model (table) | heads `Model` · `Input` · `Output` · `Cache read` · `Cache write` · `Cost` · a token cell: `{usd}` over `{tokens}` (muted) · last row `All models` (only with 2 or more models) · the tables sit in a disclosure `Breakdown by kind and model`, closed · a local model's cost cell: `local` · an unpriced model's cost cells: `unpriced` (muted) |
| Top sessions | heading `Most expensive sessions` · row: `{title}` (link when on this host, else plain with "(not on this host)") · `{kind} · {started by}` with `started by` one of "started by the overseer", "started by you", "run by Sova" · `{usd}` |
| Notes (one line each, only when true) | unpriced: "{tokens} tokens on {model} have no API price, so they aren't in the total." (one line per model; the reason as its `title`) · legacy: "{tokens} tokens counted before costs have no model recorded, so they aren't in the total." · not on this host: "{n} sessions aren't on this host: their cost is as last counted, {date}." · always: "Not counted: Sova's own side calls that name no session of the project." · always: "Prices from models.dev, as of {Mon D}." |
| Empty | "{n} sessions in this project. Nothing spent yet." · one: "1 session in this project. Nothing spent yet." · with no session: "Nothing spent yet." |
| Loading · error | placeholder shapes (`.skeleton`), no words · "Couldn't count this project's cost. {reason}" (the API error's message) with `Retry` |
| When it was counted (under the total, muted) | "as of {relative time}" ("as of 2m ago", "as of just now"; the app's relative time), the counted time as its `title` |
| Org page, Projects tab | above the list: "All projects: {usd} at API prices." · each project row: `{usd}` (mono, muted) before the chevron · no projects: no line |

## §design.copy-deck/project-stakeholder — Project page · main stakeholder, thinking, activity (§app.organizations/stakeholder, §app.project-overseer/identity)

| Where | Copy |
|---|---|
| Stakeholder select (the project page's decisions area, above the decisions) | label `Main stakeholder` · options `None`, then the org's active people by name · hint (`.field-hint`): "Decides every area of this project that no one on the roster decides by name." |
| …saved (toast) | "{name} is this project's main stakeholder." · None: "This project has no main stakeholder." |
| …latest change (under the hint) | "Set by you {relative time}." · "Set by you, via the Overseer {relative time}." · "Cleared {relative time}: {name} left the organization." |
| …refused (`.field-error`) | "Only an active person on the roster can be a project's main stakeholder." |
| Cleared banner (warn, while nobody is picked) | "{name} was this project's main stakeholder until they left the organization {relative time}. Pick someone else, or choose None." |
| Suggestion (info line, no stakeholder, exactly 1 active person) | "{name} is the only person on the roster. Make them this project's main stakeholder?" · button `Make Main Stakeholder` (secondary) |
| Needs you item | "Pick a main stakeholder for {project}: {name} left the organization." · org card kind: `{n} stakeholder to pick` / `{n} stakeholders to pick` |
| Person page fact | "Main stakeholder of {project}, {project}" — each a link to its project page |
| Conflict's reason (conflicts card) | "{name} is this project's main stakeholder." |
| Decides refused (roster form, `.field-error`) | "“{entry}” names no decision area: use words, like “website”." |
| Thinking refused (project page, `.field-error` under the select) | "{model} offers thinking {levels}." — levels comma-separated, as the model lists them |
| Thinking moved after a model change (toast, after the model's own) | "Thinking is now {level}: {model} doesn't offer {old}." |
| Activity chip for a partial act | `Partly` (warn: dot and word) beside `Refused` · `Failed` (a done act has no chip) · line: "{tool words}: partly ({n} refused: {id} ({reason}); …)" |

## §design.copy-deck/project-overseer-head — Project overseer · chat head (§app.project-overseer/page)

| Where | Copy |
|---|---|
| Title | `Overseer` · an earlier conversation: `Earlier Overseer Conversation`, meta "{title} · {age}", back link `aria-label` "Back to the overseer" |
| Meta line | {project} (a link to its page) · {org} · `Watching` / `Not watching` · "{n} started" (a menu; `aria-label` "{n} sessions it started, show list"; rows "{kind} · {state}") |
| State chip | `Working` (accent, live dot) · `Paused` (warn, dot and word; `title`: the server's reason) while a brake holds every switch Off |
| Without-you button | the `sliders` icon and `Without you` · `aria-label` "What may happen without you: on its own {n} of {m} on, from a client {n} of {m} on." + " Paused: {reason}." while paused + " Change." · opens the same grid as the Settings tab (§design.copy-deck/project-powers): the always-allowed line, the two columns, the groups and their acts · each switch saves at once, with that section's toasts |
| Project page's Open Overseer / Start Overseer | the `eye` icon (was `chat`) |
| Look Now | `Look Now` (ghost; once `Run Now`, and only here, never on the project page; `title` "Look at the project now, as the watch loop would.") · disabled reason: "Working now" · done (toast): "The overseer is looking now." |
| ⋯ menu | `aria-label` "Overseer actions · {project}" · `Stop Watching` / `Start Watching` (toasts "Not watching." / "Watching.") · `History…`, note "{n} earlier" while any (`aria-label` "History, {n} earlier conversations", 1: "conversation") · `Clear`, note "Start a new conversation. This one moves to History." · `Project Page` · below 480px also `Look Now` and `Without You…` (the same grid) |
| Meta line, below 480px | {project} only: the org and the watch word go |
| History screen | its earlier conversations, each "{title}" (what it was about: its automatic title, else its first message, never "Overseer"; "No messages" when untitled) with its age · none: "No earlier conversations yet." |
| Clear / `/clear` | done (announced): "Cleared. The previous conversation is in History." · failed (toast): "Couldn't clear the overseer. {why}" |
| Status strip, line 1 | "Last looked on its own {time}{tail}." or "It hasn't looked on its own yet." + " Waiting to look at {n} things." (1: "1 thing"; `title`: the reasons) · while a brake holds every switch Off, either brake: "Paused until you resume." then `Resume` (secondary) and, below 480px, `Details`, all on one row; the full reason is in the Without-you menu's Paused banner and the chip's `title` |
| Status strip, lines 2–3 | the allowance readout ("Today on its own: …") and waiting sentences (§design.copy-deck/project-limits) · below 480px: `Details` toggles them |
| Read-only line (earlier conversation) | "An earlier conversation. Read only." |

## §design.copy-deck/overseer-head — The Overseer · page head (§app.overseer/head-layout)

| Where | Copy |
|---|---|
| Meta line | "{n} sessions · {w} working · {a} need you" (1: "1 session", "1 needs you"; a part at 0 is left out) · no menus in it |
| ⋯ menu | `aria-label` "Overseer actions", + ", {n} schedule needs approval" (2: "schedules need") while any waits, with the dot · `title` "Overseer actions" · first `Approvals & Schedules…`, note "{n} needs approval" (2: "need") while any schedule waits, else "{approvals} · {schedules}" ("1 approval · 2 rules · 3 schedules", the parts at 0 left out), else "None" (`aria-label` "Approvals & Schedules: {note}") · `Proactivity…`, note the current mode (`Off` / `List Only` / `Brief Me`; `aria-label` "Proactivity: {mode}. Change it.") · `History…`, note "{n} earlier" while any (`aria-label` "History, {n} earlier conversations", 1: "conversation") · `Clear`, note "Start a new conversation. This one moves to History." (`aria-label` "Clear: start a new conversation") · an earlier conversation: `History…` only |
| Schedules ▾ (900px head and up) | the `shield` icon and `Schedules` with its caret · `aria-label` "Approvals and schedules", + ", {n} schedule needs approval" while any waits, with the dot · `title` "What the Overseer and your schedules may do without you" · opens the Approvals & Schedules screen as a dropdown |
| Approvals & Schedules screen | approvals and rules first, under "The Overseer may do these without you. Revoking one applies before its next run." · then schedules, under "Playbooks that run on a schedule, once you approve them. Revoking one stops its next fire." · buttons `Revoke Approval` / `Revoke Rule` · `Approve Schedule` · `Revoke Schedule` · none of either: "Nothing runs without you: no approvals, rules or schedules." · before the first read: "Reading approvals and schedules." (and the ⋯ row has no note yet) · a failed act: its reason, under the rows |
| Proactivity screen | `Off` · `List Only` · `Brief Me`, each with its hint (§app.overseer/proactivity) as its note, the current one checked (`aria-label` "{mode}, {hint}" + " Chosen.") · done (announced): "Proactivity: {mode}. {hint}" · failed (toast): "Proactivity unchanged. {why}" |
| History screen | its earlier conversations, each "{title}" (what it was about: its automatic title, else its first message, never "Overseer"; "No messages" when untitled) with its age · none: "No earlier conversations yet." |
| Clear | done (announced): "Cleared. The previous conversation is in History." · failed (toast): "Couldn't clear the Overseer. {why}" |
| About (i) (§app.overseer/about) | icon `info`, icon-only · `aria-label` "About the Overseer" · `title` "What the Overseer can do: built in, its limits, and what your extensions give it." |
| About panel | title "About the Overseer" · meta "What it can do, and its limits." · close `aria-label` "Close About the Overseer" · sections Built in · Limits (`Change Limits`) · From extensions · intro "It runs one only when you ask in your own message, at most {n} per message." · a job command: "Runs as a job" · a stopped extension: "Not running: the Overseer can't run these until it is." · none: "No extension gives the Overseer abilities. An extension does by marking its commands for the Overseer." · reading: "Loading what the Overseer can do…" · failed: "Couldn't load what the Overseer can do." with `Try Again` |

## §design.copy-deck/overseer-orgs — The Overseer in organizations (§app.overseer/org-tools, §app.organizations/archive)

| Where | Copy |
|---|---|
| Writer, wherever a change names who made it | `you, via the Overseer` (Profile Changes, Recent Profile Changes) · About History row: "by you, via the Overseer" · latest-change lines: "Set by you, via the Overseer {relative time}." · coding row: "Started by you, via the Overseer" · gathering strip: "Started by you, via the Overseer · {relative time}" |
| Row tag and queued row, in a project overseer's thread | `Overseer` — the tag and word of §app.overseer/sent-marker |
| Confirm card rows | project: `{project}` then `{org}` (muted) · person: `{name}` then `{org}` (muted) and, unless active, the status chip (`Proposed`, `Left`) |
| Extra instructions (the project page's Settings tab) | label `Extra instructions` · hint "Added last to this overseer's prompt, after the organization's About text, and they win over it. It reads them at its next run." · counter `{n} / 8,000` · `Save` (secondary) · `Cancel` (ghost) · saved (toast): "Extra instructions saved." · blank: "Extra instructions removed." · refused (`.field-error`): "Extra instructions can be at most 8,000 characters." |
| Archive (project page: the head's ⋯ and Settings' Danger zone) | ⋯ item `Archive Project…` (`Unarchive Project` while archived) · danger zone `Archive Project` (destructive, outlined) · confirm: "{project} leaves the Projects list and its overseer stops looking. Nothing is deleted; Unarchive brings it back." · buttons `Archive Project` · `Cancel` · done (toast): "{project} archived." |
| …refused (`.field-error`, the server's words) | "Stop these first: {list}." — items joined with "; ": "{n} gathering session open ({titles})" / "{n} gathering sessions open (…)" · "{n} coding session running (…)" / "{n} coding sessions running (…)" · "its overseer is working" · "1 copy running ({name})" / "{n} copies running ({name}; {name}, restarting)" |
| …running copies, in the ask (§app.organizations/archive-copies) | lead: "This still runs. Stop it to archive the project; its data stays." / "These still run. Stop them to archive the project; their data stays." · row: name ("Main copy", the branch, the folder, "Shared services") · chip `Running` / `Starting` / `Restarting` · its services, comma-joined (mono) · button `Stop Running Copies` ("Stopping {i} of {n}…") · announced: "Stopped {n} copies." / "Stopped {k} of {n}. {m} didn't stop; its reason is on its row." · a copy that didn't stop: the engine's sentence under its row (`.field-error`) · adopted main: "Runs outside Sova; stop it yourself." (no Stop) · Archive Project unavailable: "Stop the running copy first" / "Stop the {n} running copies first" / "Reading what runs" / "Couldn't read what runs" · under the ask: "Couldn't read what runs. {error}" |
| Archived banner, while copies run | "1 copy of it still runs. Stop it on Running Copies." / "{n} copies of it still run. Stop them on Running Copies." / "1 copy and its shared services still run. Stop the copy on Running Copies." / "{n} copies and its shared services still run. Stop the copies on Running Copies." / "Its shared services still run." (Branches links to the tab) |
| …its shared services' Stop (§app.organizations/archive-copies) | button `Stop Shared Services` (destructive, beside `Unarchive`) · armed: `Confirm Stop` · working: `Stopping…` · announced: "Stopped its shared services." · refused (`.field-error`, under the banner): the engine's sentence / "Couldn't reach the engine. {error}" |
| Running Copies tab, archived | "Archived: its copies can be stopped or torn down, not started. Unarchive it to start one." |
| Archived banner (info) | "{project} was archived {relative time}. Its overseer is paused and nothing new starts here. Nothing was deleted." · via: "{project} was archived by you, via the Overseer {relative time}. …" · button `Unarchive` (secondary) · done (toast): "{project} is back." |
| Archived, disabled reason | "Archived" (Start Overseer, Start Coding Session, New Coding Session, Send to Person…) |
| Archived, refused (server) | "{project} is archived. Unarchive it first." · a copy's `create`, `up`, `apply`, `test`, `reset`: "This project is archived; unarchive it first" · the overseer: "{project} is archived. Unarchive it to use its overseer." |
| Projects tab | disclosure `Archived Projects ({n})` (collapsed; absent with none) · row: the project link · "archived {relative time}" · `Unarchive` (ghost) · every project archived, in place of "No projects yet…": "The 1 project here is archived. Unarchive one below, or add a project." / "All {n} projects here are archived. Unarchive one below, or add a project." |
| Overseer tool refusals and notes (the model reads them; the action log keeps the refusals) | "This reaches people or ends something: ask with sova_card, listing {what} in its items, and act in the turn the user's click starts." · "Only the Overseer sends here. Write in the overseer's own composer." (403) · "Send words; use op clear to clear it." · "That folder is an organization's workspace; read it with sova_orgs and sova_read_session." · "No link was made: Needs you asks you to send {name} their link." |

## §design.copy-deck/public-links — Public links (§mesh/public)

`{gateway}` is the gateway peer's name, `{host}` a host's name, `{url}` a public address, `{port}`
a port, `{var}` an environment variable's name, `{reason}` the answer's own sentence. The public
page never names a host or a person.

**Settings → Public links (§mesh.public/panel)**

| Where | Copy |
|---|---|
| Title · line | Public links · People you send a link to open it at this address. |
| State chip | `Off` · `Not verified` (warn) · `Verified` (success) · `Unreachable` (error) · `Not listening` (error, §mesh.public/listener-failure) · Free's and an unreadable setting's: §design.copy-deck/where-links-open |
| Share port won't open (error banner under the Address row) | **The share port isn't open.** {reason} Links from this host can't be opened from outside until it is. Fix it, then save a different port or restart Sova. · {reason} (server): Another program is already using {host}:{port}. · This host doesn't let Sova use port {port}. · {host} isn't an address of this host. · SOVA_SHARE_PORT isn't a port number. · Couldn't open {host}:{port} ({code}). |
| Address row | Address · {url}, or `None` · source `Set by environment ({var})` / `Cloudflare Free tunnel` / `Cloudflare Account` / `From this setting` / `From {gateway}` / `Bound address` |
| Route legend and choices | §design.copy-deck/where-links-open |
| Visitor logging (§mesh.public/visitor-log) | `Log visitors` "Records each visitor's IP address, browser, language and pages opened on this host's links." · `Send the visitor's address to preview apps` "Preview apps get X-Forwarded-For." · save failure (error banner): **Couldn't save visitor logging.** {reason} Your saved setting is unchanged. |
| Gateway fields | Public address · Front (`Your web server` · `Caddy on this host` · `Tailscale Funnel` · `Cloudflare Tunnel`) · Local port · Accept links from (`All hosts` · `These hosts`) |
| Pinned field hint | Set by environment ({var}). Change it there, then restart Sova. |
| Front steps | heading "Set up the front once" · "Anything that serves {url} and forwards to 127.0.0.1:{port} works. Sova doesn't run this step for you." · chip `Needs root` · `Copy Step`, toast "Copied the step." · before a save: "Save Changes to see the step for this setting." |
| Verify | `Verify Address` (`Verifying…`) · blocked: "Save the gateway setting first." / "Save the new address first." · passed: "Verified {time}. {url} reaches this gateway." · failed (error banner): **Couldn't reach {url}.** {reason} Links still open on your devices. Check the front, then verify again. ({reason} else "It answered {status}", else "No answer") |
| Verify reasons (server) | Timed out · Couldn't connect · It redirects; the front must forward, not redirect · Got {status}, not Sova's answer · Something else answered, not Sova · The public address must start with https:// · The public address must have no path, query or login · No public address is set. |
| Routed hosts | heading "Hosts sending links here" · row `{n} links` (`1 link`) · `Last push {time}` / `Never pushed` · `Up` / `Down` / `Not accepted` · none: "No other host sends its links here yet." |
| Through | "Links open only while {gateway} is on. Keep a client's organization on an always-on host." · Ingress port |
| Gateway behind (warn banner, §mesh.public/share-protocol) | **{gateway} runs an older version of public links.** Some pages of this host's links may not open until {gateway} is updated. · `Resync` (the host menu's, §mesh.peers/resync; disabled with its reason) |
| Field errors | Enter the public address. · The public address must start with https://. · Enter the public address as https://share.example.com. · The public address is a host only, with no path. · The local port must be a whole number from 1 to 65,535. · Pick the gateway. · The ingress port must be a whole number from 1 to 65,535. (under each field; the save bar: "Public links: {first}"; the server says the same) |
| Read and save failures (error banner) | **Couldn't read the public links setting.** Nothing was changed. {reason} · **Couldn't save the public links setting.** {reason} Your saved setting is unchanged. |
| Mesh card chip (§mesh.ui/card) | `Public links: gateway` · `Public links: through {gateway}` · `Public links: Cloudflare` |

**`linkWarning` (§app.baton/links; `linkWarningCode` names it; the server's text, shown verbatim, with `Open Settings`; Free's codes and `broken`: §design.copy-deck/where-links-open)**

| Code | Copy |
|---|---|
| (verified) | none |
| `off` | This link can't be opened from outside yet. Turn on public links in Settings → Public links. |
| `unverified` | This link may not open from outside yet. Verify the address in Settings → Public links. |
| `unreachable` | {gateway} can't be reached, so this link won't open until it's back. |
| `not-accepted` | {gateway} doesn't accept links from this host yet. Add this host in {gateway}'s Settings → Public links. |
| `unconfirmed` | This link isn't public yet. We'll keep sending it to {gateway}, and it opens once {gateway} confirms. |
| `sleeps` (defined; no server path sets it yet) | This link opens only while this host is awake. |

{gateway} is "the gateway" when the peer isn't known; a sentence that starts with it starts with a
capital. The baton strip's standing notice, while a person or an offer holds the session and no
address is set, is the `off` text.

**Elsewhere**

| Where | Copy |
|---|---|
| Org page, its host down (warn banner, §app.organizations/host-offline) | {host} is offline, so its links can't be opened. |
| Offline page shell (§mesh.public/offline) | title "Not available right now" · heading "This page can't be opened right now." · "The computer it lives on is offline. Try again in a minute." |
| Offline API body | `{error: "offline", retryAfter: 60}` |
| Share page, offline | Reconnecting. Your draft is kept. · a send refused: "Not sent. The page is offline; your message is still here." |

## §design.copy-deck/where-links-open — Where links open and the tunnels Sova runs (§mesh.public/where-links-open, §mesh/tunnel)

`{computer}` is a computer's name, `{option}` an option's label, `{command}` the install command for
this system, `{n}` a count, `{time}` a time, `{reason}` the answer's own sentence.

**The list (Settings → Public links and every share screen)**

| Where | Copy |
|---|---|
| Legend | Where links open |
| Cloudflare | section `Cloudflare` · `Free` "No account needed. The address is random and changes when this computer restarts." with the badge `Default` while picked by default · `Account` "Your own address, through your Cloudflare account. Sova runs the tunnel." · `You run it` "A Cloudflare tunnel you run yourself." |
| Tailscale | section `Tailscale` · `Funnel` "A public address from Tailscale Funnel, for this computer." · `Through {computer}` "Links go over Tailscale to {computer}. {computer} must be on for them to open." and its note "{computer} serves these with its own web server (Your own domain)." |
| Your own web server | section and option `Your own web server` "Your own domain, served by Caddy or nginx on this computer." |
| Off | section and option `Off` "Sharing is off: no Share buttons, and nothing makes a link." |
| Option state | a tag after the name: · On · · Ready · · Needs setup (the name and hint in the muted ink, still readable; the row stays selectable) · Free picked before Turn On: · Not turned on |
| One line on a share screen | Links open with {option}. · `Change` |
| Sharing is off (in place of the one line: the Shares page, the Previews card, every share screen) | Sharing is off. · `Open Settings` (Settings → Public links) |
| Picking a ready option | Applies to every link from this computer. · `Use {option}` · `Cancel` |
| Setup help | heading "Set up {option}" · the steps · `Set Up With a Chat` · "Your links keep opening where they open now until you save this." |
| A new address waiting for its Verify (Settings → Public links and under every share screen's line) | banner (info; warn after a failed Verify) **Waiting for verification** · "{address} ({option}) is saved, not in use yet. Links keep opening with {current choice} until it passes Verify." · `Verify Address` (`Verifying…`) · `Cancel` (`Canceling…`) · failed: "Verify failed: {reason}" · here `{address}` is the new address, `{option}` one of `Cloudflare Account`, `Tailscale Funnel`, `your own Cloudflare tunnel`, `Your own web server`, and `{current choice}` the current choice as the one line names it |
| Free's state chip | `Starting` (info) · `Verified` (success) · `Not turned on` (warn) · `Needs cloudflared` (warn) · `Tunnel down` (error) |
| Turn On prompt | **Turn on public links?** Links you share will open from anywhere, through a free Cloudflare address. Nothing is public until you turn it on. · `Turn On` |
| Download prompt | **Cloudflare's tunnel program isn't on this computer.** · `Download` (`Downloading…`) · "Or install it yourself: {command}" · failed: "Couldn't download cloudflared. {reason}" · "The download didn't match its checksum, so it was deleted." · another platform: "Install cloudflared yourself, then reload this page." |
| Account fields | Public address · Preview address (optional) · Connector token, placeholder "Paste the token from the Cloudflare dashboard" · saved: "Token saved." · `Remove Token` · refused: "That isn't a Cloudflare tunnel token." · missing at save: "Paste the tunnel's token first." |
| Unreadable setting | chip `Can't read setting` (error) · banner: Your public links setup can't be read. Fix it or save it again in Settings → Public links. |
| Sharing off (an agent's refusal) | Sharing is off on this computer. The user can turn it on in Settings → Public links. |

**`linkWarning`, Free's codes and `broken` (§app.baton/links)**

| Code | Copy |
|---|---|
| `quick` | This link's address changes when this computer restarts. |
| `quick-starting` | The public address is starting. This link opens from outside in a moment. |
| `quick-verifying` | This link's address is still coming online. It should open within a couple of minutes. |
| `quick-turn-on` | This link isn't public yet. Turn on public links in Settings → Public links. |
| `quick-setup` | Links can't open from outside until Cloudflare's tunnel program is on this computer. Set it up in Settings → Public links. |
| `tunnel-down` | The public address is down, so this link won't open until it's back. |
| `broken` | Your public links setup can't be read. Fix it or save it again in Settings → Public links. |

**Links that broke (§mesh.public/broken-links)**

| Where | Copy |
|---|---|
| Banner (warn) | **The public address changed.** Links sent before {time} no longer open. · per link: its title · `Copy New Link` ("New link copied.") · for a link not kept: `Share again` |

**Previews on Free (§mesh.public/preview-tunnels)**

| Where | Copy |
|---|---|
| Previews card note | Free previews open in a browser only. Scripts, webhooks and apps that stream with server-sent events need Cloudflare Account or your own web server. · "{n} of 6 free previews running." |
| `too-many-tunnels` | This computer already has 6 app previews on free Cloudflare addresses. Turn one off, or set up Cloudflare Account or your own web server, which carry any number. |

## §design.copy-deck/owner-page — Owner page (§app/owner-page)

The owner is not technical: short sentences, everyday words, full words for time. `{first}` is a
person's first name, `{op}` the operator's first name, `{org}` the org's name, `{project}` a
project's name. Times on the owner page: "just now", "{n} minutes ago", "{n} hours ago",
"yesterday", "{n} days ago", then "Mar 4" (and "Mar 4, 2025" in another year); singular "1 minute
ago", "1 hour ago"; the exact date and time as the element's title. Every count has its singular.

**Owner page (what the owner reads)**

| Where | Copy |
|---|---|
| Browser tab title | `{org}` · with conversations waiting on the owner: `({n}) {org}` |
| Top of every view | Sova's mark (no text alternative) and "sova" (lower case) · the theme toggle to its right on the same row, one icon button (a sun while dark, a moon while light) labelled and titled "Switch to light theme" / "Switch to dark theme" · then the view's main heading `{org}` |
| Greeting | "Hi {first}. Here's how your projects are going." |
| Tabs | `Home` (with the waiting-on-you count as a badge, "{n}"; its label for screen readers "Home, {n} waiting on you") · `Assistant` · `Requests` (with the open count as a badge, "{n}"; its label for screen readers "Requests, {n} open") |
| New since the last visit | chip `New` (info), on a project card, an update, a conversation row and a request |
| Conversations on Home, heading | "Conversations" · tabs `Outstanding` · `History` · select label "Project", options "All projects" then each project's name (only with 2 or more projects) |
| …Outstanding row | "{conversation title}" · "{project} · since {time}" · its status chip (below) |
| …History row | "{conversation title}" · "{project} · finished {time}" (ended: "{project} · ended {time}") · its status chip |
| …none | Outstanding: "{n} finished so far. Nothing is open right now." (with none finished: "No conversations yet.") · History: "{n} still open. Nothing has finished yet." |
| …show all | `Show All {n} Conversations` |
| Project Assistant card | heading "What it can do for you" · `Open the Chat` (primary) · not ready: the Assistant's not-ready line, no list |
| …lines (name · how) | "Ask about your projects" · "Answers right away" — "Report a problem" · "Goes to the team at once" — "Ask for something new" · "Written up with you, then sent to the team" — "Get a problem fixed" · now "Starts right away", held "Starts on its own in a few minutes", team "The team decides when to start it" — "Try the latest version" · now "Starts right away, with an Open button", team "The team starts it for you" — "Ship the latest version" · now "Starts right away", held "Starts on its own in a few minutes", team "The team ships it" — "Plan something new with you" (in place of "Ask for something new" while some project opens one) · now "Opens a chat with you right away" · a project where it goes to the team: "the team plans it for {projects}" |
| …projects that differ | "{line}: {segment}, {segment}" with segments, in this order: "right away for {projects}" · "on its own for {projects}" · team: fix "the team starts it for {projects}", version "the team starts it for {projects}", ship "the team ships it for {projects}" · `{projects}` "A", "A and B", "A, B and C" |
| …photos note | "You can add photos and screenshots." |
| …what a tap starts in the message box | Ask: "How is {project} going?" (several projects: "How are my projects going?") · Report: "Something isn't working: " · New: "I'd like something new: " · Fix: "Please fix this: " · Try: "Can I try the latest version of {project}?" (the first project in Home's order that lists one) · Ship: "Please ship the latest version of {project}." (several projects: "Please ship the latest version of ") |
| Requests line on Home | "Your requests: {n} with the team ›" (with none with the team: "Your requests: {n} ›", `{n}` leaving out the ones the owner closed; singulars as written; a feature request whose chat is open, `Planning with you`, isn't counted with the team until its plan is agreed) |
| Requests tab | heading "Your requests" · empty: "Nothing asked yet. Ask the Project Assistant for a fix, a new feature or a release." · `Open the Chat` (primary) |
| Chat suggestions | under the greeting, the card's lines as chips (their names) · once there are messages: `What Can I Ask?` (ghost, at the top) · its sheet: title "What it can do for you", the same lines and chips, `Close` |
| Your requests, heading | "Your requests" |
| …row | "{title}" · "{kind} · {status} · {time}" · kinds: `Problem` (bug), `App down` (outage), `Question`, `New feature`, `Fix`, `Release` (deploy), `Version to try` (try) · statuses: `With the team` (info), `Being worked on` (info), `Done` (success), `Not planned` (neutral), `Closed` (neutral) · an open row: `Close` (ghost) |
| …Close (confirm sheet) | "Close this request? The team will stop on it. You can reopen it later." · `Keep It` · `Close` (primary) · failed: "That didn't go through. Try again in a minute." |
| …Closed group | heading "Closed" (greyed rows, below the others; with nothing else left, the requests list says "Nothing open right now.") · row meta "Closed by you · {time}" / "Closed by your Project Assistant · {time}" · `Reopen` (secondary) |
| Versions you can try, heading | "Versions you can try" · line: "Open a version to try it. These links work as long as this page does." |
| …row | "Current version" / "Fix: {title}" / "Work in progress · started {date}" (a repeat: " (2)") · "{project}" · its summary under them, when shown · `Open` (secondary) · starting: `Starting…` (secondary, disabled) · failed: "It didn't start. The team knows." · not running: "Not running right now" |
| A version, opened while it starts (`/i/…/v/…`) | "Starting this version…" / "This page opens it as soon as it's ready." |
| A version that didn't start (409) | "This version didn't start. The team knows." |
| Freshness | "Updated just now" · "Updated {time}" |
| Waiting on you, heading | "Waiting on you" |
| …line | "1 question is waiting for your answer." / "{n} questions are waiting for your answer." |
| …row | "{conversation title}" · "{project} · asked {time}" |
| …hint | "Open it to answer here." |
| Projects, heading | "Your projects" |
| Project card, counts | "Talked to {n} people · {n} decisions · {n} pieces of work finished" — singulars "1 person", "1 decision", "1 piece of work" |
| …no updates yet | "No updates yet." |
| Projects, none | "There are no projects on this page yet. When {op} starts one, it will show up here." |
| Project status chips | `Waiting on you` (warn) · `Asking questions` (info) · `Building` (info) · `Quiet` (neutral) |
| Back links | "← All projects" · "← {project}" |
| Updates, heading | "Updates" |
| …none | "{n} conversations so far. No updates yet." |
| …show all | `Show All {n} Updates` |
| Who we've talked to, heading | "Who we've talked to" |
| …row | "{name}" · "{n} conversations · last wrote {time}" / "{n} conversations · hasn't replied yet" |
| …none | "Nobody has been asked anything yet." |
| What's been decided, heading | "What's been decided" |
| …row meta | "{name}, {date}" · disclosure "In {first}'s words" |
| …status chips | `Agreed` (success) · `Noted` (neutral) · `Needs a choice` (warn) |
| …none | "{n} conversations so far. Nothing has been decided yet." |
| …show all | `Show All {n} Decisions` |
| Different answers | "{A} and {B} gave different answers about {topic}. We've asked {C} to choose." · to the owner: "…We've asked you to choose." · to the operator: "…{op} will choose." |
| What's been built, heading | "What's been built" |
| …counts | "{n} pieces of work finished · {n} in progress" |
| …none | "Nothing has been built yet." |
| Conversations, heading | "Conversations" |
| …row | "{conversation title}" · "Started {time} · {n} messages" |
| …status chips | `Waiting on you` (warn) · `Waiting on {first}` (info) · `With {op}` (info) · `Asked {n} people` (info) · `Finished` (success) · `Ended` (neutral) |
| …none | "No conversations yet." |
| …show all | `Show All {n} Conversations` |
| Conversation, line | "You can read this conversation. You can't write here." · while it waits on the owner: "It's your turn in this conversation. Answer it here." |
| …composer (answering) | placeholder "Write a message" · `Send` (primary, icon) · refused: someone else holds it "It's not your turn in this conversation right now." · offer taken "Someone else is answering right now." · at the limit "This conversation has reached its message limit. {op} has been told." · ended "This conversation has ended." · too many "Too many messages. Wait a minute." · other "Your message didn't go through. Try again." |
| …earlier items | while they load: "Loading earlier messages…" · failed: "Earlier messages didn't load." · `Try Again` |
| Feature request chat (§app.project-assistant/feature-chats) | status chips `Planning with you` (warn) · `With {first}` (info) · `Plan agreed` (success) · `Ended` (neutral) · line while the owner holds it: "Plan it here with the assistant. Nothing is built until {op} decides." · while someone else holds it: "{first} has it right now. You can read along." · composer placeholder "Write a message" · `Send` (primary) · `End Chat` (ghost; confirm "End this chat? You can't write in it after." · `End Chat` · `Cancel`) · ended: "This chat has ended." · plan agreed: "You agreed this plan. {op} decides when it's built." |
| …plan card | card head "The plan" (agreed: "The plan · agreed"; dropped: "The plan · set aside") · its title and summary · headings "What we found" · "The plan" · "Ruled out" · "Questions" · a question: "{qN} · {topic}" · its ask · options lettered a, b…, the recommended one marked "Recommended" · "Why we recommend it: {why}" · decided: "Answer: {decision}" · a drawing it can't show: "A drawing couldn't be shown here." · buttons `Send My Answers` (primary) · `Go With Recommendations` (secondary) · the message they send, in the alignment card's words: "{al_N}: take your recommendation on q1. My answers: 2b — {option}." · "{al_N}: go with your recommendations for every open question." |
| …in the assistant's chat | `Open Feature Chat` (secondary) under the assistant's message |
| …requests | status `Planning with you` (info) while its chat is open, `Plan agreed` (success) once agreed |
| …when it's the owner's turn | "It's your turn in this conversation. Answer it here." |
| Footer | "Only people with this link can open this page. If someone else gets it, tell {op} and they'll turn it off." |
| Link turned off unused (410) | "This link turned off after a week without use." / "It turns itself off so nobody else can use it later. You can ask for a new one." · `Ask for a New Link` (primary) · asked: "You asked for a new link. It will come the same way this one did." · failed: "That didn't go through. Try again in a minute." |
| Link no longer active (410) | "This link is no longer active." / "Ask the person who sent it for a new one." |
| Unknown link (404) | "This link doesn't open anything." / "Check that you copied all of it." |
| A project or conversation not on the page (404) | "This isn't on your page." / "Go back to all your projects to see what is." · "← All projects" |
| Assistant, title | "Project Assistant" (no back link: the tabs lead back to Home) |
| …greeting (the first bubble, from "Project Assistant") | "Hi {first}. I know your projects and what has been agreed so far. Ask me anything, tell me about a problem, or ask for something new." |
| …senders | owner: "You" · operator: "{op}" · assistant: "Project Assistant" |
| …composer | placeholder "Write a message. Enter sends" while Enter sends, "Write a message" after a touch · `Send` (primary) · while it writes: "Writing…" |
| …a message just sent | the owner's bubble at once, marked `Sending…` (with their photos' previews) |
| …earlier messages | while they load: "Loading earlier messages…" · failed: "Earlier messages didn't load." · `Try Again` |
| …photos | paperclip `Attach Photos` (icon only, its label) · while an upload runs: "Waiting for photos to finish." · the pending strip and its refusals as on a hand-off page (§design.copy-deck/gathering-images) · a picture pasted or dropped while photos are off: "Photos can't be sent here." · photo alt: "Your photo" / "Your photo {i} of {n}" |
| …a version in an answer | the Versions row above, inside the assistant's bubble |
| …a drawing that can't be shown | "A drawing couldn't be shown here." |
| …not ready | "The Project Assistant isn't ready yet. {op} has to finish setting it up." |
| …busy | "Wait for the answer first." |
| …too many | "Too many messages. Wait a minute." |
| …failed | "Your message didn't go through. Try again." |
| …can't open on this link yet (a 404 with no code) | "The Project Assistant can't open on this link yet." / "{op} has to update the server your link goes through. Your projects still open." |
| …couldn't load | "We couldn't load the Project Assistant." / "Try again in a minute." · `Try Again` |
| Couldn't load | "We couldn't load this page. Your link still works. Try again in a minute." · `Try Again` |
| Too many requests | "Too many requests from this network. Wait a minute, then reload." |

Never on the owner page, in any form: baton, hand-off, holder, offer, lease, overseer, agent,
model, AI, promote, promoted, draft, drafted, reconcile, conflict, stakeholder, worktree, branch,
merge, commit, repo, session, token, spec, L0–L3, workspace, roster.

**Operator side**

| Where | Copy |
|---|---|
| People tab, card title | "Owner" |
| …hint | "The owner follows every project on one page: the overseer's updates, who was asked, what was decided, and each conversation. They can read it, not change it." |
| …select | label `Owner` · options `None`, then active people by name |
| …saved (toast) | "{name} is the owner now." · None: "This organization has no owner now." |
| …refused (`.field-error`) | "Only an active person on the roster can be the owner." |
| …latest change | "Set by you {relative time}." |
| …cleared (warn banner) | "{name} left the organization, so it has no owner now. Their owner link stopped working." |
| …link line | "Owner link made {relative time} · last used {relative time} · turns off {relative time} if unused · opened {n} times" (before its first use: "not used yet" for the second part) · none: "No owner link yet." · newest turned off or replaced: "The owner link is turned off." · turned off unused (warn): "The owner link turned off {relative time}: nobody used it for a week." · the owner asked (warn): "{first} asked for a new link {relative time}." |
| …buttons | `Copy Owner Link` (secondary; toast "Link copied.") while the live link is kept, else `Get Owner Link` (secondary) · `Get New Owner Link` (secondary, while one is live) · `Preview Owner Page` (secondary) · `Delete Owner Link` (destructive, outlined, apart) |
| Get New Owner Link (confirm) | "{first}'s current link stops working at once. The new one works from now." · `Get New Owner Link` · `Cancel` |
| Get Owner Link, no owner | "Pick an owner first." |
| Delete, confirm | "{first}'s owner link stops working for good. The conversations and updates stay." · `Delete Owner Link?` · `Cancel` · done (toast) "Owner link deleted." |
| A new link | the baton strip's Copy Link pattern; `linkWarning` when no share address is known |
| …hint (with the assistant) | "The owner follows every project on one page: the overseer's updates, who was asked, what was decided, each conversation, the versions they can try, and their own Project Assistant." |
| Project Assistant part, title | "Project Assistant" · line: "{first}'s own chat on their page. It answers, reports problems and outages to you, and notes new requirements for you to review; anything its switches leave off comes to you as a request." |
| …requests | one line linking to the Requests tab: "{n} open request(s) from {first}" |
| Requests tab (§app.project-assistant/requests-tab) | filter `Open` · `Done` · `Declined` · `Closed by Owner` · `All` · row "{title}" · "{Kind} · {relative time}" · status chip (dot + word) `With the team`, `Being worked on`, `Done`, `Declined`, `Closed by {first}` (neutral) · closed: "Closed {relative time} · by {first}" / "Closed {relative time} · through the Project Assistant" · the owner's text · "Chat started {relative time}" · `Start Chat` / `Open Chat` · `Mark Done` (secondary) · `Decline` (ghost) · closed while being worked on: `Got It` (secondary; announced "{title}: noted.") · empty, Open: "{n} done. Nothing open from {first} right now." · empty, Closed by Owner: "{n} open requests. {first} hasn't closed any." · tab dot "{n} to answer" |
| Request closed, note in its chat (§app.project-assistant/closing) | "{first} closed this request on their page. The team can stop on it." / "{first} closed this request through their Project Assistant. The team can stop on it." |
| Request note in a chat (§app.project-assistant/request-chat) | card title "Request from {first}" · "{Kind} · {project} · filed {relative time}" · title · text · `Open in Requests` |
| …chat | `Open Assistant Chat` · before the first message: `Start Assistant Chat` |
| …models | heading "Models" · rows "Its replies", "Fixes it starts", "Feature request chats it starts" · value "Default · {model} · {thinking}" / "This organization · {model} · {thinking}" (no thinking: no third part) · hint "{$in} in / {$out} out per million tokens" / "Price not known." · none: "Not set. Set a default in Settings → Organizations." (the last words link there) · buttons `Change` (secondary), `Use Default` (ghost, only on the org's own pick) · done (announced) "{row}: {model}." / "{row}: follows the default." · under "Its replies", when its model can't see images: "This model can't see photos: {first} won't get an attach button."; turned off: "Settings → Models turned this model off: {first}'s assistant isn't ready."; can't run here: "This host can't run this model: {first}'s assistant isn't ready." · a project's override: "{project} uses its own model for fixes ({model}, {price})." |
| Settings → Organizations, Project Assistant (§app.settings-dialog/organizations) | heading "Project Assistant" · field "Default model" · value "{model} · {thinking}" or `Choose Model` · hint "Every organization uses it unless it picks its own." · price "{$in} in / {$out} out per million tokens" / "Price not known." / unsaved: "Its price shows once saved." · warnings "This model can't see photos: owners who follow it won't get an attach button." / "Settings → Models turned this model off: organizations that follow it aren't ready." / "This host can't run this model: organizations that follow it aren't ready." |
| …switches | heading "What it may set off on its own" · per project, the Project Assistant column (§design.copy-deck/project-powers) · under them: "{first} sees what these let the assistant do, in plain words, on their page." |
| Preview modal tabs | a row of tabs at the top: `Home` · `Assistant` · `Requests` (no fixed bar) |
| Needs you rows | `owner-request`: "{owner} reports {a problem / that the app is down / a question / a new feature / a fix / a release} on {project}: {title}" (a feature with an open feature request chat: "{owner} is planning a new feature with the assistant on {project}: {title}"; agreed: "{owner} agreed a plan on {project}: {title}") · `owner-feature-ended`: "{owner}'s feature request chat on {project} ended: they are no longer the owner. {title}" · `owner-link-request`: "{owner} asks for a new owner link: theirs turned off after a week without use." · `owner-version-request`: "{owner} asks to try {project}: {version}" (opens the project's Running Copies tab) · `owner-request-closed`: "{owner} closed a request the team was working on, on {project}: {title}" (opens the Requests tab at it) |
| `start_version` answers (the model reads them and says them in its own words) | started: "{version} of {project} is starting. Its Open button is in this chat and on the home page." · running: "{version} of {project} is running. Its Open button is in this chat and on the home page." · switch off: the power refusal ("Create, start and update running copies is off for the Project Assistant. Do not retry it. Tell the owner it went to the team: it reaches the operator as a request.") · can't be shown: "{project}'s versions can't be shown outside the team." · none: "{project} has no versions to try." · failed: "It didn't start; the team knows." |
| Phone notification | kind word "App down" |
| Preview modal title | "{org}, as {first} sees it" |
| …line | "Read only. Nothing you do here reaches {first}, and no visit is recorded." |
| Project page card title | "Owner Page" |
| …switch | "Show this project on {first}'s page" |
| …updates log heading | "Updates for {first}" |
| …versions (§app.project-assistant/versions) | heading "Versions on {first}'s page" · row: the label · its summary, or "No summary yet." · "Written automatically" / "Written by you" / "Hidden from {first}" · `Rewrite` (ghost) · `Hide` / `Show` (ghost) · `Use Automatic` (ghost, on a rewrite) · editing: textarea (label "Summary for {first}") · `Save Summary` (secondary) · `Cancel` (ghost) · none: "No version of this project is on {first}'s page right now." |
| …log row meta | "Posted by the overseer {relative time}" · "Posted when you asked {relative time}" · taken down: "Taken down {relative time}" |
| …none | "The overseer hasn't posted an update yet. It posts when a conversation finishes, something is agreed, or a piece of work is finished, at most once a day." |
| …Take Down | `Take Down` (destructive, outlined) · confirm: "{first} stops seeing this update. It stays in this list and in the workspace history." · `Take Down` · `Cancel` |
| …switch saved (toast) | "{project} shows on {first}'s page." · "{project} is off {first}'s page." |
| Baton strip, a feature request chat | "Feature request · {first}" · no Hide From · refused hide: "A feature request chat is {first}'s own: it can't be hidden from them." |
| Baton strip | `Hide From {first}` / `Show To {first}` · while hidden: "Hidden from {first}'s owner page." · toasts "Hidden from {first}'s owner page." / "Shown on {first}'s owner page." |
| Person page | chip `Owner` beside the status · link row title "The owner page", state `Can read` / `Turned off` / `Expired` · visit row "Opened the owner page · {device} · {relative time}" |
| Overseer tool refusals (the model reads them; the activity list shows them) | "Nothing new since the last update: post one when a conversation finishes, a decision is agreed, or a coding session finishes or is merged." · "An update was posted {relative time}: at most one a day." · "This update repeats text from About this organization or your notes: "{matched words}". Updates are for the client: write it again in your own words." · "This update repeats private text (a conversation's goal or briefing, the operator's instructions, or a person's profile or contact): "{matched words}". Updates are for the client: write it again in your own words." ({matched words} is "a contact" for a contact detail, never the value) · "An update is at most 2,000 characters." · "This organization has no owner, so there is no page to post to." |
| The Overseer's send of the owner page link (§app.owner-page/send) | WhatsApp message: "{operator name} sent you your page for {org}." then the link · sent: "Sent {name} their owner page link on WhatsApp." · not sent: "Not sent to {name}: {why}." then, after a new link was made, "A new owner link was made but not delivered, and their old link no longer works: copy the new one from the People tab.", else "You can send it yourself from the People tab." · no answer: "It isn't known whether the message to {name} went. It won't be sent again: check {name}'s page under Sent on WhatsApp before sending another." · refused: "{name} isn't {org}'s owner. Nothing was sent." · "{org} has no owner, so there is no owner page to send. Nothing was sent." · card note when a new link will be made: "Their current link will stop working." · person page, Sent on WhatsApp: "Their owner page" |

## §design.copy-deck/session-share — Session share links (§app/session-share)

`{title}` is the share's public title, `{label}` a recipient's label, `{n}` a count, `{time}` a
relative time, `{date}` a short date ("Sep 29"), `{host}` a host's name. The share page names no
host, person or recipient.

**Share page (what a recipient reads)**

| Where | Copy |
|---|---|
| Head | `{title}` · "Shared {date} · read only"; a snapshot: "Shared {date} · up to {date, time} · read only"; Follow live: chip `Live` |
| Thread | `Show Earlier` (`Loading Earlier Messages`) · failed: "Couldn't load earlier messages. Try again." |
| No messages | "Nothing to read yet." · snapshot "This session had no messages when it was shared." · live "This session has no messages yet. New ones show up here as they're written." |
| Drawings | a caption over a source: "An interactive drawing, shown as its source." (html) · "Code" (code, untitled) · a broken or other kind: "A drawing couldn't be shown here." |
| Dead link | **This link is no longer active.** It was turned off, or the session isn't shared anymore. Ask the person who sent it for a new one. |
| Expired | **This link has expired.** Ask the person who sent it for a new one. |
| Unknown | **This link doesn't open a shared session.** Check that you copied the whole link, or ask the person who sent it for a new one. |
| Busy (429 on the first read) | **This link is being read a lot right now.** Nothing is wrong with it. Try again in a minute. |
| Offline | "Offline. We'll keep trying, and the page stays as it is." |
| A slice that starts partway | "Earlier messages aren't part of this share." (no count) |

**Share sheet**

| Where | Copy |
|---|---|
| Titles | "Share Session" · "Manage Share" · Preview: "As they see it", line "{title} · Read only. No visit is recorded." |
| Intro | "People you send a link to can read this conversation: your messages and the replies, with their drawings and images. Never tool steps, thinking, paths or costs." |
| Title field | "Title they see" · hint "The session's own title may say more than you mean to." |
| People | "People" · placeholder "A name only you see, like Ana" · `Add` · hint "Each person gets their own link, so you see who opened it and can delete one alone." · remove "Remove {label}" |
| Anyone | "Anyone with the link" · "One more link anyone can open. Its visits show the device type only." |
| Follow live | "Follow live" · off "Off: they see the conversation as it is now. You can update it to now later." · on "They see new messages as the session goes on, including ones you haven't read yet." · managing, off: "Off: turning it on shows them new messages as the session goes on." · on: "They see new messages as the session goes on." |
| Expiry | "Links expire after" · `1 day` / `7 days` / `30 days` / `90 days` |
| What goes out | "{n} messages will be shared, up to {date time}." (Follow live: ", and every one after."; "{n}+" when earlier pages exist; "1 message"; none: "No messages yet.") · `Preview Again` (title "Read the conversation again, as it is now.") · reading: "Reading the conversation…" |
| Images | eyebrow "{n} images" ("1 image") · "Images are shared as they are: nothing in them is hidden." · "Loading images · {n} of {total}" · "{n} of {total} images didn't load, so nothing can be shared until they do." ("…until it does.") · `Retry Images` |
| Blocked Create (its title) | "Give the share a title." · "Add a person, or turn on Anyone with the link." · "At most 20 links per share." · "Reading the conversation first." · "The conversation couldn't be read, so nothing can be shared yet." · "Loading the images first: every image is shown before anything is shared." · "An image didn't load. Retry it first: every image is shown before anything is shared." |
| Slice | the slice line "Messages {a}–{b} of {total}" · "Message {a} of {total}" · "From message {a} · follows live" · unsliced, in Manage: "The whole session." · `Change Slice` · a start no longer on the branch (Update to now): "The start of this share is no longer in the session." · an end on a live share (server refusal): "A share that follows live has no end. Turn Follow live off to end it." · a change raced by another: "This share changed meanwhile. Try again." |
| Stale preview (warn banner) | **The session changed. Preview it again.** Nothing was shared. We read it again: check it, then create the links. · confirming an update: **The session changed. Preview it again.** Nothing changed for them. We read it again: check it, then confirm. |
| Update and stop following | titles "Update to Now" · "Stop Following Live" · "Their pages will show the conversation as it is here, images included." · "Follow live stops here: their pages keep the conversation as it is here, images included." (with designs shared, each ends "…images and designs included.") · `Back to Share` · `Update to This` / `Stop Following Here` (`Saving…`) · failed: **Couldn't read the conversation.** Nothing changed. {reason} `Try Again` |
| Foot | `Cancel` · `Preview` · `Create Link` / `Create Links` (`Creating…`) · Preview: `Back to Sharing` / `Back to Share` · managing: `Stop Sharing` (armed `Stop Every Link?`), `Preview`, `Done` |
| New links | eyebrow "New link" / "{n} new links" · `Copy Link` (toast "Link copied.") · the `linkWarning` text with `Open Settings` |
| Managing | "Snapshot up to {date time}." · `Update to Now` (title "Their pages show the conversation as it is now.") · eyebrows "People", "Expiry" · `Copy Link` (title "Copy {label}'s link", the anyone row "Copy this link"; toast "Link copied.") · `Get New Link` (title "A new link for them. This one stops working.") · `Delete Link` (armed "Delete {label}'s Link?", the anyone row "Delete This Link?", with "The link stops working for good." under it while armed) · placeholder "Add a person, like Ben" · `Add Person` · `Add Anyone Link` · "{n} days from now" · `Extend` · "Every live link then expires {n} days from now." · `Save Title` |
| Stopped / gone | **Stopped {time}.** Every link is off. The session itself didn't change. · **The session file is gone.** Every link answers that it's no longer active. |
| Errors | **Couldn't read the conversation to preview it.** Nothing was shared. {reason} `Try Again` · **Couldn't create the links.** Nothing was shared. {reason} · **That didn't go through.** Nothing changed. {reason} · "Couldn't read the preview. {reason}" |

**Share page (`#/share/<session>`, the operator's)**

| Where | Copy |
|---|---|
| Page | title "Share Session" / changing a share "Change Slice" · `Back to Session` · failed read: "Couldn't read the conversation." `Read Messages Again` · a share not on this session: "This share isn't on this session anymore." |
| List | "Tap where the share starts, then where it ends." · rows `You` / `Reply`, chips `Start` / `End` / `Start and end`, "Image only.", `aria-label` "1 image" / "{n} images" · none: **No messages yet.** There's nothing to share until the session has a message. |
| Bar | the range: "Messages {a}–{b} of {total}" · "Message {a} of {total}" · "All {total} messages" · "No messages yet" · "From message {a} · follows live" · "All messages · follows live"; the ends: "From the first message · To the latest" / "From message {a} · To message {b}" · `Back` · `Preview` · `Next` · changing a share: `Save Slice` (`Saving…`) |
| Hints | "Starts with a reply." `Include the question?` · "Ends with your question." `Include the reply?` · picking an end turns Follow live off: "Follow live is off: a share with an end stays as it is at that message." |
| Review | "{range}. People you send a link to can read these messages and the replies, with their drawings and images. Never tool steps, thinking, paths or costs." (with designs shared: "…with their drawings and images, and the designs below. Never…") · changing a share: "{range}. Open pages start over with the new slice." · Follow live off: "Off: they see these messages as they are now. You can update it to now later." · Save blocked: "The conversation couldn't be read, so nothing can be saved yet." · `Create Link` / `Create Links` (`Creating…`) · `Done` |
| Stale and errors | **The session changed. Preview it again.** Nothing was shared. / Nothing changed. We read it again: check the slice, then go on. · **Couldn't create the links.** / **Couldn't save the slice.** Nothing was shared. / Nothing changed. {reason} |
| Changed meanwhile (Save Slice, 409 `share-changed`) | **This share changed meanwhile.** Nothing was changed. We read it again: save again to apply this slice. |
| Done | "{range}. Copy it again any time from Manage, in the session's Sharing tab." / "{range}. Copy them again any time from Manage, in the session's Sharing tab." · toast "Slice saved." |
| Old host | **This host needs an update to share part of a session.** Nothing was shared. Once it runs the current Sova, open this page again. |
| Head | Session head's icon link `aria-label` "Share session" |

**Recipient rows (sheet, Sharing section, Shares page)**

| Where | Copy |
|---|---|
| Presence chips | `Viewing now` (success) · `Open in a tab` (neutral) · `Expired` (warn) · `Turned off` (neutral) |
| Opened line | "Opened {n}× · last {time}" · "Not opened yet" · "Expires in {n} days" / "Expires tomorrow" / "Expires in {n} hours" / "Expires within the hour" / "Expired" |
| Visits | disclosure "Visits · {n}" · "Opened · {device} · {time} · {n} min" · "Link preview · {device} · {time}" · "Refused · {device} · {time}" · "More opens that day, not listed" · a bot "(automated)" |
| Mode line | "Snapshot up to {date time}" · "Follows live" · "Stopped {time}"; a sliced share shows its slice line instead of the first two |

**Session detail · Sharing, and #/shares**

| Where | Copy |
|---|---|
| Tab | "Sharing" · a count chip while someone is viewing; accessible name "Sharing, {n} viewing now" |
| Section | eyebrow "Sharing" · `All Shares` · none: "Not shared with anyone." · `Share Session` · `Manage` · an older host: "This host can't share sessions yet. It needs an update." · failed: "Couldn't read this session's shares. {reason}" |
| Overview card | eyebrow "Shares" · title "Shares" · chip `{n}` · "{n} session shares · {n} organization links · {n} preview links" (+ " · {n} tour links", "1 tour link", only when there are any; + " · {n} viewing now") · none: "No public links are open." · before the first read: "Reading shares…" |
| Page | title "Shares" · meta "{n} session shares · {n} organization links" (+ " · {n} tour links", "1 tour link", only when there are any; + " · {n} viewing now") · `Refresh Shares` |
| Cards | "Session shares" (row meta adds "session “{session title}”" when it differs) · "No session share has a live link." · disclosure "Ended · {n}" · "Organization links" (row "{hand-off title} · hand-off {n}" or "Owner page" · "{org} · {state} · Expires in {n} days") · "Tour links" (row: the tour's title, a link to its chat · "Edition checked {time} · Expires in {n} days" · the opened line; `Copy Link` titled "Copy the link to {title}"; `Delete Link` armed "Delete This Link?" with "The link stops working for good." under it; done "Link deleted.") |
| Actions | `Manage` · `Stop Sharing` (armed `Stop Every Link?`) · `Delete Link` (armed "Delete {person}'s Link?", with "{person}'s link stops working for good." under it while armed) |
| Empty and hosts | **No public links are open.** Share a session from its Sharing tab: Session details, then Sharing. · "{host} can't be reached, so its links aren't listed." · failed action: **That didn't go through.** Nothing was changed. {reason} |

## §design.copy-deck/session-share-lookbook — Lookbooks on a session share (§app.session-share/lookbook, §app.session-share/lookbook-view)

`{letter}` is a design's letter, `{style}` and `{layout}` its direction's names, `{n}` a count, `{time}`
a short date and time, `{title}` the share's public title. No cost, token count, status or Creative
Director copy appears on a share.

**Share page (what a recipient reads)**

| Where | Copy |
|---|---|
| Lookbook block | title "Lookbook · {n} designs" ("Lookbook · 1 design") · a tile: the letter, "{style} · {layout}" (the style alone with no layout), "{model name} · {n} versions" ("1 version"); `aria-label` "Open design {letter}" |
| Full-size view | `Back` · title "{letter}{version} · {style} · {layout}" (version 1 shows the letter alone; no direction: "Design {letter}{version}") with the model's name under it · `Previous design` / `Next design` (icon buttons) · Version picker "Version {n} · {month day, time}" (`aria-label` "Version") · `Desktop` / `Phone` · `Open in New Tab` |
| A design's own tab | the tab's title "{letter} · {title}" · one thin bar: design picker "{letter} · {style}" / "Design {letter}" (`aria-label` "Design") · the Version picker · `Desktop` / `Phone` · the model's name · `Close` · a design no longer shared: **This design isn't part of the share.** The conversation it came from is still here. `Open the Conversation` · before the first read: "Loading the design." · offline: "Offline. We'll keep trying, and the page stays as it is." · a dead link: the share page's dead pages (§design.copy-deck/session-share) |
| A frame | "Loading the page" · "This page couldn't be loaded." · "This page tried to leave its frame, so it was stopped." · inside the page, a script that doesn't parse (§chat.design-mode/prototype-frame): "A script in this design couldn't run, so parts of it may not respond." ("{n} scripts in this design couldn't run, …") |
| A still page | one quiet line: "Shown still: this browser can't run designs safely. They run in Chrome and Edge." |

**Share sheet and the share page's create form**

| Where | Copy |
|---|---|
| Designs | eyebrow "{n} designs · {m} versions" ("1 design", "1 version") · signed-in pictures, first: "Some pictures came from a signed-in page." · "Designs are shared as they are: every version shown here goes out." · several Lookbooks: "Lookbook {n}" over each · "Loading designs · {n} of {total}" · "{n} of {total} designs didn't load, so nothing can be shared until they do." ("…until it does.") · `Retry Designs` |
| Blocked Create (its title, after the images' lines) | "Loading the designs first: every design is shown before anything is shared." · "A design didn't load. Retry it first: every design is shown before anything is shared." |

## §design.copy-deck/worktree-cleanup — New session's worktrees line and retirement (§chat.transcript/empty-worktrees, §chat.worktrees/cleanup, §chat.worktrees/retirement)

`{path}` is a worktree folder (mono, `~` for the home folder), `{branch}` its branch (mono), `{n}`
and `{k}` counts, `{main}` the repository's main branch.

| Where | Copy |
|---|---|
| The line | "{total} worktrees" (1: "1 worktree") · with held ones: " · {held} held" · with some retired in the last 7 days: " · {retired} retired" · an install where automatic cleanup is off: " · automatic cleanup is off for this install" · "160 worktrees · 12 held" |
| Why it's off (§chat.worktrees/retirement) | "Automatic cleanup is off for this install, because it runs on an agent directory of its own." · "This is a test copy of Sova, so it retires nothing." · "Automatic cleanup is switched off for now." (the real install without `SOVA_RETIRE=on`) · "Automatic cleanup is turned off here (SOVA_RETIRE=off)." · "Sova couldn't tell which install this is, so it retires nothing." |
| Remove Worktree on a row (§chat.worktrees/pane) | `Remove Worktree` (destructive, outlined) · confirm "Remove {branch}?" · "The folder {path} and its branch go away. Its last commit stays, and Restore brings them back." · with the project's setting off: "The folder {path} goes away and its branch stays. Restore brings the folder back." · `Cancel` (focus) · `Remove Worktree` · done: "Removed {branch}." · refused anywhere else: "Remove is only for an install where automatic cleanup is off. Nothing was removed. {why}" · a reason from the rows below, ending "Nothing was removed." |
| Project card (§app.projects/home-cards) | "{retired} retired · {held} held", either left out at 0 |
| Coming back (§chat.worktrees/retirement) | the chat's line: "Your worktree was retired after {branch} landed. It's back at {path}, on {branch}, fresh from {target} at {sha}." · its branch kept: "Your worktree was retired after {branch} landed. It's back at {path}, on {branch} as it was at {sha}. It may be behind {target}." ("Its setup failed: {why}" after either when it did) · couldn't: "Your worktree was retired after {branch} landed, and it couldn't be brought back: {why} You're in the home folder." · a banner on the old chat (§app.shell/missing-folder-home): title "This session's worktree was retired", then "This session's worktree was retired after {branch} landed. Send a message to bring it back, fresh from {target}." · its branch kept: "This session's worktree was retired after {branch} landed. Send a message to bring it back on {branch} as it was. It may be behind {target}." · a folder still held after a stopped delete: the chat's line "Your worktree was retired after {branch} landed, but files stayed in {path}, so you're in the home folder for now.", its banner titled "This session's worktree is being cleaned up", then "This session's worktree was retired, but files stayed in {folder}, so this chat runs in your home folder, {home}, for now. Once Sova has proved those files safe to delete, a message brings the worktree back." · a session working elsewhere, a worker's start: "Worktrees: {path} is gone: its branch landed or the folder was removed. Open a new worktree with the worktree tool, and start the worker there." |
| The first pass (§chat.worktrees/retirement) | the Overseer's summary: "Sova retired finished worktrees for the first time. Every branch's last commit stays restorable from each project's Merge Queue tab." then a line per project "- {folder}: {n} retired · {n} held · {n} waiting · {n} have work · {n} the queue's own", parts at 0 left out |
| An old route (§chat.worktrees/cleanup) | "Sova retires finished worktrees on its own now. Nothing was removed." · while switched off: "Automatic cleanup is switched off for now. Nothing was removed." |
| Session tab, a tracked worktree whose folder is gone (§chat.worktrees/pane) | merged: status chip `Landed`, `title` "Its branch is in the main branch and its folder was cleaned up. This session still lists it.", then the row's `Landed · cleaned up` · not merged: status chip `Removed` (warn), `title` "The folder is gone and its branch has commits the main branch doesn't." · no record: `Removed` (warn), `title` "The folder and its branch are gone, and nothing records a merge." · no commits: `Removed` (neutral), `title` "The folder is gone. Its branch had no commits of its own." · a dropped one: its `Dropped` chip, then `Removed` · the count line: "{n} active · {n} merged · {n} removed · {n} dropped", nonzero parts only |
| Readiness reasons (§chat.worktrees/readiness) | folder gone: "Landed · cleaned up" · "Removed · not merged" · "Removed · no record of a merge" · "Removed · no commits" · a folder there that git can't read: "Git can't read this worktree" · only drafts left: "Code landed · {n} spec drafts not landed" (1: "1 spec draft") — the row's `title` words them as "{branch}: landed, cleaned up" / "{branch}: removed, not merged" |
| sova_archive, per worktree (§app.overseer/tools) | "worktree {path}: removed; branch {branch} deleted (nothing left, its last commit kept)" · "…; branch {branch} deleted (no commits of its own, its last commit kept)" · "…; branch {branch} kept" · "worktree {path}: already gone, dropped from git's list; …" · "worktree {path} ({branch}): kept, {reason}" with a reason from the row below, lower-cased first letter, no final period · "kept, it has work to land" · "kept, this is a test copy of Sova, and that worktree isn't in its own test data" · "kept, this is a test copy of Sova, and it can't tell that worktree is in its own test data" · "kept, a cleanup of this repository is already running" · "…: left, it belongs to session {id}" |
| Remove Anyway (§chat.worktrees/leftovers) | on the project page's Remove Worktree, action `Remove Anyway` (small, destructive) · listing title "Remove {path} anyway?" · body "{n} files and {k} nested repositories are deleted with it. Git can't bring them back." (singular forms, either part alone) · lists `Uncommitted · {n}`, `Ignored, not rebuildable · {n}`, `Nested repositories · {n}` (rows: the path, then "Worktree of {repo}: its uncommitted work goes, its commits stay there." or "Repository: deleted whole, its commits and uncommitted work with it."), `Rebuildable, also goes · {n}`, each its first 500 then "and {n} more" · buttons `Delete and Remove Worktree` (destructive; `Removing…`) and `Back` (focus starts there; Escape is Back) · done: toast and screen reader "Removed {path}." · refused: the row shows the new reason, and a toast · another caller (403): "Only the user removes a kept worktree anyway. Ask them to press Remove Anyway on the project page. Nothing was deleted."; a peer: "A kept worktree is removed anyway only on the page of the computer it is on. Nothing was deleted." · teardown's skipped step: "kept {checkout}: {reason}" |
| Reasons a tree is held (the server's) | "{n} spec drafts not proved landed" (1: "1 spec draft") · "Sova can't read what this branch has left." · "Locked." · "Another worktree is inside it: {path}." · "{n} uncommitted files: {first} and {n−1} more" (1: "1 uncommitted file: {first}") · "Holds what can't be rebuilt: {parts, joined by "; "}.", the parts "{n} uncommitted files: {first} and {n−1} more", "{n} ignored files: {g1}, {g2} and {k} more" (a group is a top-level file name, `.agent (sessions)`, `.agent (auth.json)`, `.agent (server state)` or "{folder}/ ({m} files)"), "{n} nested repositories: {p1}, {p2} and {k} more" and "{n} recordings found nowhere else: {first} and {k} more", singular forms for 1 · "A test chat couldn't be kept aside: {path}." · "Git couldn't read it: {git's line}." · "Git couldn't list its ignored files: {line}." · "Git couldn't read its submodules: {line}." · "Its files couldn't be read: {path}: {error}." · "A conformance run is using it." · "Its test copy has an active share link." · "A test copy is registered on a branch with no commits of its own." · "Its test copy couldn't be stopped: {why}" · "Chat {name} has its sandbox on." · "A process is running in it: {command} ({pid})." · "A live session under its .agent: {pid}." · "Its last commit couldn't be pinned." · "Git refused: {git's first line}" · "Git stopped part way ({git's first line}). {why} Still in it: {files}." · "Left behind: {why}", with a reason from the leftover proof ("{n} files git doesn't have: {first} and {n−1} more.", "Its branch {branch} still has something to land.", "Its queue entry is {state}.", "Chat {name} has its sandbox on.", "Chat {name} couldn't be read.", "Chat {name} is running.", "Chat {name} is open in a TUI.", "Chat {name} has workers.", "Chat {name} was active in the last 10 minutes.") · "Left behind: Another project shares this one's history, so Sova can't tell whose it is." · "Left behind: A stop cut its removal short." · "Git still lists it, but its folder has no working .git, and no removal of Sova's explains that, so nothing was touched. To keep it, run git worktree repair <path> from the main checkout; to drop it, delete the folder yourself." · "A stop cut its removal short, and it is locked now. Unlock it and the next pass finishes it." · "A stop cut its removal short, and its branch has moved since, so nothing more was done. Look at what is left in the folder, and delete it yourself if nothing there matters." · "A stop cut its removal short, and its last commit couldn't be pinned." · "A stop cut its removal short. {why} Still in it: {files}." · "{stopped} Its folder is gone, but git still lists it: {git's first line}" · "Left behind: its last commit couldn't be pinned." · "Left behind, and deleting it failed: {why}." · "It failed: {why}" · "It left git's list while its test copy stopped." · "Its test copy is still registered." · "Changed since the list, nothing was deleted: {current reason}" — `{name}` the session's title, else its short id |
| Reasons a tree only waits (the server's, the hover of "{n} more waiting until quiet") | "A chat's file couldn't be read." · "Chat {name} couldn't be read." · "Its folder couldn't be read." · "Its queue entry is {state}." · "Chat {name} is open in a TUI." · "Chat {name} is running." · "Chat {name} has workers." · "Chat {name} was active in the last 10 minutes." · "It was restored, so it waits 7 days." · "It has no commits yet and a chat used it this week." · "It's brand new." · "Its branch just moved." |

## §design.copy-deck/merge-queue — Merge queue (§app/merge-queue, §chat.composer/worktrees-control, §chat.worktrees/pane, §chat.merge-queue/thread)

`{branch}` is a branch (mono), `{sha}` a commit shortened to 7 characters (mono), `{n}` a count,
`{target}` the queue's target branch (mono), `{nth}` an ordinal ("2nd", "11th"), `{place}` the
project's name, else the repository's folder from home (§chat.worktrees/place).

| Where | Copy |
|---|---|
| Branch's place (§chat.worktrees/place) | modal and pane rows, queue card: "{place} · merges into {target}" (merged, landed: "{place} · merged into {target}"; dropped or target unknown: "{place}") · same-named projects: "Notes · work/notes" · a remote target: "{target}:{folder}" · unfolded: "Branch folder: {~/path}" · "Merges into: {target} of {~/main folder}" ("Merged into: …"; no main folder known: the target alone) · `Copy Folder` (title "Copies this branch's folder.", then the toast "Folder copied.") · a line naming a branch: "{branch} in {place}" |
| State chips (the modal, the pane, the queue view; one vocabulary) | `Ready to land` (success; was `Ready`) · `Not marked done` (neutral) · `Marked done · can't land yet` (warn; with its reason: "Marked done · can't land yet: 2 uncommitted files") · `Marked done · checking its docs` (info) · `Done` (success; unserved only) · `Uncommitted` · `No commits yet` · `Approved · waiting for a fix` · `Queued · {nth}` · `Checking` · `Conflict` · `Back with the chat` ("Back with the chat · try {n} of 3 · {reason}") · `Waiting for the merge thread` (info; a Can't tell whose failure the thread is still ruling on: "Can't tell whose failure: the merge thread is judging it; it asks you if it can't tell.", `Remove from Queue` only) · `Paused: you stopped the chat` · `Behaviour differs` · `Needs you` · `Can't tell whose failure` · `Out of tries` · `Drafts changed` · `Landing specs` · `Conflicts with {target}` · `In progress` · `Stale` · `No reading` · `Drafts to land` · `Landed` · `Landed · cleaned up` · `Merged` · `Removed` · `Dropped` (pane only) · no `Ready to merge`, `Waiting for your OK` or `Blocked` any more · a served `Not marked done` keeps Land and doesn't count in "{n} ready" · a marked branch never reads `In progress` or `Not marked done`; `Marked done · can't land yet` and `Marked done · checking its docs` keep Land and don't count in "{n} ready" · a marked, held row's line: what holds it as a sentence ("2 uncommitted files."), never "Not ready: …" · counts "{n} marked done, can't land yet" and "{n} checking its docs" ("checking their docs") · caution line (where the queue runs the tests; a Ready to land row too; "Caution:" in the warning tone): "Caution: Chat's last test run failed at {sha7}: 1 failing file." (the run named by the kind it is filed under: "test run", "typecheck", "build", "check run") · row lines: "Chat: marked done at {sha7}" / "Chat: not marked done" · "Not checked: {line}" · "Code: nothing uncommitted · {n} commits ahead · checks passed" · "Not ready: its chat hasn't marked it done" (one blocker; "Not ready: this chat's last test run at {sha7} failed" only where the chat's checks still hold) · mark's answer, the caution: "Caution: this chat's last test run failed at {sha7}: {what}. That doesn't hold it (the merge queue's checks run after Land), but if it is still true, take the mark back with the undone action and fix it first." · a marked, held branch's request: "You marked {branch} done at {sha7}, but it can't land yet: {what}. On {branch}, {fixes}. Your mark stands at {sha7}: don't mark it again for this commit. A fix that needs no commit (removing what is uncommitted) leaves it standing, and the branch reads Ready to land by itself; a fix that is a new commit of real work, or rewrites the commit, takes the mark back: mark it done again then. Until it reads Ready to land, don't tell the user it is ready; then the user lands it with Land (or by typing "land it" in this chat, which you record with the worktree tool's land action). Nothing has been landed or approved yet." · quiet note "Its chat has {n} open questions on other work" / "Its chat is working now" · Ready to land list heading `Not marked done` with its count · headline fact "{n} done" (success dot; session row symbol `check`) · in the queue view's Needs you, in full: "Behaviour differs · waiting for you", "Needs you · {branch}" ("can't be settled without you" after a chat's Can't), "Can't tell whose failure · waiting for you" (with the why and "Land Anyway lands the commit it tested; Try Again checks it afresh."), "Out of tries" ("Tried 3 times: {reason}", "Failed the same way twice: {reason}"), "A fix needs your OK", "Drafts changed since you approved" · a decision's held note: "Not sent yet: your answer goes with it" · `Answer in Chat` · `Try Again` |
| Under a state | queued: "starts in ~{n} min · takes ~{n} min" · checking: the current check's label · real new commits past the approval: "{n} newer commit not included" (more: "{n} newer commits not included"), never for a catch-up merge · landed: "{sha}" then the note |
| Composer control | first that holds: "1 needs you" / "{n} need you" · "1 needs a fix" / "{n} need a fix" · "{n} waiting for the merge thread" (no dot) · "{n} ready" · "1 checking" · "{n} queued" · "{n} worktrees" · narrow: the number alone · accessible name: "Worktrees: 2 ready · 1 queued" |
| Worktrees modal | title `Worktrees` · subtitle "{chat title} · 2 ready · 1 queued · 1 landed" · paused: "{place}'s queue is paused: {why}. Land still takes your approval; it's checked once the queue resumes." · row actions: `Land` (compact, its `▾` a narrow tab beside it; asks once, in place of the row's actions: "Land {branch}?" then "{n} commits go to {place}'s merge queue; {target} moves once checks pass." ("1 commit goes", "Its commits go"; by request or push: "a pull request opens on GitHub once checks pass.", "a merge request opens on GitLab once checks pass.", "the branch is pushed once checks pass.") with `Not Yet` / `Land {n} Commits` (`Land 1 Commit`, `Land Branch`); a row with a caution repeats it under the line, "Caution: Chat's last test run failed at {sha7}: 1 failing file."; a Drafts to land row: "{n} spec drafts go" ("1 spec draft goes") with `Not Yet` / `Land {n} Drafts` (`Land 1 Draft`), and no `Land Without Its Specs…`; the same on the pane's rows; on the Merge Queue tab "{n} commits go to the merge queue; …") · `▾` menu: `Land Without Review`, `Land Without Its Specs…`, which asks "Its spec drafts stay drafts in this worktree. Only the code lands." with `Land Without Specs` / `Cancel`, then, after a separator, `Discard Branch…` (its words: the Discard Branch… row; on every such row, a Drafts to land row included, and on the Merge Queue tab's Ready to land rows) · `Cancel` · `Accept` · `Answer in Chat` · `Land Anyway` / `Try Again` · `See Why` · row head: {chat title} (the link) then {branch} (small mono) then `archived` when the chat is archived, the place line under it · Back with the chat: "Your Land stands: it goes back in line by itself once its chat's fix is checked."; when its fix isn't Ready to land, "Not back in line yet: {why}." ({why}: "this chat's last test run at {sha} failed: …", "conflicts with master: {n} files", "{n} open questions", "working now", "temporary commit: …", "its spec drafts don't fit", "its chat hasn't said the work is finished", "{n} uncommitted files in its folder: commit or remove them first") · `Remove from Queue` (no confirm; title "Takes it off the queue. Its branch, folder, commits and drafts stay.", then "Removed {branch} from the merge queue."; the entry's reason "removed by you") · live rows: "{n} commits · +{added} −{removed} · {when}" ({when} when the branch last changed: "2h ago", "yesterday", "3d ago", "Nov 2" after a week; the full date and time as its hover; landed, merged and removed rows have none) · Uncommitted: "{n} files not committed" · sent back for its spec drafts, the queue's reason: "your spec drafts don't fit, so nothing was made official: {what}. Your chat is fixing them in its drafts (no commit needed); it goes back in line by itself." · "Commit it in its chat, then Land." (where the queue doesn't serve: "Commit it in its chat.") · Can't tell whose failure: the queue's why, else "A check failed on the merge and on {target} alone, so nobody is blamed.", then each check "{check}: {why}" (else "{check}: fails with this branch and on {target} alone, naming no tests") with `Log` · invalid definition: "This project's .sova/project.json doesn't parse: {path}: {message}. Fix it on the target, or land a branch that fixes it; nothing else lands until it parses." · Landed: "as {sha}" · "· not pushed" · notes "Merge thread: …", "You: …", "Flaky: …" · live rows: `Review Changes` (here and on the pane's rows, title "The branch against the branch it lands on, its uncommitted files included and marked, or, once merged, what its merge brought in. Nothing is changed.") · foot (no Close: the header's ✕): "Land queues a branch; it lands as the commit that was tested." (served repositories only) · `View Merge Queue` (branches in several projects: one `View {project}'s Merge Queue` per project) |
| Discard Branch… (§app.merge-queue/discard-branch), the Land `▾` menu's last item | item `Discard Branch…` · line "Deletes the branch and its folder, and archives its chat." ("… and archives its chats."; by what the dry run found: "Deletes the branch and its folder.", also until it answers, "Deletes the branch and archives its chat.", "Deletes the branch.") · disabled, its line the reason: "Its chat is working." · "Its chat is open in a terminal." · "A chat in its folder is open in a terminal." · "A worker is running in its folder." · "A process is running in its folder: {command} ({pid})." · "It's in the merge queue." · "That's the main checkout." · "That's the branch it lands into." · "Its branch is checked out in another folder too: {path}." · "Its branch moved since you looked: look again." · "There's no such branch any more." · "The branch it lands into couldn't be read." · "A chat's file couldn't be read, so Sova can't tell whether one works in its folder." · confirm "Discard {branch}?", the parts "{n} commits not on {target}" ("1 commit not on {target}") · "{n} uncommitted files" · "{n} ignored files" · "{n} nested repositories" · "Rebuildable files: {a}, {b}, {c}, and {n} more" · "{n} spec drafts" · "Its folder, {path}" · "Its chat, {title}, archived" · "A chat in its folder, {title}, archived" · "This chat, archived", then Remove Anyway's listing (§design.copy-deck/worktree-cleanup), "Its chat works in another folder, so it stays.", and "No backup is kept: its {n} commits not on {target} can't be brought back." ("its commit not on {target} can't be brought back."; none: "Every commit is already on {target}. No backup is kept.") · checking: "Checking what goes…" · buttons `Cancel` (focus starts there; Escape is Cancel) · `Discard Branch` (destructive) · files changed: "Its files changed since you looked. Nothing was deleted. This is what goes now." · a chat newly in its folder: "A chat started working in its folder since you looked. Nothing was deleted. This is what goes now." (the route's own answers end "Look again." in its place) · a cleanup running: "A cleanup of this repository is running: try again in a moment." · done, toast and screen reader: "Discarded {branch}. Its chat is archived." ("Its {n} chats are archived."; no chat: "Discarded {branch}.") · stopped part way, on the row and in a toast: "Discard of {branch} stopped. {done}. {stayed} stayed: {why}." ({done}: "Removed its folder", "deleted the branch", "archived its chat" / "archived {n} chats"; nothing: "Nothing was discarded.") · another caller (403): "Only the user discards a branch. Ask them to press Discard Branch… in the Land menu. Nothing was deleted."; a peer: "A branch is discarded only on the page of the computer it is on. Nothing was deleted." |
| Queue view | tab `Merge Queue` · state chip `Idle` · `Running` · `Paused` · `Not set up` · `Definition invalid` · `Pause Queue` · `Resume Queue` · `Open Merge Thread` (in the Merge thread card only, never the head) · while a review runs "Review running · {branch} · Open" ("Review running · {branch} (attempt {n}) · Open") · `Checking now` (nothing checking: "Nothing being checked", then what happens next) · `Waiting · {n} · the last one done in ~{t}` (`Waiting · {n}` with no estimate; opens and closes, closed each time the Merge Queue tab is opened and on Refresh Project; with none, the plain line `Waiting · 0`, no toggle) · status tabs `Ready to land · {n}` · `Needs you · {n}` (the count in the warn colour while above 0) · `With its chat · {n}` · `Waiting on GitHub · {n}` (`Waiting on GitLab · {n}`, `Waiting on the host · {n}`; host projects only) · `Landed` (no count) · `Dry runs` (no count; the Dry runs row) · `Queue chats · {n}` · an empty tab says in one line the live fact, then what shows there: "{fact} {what shows there}", the fact "The queue is idle." · "1 being checked." · "1 being checked, {n} waiting." · "{n} waiting." · "The queue is paused." · "The queue is paused with {n} waiting."; what shows there, by tab: Ready to land "A finished branch shows here until you land it." · Needs you "A branch shows here when it needs your decision." · With its chat "A branch shows here while its chat fixes what the queue sent back." · Waiting on the host "A branch shows here while its request waits on {GitHub|GitLab|the host}." · Landed "Each landing shows here." · Queue chats "Each chat the queue starts shows here." · `With its chat` (rows: the card's state, "Back with the chat · try {n} of 3 · {reason}", "Approved · waiting for a fix" or "Paused: you stopped the chat", then "Your Land stands: it goes back in line by itself once its chat's fix is checked."; `See Why` · `Remove from Queue`) · Needs you, a test check broken on the target: chip `Broken on {target}`, "{check} is broken on {target}: no test ran ({first line})", "Every branch skips it until it's fixed, and lands without it.", `Fix in New Chat`, `View the Log` · run page: that line as a banner, "Skipped for this branch; it doesn't block. Every branch skips it until it's fixed on {target}." with `Fix in New Chat`; its steps' "{check} is broken on {target}: skipped for this branch" · its notification: "The merge queue needs you · {project}", "{line}. Branches skip it until it's fixed: start a chat to fix it." · `Remove from Queue` (all) · Drafts changed: `Land` · `View Checks` · strip `{target}` {sha} and `Pushed to origin` {sha} with `Pushed` · `Not pushed` · `No remote`, then one sentence: the queue's why ("Push held: private names not set up yet."), "Not pushed yet: goes out with the next landing." when the target is ahead with no why, else "After every landing." · "Red on {target} alone: {check}" · `Pause` · `Resume` · paused: "Paused: {why}" · "master moved outside the queue" · "The main checkout has uncommitted changes" · invalid definition: banner "This project's .sova/project.json doesn't parse." with "{path}: {message}. Fix it on {target}, or land a branch that fixes it; nothing else lands until it parses." · "One branch at a time, in order" · every row: top line {chat title} (the link) then {branch} (small mono) then `archived` when the chat is archived, or "No chat found for this worktree" then {branch}; no folder and no "Chat" label; second line the state chip, {sha} and "{n} commits ahead · +{a} −{d}" · Ready to land rows: "{n} commits ahead · +{a} −{d} · {when}" (as the Worktrees rows' {when}), and the chip is the chat's own readiness reading (`Ready to land` · `Marked done · can't land yet` · `Marked done · checking its docs` · `Ready to merge` · `Waiting for your OK` · `Landing specs` · `In progress` · `Conflicts with {target}` · `Blocked` · `Stale` · `Drafts to land`, its reason as the hover; a row with only drafts left: "{n} spec drafts" in place of "{n} commits ahead · +{a} −{d}"), `No chat` (neutral; hover "No chat works on this branch: nothing reads it as finished or not.") or `No reading` (neutral; hover "Sova has no reading of this branch from its chat.", "… (archived)." for an archived one) · the date's hover "{Mon} {d}, {yyyy}, {time}", read to a screen reader as "last commit {Mon} {d}, {yyyy}, {time}" (the Worktrees rows' too) · `Review Changes` (title on a Ready row "The branch as it is now against the branch it lands on, its uncommitted files marked. Nothing is changed.", on the others "The commit that was approved against the branch it lands on, or, once landed, what its landing brought in. Nothing is changed.") · Waiting's chip "In line · {n}" · Landed's chip `Landed` |
| Queue view: settings and the host | head: `Queue Settings` · summary "{n} checks · review on, {model} · pushes to origin" ("The test command", "No checks"; "review off"; "doesn't push", "no remote"; "opens pull requests on GitHub", "opens merge requests on GitLab", "pushes the branch") · tab `Waiting on GitHub · {n}` (`Waiting on GitLab · {n}`, `Waiting on the host · {n}`) · "Local main is {n} commits behind." with `Update Local Main` (held with its reason) · Landed: a host merge's chip `Merged on GitHub` / `Merged on GitLab` (in place of `Landed`) then "as {sha} · {time}", never pushed or not pushed · "Pushed {branch} at {sha}" |
| Settings → Merge Queue (§app.merge-queue/settings) | tab `Merge Queue` · head "Queue settings" with "From {target} at {sha}" · differs: "The project folder's .sova/project.json has an edit not committed yet." · groups `Landing` · `Checks` ("{n} always, {m} when the merge thread picks them") · `Before the checks` · `Review` · `Merge thread` · `Request` · `Where it checks` · tags `Project file` · `This computer` · `Set by Sova` · rows `How it lands` · `Lands into` · `Push after each landing` · `Private names` ("Set up · {n} names" · "Not set up") · `Review each landing` · `Instructions` with `Open Folder` · `Model` with `Change` ("Same as new chats ({model} · {effort} today)") · `Time limit` ("20 min, tried twice, then the queue pauses") · `Fresh chat` ("One endless thread with memory (UniiChat). A new one only when it's gone, open in a terminal, keeps refusing messages or past half of its context, or when you press Start Fresh.") · `Merge copy` · waiting: "Saves when the current branch finishes" (while a release is open: "Saves once {release} is published or cancelled") with `Cancel` · blocked: "Commit or discard the edit in the project folder first" · saved: "Saved to {target} as {sha}; pushed with the next landing." · request projects: confirm "Save these changes to .sova/project.json in a PR into {target}?" / "in an MR into {target}" / "on a branch pushed to origin", "It applies once it's merged into {target}.", `Open a PR` / `Open an MR` / `Push a Branch`; after: "Opened PR #{n} for the settings change. It applies once it's merged into {target}." with `Open PR` (GitLab "MR !{n}", `Open MR`), "Pushed the settings change as {branch}. It applies once it's merged into {target}." · failed: "Couldn't save the queue settings." / "{reason}. Nothing changed on {target}." · a waiting save that failed: "The waiting save couldn't be applied." with `Cancel Save` · merge thread playbook: "The merge thread reads the project folder's copy, which differs from {target}." · held close: "Your Merge Queue changes aren't saved." / "Save them on their tab, or discard them and close." with `Keep Editing` / `Discard and Close` · switching project: "Your changes to {project}'s queue settings aren't saved." / "Save them first, or discard them and switch to {other}." with `Keep Editing` / `Discard and Switch` |
| Delete branches when cleaning up (§app.merge-queue/settings, §chat.worktrees/retirement) | row `Delete branches when cleaning up`, tag `Project file`, `On` / `Off` · off: "Automatic cleanup removes a landed branch's folder and keeps the branch." · on: "Automatic cleanup removes a landed branch's folder, then the branch. Its last commit stays restorable." · change list "Delete branches when cleaning up: on" ("…: off") · commit title part "delete branches on" ("delete branches off") · confirm adds "It applies from the next cleanup." |
| How it lands (§app.merge-queue/strategies) | choices `Merge locally` · `Pull request on GitHub` · `Merge request on GitLab` · `Push branch only`, each with a one-line hint · in effect "{way} · this computer, overrides project: {way}" · "{way} · project file" · "{way} · Sova's default" · `Clear Override` · "Suggested from origin: {why}" (only while it differs) · where: `This computer only` / `Project file`, then `Save on This Computer` / `Save to Project File` · sign-in: the host tool's words, else "Sign in to GitHub on this computer first (gh auth login)." / "Sign in to GitLab on this computer first (glab auth login)." |
| Folder viewer (§app/folder-viewer) | group labels from the caller ("Sova's method", "This project's") with a caption "{folder} at {sha}" or "Shipped with Sova" · a failed read, a toast: Couldn't open that file. `{reason}` · `Close` · the opener toggles `Open Folder` / `Close Folder` |
| Reading window (§app/markdown-viewer) | binary: "Not a text file, so it isn't shown." · too large: "Too large to show here." · cut: "The file is longer; this is its start." · `Source` on markdown only · `Copy`, then "Copied markdown." or, for anything else, "Copied the file." · `Close` |
| Branch summary (§app.merge-queue/branch-summary), under the facts line on the queue view's and the Worktrees rows | up to 5 bullets in plain words, no file names or commit ids · writing: "Summarizing…" · an earlier commit's bullets: "From an earlier commit" · failed: "Couldn't summarize this branch" with `Try Again` (busy while its request is out, then "Summarizing…" at once until the new summary or the failure is back; also in the Sessions tab's popover) · Settings → Summaries: "This model also writes the merge queue's branch summaries." · no label of its own anywhere: its spend is recorded under the purpose `git-branch-summary` |
| Check tags | `Required` · `Triggered` · `Added by merge thread` (its reason after) · skipped checks say why (e.g. "no change to its paths") · reused passes (§app.merge-queue/checks): "Passed · 412 ran, 568 already passed on identical code (28 re-checked)" · "Skipped · already passed on identical code at 14:02 (feat/x's chat)" (a check with nothing left to run) · a sampled file that failed: a reused pass didn't hold, with the run it came from |
| Run page | `View Logs` · `Open Merge Thread` · `Back to Queue` (the name of the back arrow before the page's path "Merge queue › {branch}", never a button's words) · reviewer links as on the queue rows (§design.copy-deck/merge-queue-chats) · "Nothing has merged from this run. {target} moves only once every check passes." · "{branch} broke {check}. It didn't land; {target} didn't move." · "Passed. {target} moved to exactly the tested commit." · head chip "Can't tell whose failure · waiting for you" and banner "Can't tell whose failure. Nothing landed; {target} didn't move." then the why and "Nobody is blamed. Land Anyway lands the commit it tested; Try Again checks it afresh." · "Whose failure is it?" · "Checks and why" · tags `Required` · `Triggered` · `Added by merge thread` · a project with `"none"`: "No checks declared" · a run whose entry waits for you: a block headed "Waiting for you" with the decision's chip, then the Needs you row's words (question, " · can't be settled without you", "Choices: …", "The merge queue's note to the chat isn't sent yet: it goes with your answer.", the sides "{target}" · "This branch" · "Merge thread proposes", its answers, `Answer in Chat`, `Remove from Queue`) · a resolution that failed a check: "The merge thread's resolution failed a check." then the why, "The branch isn't blamed." and where its entry stands now: "It waits for your answer below." (only where the block shows on that page) · on an older run "It waits for your answer at its newest run." with the link `Open Its Newest Run` · "Now {stands}." ({stands} as below: "Now 2nd in line.", "Now waiting for a fix: {why}.") · "It was taken off the queue since." · nothing when the queue no longer lists it (never "It comes back to you") |
| Answering a waiting decision (the landing bar, the Needs you row, the run page, the Ready to land row's and the Worktrees window's Land; §app.merge-queue/landing-bar-detail) | the bar's Needs you title is the decision's own label: `Behaviour differs` · `Needs you` · `Can't tell whose failure` · `Out of tries` · `A fix needs your OK` · `Drafts changed` · `Private names and secrets` (never "Waiting for you"; a state from before decisions keeps its state words) · the bar's one confirmation, in the card, a title, a line, the answer's own word and `Not Yet`: Land "Land {branch} at {sha}?" with "It goes in line once nothing blocks it; {target} moves once checks pass." ({sha} the fix's commit when a fix was answered; Drafts changed: "Its spec drafts are approved as they are now. It goes in line once nothing blocks it."; Out of tries: "Land {branch} again?" with "A new Land at its newest commit, with new tries. It goes in line once nothing blocks it.") · Land Anyway "Land {branch} anyway at {sha}?" with "A check failed on {target} alone too, so nobody is blamed. {target} moves once the landing's checks pass." · Try Again "Check {branch} again at {sha}?" with "It goes to the front of the line and every check runs afresh. No try is counted." · Accept "Accept the resolution for {branch}?" with "The merge thread's resolution goes in with it, and it goes to the front of the line." · Allow "Allow the names found in {branch}?" with "They're marked fine for this project, and the push goes on." · Send Back "Send {branch} back to its chat?" with "Its chat removes the names. Nothing is pushed meanwhile." · Ask the Merge Thread "Ask the merge thread about {branch}?" with "The merge thread gets the places the names were found. Nothing is pushed meanwhile." · buttons' names "Land {branch}" · "Land {branch} anyway" · "Try {branch} again" · "Accept the resolution for {branch}" · "Allow the names found in {branch}" · "Send {branch} back to its chat" · "Ask the merge thread about {branch}" · "Remove {branch} from the merge queue" · done (the bar's line in the card; elsewhere a toast), read from the entry the queue answered with: Land "Queued {branch} · {stands}." when it is in line, else "Approved {branch} · {stands}." ("Queued feat/x · 2nd in line.", "Approved feat/x · waiting for a fix: {why}."; a Land with options adds them after the branch, " without review") · "Accepted the resolution for {branch} · {stands}." · "Landing {branch} anyway · {stands}." · "Checking {branch} again · {stands}." ("Checking {branch} again now." while it checks) · with no entry back, the lead alone ("Queued {branch}.") · {stands}: "next in line" · "{nth} in line" · "in line" (no place given) · "checking now" · "landed" · "waiting for a fix: {why}" · "its dry run runs first" · "back with its chat" · else the state's words · "Removed {branch} from the merge queue." · Allow "Marked fine for this project. The push goes on." · Send Back "Sent back: its chat removes them." · Ask the Merge Thread "The merge thread has the places. Open it to see the names." · refused: the queue's own words, word for word, in the card or under the row |
| Dry runs (§app.project-setup/trial, §app.merge-queue/dry-runs) | the word is always "dry run" ("Dry run" at a line's start), never "trial", on every screen and in every text to a chat · {why}: "adds the merge check {label}" · "changes the merge check {label}" · "removes the merge check {label}" · "changes the release check {label}" · "changes the release step {label}" · "changes the release playbook" · "changes the merge settings" · "changes the deploy target {name}" · "changes the service {name} a merge check needs"; several: the first, then " and {n} more" · chips `Needs a dry run` · `Approved · dry run first` · `Dry run waiting` · `Dry run running` · `Dry run passed` · `Dry run failed` · `Dry run stopped` · `Dry run couldn't run` · lines "Needs a dry run: {why}" · "Approved · dry run first · {nth}" with "Your Land stands: it lands by itself once its dry run passes." · "Dry run waiting · starts after {what holds the copy}" ({what holds the copy}: "the landing of {branch}" · "the dry run of {branch}" · "release {tag}") · "Dry run running · check {N} of {M}: {why}" · "Dry run passed at {sha}" · failed: the failure line (the Fix row) · "Dry run stopped by you" ("by {chat}", "by a Sova restart", "by a newer dry run"; nothing recorded who: "Dry run stopped"), then "Run it again." · an older commit's, a note only: "Dry run {passed|failed|stopped|couldn't run} at {sha}, an older commit." · "Dry run couldn't run: {why}. That's the machine, not this branch: run it again." · beside each: "A dry run checks the merge checks this branch adds or changes before they judge every branch after it." and the link `What's a dry run?` · buttons `Run Dry Run` · `Run Dry Run Again` · `Stop Dry Run` · toasts "Started a dry run of {branch} at {sha}." · "Stopped the dry run of {branch}." (on a waiting one too: it cancels it) · the copy busy, Run Dry Run is never refused or disabled: toast "Dry run of {branch} waiting · starts after {what holds the copy}." · a chat's `merge.try` of a branch waits its turn the same way; one naming a commit alone is refused as busy (its tool's answer, never on screen): "a landing or a dry run is using the merge copy now: try again when it ends (name the branch to have it wait its turn)" · `merge.try` naming nothing from a chat with several worktrees: "name the branch to dry-run: this chat has {n} worktrees" · Checking now: chip `Dry run`, "{branch} at {sha} · started by {who}" ({who}: "you", "your Land", the chat's title), "Needed: {why}", "Runs this branch's new or changed checks on its own commit. Nothing lands from a dry run; landings wait until it ends.", "Runs {n} of {m} checks: the ones this branch adds or changes." ("Runs the setup steps only: it changes no check.") · Waiting: "Waiting · {n} · they start once the dry run ends"; a waiting dry run's row there: chip `Dry run waiting`, its line, {chat title} then {branch}, `Stop Dry Run` · empty-tab facts "1 dry run running." · "1 dry run running, {n} waiting." · tab `Dry runs` (no count), rows {chat title} then {branch}, the chip, {sha}, "started by {who}", "{when} · took {t}", "Needed: {why}", `View Checks` (`Stop Dry Run` on the running one); empty: "{fact} Each dry run shows here." · checks not run: `Not run (unchanged)` · run page: path "Merge queue › {branch} · Dry run", head chip `Dry run`, "{branch} at {sha}, on its own (not merged with {target})", "Nothing lands from a dry run.", checks legend "Runs the checks this branch adds or changes; the rest show Not run (unchanged).", "Dry run passed. {branch} at {sha} can land." ("… lands now: your Land stands."), "Dry run stopped {by who}. Nothing failed." with "Run it again: the branch needs a new dry run before it lands.", "Dry run couldn't run: {why}." with "That's the machine, not this branch: run it again. Nothing was blamed.", whose failure "Fails on {target} too: not this branch's" · "This branch's change breaks it" · landing bar: "Dry run · {branch}", sub line "check {N} of {M} · ~{n} min left", detail "Needed: {why}", "Started by {who}", "Nothing lands from a dry run." · a Land's dry run failing on {target} too, held: chip `Dry run failed · waiting for you` (the Needs you row and the bar), its failure said once · Land's confirm on a setup branch: "A dry run of {sha} runs first: {why}. Once it passes, it lands by itself." · wake notes to the chat: "The dry run of {branch} at {sha} passed" · "… failed: {check} · {whose}" · "… was stopped by {who}: nothing failed" · "… couldn't run: {why}: the machine, not this branch", then one line per check ("- {check}: {result}, {time} · merge.logs {…}"; a step the stop or a restart cut off: "stopped", never "failed") · a pass a Land waits on: "The user's Land stands: {branch} at {sha} lands now by itself; nothing to do. Never ask them to land it." · a pass with no Land: "Land is offered on this branch at this exact commit; a new commit needs a new dry run." · no Land waiting, last: "This is a note, not a request: there is nothing to answer with merge.respond. Tell your user what it found and end your turn; change nothing for it unless they ask." · a waiting dry run that won't start, to the chat that asked for it: "The dry run of {branch} at {sha} that waited for the merge copy won't start: {why}. Nothing ran and nothing failed." ({why}: "the branch is gone" · "the branch moved to {sha}, a commit that doesn't follow it" · "the branch moved on to {sha}, which needs no dry run" · the start error · "the user stopped it before it started" · "taken by your Land, which runs it at its turn in line" · "superseded by your Land of {sha}, which runs its own dry run") · stopped, to the chat: "The dry run of {branch} at {sha} was stopped by you: nothing failed. It needs a new dry run before it lands." |
| What's a dry run? (§app.merge-queue/dry-run-explainer) | title "What's a dry run?" · "A dry run runs the merge checks a branch adds or changes on its exact commit, in the merge copy. Nothing lands from it and nothing is saved." · heading "Why not just run the tests?" "A landing is checked with {target}'s checks, never the branch's own, so a branch can't weaken the checks that judge it. That means a new or changed check never runs while its own branch lands. The dry run proves it works before it judges every branch after it. Running the tests checks the code; a dry run checks the checks." · heading "Which branches need one" "Only branches that change the project's pipeline settings: its merge checks, release checks or playbook, deploy targets, or a service a merge check needs. Each new commit needs a new one." · heading "What it costs" "Only the new or changed checks and the setup steps run, so it's usually short. It uses the one merge copy, so landings wait while it runs. Land runs it first, then lands by itself." · link `Dry runs in the docs` · `Close` |
| Fix (§app.merge-queue/fix) | the failure line: "{check} fails at {sha}: {n} failing tests ({test}, {test}, {test} +{n} more)" (nothing named: "{check} fails at {sha}: {first line it printed}"), then whose: "This branch's change breaks it." · "Fails on {target} too: not this branch's." · "Can't tell whose failure: it fails on {target} alone too." · buttons `Fix` (in Land's place, always the button) · `▾` menu `Fix in New Chat` first, then the replaced actions (`Run Dry Run Again`, `Land`) · a dry run failing on {target} too (or can't tell whose): `Fix` with `Run Dry Run Again` beside it, and in the `▾` menu `Fix in New Chat`, `Land`, `Land Anyway` · Fix in New Chat's menu line "Starts a chat with the failure, on a new branch from {target}." ("… on this branch.") · refused (on hover, and a line under the row on press): "{chat} is working: wait for its turn to end, then press Fix." · "{chat} is open in a terminal: Fix can't send to it from here." · "No chat works on this branch: use Fix in New Chat." · toasts "Sent the failure to {chat}." · "Started a chat to fix {check} on {branch}." ("… on a new branch from {target}.") · the seeded message: "{A dry run|The landing} of {branch} at {sha} failed {check}." then the failing tests and their errors, "Logs: {run page} · merge.logs {run: "{run}"}" with each log's "- {label}: {path}" and its tail, "Whose: {whose}", "It holds up: {branches}", and last "Explain what's wrong and propose how to fix it, then stop and wait for my guidance. Don't change any files before I answer." then "Until I answer, that holds over anything else this chat is told: no edits, no commits and no merges, not even of the target." (Fix and Fix in New Chat alike) · Broken on {target} row and banner: `Fix in New Chat` |
| Not served (§app.merge-queue/served) | Merge Queue tab of a listed project with no merge setup: chip `Not set up` · banner "No merge queue settings are set up for this project" then "Until they are, its chats merge branches into {target} themselves when you ask." then "Every branch you approve is merged onto {target} in a separate copy and checked there; {target} then moves to exactly that commit." and "Once it is set up, branches land here only through the queue." · `Set Up with a Chat` (the same words and button in Settings → Merge Queue) · a worktree row in a repository the queue doesn't serve (not registered, not set up, or switched off): chip `Ready to merge` with its readiness reason, and no line saying how to land or merge it · refusal: "not a project the merge queue serves: merge it into main from the chat" · Merge Queue tab: `Ready to land`, rows "{n} commits ahead · +{a} −{d}" |

| Queue card in the chat (§chat.merge-queue/chat-card) | pill as the state chips (`Approved · waiting for a fix`, `Approved · dry run first`, `Queued · {nth}`, `Checking`, `Conflict`, `Back with the chat`, `Waiting for the merge thread`, `Paused: you stopped the chat`, `Behaviour differs`, `Needs you`, `Can't tell whose failure`, `Out of tries`, `Drafts changed`, `Landed`, `Cancelled`, `Removed`) · Back with the chat: "try {n} of 3 · {reason}"; after a blocking review "try {n} of 3 · Review found {k} issues" ("Review found 1 issue"), which jumps to the review card (title "Go to the review's card, with every finding"; in another chat, a link to it), with no reason line under it and no `Review` failing check · "That card isn't in the transcript on screen." when the jump finds none · the chat's answer ("Fixed: commit {sha}", "Fixed: drafts", "Can't: …"), "Fix checked · back in line", `Remove from Queue` only · Waiting for the merge thread: the chat's answer, `Remove from Queue` only · a decision: the question, its choices (each fills the message box), "Not sent yet: your answer goes with it" under the held note, and `Remove from Queue` · Out of tries: `Land` · Drafts changed: `Land` · Landed: "Fixes that landed with your Land:" · Removed: pill `Removed`, reason "removed by you" · "starts in ~{n} min · takes ~{n} min" · failing checks "{check} · {n} failed" with `Log` · "Merge thread: …" · "Flaky: …" · "Review: …" (on Landed: "Review: {summary}", folded, opening to one row per note as on the review card) · "Conflict resolved: …" · `See Why` · `Remove from Queue` · "{branch} into {target} {sha}" · "{n} commits · +{a} −{d} · {time}" · "Checking · {i} of {n} steps" · folded copy "{branch} · {state} · earlier copy" · "Note: …" · "Push held: {why}." or "Not pushed: {why}." or "Not pushed: this project doesn't push from the queue." · "1 newer commit not included" with `Land Again` (real new commits only) · Cancelled: "Nothing to land: everything on this branch is already on {target}." · `Review Changes` · `View Merge Queue` · `Accept` · `Land Anyway` / `Try Again` · Can't tell whose failure: the why, then "Nobody is blamed: Land Anyway lands the commit it tested, Try Again checks it afresh." and the checks with `Log` · the queue's requests in the transcript: one folded row "Merge queue · {branch} in {place} · {n} requests"; an older `[merge-queue]` turn: author "Merge queue", Timeline "From the merge queue" |
| Review card in the chat (§chat.merge-queue/review-card) | title "Review found issues" · chip `Found issues` · "{branch} into {target} · {sha} · try {n} of 3" · the reviewer's summary · each finding: its kind `Dead code` · `Duplication` · `Hack` · `Missing test` · `Naming` · `Other`, then "{file}:{line}" (mono), then its text · "Merge thread: …" after the findings · states `With the merge thread` · `Fixing` ("Fixing · this chat answers when it's done") · `Fix sent · re-reviewing` · `Stopped before re-review` ("Stopped before re-review · {why}": "a check failed: {first line}", "its spec drafts didn't fit", "a conflict with {target}") · `Passed on re-review` · `Waiting for you` (a link to the queue card's decision, title "Go to the decision on the branch's queue card") · `Removed` · finding file title "Opens this file in the change that was reviewed" · the viewer's sides "{branch} as reviewed ({sha})" and "{target} at {sha}" · reviewed commit gone: "The reviewed commit is gone: lines may have moved." · folded copy "Review · try {n} · {k} issues · fixed" ("1 issue") · `See Run` · `Open Reviewer Chat` (cleared: "Reviewer chat cleared", no link) |
| A request, on the card and the queue view (§app.merge-queue/requests, §chat.merge-queue/chat-card) | chips "PR #{n} open · checks running on GitHub" (GitLab "MR !{n} open · …") · "… · checks passed on GitHub" · "… · no checks reported on GitHub" (never Passed) · `Host checks failed` (says nobody is blamed) · `Changes requested` · `Approved` · `Conflicts on GitHub` · `Landed` · `Closed on GitHub` · `Pushed` · "Review the request" · no text: the reason and "Write the title and description yourself, then publish." · "Publishing to GitHub." · refused Publish: "{reason}. Fix it, then publish again." · "Local main is already current." · "Opening the PR" / "Opening the MR" / "Pushing the branch" (with the queue's reason as its line) · actions `Open on GitHub` / `Open on GitLab` · `Land Again` · host checks failed, changes requested or conflicts: "Back with the chat" · `Review Request` · merged: "Merged on GitHub. Sova checked it merged with {target}; GitHub's merge is final." · review step: `Title` · `Description` · `Open as a draft` · "Written from {folder} · {n} checks passed" / "{x} of {n} checks failed" / "No request folder: written in Sova's plain default." · `Publish Pull Request` (`Publish Draft Merge Request`, …) · `Remove from Queue` · description ends "Opened by Sova" |
| Changes viewer, uncommitted files (§chat.changes/entry) | file tree row mark "uncommitted" (title "Not committed yet: Land takes commits only") · counts "· {n} uncommitted" · head side "{branch} with uncommitted files" · queue comparisons: "{branch} at {sha}", "{target} before {sha}" |
| Whose failure (§app.merge-queue/blame) | unclear: "can't tell whose failure: {check}'s {files} didn't run on {target} alone", "can't tell whose failure: {check} ran no test on {target} alone" · "the rerun on {target} ran no test: can't tell whose failure" · steps: "{n} still failing ({m} not run by the rerun)", "the rerun ran no test", "{m} of {n} didn't run on {target} alone: can't tell whose failure" |
| A leftover git lock in the merge copy (§app.merge-queue/leftover-lock, §app.merge-queue/pausing) | `{path}` the lock's absolute file (mono), `{age}` "42 s", "34 min", "2 h 5 min" · cleared, in the step's log and the run's Activity: "Cleared a leftover git lock in the merge copy ({path}), {age} old; nothing was using it." (no `/proc`: "…, {age} old; no git was running on this computer.") · not cleared, the pause's reason, each ending "Resume tries again.": in use "The merge copy's git lock {path} ({age} old) is in use by a running git (pid {n} in {cwd}): Sova never removes a lock a git is using. Resume tries again." · no `/proc`, young "The merge copy's git lock {path} is {age} old, and Sova can't see which folder each git on this computer works in: it removes the lock only once it is over 10 minutes old and no git runs here. Resume tries again; if you know nothing uses it, delete that file first." · no `/proc`, a git running "The merge copy's git lock {path} ({age} old) stays: a git is running on this computer (pid {n}) and Sova can't see which folder it works in. Resume tries again once it ends; if you know nothing uses the lock, delete that file first." · changed while looking "The merge copy's git lock {path} changed while Sova checked it: a git is using it. Resume tries again." · unmarked copy "{path} is a git lock in a merge copy without the queue's mark: Sova never removes it. Resume tries again." · no `/proc`, processes unreadable "The merge copy's git lock {path} ({age} old) stays: Sova can't list the processes on this computer, so it can't tell whether a git uses it. Resume tries again; if you know nothing uses the lock, delete that file first." · removal failed "The merge copy's git lock {path} ({age} old) couldn't be removed: {error}. Resume tries again." · no button of its own: the queue's `Resume Queue` |
| A Needs a fix turn's last line (§chat.merge-queue/chat-turns) | drafts: "Fix them in your drafts on {branch}: that needs no commit. Then answer Fixed (drafts)." · every request ends "The user's Land stands: once the merge thread checks your fix, {branch} goes back in line by itself. Don't ask the user to land it again. Answer this request by its id: Fixed (what changed: a commit, drafts or both), Needs you (the question and options), or Can't (why)." · what still blocks landing, a failing run: "this chat's last test run at {sha} failed: 1 failing file, {file}" (at a commit older than the head it still blocks, the same line, until newer evidence: a newer run of the same kind in that chat (a passing typecheck or build never clears a failing test run), or a passing dry run or merge-queue run of a later commit; cleared by such a dry run or queue run: "this chat's last test run at {sha}, an older commit, failed: …", shown as history; its commit unknown: "… run {when} failed: …") (a "typecheck" or "check run" in place of "test run"; "{n} failing tests", "{n} type errors"; nothing named: "this chat's last check run failed"), never "a failing check run" |
| A worker's request (§chat.merge-queue/chat-turns) | `For your worker "{title}" (its branch is the queue's to tell it about, but a worker takes no message): {the queue's message}`  |
| A refused Land (§app.merge-queue/approve) | "Nothing to land: everything on this branch is already on {target}." · typed, at the chat's next turn: "{branch} at {sha} couldn't be queued to land: Nothing to land: everything on this branch is already on {target}." · typed, but the chat's conversation doesn't show it (to the chat's model only): "{branch} at {sha} couldn't be queued to land: Sova found no "land it" typed by the user in this chat for that commit. They can type it here again, or press Land." |
| Attaching a main checkout (§chat.worktrees/tool) | "That folder is the project's main checkout, not a worktree. Nothing was attached." |
| Switched off (§app.merge-queue/switch) | Settings → Merge Queue head: switch `Merge queue` (On / Off) tagged `This computer` · off: "The merge queue is off for this project. Its chats merge branches into {target} themselves when you ask." (the same banner on the Merge Queue tab, chip `Off`, with `Turn On`) · Change Setup's place while off: "Turn the queue on to change its setup." · the turn-off confirm: title "Turn off the merge queue?", "{2 in line, 1 checking}. Turning it off stops the check running now and takes them out of line. Their branches, commits and spec drafts stay, and turning it back on doesn't put them back in line." with `Cancel` / `Turn Off Queue` · toasts "Turned the merge queue on." · "Turned the merge queue off." · "Turned the merge queue off and took {n} branches out of line." · the tab while off: Landed section, empty "Nothing has landed through the queue yet." · a setup proposal while off: "Turn the merge queue on to land its setup.", Needs you chip `Queue off` · Releases while off: `Queue Settings`, "No release open. {project}'s merge queue is off, so no release starts until you turn it on in Queue Settings." · setup and dry-run verbs while off: "The merge queue is off for this project: turn it on in Settings → Merge Queue first." · turning off with branches in line: the confirm counts them and names each, "2 in line, 1 checking: turning the merge queue off removes them from the queue and stops the check that runs; their branches, commits and drafts stay."; an entry's reason "merge queue switched off" · refused: "A release is open for this project: finish or cancel it before turning the merge queue off." · "A settings save is waiting to land: wait for it, or cancel it, before turning the merge queue off." · "The merge queue couldn't be turned off ({why}); it is still on." · a chat's: "A chat can't turn the merge queue on or off: turn it yourself in Settings → Merge Queue." · the Overseer's: "Only you turn a project's merge queue on or off: the Overseer can't." · Releases tab while off: "Turn the merge queue on to release." (`release.start`'s refusal: "Turn the merge queue on to release: Settings → Merge Queue.") · a setup branch's Merge Branch while off: "Turn the merge queue on to change this project's setup (Settings → Merge Queue): a setup branch merges only after a passing dry run." · the hidden line a chat hears when its branch left the line: "The user switched this project's merge queue off, so {branch} left its line at {sha}; nothing of the branch was deleted. Branches here no longer land through the queue." (with a request open: "… deleted. Its request stays open on the host ({url}); nothing there was closed. Branches here …") · a waiting dry run's chat: "The dry run of {branch} at {sha} that waited for the merge copy won't start: the user switched the merge queue off. Nothing ran and nothing failed." |
| Hidden line for the chat's model (never shown) | "{branch} landed on {target} at {sha}, {n} commits. Note: …" · with review notes, then "Review notes: …" (whole) · going in line: "{branch} at {sha} is in line to land on {target}. Leave it alone until it lands: don't merge {target} into it. The queue handles any conflict and asks for any fix it needs. Real new commits are fine: they stay on the branch as new work for a later Land." |
| Held for a restart (§app.merge-queue/empty, §chat.merge-queue/sova-restart) | a waiting entry's reason: "Waiting: Sova is restarting" · Sova's note on the newest landing, in place of an earlier restart outcome (the rest of the note kept): "Restarted Sova after landing {branch}." · "Restart after landing {branch} didn't come back on {sha}: {why}. Check sova-runtime.service." · "Not restarted: {install|build} failed after landing {branch}: {first error line}." · page only: "The page build failed after landing {branch}: {first error line}." |
| Held and Retired (§app.merge-queue/view) | status tab `Held · {n}` (no warn colour) · empty: "{fact} A folder shows here when Sova can't retire it." · rows the chat and branch, then the reason (§design.copy-deck/worktree-cleanup) · under them "{n} more waiting until quiet" · the lock's line: "Cleanup couldn't start here: its lock looks taken ({who}). It tries again at the next wake-up." · in `Landed`: section `Retired · {n}`, rows the branch, then "Retired {when} · branch kept" or "Retired {when} · branch deleted" (neither known: "Retired {when}"), `Restore` · `Show All` · done: "Restored {branch}." · Restore refused: "{branch} already exists. Nothing was changed." · "{path} already exists. Nothing was changed." · "Sova has no record of retiring that branch." · "Sova has no last commit recorded for it." · "Its last commit {sha} isn't in this repository any more." |

Nothing here says "live", "not live" or "Restart Server": the queue has no live state and no restart
control. The only restart words are a waiting entry's while the merge thread holds new starts, and
Sova's merge thread's own note.

## §design.copy-deck/merge-queue-chats — The merge queue's own chats (§app.merge-queue/chats, §chat.merge-queue/asks, §app.merge-queue/owner)

`{branch}` is a branch (mono), `{chat}` a chat's title, `{n}` a count, `{when}` a relative time.

| Where | Copy |
|---|---|
| Merge thread card (§app.merge-queue/chats) | `Merge thread` · chips `Idle` · `Working` · `Asking you` · memory "UniiChat" / "No memory" · "· started {when}" · "· last: {event}, {when}" with events "Read a queued branch", "Judged a conflict", "Explained a failure", "Told of a pause", "Asked for private names", "Took your answer", "Told the queue is idle" (then " · {branch}") · `Open Merge Thread` · `Start Fresh…`, confirm "This thread is archived once its turn ends, and its memory of past landings goes with it. The next event starts a new one. The old thread stays readable in Queue chats." with `Cancel` / `Start Fresh`, done: "Started fresh: the next event starts a new merge thread." · none: "No merge thread now: the next event starts one (it reads each branch as it is queued)." |
| A question (§chat.merge-queue/asks) | card: "The merge thread is asking you something." then the question · asked in a chat: "Waiting on you · asked in {chat}" · asked in a chat: `Answer in Chat` · held on the tab: one button, `Answer in Merge Thread`, opening the merge thread's chat (no "Your answer" text box, no `Send Answer`) · the held note, sent with the user's answer: "The merge thread asked the user (question {id}): {question}" then "Their answer is the message with this note; Sova passed it to the merge thread too. Nothing to relay: go on with your own work." · the notification: "The merge thread needs you · {project}" (no chat to ask) or "The merge queue needs you · {branch}" (asked in a chat) |
| Running review (§app.merge-queue/chats) | head button "Review running · {branch} · Open" (a retry: "Review running · {branch} (attempt {n}) · Open") |
| Queue chats (§app.merge-queue/chats) | tab `Queue chats · {n}` · none yet: the empty tab's line (§design.copy-deck/merge-queue) · filters `All` · `Merge threads` · `Reviews` · `Clear All…`, confirm "Deletes {n} chats for good. Runs keep their verdicts and findings. The current merge thread and a running review stay." with `Cancel` / `Clear All`, done "Cleared the queue's old chats." · rows "Merge thread" / "Merge thread (current)", facts "{memory} · ended: {why}" (· "chat cleared"); "Review · {branch}" (" · attempt {n}"), facts "running" or "Review: ok / notes / blocking / no verdict" · {run} (· "Reviewer chat cleared"); then "· {when} to {when}" · `Clear`, done "Cleared that chat." |
| Reviewer links (runs, run page, Worktrees rows) | "Review: {verdict}" / "Review running" (several: "Review (attempt {n}): {verdict}", "Review running (attempt {n})") · `Open Reviewer Chat` · cleared: "· Reviewer chat cleared", no link |
| A worker as a row's chat (§app.merge-queue/view) | "Worker {name} of “{chat}”" · no name: "Worker of “{chat}”" · no chat known: "A worker's chat" |
| Refusals (§app.merge-queue/chats) | "That is one of the merge queue's own chats: it keeps the modes and settings Sova starts it with." · "That is one of the merge queue's own chats: only Sova writes to it. Open it from the project's Merge Queue tab." · "That is one of the merge queue's own chats: clear it from the Merge Queue tab's Queue chats." |

## §design.copy-deck/project-setup — The Setup chat (§app/project-setup)

`{project}` is the project's name, `{sha}` a commit shortened to 7 characters (mono), `{n}` a count.

| Where | Copy |
|---|---|
| Buttons, the chat, the proposal and dry runs | `merge.setup`'s own run on the Setup tab: "Test run of the checks" (never "dry run") · buttons `Set Up with a Chat` (not set up) · `Change Setup` (set up: the Merge Queue tab's head, Settings → Merge Queue's head, the Releases tab's head, the Deploy card) · `Open Setup Chat` · `Start Fresh…` (disabled while the chat works, with "The Setup chat is working: wait for its turn to end (or stop it), then Start Fresh." under the card) · chat title "Setup · {project}" · its state "Working" · "{n} questions for you" ("1 question for you") · "Proposed" · proposal: `Land` (served) or `Merge Branch` (not served) · `Read Report` · `Run Dry Run` (`Run Dry Run Again`) · "Dry run of {sha}: passed" / "Dry run of {sha}: failed" (the dry run states and their words: §design.copy-deck/merge-queue) · each check "{label} · {time}" with `View Log` · `View Checks` · not served, no passing dry run yet: "Run a dry run of {sha} first: it merges only once its new checks pass." · Merge Branch refused: "This setup branch has no passing dry run at {sha}: run one first." · "Sova can't confirm a passing dry run of this branch now: try again in a moment." · dry run refused: "a landing or a dry run is using the merge copy now: try again when it ends" · drawing marks `Sova` · `Before Publish` · `After Publish` · `Held for you` · no model: "No model for the Setup chat: this host offers neither Claude Code Opus 5.5 nor openai-codex gpt-6-astra. Pick a model to run it with." |
| Releases and Deploy, not set up | Releases: "A release tags {target} with a version, writes its notes and runs each step you agree on; until releases are set up, nothing here starts one. The Setup chat reads the project, asks how it releases, then proposes a release playbook and a release section of .sova/project.json on a branch to land, with the merge queue and deploys." · Deploy card: "Main declares no deploy yet." then "A deploy ships a commit to a place you name, verifies it there, and can roll it back. The Setup chat asks how each target ships and proposes it on a branch; it runs nothing." |
| The chat's card | title "Setup · {project}" · chips `Working` · "{n} questions for you" · "Waiting on you" (no questions) · `Proposed` · "Started {when}. It reads the project and asks what it can't tell; nothing it proposes changes {target} until you land it." · `Open Setup Chat` · `Start Fresh…`, confirm with an open proposal "This chat is archived and a new one starts now; what it learned goes with it. Its proposal on {branch} stays open, and the new chat carries on in that branch.", with none "This chat is archived and a new one starts now, on a new branch; what it learned goes with it.", with `Cancel` / `Start Fresh`, done "Started a fresh setup chat." and the new chat opens |
| The proposal card | heading "Proposed setup" with the branch and {sha} · "The setup chat proposes this on its branch. Read it, then land it: nothing changes on {target} until you do." · sections `Services` · `Merge checks` · `Releases` · `Deploy`, each absent one said ("No merge queue in this proposal.") · "Tag, push, publish and after-publish steps are drawn only; the dry run never runs them." · "Dry run of {sha}: passed" (failed, running, stopped, couldn't run) " · {when}" for the head only, never an older commit's as current · none: "No dry run yet. A dry run runs the new or changed checks on the branch in the merge copy; it saves and merges nothing." with the dry run's sentence and `What's a dry run?` · check chips `Passed` · `Failed` · `Running` · `Waiting` · `Skipped` (a check that skipped itself) · `Not run (unchanged)` (a release check left out) · `Not tried` · a refused Merge Branch shows the server's words under it and reads the proposal again · Run Dry Run: "Started a dry run of {sha}." |
| The banner and the toasts | banner "Project setup proposes the project's setup on {branch}." (as the Needs-you item and push) with "Read it before it reaches {target}." (a dry run needed), "Read it, then land it: it's checked on {target} first." (served) or "Read it, then merge it into {target}." (not served), `Read Report` and the card's button · Needs-you item "Project setup proposes the project's setup on {branch}." with "Read it, then merge it into {target}." · toasts "Queued {branch} to land on {target}." · "Merged the setup into {target}." · refused from anywhere but the user's page: "Only the user merges the Setup chat's proposal. Ask them to press Merge Branch or Land on its card. Nothing was merged." · on an unserved repo, worktree land and merge: "This branch changes the project's setup: press Merge Branch on its Setup card, which needs a passing dry run first. Nothing was merged." |

## §design.copy-deck/running-copies-setup — Running Copies: the setup line and the Project verbs chat (§app.project-runtime/software-card, §app.project-runtime/onboard, §app.project-runtime/run-report)

`{project}` and `{name}` are the project's name, `{target}` the machine its folder is on, `{n}` a count.

| Where | Copy |
|---|---|
| The setup line | chips `Services set up` · `Not set up yet` · `Checking the services` · `Out of date` · `Setup failed` · "checked {time}" · buttons `Set Up with a Chat` (never set up) · `Change Setup…` (set up before) · never set up, above the line: "Running copies aren't set up yet" and "A chat reads the project, writes how it runs and how its tests run, and proposes it on a branch for you to merge." · started: "The Project verbs playbook started on {branch}." |
| Why it can't start, in place of the button | "{name} is archived. Unarchive it first." · "{name}'s folder is on {target}: the playbook runs only on a local folder." · "{name}'s folder {root} is missing on this host." · "Running copies are set up on a branch: {name}'s folder isn't a Git repository." / "…: the repository has no commits yet." / "…: its checkout is on a detached HEAD." |
| The Project verbs chat | title "Project verbs: {project}" · head button `Start Fresh…` · confirm with a branch holding commits "This chat is archived and a new one starts now; what it learned goes with it. Its proposal on {branch} stays open, and the new chat carries on in that branch.", with none "This chat is archived and a new one starts now, on a new branch; what it learned goes with it.", with `Cancel` / `Start Fresh` · done: "Started a fresh Project verbs chat." and the new chat opens · refused instead of the confirm: "The Project verbs chat's worktree has edits not committed: commit or discard them in that chat, then Start Fresh." · disabled while it works, with "The Project verbs chat is working: wait for its turn to end (or stop it), then Start Fresh." · an overseer's start refused: "The Project verbs playbook is already running: "{title}"." (working) · "The Project verbs chat waits on the user's answers in "{title}": a start reaches it once they are answered." · "The Project verbs chat's proposal on {branch} waits on the user's review: a start reaches it once it is merged." |
| The review | "Tests: {run} · smoke: {selectors}" · "No test command" · "Setup steps: {id}, {id}, …" · "No setup steps" |
| The cost line, unmeasured | "Not measured yet: the Project verbs chat on this tab's setup line measures it." |

## §design.copy-deck/lookbook-setup — Lookbook Setup card and the open view on a phone (§chat.design-mode/setup-card, §chat.design-mode/model-picker, §chat.design-mode/chat-placement)

`{n}` is a count, `{label}` a design's letter, `{model}` a model as Sova names it everywhere.

| Where | Copy |
|---|---|
| The request | heading What Do You Want to Design · its first two lines (empty: Say what to design.) · button `Edit` · the editor: title What Do You Want to Design, hint Paste a link to use a page's images or its feel., buttons `Cancel` · `Save` |
| The Models row | heading Models · designers "{model} {effort}" joined with " · " (a model with no efforts: its name alone; none: None designing) · second line "Creative Director: {model}" · count "{n} models" ("1 model"; dropped on a phone) |
| A provider's closed row | designers with an effort other than Low as "{model} · {effort}" · None designing · `All` |
| A model's row | its name · " · text only" where it applies · effort menu (while it designs): the levels the model takes, as Off · Minimal · Low · Medium · High · Extra High · Max; Its Own (a model that takes efforts but has no Low, none set); `aria-label` "Effort for {model}" |
| A provider's opened section | `Hide {provider}`, `title` "Leave {provider} off this card and later ones. Show brings it back." |
| Search | placeholder Find a model · no match: No model matches “{q}”. |
| The left-out line | not running: "{provider} isn't running, so it isn't listed." ("Ollama on this computer isn't running, so it isn't listed.") · signed out: "{provider}'s sign-in has expired, so it isn't listed." · key refused: "{provider} refused its key, so it isn't listed." · no key: "{provider} has no key, so it isn't listed." · not downloaded: "{provider}'s models that aren't downloaded aren't listed.", or naming them: "{models} isn't downloaded in {provider}, so it isn't listed." (several: "… aren't downloaded …, so they aren't listed.") · with models the chat asked for: "…, so {models} isn't listed." ("aren't") · asked for from a hidden provider: "{models} is in a provider you hid." ("are") · hidden by you: "{n} hidden · `Show`" · Hide or Show failing: That couldn't be changed. Try again. |
| The bottom bar | count line (§chat.design-mode/setup-card) · `Start Creative Director` · reason, only when there is one: Pick at least 1 model to design. |
| The open view on a phone | folded chat bar: "{label}  {its latest message}" (its author first: the label, You or Creative Director) · none yet: "Message {label}" (the Creative Director: "Message the Creative Director") · the bar's accessible name "Show Chat: {author} {line}", `title` Show Chat · in the chat's title row: `Hide Chat` |
