// Run: pnpm test -- server/settings-proof/outreach.test.ts
// Settings → Outreach, proven at its outreach places (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the
// places settings-proof/bindings/outreach.test.helper.ts): an organization with a person on WhatsApp and two WhatsApp
// senders in-process, each value saved through the screen's own route, then a send to the person, a peer's send through
// this host, the screen's buttons, and the settings' places that belong to no other file. This file proves part 0 of
// the screen (screen-proof.test.helper.ts PARTS); the overseer's places (the overseers' sova_whatsapp and the Overseer's
// file tools' guard) are part 1 in outreach-overseer.test.ts.
// Time (R6): 2.3 s fresh and alone at load 38 (2.4-4.8 s at load 40-77; the whole proof before the split: 5.3-8.3 s at
// load 48-75). The proof engine's per-place sessions and the in-process app are the fixed cost; the places are split by
// context with its overseer places in outreach-overseer.test.ts.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopOutreachWorld);
await (await import("./screen-proof.test.helper")).proveScreen("outreach", 0, outreachWorld);
