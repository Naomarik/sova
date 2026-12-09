// Run: pnpm test -- src/lib/worktree-looks.browser.test.ts (Solid's reactive build).
// When a chat's worktree rows are read again (§chat.worktrees/dirty-freshness): opening its Worktrees window is a look
// (WorktreesControl), and each changed readiness answer reloads them (SessionView), never an unchanged one.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { openWorktreesWindow, reloadOnReadiness } = await import("./worktree-looks");

test("opening the Worktrees window opens it and reads the rows again", () => {
  const did: string[] = [];
  openWorktreesWindow(() => did.push("open"), () => did.push("reload"));
  assert.deepEqual(did, ["open", "reload"]);
  // A control with no reload still opens.
  openWorktreesWindow(() => did.push("open"), undefined);
  assert.deepEqual(did, ["open", "reload", "open"]);
});

test("each changed readiness answer reloads the rows once; the first answer, a rebuilt equal one or none twice never do", () => {
  type Readiness = { state: string; files?: number } | undefined;
  let reloads = 0;
  // Built as a component builds it; driven after, as frames arrive.
  const { setReadiness, dispose } = solid.createRoot((dispose) => {
    const [readiness, setReadiness] = solid.createSignal<Readiness>({ state: "ready" });
    reloadOnReadiness(readiness, () => reloads++);
    return { setReadiness, dispose };
  });
  try {
    assert.equal(reloads, 0, "the answer the chat opened with is no news");
    setReadiness({ state: "ready" }); // the row object rebuilt by a list frame, same answer
    assert.equal(reloads, 0, "an equal answer is no news");
    setReadiness({ state: "in-progress", files: 3 }); // a look's re-read found a hand edit
    assert.equal(reloads, 1);
    setReadiness({ state: "in-progress", files: 3 });
    assert.equal(reloads, 1);
    setReadiness(undefined);
    assert.equal(reloads, 2, "an answer gone is a change");
    setReadiness(undefined);
    assert.equal(reloads, 2);
  } finally {
    dispose();
  }
});
