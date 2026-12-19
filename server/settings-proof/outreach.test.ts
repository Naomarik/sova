// Run: pnpm test -- server/settings-proof/outreach.test.ts
// Settings → Outreach, proven in every place that must follow it (al_1 a3; the rule is settings-proof/engine.test.helper.ts,
// the places settings-proof/bindings/outreach.test.helper.ts): an organization with a person on WhatsApp and two
// WhatsApp senders in-process, each value saved through the screen's own route, then a send to the person, a peer's
// send through this host, the overseers' sova_whatsapp and the Overseer's file tools' guard looked at.
// Time (R6): 3.0 s fresh alone at load 48, 5.3 s at load 75 (rises with machine load, as Alignment's 8.3 s and
// Hand-off defaults' 8.1 s proofs did); the proof engine's per-place sessions and the in-process app are the cause.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
// Before the screen's own `after` drops the scratch dir.
after(stopOutreachWorld);
await (await import("./screen-proof.test.helper")).proveScreen("outreach", undefined, outreachWorld);
