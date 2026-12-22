# Component list, class index and tokens

Look here for whether a component exists in the app, for the exact name of a class, or for a token.

## Components

26 components. Each has a file in `reference/components/` and a section in `fold-ai-dev.css`.
**Ported** says whether Sova's `src/design/base.css` has rules for it today (rule selectors, not
comments): `yes`, `no`, or `partial` with what is missing.

| Component | Variants | Sizes | Key rule | Ported |
|---|---|---|---|---|
| Button | primary, secondary, destructive, ghost, icon, split | sm 36 · md 44 · lg 52 | One primary per view. Destructive outlined, never filled. A split joins an action and its ▾ menu. | partial — no `.button-lg` |
| Chip | success, warn, error, info, accent, solid, count | 16px | Status is round. A dot *and* the word — never hue alone. One chip: every status pill, tag and count uses it, never sized or nudged on its screen. | yes |
| Input | text, textarea, search, mono, invalid | md 44 | Label always present; placeholder is never the label. A field is a column; label and control on one line is a Form row. | partial — no `.input-invalid` rule (invalid is styled through `.input[aria-invalid="true"]`, not the class) |
| Form | section, list of rows, row that opens, choice cards, stacked fields, confirm | row ≥44 | Every row shows its value. Controls end on one line. Each heading is nearest to what it names. | yes |
| Select | select, combobox | md 44 | Options are 44px targets too. | partial — no combobox (`.combobox-list`, `.combobox-option`) |
| Toggle | checkbox, radio, switch; mixed, held | 18px box / 40px switch | The label row is the target, not the 18px box. What is chosen reads from a shape: a tick, a dash, a ring, a knob. | yes |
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
| Utilities | text styles, stacks, rows, measure | — | A gap comes from a stack or a cluster, never from a margin on the child. | partial — no `.text-accent`, `.text-success`, `.page` |

Sova's own `.timeline` is a different component (its session axis), not Run timeline; the chip
status-word mapping lives in `reference/components/chip.md`.

## Class index

| Component | Selectors |
|---|---|
| Button | `.button` `.button-primary` `.button-destructive` `.button-ghost` `.button-sm` `.button-lg` `.button-icon` `.button-split` `.button-row` · demo only: `.is-hover` `.is-focus` `.is-active` `.is-disabled` |
| Chip | `.chip` `.chip-dot` `.chip-success` `.chip-warn` `.chip-error` `.chip-info` `.chip-accent` `.chip-solid` `.chip-count` |
| Input | `.field` `.field-label` `.field-hint` `.field-error` `.search` `.input` `.textarea` `.input-mono` `.input-invalid` · demo only: `.is-hover` `.is-focus` `.is-disabled` |
| Form | `.form` `.form-section` `.form-head` `.form-head-end` `.form-title` `.form-lead` `.form-body` `.form-stack` `.form-group` `.form-legend` `.form-group-end` `.form-list` `.form-list-dense` `.form-row` `.form-row-short` `.form-row-wide` `.form-row-fact` `.form-row-text` `.form-row-label` `.form-row-hint` `.form-row-control` `.form-row-value` `.form-row-end` `.form-picks` `.form-picks-no-first` `.form-picks-no-last` `.form-table` `.form-table-names` `.form-table-row` `.open-row` `.open-row-head` `.open-row-toggle` `.open-row-control` `.open-row-value` `.open-row-action` `.open-row-chevron` `.open-row-body` `.form-switch` `.form-switch-bare` `.form-checks` `.form-number` `.input-num` `.form-actions` `.form-empty` `.choices` `.choice` `.choice-text` `.choice-title` `.choice-tags` `.choice-desc` `.choice-group` `.choice-group-title` `.confirm` `.confirm-actions` `.confirm-options` `.status-panel` `.status-panel-head` `.status-panel-main` `.status-panel-icon` `.status-panel-accent` `.status-panel-success` `.status-panel-warn` `.status-panel-error` `.status-panel-text` `.status-panel-title` `.status-panel-meta` `.status-panel-actions` `.status-panel-body` `.status-panel-foot` `.form-steps` `.form-steps-across` `.form-step` `.form-step-mark` `.form-step-label` `.form-step-state` `.form-step-detail` |
| Select | `.select` `.select-wrap` `.select-caret` `.combobox-list` `.combobox-option` |
| Toggle | `.toggle` `.toggle-box` `.toggle-switch` `.toggle-held` |
| Card | `.card` `.card-head` `.card-title` `.card-body` `.card-foot` `.card-raised` `.card-interactive` |
| App bar | `.appbar` `.appbar-brand` `.appbar-title` `.appbar-spacer` |
| Rail & bottom bar | `.rail` `.rail-collapsed` `.bottombar` `.navitem` `.navitem-active` `.navitem-label` |
| Tabs | `.tabs` `.tab` `.tab-active` |
| Breadcrumb | `.breadcrumb` `.breadcrumb-sep` `.breadcrumb-current` |
| Banner | `.banner` `.banner-main` `.banner-title` `.banner-body` `.banner-icon` `.banner-action` `.banner-success|warn|error|info` |
| Toast | `.toast` `.toast-body` `.toast-action` `.toast-stack` |
| Empty state | `.empty` `.empty-mark` `.empty-title` `.empty-body` `.empty-action` |
| Skeleton | `.skeleton` `.skeleton-line` `.skeleton-title` `.skeleton-row` |
| List | `.list` `.list-row` `.list-row-interactive` `.list-row-selected` `.list-main` `.list-title` `.list-meta` `.list-group-label` |
| Tree | `.tree` `.tree-branch` `.tree-row` `.tree-row-selected` `.tree-twist` `.tree-mark` `.tree-name` `.tree-meta` `.tree-children` |
| Table | `.table-wrap` `.table` `.table-stack` `.table-num` `.table-mono` |
| Filter bar | `.filterbar` `.filterbar-filters` `.filterbar-filter` `.filterbar-filter-on` `.filterbar-value` `.filterbar-order` `.filterbar-count` |
| Meter | `.meter` `.meter-head` `.meter-label` `.meter-value` `.meter-of` `.meter-track` `.meter-fill` `.meter-context` `.meter-ghost` |
| Overlay | `.scrim` `.modal` `.modal-head` `.modal-title` `.modal-body` `.modal-foot` `.modal-spacer` `.sheet` `.sheet-grip` `.popover` `.popover-item` `.popover-item-detail` `.popover-item-mono` `.popover-item-icon` `.popover-item-check` `.popover-item-text` `.popover-item-label` `.popover-item-desc` `.popover-item-end` `.popover-label` `.popover-sep` |
| Tooltip | `.tip` `.tip-bubble` `.tip-start` `.tip-end` `.tip-static` |
| Run timeline | `.timeline` `.timeline-step` `.timeline-marker` `.timeline-title` `.timeline-meta` `.timeline-body` `.timeline-done|running|waiting|failed` |
| Diff viewer | `.diff` `.diff-file` `.diff-stat-add` `.diff-stat-del` `.diff-hunk` `.diff-line` `.diff-gutter` `.diff-add` `.diff-del` `.diff-split` |
| Approval bar | `.approvalbar` `.approvalbar-summary` `.approvalbar-spacer` |
| Chat thread | `.thread` `.message` `.message-head` `.message-author` `.message-body` `.message-user` `.message-tool` |
| Utilities | `.text-display-xl` `.text-display-l` `.text-heading-m` `.text-heading-s` `.text-body` `.text-caption` `.text-mono` `.text-eyebrow` `.text-muted` `.text-accent` `.text-success` `.text-warn` `.text-error` `.text-num` `.stack` `.stack-2` `.stack-5` `.cluster` `.spread` `.page` `.pane` `.measure` `.prose` `.visually-hidden` `.icon` `.icon-sm` |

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

## Outside Sova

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

## Files

7 foundations, 2 brand topics, 26 components.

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
