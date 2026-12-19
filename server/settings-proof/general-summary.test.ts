// Run: pnpm test -- server/settings-proof/general-summary.test.ts
// Settings → General's Summary line, proven at its place (al_1 a3; the binding is
// settings-proof/bindings/general.test.helper.ts): an Agents board row drawn with Solid's SSR build, its summary line
// gone when the switch is off, and a page loading next reading the switch. Part 1 of the screen's parts.
// Time (R6): measured 3.2 s fresh and alone at load 34 (4.8 s at load 41); the fixed proof app start (~2.2 s) plus the
// board row's SSR compile (src/lib/align-card-ssr.mjs compiles its component graph for this process, ~1.0 s). Under
// the 5 s ceiling; over the 2 s unit target.
import "../testing/scratch-agent-dir";

// A new chat's or a coding session's first turn sends a model request: none leaves this process (it fails offline).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general", 1);
