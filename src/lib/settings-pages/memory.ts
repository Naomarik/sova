import type { Page } from "../../../shared/settings-kit";
import { SIZE_LINES } from "../memory-help";
import { sizeLabel } from "../memory-ui";

/** MEM-015's sentence for a stored UniiChat size outside the list, filled from the screen's values ({range}, {tokens}). */
const UNIICHAT_OUTSIDE_HINT =
  "How much summary the model reads each message. Bigger keeps more of the chat in fine detail but costs more each message ({range} is about {tokens} tokens); smaller merges older lines sooner and leans on the model opening them.";

/**
 * Settings → Memory's page (shared/settings-kit/page.ts), as its brief places the inventory items
 * (settings-parallel/briefs/memory.md): New chats start on (the help), Summarizer (its Reset, the Primary and Fallback
 * model rows), Summary sizes (its Reset, the two sizes and the line that says when they apply), then the stored-in
 * path. The headings, the intro and the hints are today's words (memory-help.ts; the sizes' labels as memory-ui.ts
 * reads them). J's sample sizes, unified reset and "The next summary uses these" lead are not used.
 *
 * Settled by RULINGS.md: MEM-004 keeps today's help shape (tabs with Left/Right) and the help opens in place; the
 * memory-type choice's heading is "New chats start on". Waiting on the declarations owner: `memory.new-chats-type` is
 * declared `setElsewhere` on this trunk, so the New chats start on row is not drawn yet; the help is.
 */
export const PAGE = {
  screen: "memory",
  intro:
    "With memory on, a small model summarizes each message of the chat into lines the chat's model works from. Pick it, and a fallback for when it can't run. A change applies from each chat's next summary.",
  sections: [
    {
      id: "new-chats",
      title: "New chats start on",
      items: [{ view: "how-it-works", facts: ["memory.how-it-works"], parts: ["memory.how-it-works#open", "memory.how-it-works#keyboard"] }],
    },
    {
      id: "summarizer",
      title: "Summarizer",
      reset: { settings: ["memory.summarizer", "memory.fallback"], label: "Reset to Defaults", part: "memory.summarizer#reset" },
      items: [
        {
          row: "memory.summarizer",
          copy: {
            picker: "worker",
            unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" },
            refused: "Memory uses the fallback, or summaries wait until one can.",
          },
        },
        {
          row: "memory.fallback",
          copy: {
            picker: "worker",
            // Kit 164: the legend "Fallback" repeats the none switch's own label, so it is read aloud only.
            hideLabel: true,
            none: {
              form: "switch",
              label: "Fallback",
              offLine: "No fallback: when the primary can't run, summaries wait until it can.",
              // Kit 163/169: turning Fallback on stages fallbackFor(primary) = the primary's backend, model and effort
              // blank (master MemorySettings.tsx:121, delegate-form.ts:212-213); the backend comes from MEMORY_VALUES.
              seed: { backend: "{backend}" },
            },
          },
        },
      ],
    },
    {
      id: "summary-sizes",
      title: "Summary sizes",
      reset: { settings: ["memory.size-uniichat", "memory.size-zoomable"], label: "Reset to Defaults", part: "memory.size-uniichat#reset" },
      items: [
        {
          row: "memory.size-uniichat",
          copy: {
            as: "select",
            choices: {
              "16": { label: sizeLabel("uniichat", 16), hint: SIZE_LINES.uniichat(16) },
              "32": { label: sizeLabel("uniichat", 32), hint: SIZE_LINES.uniichat(32) },
              "64": { label: sizeLabel("uniichat", 64), hint: SIZE_LINES.uniichat(64) },
              "128": { label: `${sizeLabel("uniichat", 128)} (default)`, hint: SIZE_LINES.uniichat(128) },
              "256": { label: sizeLabel("uniichat", 256), hint: SIZE_LINES.uniichat(256) },
            },
            outside: "{range}",
            outsideHint: UNIICHAT_OUTSIDE_HINT,
            outsideOrder: "numeric",
          },
        },
        {
          row: "memory.size-zoomable",
          copy: {
            as: "select",
            hint: SIZE_LINES.zoomable,
            choices: {
              "16": { label: sizeLabel("zoomable", 16) },
              "32": { label: `${sizeLabel("zoomable", 32)} (default)` },
              "64": { label: sizeLabel("zoomable", 64) },
              "128": { label: sizeLabel("zoomable", 128) },
              "256": { label: sizeLabel("zoomable", 256) },
            },
            outside: "{range}",
            outsideOrder: "numeric",
          },
        },
        { view: "sizes-applies", parts: ["memory.size-uniichat#applies"] },
      ],
    },
    { id: "stored-in", items: [{ view: "stored-in", parts: ["frame:memory#stored-in"] }] },
  ],
} as const satisfies Page<"memory">;
