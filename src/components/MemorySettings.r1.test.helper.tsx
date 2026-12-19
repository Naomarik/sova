// Test-side module for the R1 render check (src/lib/settings-kit-r1-memory.test.ts) and Memory's tests:
// re-exports Memory's words, view factory, row drawers, select-row values and offer read, and supplies the base views
// over the screen's own live factory (createMemoryLive) with a fake transport, plus the R1 named states. Never
// shipped in the app chunk.
import type { Transport } from "../../shared/settings-kit";
import { MEMORY_FORM } from "../lib/settings-forms/memory";
import { createMemoryLive, MEMORY_OFFER, setMemoryOfferOverride } from "../lib/memory-screen";
import { plainCells } from "../lib/settings-kit/cells";
import { createForm } from "../lib/settings-kit/form";
import { MEMORY_ROW_DRAWERS, MEMORY_VALUES, MEMORY_WORDS, makeMemoryViews } from "./MemorySettings";

export { MEMORY_OFFER, MEMORY_ROW_DRAWERS, MEMORY_VALUES, MEMORY_WORDS, makeMemoryViews };

// The kit's own read / reading / read-failed / save-failed renders: a never-answered source, so the views draw nothing
// they got from the server yet (the path "…", no Copy Path until the form has read).
const EMPTY_TRANSPORT: Transport = async () => {
  throw new TypeError("Failed to fetch");
};
const emptyLive = createMemoryLive({
  form: createForm(MEMORY_FORM, EMPTY_TRANSPORT, plainCells),
  transport: EMPTY_TRANSPORT,
  cells: plainCells,
  home: () => "/home/proof",
  copyText: async () => true,
  readOptions: async () => ({ backends: [] }),
});
export const MEMORY_VIEWS = makeMemoryViews(emptyLive.source);

const SONNET = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };

type R1Form = { spec: { write: unknown }; field(id: string): { pick(v: unknown): void }; save(): Promise<unknown> };

/**
 * Memory's named states for rule R1's render check: the states the kit's own (read, reading, read failed, save failed,
 * saving) don't reach — the couldn't-check banner (MEM-007) and a refused save naming the summarizer (MEM-008).
 * None of these ships; they live in this test helper (desk rule: no test states in screen modules).
 */
export const MEMORY_STATES = {
  "summarizer-options-failed": {
    shows: ["memory.summarizer#options-unchecked"],
    async enter() {
      setMemoryOfferOverride(true);
      return {};
    },
  },
  "summarizer-refused": {
    shows: ["memory.summarizer"],
    async enter(ctx: { forms: readonly R1Form[] }) {
      setMemoryOfferOverride(false);
      const form = ctx.forms[0]!;
      const spec = form.spec;
      const write = spec.write;
      spec.write = async () => ({
        ok: false,
        outcome: "refused",
        message: "Claude Code doesn't offer that model.",
        partial: false,
        setting: "memory.summarizer",
      });
      try {
        form.field("memory.summarizer").pick(SONNET);
        await form.save();
      } finally {
        spec.write = write;
      }
      return {};
    },
  },
};
