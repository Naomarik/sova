// Run: pnpm test -- src/lib/session-row-land.browser.test.ts (Solid's reactive build).
// Land on a session's row in the Sessions lists (createRowLand, src/components/SessionList.tsx): the row offers it for the
// one branch of the chat that is Ready to land, and its open confirmation is that branch's alone. It closes once another
// branch is the one it would land, or none is, and stays open while a new reading leaves that branch ready.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BranchState } from "./project-sessions";
import { bootUniversal } from "./universal-mount.test.helper";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const { rowLand } = await import("./project-sessions");

const branch = (name: string, stage: "ready" | "working" | "landed", ahead = 1, c = name.at(-1)!) =>
  ({ branch: name, stage, ahead, land: { worktree: `/w/${name}`, commit: c.repeat(40), target: "main" } }) as unknown as BranchState & { ahead: number };

test("the confirmation is its branch's: closed when that one is no longer the one to land, kept while it is", async () => {
  const env = await bootUniversal();
  try {
    const { createRowLand } = await env.importModule(new URL("../components/SessionList.tsx", import.meta.url));
    const A = branch("feat/a", "ready"), B = branch("feat/b", "ready");
    const [all, setAll] = env.solid.createSignal<BranchState[]>([A, branch("feat/b", "working")]);
    env.mount({ Row: () => { const land = createRowLand({ ready: () => rowLand(all()), ahead: (b: BranchState & { ahead: number }) => b.ahead }); return [land.Button(), land.Notes()]; } }, "Row");
    const buttons = () => env.findAll((n) => n.kind === "el" && n.tag === "button").map((n) => env.text(n).trim());
    const title = () => env.findAll((n) => n.kind === "el" && String(n.props?.class).includes("wt-queue-confirm-title")).map((n) => env.text(n));
    const press = () => { const b = env.findAll((n) => n.kind === "el" && n.tag === "button" && env.text(n).trim() === "Land")[0]; assert.ok(b, "Land is there"); const p = b.props as Record<string, (() => void) | undefined>; (p.onClick ?? p.onclick)!(); };
    const asked = ["Not Yet", "Land 1 Commit"];

    press();
    assert.deepEqual([title(), buttons()], [["Land feat/a?"], asked]);
    // Read again with the branch still ready: other facts of it, and another branch's.
    setAll([branch("feat/a", "ready", 2, "c"), branch("feat/b", "landed")]);
    assert.deepEqual([title(), buttons()], [["Land feat/a?"], ["Not Yet", "Land 2 Commits"]], "still ready: kept, with its counts as they are now");

    setAll([branch("feat/a", "landed"), B]);
    assert.deepEqual([title(), buttons()], [[], ["Land"]], "the other branch is the one to land now: it is asked anew");
    press();
    assert.deepEqual(title(), ["Land feat/b?"]);

    // Two are ready, so the row offers none; then the other alone.
    setAll([A, B]);
    assert.deepEqual([title(), buttons()], [[], []]);
    setAll([A, branch("feat/b", "landed")]);
    assert.deepEqual([title(), buttons()], [[], ["Land"]]);
  } finally {
    env.cleanup();
  }
});
