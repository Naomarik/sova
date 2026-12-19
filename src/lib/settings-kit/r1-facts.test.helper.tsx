// A screen module for the render check's facts and buttons (src/lib/settings-kit-facts-actions.test.ts): its words,
// one fact and one button, as a screen's component exports them for r1Render's `facts` and `actions` parts. No
// rebuilt page draws a fact or a button yet.
import { GENERAL } from "../../../shared/settings/general";
import { MEMORY } from "../../../shared/settings/memory";
import { createAction } from "./actions";
import { plainCells } from "./cells";
import { createFact } from "./facts";

export const FACT_WORDS = { readFailed: "Couldn't read the memory settings." };

export const FACT_FACTS = {
  "memory.how-it-works": createFact(MEMORY["memory.how-it-works"], async () => "Kept per chat, in layers.", async () => new Response(null), plainCells, { failed: "Couldn't read how memory works." }),
};

export const FACT_ACTIONS = {
  "general.check-now": createAction(GENERAL["general.check-now"], async () => ({ status: "saved", notes: [] }), async () => new Response(null), plainCells),
};
