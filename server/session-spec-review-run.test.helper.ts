// End review switched in Settings while a chat runs: what the chat is told, played by a real chat on the scripted model.
import assert from "node:assert/strict";
import { call, LiveChat, says, type Target } from "./session-spec-run.test.helper";

const endReview = (t: Target, on: boolean) => call(t, "PUT", "/api/settings/end-review", { on });
/** The hidden notes the model got about End review, in order. */
const told = (chat: LiveChat) => chat.text().split("\n").flatMap((l) => /"customType":"mode-note"/.test(l) ? [...l.matchAll(/End review is now (on|off)/g)].map((m) => m[1]!) : []);

/** End review switched while a chat runs whose Spec was turned on after its first turn: told once, on its next turn, and
 * again after a restart. */
export async function settingReaches(t: Target, restart: () => Promise<void>) {
  await endReview(t, true);
  const chat = await LiveChat.start(t, t.project, []);
  const turn = (n: number) => chat.say(`Turn ${n}.`, [says(`Answer ${n}.`)]);
  try {
    await turn(1);
    await call(t, "POST", `/api/mode?path=${encodeURIComponent(chat.path)}`, { mode: "normal", minorModes: ["spec"] });
    await turn(2);
    assert.deepEqual(told(chat), [], "nothing was switched yet");
    await endReview(t, false);
    await turn(3);
    assert.deepEqual(told(chat), ["off"], "on its next turn");
    // Not only saved: the request itself had it.
    assert.ok((await t.model.state("End review is now off")).has > 0, "the model was asked with it");
    await turn(4);
    assert.deepEqual(told(chat), ["off"], "once");
    await endReview(t, true);
    await endReview(t, false);
    await turn(5);
    assert.deepEqual(told(chat), ["off"], "switched and back before a turn: nothing to say");
    await endReview(t, true);
    await restart();
    await turn(6);
    assert.deepEqual(told(chat), ["off", "on"], "switched, and the chat opened again");
    await turn(7);
    assert.deepEqual(told(chat), ["off", "on"]);
  } finally { await endReview(t, true); }
  t.log?.("End review switched in a running chat: told once on its next turn, and once after a restart");
}
