// Run: pnpm test -- server/settings-proof/public-links.test.ts
// Settings → Public links, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/public-links.test.helper.ts): where links
// open, the Account's token and the visitor switches saved through the screen's own routes, then a link's address, the
// sharing-off refusal, this host as a gateway, a preview's address, a setup chat's brief, the Account tunnel's start
// (in-process tunnels) and a visit to a shared link looked at.
import "../testing/scratch-agent-dir";
import { after } from "node:test";

const { publicLinksWorld, stopPublicLinksWorld } = await import("./bindings/public-links.test.helper");
after(stopPublicLinksWorld);
await (await import("./screen-proof.test.helper")).proveScreen("public-links", undefined, publicLinksWorld);
