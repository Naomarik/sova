// Run: pnpm test -- server/settings-proof/notifications.test.ts
// Settings → Notifications, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/notifications.test.helper.ts): each setting and button at server/push.ts's two ways a phone
// notification goes out, each delivery reaching a stand-in push service (this file's fetch), never the network.
import "../testing/scratch-agent-dir";

globalThis.fetch = (await import("./bindings/notifications.test.helper")).pushService;

await (await import("./screen-proof.test.helper")).proveScreen("notifications");
