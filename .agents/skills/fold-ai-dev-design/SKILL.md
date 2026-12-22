---
name: fold-ai-dev-design
description: "Sova's design system. REQUIRED before any change to Sova's UI: editing a .tsx or .css file in src/, writing on-screen text, building a UI prototype, or reviewing a screen."
user-invocable: true
---

**Read all of this file first.** Before your first change to Sova's UI, read this whole file,
about 550 lines, with the read tool: not a slice with `sed`, `head` or a line range. Then read
`reference/components/<name>.md` for each component you touch (tabs, list, empty, button…). A
slice misses what a green build can't catch: a class whose **Ported** cell in **Components** says `no` renders unstyled in the app, with no error.

This file is the design system: how a surface looks, reads and behaves. It says nothing about
what the product does — the project documentation in `.sova/spec/` owns that, and duplicating
it here is how the two drift apart.

**Precedence.** For how a component is built — its classes, variants, states — the file in
`reference/components/` wins. For anything that crosses components, this file wins. When they
disagree one of them is stale; fix it.

When someone asks you for design work directly, with no other guidance, ask what to build, ask a
handful of focused questions, and act as an expert designer producing HTML artifacts or production
code.

## Where to look

| If you're touching… | Read, in `reference/` |
|---|---|
| A button or split button | `components/button.md` |
| A status chip, badge or count | `components/chip.md` |
| **A form, a settings page, a section, a group of fields** | `components/form.md` |
| One text field or textarea | `components/input.md` |
| A select or combobox | `components/select.md` |
| A checkbox, radio or switch | `components/toggle.md` |
| A card or panel | `components/card.md` |
| The app bar | `components/appbar.md` |
| The rail or bottom bar | `components/nav.md` |
| Tabs | `components/tabs.md` |
| A breadcrumb | `components/breadcrumb.md` |
| A banner · a toast | `components/banner.md` · `components/toast.md` |
| An empty state · a skeleton | `components/empty.md` · `components/skeleton.md` |
| A list or row · a tree | `components/list.md` · `components/tree.md` |
| A table · a filter bar | `components/table.md` · `components/filterbar.md` |
| A meter | `components/meter.md` |
| A menu, dropdown, ⋯ overflow, popover, modal or sheet | `components/overlay.md` |
| A tooltip | `components/tooltip.md` |
| A run timeline · a diff | `components/timeline.md` · `components/diff.md` |
| An approval bar · a chat thread | `components/approvalbar.md` · `components/chat.md` |
| Color, contrast, status color | `foundations/colors.md` |
| Type sizes and weights | `foundations/typography.md` |
| Spacing · radius · elevation | `foundations/spacing.md` · `foundations/radius.md` · `foundations/shadow.md` |
| Layout, panes, breakpoints, container queries | `foundations/grid-composition.md` |
| Focus rings, motion | `foundations/motion.md` |
| The logo · icons | `brand/logo.md` · `brand/iconography.md` |

**What breaks with no error.** Each of these renders wrong with no error, and a green build won't
show it:

- **A class with no CSS rule renders unstyled.** This holds for a class you make up, one you rename,
  and one whose stylesheet you delete, as well as the skill's own. Text runs into its label and gaps
  vanish. Before you finish, search `src/**/*.css` for every class in your markup.
- **Ported `no` means no rules in the app.** That component's classes render unstyled. Port it into
  `src/design/base.css` first, and change its cell in **Components** in the same edit.
- **Every menu, dropdown and ⋯ overflow is a `.popover` of `.popover-item` rows.** Never borrow
  another component's row class, and never set `align-items` or vertical padding on a menu row: the
  override wins or loses on source order alone (**Menus & dropdowns**).
- **A table is always inside a `.table-wrap`**, the box it measures.
- **Components ask their container, not the window.** A container sized from its content measures
  0px, and an overlay inside a container covers only that container (**Responsive**).
- **Consume the semantic tokens, never `--brand-*`.** A component that reads the brand layer stops
  following the theme.
- **Inline an icon's SVG.** An `<img>` follows neither `currentColor` nor the theme.
- **Outside the app, `tokens.css` loads before `fold-ai-dev.css`.** Without it, the components
  render unstyled.
- **A hand-rolled pill, or a local nudge on a chip, compiles and drifts.** There is one chip:
  every status pill, tag and count is `.chip`, never a span with its own radius and padding, and
  no screen gives a chip its own size, padding, `vertical-align` or margin to line it up. If a chip
  looks off, fix `.chip` (`reference/components/chip.md`).

## Look at it before you call it done

Tests and a green build answer none of this. Render **every state you changed** at 1440 and 390
wide, with real values in it: opened, long names, empty, error, unsaved. Open the screenshots and
answer yes or no. One no means it isn't done.

1. Does every row show its current value, or "Not set"?
2. Is there clear space between each label and its value?
3. Is every heading closer to what it names than to what is above it?
4. Does each hint sit with the thing it explains?
5. Do the controls in a list end on one line, and the wide ones start on one line?
6. Is each control about as wide as what goes in it?
7. Does everything that opens or presses look like it, and everything that doesn't, not?
8. Is the same thing drawn the same way as on the screens next to it?
9. Does anything stand alone: a chip, a button, a divider or a word on a line of its own?
10. At 390, is it one column, with nothing cut off and nothing scrolling sideways?
11. Is it still right in the other theme, and can you see the focus ring on each control?

Name the screenshots when you report the work.

## How to use

Link two stylesheets, in this order:

```html
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="fold-ai-dev.css">
```

`tokens.css` must come first — `fold-ai-dev.css` consumes its custom properties and renders
unstyled without it. Both are plain CSS: no build step, no network requests, fonts resolve from
`fonts/` relative to `tokens.css`.

**Theme.** Nothing to do for system-following. To force one: `<html data-theme="dark">` or
`<html data-theme="light">`.

**Load the page for what you're rendering.** `reference/<category>/<page>.md` holds each of
the 35 pages in full (7 foundations, 2 brand topics, 26 components): **Where to look** names the
page.

**In Sova, the app does not load these two files.** It imports `src/design/tokens.css` and
`src/design/base.css`, and `base.css` is a hand-ported subset: it ports only what the app's spec
uses. A component whose **Ported** cell in **Components** says `no` has no rules in the app — using
its classes there renders unstyled markup with no error. Port it into `base.css` first, from this
directory's `fold-ai-dev.css`, and change the cell in the same edit. A component this skill ships is
not a component the app has.

## Layout

```
fold-ai-dev-design/
├── SKILL.md                    # this file — the whole system in prose
├── tokens.css                  # every decision as a custom property + @font-face
├── fold-ai-dev.css             # 26 components + utilities; loads after tokens
├── fonts/                      # Inter + JetBrains Mono, variable, latin
├── assets/
│   ├── logos/                  # symbol in 3 colorways + a currentColor source
│   └── icons/functional/       # 37 line icons, shipped locally — never a library reference
├── reference/
│   ├── foundations/            # colors typography spacing radius shadow grid-composition motion
│   ├── brand/                  # logo iconography
│   └── components/             # one file per component in the inventory
└── .build/                     # generates reference/ from one content model
```

`node .build/build.mjs` regenerates `reference/**.md` from `.build/content.mjs` +
`.build/components.mjs`, reading values from `tokens.css`; `node .build/audit.mjs` checks the result.
**Edit the model, not the output.**

## Voice

Four pillars. They are **not modes** — every message is all four at once. A calm message that
says nothing concrete has failed; so has a concrete one that reads like a stack trace.

| Pillar | Means | In practice |
|---|---|---|
| **Calm** | The interface never raises its voice. | "3 runs waiting on you." Not "⚠️ 3 RUNS BLOCKED!" |
| **Concrete** | Name the thing, the count, the file. | "Changed 7 files in `src/api`." Not "Made some updates." |
| **Warm** | Talks like a person who's on your side. | "We'll put anything that wants a decision right here." Not "No pending items." |
| **Candid** | States the rule and the failure it prevents. Bad news arrives straight. | "This run failed at step 4 and stopped. Nothing was merged." |

**Calm carries the surfaces; warm carries the words.** The UI stays quiet and low-chroma; the
copy sounds human. Warmth never arrives as bright color on a status surface — a failure is
stated plainly, never softened.

### Grammar · en-US

| Rule | What it means | Example |
|---|---|---|
| Address | Second person, informal. Contractions welcome. | "You're reviewing 7 files." |
| First person | "We" for the product acting. Never "I". Workers are named or "it". | "We'll surface it here." |
| CTA casing | **Title Case** on buttons. Sentence case everywhere else. | `Review Changes` / "Nothing to decide yet." |
| Verb + object | A CTA names its object when the object isn't obvious. | `Discard Run`, not `Discard`. |
| Numerals | Digits always, including 1–9. | "3 runs", never "three runs". |
| Dates & time | Relative under 7 days, then `Mar 4`. 24-hour clock in logs. | "2h ago" · "yesterday" · `14:06` |
| Currency | Symbol first, comma thousands, period decimal. | `$1,240.00` |
| Punctuation | Serial comma. Em dash unspaced. **No exclamation marks in product UI.** | "Read, changed, and stopped." |
| Errors | What happened · what it means for your work · what to do. | "Failed at step 4. Nothing was merged. Retry or discard." |
| Apology | None. Don't apologize for machine behavior; explain it. | Not "Sorry, something went wrong." |

### Microcopy patterns

| Context | Pattern | Notes |
|---|---|---|
| Primary CTA | `Approve` | One per view. The decision the user came to make. |
| Secondary CTA | `Review Changes` | Neutral. Never competes visually with primary. |
| Destructive CTA | `Discard Run` | Names its object. Outlined, never filled. |
| Cancel | `Cancel` | Ghost. Never "Nevermind", never "Go Back". |
| Empty state | Live fact, then the absence. | "4 runs working. Nothing to decide yet." **Never** "Nothing needs you right now" — an absence alone is not information. |
| Confirmation | What goes away, then what doesn't. | "The worker's 7 changed files go away. Nothing was merged, so nothing else changes." |
| Timestamp | Relative, then absolute in mono. | "2h ago" in lists; `14:06` in logs. |
| Error | Three beats, no blame. | "Failed at step 4 and stopped. Nothing was merged. Retry or discard." |
| Success | State the fact; don't celebrate. | "Merged to main." Not "Nice work! 🎉" |
| Loading | Say what's happening, with a count when you have one. | "Running tests · 38 of 214" |

### Copy length

A screen is transparent and uncluttered. Say what the user needs to know, in the smallest
form that carries it. Work down this ladder and stop at the first row that fits.

| Where a fact goes | When | Limit | Example |
|---|---|---|---|
| A value, chip, or column | The fact belongs to one item. | A word or a figure. | The node in a `Node` column. `Not reported` in a memory slot. |
| A control's reason | The fact is why a control is disabled, refused, or does something non-obvious. | One line, on hover, press, or the disabled state. | Disabled `Archive`, reason "Turn active". |
| A tooltip | A term or figure worth defining once. Never the only place a fact lives. | One sentence. | `Free memory` with "Inside this machine's share, latest reading." |
| One sentence on the page | The fact is about the whole list or screen and no row or control can carry it. | One sentence under a title. Empty and error states may take two, per the patterns above. | "Sorted by free memory, most first." |
| A short paragraph | A form or a destructive act, where the user is choosing. | Two or three sentences, only what changes the choice. A confirmation says what survives, then what doesn't. | "The checkout, sessions, and transcripts stay. Installs inside the cell don't." |

**Facts, not rationale** — why the product behaves this way stays out unless the user's choice
depends on it. **No spec quotation** — a sentence copied from `.sova/spec/` is a defect unless the spec
says the screen says it. **The user is capable** — define a product noun once, where it is first
met, then use it.

## Color

| Name | Light | Dark | Role |
|---|---|---|---|
| Fold Indigo | `#4A43D8` | `#8E88FF` | The one saturated color. Primary action, live-run indicator, links. |
| Indigo hover | `#3A34B4` | `#A6A1FF` | Pressed and hovered accent. Note it *lightens* in dark. |
| Indigo tint | `#E8E6FA` | `#2B2650` | Selected rows, active nav, user message bubbles. |
| Ink | `#17171C` | `#F2F2F6` | Body text, headings. |
| Ink-2 | `#4A4A57` | `#B8B8C6` | Secondary prose. |
| Muted | `#656572` | `#9A9AA8` | Metadata, captions, placeholders. |
| Paper | `#F2F2F7` | `#1E1E26` | Page background. |
| Surface | `#FFFFFF` | `#2C2C38` | Cards, sheets, raised things. |
| Sunken | `#E9E9F0` | `#26262F` | Headers, gutters, hover fills. |
| Border | `#E3E3E9` | `#3B3B49` | Dividers. Decorative — never the only signal. |
| Border strong | `#86868F` | `#7E7E93` | Control borders. Meets the 3:1 UI threshold. |

**Paper is a real step off surface, in both directions.** Light paper sits *below* white; dark
paper sits *above* black. A page within 1% of its cards reads as one flat sheet, and every card
edge falls to a 1px border that disappears in a screenshot or in sunlight. The ladder — paper,
sunken, surface — is monotone in both themes (L\* values in `tokens.css`); dark inverts the
*direction* of "sunken", not the idea, so a recessed fill sits between paper and surface.

**Usage ratio — 60 / 25 / 10 / 5.** 60% paper, 25% ink, 10% tint, 5% full-strength indigo. That
last 5% is the primary action and the live-run indicator, and nothing else. Spend indigo on
decoration and "this needs you" stops meaning anything — which is the only thing the accent is
for.

**Muted text is a discrete token, not an alpha of ink.** Alpha over an unknown surface loses
contrast unpredictably. A token can be measured; `rgba(ink, .65)` over an arbitrary background
cannot.

**Status colors.**

| Status | Light | Dark | Soft bg (light / dark) |
|---|---|---|---|
| Success | `#15704A` | `#4FC98D` | `#E7F4ED` / `#1B4936` |
| Warn | `#8A5A00` | `#E3A63A` | `#FBF1DE` / `#45351C` |
| Error | `#B8302B` | `#FF7A70` | `#FBEAE9` / `#4E2823` |
| Info | `#2A5FA8` | `#78ADF2` | `#E9F0FA` / `#1F3555` |

**Status is never conveyed by hue alone.** Every status chip carries a dot *and* the word.
Roughly 1 in 12 men can't separate your red from your green, and nobody can in direct sunlight
on a phone — which is exactly where this gets used.

**Never rules.** No gradients. No glassmorphism or backdrop blur. No tinted or colored shadows.
No color-only state changes. No decorative use of the accent. Each of these is a way of making a
dense product feel designed while making it harder to read.

## Type

**Inter** for everything a person reads. **JetBrains Mono** for machine facts — run IDs, file
paths, diffs, timestamps, counts in logs. Both variable, latin subset, shipped locally.
Permitted weights: 400 regular, 530 medium, 600 semibold, 640 display. Nothing else is
on-system.

| Step | Size | Line height | Usage |
|---|---|---|---|
| `display-xl` | 40px | 1.05 | Page title. One per page. |
| `display-l` | 29px | 1.12 | The title of a page inside a dialog or pane. |
| `heading-m` | 20px | 1.25 | Dialog title, a form's section, card group. |
| `heading-s` | 16px | 1.35 | Card title, a sub-heading in a section. |
| `body` | 14.5px | 1.55 | Everything else. |
| `caption` | 12.5px | 1.45 | Metadata, hints, timestamps. |
| `mono` | 12.5px | 1.5 | IDs, paths, diffs, counts. |
| `micro` | 11px | 1.3 | Eyebrow labels only. Never a sentence. |

Chip text is the one size below this scale: 1.5px under `micro`, never below 9.5px, set by
`.chip` alone (`reference/components/chip.md`).

Sizes are px, not rem: this is a dense product UI, and rem drift across nested containers costs
more than it buys. **Sizes and weights are the same in both themes** — no per-theme type
adjustment ships.

**Reading measure is 72ch, and it is opt-in** — `.measure` caps one element, `.prose` the running
text inside a block, and a bare `<p>` is never capped. Why is in `tokens.css` beside the `p` rule.

## Shape & space

Radii: `none` 0 · `xs` 4 · `sm` 6 · `md` 8 · `lg` 12 · `xl` 16 · `full` 999.

| Element | Radius | Why |
|---|---|---|
| Button, input, select | `md` 8 | 4px disappears on a 44px-tall control. |
| Card, panel | `lg` 12 | One step above its contents, so nesting reads as nesting. |
| Chip, badge, avatar | `full` | **Status is round; actions are not.** |
| Sheet, modal, drawer | `xl` 16 | Reads as a surface arriving, not a card growing. |
| Code block, diff hunk | `sm` 6 | Round corners fight monospace grids. |
| Focus ring, checkbox | `xs` 4 | 8px on a 16px box is a circle. |

**Strokes.** Dividers 1px (`--color-border`). Control borders and active outlines 1.5px
(`--color-border-strong`). Icons 1.5px, round caps and joins.

**Space.** 4px base — `--space-1` 4 · `2` 8 · `3` 12 · `4` 16 · `5` 24 · `6` 32 · `7` 48 · `8`
64 · `9` 96. This is a compact ops tool: **surfaces live in `space-2`–`space-5`**. A list row is
44px tall with 12px padding — the target grew, the row didn't. `space-7` and up appear only
where there is one idea on the screen, such as an empty state.

**Elevation.** `--shadow-1` resting card · `--shadow-2` popover, sheet, toast · `--shadow-3`
modal. Neutral black only, per the never-rules. **In dark, elevation is surface lightness, not a
heavier shadow** — a black shadow on a near-black background is invisible.

**Layout.** Page max-width 1280px (`.page`). Two canonical shells, built from `.pane`s (see
**Responsive**):

- **App shell** — rail (or bottom bar) + list + detail. Panes are independent scroll regions.
- **Review layout** — detail pane with a sticky approval bar at the bottom edge.

## Responsive

**This is the single source of truth for the bands.** Everything else cites these names and never
restates the numbers.

| Breakpoint | Width | Device | What changes |
|---|---|---|---|
| `folded` | < 768 | the cover screen, ~475 | Single column. Bottom nav. Tables become stacked cards. Approval bar pinned to the bottom, inside the thumb arc. Unified diff only. |
| `unfolded` | ≥ 768 | the main screen, ~933 landscape | **Sidebar left, main pane right.** Approval bar returns inline. Side-by-side diff available. |
| `desktop` | ≥ 1120 | an external display | Three panes: rail + list + detail. |

**The bands are the device, not a screen-size ladder.** Folded is drawn first, and 768 is the only
width the stylesheet branches on. There is no `tablet` band — a tablet at 1024 gets the unfolded
composition. The device widths are estimates; `reference/foundations/grid-composition.md` says how
they were derived.

**Unfolded means sidebar left, main pane right.** A screen that answers unfolding by growing one
column has stretched the folded layout, not used the second screen.

**Use container queries, not media queries.** A pane can be at folded width inside a desktop
window, and it should look like it — a media query asks the window; a component must ask its own
box. `.pane` is the one layout primitive: an independent scroll region and a query container.
Which box each responsive component asks, why a *contracting* rule keeps a `@media` floor, and
the cost of containment (overlays inside a container cover the container; a container sized from
its content measures 0px) are in `fold-ai-dev.css` beside the rules, in
`reference/foundations/grid-composition.md`, and in `reference/components/table.md`. Name any
container you declare yourself — the snippet is in `fold-ai-dev.css` under THE PANE.

**Touch minimum is 44×44px at every breakpoint, desktop included.** The one exception is
`.button-sm`, 36px, for a button inside a row or a heading's line; a `.form` makes it 44px on a
phone. Hover never hides or reveals the only control — a phone has no hover. Every gesture has a
visible equivalent; swipe is an accelerator, never the door. Destructive actions keep an 8px gap
and never sit adjacent to the primary action in a thumb arc. **Bigger targets, same information.**

## Focus & motion

Focus ring: 2px solid accent, 2px offset, `:focus-visible` only. **Never removed, never replaced
by a color change alone** — a keyboard user who can't see focus can't use the product at all.

| Token | Value | Applies to |
|---|---|---|
| `--dur-fast` | 120ms | Hover, focus, press, tooltip. |
| `--dur-base` | 200ms | Popover, toast, sheet entering. |
| `--dur-slow` | 320ms | Full-screen transitions only. |
| `--ease-standard` | `cubic-bezier(.2,0,0,1)` | Everything. One curve, no bounce, no spring. |

**What never animates:** decoration. Nothing loops, drifts, or pulses, with exactly two
exceptions — the live-run indicator and the skeleton sweep, both of which report that work is
happening. Under `prefers-reduced-motion`, every animation and transition collapses to near zero,
fades included — so a state change must read from its end state, never from the motion.

## Dark mode

**Required, shipped, and equal.** Neither theme is the default: the system follows
`prefers-color-scheme` and honors a `data-theme` override in both directions. Both themes have
full token sets. A component never knows which theme it's in.

**Dark is not inverted light.** The accent lifts, and elevation is surface lightness rather than
a heavier shadow, so **dark paper is a dark gray (L\* 11.6), never a near-black**: a page with no
headroom above it has nothing to carry elevation with, and the screen reads as switched off
rather than designed.

**The tightest text pair is accent on surface in dark: `#8E88FF` on `#2C2C38`, 4.67.** It is the
number that constrains the next palette move — lift dark paper or surface and it falls toward 4.5
first. The full measured table is generated in `reference/foundations/colors.md`.

## Accessibility

Policy, not vibes:

- **Contrast.** Every documented foreground/background pair is measured in both themes — text
  needs 4.5, UI boundaries 3.0. One boundary reads under: `--color-border-strong` on light sunken
  is 2.99, excepted because a control on sunken carries its own surface fill (3.61). Add a pair,
  measure it.
- **Touch.** 44×44px minimum, every breakpoint; `.button-sm` as under **Responsive**.
- **Focus.** Visible on every interactive element, always.
- **Status.** Never hue alone; dot plus word.
- **Motion.** `prefers-reduced-motion` honored globally in `tokens.css`.
- **Labels.** Anything you can't address by accessible name is a bug, not a style choice.

### Interaction model

- **Focus order is reading order.** No positive `tabindex`; a keyboard user who Tabs from the
  title to the footer and back has lost the screen. Sova: none in `src/`.
- **A modal or sheet traps focus and returns it to the opener on close.** Without the trap, Tab
  walks into the page behind the scrim. Sova: `trapFocus` in `src/components/ui.tsx`; the
  lightbox uses a native `<dialog>` with `showModal()`, which also makes the page `inert`. The
  `trapFocus` dialogs do not set `inert`, so a screen reader's virtual cursor can still leave them —
  a current gap.
- **Status speaks through one polite live region.** Run and turn status changes announce there
  (`role="status"`, `aria-live="polite"`); a status that changes silently is invisible to anyone
  not looking at it. Sova: `announce()` in `src/lib/ui-state.ts`. **The toast stack is not a live
  region** — a toast is heard only when its caller also calls `announce()`. Current gap.
- **Landmarks and headings.** One `<main>`, labeled `<nav>` regions, one `display-xl` heading per
  page, and a skip link as the first focusable element, so a keyboard user does not tab through
  the sidebar on every screen. Sova: `<main>` and `.skip-link` in `src/App.tsx`.
- **`forced-colors` is not supported** by this skill or the app: under Windows High Contrast the
  status dots and soft fills drop out and only the words survive — which is why the word is
  mandatory.

## Icons

**37 line icons** in `assets/icons/functional/`, covering nav, interface, forms, status, and the
product's domain. 24px grid, 1.5px stroke, round caps and joins, `fill="none"`,
`stroke="currentColor"` so they inherit color from context. **The stroke does not thin in dark** —
compensating for glow is what makes icons vanish on a phone outdoors.

`home` `runs` `attention` `projects` `settings` `search` `menu` `close` `chevron-right`
`chevron-down` `chevron-left` `arrow-right` `more` `external` `copy` `filter` `check` `plus`
`minus` `edit` `trash` `check-circle` `alert-circle` `x-circle` `clock` `info` `pause` `diff`
`branch` `file` `folder` `terminal` `worker` `chat` `undo` `approve` `deploy`

**Sova's own additions** live in the app's `public/icons/` (drawn the same way, named in `IconName`
in `src/components/ui.tsx`), among them the composer foot's mode and settings icons: `subagents`
(branching nodes), `mode-delegate`, `mode-create`, `mode-align`, `mode-spec`, `mode-vis` and `mode-memory`. A project mode has no file: it is its id's first letter in a rounded square
(`.mode-letter`). The effort ring's bolt is drawn inline in the ring, not a file.

**Inline the SVG** so `currentColor` and the theme reach it; an `<img>` cannot follow either.
**Adding one:** copy the nearest existing file, keep the 24 viewBox, the 1.5 stroke, and
`currentColor`; draw on whole or half pixels; ship it here. **Never point a consumer at an
external library** — a network dependency isn't a shipped system, and the set stops being
coherent the moment half of it comes from somewhere else.

## Marks

**Placeholder disclosure.** The mark shipped here was generated for this system, not designed by
a human brand studio, and it is unregistered. It's deliberately simple and **swappable**: replace
the four files in `assets/logos/` and nothing else in the system changes.

Two panels hinged at a center crease, in one color plus one opacity — which is what lets it
survive a favicon and a 16px sidebar.

| Variant | File | Use |
|---|---|---|
| Symbol, inherit | `assets/logos/fold-symbol.svg` | `currentColor` — the source of truth. |
| Symbol, accent | `assets/logos/fold-symbol-accent.svg` | Default app bar. |
| Symbol, ink | `assets/logos/fold-symbol-ink.svg` | Monochrome documents, print. |
| Symbol, inverse | `assets/logos/fold-symbol-inverse.svg` | On indigo. |
| Wordmark | Symbol + "Fold" set in Inter 640, -0.03em | Composed in markup; no separate file. |

**Clear space:** one panel width on all sides. **Minimum size:** 16px for the symbol, 80px wide
for the lockup. **Misuse:** never rotate it, gradient it, re-set the wordmark in another face,
add a drop shadow, or stretch it to fill a non-square box.

## Components

26 components. Each has a file in `reference/components/` and a section in `fold-ai-dev.css`.
**Ported** says whether Sova's `src/design/base.css` has rules for it today (rule selectors, not
comments): `yes`, `no`, or `partial` with what is missing.

| Component | Variants | Sizes | Key rule | Ported |
|---|---|---|---|---|
| Button | primary, secondary, destructive, ghost, icon, split | sm 36 · md 44 · lg 52 | One primary per view. Destructive outlined, never filled. A split joins an action and its ▾ menu. | partial — no `.button-lg` |
| Chip | success, warn, error, info, accent, solid, count | 16px | Status is round. A dot *and* the word — never hue alone. One chip: every status pill, tag and count uses it, never sized or nudged on its screen. | yes |
| Input | text, textarea, mono, invalid | md 44 | Label always present; placeholder is never the label. A field is a column; label and control on one line is a Form row. | partial — no `.input-invalid` rule (invalid is styled through `.input[aria-invalid="true"]`, not the class) |
| Form | section, list of rows, row that opens, choice cards, stacked fields, confirm | row ≥44 | Every row shows its value. Controls end on one line. Each heading is nearest to what it names. | yes |
| Select | select, combobox | md 44 | Options are 44px targets too. | partial — no combobox (`.combobox-list`, `.combobox-option`) |
| Toggle | checkbox, radio, switch | 18px box / 40px switch | The label row is the target, not the 18px box. | partial — no `.toggle-radio`; Sova's switch adds a mixed state (an indeterminate input: knob halfway, a dash in it) and `.toggle-held` (set but not in force: drawn disabled, still pressable), and draws its track's edge as an inset ring so the knob's 4px inset is exact |
| Card | resting, raised, interactive | — | Interactive cards need a focus ring, not just a hover. | partial — no `.card-raised` |
| App bar | — | 56px | Brand, context, and status. Never actions that belong to content. | no |
| Rail & bottom bar | rail, bottombar | 44px items | One or the other, never both. Bottom under 768px. | no |
| Tabs | — | 44px | Tabs switch views; they never submit. State goes in the URL. | yes |
| Breadcrumb | — | — | Last item is current and not a link. | no |
| Banner | success, warn, error, info | — | In-flow and persistent. Carries the fact itself. | yes |
| Toast | with action | — | Transient. **Never the only copy of a fact.** Every toast times out; one with an action waits 6s and pauses under the pointer or focus. | partial — no `.toast-action` |
| Empty state | — | — | Live fact first, absence second. | yes |
| Skeleton | line, title, row | — | Matches the shape of what's loading, or it's a lie. | yes |
| List & row | interactive, selected, group label | 44px row | Whole row is the target. | yes |
| Tree | branch, leaf, selected | 44px row | One 12px indent step per level — depth is the guide rule's job, never width the name pays for. A branch is a `<details>`, so it collapses with no script. | no |
| Table | stacked below 768 | — | At folded width a table is not a table. **Always inside a `.table-wrap`** — that is the box it measures. | no |
| Filter bar | filter, set, order, count | md 44 | The count lives in the bar with the filters it answers to. A set filter says its value in words, never by tint alone. | no |
| Meter | measure, ghost | 6px track | Number first, bar second, **never a bar alone**. The third term is context, not the denominator. | yes |
| Modal | — | ≤520px | Becomes a sheet at folded width. Only a dialog with its own navigation is wider: the app's `.modal-wide`, 1120px. | yes |
| Sheet | — | ≤85vh | Arrives inside the thumb arc. | partial — no `.sheet`; only `.sheet-grip`, as a folded-width state of `.modal` |
| Popover | menu: one-line, detail (label + description), mono, checked, disabled, busy, section label, separator | ≥200px · 44px rows | **Every menu, dropdown, ⋯ overflow and flyout is a `.popover` of `.popover-item` rows** — see Menus & dropdowns. Its trigger is always visible, never revealed on hover. | yes |
| Tooltip | on a term, on a figure, start · end aligned | ≤32ch | One sentence, on hover and keyboard focus. **Never the only place a fact lives.** | yes |
| Run timeline | done, running, waiting, failed | — | Every step says what happened; a failure says what it did *not* touch. | no |
| Diff viewer | unified, split ≥768 | — | Added/removed carry a gutter sign as well as a color. Split measures its `.diff`, not the window. | no |
| Approval bar | — | — | Sticky at folded width, inline from unfolded — measured on its `.pane`. Destructive apart from primary. | no |
| Chat thread | worker, user, tool | — | Tool turns are mono and visually quieter than either speaker. | partial — no `.message-tool` |
| Utilities | text styles, stacks, rows, measure | — | A gap comes from a stack or a cluster, never from a margin on the child. | partial — no `.text-display-l`, `.text-accent`, `.text-success`, `.page` |

Sova's own `.timeline` is a different component (its session axis), not Run timeline; the chip
status-word mapping lives in `reference/components/chip.md`.

## Menus & dropdowns

Anything that opens from a trigger and closes on a pick is a `.popover` holding `.popover-item`
rows: a ⋯ overflow menu, a dropdown, a picker, a flyout, a "Move to…" list. There is one menu-row
component. When the user types to filter, use a native `<select>` or the `.combobox-*` listbox
instead: those are `role="option"` rows, not menu rows.

| Row | Class | Alignment |
|---|---|---|
| One line: a verb or a value | `.popover-item` | Icon, check and label on the row's 44px center line, built in |
| Label + description (a mode, a profile, a row that says why it can't run) | `.popover-item.popover-item-detail` holding `.popover-item-text` > `.popover-item-label` + `.popover-item-desc` | Top-aligned; icon and check on the label's line |
| A machine name as the label (an id, a mode) | add `.popover-item-mono` | The label's line box follows the mono size |
| Leading icon | `.icon` as a direct child, or `.popover-item-icon` around anything that is not one glyph | Muted; the label carries the meaning |
| Trailing value, shortcut, chevron | `.popover-item-end` | Pushed to the end; never the only label |

**Choosing one or several.** A row that is a choice is `role="menuitemradio"` or
`"menuitemcheckbox"` with `aria-checked`, and carries `.popover-item-check` as its first child. The
check shows only while the row is checked and the row is tinted, so the state reads from a shape,
not from tint alone. **Disabled** is `aria-disabled="true"` plus the reason in `.popover-item-desc`,
never a silent gray-out. **Pending** is `aria-busy="true"`: full ink, a progress cursor. **Section
labels** are `.popover-label` (mono micro caps), each group wrapped in `role="group"` and named
by its label. **Separators** are `.popover-sep` with `role="separator"`, between groups and
always before destructive rows. **A side action** on a row (a gear, a Resync) is its own
`button.button` beside the row, never inside it: a button nested in a `menuitemradio` loses its role.

**Never borrow another component's row class for a menu, and never set `align-items` or vertical
padding on a menu row yourself.** A borrowed row brings its own alignment, and an override at the
same specificity loses or wins on source order alone, with no error either way. If a row needs
something this table lacks, add a variant here and in `fold-ai-dev.css` first.

## Class index

| Component | Selectors |
|---|---|
| Button | `.button` `.button-primary` `.button-destructive` `.button-ghost` `.button-sm` `.button-lg` `.button-icon` `.button-split` `.button-row` · demo only: `.is-hover` `.is-focus` `.is-active` `.is-disabled` |
| Chip | `.chip` `.chip-dot` `.chip-success` `.chip-warn` `.chip-error` `.chip-info` `.chip-accent` `.chip-solid` `.chip-count` |
| Input | `.field` `.field-label` `.field-hint` `.field-error` `.input` `.textarea` `.input-mono` `.input-invalid` · demo only: `.is-hover` `.is-focus` `.is-disabled` |
| Form | `.form` `.form-section` `.form-head` `.form-head-end` `.form-title` `.form-lead` `.form-body` `.form-stack` `.form-group` `.form-legend` `.form-group-end` `.form-list` `.form-list-dense` `.form-row` `.form-row-short` `.form-row-wide` `.form-row-fact` `.form-row-text` `.form-row-label` `.form-row-hint` `.form-row-control` `.form-row-value` `.form-row-end` `.open-row` `.open-row-head` `.open-row-toggle` `.open-row-control` `.open-row-value` `.open-row-action` `.open-row-chevron` `.open-row-body` `.form-switch` `.form-checks` `.form-number` `.input-num` `.form-actions` `.form-empty` `.choices` `.choice` `.choice-text` `.choice-title` `.choice-tags` `.choice-desc` `.confirm` `.confirm-actions` `.confirm-options` |
| Select | `.select` `.select-wrap` `.select-caret` `.combobox-list` `.combobox-option` |
| Toggle | `.toggle` `.toggle-box` `.toggle-radio` `.toggle-switch` |
| Card | `.card` `.card-head` `.card-title` `.card-body` `.card-foot` `.card-raised` `.card-interactive` |
| App bar | `.appbar` `.appbar-brand` `.appbar-title` `.appbar-spacer` |
| Rail & bottom bar | `.rail` `.rail-collapsed` `.bottombar` `.navitem` `.navitem-active` `.navitem-label` |
| Tabs | `.tabs` `.tab` `.tab-active` |
| Breadcrumb | `.breadcrumb` `.breadcrumb-sep` `.breadcrumb-current` |
| Banner | `.banner` `.banner-title` `.banner-body` `.banner-icon` `.banner-success|warn|error|info` |
| Toast | `.toast` `.toast-body` `.toast-action` `.toast-stack` |
| Empty state | `.empty` `.empty-mark` `.empty-title` `.empty-body` `.empty-action` |
| Skeleton | `.skeleton` `.skeleton-line` `.skeleton-title` `.skeleton-row` |
| List | `.list` `.list-row` `.list-row-interactive` `.list-row-selected` `.list-main` `.list-title` `.list-meta` `.list-group-label` |
| Tree | `.tree` `.tree-branch` `.tree-row` `.tree-row-selected` `.tree-twist` `.tree-mark` `.tree-name` `.tree-meta` `.tree-children` |
| Table | `.table-wrap` `.table` `.table-stack` `.table-num` `.table-mono` |
| Filter bar | `.filterbar` `.filterbar-filters` `.filterbar-filter` `.filterbar-filter-on` `.filterbar-value` `.filterbar-order` `.filterbar-count` |
| Meter | `.meter` `.meter-head` `.meter-label` `.meter-value` `.meter-of` `.meter-track` `.meter-fill` `.meter-context` `.meter-ghost` |
| Overlay | `.scrim` `.modal` `.modal-head` `.modal-title` `.modal-body` `.modal-foot` `.sheet` `.sheet-grip` `.popover` `.popover-item` `.popover-item-detail` `.popover-item-mono` `.popover-item-icon` `.popover-item-check` `.popover-item-text` `.popover-item-label` `.popover-item-desc` `.popover-item-end` `.popover-label` `.popover-sep` |
| Tooltip | `.tip` `.tip-bubble` `.tip-start` `.tip-end` `.tip-static` |
| Run timeline | `.timeline` `.timeline-step` `.timeline-marker` `.timeline-title` `.timeline-meta` `.timeline-body` `.timeline-done|running|waiting|failed` |
| Diff viewer | `.diff` `.diff-file` `.diff-stat-add` `.diff-stat-del` `.diff-hunk` `.diff-line` `.diff-gutter` `.diff-add` `.diff-del` `.diff-split` |
| Approval bar | `.approvalbar` `.approvalbar-summary` `.approvalbar-spacer` |
| Chat thread | `.thread` `.message` `.message-head` `.message-author` `.message-body` `.message-user` `.message-tool` |
| Utilities | `.text-display-xl` `.text-display-l` `.text-heading-m` `.text-heading-s` `.text-body` `.text-caption` `.text-mono` `.text-eyebrow` `.text-muted` `.text-accent` `.text-success` `.text-warn` `.text-error` `.text-num` `.stack` `.stack-2` `.stack-5` `.cluster` `.spread` `.page` `.pane` `.measure` `.prose` `.visually-hidden` |

## Tokens by group

`tokens.css` is the only source of raw values; this is the map.

| Group | Tokens |
|---|---|
| Semantic color | `--color-bg` `--color-surface` `--color-sunken` `--color-ink` `--color-ink-2` `--color-ink-muted` `--color-border` `--color-border-strong` `--color-accent` `--color-accent-hover` `--color-accent-tint` `--color-on-accent` |
| Status | `--status-success|warn|error|info`, `--status-*-bg` |
| Diff | `--diff-add-bg` `--diff-add-ink` `--diff-del-bg` `--diff-del-ink` `--diff-gutter` |
| Type | `--font-display` `--font-body` `--font-mono`, `--fw-regular|medium|semibold|display`, `--fs-*` + `--lh-*` (8 steps), `--ls-display|heading|body|eyebrow` |
| Space | `--space-1` … `--space-9` |
| Radius | `--r-none` `--r-xs` `--r-sm` `--r-md` `--r-lg` `--r-xl` `--r-full` |
| Stroke | `--stroke-thin` `--stroke-icon` |
| Size | `--tap-min` `--row-height` `--control-sm|md|lg` |
| Shadow | `--shadow-1` `--shadow-2` `--shadow-3` |
| Focus | `--focus-width` `--focus-offset` `--focus-color` `--focus-ring` |
| Motion | `--dur-fast` `--dur-base` `--dur-slow` `--ease-standard` |
| Layout | `--bp-unfolded` `--bp-desktop` `--page-max` `--measure` |

The `--brand-*` layer beneath these holds the raw hex per theme. **Consume the semantic tokens,
never the brand layer** — a component that reads `--brand-indigo` directly stops following the
theme.
