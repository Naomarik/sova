/**
 * Receiver contract for pi-config/extensions/worktrees/setup-rule.ts: a worktree's setup rule reads
 * merge-queue.checks from the project definition (.sova/project.json, store merge-def) at the two
 * commits. A service change is a setup change only when a check the saved list names requires that
 * service (checks[].requires, or "none"/absent for no checks); the worktree tool merges such a branch
 * only after a passing dry run. The saved list is read afresh at each call, on one git port held across
 * two saves.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { isSetupChange, setupChangeOf, type SetupGit } from "../../pi-config/extensions/worktrees/setup-rule.ts";

interface State {
  /** The .sova/project.json text at the merge base ("mb") and at head ("head"). */
  mb: string | null;
  head: string | null;
  /** Paths the diff reports. */
  changed: string[];
}
/** A git port over two commit definitions, recording every command the rule runs. */
function fakeGit(state: State): { git: SetupGit; calls: string[][] } {
  const calls: string[][] = [];
  const git: SetupGit = async (args) => {
    calls.push(args);
    if (args[0] === "merge-base") return { code: 0, stdout: "mb\n", stderr: "" };
    if (args[0] === "diff") return { code: 0, stdout: `${state.changed.join("\n")}\n`, stderr: "" };
    if (args[0] === "ls-tree") {
      const commit = args[2]!;
      const def = commit === "mb" ? state.mb : commit === "head" ? state.head : null;
      return { code: 0, stdout: def ? ".sova/project.json\n" : "", stderr: "" };
    }
    if (args[0] === "show") {
      const commit = args[1]!.slice(0, args[1]!.indexOf(":"));
      const def = commit === "mb" ? state.mb : commit === "head" ? state.head : null;
      return def ? { code: 0, stdout: def, stderr: "" } : { code: 1, stdout: "", stderr: "missing" };
    }
    return { code: 1, stdout: "", stderr: `unexpected git ${args.join(" ")}` };
  };
  return { git, calls };
}

const service = (port: number) => ({ name: "db", start: ["run-db"], ports: { http: port } });
const definition = (checks: unknown, port: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 1, ...extra, services: [service(port)], merge: { target: "main", checks } });
const checkRequiring = (requires: string[]) => [{ id: "unit", label: "Unit", run: ["true"], requires }];

test("merge-queue.checks: a changed service is a setup change only while a saved check requires it; each saved value acts and the next save is read", async () => {
  const state: State = { mb: null, head: null, changed: [".sova/project.json"] };
  const { git, calls } = fakeGit(state);

  // Save A: the check requires db, and db changed: the branch is a setup branch (gated by a dry run).
  state.mb = definition(checkRequiring(["db"]), 1);
  state.head = definition(checkRequiring(["db"]), 2);
  const withRequired = await setupChangeOf(git, "/repo", "base", "head");
  assert.deepEqual(withRequired, { sections: ["services"], files: [] });
  assert.equal(isSetupChange(withRequired), true);
  assert.ok(calls.some((args) => args[0] === "show" && args[1] === "mb:.sova/project.json"), "the base definition's checks were read");
  assert.ok(calls.some((args) => args[0] === "show" && args[1] === "head:.sova/project.json"), "the head definition's checks were read");

  // Save B: the same changed service, but the saved check no longer requires it: not a setup branch.
  state.mb = definition(checkRequiring([]), 1);
  state.head = definition(checkRequiring([]), 2);
  const withoutRequired = await setupChangeOf(git, "/repo", "base", "head");
  assert.deepEqual(withoutRequired, { sections: [], files: [] });
  assert.equal(isSetupChange(withoutRequired), false);

  // Check requiring a service that did not change (web exists on both, only db changed): not a setup branch.
  const withWeb = (checks: unknown, port: number) =>
    JSON.stringify({ version: 1, services: [{ name: "web", start: ["run-web"], ports: { http: 80 } }, service(port)], merge: { target: "main", checks } });
  state.mb = withWeb(checkRequiring(["web"]), 1);
  state.head = withWeb(checkRequiring(["web"]), 2);
  assert.deepEqual(await setupChangeOf(git, "/repo", "base", "head"), { sections: [], files: [] });

  // Save C: checks "none" means no required service.
  state.mb = definition("none", 1);
  state.head = definition("none", 2);
  assert.deepEqual(await setupChangeOf(git, "/repo", "base", "head"), { sections: [], files: [] });

  // Save D: no checks key at all (the setting's default, null).
  state.mb = definition(undefined, 1);
  state.head = definition(undefined, 2);
  assert.deepEqual(await setupChangeOf(git, "/repo", "base", "head"), { sections: [], files: [] });

  // Save E: back to a check requiring db, on the same held git port and the same project file: gated again.
  state.mb = definition(checkRequiring(["db"]), 1);
  state.head = definition(checkRequiring(["db"]), 2);
  assert.deepEqual(await setupChangeOf(git, "/repo", "base", "head"), { sections: ["services"], files: [] });

  // The requirement does not turn a non-pipeline change into a setup change.
  state.mb = definition(checkRequiring(["db"]), 1, { about: "before" });
  state.head = definition(checkRequiring(["db"]), 1, { about: "after" });
  assert.deepEqual(await setupChangeOf(git, "/repo", "base", "head"), { sections: [], files: [] });
  assert.equal(isSetupChange(await setupChangeOf(git, "/repo", "base", "head")), false);
});
