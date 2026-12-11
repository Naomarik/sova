# Chip

## Purpose

A status, said twice — once in color and once in words. Chips are fully round because status is round and actions are not; the shape alone tells you this is something you read, not something you press.

## Styles

| Class | Role | Notes |
|---|---|---|
| `.chip` | Base — pill, 16px tall, semibold mono caps | `--r-full`; text from `--fs-micro`, never under 9.5px |
| `.chip-dot` | Dot inheriting `currentColor`: 4px inside a chip, its own size alone | Structural, not decorative |
| `.chip-success|warn|error|info|accent` | Status color | Sets text and dot |
| `.chip-solid` | Soft background fill | Pairs with a status class |
| `.chip-count` | Tabular numerals, no uppercase | For counts only |

## Tokens used

- `--r-full` — The pill shape that separates status from action.
- `--fs-micro` — The chip text is 1.5px under it, never below 9.5px.
- `--fw-semibold` — The chip label weight.
- `--status-*` — Text color per status.
- `--status-*-bg` — Fill for `.chip-solid`.

## Variants & states

### Status chip

```html
<span class="chip chip-warn"><i class="chip-dot"></i>Waiting</span>
```

### Solid

```html
<span class="chip chip-solid chip-success"><i class="chip-dot"></i>Merged</span>
```

### Count

```html
<span class="chip chip-count">7</span>
```


### Measurements

There is one chip. Every status pill, tag and count is `.chip`, and nothing outside its block sizes, pads or nudges one: when a chip looks off on one screen, the fix goes into `.chip`, where every screen gets it. Its measurements are its own, off the type and space scales on purpose.

| Part | Value | Why |
|---|---|---|
| Height | 16px (`--chip-h`) | One box for every chip, so a row never grows by the chip it holds. |
| Side padding | 6px | The chip's own measurement. |
| Dot to word | 5px | The chip's own measurement. |
| Dot | 4px | Inside a chip only; a dot standing alone keeps its own size. |
| Text | 9.5px semibold mono caps, `.08em` tracking | The one text size below the type scale, set by `.chip` alone. |
| Text size setting | 1.5px under `--fs-micro`, never below 9.5px | Larger text makes chips a step larger; smaller text leaves them at the floor. |
| Label position | Trimmed to cap height and baseline, padded back to 16px | The label sits in the middle of the box in every mono face, not only the default one. |

**A row that top-aligns** (its text may wrap) puts its chip on the first line with `margin-top: var(--chip-first-line)`, setting `--chip-line` when that line is not body text. That is placement in the row, never a nudge.

### Status words

A word that appears on many surfaces takes one chip everywhere, so it cannot be two things. The words and what each means belong to whatever spec defines them; this table assigns only the color. No spec owns these four words yet; the mapping stands for the first surface that uses them.

| Word | Chip | Why this severity |
|---|---|---|
| `available` | `.chip-success` | Working, inside its allowance. |
| `degraded` | `.chip-info` | Works now, worse than usual. A caveat, not a wait. |
| `rate-limited` | `.chip-warn` | Not right now, and it returns on its own. A wait. |
| `quota-exhausted` | `.chip-error` | Not until the allowance resets. A switch. |

**The order follows how far the thing is from doing the work you are about to start** — choose it · choose it knowing that · wait or choose another · choose another. `degraded` sits below `rate-limited` because a degraded thing answers now and a rate-limited one does not; coloring it higher tells a reader to avoid something that works.

**Severity is not selectability.** The chip is never the reason a row is disabled, so a warn or info chip must not be drawn as one. Every word carries a dot and the word — `available` included, because a row with no chip is neither.

## DO / DON'T

- **DO** Use `.chip` for every status pill, tag and count — one chip cannot drift; a second look always does.
- **DO** Always include the dot and the word — hue alone fails for colorblind users and in sunlight.
- **DO** Keep chip labels to one or two words — it is a label, not a sentence.
- **DO** Use `.chip-count` for numbers — tabular numerals stop a column from jittering.
- **DON'T** Put a click handler on a chip — if it does something it is a button — use `.button-sm`.
- **DON'T** Invent a sixth status color — four statuses plus accent cover every run state.
- **DON'T** Use a chip as a tag input — that is a combobox.
- **DON'T** Hand-roll a pill — a span with its own radius and padding compiles, looks close, and drifts from every other chip.
- **DON'T** Give a chip a local font-size, padding, vertical-align or margin to line it up — the nudge hides a fault in `.chip` on one screen and is wrong the day `.chip` is fixed.
