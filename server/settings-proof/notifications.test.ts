// Run: pnpm test -- server/settings-proof/notifications.test.ts
// Settings → Notifications, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/notifications.test.helper.ts): each setting saved through the screen's own form spec
// (src/lib/settings-forms/notifications.ts), each button pressed as its section presses it, at server/push.ts's two
// ways a phone notification goes out, each delivery reaching a stand-in push service (this file's fetch), never the
// network.
// Time (R6): 3-5 s fresh on a quiet machine; most of it is 11 settings' save cycles and place checks, each delivery
// encrypted and signed in server/web-push.ts (15 tests). Under heavy machine load it runs longer; no part of it starts
// a program or opens a socket.
import "../testing/scratch-agent-dir";

globalThis.fetch = (await import("./bindings/notifications.test.helper")).pushService;

await (await import("./screen-proof.test.helper")).proveScreen("notifications");
