# Input

## Purpose

A 44px field with a real label. The placeholder is never the label — it disappears the moment someone types, and a form you cannot re-read is a form you cannot check.

## Styles

| Class | Role | Notes |
|---|---|---|
| `.field` | Label + control + message column | `--space-2` gap |
| `.field-label` | 12.5px semibold label | Always present |
| `.field-hint` | Muted help text | Below the control; in a `.form-row`, below the label (`form.md`) |
| `.field-error` | Error message | Pairs with `aria-invalid` |
| `.input` | Base — 44px, 8px radius | `--control-md` |
| `.textarea` | Added to `.input` on a `<textarea>` | `class="input textarea"`: 88px at least, grows by its corner. Alone it has no box |
| `.input-mono` | Mono content | IDs, paths |
| `.search` | Wraps a search box and its magnifier | The icon first, inside the box |
| `.input-invalid` | Error border | Use with `aria-invalid="true"` |
| `.is-hover / .is-focus / .is-disabled` | Static states on `.input` | **Demo only** — production uses pseudo-classes |

## Tokens used

- `--control-md` — 44px height.
- `--r-md` — 8px corner.
- `--color-border-strong` — Resting border, 3:1.
- `--color-accent` — Focused border and ring.
- `--status-error` — Invalid border and message.

## Variants & states

### Labeled field

```html
<div class="field">
  <label class="field-label" for="run-name">Run name</label>
  <input class="input" id="run-name" placeholder="Add rate limiting">
  <span class="field-hint">Shown in the queue and in the run log.</span>
</div>
```

### Long text

```html
<div class="field">
  <label class="field-label" for="notes">Notes for the worker</label>
  <textarea class="input textarea" id="notes"></textarea>
</div>
```

### Search

```html
<div class="search">
  <svg class="icon" aria-hidden="true">…</svg>
  <input class="input" type="search" aria-label="Find a run" placeholder="Find a run">
</div>
```

### Invalid

```html
<input class="input input-invalid" aria-invalid="true" value="prototype/gone">
<span class="field-error">That branch doesn't exist. Pick one that does.</span>
```

The `.is-hover`, `.is-focus`, `.is-active` and `.is-disabled`
helpers are **documentation scaffolding only** — production code uses the real pseudo-classes.

## DO / DON'T

- **DO** Always ship a visible `<label>` tied by `for` — a placeholder vanishes exactly when the user needs it.
- **DO** Say what to do in an error, not just what broke — "Pick one that does" is actionable; "Invalid" is not.
- **DO** Use `.input-mono` for IDs and paths — it signals the value is exact.
- **DO** Use `form.md`'s rows when the label and control share a line — `.field` is a column.
- **DON'T** Use the placeholder as the label — it fails on review, on autofill, and for screen readers.
- **DON'T** Shrink an input below 44px — it is the most-tapped control in any form.
- **DON'T** Color an invalid field without a message — color alone does not say what is wrong.
- **DON'T** Restate `flex-direction` on your own class to undo `.field` — `.form-row` and `.form-switch` are the rows; a third one drifts.
