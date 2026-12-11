# §design/ground-rules — Ground rules
> Part of the Sova design spec · [overview](overview.md)

## §design.ground-rules/theme — Theme

Dark is the default. `<html>` with no attribute renders dark; `<html data-theme="light">` renders
the full light set. Those two blocks in `src/design/tokens.css` are the bases every theme stands
on. Nothing follows `prefers-color-scheme` unless you choose Auto (§app/settings-dialog).

A theme is one JSON file: `themes/<id>.json` for the ones shipped with the app,
`~/.pi/agent/sova/themes/<id>.json` for the ones you drop in. It carries
`"$schema": "sova-theme/v1"`, a `name`, an `extends` of `dark` or `light`, an optional `vars`
map of named values its own later keys can reference as `"$name"`, a `colors` map keyed by the
semantic tokens without their `--color-` / `--status-` / `--diff-` prefix, and an optional
`typography` map (`font-body`, `font-display`, `font-mono`, `fs-*`, `lh-*`, `fw-*`, `ls-*` — a
theme that swaps the face can adjust its tracking to match). Every key is optional: what a theme
omits comes from the base it extends, so a three-key file is a valid theme. Values land verbatim
on the custom property they name — the authored string, never a re-serialized one.

**Every value is validated against what is allowed, never against a list of what isn't.**
`shared/theme.ts` holds the executable definition and is the only canonical copy; this is the rule
it implements, and nothing anywhere enumerates rejected spellings — a list of those is one CSS
function behind the next thing that learns to fetch.

| Keys | What passes |
|---|---|
| The 27 color keys — `bg`, `surface`, `sunken`, `ink`, `ink-2`, `ink-muted`, `border`, `border-strong`, `accent`, `accent-hover`, `accent-tint`, `on-accent`, the four `status-*` and their four `-bg` fills, the five `diff-*`, **`scrim`, and `skeleton-sweep`** | One of two shapes. **A hex value** — `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` — which carries no parentheses at all. Or **one call**: a name from `rgb`, `rgba`, `hsl`, `hsla`, `oklch`, `oklab`, `lab`, `lch`, `color-mix`, `color`, then `(`, then arguments, then `)`, with no second `(` anywhere in the value. Either shape: charset `A-Za-z0-9 #%(),./+-`, 120 characters |
| `shadow-1`…`shadow-3` | The same charset, 200 characters — a shadow is a list of lengths, an optional `inset`, and a color. `box-shadow` takes no image, so the open form is safe here and only here |
| `font-body`, `font-display`, `font-mono` | A stack: quotes and commas, **no parentheses at all**, 200 characters |
| `fs-*`, `ls-*` | A `px` or `em` length, or a bare `0` |
| `lh-*` | A unitless positive number |
| `fw-*` | An integer from 100 to 900 |

The point of the shape is what it excludes without naming it. A theme's `bg` reaches `background`
at 107 sites in `base.css`, and `background` takes an image, so a value that can spell `url(…)` is
an outbound request from the reader's browser with nothing broken and nothing escaped.

`scrim` is a color key for the same reason, and it is the one that isn't obvious: it paints
`background` at three sites (`base.css` 551, 2091, 2276), so an open charset would let it fetch
exactly as `bg` would. `skeleton-sweep` sits inside a `linear-gradient` color stop, where a `url()`
is invalid and couldn't fetch — it takes the color rule anyway, because every value it has ever
held is one `rgba()` call and a key that could be stricter should be.

Three clauses do that work and each stops something different. **The name list** is what refuses
`url`, `image-set`, `src`, and everything else that fetches — not the charset, which happily
spells `url(//host/x.png)`: a protocol-relative URL needs no colon and resolves against the
page's own scheme. **The single `(`** is what refuses nesting, and nesting is how `var()` would
otherwise reach a value defined outside the file — `rgb(var(--x))` has an allowed name and a legal
charset, and is a substitution. **The charset and the length** catch the rest. A check that keeps
only the last of the three is the plausible mistake, and it is the one that reopens `url()`.

Font stacks admit no parentheses because a stack has no use for them. A value that fails becomes a
broken row carrying its reason (§app/settings-dialog), and the theme it came from is not applied.

**The grammar checks shape, not arguments**, so a value can pass and still not be a color:
`rgb(0,0,0,0,0)` has an allowed name, one pair of parentheses, a legal charset and 15 characters.
What happens then is worth knowing rather than guarding against — the custom property is set, but
`var()` substituting it into a real property leaves that declaration invalid at computed-value
time, so the property renders `unset` rather than falling back to the base theme's value. One
malformed color costs one property, not the theme. Tightening the grammar to catch it would mean
parsing arguments the contract deliberately passes through verbatim.

The server does four things, in this order, when the file is read:

1. **Read the file.** A file that isn't JSON stops here and becomes a broken row (§app/settings-dialog).
2. **Resolve `$name`.** Every reference becomes the value it names. Nothing downstream sees a `$`.
3. **Validate**, every key family against the table above — allowed shapes, never rejected
   spellings.
4. **Emit**, the authored string onto the custom property it names.

**Step 3 cannot precede step 2.** It is the one order that's easy to write backwards and it fails
in a misleading direction: a `"$base"` is not a color, so every theme that uses `vars` dies at
once, with an error naming the color grammar while pointing at a value that was never a color.
16 of the 18 shipped themes use `vars` — all but `dark` and `light`, which name no palette.

Applying a theme is not the only thing that puts its strings on screen: the picker previews
every theme it found, painting swatches and a font sample from files nobody has selected (§app/settings-dialog).
Parse time is the one point upstream of all of them, so a file that fails becomes a broken row
and its values never reach a DOM node, selected or not.

`--focus-color` and `--focus-ring` are not theme keys and are never written. They resolve through
`var(--color-accent)` in `tokens.css`, which is how a theme's own accent reaches the focus ring;
emitting them would freeze the ring at the base theme's accent.

18 themes ship: `dark` and `light`, which reproduce the two token blocks exactly, and 16 palette
themes (Dracula, three Tokyo Nights, four Catppuccins, four Monokais, four Nords) which set
color only and keep Inter and JetBrains Mono. A user file whose id matches a built-in replaces
it.

The choice is made in Settings → Themes (§app/settings-dialog): a mode — Light, Dark or Auto — and
one theme per base, persisted together in `localStorage` under `sova:theme`. The theme the mode
resolves to (under Auto, by `prefers-color-scheme`, read synchronously, no preference reading as
dark) is applied — custom properties written, `data-theme` set to its base — before first paint,
by a classic script in `index.html`'s head that runs before the page is drawn: it carries the
key-to-property table and the base surfaces the app itself paints with, put there when the page is
built, never a copy kept by hand. The app's startup (`src/main.tsx`) then applies the same choice
with the font pick and the text size, and applies it again whenever the mode, the shown base's
pick or, under Auto, the system setting changes, with no reload; another tab's change to the
stored choice is applied the same way, at once. Each save rewrites only its own part of the
record, the mode or one pick, read fresh from storage. A pick that no longer resolves falls back
to its base's built-in, `dark` or `light`, and only that pick does. The built-in light is
`data-theme="light"` with nothing written, as the built-in dark is no attribute with nothing
written, so neither needs the theme list. Anything unexpected in storage reads as the starting
setup. `?theme=default` (and `?theme=dark`, the same reset) puts back the starting setup: Dark
mode, the built-in Dark and Light picks, both font picks off and Medium text size; the pre-paint
script paints nothing on such an address, so a theme too dark to read never reaches the page
first. It is a one-way reset, never a theme chosen by URL, and the parameter comes off the address
straight after.

**The browser chrome follows the header.** `<meta name="theme-color">` — the Android status bar
and the installed app's title bar — takes the worn theme's `surface`, the color of the app's top
bars, on every apply and clear, including the pre-paint one and an Auto switch, in the same call that writes the
theme's properties, so the bar never shows a different color from the header under it. A theme that omits `surface` gets its base's default
surface (`#2C2C38` on dark, `#FFFFFF` on light), and no theme at all gets `#2C2C38`. The value is
passed through verbatim, like every other token.

**A font pick sits over the theme.** Settings → Themes → Typography (§app/settings-dialog) lets this browser put
one of a closed list of bundled faces on `--font-body` + `--font-display` (Text) and `--font-mono`
(Code), persisted under `sova:typography` as catalogue ids — never a stack the user typed, so
nothing there is subject to the grammar above; the ids resolve in `src/lib/typography.ts`. The
precedence is pick, then the theme's own `typography`, then `tokens.css`: the pick is written
after the theme's tokens on every apply, so it survives a theme switch, and a kind left on Theme
default shows the theme's face. Each save rewrites only the kind it changed, read fresh from
storage, and another tab's change to the fonts is applied at once, as the theme's is.
`?theme=default` clears both. Every face in the catalogue is
bundled under `public/fonts/` with its license and source (`public/fonts/README.md`); nothing is
fetched from a CDN.

## §design.ground-rules/icons — Icons

Inline the SVG markup. Don't use `<img>`, because an image can't pick up `currentColor` or the
theme. Add `class="icon"` (20px) or `class="icon icon-sm"` (16px) to the `<svg>`, and add
`aria-hidden="true"` whenever a text label sits next to it. An icon-only button gets its name from
`aria-label`, never from the SVG. Its `title` says the same words, and adds the action's key in
brackets when it has one; the key never goes into the name (§app.keyboard/hover-text).

**One exception: a project's picture is content, not a glyph.** A project's icon
(§app.projects/icon) shows its uploaded or found PNG as an `<img>` with an empty `alt` (the name
is always beside it), on a `--color-sunken` tile so a transparent logo reads in both themes, and
its letters as text on a coloured tile. Neither is a UI glyph, so neither goes through
`currentColor`; every UI glyph stays a mask or inline SVG.

Two supported forms, both inheriting `currentColor`:

- **Mask span (used by the frontend):**
  `<span class="icon" style="--icon: url(/icons/copy.svg)" aria-hidden="true"></span>`. `base.css`
  turns the file into a mask over `currentColor`. `.icon-sm` and `.icon-twist` work the same way.
- **Inline `<svg class="icon">`**, with the markup copied from the file.

Either way, the icon only reaches the theme through `currentColor`, which is the rule the skill
cares about. Every icon uses a 24-unit viewBox, a 1.5 stroke, round caps and joins,
and `fill="none" stroke="currentColor"`.

| File (`/icons/…`) | Used for |
|---|---|
| `sova-mark.svg` | Brand mark in the sidebar head (accent colored). A folded ribbon: the V and the A share their middle stroke, drawn as 3 flat-cut filled bands (not strokes) on a 32-unit viewBox, with the middle band in front and no crossbar. Through the mask, the middle band is opaque and each leg shades in alpha toward the fold where it tucks under it |
| `plus.svg` | New Session |
| `panel-collapse.svg` / `panel-expand.svg` | Collapse sessions pane (the head's last button) / Expand sessions pane (the spine's first item), §app.session-list/spine: a rounded square, a divider a third in, and a chevron in the wide side pointing left / right. One drawing, mirrored. New, drawn on the system grid |
| `search.svg` | Search field glyph; tool card for `grep` / `find` / `ls` |
| `close.svg` | Clear search, close dialog |
| `chevron-left.svg` | Back to list (folded width only) |
| `chevron-right.svg` | Disclosure twist (rotates 90° when open) |
| `chevron-down.svg` | Jump to Latest, the mode trigger (its last icon, at every width), the Quick Actions button |
| `terminal.svg` | The tool card for `bash`, and the "Ran `/cmd`" info row |
| `file.svg` | Tool card for `read` / `write` / `edit` |
| `more.svg` | Tool card for any other tool |
| `copy.svg` | Copy Session Path, Copy Output |
| `share.svg` | Share session (the session head) and a message's Share from here (§app.session-share/share-page): a tray with an arrow up out of it. New, drawn on the system grid |
| `archive.svg` | Archive everywhere but the Session tab: a lidded box. New, drawn on the system grid |
| `trash.svg` | Archive Session: the Session tab's icon-only button (web sessions only, §app/session-list "Archiving"); its Unarchive Session form uses `undo.svg` |
| `chevron-left.svg` / `chevron-right.svg` | Also: lightbox Previous Image / Next Image |
| `check.svg` | The copy button's icon for 1.5s after a copy; the current-model mark |
| `check-circle.svg` | Ready on the session row's branch status (§app.session-list/content-rules "Row line 3"); in drawings (vis), the ok tone icon |
| `check-double.svg` | Landed on the session row's branch status (§app.session-list/content-rules "Row line 3"), and, when every branch has landed, in place of the branch icon on the chat's worktrees control and before "{n} landed" in its window's summary (§chat.composer/worktrees-control): two ticks, the second offset right, far enough apart to stay two at 12px. New, drawn on the system grid |
| `folder.svg` | Folder picker rows, cwd group label, the group picker's group tiles |
| `info.svg` | Info rows, info banners |
| `alert-circle.svg` | Error banners, warn banners; needs you on the session row's branch status (§app.session-list/content-rules "Row line 3") |
| `alert-triangle.svg` | Needs a fix on the session row's branch status (§app.session-list/content-rules "Row line 3"): a triangle with an exclamation mark. New, drawn on the system grid |
| `attention.svg` | Composer reason when the session is read only |
| `clock.svg` | "Reconnecting" reason; the outline strip's Open Timeline button (§chat/timeline); queued on the session row's branch status (§app.session-list/content-rules "Row line 3") |
| `progress.svg` | Checking on the session row's branch status (§app.session-list/content-rules "Row line 3"): a faint full circle under a quarter arc. Still, never spun. New, drawn on the system grid |
| `bell.svg` | The wake-nudge card in the transcript (§chat/transcript) |
| `refresh.svg` | Refresh Usage / Refresh Agents: the icon button in the insights head (§app/insights). While a refresh it started is in flight it's `aria-disabled` and `aria-busy`. The session list has no refresh button: it updates live |
| `arrow-right.svg` | Send |
| `stop.svg` | Stop (composer): a rounded square; also the mic button while recording (Stop Recording) |
| `mic.svg` | Dictate: the composer's mic button and the Settings dialog's Voice tab (§chat/voice). A capsule microphone on a stand arc with a short stem and base. New, drawn on the system grid |
| `chat.svg` | Empty-state mark (no session selected) |
| `attach.svg` | Attach Images. Drawn on the system grid; nothing shows it now, since the command palette's Attach images row carries the action icon (`command.svg`) like every action |
| `command.svg` | Commands button (composer, §chat/slash-commands), and every action row of the command palette (§app.command-palette/rows): a `/` in a rounded square. New, drawn on the system grid |
| `image.svg` | Tool-card image count, drop overlay. New, drawn on the system grid |
| `pencil.svg` | Draft rows (§app/session-list): the lead of line 2, before the draft's preview; the composer's run status while the turn writes (§chat.transcript/streaming). A pen at 45° with a nib, legible at `.icon-sm`. New, drawn on the system grid |
| `bulb.svg` | The composer's run status while the turn thinks (§chat.transcript/streaming): a light bulb with two base lines. New, drawn on the system grid |
| `wrench.svg` | The composer's run status while the turn runs a tool (§chat.transcript/streaming): an open-jawed wrench at 45°. New, drawn on the system grid |
| `gauge.svg` | Usage: the Usage page's "No usage data yet." empty-state mark. Sova's own, drawn on the system grid |
| `usage-coin.svg` | Usage in the sidebar: the foot's Usage row and the spine's Usage link (§app.session-list/spine). A dollar coin beside two meter bars. New, drawn on the system grid |
| `activity.svg` | Resource monitor: the button at the right end of the sidebar foot's Usage row, and its spine item (§app.resource-monitor/entry-button). A pulse line: flat, one sharp peak and trough, flat again. New, drawn on the system grid |
| `sliders.svg` | The normal mode's icon: in the mode trigger at the right end of the composer foot (also alone before the chat's mode is known), the mode menu's Normal row and the profile cards (§chat.mode-menu/trigger). Three tracks with an offset handle each. New, drawn on the system grid |
| `mode-delegate.svg` | The delegate mode's icon: the mode trigger, its menu row and the profile cards (§chat.mode-menu/trigger). A node with an arrow leaving it to the right. New, drawn on the system grid |
| `mode-create.svg` | The Create mode's icon: the mode trigger and its menu row (§chat.mode-menu/trigger). A four-point spark with a small plus |
| `mode-align.svg`, `mode-spec.svg`, `mode-vis.svg`, `mode-memory.svg` | One per built-in minor mode, wherever the major mode's icon shows: align two centred bars on a vertical axis, spec a clipboard with lines, vis a bar chart on axes, memory a stacked cylinder. A project mode has no file: it is its id's first letter in a rounded square (`.mode-letter`). New, drawn on the system grid |
| `subagents.svg` | Subagents: the mode menu's Subagents row and the profile cards' subagents count (§chat.profiles/picker). Branching nodes: one node above, a stem down to three below. New, drawn on the system grid |
| `agents-working.svg` | Agents in the sidebar: the foot's Agents row, the phone foot bar's working count (§app.insights/sidebar-foot-phone), and the spine's working tally and Agents link (§app.session-list/spine). A small bot head with an antenna and two sparks. New, drawn on the system grid |
| `worker.svg` | Agents: the Teams and Subagents section heads, and the composer's subagents trigger (§app.subagents-pane/trigger) (from the skill's set) |
| `settings.svg` | Settings: the gear at the right end of the sidebar foot's Agents row, and the Settings dialog's tab rail. A cog on the system grid (the skill ships a sun-burst under this name)
| `branch.svg` | Git branches and the mesh: the setup card's repository line, a worktree's line on the Agents page, the worktree merge card, the Mesh card and the Settings dialog's Mesh tab; the fallback, {n} worktrees, on the session row's branch status (§app.session-list/content-rules "Row line 3") |
| `external.svg` | Opens elsewhere: Open in New Tab (extension view), Open Directly (mesh), Open workspace, Open Groups (the Groups region head), Open {n} Explanations, the Settings dialog's Public links tab |
| `network.svg` | Organizations (its Settings tab, the overview's Organizations card); the mesh: the host filter, the Overseer's link card, a link's section in the subagents pane |
| `building.svg` | The spine's Organizations item |
| `eye.svg` | The Overseer: its empty-state mark and cards; Preview Owner Page / Preview as {name} |
| `grid.svg` | Overview: the sidebar head's button on a phone (§app.shell/overview) |
| `undo.svg` | Rewind (message actions), Unarchive, Revert (organizations) |
| `shield.svg` | The Settings dialog's Decisions tab |
| `shield-on.svg`, `shield-partial.svg`, `shield-off.svg` | The composer's sandbox shield, one per state (§chat.composer/sandbox-shield): a heavy rim with a filled core, the core's left half, a thin dashed outline |
| `star.svg` | The model menu's favourite toggle; the Overseer's Ideas button |
| `expand.svg` | Focus (§chat.transcript/focus-view): the round button in the transcript's corner. Four corner brackets. New, drawn on the system grid |
| `minus.svg` | The merge queue run page's mark for a skipped check or setup unchanged since the last run (§app.merge-queue/view): a plain dash. Drawn on the system grid |
| `x-circle.svg`, `menu.svg` | Drawings only (vis): the error tone icon, and wireframe icons |

The effort ring (§chat.composer/behavior) has no file either: the ring and its mark, the max
level's filled bolt included, are drawn in its own inline SVG.

`/favicon.svg` is the mark on the Indigo dusk gradient, a rounded square: a linear gradient from
`#4A43D8` at the top-left to `#1E1A5C` at the bottom-right. The middle band is white (`#FFFFFF`),
and the legs are lavender, each shading from `#ECEAFF` to `#ADA7F5` toward the fold where it tucks
under the middle band. Link it from
`index.html`: `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`. The PWA icons, which
`scripts/pwa-icons.sh` generates into `public/icons/`, use the same design. The `any` icons are
the favicon scaled up. The maskable and apple-touch icons are full-bleed, with the gradient over
the whole square and the mark centred inside the 80% safe zone. The manifest's `background_color`
is `#1E1A5C`, so the install splash matches the icon. Its `theme_color`, and the `index.html`
`<meta name="theme-color">`, hold `#2C2C38`, the default dark surface, as the launch default
only: once the app runs, the meta follows the worn theme (§design.ground-rules/theme).

## §design.ground-rules/voice — Voice (fold-ai-dev, en-US)

Four pillars, all at once: calm, concrete, warm, and candid. The rules that matter most here:

- Buttons use **Title Case** and name their object: `New Session`, `Create Session`, `Stop`,
  `Copy Session Path`. All other text is sentence case.
- Use digits, never spelled-out numbers ("3 sessions"). Relative time in lists ("2h ago",
  "yesterday", then "Mar 4"). A 12-hour clock in mono inside the transcript (`1:43 PM`).
- No exclamation marks, no apologies, no "Oops". An error has three beats: what happened · what it
  means for your work · what to do next.
- "We" means the product. Refer to the agent by its model: a Claude model by its name (for
  example "Opus 5.5"), any other by its id (`glm-5.3`), and to the user as "you".
- An empty state leads with a live fact and states the absence second.

## §design.ground-rules/color-budget — Color budget

Spend `--color-accent` on only three things:

1. The one primary button in view (Send, or Create Session inside the dialog).
2. The live indicator (`.chip-live` and `.live-dot`), and every TUI mark — the sidebar row's
   `TUI` lead mark (the word, no dot), the spine tile's `.spine-dot-live`,
   and the session head's `TUI` chip (`.chip.chip-accent`, dot and word) — all of which are
   accent but **static** (see Motion).
3. Focus rings and links, and the edge of a pressed toggle (`aria-pressed="true"`, such as the
   Focus button, §chat.transcript/focus-view), which pairs it with the tint fill.

Selected rows and user bubbles take `--color-accent-tint`. Anything else that "needs color" is a
status (`--status-*`), and always pairs a dot or icon with a word.

A session row's branch marks (§app.session-list/content-rules "Row line 3") each take their
state's tone: ready, done and landed success, needs you warn, needs a fix error, waiting for the merge
thread and queued info, and checking `--color-accent` (a small, still glyph). Each status is also a symbol of its own, with no word on the row, its words in
its `title` and the row's accessible name, so neither colour nor a missing word is ever the only
signal; its checking mark stays still (Motion). The three success marks are three shapes (ready a
check in a circle, done a plain check, landed a double check), so green is never what tells them
apart. Landed marks last, so most older rows carry one and green on a row no longer means ready
alone; the shape still does. The worktree count beside them stays muted.

The waiting glyph's context arc (§chat.composer/waiting-badge), on the composer's badge and on
every row of the Agents board and a project's Sessions tab (§app.insights/team-cards,
§app.project-overseer/sessions-list), takes no accent, and neither does the same glyph as the sidebar row's sigil: it is
muted ink on a faint track, and only the warn and error tones from 80% and 95% colour it.

## §design.ground-rules/motion — Motion

State changes use `--dur-fast` and `--ease-standard`. The modal, scrim, toast, and Jump to Latest
fade in over `--dur-base`. Only two things loop:

- The `live-pulse` on `.chip-live .chip-dot` and `.live-dot`. It means work is happening now.
  In a sidebar session row it is the activity column on the row's left: the replying mark (Busy's
  dot), or, with no dot, the number of subagents working; one moving thing at most, and nothing
  else in the row moves (no lead mark pulses). A
  folder head holding an agent at work pulses Busy's dot (`.session-group-active`). In the collapsed pane
  (the spine, §app/session-list) it is `.spine-dot-busy` and `.spine-dot-working`, one dot per tile, and nothing
  else in the spine moves.
- The skeleton sweep.

**TUI never pulses — Busy and running tools own the pulse.** This holds on every surface: the
sidebar row's `TUI` lead mark (§app/session-list), the spine's `.spine-dot-live`, the session head's `TUI` chip
(§chat/transcript). Both chips take `.chip-accent` **without**
`.chip-live`. A TUI holding a file open is
*ownership*, and a count of them is a tally; neither is work in flight. What moves is our own
run: Busy in a row, the composer's `.run-status` live dot — one per row, leading it, for the whole
session's work in flight, its turn and its subagents alike — a Running tool card, and a
live-sourced Working chip. The subagents trigger's ring meter beside it never animates, not even
its fill changing: the arc's length is its state. This inverts the rule this file used to state ("the pulse belongs to
Live alone"), and it is the reason the pulse now means something: it stops when the work does.

No typing cursor blinks, and streamed text simply appears. `tokens.css` turns off every animation
under `prefers-reduced-motion`.

## §design.ground-rules/text-fit — Text fit

A string wider than its box ends in an ellipsis; it is never cut mid-glyph and never pushed past
the box. A field's placeholder is the case this is written for: an `<input>` (`.input`) carries
`text-overflow: ellipsis`, so the browser does the fitting itself — a placeholder longer than the
field, and a long typed value with it, end in an ellipsis rather than a hard cut. The composer's
`<textarea>` cannot do that, so it chooses its own string from a measurement instead
(§chat.composer/behavior).

---

