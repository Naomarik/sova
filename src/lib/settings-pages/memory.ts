import type { Page } from "../../../shared/settings-kit";
import { SIZE_LINES, uniichatTokens } from "../memory-help";
import { sizeLabel } from "../memory-ui";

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
      items: [
        { reset: ["memory.summarizer", "memory.fallback"], label: "Reset to Defaults", part: "memory.summarizer#reset" },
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
            none: {
              none: { label: "No fallback", hint: "No fallback: when the primary can't run, summaries wait until it can." },
              some: { label: "Fallback" },
            },
          },
        },
      ],
    },
    {
      id: "summary-sizes",
      title: "Summary sizes",
      items: [
        { reset: ["memory.size-uniichat", "memory.size-zoomable"], label: "Reset to Defaults", part: "memory.size-uniichat#reset" },
        {
          row: "memory.size-uniichat",
          copy: {
            hint: "How much summary the model reads each message. Bigger keeps more of the chat in fine detail but costs more each message; smaller merges older lines sooner and leans on the model opening them.",
            choices: {
              "16": { label: `${sizeLabel("uniichat", 16)}`, hint: `is about ${uniichatTokens(16)} tokens` },
              "32": { label: `${sizeLabel("uniichat", 32)}`, hint: `is about ${uniichatTokens(32)} tokens` },
              "64": { label: `${sizeLabel("uniichat", 64)}`, hint: `is about ${uniichatTokens(64)} tokens` },
              "128": { label: `${sizeLabel("uniichat", 128)} (default)`, hint: `is about ${uniichatTokens(128)} tokens` },
              "256": { label: `${sizeLabel("uniichat", 256)}`, hint: `is about ${uniichatTokens(256)} tokens` },
            },
          },
        },
        {
          row: "memory.size-zoomable",
          copy: {
            hint: SIZE_LINES.zoomable,
            choices: {
              "16": { label: sizeLabel("zoomable", 16) },
              "32": { label: `${sizeLabel("zoomable", 32)} (default)` },
              "64": { label: sizeLabel("zoomable", 64) },
              "128": { label: sizeLabel("zoomable", 128) },
              "256": { label: sizeLabel("zoomable", 256) },
            },
          },
        },
        { view: "sizes-applies", parts: ["memory.size-uniichat#applies"] },
      ],
    },
    { id: "stored-in", items: [{ view: "stored-in", parts: ["frame:memory#stored-in"] }] },
  ],
} as const satisfies Page<"memory">;
