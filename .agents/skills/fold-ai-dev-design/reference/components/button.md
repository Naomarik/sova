# Button

## Purpose

The decision, made tappable. One primary per view — the thing the user came to do — and destructive actions are outlined rather than filled, because a filled red button is the most tappable thing on screen, which is exactly backwards.

## Styles

| Class | Role | Notes |
|---|---|---|
| `.button` | Base — 44px, 8px radius, 1.5px border | `--control-md` `--r-md` `--color-border-strong` |
| `.button-primary` | Filled accent | `--color-accent` / `--color-on-accent` |
| `.button-destructive` | Outlined error | Never filled |
| `.button-ghost` | Borderless, muted | Cancel and tertiary |
| `.button-sm / .button-lg` | 36px / 52px | Label size shifts with it |
| `.button-icon` | Square 44px | Requires `aria-label` |
| `.button-split` | Joins a main `.button` and its ▾ `.button-icon` | One outline, `--stroke-thin` divider; neither part shrinks |
| `.button-row` | A line of buttons | 8px apart, wraps; under a block in a form, use `.form-actions` |
| `.is-hover / .is-focus / .is-active / .is-disabled` | Static states on `.button` | **Demo only** — production uses pseudo-classes |

## Tokens used

- `--control-sm|md|lg` — 36 / 44 / 52px heights.
- `--r-md` — 8px corner.
- `--color-accent / --color-on-accent` — Primary fill and its label.
- `--color-border-strong` — Secondary border — the 3:1 value.
- `--status-error` — Destructive border and label.
- `--dur-fast / --ease-standard` — 120ms state transition.

## Variants & states

### Primary

```html
<button class="button button-primary">Approve</button>
```

### Secondary

```html
<button class="button">Review Changes</button>
```

### Destructive

```html
<button class="button button-destructive">Discard Run</button>
```

### Ghost

```html
<button class="button button-ghost">Cancel</button>
```

### Icon only

```html
<button class="button button-icon" aria-label="More actions">…</button>
```

### Split

```html
<div class="button-split"><a class="button" href="…">Overseer</a><button class="button button-icon" aria-haspopup="menu" aria-expanded="false" aria-label="Project overseers">…</button></div>
```

The `.is-hover`, `.is-focus`, `.is-active` and `.is-disabled`
helpers are **documentation scaffolding only** — production code uses the real pseudo-classes.

## DO / DON'T

- **DO** Keep exactly one primary per view — two primaries mean the product has not decided what the user should do.
- **DO** Name the object on a destructive action — "Discard" alone is a question, "Discard Run" is an answer.
- **DO** Keep destructive out of the thumb arc beside primary — one mis-tap on a train should not throw work away.
- **DON'T** Fill a destructive button — it becomes the most inviting target on screen.
- **DON'T** Put the ▾ inside the main part of a split button — a button nested in a button or link loses its role and its own target.
- **DON'T** Use `.button-sm` for an action on a line of its own, or as a surface's only action — small is for a button inside a row or a heading's line; a `.form` makes it 44px on a phone.
- **DON'T** Mix two button sizes on one line — the bigger one looks like a different kind of thing.
- **DON'T** Ship the `.is-*` state helpers in production — they are documentation scaffolding; use the real pseudo-classes.
