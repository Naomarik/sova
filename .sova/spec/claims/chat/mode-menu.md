# §chat/mode-menu — Mode menu
> Part of the Sova design spec · [overview](../design/overview.md)

The mode menu is the control in a chat's composer foot that switches that chat's major and minor
modes, switches its profile's Models part, and saves this chat's setup into its profile, so new
chats on that profile start the same way (a chat with no profile has none to save into,
§chat.subagent-profiles/no-helper-profile). Choosing which profile is the default is Settings →
Profiles' (§chat.profiles/default); the menu only names it.

Owns: the trigger and the menu, how a switch reaches one chat, the mode prompt holding across turn
starters and minor toggles, which minor modes reach workers, the reply shape every chat's prompt
carries, who runs a chat's modes, your personal
modes and the mode commands typed in a chat. Not here: the profiles and their
routing (§chat/subagent-profiles, §app/settings-dialog), what align does (§chat/alignment), and the
Overseer's Quick Actions in this slot (§app.overseer/quick-actions).

A chat has one **major mode**, `normal`, `delegate` or
`create` (§chat/create-mode), and any set of **minor modes** (today `align`, `spec`, `vis`, which teaches the inline
visuals of §chat.markdown/visuals and, in a Sova chat, the Lookbook (§chat.design-mode/turning-on),
and `memory`, §chat/memory). A Lookbook is part of vis, not a minor mode of its own, and has no row.
Every chat with modes offers all of them, in that order, except that only Sova's own mode menu
turns `memory` on (§chat.memory/where). A chat in a project's checkout also offers that project's
own minor modes, from its `.sova/minor-modes/` folder (§chat.mode-menu/project-modes), and your
personal modes, from your own folder, in every project (§chat.mode-menu/personal-modes), and the modes your
extensions bring (§chat.mode-menu/extension-modes); none is ever on until someone turns it on in that chat. Sova runs them all itself, in every chat, whatever the pi
folder holds (§chat.mode-menu/sova-runs-modes).
A pi terminal has no modes (§chat.mode-menu/terminal). What Delegate routes where is the Models
part of this chat's profile (§chat/subagent-profiles), edited in Settings → Profiles
(§app.settings-dialog/profile-editor). The menu always offers its Profile picker, in every major mode.

Both are **per session**: each chat keeps its own, persisted in that session's own `mode`
entries. The menu switches them from the chat's composer, and the switch reaches **that chat
only**, **from its next message**. You never start a new chat or reconnect, and no other chat or
terminal session moves.

`~/.pi/agent/mode.json` is the **default for new sessions** (plus the shortcuts), kept written from
this computer's default profile (§chat.profiles/default). What it doesn't say is normal with no add-on
modes, or, on a new user's computer, Delegate with align and vis (§chat.mode-menu/starting-modes). A
save writes only the modes someone chose, so the rest keep coming from there. A session that has never
toggled follows it; the first toggle pins that session. A session Sova starts with a
mode of its own (a project's coding session, §app.project-overseer/coding-mode, or one the
Overseer creates with a mode, §app.overseer/tools) is pinned from its start: Sova writes its
`mode` entry before the first prompt, even when it equals the default. So is every new scratch
session, which starts in normal with align and spec off whatever its profile sets
(§app.session-list/scratch). `GET /api/mode` reads it, the starting modes filled in, and
`POST /api/mode` without `?path=` writes it (one naming `projectModes` is a 400: no default holds
them; so is one naming `create`, which no default holds either, §chat.create-mode/per-chat-only);
neither touches an open chat.

**A switch never writes the default** — not even in a session that has sent no message yet. The
default moves only when someone asks for exactly that: choosing a default profile (Make Default in
Settings → Profiles; the menu has no such button), saving the chosen default profile (in Settings →
Profiles, or with the menu's **Update {name}** below; either writes the older defaults again,
§chat.profiles/default), resetting a chosen default that is a built-in one you changed
(§chat.subagent-profiles/edited-builtin) or a `POST /api/mode` with no `?path=`. A new chat is no
longer a side effect of being new: setting one up is not a statement about every chat you start
next, and the state that made it look like one (an empty session) was invisible in the act of
switching.

There is no `codemode` minor mode: no chat or menu offers it, and a profile, an automation or an
Overseer naming it is refused like any unknown mode. A chat, a saved default or a hidden note that
named it drops the name like any unknown one, so a chat that had it on reopens without it. A
codemode call already in a transcript shows as an ordinary tool step (its name, arguments and
output), with no script card, no Copy Script and no rows for the calls it made.

## §chat.mode-menu/trigger — Trigger

The trigger is a ghost button that shows this chat's modes as icons and opens the menu.

In chat sessions it sits in the composer foot (§chat/composer), at the right end: the foot reads the model
indicator, the disabled reason, then this. It's in reach of the message it affects, next to the
model and thinking level that also shape the next turn. A watched (TUI) session has no composer
foot to show it in, and nothing to show anyway: the TUI keeps its mode in memory, so we can't say
what it's using. The session head's right side keeps the context readout, the remote and `TUI`
chips and the info button (§chat/context-window); it carries no mode.

The Overseer is the one chat without it: it is always in the normal mode with no minor modes
(§app.overseer/hosting), so there is nothing to switch, and its **Quick Actions** button takes
this slot (§app.overseer/quick-actions).

```html
<button class="button button-ghost mode-trigger" type="button" aria-haspopup="menu"
        aria-expanded="false" aria-controls="mode-menu"
        aria-label="Mode: delegate · align · deploy-notes" title="Mode: delegate · align · deploy-notes">
  <span class="icon icon-sm" style="--icon: url(/icons/mode-delegate.svg)" aria-hidden="true"></span>  <!-- the major mode; normal: sliders -->
  <span class="icon icon-sm" style="--icon: url(/icons/mode-align.svg)" aria-hidden="true"></span>     <!-- one per minor mode on -->
  <span class="mode-letter" aria-hidden="true">D</span>                                                 <!-- one per project mode on -->
  <span class="mode-more" aria-hidden="true">+2</span>                                                <!-- the others' count: drawn only while folded -->
  <span class="mode-trigger-label" aria-hidden="true">delegate · align · deploy-notes</span>         <!-- in the foot: only at a composer 620px or wider -->
  <span class="icon icon-sm" style="--icon: url(/icons/chevron-down.svg)" aria-hidden="true"></span> <!-- kept: it opens a menu -->
</button>
```

- **Icons.** One icon for the major mode (normal adds none of its own: the sliders icon stands for
  it), then one icon for each built-in minor mode on (align, spec, vis, memory), then, for
  each project mode on (§chat.mode-menu/project-modes), its id's first letter or digit, upper
  case, in a rounded square drawn like an icon. The chevron-down stays last, at every width: the
  button opens a menu. Until this chat's mode is known it shows the sliders icon alone. The menu's
  rows carry the same icons beside their names, so the menu is the legend (§chat.mode-menu/menu).
- **Label.** This chat's major mode, then each minor mode on, then each project mode on, joined
  with " · ", in mono. In the composer foot it shows beside the icons only where the composer is
  at least 620px wide; the full text is in `title` and the accessible name either way. The minors ellipsize first and the major mode last, and the
  words go before any icon does.
  Until this chat's mode is known it reads just "Mode" and no row is checked: the default is not
  this chat's state. It is known once the chat's `mode` message arrives, and before that from the
  session list's row for a chat the server holds, or from what this tab last saw of the chat
  (§chat.composer/known-on-switch). The list's row says how a switch applies, as the message
  does; a mode known only from what this tab last saw makes no promise about when a switch applies.
- **Name.** `aria-label` repeats the label with "Mode: " in front, so it survives when the label
  hides. A pending switch adds ", applies after this turn".
- **Every width.** It never hides, and it is icon-first: the icons are the fact, and the words
  are extra where there's room. Under a 620px composer, at 320px too, it is the icons and the
  chevron alone and the row never grows wider than the composer. The icons, the padding, the accessible name and the desktop `title` stay. In the
  foot it takes the model indicator's scale: a `--control-sm` row with a
  `--tap-min` target stretched over it by a `::after`, mirrored to the right edge.
- **Fold.** Where the foot is still too tight once its gaps narrow (§chat.composer/behavior), and
  the trigger draws at least two mode icons, the mode icons fold, before the model's short name
  loses a letter: the first icon (the major mode's) stays, followed by "+{n}", the count of the
  other mode icons (minor and project modes alike, e.g. "+3"), then the chevron. With one icon
  (or before the mode is known) there is nothing to fold, and the name is what gives. Under a
  620px composer the trigger never clips its own icons: it gives way only by folding. Whether it
  folds is decided from the unfolded foot, measured with every icon out before the frame is
  drawn, so it never flickers and the same width always gives the same foot; it unfolds when the
  room comes back (a wider composer, a shorter name, a mode turned off). A fold hides nothing from
  the words: the accessible name and the desktop `title` keep the full wording, and the menu still
  lists every mode.

## §chat.mode-menu/menu — Menu

The menu is a popover above the trigger with the major modes, the minor modes and the Profile
picker, and a foot that says what new chats start with, whose button saves this chat's setup into its
profile whenever that would change something, with a way back beside it once a built-in profile is
yours.

It uses the model menu's popover shell (`.model-menu`): a `[popover="auto"]` right-aligned
**above** the trigger (the composer is pinned to the pane's bottom edge, so it grows upward, like
the composer flyout), and a bottom sheet under 768px. The list inside is an ARIA **menu**. A listbox
doesn't fit the main panel: it mixes one exclusive choice with independent toggles and a
Profile action. The Profile action opens a searchable profile-picker panel in the same
popover (§chat.subagent-profiles/menu), with the profile in effect checked and no Off.

```html
<div class="model-menu mode-menu" id="mode-popover" popover="auto">
  <div class="banner banner-info" role="status">…Applies after this turn.…</div>   <!-- only then -->
  <div class="model-menu-list" role="menu" id="mode-menu" aria-label="Mode">
    <div class="model-menu-group" role="group" aria-labelledby="mode-group-major">
      <div class="list-group-label" id="mode-group-major">Major mode</div>
      <div class="popover-item popover-item-detail popover-item-mono" role="menuitemradio" aria-checked="false" tabindex="-1">
        <span class="icon icon-sm popover-item-check" style="--icon: url(/icons/check.svg)" aria-hidden="true"></span>
        <span class="popover-item-text"><span class="popover-item-label">normal</span>
          <span class="popover-item-desc">Pi as usual</span></span>
      </div>
      <div class="mode-menu-row" role="none">
        <div class="popover-item popover-item-detail popover-item-mono" role="menuitemradio" aria-checked="true" tabindex="0">…delegate…</div>
        <button type="button" class="button button-ghost button-icon mode-menu-gear" role="menuitem"
          tabindex="-1" aria-label="Configure Delegate" title="Configure Delegate">
          <span class="icon icon-sm" style="--icon: url(/icons/settings.svg)" aria-hidden="true"></span>
        </button>
      </div>
      <div class="mode-menu-row" role="none">…create, with its gear, Configure Create…</div>  <!-- only where it is offered -->
    </div>
    <div class="model-menu-group" role="group" aria-labelledby="mode-group-minor">
      <div class="list-group-label" id="mode-group-minor">Minor modes</div>
      <div class="popover-item popover-item-detail popover-item-mono" role="menuitemcheckbox" aria-checked="true" tabindex="-1">…align…</div>
    </div>
    <div class="model-menu-group" role="group" aria-labelledby="mode-group-project">   <!-- only with project modes -->
      <div class="list-group-label" id="mode-group-project">This project · acme</div>
      <div class="popover-item popover-item-detail popover-item-mono" role="menuitemcheckbox" aria-checked="false" tabindex="-1">…release-notes… Asks before turning on: it runs 1 tool.…</div>
      <div class="popover-item popover-item-detail popover-item-mono" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" tabindex="-1">…old-style… Can't turn on: …</div>
    </div>
    <div class="model-menu-group" role="group" aria-labelledby="mode-group-profile">
      <div class="list-group-label" id="mode-group-profile">Profile</div>
      <div class="popover-item" role="menuitem" aria-haspopup="true" tabindex="-1">…subagents… Profile · Claude (edited) <span class="chip">Yours</span> …chevron-right…</div>   <!-- the chip only on a built-in one you changed -->
    </div>
  </div>
  <div class="mode-menu-foot">
    <p class="mode-menu-foot-line" aria-live="polite"><span class="text-mono">strict: off</span> · New chats
      start in normal · align.</p>   <!-- while this chat differs; after a press, with a tick and in full-strength ink: Saved. New chats start in delegate · align · spec. -->
    <button type="button" class="button button-ghost button-sm mode-menu-update">Update Claude</button>   <!-- only while it would change something, then Saved for a moment -->
    <button type="button" class="button button-ghost button-sm">Reset to Defaults</button>   <!-- only on a built-in one you changed -->
  </div>
</div>
```

- **Row icons.** Each mode row shows, beside its name, the icon the trigger uses for it: the
  major modes theirs (normal the sliders icon), each built-in minor mode its own, and each project
  mode its letter in a rounded square. The menu doubles as the trigger's legend. The Profile row (the Subagents row before)
  leads with the subagents icon, branching nodes, and carries the Yours chip while this chat's profile
  is a built-in one you changed (§chat.subagent-profiles/menu).
- **Create** is the third major mode's row, below Delegate: its own icon, `create`, its description
  (§design.copy-deck/mode-menu) and a gear. A chat that doesn't offer Create
  (§chat.create-mode/where-offered) has no such row.
- **This project's modes.** A chat whose checkout has project modes (§chat.mode-menu/project-modes)
  shows them after the minor modes and before Profile, in their own group labelled "This
  project · {name}" (the checkout's name; "This project" when there is none), one
  `menuitemcheckbox` row each with the id (mono) and the mode file's description, in the same
  roving focus, with no gear, except that a mode that is on and whose hooks wait for your approval
  (it was turned on with an approval that isn't yours: the Overseer's, a script's, a chat agent's or an
  extension's, §chat.mode-menu/project-mode-hooks) has an **Approve Hooks** chevron
  beside its row, which opens the approval panel for its hooks only: Back, "Approve {id}'s hooks?",
  why only you can, one card per hook with when it runs and its command line, and **Approve Hooks**
  and **Cancel**; it switches nothing. The trigger names the project modes that are on after the built-in
  ones ("delegate · spec · deploy-notes"). The rows are read from the checkout each time the menu
  opens and after each switch; a menu already open doesn't follow a change to the files until it is
  opened again. Until those answers come it shows the rows it had. An answer changes only what differs: every other row keeps its place, its focus and a
  question open in the menu, and one a newer answer or a switch overtook is dropped. When the row that has the focus goes, the row now in its
  place takes it. Under the description a row says its state in words,
  never by tint alone (copy in §design.copy-deck/mode-menu): broken (off, `aria-disabled`, can't be
  turned on), removed from the project (on; turning it off removes the row), changed since turned
  on, its files broken now while it is on, asks before turning on (it has tools, commands or hooks not approved), or
  its tools changed since approval (on, its tools won't run), its hooks need your approval (on,
  an approval that isn't yours doesn't cover them), or its hooks are paused (on, a hook ran 10 times in 10
  minutes). Turning on a mode that asks opens the
  **approval panel** in the same popover, like the Memory type panel: Back, "Turn on {id}?", what it
  lets the model do (and, for a mode with commands or hooks, what you and scripts can run and what
  runs after things happen in the chat), one card per tool with its name, description and command
  line, one per command with its `mode.{id}.{name}` id, description and command line, and one per
  hook with when it runs and its command line, where it runs
  from, that the approval covers its tools (or what it runs) and every file in the folder, which bare programs (`node`,
  `python3`, `sh`) are the machine's own and not covered, and **Approve and Turn On** and **Cancel**. Turning a mode off never asks. A chat with no
  project modes has no such group.
- **Your modes.** Your personal modes (§chat.mode-menu/personal-modes) come right after this
  project's, before Profile, in their own group labelled "Your modes", with the same rows, states,
  approval panel and Approve Hooks chevron as a project mode's. A personal mode whose id is also
  one of this project's modes is listed only here, its state line adding "Replaces this project's
  {id}."; the project's own row is gone. A chat with no personal modes, and one that offers no
  project modes, has no such group.
- **An extension's modes.** The modes an extension brings (§chat.mode-menu/extension-modes) come after your own,
  before Profile, one group per extension labelled with its title, with the same rows, states, approval panel and
  Approve Hooks chevron; each asks before it first turns on, one with only instructions too. With none, there is no such group.
- **The foot** says what new chats start with. **`Update {name}`** saves this chat's setup into its
  profile whenever that would change something, and **Reset to Defaults**, beside it, returns a built-in
  profile you changed to what Sova ships (a scratch session has no Update {name}, and its foot says what
  scratch sessions start with instead); the menu has no button that makes a profile the default
  (§chat.mode-menu/save-for-new-chats).

- **Choosing.** Picking a major mode switches this chat and keeps the menu open: the check moves
  and focus stays on the picked row. Picking the mode already checked does nothing. Toggling a
  minor mode keeps the menu open too, with focus on the toggled row, so you can set several. Once
  a pick or toggle settles, saved or failed, focus is on that row even if the rows re-rendered. While the switch is saving, the rows
  are `aria-disabled`. A switch that fails shows its error banner in place, in the open menu, and
  the mode is unchanged. The menu closes on Configure Delegate, Configure Create or the spec gear, an outside click,
  `Esc`, or `Tab` out of it.
- **Configure Delegate** is an icon-only gear at the right end of Delegate's row: a real
  `button` with `role="menuitem"`, a sibling of the `menuitemradio` (never nested in it) inside a
  `role="none"` wrapper, with a `--tap-min` target. It comes right after Delegate in the same
  roving focus. It closes the menu and opens Settings → Profiles on this chat's profile, at its
  Models part (§app.settings-dialog/profile-editor), where this chat's routing is edited. The spec
  gear opens the same place at its spec writer's row.
  Delegate's detail line reads "Profile: <name>". It switches nothing: this chat's mode stays what it was, and it's there in either mode,
  so you can set Delegate up before turning it on. Clicking the rest of the row still picks
  Delegate.
- **Configure Create** is the same gear on Create's row, and opens the same tab: Create shares
  Delegate's settings and has none of its own (§chat.create-mode/delegate-parity). Create's row keeps
  its description, with no "Profile:" line.
- **Checked.** A checked row gets `--color-accent-tint` and the check. The words carry the state
  too, since `aria-checked` is announced.
- **strict** is shown read-only in the foot, for this chat. Change it by typing
  `/mode strict on|off` in the chat (§chat.mode-menu/typed-commands); that is per session too.
- **Keyboard.** Roving `tabindex`, with real focus on the rows, so the standard focus ring shows.
  - On open, focus goes to the checked major mode once the rows are read, unless you moved it into the menu before.
  - `↑` / `↓` move and wrap. `Home` / `End` jump.
  - `Enter` or `Space` chooses or toggles.
  - `Esc` closes (native) and focus returns to the trigger.
  - `Tab` from a row goes to the footer's buttons (`Update {name}`, then Reset to Defaults, each when
    shown), real buttons and tab stops inside the menu (still reachable when `aria-disabled`); `Tab`
    from the last leaves the menu, which closes it and moves on. Keys pressed on a button are the
    button's own: `Enter` or `Space` presses
    it, never whichever row was last focused, and the arrows do not move the rows from there.
- **Motion.** The same single fade as §chat/model-menu.

## §chat.mode-menu/save-for-new-chats — Saving this chat's setup for new chats

The mode menu's foot says what new chats start with. **Update {name}** saves this chat's model,
effort, mode and add-on modes into its profile whenever that would change what a new chat on it starts
with; **Reset to Defaults** beside it takes back a built-in profile you changed
(§chat.mode-menu/reset-to-defaults).

- **`Update {name}`** saves this chat's model, effort, mode and add-on
  modes into this chat's profile (§chat.subagent-profiles/menu), whether that profile is one of
  yours or a built-in one (a built-in one becomes yours by it, frozen, §chat.subagent-profiles/edited-builtin).
  The menu has no button that makes a profile the default (there is no `Make {name} the Default`
  and no `Already the default`): the default is chosen in Settings → Profiles with Make Default
  (§app.settings-dialog/profile-editor). Saving into the chosen default profile writes the older
  defaults again (§chat.profiles/default). In a chat in Create the mode it saves is the chat's last
  normal or Delegate choice, never Create (§chat.create-mode/per-chat-only).
- **When it is offered.** Whenever pressing it would change something: while this chat differs from
  what a new chat on its profile would start with, worked out the way the server works it out when
  it opens a new chat (the server's answer, read on every open of the menu and returned by each
  save, never a switch's reply, never worked out again in the page). The main mode and the add-on
  modes are compared separately: a profile can set one and not the other, and the one it leaves out
  is this computer's starting modes (§chat.mode-menu/starting-modes). Only the add-on
  modes a profile can hold count (align, spec, vis); memory and this project's or your own modes are
  left out, on or off, so they never keep the button showing. A model or effort that differs from
  what the profile sets counts too. What isn't known on either side (this chat's mode not arrived,
  an older server that doesn't say what new chats start with) is no difference. A chat with no
  profile, a profile that can't be read or can't be used here, and a project's profile (a file in
  the project) show no button. Neither does a scratch session (§app.session-list/scratch), on any
  profile: it starts without Delegate, align and spec whatever its profile says, so it never offers
  to save its setup into that profile.
- **What it moves, and when.** This chat keeps what it is on and switches nothing. New chats on the
  profile start with what was saved. While it is this computer's default, so does every new
  session that names no other profile or mode, in a project (§app.project-overseer/coding-mode) or not,
  the default chosen or given by the accounts (§chat.profiles/derived-default). Not scratch
  sessions or Sova's own chats; an automation follows `mode.json` (§chat.schedules/automation-file).
  Chats already on the profile follow its Models part as after a save in Settings. A session that has
  never switched (no mode entry on its branch) follows `mode.json`
  from its next start or reopen, as after any write of the default. It stays pressable in a chat
  that can't switch (`This chat can't switch.`).
- **The foot line** says what new chats start with, after `strict: off|on` — the one flag the menu
  does not switch. With no default profile here, a line that would name it says "New chats start in
  {mode · add-ons}." instead, the modes they really start in. The first that applies:
  - in a scratch session, always: "Scratch sessions start without Delegate, align and spec."
    (the menu never shows the others there);
  - just after a press of either button: the confirmation (below);
  - in Create: Create's own sentence, with what Update {name} saves (§design.copy-deck/mode-menu);
  - what new chats start with not known (not read yet, or an older server): "A switch here is this chat's
    own." alone, then "New chats start from the default profile." only where a default is known;
  - nothing a profile can hold differs, but memory, a project's, your own or an extension's mode is on: why
    there is no button, "Memory is chosen in each chat." ("Project modes", "Your modes", "Extensions' modes are …";
    several: one sentence), then "New chats start from {default}.";
  - this chat's profile isn't this computer's default (a known default and a known profile that
    differ): it names the default and points to where it is chosen, "New chats start from
    {default}. Choose the default in Settings → Profiles.";
  - this chat differs from a new chat on its profile: what new chats start with now, "New chats
    start in {mode · add-ons}." (the add-ons only those a profile can hold; ", on {model} · {effort}"
    after them when that differs, as far as the server knows it);
  - otherwise the general sentence, "A switch here is this chat's own. New chats start from
    {default}." ({default}: its name).
- **After a press**, the foot line says what new chats will now really start with, worded from what
  was actually saved (the save's reply, never the chat's own state): "Saved. New chats start in
  {mode · add-ons}." when this chat's profile is the default, else "Saved to {name}. New chats still
  start from {default}." A tick stands before these words, in full-strength ink, and the button reads
  **Saved** for about 2 seconds, `aria-disabled`, then goes (the Profile row takes its focus). A built-in
  profile made yours now shows the Yours chip (§chat.subagent-profiles/menu). The line is announced as it
  changes (`aria-live`, polite), and nothing else is. It shows while nothing differs, and goes at the next
  switch or open of the menu.
- **The button states.** The visible label is the accessible name; its `title` says what the press
  makes true (§design.copy-deck/profiles). While the save is in flight it reads `Saving…`, and only
  then, and after it `Saved` (above); during a switch it keeps its label and is `aria-disabled`. A
  refused save shows its error
  banner in the open menu, and the profile is unchanged.

## §chat.mode-menu/reset-to-defaults — Reset to Defaults in the menu's foot

**Reset to Defaults** sits beside Update {name} whenever this chat's profile is a built-in one you
changed, just after the press that changed it and at any later open of the menu. It returns that
profile to what Sova ships now, so undoing a save never needs Settings.

- **Where it shows.** A scratch session has it too, since it acts on the profile, not on the chat. A
  chat on a linked computer doesn't, since its profiles are that computer's. On any other profile there
  is nothing to reset, so it isn't there.
- **It asks first,** because it deletes your whole version of the profile, the models you changed
  included. In the foot, in the buttons' place: "{name} goes back to what Sova ships now, models and
  modes included. Your version is deleted." with **Reset {name}** and **Cancel**. The question takes
  the focus. Cancel resets nothing and gives the focus back to Reset to Defaults; after Reset {name},
  done or refused, it is on the Profile row, unless you moved it to another place in the menu meanwhile.
- **What it does.** Confirmed, it resets the profile at once, as Settings' own reset does with Save
  Changes (§chat.subagent-profiles/edited-builtin). This chat keeps its mode, model and effort; its
  helpers follow from its next turn.
- **After it,** the foot line says what new chats start with now, as the server answers, ticked and
  announced as a save's is: "{name} reset. New chats start in {mode · add-ons}." (", on
  {model} · {effort}" after them when this chat's model or effort differs), or "{name} reset. New
  chats still start from {default}." when this chat's profile isn't the default. While what new chats start with isn't
  known it claims nothing about them, "{name} reset." alone, or with "New chats start from the default
  profile." where a default is known. In a scratch session it reads "{name} reset. Scratch sessions start without Delegate, align and spec." It stays until the
  next switch, save or open of the menu. The Yours chip and Reset go, and Update {name} is offered
  again where this chat differs.
- **While it runs** the button reads `Resetting…`. A refused reset shows its error banner in the open
  menu, "Couldn't reset {name}." with the reason, and the next press counts at once; the chip and the foot
  show what is there as soon as that is read. A
  reset that left something undone says what in a warn banner, "{name} was reset.", as a save does
  ("{name} was saved.").
- **On the empty screen** the profile cards are read again at once after a save or a reset
  (§chat.profiles/picker).

## §chat.mode-menu/starting-modes — What a chat starts in when nothing was chosen

This computer's starting modes are what a new session takes for each mode its profile doesn't set: what
`mode.json` says, and for what it doesn't say, normal with no add-on modes, or, where a new user started
with Sova, Delegate with align and vis on.

- **Who is new is decided once.** The first time Sova's server starts on a computer, before it writes
  anything of its own, it decides whether this is a new user, and keeps the answer, either way, in a
  file of this computer's, `<agent dir>/mode-first.json`. It never decides again: deleting a default
  or a profile later doesn't make anyone new. A user is new when the computer holds nothing Sova saved
  for them before: no starting modes (`mode.json`), no default profile, no profiles or helpers of
  their own, no saved new-session model, no chats made in Sova, no record of chats an older Sova
  started or wrote to, and no record of an earlier server start. An empty state folder, a missing
  sign-in token and sessions made only in a pi terminal don't count against it. Where Sova can't tell,
  the user is not new.
- **Existing users keep what they have,** including one who never chose any starting modes: those stay
  normal with no add-on modes. An update changes nobody's starting modes.
- **Each choice stands alone.** The main mode and the add-on modes are separate choices: what the user
  saved wins, and the other stays as it was. Choosing Normal as the starting mode keeps align and vis
  on; saving add-on modes, none included, keeps Delegate. A save writes into `mode.json` only what was
  chosen, so a mode nobody chose is never written there.
- **Only on this computer.** `mode-first.json` never syncs, and since `mode.json`, which does
  (§mesh.sync/profile-documents), holds only what was chosen, no other computer gets these modes from
  it. Starting modes chosen on a linked computer arrive in `mode.json` and win here, as any chosen ones.
- **Where they reach.** A new chat and a project's coding session (§app.project-overseer/coding-mode)
  on a profile that sets no modes, the Claude, OpenAI and DeepSeek profiles as shipped among them, and
  a session that has never switched, one first made in a pi terminal and opened in Sova later
  included. A scratch session takes only vis from them (§app.session-list/scratch). They never reach a
  worker, the merge queue's, a release's or the Overseer's own chat, which set their own, or a
  schedule's or an automation's session (§chat.schedules/automation-file, §chat.schedules/fire), where
  nobody may be there to answer align.
- **The same answer everywhere.** The menu's foot, `GET /api/mode`, the project page's line and the chat
  itself read them through one function, so none says something else than a new session does.

## §chat.mode-menu/how-a-switch-reaches-the-chat — How a switch reaches the chat

`POST /api/mode?path=<session>` switches exactly the chat that file belongs to, and `mode.json` is
not written. A chat this server doesn't hold open (one closed for being quiet,
§app.chat-processes/idle-stop) is opened for it, as a send opens it; a session that can't open (a
TUI holds it, its remote placeholder folder is gone) is refused with why (409), and a file that isn't there is a 404.
The chat then:

- **Typed is the same switch.** `/mode normal`, `/mode delegate` or `/mode create` as a client's
  composer send, without images, is the menu's switch, with its refusals, and nothing reaches the model.
  Every other typed mode command is answered by Sova too (§chat.mode-menu/typed-commands), and the
  menu stays right.
- **Runs Sova's own mode switch** directly (§chat.mode-menu/sova-runs-modes). It leaves a
  **marker** ("Mode → delegate", "Minor mode: align on", "Strict mode on/off") plus the snapshot a
  reopen restores from. The marker renders nothing in the
  thread (§chat.transcript/transcript-items); its history is visible on the Session pane's
  Changes disclosure and the Timeline's change markers (§chat.timeline/rows). The command text
  never goes to the model. There's no reload, so the chat's subagent workers keep running. A chat
  that was never prompted takes the same path (the marker is a deliberate user write).
- **Mid-turn.** The running turn keeps the old mode, and so do messages queued during it
  (follow-ups and steers join that turn). The chat's menu shows an info banner, "Applies after
  this turn.", until the turn settles.
- **Create.** A switch to Create also turns align on (§chat.create-mode/minor-modes), in the same
  step. A chat that doesn't offer Create refuses it (409), and a chat still on code older than
  Create can't take it: the switch fails with its reason, and the mode is unchanged.
- **Can't switch.** If that chat has no modes (its loadout loads no extensions,
  §chat.mode-menu/sova-runs-modes), or another program wrote the session, the chat isn't touched. Its menu shows a warn banner, "This chat can't switch." Only
  the default applies then.
- **Project modes** (§chat.mode-menu/project-modes) ride the same route as `projectModes`, the
  whole set to have on, with `approve: [{id, hash}]` for the approval the user just gave. Turning
  on a mode whose tools aren't approved, with no `approve` entry carrying its current fingerprint,
  is a 409 carrying the mode's fresh row (`needsApproval`), and nothing switches; an unknown or
  broken id is a 409 too. An `approve` entry from anything but the user's own page or the Overseer is refused
  (403, §app.access/your-click), and nothing switches. Turning one off is always allowed, a removed one included, and modes
  that stay on are never checked again. `shown: [{id, dir}]`, optional, names the row the menu showed and that row's folder: another
  mode that has taken the id since is a 409, and nothing switches. Only the version that was checked is turned on: one that
  changes, or gives its id to another, before the switch ends isn't, and the answer is a 409 with the reason while the rest of the
  switch stands. The approval is recorded before the chat's `/mode
  project:<id> on` runs. `GET /api/mode?path=<session>` returns that chat's mode with its project
  rows read now; the chat's `mode` message carries the same rows, an on mode's from the copy it
  runs, never from the files. A remote chat, the Overseer and Sova's special sessions have none.

The mode menu no longer calls `{ saveDefault: true }` (its old `Make {name} the Default` button
did); the route stays for scripts and older pages. It takes both this chat's profile and its
effective subagent profile (its helper pick), with its strict flag and memory type. It checks the new default
first: an unusable library refuses the save before anything is written. The server writes this
computer's default profile, then the older files it keeps written (the default subagent profile,
`defaults.json`, `mode.json`); there is no cross-file transaction. A failure leaves what was already
written as it is and says which default already changed, the mode default included.

It is the same route with `{ saveDefault: true }`, and its refusals are of the
same kind: no `?path=` is a 400 ("saveDefault needs ?path=: it saves that chat's own profile") — the
save takes a chat's own profile, so there has to be a chat, never a write of whatever the file
already says; a body that also names `mode`, `minorModes` or `projectModes` (or a `saveDefault` that isn't `true`)
is a 400, because the save takes the chat's state, never the body's fields; and a session this
server doesn't hold open is a 404.

**Where a chat's mode comes from when it opens.** `bind()` resolves it once, with the rule Sova's
modes use (`resolveChatMode`, `restoreActive` from pi-config `state.ts`): the newest `mode` entry
on the branch that carries a snapshot wins, otherwise this computer's starting modes (`mode.json`,
filled in as §chat.mode-menu/starting-modes says, by one function both use). The server and
the chat's modes therefore always agree, including after a server restart. Nothing is broadcast to other
chats, and nothing watches `mode.json`.

## §chat.mode-menu/prompt-holds-across-turn-starters — The mode prompt holds whoever starts the turn

A chat's system prompt is the same whether its turn was started by the user's message or by an
extension's message: a subagent settling (`subagent-complete`), a team question, an Overseer
wake-up. In particular the chat's `<mode>` section (delegate instructions, minor-mode
biases) is neither dropped nor re-added because of *who* started the turn; it changes only when
the major mode, Delegate routing, a spec-writer route already present in the prompt head, or align
while in delegate changes, and at the first run after a compaction. Spec-writer routing introduced
by a mode note is refreshed by another note instead of rewriting that head. Any other minor-mode
toggle leaves it alone
(§chat.mode-menu/minor-toggle-keeps-prompt).

Why this needs saying: pi builds a user turn's prompt in `before_agent_start`, where the chat's
modes write their block into that turn's prompt sections. Before pi 1.2.0 a turn an extension's
message starts (`sendMessage(…, {triggerTurn: true})`) skipped that hook (from 1.2.0 it runs it
too), and pi's own refresh before the turn's
second request rebuilt the prompt from the session's **base** prompt options, which knew nothing
of extension sections. Left alone, that patched the section out mid-turn (`mode: null` in the
transcript) and back in at the next user prompt — two prompt versions about 3.5K tokens apart —
and the claude-code bridge, which restarts its CLI on any prompt change
(§app.worker-restore/claude-bridge-restart), re-sent the whole conversation at every switch: in
one team session, 22 restarts of up to 220K tokens each.

The rule is kept by Sova's modes (§chat.mode-menu/sova-runs-modes), not the bridge (the bridge cannot change a running CLI's
prompt, and must not guess which prompt changes are benign): it also keeps its block in pi's base
options, so a prompt built without `before_agent_start` (a run the queue's wake starts, a run's
later requests, a rebuild between runs) reads the same prompt. Those options are
reachable only through a command context (`ctx.getSystemPromptOptions`): every `/mode` and
`/align` call adopts the getter. Every time Sova opens a chat (`bind()`, a first open and every
reopen, including after a server restart) it runs Sova's own mode sync, called directly; it switches nothing, writes no entry, shows no notice and leaves
the status alone: it only adopts the getter and puts the session's already-restored mode block
into the base. So every Sova chat has it before its first turn, whether or not it is ever
switched — a chat whose mode is pinned and never touched in this runtime included — and from then
on every switch, every `before_agent_start` and every run start (`agent_start`, after pi may have
rebuilt the base on a tool change) writes the current block there, or deletes it when no mode
block applies. Nothing is written, so it runs on a terminal-live or foreign-written session too.
A getter whose extension runner was replaced is dropped, never retried. A pi terminal has no modes
from Sova (§chat.mode-menu/terminal).

Observable: in a chat with a mode on, a turn started by a worker settling that calls a tool has
no `mode: null` system entry after its tool result, and the bridge does not restart on it; the
prompt the provider receives is byte-identical to the previous user turn's. With the mode
unchanged, the session carries one `mode` section for its whole life: no system entry patches it,
on the first turn, on later turns, or after the chat is reopened.

## §chat.mode-menu/minor-toggle-keeps-prompt — A minor toggle keeps the cached prompt

Turning a minor mode (`align`, `spec`, `vis`, `memory`, or a project's own,
§chat.mode-menu/project-modes) on or off mid-session never rewrites the
prompt the model already has, on any provider; the one exception is align while in Delegate, whose
bridge paragraph in the Delegate block follows the active align. The `<mode>` section's minor blocks stay those of the **head**:
the minor modes the first run after the session's start, or after its last compaction, was built
with. Only models that take mid-conversation system messages could absorb a changed section as a
cheap tail patch; everywhere else (every model without pi's `supportsMidConvoSystemMessages`) pi
folds it into a new head, and the claude-code bridge restarts its CLI
(§app.worker-restore/claude-bridge-restart), so one toggle re-sent the whole conversation uncached
(measured: 53K–180K tokens per toggle).

The tool list is another matter: turning `vis` or `align` on or off does change the
active tools (`vis` adds or removes `vis_guide`, and in Sova's hosted sessions `vis_check` with it,
unless align with the chat's Visuals still wants them, §chat.alignment/visuals; `align` its `align`
tool, and with Visuals on the vis tools too), while the
system prompt stays as it was (neither adds a line to it). That is one tool-set change per
toggle; in the plain TUI, where `vis` used to change no tool, it costs a prompt-cache rebuild. In an ordinary Sova chat, vis also adds or removes `record_tour` and `show_tour` (§app.tours/authoring): these two require vis itself, so align's Visuals alone never keeps them active. A hand-off's baseline scoped presentation is separate from this ordinary-chat loadout.
In a Sova chat vis also adds or removes the Lookbook's `lookbook` tool, in that same one change
(§chat.design-mode/turning-on); align's Visuals alone never brings it. Opening a Lookbook in a chat
with vis already on changes no tool, so its cached prompt holds.
A project mode with tools adds or removes them the same way, one tool-set change per toggle, and
its block still reaches the model as a note, never by rewriting the prompt.

Instead the switch reaches the model as a **hidden note**, one path for every provider: a
`mode-note` custom message (`display: false`, so neither the TUI nor Sova's transcript shows it)
at the switch's next run, taken at that run's start step — beside the user's prompt, or, in a run
an extension's message starts (a worker's report), in that run's first request, after the
extension's message. A run already under way keeps its mode to
its end (§chat.mode-menu/how-a-switch-reaches-the-chat). Switches made between two runs are told
once, as their net change.

- **Turning a mode on** carries that mode's whole block, the text the head would have had (for
  `spec`, with its writer paragraph), unless the block is already in context — in the head, or in an
  earlier note since the last compaction — when the note points back to it instead.
- **Turning a mode off** says the mode is off and its earlier instructions no longer apply.
- **Align writing style.** A change of the align writing style while align is on reaches the next
  run in one hidden note of its own, the same way, even though no minor mode switched
  (§chat.alignment/style); the align block in the head is never rewritten for it.
- **Spec-writer routing.** If spec was enabled by a note rather than included in the head, a later
  change to its configured writer reaches the next run in a new hidden note, even though the set of
  active minor modes did not change. It supersedes the earlier route without resending the whole
  spec guide. A worker-wake run refreshes it too. Clearing the writer explicitly returns drafting to
  the session; the status and the model's instructions must not silently disagree.
- **End review.** In any chat with spec on, whether its block is in the head or came in a note, a
  change of **End review** (§app.settings-dialog/end-review) reaches the next run the same way, in a
  hidden note that replaces what it was told before. A reopened chat is told of a change it had not
  heard of yet. Where the spec block is in the head, its paragraph there is rewritten for the new
  setting as well, so that chat sends its conversation uncached once. A chat whose spec came in a
  note keeps its prompt.
- **Reopen.** The head is persisted additively in the session's `mode` entries (`head`, recorded
  while it differs from that entry's `active.minorModes`; entries Sova writes with `pinEntryFor`
  never carry it) and each note's details record what the model was told. A reopened session, after
  a server restart included, rebuilds the head it started with, replays its notes from history, and
  tells the model any switch it had not heard of yet.
- **Compaction.** The cached prefix is gone anyway: the next run rebuilds the head from the modes
  active then, sends no note for them, and drops from its requests any older note the compaction
  kept in its recent tail, so no guide reaches the model twice.

`memory` has no block and no note either: its guide rides its own view message, and what its switch
changes is the history every request sends from the next turn on (§chat.memory/turn), plus its `zoom`
and `date` tools.

Not covered: `align`, `vis` and project modes with tools also add or remove their tools, and a
tool-set change breaks the cached prefix on every provider and restarts the claude-code CLI, note or
not. A major-mode switch still changes the section, as before, and so does a change of **End
review** where spec is in the head.

Observable: toggling `spec` in a chat on the claude-code provider starts no new CLI (no "restarted"
fold) and the next request's cache read covers the previous context; on any provider the session
records no system entry for a minor toggle (align in Delegate aside), and the provider's system prompt is byte-identical
before and after it. The model draws `vis` fences after turning vis on and none after turning it
off.

## §chat.mode-menu/workers — What a chat's workers get of its modes

Of its parent chat's modes, a worker gets only the minor modes that declare they reach workers
(today `spec`, and each project mode whose file says `workers: yes`), as they are when it starts or
resumes.

A worker is not a chat: it has no mode menu, and its parent's major mode never reaches it
(workers spawn no workers, so neither Delegate nor Create has anything to route there, and Create's
table of contents, lookup and card tool stay with the chat, §chat.create-mode/delegate-parity). Each **minor mode declares
whether it reaches workers** (`MINOR_WORKER` in `pi-config/extensions/mode/minor.ts`, a record
over every minor mode, so a new one cannot be added without deciding): `spec` does; `align`
does not (aligning is a conversation with the user, which a worker doesn't have), nor does `vis`
(its visuals are for the user, and a worker's replies are read by its parent session), nor does `memory`
(it is the chat's own memory of its conversation; a worker starts fresh from its brief, and its report
enters the parent's memory like any other message). So no worker has a Lookbook, and a Lookbook's
design sessions and Creative Director take nothing of the chat's modes (§chat.design-mode/turning-on). A project mode, a personal one or one an extension brings declares it in its own file
(§chat.mode-menu/project-modes), `no` unless it says `yes`; one that reaches workers comes after
spec's block, from the parent's saved copy of it, with its tools when the worker can run commands
(a remote worker gets the block, never the tools), and the worker never reads the project's folder. A worker gets at most 8 modes, built-in and project together.

- **What a worker gets.** While the parent chat has spec on, every worker it starts — pi or
  Claude Code, plain, remote, sandboxed, hosted, or a team member — gets the spec block
  (`spec-mode.md`, byte for byte: the guide's short part) at the end of its system prompt, after its agent type, its role (for a team member not yet briefed) or its brief, and any remote instructions, followed by a short **worker note**: its parent's branch's
  landing makes the drafts official; the brief is its go-ahead; it works in the draft its brief
  names (or says which it started) and records its notes there; it commits only when the brief says
  so, and then only on the brief's branch, never by landing on the default branch; and its final
  report lists each foreign § it updated. The note never tells it to promote. The writing procedure reaches a worker that writes code once,
  with its first census note, its Workers section first, in the note's own words
  (§tools.spec/writing-on-demand). Nothing else of the parent's mode reaches it: no
  Delegate block, no align block, no Delegate+align bridge, and never the spec-writer paragraph
  (a worker can't spawn one). With spec off the worker's prompt carries nothing from the mode.
- **Not everyone.** A team's monitor (no `spec` tool and no file tools) gets no spec block.
- **On its worktree's own agent dir.** A worker there (§chat.worktrees/worktree-config) follows the
  chat that started it too: while that chat has spec on, it has spec in its worker form (the same
  block and note, no writer paragraph); with spec off in that chat, its prompt carries nothing from
  spec. The block comes from Sova, never from its tree's mode files or an older Sova's mode
  extension its `.agent` links (§chat.mode-menu/sova-runs-modes).
- **A snapshot, taken at spawn.** The worker gets the modes the parent has when it starts; a
  later switch in the chat doesn't reach a running worker (§chat.mode-menu/how-a-switch-reaches-the-chat:
  there is no reload). A mode an extension brings is the exception: turning the extension off, or changing it,
  reaches the tools of a running worker at once (§chat.mode-menu/extension-mode-updates). A resumed worker takes the parent's **current** worker modes, exactly as at
  spawn (§app.worker-restore/resume), not the ones it first started with.
- **The card says so.** What a worker was given is recorded with it (its live record and its
  durable record) and shown on its view head (§app.subagents-pane/transcript-view) as
  a quiet chip on its title row reading the mode names (`spec`, a project mode's id; several
  comma-joined), beside
  its status chip. A worker given none, and one recorded by an
  older pi-config, shows nothing.
- **The plan is not a mode.** A worker may also start with its chat's implementing alignment
  in the prompt the chat publishes (§chat.alignment/worker-handoff). That text is not a minor mode: `align` still does not reach
  workers, `minorModes` and the modes chip never name it, and a chat with no worker-scope mode
  publishes the card with an empty mode list. A single worker gets the shortened card plus what was
  turned down, and a team's coordinator gets the whole card (§chat.alignment/coordinator-card); a
  team's members get the member plan line (§chat.alignment/worker-handoff): the builds-to line when
  an implementing plan is handed over, or the reference-only line when the only plan is one the chat
  named for reference; both are tested; a team's monitor and a worker
  on its worktree's own config get none.

- **Nor is the agreed list.** A worker that gets the spec block is also handed its draft's agreed list
  and its promises, when the draft has a list (§tools.spec-agreed/handout). The modes chip never
  names it.

The parent learns nothing new: the chat's modes publish the parent's worker modes, the worker
prompt and the plan's slice on the extension bus (`mode:worker`), the way the sandbox publishes its
state (§chat.sandbox/workers), and the subagents extension appends that text at spawn. It appends
the mode text unread; it hands the shortened card to a single worker and the whole card to a team's
coordinator, hands a coordinated team's members the member plan line (§chat.alignment/worker-handoff),
and records the plan with the worker it gave it to. A parent with no modes and no plan publishes
nothing, and its workers get nothing.
## §chat.mode-menu/reply-shape — Every chat's reply: a short summary, then the full report

Every chat a person talks to carries one paragraph on how its replies are shaped: every main chat,
whatever its major mode (Normal, Delegate or Create) and whichever minor modes are on, none
included, on any provider (Claude Code too), a chat running a playbook (§chat/playbooks) and an
automation's session (§chat/schedules) among them, and the Overseer (§app/overseer), each at the end of
its mode section; and each Project Overseer (§app/project-overseer), which runs no modes, in its own prompt, right
after its rules and before the organization's sections and the operator's extra instructions. It asks for:

- **A short scannable summary first**: the answer, what changed, what needs the user, and any
  warnings or things the agent did not check. Those always sit in the summary.
- **A quick question ends there**: its answer in a line or two and nothing more, with no details
  list and no line on where the agent looked.
- **Anything bigger gets the full report after the summary**: the findings with their evidence,
  as a list or a table when there are several, and one closing line on where the agent looked.

Nothing in a reply is folded or set apart to be skipped: the paragraph sets no word count and no
number of lines, and asks for no `### Working notes` section (§chat.markdown/working-notes). It
was measured against the previous wording on DeepSeek V4.1 Flash before it was adopted. Its words, as the prompt carries them:

```text
# Replies

Open every reply with a short, scannable summary: the answer, what changed, what needs the user, and any warnings or things you did not check. A quick question gets its answer in a line or two and nothing more: no details list, no where-you-looked line. For anything bigger, follow the summary with the full report: the findings with their evidence, as a list or table when there are several, and one closing line on where you looked. When another instruction sets a reply's shape, such as the sentence or two that names a new alignment, follow it instead.
```

- **Never workers or hidden helpers.** No worker gets it, a team member included
  (§chat.mode-menu/workers), so their reports to the agent that started them are unchanged; nor
  does a hidden helper chat (a summarizer, a title writer, the merge thread's internal helpers).
- **Another instruction that sets a reply's shape wins.** With align on, a reply that records an
  alignment is a sentence or two naming the card (§chat.alignment/reply); where the Overseer's or a
  Project Overseer's own reply contract sets a different shape (the Overseer's "Short." and its
  grouped attention list refine it), that contract holds; so does a playbook's own report shape in
  a chat running it. Every other reply takes this shape.
- **Never the Project Assistant or a baton session.** The rule is one rule in one form for the
  user's own chats. Chats that speak to people who are not technical keep their own plain-language
  contracts: the Project Assistant (§app/project-assistant), which talks to a project's owner, and a
  baton session (§app/baton), which talks to outsiders one decision at a time. Neither gets the
  paragraph, since its full report with evidence would push technical detail at them.
- **Never the merge thread, a merge review or a release's chat.** The merge thread
  (§chat.merge-queue/thread) is Sova's machine-facing landing chat, with its own tuned playbook
  format, and its questions reach the user through the merge card; a release's chat (§app/release)
  is machine-facing the same way; a merge review's chat (§app.merge-queue/review) reports to the
  queue. Sova starts each with the reply shape off, so its mode section holds only its mode
  blocks, and none at all with no mode on. None gets the paragraph.
- **The same in every mode.** Turning a mode on or off, or switching the major mode, never changes
  or drops the paragraph.

## §chat.mode-menu/project-modes — A project's own minor modes

A project can ship minor modes of its own in `.sova/minor-modes/<id>/`. A chat working in that
project's checkout offers them beside the built-in ones. Only the user in that chat, or the
Overseer, turns one on.

A project mode is files in the project, not code loaded into Sova: instructions, reference files,
and optionally the project's own command-line tools, all kept in the mode's folder. Only those
files configure it: Sova's settings, `mode.json`, profiles and automations never name one.

- **Which checkout.** The modes come from the checkout the chat runs in: the nearest folder at or
  above the chat's folder that holds `.git` (a repository or a worktree), or the chat's folder itself
  when none does. This is not the main
  checkout that profiles and playbooks read (§chat.profiles/projects): a chat in a worktree sees
  the modes on its own branch. A chat with no local folder (a remote target) has no project modes.
- **One folder per mode.** `<checkout>/.sova/minor-modes/<id>/MODE.md`. The id is the folder's
  name: `^[a-z][a-z0-9-]*$`, at most 30 characters. `MODE.md` opens with a `---` fence of
  `key: value` lines like a playbook's (§chat.playbooks/where-playbooks-come-from: not YAML), read
  strictly: only `description` (required, one line, shown in the menu), `workers: yes|no` (default
  `no`), `tools`, `commands` and `hooks` (each a JSON array; indented lines continue a value;
  §chat.mode-menu/project-mode-commands, §chat.mode-menu/project-mode-hooks). Any other key, a
  repeated key, a bad tool, command or hook or an empty body makes the mode broken, so there is no key that turns a mode on. The
  text after the fence is the mode's instructions: the block the model gets while the mode is on,
  under the heading `# Project minor mode: <id>` and a `Folder:` line with the folder's absolute
  path, against which every relative path in the mode resolves, so the instructions can point at the
  reference files beside them. Every other file in the folder is the mode's own to use.
- **Broken folders.** Sova lists a folder as **broken**, with its path and what is wrong, when its
  id is invalid, its `MODE.md` is missing or doesn't parse (its tool declarations included, and a
  `./` file a tool names that is missing, and a mode with tools, commands or hooks whose folder holds more than 1000
  files or 50 MB: such a mode is approved as its whole folder, so it is kept small), or its
  id is a built-in minor mode's (`align`, `spec`, `vis`, `memory`, or any added
  later). A broken mode can't be turned on. A name clash never replaces the built-in: the two live
  in separate namespaces, so a built-in added later never takes over a project's mode either.
  A personal mode of the same id does replace it (§chat.mode-menu/personal-modes), and a project mode
  replaces an extension's (§chat.mode-menu/extension-modes). One
  broken folder never hides the others.
- **Never on by themselves.** A project mode is on only when someone turned it on in that chat:
  the user, from the chat's mode menu or a typed `/mode` (§chat.mode-menu/typed-commands), the Overseer
  (§app.overseer/tools), or a script or a chat's agent through the mode request; an extension's key is
  refused there (§app.extensions/not-you). Those last two turn on only a version already approved; approving one is the user's own click, or the
  Overseer's turn-on (§app.access/your-click). A mode file has no way to say "on by default". Make Default, like the old default
  Save as default, never stores one and `mode.json` never holds one. A profile, an automation, a project's coding session
  (§app.project-overseer/coding-mode) can't name one. Settings shows none.
- **What is turned on is what was offered.** A turn-on reads the modes afresh. When another mode has taken its id since the
  menu showed it, nothing is switched. When the mode changes, or its id passes to another, as it is being turned on, it alone
  isn't turned on. Either way the menu says why.
- **The chat keeps the version it turned on.** Turning a mode on saves a copy of its `MODE.md`
  (description, `workers`, instructions and its tool, command and hook declarations) and, for a mode with tools,
  commands or hooks, the
  fingerprint of every other file in its folder into that chat's own history. From then on the chat works from that copy and never
  reads `MODE.md` again for it, across a reload, a resume, a server restart and a compaction.
  An edit to `MODE.md` reaches the chat only when the mode is turned off and on again; until then
  its row says it changed since you turned it on (when the menu next opens). The other files are
  not copied: the agent reads them from the folder when it needs them, so an edit to one reaches the
  chat at once. In a mode without tools, commands or hooks that marks nothing changed; in one with them any edit to
  a file in its folder (other than `MODE.md`) changes its fingerprint, so the row says it changed
  and its tools, commands and hooks stop running until it is approved again (below). A mode whose folder is deleted
  stays on, its row saying it was removed from the project, until it is turned off; then its row is
  gone. One whose files turn broken while it is on stays on too, from its copy, and its row says so.
- **Tools.** A mode may declare up to 16 tools, each with a name (`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`,
  at most 32 characters), a description, its parameters (a JSON schema of an object; none by
  default), the command that runs it (an argv: the program is a bare name looked up on the `PATH`,
  such as `node`, `python3` or `sh`, which is the machine's own program and not covered by
  approval, or a `./` path; every element containing a `/` must be a `./` path naming a file in the
  mode's folder, passed as its absolute path, so `scripts/check.js`, an absolute path or `../` makes
  the mode broken) and an
  optional time limit (1–600 seconds, 60 by default). The model sees each as
  `<id with - as _>__<name>` (`release-check`'s `status` is `release_check__status`), so no two
  modes' tools collide. While the mode is on, the model has those tools; turning it off takes them
  away from the next run. A call runs the command in the chat's folder with the call's arguments as
  JSON on its standard input, with `SOVA_MODE_ID`, `SOVA_MODE_DIR`, `SOVA_PROJECT_ROOT` and
  `SOVA_TOOL_NAME` set, in a process group of its own that is killed whole at the time limit or
  when the turn is stopped, and gives the model its exit code, its output and its errors, each
  cut at 256 KB with the cut marked. A `./` file that is a symlink leading out of the mode's folder,
  or any argument holding a `/` that isn't a `./` folder path, is refused at the call and runs
  nothing. In a confined chat or worker the command runs inside that sandbox (§chat.sandbox/mode-tools). Sova loads no code from the project into the chat itself: a tool is a program it runs.
  What Sova says of a mode names a file, folder, link, argument or program in quotes, since whoever made it chose its name: on one line, at most 80
  characters with the quotes, a longer one without its middle, a quote inside it single, and with no control, text-direction or
  invisible character.
- **Approval.** A mode with tools, commands or hooks needs the user's approval before it is first
  turned on, and again whenever what it runs or its folder changes: the declared tools, commands and
  hooks, or any file in the mode's
  folder, at any depth, hidden files included (a symlink counts as the path it points to), except
  `MODE.md` itself. So a script that sources a helper beside it, or a program that imports a
  sibling, can't change under an approval. Editing the instructions in `MODE.md` alone never asks
  again, and a mode without tools, commands or hooks never needs approval. A mode that declares
  neither commands nor hooks keeps exactly the fingerprint it had before they existed, so no approval
  given before is asked again. What you approve is what you saw: the
  approval records a fingerprint of the declared tools, commands and hooks and every file in the folder, and it is refused when the folder changed since the menu
  showed them. Approvals are kept per user in Sova's state root, outside every repo, by checkout
  (a personal mode's by your folder instead, §chat.mode-menu/personal-modes) and mode, the last 8 approved fingerprints each, so switching a branch back to a version already
  approved doesn't ask again. Sova can't tell
  who wrote a file, so this includes modes you or your agent wrote.
  - In the menu an unapproved mode says it asks before turning on. Turning it on opens the approval
    panel in the menu (§chat.mode-menu/menu), showing each tool and the command it runs, with
    **Approve and Turn On** and **Cancel**. Nothing is turned on until you approve. If its tools
    changed while the panel was open, the approval is refused and the panel shows the tools as they
    are now, to check again.
  - Typed, `/mode project:<id> on` turns a mode with tools, commands or hooks on only when that
    exact version is already approved; typing never approves (§chat.mode-menu/typed-commands).
  - When the Overseer turns a mode on, that counts as the approval of its tools and commands:
    nothing waits for you, and the approval is recorded as the Overseer's. It never approves the
    mode's hooks: they stay inactive until you approve them yourself
    (§chat.mode-menu/project-mode-hooks). An approval a script, a chat's agent or an extension gave
    before only your click could stands as it was, and that mode's hooks wait for yours the same way.
  - If any file in the folder changes on disk after its approval while the mode is on, the next
    call of any of its tools runs nothing: it is refused, telling the model the mode's files changed
    and need re-approval, and the row says its tools changed since you approved them. Turning the mode off
    and on again asks for approval of what it has now, and then the calls run.
- **Reaching the model.** A project mode's block reaches the model the same way a built-in mode's
  does (§chat.mode-menu/minor-toggle-keeps-prompt). It is in the system prompt when it was on at
  the session's start or last compaction, otherwise in a hidden note at the next run, after the
  built-in modes' blocks. Because the block comes from the chat's saved copy, a reopened chat
  rebuilds the same prompt byte for byte, whatever the folder holds by then.
- **Workers.** A mode with `workers: yes` reaches the chat's workers the way `spec` does
  (§chat.mode-menu/workers): its block from the chat's saved copy, after spec's, and its tools from
  that copy when the worker can run commands (it has `bash`). A worker that can't, and a worker on
  a remote target, gets the block without the tools; a worker on its worktree's own agent dir gets
  neither from the parent (§chat.worktrees/worktree-config). In a worker the tools refuse
  as in the chat when its files changed since its approval, and run under the worker's own confinement. A
  worker never reads the folder, and never turns a project mode on itself: it is refused with "a
  worker gets its project modes from the session that started it". A chat hands its workers at most 8 modes, built-in and project
  together.

A mode an extension brings has this format and these rules, but for where it is kept, its approval and what an
update does to a chat that has it on (§chat.mode-menu/extension-modes, §chat.mode-menu/extension-mode-updates).

Not covered: a pi terminal has no project modes (§chat.mode-menu/terminal).

## §chat.mode-menu/project-mode-commands — A project mode's commands

A project mode may declare commands: programs of the mode that you, a script and that chat's agent
can run by name while the mode is on in a chat, without asking the model.

- **Declaring one.** `commands` in `MODE.md` is a JSON array of at most 16 commands, each with a
  name (the tool-name rule: `^[a-z][a-z0-9]*(_[a-z0-9]+)*$`, at most 32 characters, unique among the
  mode's commands), a description, its parameters (a JSON schema of an object; none by default),
  `run` (an argv under exactly the rules of a tool's command, §chat.mode-menu/project-modes) and an
  optional time limit (1–600 seconds, 60 by default). A bad one makes the mode broken. Its id is
  `mode.<mode id>.<name>` (the `release` mode's `release_check` is `mode.release.release_check`).
- **Running one.** `node scripts/sova.mjs run mode.<id>.<name> --session <chat> [--<param> <value>]…`
  from a checkout, in a terminal or a script (§app.commands/cli: the installed `sova` launcher runs no
  commands), or the chat's agent from its own terminal the same way. It is `POST
  /api/mode/command?path=<chat>` with `{ mode, name, args }` (the catalogue entry `chat.mode-command`).
  It runs exactly as the mode's tools run: in the chat's folder, with the arguments as JSON on its
  standard input (any JSON object, at most 1 MB: unlike a tool call's, they are not checked against
  the declared parameters, so the program checks its own), `SOVA_MODE_ID`, `SOVA_MODE_DIR`, `SOVA_PROJECT_ROOT` and `SOVA_TOOL_NAME` (the
  command's name) set, in a process group of its own killed whole at its time limit, with the
  chat's own environment, which is the reach an approved tool has. The answer is its exit code, its
  output and its errors, each cut at 256 KB with the cut marked; a program that ran answers even
  when it failed. `node scripts/sova.mjs list --session <chat>` lists the commands of that chat's modes that are on,
  and Sova's record of who ran what names each run by its `mode.<id>.<name>` id.
- **When it runs nothing.** It runs from the version of the mode the chat turned on, never from the
  folder's `MODE.md`, and only while all of these hold, each checked at every run: the mode is on in
  that chat; the chat isn't a worker (a worker is refused for being one, "this chat is a worker.",
  whatever its own branch has on); its sandbox isn't On; that version is approved now (by you or
  by the Overseer); and no file in the folder changed since. Otherwise it answers with a sentence
  saying which, and runs nothing. A chat runs at most 4 of its mode commands at once: a fifth is
  refused with a sentence to try again when one finishes. A chat open in a terminal (live) can't
  run one through Sova, as it can't be switched.
- **Who may call.** This machine's own door: a mesh peer needs the `full` grant for it, whatever it
  may do with the chat otherwise (§mesh/peers).

## §chat.mode-menu/project-mode-hooks — A project mode's hooks

A project mode may declare hooks: programs of the mode that run after something happened in a
chat that has the mode on. They report what already happened; they never block, delay, change or
answer anything, and they never send a message into a chat.

- **Declaring one.** `hooks` in `MODE.md` is a JSON array of at most 8 hooks, each `{ "on", "run" }`
  and an optional time limit (1–600 seconds, 30 by default). `on` is `turn.started` (a reply
  started) or `turn.ended` (a reply finished, however it ended: stopped and failed ones too); any
  other value makes the mode broken. `run` is an argv under exactly the rules of a tool's command.
  Events of the whole project (a session created, renamed, tagged or archived in the checkout) and
  a chat's attention are not offered yet.
- **When it runs.** Only on a turn that runs in that chat while Sova hosts it: never when the chat
  opens, is restored, reloads onto new code or is resumed, and never in a worker or in the plain pi
  terminal. It runs after the event, without making anything wait for it. It gets the event as JSON
  on its standard input, `{ "event", "sessionId", "at", "mode" }`, and `SOVA_MODE_ID`,
  `SOVA_MODE_DIR`, `SOVA_PROJECT_ROOT` and `SOVA_HOOK_EVENT`, in the chat's folder, in a process group
  of its own killed whole at its time limit or when the chat closes.
- **No credential in its environment, but not walled off.** A hook's environment holds only the
  basics (`PATH`, `HOME`, `USER`, the locale, `TERM`, `TMPDIR`, …) and those four: none of the
  chat's own variables and no Sova address, key or token, so a hook gets no Sova credential in its
  environment. It is not walled off from Sova: like any program you run outside a sandbox, a hook
  can still read Sova's operator token file from disk under `HOME`, and a program that sends that
  token as Sova's cookie is taken for your own page, so it could approve hooks.
- **Approval.** Hooks are part of what you approve (§chat.mode-menu/project-modes), and they need
  your own approval: when it was turned on with an approval that isn't yours (the Overseer's, or one a
  script, a chat's agent or an extension gave before only your click could approve a project tool,
  §app.access/your-click), its tools and commands work but its hooks
  stay inactive, and the mode's row says "Hooks need your approval" with **Approve Hooks**, which
  approves that exact version (refused, like a stale approval, when it changed since the row was
  drawn). **Apply and Approve** on a project overseer's Settings change card that grants a mode records your
  own approval of the version it lands (§app.project-overseer/settings), under the same page-only rule.
  Only you approve hooks, from Sova's own page on this machine: an approval of hooks sent by
  the Overseer, by a chat's agent with its chat's key, by a script or extension sending Sova's token,
  or through a mesh peer is refused. The Overseer's turn-on still approves a mode's tools and commands;
  the others can give no approval when turning a mode on (§app.access/your-click), and one they gave
  earlier is kept as theirs. Either way its tools and commands run, its
  hooks wait for yours. Telling your page from a script is a heuristic (the
  page sends Sova's token as its cookie, a script as a header): a program holding the token can
  present it as the cookie, which is the token-on-disk limit above. Each run
  checks, as a command does, that the chat isn't a worker (a worker's hook is skipped for being
  one, whatever its own branch has on), that the mode is on with that version, the sandbox
  isn't On, nothing in the folder changed, and that you approved that version.
- **Bounded.** A hook never runs twice at once: an event while it runs leaves at most one more run
  waiting. Each hook runs at most 10 times in any 10 minutes, per hook, in each chat (a mode's 8 hooks may
  each run 10 times): past that its runs are skipped,
  never saved for later, the mode's row says "Hooks paused: a hook ran 10 times in 10 minutes.",
  and it runs again once the 10 minutes allow. A hook that fails, times out or is skipped writes one
  line to the chat's log and nothing else: the chat, its transcript, the model and its queue never
  see it.

## §chat.mode-menu/personal-modes — Your personal modes

Beside a project's own modes, you can keep minor modes of your own, in one folder of yours, and
every chat that offers project modes offers them too, in every project.

- **Where.** `<state root>/minor-modes/<id>/MODE.md` (`<agent dir>/sova/minor-modes/` by default,
  §app.harness/agent-root), the state root of the server that started the chat, so a worker on its
  worktree's own agent dir reads the same folder and a hermetic server has a folder of its own. One folder per mode, in
  exactly a project mode's format and rules (§chat.mode-menu/project-modes): the id, `MODE.md`'s
  fence and body, tools, commands (§chat.mode-menu/project-mode-commands) and hooks
  (§chat.mode-menu/project-mode-hooks), broken folders, the saved copy a chat works from, and how
  its block reaches the model and its workers. Its `Folder:` line and `SOVA_MODE_DIR` name its own
  folder; `SOVA_PROJECT_ROOT` is still the chat's checkout, where its programs run, and for its tool in
  a worker the worker's checkout, worked out at each call, never Sova's own code.
- **Where it is offered.** In every chat that offers project modes, whatever its checkout, in the
  menu's "Your modes" group (§chat.mode-menu/menu); a chat that offers none (a remote chat, the
  Overseer, Sova's special sessions, a chat whose folder is no checkout) offers no personal mode either.
  A chat's copy of a mode is a personal one when it was taken from your folder; a personal mode that
  is on but no longer offered still lists under "Your modes".
- **Approval** is a project mode's, with the same fingerprint, panel and rules: a mode with tools,
  commands or hooks needs your approval before it first turns on and again when what it runs or its
  folder changes, and only you approve its hooks. Its approvals are kept for your folder (its real
  path, in the same store, the last 8 versions, as a checkout's), so one approval holds in every project.
- **Yours wins.** A personal mode whose id is also a project's mode is one entry: yours, in the
  menu, a typed `/mode project:<id>`, the trigger, the workers and every request naming the id. The
  project's mode of that id is not offered in that chat. Yours wins over a broken project folder of
  the same id too, and a broken folder of yours replaces the project's working mode, its row saying
  why it's broken. A built-in mode's id stays reserved: a
  personal folder named `align`, `spec`, `vis`, `memory` or any built-in added later is broken, as
  a project's is, and never replaces the built-in.
- **Always offered.** Sova runs every chat's modes (§chat.mode-menu/sova-runs-modes), so no setting
  hides personal modes: wherever project modes are offered, yours are too. A personal mode's row says
  it was removed only when its folder is gone.

## §chat.mode-menu/extension-modes — Modes an extension brings

An extension can bring minor modes with it (ext-contract-v1.30): `modes` in its description names up to 8 folders
inside the extension, each a mode in exactly a project mode's format and rules
(§chat.mode-menu/project-modes): `MODE.md`'s fence and body, tools, commands
(§chat.mode-menu/project-mode-commands) and hooks (§chat.mode-menu/project-mode-hooks). The mode's id is that
folder's name.

- **Where it is offered.** In every chat that offers project modes, in every project, while the extension is
  active (§app.extensions/loader): in the menu, under the extension's title (§chat.mode-menu/menu), and typed as
  `/mode project:<id>`. A mode is off until someone turns it on in that chat, by the ways and refusals of a
  project mode; no extension's key turns one on, its own included (§app.extensions/not-you). Nothing in the
  extension can turn it on by default. Turning one on uses what is offered at that moment
  (§chat.mode-menu/project-modes), so an extension added since the chat opened counts, and is refused while the extension reads Changed; one that is on then can still be turned off.
- **Two approvals, once each.** You approve the extension when you add it; the review names each mode, "Brings the
  mode {id}: it runs {n} tools, {m} commands and {k} hooks", with the command line of each, and its row in Settings →
  Extensions says "Brings the mode {id}." or "Brings the modes {ids}." The first time you turn on
  any mode an extension brings, it asks once more, in the mode menu's own panel: one with only instructions too, unlike a
  project's, whose panel then says that it gives the model instructions and runs nothing. No mode of an extension is
  on in a chat without that approval. It holds in every project and every chat, so the panel ends "If other chats had {id} on,
  this approval turns it on again there." (§chat.mode-menu/extension-mode-removed). It is kept under the extension's name, never its folder.
- **One id, one mode.** An id is one entry in a chat. Yours wins over a project's, and a project's over an
  extension's; between two extensions, the first on the list has it. The mode that isn't offered says so in
  the review and in the menu: "Another mode named {id} is used instead." A built-in mode's id stays reserved: such a
  folder is left out, as is a broken one, one over a project mode's size limit (whether it runs anything or not) and one with a link that leads
  outside the extension's approved code (§app.extensions/whole-folder-approval), with the reason in the review.
- **Its folder holds code, never data.** Every file in it is part of what the mode's approval covers: its instructions,
  unlike a project mode's, and logs and libraries too. So a file written there, by the mode itself included, stops the mode until you approve again. What the extension or
  its mode writes belongs in the extension's data folder (§app.extensions/program).
- **Where its programs run.** Its `Folder:` line and `SOVA_MODE_DIR` name its folder as it is now;
  `SOVA_PROJECT_ROOT` is the checkout of the chat, or of the worker, that called.
- **Workers.** One with `workers: yes` reaches the chat's workers as a project mode does
  (§chat.mode-menu/workers), and a worker on its worktree's own agent dir gets none, as before.
- **Where there is none.** A chat that offers no project modes (a remote chat, the Overseer, Sova's special
  sessions) offers none of these either, and no profile, automation or default can name one.

## §chat.mode-menu/extension-mode-owner — A chat remembers the extension its mode came from

A chat that turns on an extension's mode remembers the extension's id, never its folder or path. So the chat goes
on with the mode wherever the extension lives.

- **Moving it.** Once you point the extension at another folder and approve it (**Choose Folder**,
  §app.extensions/loader), open chats, reopened chats and helpers run the mode from the new folder, with no switch
  off and on and no second approval of the mode.
- **Worked out at each call.** Every call of the mode's tools, commands and hooks looks up the extension by its id
  and runs only when it is active and its code as it stands is approved. A saved copy in a chat is never enough to run
  anything.
- **Another extension never inherits it.** A chat's mode belongs to that one id. A project's mode, yours, or another
  extension's of the same name never takes its place in a chat that has it on.
- **Project and personal modes are unchanged:** they keep the rules of §chat.mode-menu/project-modes and
  §chat.mode-menu/personal-modes, folder and fingerprint included.

## §chat.mode-menu/extension-mode-updates — When an extension with a mode changes, goes off or comes back

What happens to an extension happens to its modes, in every chat that has one on: open, reopened, and the helpers
they started. A mode applies in a chat or a helper only while its extension is on and your present approvals hold the very
version that chat or helper has.

- **It changed, not approved yet.** Once the extension reads Changed (§app.extensions/loader), its modes' tools,
  commands and hooks run nothing, everywhere. A tool's call is refused, telling the model that the extension changed, which
  file did (§app.extensions/whole-folder-approval), and that it waits for your approval in Settings → Extensions. Every file's size and times are compared
  again just before a tool's, command's or hook's program starts, so an edit made while the call was being checked runs nothing. The mode stays on, with the instructions you approved, and
  its row says why its tools are paused.
- **You approve the update.** That one approval covers its modes too. Each mode you had approved stays approved at its
  new version, one that had only instructions and now has tools included: the review names what it runs now. An approval that couldn't be written approves
  no mode either: each stays as it was. A mode
  never approved gains nothing from an update, whatever it now brings: nothing of it runs, and it still asks when you
  turn it on. The review says of each you had approved: "You approved it before, so approving this covers it too: it is on
  again in every chat that had it on." Hooks that waited for you
  (§chat.mode-menu/project-mode-hooks) still wait. Every open chat with the mode on moves to the new instructions,
  tools, commands and hooks by itself, for its next turn, with a hidden note telling the model what changed. Nobody
  turns the mode off and on. An update approved during a reply waits for that chat's next turn: until then a tool it changed
  refuses there, and one in the same form runs the updated program.
- **In development mode** (§app.extensions/dev-mode) the edit Sova accepts by itself does what your approval of an update does:
  a mode you had approved moves on in every chat and helper as above, one you never approved still asks, and hooks that waited for you still
  wait. A tool, command or hook called right after an edit waits up to 8 s for Sova to accept it, then runs the edited program.
  Only past that is it refused, saying the extension was edited a moment ago and to try again. When Sova has already found that it can't take the edit,
  the call is refused at once, with the reason the row gives. **Stop** ends a tool's wait at once. The old code never runs meanwhile.
- **A helper already at work** keeps the tools it started with. A call runs the updated program while the extension
  still offers that tool in the same form: the same name, description and parameters. Otherwise it runs nothing and
  says to start a new helper. Its instructions stay those it started with.
- **Only the last 8 approved versions of a mode are kept,** each edit to it accepted in development mode being one. A helper whose own version is older has nothing of the mode any more, and
  needs a new helper; a chat's moves to the approved version at its next turn, and while the extension reads Changed has nothing of it
  until you approve.
- **Turned off, or removed.** Its modes stop at once. In a chat the next call of its tools runs nothing. A reply already being
  written keeps the mode's instructions until it ends; from the next turn the model has neither tools nor instructions, with a note that the mode is off; the menu no longer lists it. An open chat's mode button drops the name within the page's 15 s look at its extensions; a
  linked computer's chat does once you open its menu or send a message there. A chat reopened meanwhile, and a helper started or resumed meanwhile, gets nothing of it. A helper already
  running has its tools refused at once, and at its next step is told that the extension is off, so the mode no longer applies, and to stop following it. The words come
  with its next tool result, or in a hidden note with the next message it is sent. It is told the same way to follow the mode again,
  but only once the mode applies again and the very version it was given is approved; otherwise its tools stay refused, and
  the approved version needs a new helper. The words it has already read stay in its conversation: Sova can tell it to drop them, not
  take them back.
- **Turned on again.** Off is withheld, not forgotten: each chat that had the mode on has it on again from its next
  turn, at the version now approved, and its mode button says so as it follows the extensions; a sleeping chat's says it once the
  chat wakes. If you turned on another mode of the same id there while the extension was off, that
  one has taken its place in that chat for good.
- **Removed, then added again.** Its modes wait for your approval (§chat.mode-menu/extension-mode-removed).
- **The mode went away.** An approved update that no longer has the mode leaves a chat's row saying so, with nothing running,
  until it is turned off there. A helper already running is told that the extension no longer has the mode, never that
  the extension is off.
- **Folder Not Found** and **Needs a Newer Sova** are off, for a mode.

## §chat.mode-menu/extension-mode-removed — After an extension with a mode is removed and added again

**Remove** forgets that you approved the extension's modes. So nothing of a mode from before a Remove comes back by itself, in
any chat or helper, whatever is added later under the same id: the same extension, another version, one that is edited
afterwards, or one that lacks the mode or has it broken.

- **It waits.** Each chat that had the mode on still remembers it, but its mode button doesn't name it, and the model has neither its
  instructions nor its tools. Its row in the menu is off and reads "Waits for your approval: it runs {n} tools. Approving it
  turns it on again in every chat that had it on." (only instructions: "it gives the model instructions"). While the new
  extension reads Changed, the row says that instead. When the new extension lacks the mode or has it broken, there is no row.
- **One approval, every chat.** Approve it in any chat's menu and it is on again, from the next turn, in every chat that had it on, at
  the version you approved. The Overseer's turn-on approves it too (§app.overseer/tools). It is said where the approval is asked, in
  the menu's panel and in the refusal another caller gets: "If other chats had {id} on, this approval turns it on again
  there." Other open chats' mode buttons say so at once, a sleeping chat's once it wakes.
- **Approving an update** of the new extension brings the mode back only if you had approved the mode since the Remove.
- **During a reply.** The reply being written keeps the instructions it began with, but a tool of the removed version runs
  nothing, even when the new one has it in the same form. It runs again only if you approve that very version.
- **A helper already at work** stops for good unless you approve the very version it was given. One that made no step while the
  extension was gone is told why the mode no longer applies: it isn't approved, or the extension no longer has it.
- **Dropping it.** Switching other modes in a chat leaves the waiting one waiting. `/mode {id} off` drops it from that chat
  (§chat.mode-menu/typed-commands). **Approve Hooks** approves nothing for it.
- **On the page.** An open chat's button follows the page's 15 s look at its extensions. After a Remove and an Add between two looks it can
  go on naming the mode until you send a message there or open its menu; nothing of the mode runs meanwhile.

## §chat.mode-menu/memory-panel — The memory row and its Memory type panel

The `memory` row is in a chat's minor modes only while that chat's `mode` message carries `memory`
(its type, and the size Settings gives that type, which a chat whose runtime can run memory sends, §chat.memory/where);
a chat whose message has none lists the other minor modes and no memory row. Where it is listed in a chat on
an Antigravity model, the row is shown `aria-disabled`, its description "Not in Antigravity chats:
memory rewrites what the model is sent, and agy keeps the conversation itself.", with no chevron
(§app.antigravity-provider/lifetime). It is the last minor
row, after `vis`, a checkbox like the others: clicking it turns memory on or off and keeps the
menu open. Its description is the chosen type's row description and, while memory is on, its detail
line names the type ("UniiChat — by Victor Taelin", "Zoomable compaction — Sova").

- **The panel.** A chevron button at the row's right end (a `menuitem` beside the checkbox, never
  inside it, named "Memory type", with a 44px target, next in the roving focus) swaps the menu for
  the **Memory type** panel in the same popover, the Profile picker's pattern: a Back header
  titled "Memory type", then, under a **Type** label, one `menuitemradio` row per type — its name, its author ("by Victor
  Taelin", "Sova") and its one-line description, the chat's type checked. That is all the panel
  holds: no link and no size (each type's Summary size is Settings → Memory's, §chat.memory/settings;
  the design write-up is linked from its help card, §chat.memory/help). The chevron's description
  reads "Choose this chat's memory type".
- **Scrolling.** The rows scroll between the Back header and the foot, which stay put, as in the
  Profile picker, so on a short window (or in the phone's sheet) no row is ever cut off.
- **Picking** a type posts `{ memory: { type } }` for this chat (§chat.memory/choice) and keeps the
  panel open; the check moves when the chat's `mode` message says so. The foot line reads "This chat only. Kept while memory is off." While a pick is saving
  the rows are `aria-disabled`; a refused pick shows "Couldn't change memory." with the reason, and
  the choice is unchanged.
- **New chats' type.** The menu saves no memory type for new chats: a profile holds none, so
  Update {name} saves none and memory never counts as a difference (§chat.mode-menu/menu). The type
  new chats start with is `mode.json`'s (`GET /api/mode`'s `memory`), as last saved.

## §chat.mode-menu/strict — strict: Delegate or Create without edit and write

`strict` is a per-session flag that, while the chat is in Delegate or Create, takes the `edit` and
`write` tools away from the orchestrator.

- **Only those two.** `bash` and every other tool stay, and the Delegate instructions read the same
  with strict on or off: the prompt never mentions it. `edit` and `write`, if the chat had them before,
  come back where they were when strict goes off or the chat leaves both, and nothing else moves: a
  tool that arrives while strict is on, such as `project_verbs` (§app.project-services/tool-offered),
  stays with no second tool change, and a tool removed while strict is on stays removed. Moving
  between Delegate and Create keeps them away.
- **In the normal mode** the flag is kept and does nothing; switching to Delegate or Create applies
  it, and a session restored in either with strict on applies it on open.
- **Setting it.** `/mode strict on|off`, per session like the rest of the mode, with a transcript
  marker ("Strict mode on" / "Strict mode off") and a notice that adds "(edit/write removed from the
  orchestrator)" or "(edit/write restored to the orchestrator)" when it applied at once. It is off
  by default; `mode.json`'s `strict` sets what new sessions start with. The menu saves no strict
  flag for new chats (Update {name} saves none: a profile holds none). There is no launch flag for it.
- **Shown.** The web
  mode menu shows it read-only in its foot (`strict: off|on`, §chat.mode-menu/menu); the trigger's
  label never names it.
- **Sova never sets it.** A switch from the menu can't carry it, the Overseer leaves it as it is
  (§app.overseer/hosting), and a project's coding sessions never set or offer it
  (§app.project-overseer/coding-mode). A worker is never strict.

## §chat.mode-menu/delegate-teams — Delegate: split first, then a team or separate workers

In Delegate and Create, the instructions tell the orchestrator to split the work first, and how to
choose between a team (`team_create`) and separate workers (`agent_spawn`):

- **Split first.** It breaks builds and multi-part investigations or test runs into parts and starts
  everything that can run now. Landing order, plan steps and separate alignments don't set build
  order.
- **What holds a part back.** A part waits, with no team for it, only if it needs another part's
  finished output. Stacking on code or an interface still being written isn't that: it is a reason
  for a team.
- **Asked for a team.** When the user asks for a team, the orchestrator always starts a real team
  with `team_create`.
- **Unasked, a team.** Without being asked, it starts a team when parts change the same files or
  interfaces, stack on each other, feed each other findings, or have a checker sending findings
  straight to builders. A build of related parts gets that checker from the start.
- **Shared files.** It never fences shared files with don't-touch lists or owned paths: teammates
  coordinate by message. `/team`'s planning text asks for declared `ownedPaths` only for files
  members don't share, and they stay advisory, not a lock.
- **Separate workers.** Otherwise, focused jobs where a wrong guess about overlap costs little go to
  separate workers with `agent_spawn`, in one batch. One focused job, such as a single fix or
  question, is one worker. The align planning worker (§chat.alignment/model), the align reviewer
  (§chat.alignment-review/route) and the spec writer stay single separate workers, as before.
- **Any doubt.** Anything else, or any doubt, is a team, and an unrelated concern with parts of its
  own gets its own team.
- **The tools say the same.** `team_create`'s guideline, which a main chat reads in `team_ops`'s guide for
  create (its description says to read an op's guide before the op's first use), says to use a team when the user asks for one, or when parts change the same files or
  interfaces, stack on each other, feed each other findings, or have a checker sending findings
  straight to builders. `agent_spawn`'s says to use it for one focused job, or a batch of focused
  jobs that don't depend on each other.
  `team_ops`'s description and `team_create`'s own text say Sova adds a coordinator and a monitor to
  every team, so the chat names only the members who do the work, and each team runs 2 more workers than it names, so small
  independent jobs are cheaper as separate workers; members share the filesystem and agree shared
  files and interfaces by message; a member's `team_ask` goes to its coordinator, or to the chat
  while no coordinator is live; `ownedPaths` is optional, paths only that member edits, never
  shared files; only the coordinator sees teammates' tasks, so its brief says who the member works
  with and on what; and every member names its work kind, which picks its model
  (§teams.defaults/member-kinds). `team_add`'s text, `/team`'s planning message and Delegate's
  instructions (and their variant for a chat with no helper profile) say to name a kind too.
- **Turned-off models are never named.** Delegate's instructions, and the spec writer's, the
  alignment reviewer's (§chat.alignment-review/route) and a team's texts for its coordinator,
  monitor and members' kinds (§teams.defaults/member-kinds, §teams.defaults/coordinator), never
  name a model turned off in Settings → Models (§app.settings-dialog/models), nor give spawn
  arguments for it. A profile line whose fallback is turned off reads as one with no fallback
  ("…; no fallback."; the spec writer's "…; no fallback — if it fails, ask the user."). A
  turned-off primary reads "This is the configured FALLBACK: the primary is turned off in the
  user's model settings. …", and with no fallback that can run, "NO AVAILABLE WORKER (the primary
  is turned off in the user's model settings; no fallback is set)." A model that can't run for another reason (not offered, not
  verified, an effort it doesn't take, out of usage) keeps its name and reason. Sova's notices to
  the user name it in full.
- **A refused model the user named.** A backend, model or effort the user names for a task wins
  over the profile. Delegate's instructions (and their variant for a chat with no helper profile,
  "that choice wins;") go on: "the user's model settings still apply at spawn: when they refuse a
  model the user named, search agent_models again with the user's own words (it lists only allowed
  models): exactly one allowed match, start on it and tell the user which copy you used; several
  or none, ask the user, listing only allowed models." A spawn, `team_create` or `team_add`
  refused because its model is turned off says the same in its refusal, after the policy's
  sentence (§app.settings-dialog/models), and adds that a model a subagent profile routed keeps its
  own rule. That rule stands: retry once on the fallback listed for the profile, else ask the
  user which model to use, with the reason, never one of the agent's own. Under a profile, this is
  the only case where an agent moves a refused spawn to another model on its own.
- **Plan steps.** What asks an agent for a plan's steps never asks for them in order; it asks which
  can run at the same time. That holds for an alignment's approach steps (§chat.alignment/document),
  in the `align` tool, its import file and the align block, and for a feature chat's plan
  (§app.project-assistant/feature-chats).
- **The docs say the same.** The Delegate and Teams pages (§site.docs/delegate, §site.docs/teams)
  give these reasons for a team, and the Delegate page says the agent splits work first.
- **Teams themselves.** Every team gets Sova's coordinator and monitor, on the models the chat's
  subagent profile names or else the chat's own (§teams/defaults), and the limits of 24 running workers per
  chat and 24 seats per team still hold (§app.teams/running-limit, §app.teams/seats).

## §chat.mode-menu/team-briefs — Who writes a team's briefs, and what the chat is told

Every team's texts say the same one way: `team_create`'s and `team_add`'s descriptions and
guidelines, `/team`'s planning message, Delegate's instructions (their no-helper-profile variant
included) and the member's own `prompt` field say a team's members are named with their roles and
the team's coordinator writes each brief and starts it; none asks the chat to write a
self-contained prompt for every team member, none mentions an on/off setting, and a member's `prompt`
is optional (a member named with a prompt starts with that task as before; a member named with a
role alone waits role-only for its brief). A team that builds from an agreed list sends every task
the chat wrote to its coordinator and never refuses a supplied prompt (playbook runs need it).
`team_create`'s `objective`
field has one short description saying the coordinator has not seen the conversation and the
objective must carry what the team needs, without repeating the checklist. A separate worker's
prompt is still the chat's and still self-contained.

**What the chat is told to put in the objective.** The team-start instructions Delegate carries
(which Create shares) and the same paragraph added once to every other main chat's prompt tell a
chat that when it creates a team it names each member with a role and no prompt, because the
team's coordinator writes each member's brief and starts it. The coordinator has not seen this
conversation, and every member carries the objective, so the objective stays short: the goal, what
done looks like, how to check it, where to work and what must not be done; files to read are named by
absolute path. The instructions say: Copy the user's decisions and limits word for word under "The
user said:", and keep anything you add or assume outside it. Add what applies: findings, attempts,
what was turned down and why; open questions and who decides. The chat checks
the objective against the user's limits before it creates the team. Before adding a member, it
tells the coordinator what is new and why with `agent_steer`. This paragraph reaches every main
chat (main chats only, never a worker's prompt), added once in its mode section, including chats
outside Delegate and Create.

**The `/team` message.** `/team <objective>`'s planning message says the same about roles and
briefs, and adds one unconditional line: the team's coordinator has not seen this conversation, so
the objective above is only what the user typed; before passing it on, add what the instructions
on creating a team ask for. The objective itself is never truncated (§app.teams/objective).

A team that builds from an agreed list still says so in `team_create`'s answer and in the chat's
own procedure, `AGREED.md` (§tools.spec-agreed/every-spec-chat, §app.teams/briefing): its tasks go
to its coordinator, which divides the promises before anyone builds, then briefs members.

## §chat.mode-menu/typed-commands — Mode commands typed in a chat

Sova runs every chat's modes (§chat.mode-menu/sova-runs-modes), so a mode command typed in a chat's
composer is answered by Sova itself: it never reaches the model or a pi extension, and it does
exactly what the menu's same switch does, with its refusals (§chat.mode-menu/how-a-switch-reaches-the-chat).

- **`/mode normal|delegate|create`** switches the major mode, as before.
- **`/mode <minor>`** toggles a built-in minor mode and **`/mode <minor> on|off`** sets it; **`/align
  on|off`** does the same for align. `/mode memory on` is refused with "memory is turned on from a
  Sova chat's mode menu" (§chat.memory/where); `/mode memory off` works.
- **`/mode project:<id> on|off`** (or without `on|off`, to toggle) does the same for a project mode or
  one of your personal modes (§chat.mode-menu/personal-modes) or one an extension brings
  (§chat.mode-menu/extension-modes); the bare id works too when no built-in
  mode has that name. A broken one is refused with its problem. One with tools, commands or hooks,
  and any mode an extension brings, turns on only when that exact version is already approved; otherwise it is refused, pointing at
  the mode menu: typing never approves. The bare name of an extension's mode this chat had on, while the extension is off or the mode waits
  for your approval (§chat.mode-menu/extension-mode-removed), answers as `on` does and never turns it off; `off` drops it.
- **`/mode strict on|off`** (§chat.mode-menu/strict) and **`/mode subagents <id|name>`**, which pins
  this chat's helpers to a profile this computer lists (a library profile, named as screens show it,
  or a built-in one, §chat.subagent-profiles/builtins) by id or name, as the Overseer's
  `subagent_profile` does (§chat.subagent-profiles/overseer): only the helpers move. Any other name,
  `off` included, switches nothing and says "No profile is named "{name}"; the profiles here are
  {names}.".
- **`/review plan|implementation [al_N]`** asks for an adversarial review (§chat.alignment-review/tui).
- **Anything else**, bare `/mode`, `/mode status` and `/mode default` included, switches nothing and is
  answered with the usage line (`Usage: /mode [normal|delegate|strict on|strict off|subagents <profile>|`
  each minor mode with `[on|off]`, then `<project mode> [on|off]|project:<project mode> [on|off]]`;
  `create` is accepted though the line doesn't name it); `/align` with anything but `on|off`
  (bare, `status`, `export`) is answered with "Usage: /align on|off".

What it leaves is the menu's: the "Ran" row (§chat.slash-commands/in-the-thread), the same marker and
toast, the menu following at once, and mid-turn the same "Applies after this turn." A refusal says
why and changes nothing. The composer's slash menu lists `mode`, `align` and `review` (only while the
chat's review flag is on), each with its description, in every chat that has modes; the Overseer's
stays as it is (§chat.slash-commands/in-the-thread).

## §chat.mode-menu/terminal — From a terminal

A pi terminal session has no modes from Sova: no major or minor mode, no Delegate or Create, no
align, spec census, vis, memory, project or personal modes, and none of the old terminal surfaces
(the palette's Mode category, bare `/mode`, `/mode status`, `/mode default`, the `alt+m`, minor-mode
and `alt+a` shortcuts, the alignments viewer, the footer's mode status and the `--major`/`--minor`
launch flags). A chat's modes are Sova's: its mode menu (§chat.mode-menu/menu) and the mode commands
typed in it (§chat.mode-menu/typed-commands). A session's saved mode stays in its file as it was, so a
session that was opened in a terminal has its modes again when Sova opens it.

Sova ships no pi mode extension: a terminal has no modes at all, and `/mode` is no command there.
`pi-config/extensions/mode/` holds the mode texts, settings and modules Sova's modes use; it is no
pi extension (it has no entry point pi loads), the installers link no `mode` into the pi folder and
remove a `mode` link of ours left from an earlier install (§app.installer/pi-extensions). A `mode`
link into an older copy of Sova still loads that copy's extension in a terminal; Sova never loads it
in its own chats (§chat.mode-menu/sova-runs-modes) and keeps no promise for it in a terminal.

## §chat.mode-menu/sova-runs-modes — Sova runs every chat's modes

Sova runs every chat's modes itself: the major modes (Delegate, Create, strict), the built-in minor
modes, project modes, personal modes and the modes extensions bring, from one list, and what of them reaches the chat's
workers. There is no switch for it and no other way: Sova ships no pi mode extension, and an older
Sova's copy of it never loads in a Sova chat or its workers.

- **Whatever the pi folder holds.** Every ordinary chat, the Overseer, every helper (pi and Claude
  Code), every team member and a worker on its worktree's own agent dir
  (§chat.worktrees/worktree-config) runs Sova's modes, whether or not the pi folder still links an
  older Sova's `mode` extension, and whether the pi folder's settings switch it off: in Sova, the mode menu turns modes on and off, never pi's settings. A session whose
  loadout loads no extensions (a hidden or special session) has no modes, as before.
- **Exactly once.** The mode section appears exactly once in every main chat's prompt and the
  Overseer's, with or without a mode on (it carries the reply shape, §chat.mode-menu/reply-shape;
  the merge thread, a merge review and a release's chat have one only with a mode on),
  and in the prompt of each worker its modes reach.
- **The warm-up too.** A chat process and the server each open one throwaway session at their start
  to make Claude Code's models available. It runs Sova's modes as well, so no copy of the pi mode
  extension loads there either, and it writes nothing of the modes': an absent subagent library
  stays absent (§chat.subagent-profiles/no-seeding).
- **What the model sees.** Sova's modes give the model the same mode section, the same tools with
  the same names, descriptions and schemas, activated at the same moments, and the same hidden
  notes as the pi mode extension did, so Sova running every chat's modes adds no prompt or tool
  change of its own.
- **What the tools list says.** In a chat's tools list (the setup card's Tools group), each of those
  tools names `mode` as its source: `align`, `vis_guide`, `create_guide` and a project or personal
  mode's tool, never the name of Sova's own module. The Lookbook's `lookbook` tool is served by Sova
  and names the same source.
- **Nothing from before is lost.** Sova reads and writes the saved state the old way did: each
  chat's `mode` entries, its project modes' saved copies, its alignments, `mode.json` and the mode
  settings files. A chat that ran its modes through the pi mode extension under an older Sova moves
  to Sova's at its next start or reload (§app.chat-processes/code-pickup), with the same modes on,
  the same alignments and the same approvals; a worker already running finishes the way it started.
  An older Sova's saved `experimental.sovaModes` (`false` included) is ignored and never written
  again, and so is a chat's report of who runs its modes from a chat process still on older code.

## §chat.mode-menu/states — States

What the trigger and the menu show in each state, from a mode not known yet to a failed save.

| State | Shows |
|---|---|
| Idle | Trigger icons and label, and this chat's rows checked |
| Mode not known yet (no `mode` message, nothing in the list's row, nothing this tab saw) | Trigger shows the sliders icon alone and its label reads "Mode", nothing checked (the default isn't this chat's state) |
| Known before the `mode` message (§chat.composer/known-on-switch) | Trigger label and rows checked as Idle; from the list's row, the name and banners follow how it says a switch applies; from what this tab last saw, no "applies after this turn" in the name and neither switch banner until the message says |
| Saving | Rows `aria-disabled` (the cursor is `progress`) |
| Mid-turn switch | Info banner "Applies after this turn." (trigger name adds it too) |
| Chat can't switch | Warn banner "This chat can't switch." |
| Switch failed | Error banner "Couldn't switch the mode." with the reason. The mode is unchanged |
| Chat differs from a new chat on its profile | Foot line "New chats start in {mode · add-ons}." (or, on a profile that isn't the default, "New chats start from {default}. Choose the default in Settings → Profiles.") and `Update {name}` |
| Saving into the profile | `Update {name}` reads `Saving…`, `aria-disabled` — only the save does this; a switch keeps the label |
| Saved | `Update {name}` reads `Saved` for about 2 seconds, `aria-disabled`, then goes; foot line, with a tick and in full-strength ink, "Saved. New chats start in {mode · add-ons}." (or "Saved to {name}. New chats still start from {default}."), announced |
| Chat's profile is a built-in one you changed (§chat.subagent-profiles/edited-builtin) | Yours chip on the Profile row; Reset to Defaults in the foot |
| Reset to Defaults pressed (§chat.mode-menu/reset-to-defaults) | The question in the buttons' place, with Reset {name} and Cancel; nothing is reset until Reset {name} |
| Resetting the profile | Reset {name} reads `Resetting…`, `aria-disabled` |
| Reset | Foot line, with a tick and in full-strength ink, "{name} reset. New chats start in {mode · add-ons}." (or "{name} reset. New chats still start from {default}."), announced; no Yours chip, no Reset |
| Reset refused | Error banner "Couldn't reset {name}." with the reason; the chip and the foot show what is there then |
| Saved or reset, with something left undone | Warn banner "{name} was saved." or "{name} was reset." with what wasn't done, beside the ticked foot line |
| Nothing to save, but memory, project modes or your own modes on | Foot line "Memory is chosen in each chat. New chats start from {default}." (or the modes' own sentence, §chat.mode-menu/save-for-new-chats); no `Update {name}` |
| Update refused | Error banner "Couldn't update {name}." with the reason. The profile is unchanged |
| Profile switch waits for the reply (§chat.profiles/switch) | A line in the thread above the composer, "Switching to {name} when this chat is free. …" with Cancel Switch; once it applies, the same place says "This chat and its helpers are on {name}." |
| Profile switch refused | Error banner "Couldn't switch to {name}." with the reason. The chat's model and helpers are unchanged |
| Chat's model changed by hand (§chat.profiles/edited) | Profile row and Delegate's detail line read "{name} (edited)" |
| Load failed | Error banner "Couldn't load the modes." |
| Project mode asks before turning on (§chat.mode-menu/project-modes) | Row off, its state line "Asks before turning on: it runs {n} tool(s)."; turning it on opens the approval panel; nothing switched until approved |
| Approving | `Approve and Turn On` reads `Turning On…` |
| Tools changed while the approval panel was open | Warn banner in the panel, the fresh tools under it; nothing switched |
| Project mode changed since turned on | Row on, state line "Changed since you turned it on…" (off and on again takes the new version) |
| Project mode's files broken while on | Row on, state line "Its files have a problem now: {problem}…" |
| Project mode removed | Row on, state line "Removed from the project…"; turning it off removes the row |
| Project mode's tools changed since approval | Row on, state line "Its tools changed since you approved them…"; its tool calls are refused |
| Project mode broken | Row off, `aria-disabled`, state line "Can't turn on: {problem}" |
| Project mode switch failed | The same "Couldn't switch the mode." banner |
| Memory type refused (§chat.mode-menu/memory-panel) | Error banner "Couldn't change memory." with the reason, in the panel. The choice is unchanged |

## §chat.mode-menu/tokens — Tokens

The tokens the trigger, the menu's rows and its foot are drawn with.

Trigger: `--font-mono`, `--fs-mono`, `--color-ink-2`, sunken fill while open, icons
`--color-ink-muted`. A project mode's letter square is drawn like an icon: 16px, a `--stroke-icon`
border in its ink, `--r-xs` corners, the letter 10px semibold in the body face, `--color-ink-muted`. The folded count "+N" (and a profile card caption's, §chat.profiles/picker)
is quiet: `--fs-caption` in the body face, tabular figures, `--color-ink-muted`. Rows (`.popover-item`, §design/menu-rows): `--control-md` min height, `--space-3` at the
sides and `--space-2` above and below a mode row, id in `--font-mono` `--color-ink`, description `--fs-caption` `--color-ink-muted`,
checked `--color-accent-tint`, focus `--focus-ring` inset. A mode row's check sits on its id's line, the
first of its two; the one-line Profile row's icon, label and chevron sit on the row's centre line. Foot: `--fs-caption`
`--color-ink-muted` over a `--color-border` rule; the line that confirms a save or a reset, and
Reset's question, are `--color-ink`, the confirming line led by the check icon in `--status-success`.

## §chat.mode-menu/rejected — Rejected

Other places for the switch, and other ways for it to reach a chat, that were turned down, each with
why.

- **A segmented control in the composer.** It reads as a per-message option, not a per-chat
  one, and every mode as a segment costs composer width at 320px. The menu trigger that sits in
  the foot now is one control whose label shrinks, so it fits.
- **A trigger that never goes icon-only.** It used to name the modes in words at every width,
  because the label was the fact. Reversed on purpose (al_1): the foot now shows icons for the
  modes, with the menu's rows as their legend and the full wording kept as the accessible name and
  desktop hover text, and words come back beside the icons at a composer 620px or wider.
- **The session head.** Where the trigger used to sit, after the context gauge. It was the head's
  one menu trigger, went icon-only under 520px and vanished under 360px, and it was a screen away
  from the composer whose next message it changes.
- **A settings page.** That's not first-class, and it's far from the chat it affects.
- **`/mode` only.** It works today (the slash menu lists it), but nobody finds it, and it can't
  show the current mode.
- **Reloading the chat.** A runtime reload stops that chat's subagent workers, which would end
  delegate teams mid-task.
- **Fanning a switch out to every open chat** (what this used to do, through `mode.json` and a
  file watcher). One chat's mode is not another's: it moved terminals and tabs nobody asked to
  move. The file is now only the default.

---

