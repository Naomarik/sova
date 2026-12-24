# Writing

Every word on a screen. The four pillars are in `SKILL.md`, under Voice.

## Grammar · en-US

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

## Microcopy patterns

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

## Copy length

A screen is transparent and uncluttered. Say what the user needs to know, in the smallest
form that carries it. Work down this ladder and stop at the first row that fits.

| Where a fact goes | When | Limit | Example |
|---|---|---|---|
| A value, chip, or column | The fact belongs to one item. | A word or a figure. | The node in a `Node` column. `Not reported` in a memory slot. |
| A control's reason | The fact is why a control is disabled, refused, or does something non-obvious. | One line, on hover, press, or the disabled state. | Disabled `Archive`, reason "Turn active". |
| A tooltip | A term or figure worth defining once. Never the only place a fact lives. | One sentence. | `Free memory` with "Inside this machine's share, latest reading." |
| One sentence on the page | The fact is about the whole list or screen and no row or control can carry it. | One sentence under a title. Empty and error states may take two, per the patterns above. | "Sorted by free memory, most first." |
| A short paragraph | A form or a destructive act, where the user is choosing. | Two or three sentences, only what changes the choice. A confirmation says what goes away, then what stays. | "Installs inside the cell go away. The checkout, sessions, and transcripts stay." |

**Facts, not rationale** — why the product behaves this way stays out unless the user's choice
depends on it. **No spec quotation** — a sentence copied from `.sova/spec/` is a defect unless the spec
says the screen says it. **The user is capable** — define a product noun once, where it is first
met, then use it.
