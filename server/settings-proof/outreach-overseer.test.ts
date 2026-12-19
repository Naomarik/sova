// Run: pnpm test -- server/settings-proof/outreach-overseer.test.ts
// Settings → Outreach's overseer places, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/outreach.test.helper.ts): the overseers' sova_whatsapp status (the global Overseer's and a
// project overseer's of the organization) and the Overseer's file tools' guard over each added number's folder, for
// every outreach setting. This file proves part 1 of the screen (screen-proof.test.helper.ts PARTS): the overseer
// context; the outreach context and the screen's buttons are in outreach.test.ts (part 0).
// Time (R6): 3.5 s fresh and alone at load 33 (2.3-4.6 s at load 40-77); the world's two in-process senders and the
// proof engine's per-place sessions are the fixed cost, the overseer observations the rest.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopOutreachWorld);
await (await import("./screen-proof.test.helper")).proveScreen("outreach", 1, outreachWorld);
