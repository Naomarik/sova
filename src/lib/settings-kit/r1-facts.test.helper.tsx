// A screen module for the render check's facts (src/lib/settings-kit-facts-actions.test.ts): its words and one fact,
// as a screen's component exports them for r1Render's `facts` part. No rebuilt page draws a fact yet.
import { MEMORY } from "../../../shared/settings/memory";
import { plainCells } from "./cells";
import { createFact } from "./facts";

export const FACT_WORDS = { readFailed: "Couldn't read the memory settings." };

export const FACT_FACTS = {
  "memory.how-it-works": createFact(MEMORY["memory.how-it-works"], async () => "Kept per chat, in layers.", async () => new Response(null), plainCells),
};
