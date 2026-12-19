// Run: pnpm test -- server/settings-proof/search.test.ts
// Settings → Search, proven in every place that must follow it (al_1 a3; the rule is
// settings-proof/engine.test.helper.ts, the places settings-proof/bindings/search.test.helper.ts): the switch
// saved through the screen's own route, then a chat's search run with Exa down and the server's local search
// service's container looked at, on a stand-in container engine; Try Again pressed on a service that couldn't start.
// Time (R6): measured 1.9-2.0 s fresh at load 17-35 (3.8-4.4 s at load 59-87); most is loading the proof harness
// (server/testing/in-process-chats and its graph, ~1.0 s idle here), not the two checks.
import "../testing/scratch-agent-dir";

await (await import("./screen-proof.test.helper")).proveScreen("search");
