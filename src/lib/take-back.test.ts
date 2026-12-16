// Run: pnpm test src/lib/take-back.test.ts
// Settings → Accounts' rows of logins moved to a linked Sova (§app.claude-logins/move-to-linked): what each says and
// whether it offers Take Back, and one take-back per login however often it is pressed.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { HandedOverLogin, TakenBack } from "../../shared/protocol";
import { movedLoginRow, takeBackError, takeBackLogin, takingBack } from "./take-back";

const at = Date.UTC(2026, 2, 4, 12);
const base: HandedOverLogin = { id: "l-0000000a", email: "a@example.com", plan: "Max 20x", peer: "b", peerLabel: "Copy B", at, group: "g" };

test("a row names the login and its Sova; Take Back is offered unless that Sova isn't linked, and an owed release says so", () => {
  const said = (l: Partial<HandedOverLogin>) => {
    const { state, offer } = movedLoginRow({ ...base, ...l }, at);
    return [state, offer];
  };
  assert.deepEqual(movedLoginRow({ ...base, label: "Work" }, at), { name: "Work", facts: "a@example.com · Max 20x · moved Mar 4", sova: "Copy B", state: "On Copy B", offer: true });
  assert.deepEqual(said({ releasePending: true }), ["Already back on this computer. Copy B hasn't confirmed deleting its copy yet. Take Back asks it again.", true]);
  assert.deepEqual(said({ unlinked: true }), ["On Copy B. This computer is no longer linked to it. Link this same computer to it again, then take the login back.", false]);
  assert.deepEqual(said({ unlinked: true, releasePending: true }), ["Already back on this computer. The copy on Copy B stays unused, but this computer is no longer linked to it. Link this same computer to it again to finish removing that copy.", false]);
  const { email: _e, plan: _p, peerLabel: _l, ...bare } = base;
  assert.deepEqual([movedLoginRow(bare, at).name, movedLoginRow(bare, at).state], ["l-0000000a", "On b"], "with nothing else known");
});

test("one take-back per login at a time; a refusal stays on its row until the next press; an owed release that is still owed says so", async () => {
  const sent: string[] = [];
  let refuse!: (err: Error) => void;
  const held = new Promise<TakenBack>((_, no) => (refuse = no));
  const send = (id: string) => (sent.push(id), held);
  const other = { ...base, id: "l-0000000b" };
  const first = takeBackLogin(base, send);
  assert.deepEqual([await takeBackLogin(base, send), takingBack(base), takingBack(other)], [false, true, false]);
  const second = takeBackLogin(other, async () => ({ ok: true }));
  assert.equal(await second, true, "another login's goes on meanwhile");
  refuse(new Error("Copy B can't be reached."));
  assert.deepEqual([await first, takingBack(base), takeBackError(base), takeBackError(other), sent], [false, false, "Copy B can't be reached.", undefined, [base.id]]);
  assert.equal(takeBackError({ ...base, at: at + 1 }), undefined, "moved again since: a clean row");
  const owed = async (): Promise<TakenBack> => ({ ok: true, releasePending: true });
  assert.deepEqual([await takeBackLogin(base, owed), takeBackError(base)], [true, undefined], "the login came back");
  assert.deepEqual([await takeBackLogin({ ...base, releasePending: true }, owed), takeBackError(base)], [false, "Copy B didn't confirm it. Try again later."]);
});
