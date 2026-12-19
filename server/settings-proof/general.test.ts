// Run: pnpm test -- server/settings-proof/general.test.ts
// Settings → General, proven (al_1 a3; the rule is settings-proof/engine.test.helper.ts, the places
// settings-proof/bindings/general.test.helper.ts): its browser settings at the page's own uses of them and at a page
// loading next; Agents' CPU at systemd's slices and the queue's steps; worker priority; the Updates switches at the
// daily check; and every button (Move Chats, Restart Sova, Upgrade Now, Check Now), each through its own confirmation.
// This file proves part 0 of the screen (screen-proof.test.helper.ts PARTS): every setting not split out (including
// Update from, the automatic check and upgrade, and the stand-in repository they share), and the split ones' places
// that belong to no other file; the chat-drawing places are in general-summary.test.ts, general-chat-homes.test.ts,
// general-context-approval.test.ts and general-context-projects.test.ts.
// Time (R6): measured 3.2 s fresh and alone at load 34 (3.3-6.7 s at load 38-60); re-timed 12.66 s wall (12.1 s
// runner) fresh and alone at load 87 on a busy machine (desk 4: 11.2-11.3 s at load 70-84). The fixed cost is the
// proof app's start (~2.2 s quiet) and the rest is the unsplit settings' places and the four button proofs, Upgrade's
// own git stand-in repository most of it (~0.3 s). Over the 5 s ceiling at high machine load; over the 2 s unit target.
import "../testing/scratch-agent-dir";

// A new chat's or a coding session's first turn sends a model request: none leaves this process (it fails offline).
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;

await (await import("./screen-proof.test.helper")).proveScreen("general", 0);
