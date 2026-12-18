// Run: pnpm test -- server/settings-proof/search.test.ts
// Settings → Search, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/search.test.helper.ts): the switch
// saved through the screen's own route, then a chat's search run with Exa down and the server's local search
// service's container looked at, on a stand-in container engine; Try Again pressed on a service that couldn't start.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("search");
