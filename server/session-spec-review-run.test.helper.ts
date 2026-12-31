// Jobs of the end check as a review of each promise, played by real chats and workers on the scripted model: what no other
// run has. The older ways of a piece of work are in session-spec-run-acts, -optional, -cleanup and -shell.
import assert from "node:assert/strict";
import { call, LiveChat, says, type Target, until, Work } from "./session-spec-run.test.helper";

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

/** Three answers on a card of differences, the first alone released: what a worker started now is handed. */
export async function releasedOnly(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Work(chat, "released-only");
  await work.start();
  await work.writeList();
  const differ = { helm: ["The helm photo", "It has no photo. Keep that?"], buoy: ["The buoys", "Half of them are there. Keep that?"], oars: ["The oars", "They cost extra. Keep that?"] } as Record<string, [string, string]>;
  await chat.say("Show me what differs.", [work.card(differ), says("Three things differ.")]);
  const go = { call: "align", args: { ops: [{ op: "status", to: "implementing" }] } };
  await chat.say("q1: a new photo. Go ahead with that.", [work.answer("q1", "A photo from the harbor side"), go, says("I go ahead with the photo.")]);
  await chat.say("q2: all of them.", [work.answer("q2", "Every buoy of the northern map"), says("Noted. It waits for your go-ahead.")]);
  await t.model.script("released-worker", [says("Looked.")]);
  await chat.say("Send someone.", [{ call: "agent_ops", args: { op: "spawn", agents: [{ name: "Photo builder", prompt: "Take the photo. [[run released-worker]]", cwd: work.tree }] } }, says("Sent.")]);
  const has = async (words: string) => (await t.model.state(words)).has;
  await until("the worker was asked", async () => (await has("Take the photo. [[run released-worker]]")) > 0 && /Photo builder/.test(chat.text()));
  await until("its plan was with it", async () => (await has("The helm photo: A photo from the harbor side")) > 0);
  assert.equal(await has("The buoys: Every buoy of the northern map"), 0, "an answer nobody released is handed over as decided");
  assert.ok((await has("Answered, waiting for the user's go-ahead")) > 0, "it stands as waiting");
  t.log?.("a worker started between two go-aheads: the released answer is its work, the later one waits");
}
