---
name: fold-ai-dev-design
description: "Sova's design system. REQUIRED before any change to Sova's UI: editing a .tsx or .css file in src/, writing on-screen text, building a UI prototype, or reviewing a screen."
user-invocable: true
---

**Read all of this file first**, with the read tool, before your first change to Sova's UI: not a slice with `sed`,
`head` or a line range. Then read the page **Where to look** names for each thing you touch. A form, a settings page
or any group of fields is `reference/components/form.md`.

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
| **A form, a settings page, a section, a group of fields** | `components/form.md` |
| Any word on a screen | `writing.md` |
| A button or split button | `components/button.md` |
| A status chip, badge or count | `components/chip.md` |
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
| Whether the app has a component · a class's exact name · a token | `index.md` |

**What breaks with no error.** Each of these renders wrong with no error, and a green build won't
show it:

- **A class with no CSS rule renders unstyled.** This holds for a class you make up, one you rename,
  and one whose stylesheet you delete, as well as the skill's own. Text runs into its label and gaps
  vanish. Before you finish, search `src/**/*.css` for every class in your markup.
- **The app has only part of this system.** It loads `src/design/base.css`, not this folder's CSS. No rules in the app:
  app bar, rail & bottom bar, breadcrumb, tree, table, filter bar, run timeline, diff viewer, approval bar.
  Others are partly there (`reference/index.md`, **Ported**). To use one, port it into `base.css` first and change
  its Ported cell in the same edit.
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

The rules you break most easily:

- **Title Case on buttons**, sentence case everywhere else. A button names its object: `Discard Run`.
- Digits always. No exclamation marks, no emoji, no apology.
- An error says what happened, what it means for the work, and what to do.
- An empty state gives a live fact before the absence.
- A fact goes in the smallest place that carries it: a value or chip, then a control's reason, a tooltip, one
  sentence. Never explain why the product works this way, and never copy a sentence from `.sova/spec/`.

**Before you write on-screen text, read `reference/writing.md`**: grammar, a pattern for each kind of message, and
how long each may be.

## Color

One saturated color, `--color-accent`; three text weights, `--color-ink`, `--color-ink-2`, `--color-ink-muted`; three
grounds, `--color-bg` (paper), `--color-surface`, `--color-sunken`; two borders, `--color-border` for dividers and
`--color-border-strong` for controls. Every value and its measured contrast: `reference/foundations/colors.md`.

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

**Status colors** are `--status-success`, `-warn`, `-error` and `-info`, each with a soft `-bg` for banners and chips.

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

37 line icons in `assets/icons/functional/`, Sova's own in the app's `public/icons/` (`IconName` in
`src/components/ui.tsx`). 24px grid, 1.5px stroke in both themes, `currentColor`. **Inline the SVG**: an `<img>`
follows neither `currentColor` nor the theme. Never use an external icon library. Names, and how to add one:
`reference/brand/iconography.md`. The logo: `reference/brand/logo.md`.

## Menus & dropdowns

Anything that opens from a trigger and closes on a pick is a `.popover` of `.popover-item` rows. **Never borrow
another component's row class for a menu, and never set `align-items` or vertical padding on a menu row**: the
override wins or loses on source order alone, with no error. Rows, states and side actions:
`reference/components/overlay.md`, Menus & dropdowns.
