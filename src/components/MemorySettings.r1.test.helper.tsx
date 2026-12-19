// Test-side module for the R1 render check (src/lib/settings-kit-r1-memory.test.ts) and Memory's tests:
// re-exports Memory's words and view factory, and supplies the base views over the screen's own live factory
// (createMemoryLive) with a fake transport. Never shipped in the app chunk.
import type { Transport } from "../../shared/settings-kit";
import { MEMORY_FORM } from "../lib/settings-forms/memory";
import { createMemoryLive } from "../lib/memory-screen";
import { plainCells } from "../lib/settings-kit/cells";
import { createForm } from "../lib/settings-kit/form";
import { MEMORY_WORDS, makeMemoryViews } from "./MemorySettings";

export { MEMORY_WORDS, makeMemoryViews };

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
});
export const MEMORY_VIEWS = makeMemoryViews(emptyLive.source);
