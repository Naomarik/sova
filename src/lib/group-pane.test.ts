// The group workspace's pane rules (lib/group-pane): which row ends a member's menu, and which members' files are gone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { endRow, goneMembers } from "./group-pane";

const web = { origin: "web", live: null, busy: false } as unknown as Parameters<typeof endRow>[0];
const row = (over: object, localBusy?: boolean) => endRow({ ...web, ...over }, localBusy);
const terminal = { pid: 1 };
const helper = { working: 1, total: 1 };

test("a scratch member's menu ends in Delete, off with Delete's own reasons; any other's in Archive, or nothing", () => {
  assert.deepEqual(row({ scratch: true }), { act: "delete", blocked: "" });
  assert.deepEqual(row({ scratch: true, busy: true }), { act: "delete", blocked: "The agent is working. Stop it first." });
  assert.deepEqual(row({ scratch: true, workers: helper }), { act: "delete", blocked: "The agent is working. Stop it first." });
  assert.deepEqual(row({ scratch: true, live: terminal }), { act: "delete", blocked: "It is open in a terminal. Close it there first." });
  // This tab's own run is newer than the list, both ways.
  assert.deepEqual(row({ scratch: true }, true), { act: "delete", blocked: "The agent is working. Stop it first." });
  assert.deepEqual(row({ scratch: true, busy: true }, false), { act: "delete", blocked: "" });

  assert.deepEqual(row({}), { act: "archive", blocked: "" });
  assert.deepEqual(row({ busy: true }), { act: "archive", blocked: "It's mid-turn. Stop it or wait, then archive it." });
  assert.deepEqual(row({ live: terminal }), { act: "archive", blocked: "This session is open in a terminal." });
  assert.equal(row({ origin: "cli" }), null);
});

test("a deleted scratch member never reads as gone, here or from another window, whichever of the list and the group is read first", () => {
  const all = [{ id: "kept" }, { id: "gone" }];
  const seen = (scratch?: true) => new Map([["kept", {}], ["gone", { scratch }]]);
  const never = () => false;
  for (const members of [all, [{ id: "kept" }]])
    for (const listed of [new Set(["kept", "gone"]), new Set(["kept"])]) assert.deepEqual(goneMembers(members, listed, seen(true), never), []);
  // Deleted here, its row never seen by this workspace.
  assert.deepEqual(goneMembers(all, new Set(["kept"]), new Map(), (id) => id === "gone"), []);
  // An ordinary member, or one nothing is known of, still reads as gone.
  assert.deepEqual(goneMembers(all, new Set(["kept"]), seen(), never), [{ id: "gone" }]);
  assert.deepEqual(goneMembers(all, new Set(["kept"]), new Map(), never), [{ id: "gone" }]);
});
