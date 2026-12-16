---
watches: ["pi-config/extensions/mode/align*.ts", "pi-config/extensions/mode/review*.ts", "server/align-state.ts", "server/align-settings.ts"]
alsoUpdate: ["pi-config/extensions/mode/README.md"]
---
# align

The minor mode in which the agent investigates, records an alignment with the `align` tool (findings, approach,
rejected alternatives, questions with recommendations), then waits for the user's answers. Sova renders the
alignments as cards and owns its settings file.

## What lives here

- `pi-config/extensions/mode/README.md`, "Minor modes", "Alignments" and "Writing style and Visuals"; the site pages
  `site/src/content/docs/modes/align/` (`index.md`, `review.md`). Requirements: §chat/alignment
  (§chat.alignment/settings-file, §chat.alignment/visuals).
- Code: `align.ts` (the details shape and fold), `align-tool.ts`, `align-file.ts`, `align-ui.ts`,
  `align-settings.ts`, the align text in `minor.ts`, and the adversarial review (`review-prompt.ts`).
- Tests: `cd pi-config/extensions/mode && node --test align.test.ts align-settings.test.ts review.test.ts`; how the engine runs align (the nudge, style, Eagerness, Visuals, review) in `server/modes/engine-hooks.test.ts`, `engine-rules.test.ts`, `engine-review.test.ts` and the golden recordings.

## What Sova relies on

**The tool's results.** Each `align` result's `details` is `{v: 1, doc?, changes, line, exempt?}`: the touched
alignment's whole snapshot, newest per id on the branch wins. Sova reads it for the card, the composer chip and the
session list (`SessionSummary.align`). `align.ts` (builtins only) holds the shape, its strict check
`normalizeAlignDetails` and the one fold `foldAlignments`; `server/transcript.ts` and `server/align-state.ts` import
it, so the transcript's align row and the session list read what the extension writes with its own code. A feature
request chat (§app.project-assistant/feature-chats) gets a Sova-served `align` (`server/feature-chat-align.ts`) built
on `applyAlignCall` with no `technical`, `import`, `status` or `exempt`; its results' documents become the owner
page's plan card (`server/baton-view.ts` `planOf`). A change to `applyAlignCall`'s op table or the details shape
reaches both.
- **Decisions**: `basisOfDecision` reads the recorded basis, with `by` a basis marker only on a pre-id
  decision. The card mirrors the rule. A new decision has a project-safe statement, never a user quote;
  `decide` without a basis records `unknown`. Reopen and drop retire it into the question's
  `decisionHistory`, oldest first. Never rewrite an earlier ask, chosen option or target on edit, or
  invent an id for a legacy decision. Freeze the recommendation and its project-safe rationale at answer
  time; an accepted recommendation is not the user's reason. A `delegated` choice belongs to the agent,
  not the person who delegated. `reasonBy` names the source of a supplied choice reason, not necessarily
  the chooser. The model at create/add/edit is the recommender (unknown on import); the model at answer
  time records the decision and, only for delegation, chooses it. Never fill a missing model on reload.
  With spec on, a go-ahead offers the decision JSON for a draft, and new answers during implementation
  offer just those new decisions. The agent exports only if the project has a spec. Align never writes a spec.
- **An option's `tradeoff` is its consequence line**: one plain line on what happens if the user picks it. Sova
  sends it, with the ask and the recommendation, to the alignment card's triage (`server/align-triage.ts`,
  §app.decisions/align-triage: a stakes chip per open question, one decision per card version). Renaming the field
  or dropping the line breaks that reader; accepting never depends on it.
- The hidden `align-state` / `align-nudge` custom messages must stay hidden in Sova (`display: false`).
- An older session's `align-doc` custom entries are read-only.

**The plan a chat hands its workers.** Settings → Experimental's **Hand a chat's plan to its workers** has a
file of its own at the agent dir's root, `align-worker-card.json` (`align-worker-card.ts`: strict parse, tolerant
reader, atomic writer, off unless it says `on`; Sova's `server/web-settings.ts` writes it from the page and Sova's
engine reads it at every worker start). On, a chat building an **implementing** alignment hands it to the workers it
starts: `workerCardText(docs)` (`align.ts`) is the slice — the title, summary, each decided question's topic and
decision, the steps, the technical notes and the findings, last touched first, at most 3 in full and the rest named by
id and title, and never an option list, a drawing, a recommendation, a rejected alternative, a review record or a
dropped question — and `workerCardPlan` the `{id, title}` a worker's row names it by. The engine publishes both on
`mode:worker` from `publishWorkerModes` (on every state change, on the discovery event, after an align call and
after the alignments are restored at start and at `tree`), and a coordinated team's member is handed
`workerCardHeldText(coordinator)` instead. The chat's own text gains one paragraph while it is on
(`WORKER_CARD_PARAGRAPH`, or the Delegate+align bridge's clause in its place). Off, no field and no word is added
anywhere: the worker recordings and the chat's align text are today's bytes.

**The settings file.** `mode-align.json` (agent dir) holds the Eagerness, writing style and Visuals:
`{version: 1, style: "pm" | "simplified" | "default", visuals, eagerness?: "careful"}` (`default` is shown as
Technical and never migrated; no `eagerness` is Eager, and the writer stores it only for Careful so an Eager file
keeps the bytes older devices accept; §chat.alignment/eagerness). One module, `align-settings.ts` (builtins only plus `mode/delegate.ts`), holds the shape, the strict
parse, a reader that reads a missing or malformed file as Project manager with Visuals off, the atomic writer and
`resolveAlign`. Settings → Alignment writes it; it syncs like
`mode-spec.json`. A subagent profile's optional `alignment` `{eagerness?, style?, visuals?}` overrides it field by field
(§chat.alignment/settings-file).
- **Eagerness** is re-read at each turn boundary like the style; only the align block's trigger paragraph
  (`ALIGN_TRIGGER_PARAGRAPHS`) and the settle nudge's mark gate depend on it. The tool's description, its guideline
  and the Delegate bridge carry `ALIGN_TRIGGER_SHARED` and never name a choice: never make them depend on it (it
  would change the tool set and restart Claude Code chats). A change reaches an open chat as one hidden `mode-note`
  (`buildAlignEagernessNote`) whose details record `eagerness` / `headEagerness`; a Careful head is in its `mode-head`
  record (`eagerness: "careful"`; none: Eager).
- **Style** is re-read by every session at each turn boundary. A change reaches an open chat as one hidden
  `mode-note` whose details record `style` / `headStyle`. A head fixed in a style other than Technical records it in the
  extension's own `mode-head` custom entry `{v: 1, style}` (none: Technical, once a prompt went out since the last
  compaction). These history fallbacks stay `"default"` whatever the missing-file default is: they say what a head
  was sent with, so an older chat's head rebuilds byte for byte.
- **Documents** record the style of their latest change (`doc.style`), Technical as `"default"`; a document with
  no `style` predates that and its card names no style.
- **Visuals** are read at session start. In Sova they come from the chat's `sova-align-launch` state entry
  `{v: 1, review, visuals}` (Sova's own, written with the chat's first message; the first in the file holds), handed
  over as the `align-visuals` flag `on` | `off`. In the TUI the flag is absent and the file is read. Visuals bring the
  vis tools ([vis](../vis/overview.md), `visToolsWanted`).

## When you change it, also update

- The details shape, the fold or a hidden message: `normalizeAlignDetails`, the README, Sova's card and session-list
  readers, and the golden fixtures under `server/harness/pi/golden/` if a recorded shape moves.
- The style or Visuals rules: the README's "Writing style and Visuals", Settings → Alignment, and the site pages.
- The plan hand-off: the Experimental switch's file, its slice or its wording (`workerCardText`, `workerCardHeldText`,
  `WORKER_CARD_PARAGRAPH`), and the row's mark (`WorkerInfo.plan`, §app.subagents-pane/worker-rows).
- With spec on too, the align call that sets an alignment implementing ends with the Agree step (`align-tool.ts`):
  keep it in step with [spec](../spec/overview.md).
