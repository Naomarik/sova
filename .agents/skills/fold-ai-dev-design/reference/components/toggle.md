# Toggle

## Purpose

Checkbox, radio, and switch, sharing one label row. The label row is the target, not the 18px box — a control you have to aim at is a control that gets missed on a moving train.

## Styles

| Class | Role | Notes |
|---|---|---|
| `.toggle` | Label row — 44px target | Wraps a hidden native input |
| `.toggle-box` | 18px visual box | The input's type draws it: a tick for a checkbox, a dash when mixed, round with a ring for a radio |
| `.toggle-held` | Set but not in force | Drawn as disabled, still pressable |
| `.toggle-switch` | 40×24 track and knob | One thing on or off |

## Tokens used

- `--tap-min` — 44px row height.
- `--r-xs / --r-full` — Square checkbox / round radio and switch.
- `--color-accent` — Checked fill.
- `--dur-fast` — Knob travel.

## Variants & states

### Checkbox

```html
<label class="toggle">
  <input type="checkbox" checked><span class="toggle-box"></span>
  Auto-approve runs that only touch tests
</label>
```

### Switch

```html
<label class="toggle toggle-switch">
  <input type="checkbox" checked><span class="toggle-box"></span>
  Notify me when a run wants a decision
</label>
```


## DO / DON'T

- **DO** Wrap the input in the label — the whole row becomes the target with no extra markup.
- **DO** Use a switch for one thing that is on or off, and let it save the way the form around it does — under a Save button it is a pending change like any other row; with no Save button it applies at once.
- **DO** Use checkboxes to pick several from a set — a switch says on or off, not chosen.
- **DO** Keep the native input in the DOM — it carries keyboard and screen-reader behavior for free.
- **DON'T** Replace the native input with a `<div>` — you inherit every accessibility bug you then have to fix.
- **DON'T** Mix switches that apply at once with ones that wait for Save in one block — nobody can tell which is which.
- **DON'T** Shrink the row below 44px to fit more settings — a settings list is not where density pays.
