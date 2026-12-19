// Run: pnpm test -- server/settings-proof/memory-overseer.test.ts
// Settings → Memory's summarizer, fallback and both sizes, proven at the Overseer's conversation (part 1 of the
// screen's parts; screen-proof.test.helper.ts PARTS): the model a summary asks and the size a turn or compaction is
// handed, each saved through PUT /api/settings/memory and observed on the held overseer chat.
// Time (R6): part 1 of the split (desk 6 S3): the overseer place of four settings, 4 tests, 2.5 s fresh alone at
// host load ~12 (10.1 s at load 82; the single file before the split was 5.4 s at load 14). The fixed cost is the shared proof app start
// (~1.8-2.2 s) plus the held overseer chat's turns; the parts scale with machine load.
import "../testing/scratch-agent-dir";

// A turn's model request is made and fails offline: none leaves this process.
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("memory", 1);
