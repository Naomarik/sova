// A Lookbook box's sends (lib/design-outbox): the box empties at once, messages go one at a time in order, what
// comes back goes ahead of what was typed since and only once, and a message is on screen exactly once from Send
// until its transcript row, whichever of the list and the transcript moves first.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignWaiting } from "../../shared/design";
import type { TranscriptItem, UploadResult } from "../../shared/protocol";
import { createOutbox, HANDOVER_MS, nextHeld, NOTHING_HELD, outboxOf, waitingItem, waitingRows, type Held, type OutboxApi } from "./design-outbox";
import { chatBarLine, latestMessageRow } from "./design-chat-bar";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const w = (key: string, over: Partial<DesignWaiting> = {}): DesignWaiting => ({ key, text: `words ${key}`, where: "chat", by: "user", at: "2026-12-23T10:00:00.000Z", state: "queued", ...over });
const row = (key: string | undefined, words: string, at = "2026-12-23T10:00:05.000Z"): TranscriptItem => ({ id: `t-${key ?? words}`, kind: "user", at, lookbook: { from: "you", where: "chat", words, ...(key ? { key } : {}) } }) as TranscriptItem;
const image = (path: string): UploadResult => ({ path, name: path.slice(1), mimeType: "image/png", size: 10 });
const http = (status: number, message = "No.") => Object.assign(new Error(message), { status });
const tick = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function rig(over: Partial<OutboxApi> = {}) {
  const posts: { text: string; key: string; images: readonly string[]; done(): void; fail(e: unknown): void }[] = [];
  const taken: string[] = [];
  const api: OutboxApi = {
    send: (text, key, images) => new Promise((done, fail) => posts.push({ text, key, images, done: () => done({}), fail })),
    takeBack: async (key) => (taken.push(key), { removed: w(key) }),
    refresh: () => {},
    ...over,
  };
  let n = 0;
  return { posts, taken, api, box: createOutbox({ pause: async () => {}, key: () => `k${++n}` }) };
}

test("Send empties the box at once; the next message is its own, posted only after the first is answered, in order", async () => {
  const { box, api, posts } = rig();
  box.setText(" one ");
  box.setImages([image("/a.png")]);
  assert.equal(box.send(api), true);
  assert.deepEqual([box.text(), box.images().length], ["", 0]);
  assert.equal(box.send(api), false, "nothing left to send twice");
  box.setText("two");
  box.send(api);
  await tick();
  assert.deepEqual(posts.map((p) => [p.key, p.text, p.images]), [["k1", "one", ["/a.png"]]], "one POST at a time");
  posts[0]!.done();
  await tick();
  assert.deepEqual(posts.map((p) => p.key), ["k1", "k2"]);
});

test("a refused message returns ahead of what was typed since, images too, once, and never holds the next", async () => {
  const { box, api, posts } = rig();
  box.setText("one");
  box.setImages([image("/a.png")]);
  box.send(api);
  box.setText("two");
  box.send(api);
  box.setText("three");
  box.setImages([image("/b.png")]);
  await tick();
  posts[0]!.fail(http(409, "Design A is stopped"));
  await tick();
  assert.equal(box.text(), "one\n\nthree");
  assert.deepEqual(box.images().map((x) => x.path), ["/a.png", "/b.png"]);
  assert.equal(box.error(), "Design A is stopped. Your message is back in the box.");
  assert.equal(posts[1]!.key, "k2");
  box.settle([w("k1", { state: "undelivered" })], api);
  assert.equal(box.text(), "one\n\nthree", "the same failure heard twice restores once");
});

test("a lost answer is asked again under the same key; sent again unchanged from the box it keeps it, edited it gets a new one", async () => {
  for (const edited of [false, true]) {
    const keys: string[] = [];
    const { box, api } = rig({ send: async (_t, key) => (keys.push(key), Promise.reject(http(0, "The Sova server isn't reachable."))) });
    box.setText("one");
    box.send(api);
    await tick();
    assert.deepEqual(keys, ["k1", "k1", "k1", "k1"]);
    assert.equal(box.text(), "one");
    if (edited) box.setText("one more");
    box.send(api);
    await tick();
    assert.equal(keys[4], edited ? "k2" : "k1");
    assert.equal(box.text(), edited ? "one more" : "one", "failing again brings it back again");
  }
});

test("a lost answer whose message was listed after all: the untouched copy leaves the box, an edited one stays", async () => {
  for (const typed of ["", " more"]) {
    const { box, api } = rig({ send: async () => Promise.reject(http(0)) });
    box.setText("one");
    box.send(api);
    await tick();
    box.setText(box.text() + typed);
    box.settle([w("k1")], api);
    assert.equal(box.text(), typed ? "one more" : "");
  }
});

test("undelivered: a person's words are in the box before they are acknowledged, once; others' never come here", async () => {
  const seen: string[] = [];
  const { box, api } = rig({ takeBack: async (key) => (seen.push(box.text()), Promise.reject(http(404))) });
  box.setText("typed since");
  const list = [w("k9", { state: "undelivered", error: "It was stopped.", images: ["/x/a.png"] }), w("m", { state: "undelivered", by: "main" }), w("c", { state: "undelivered", by: "coordinator" }), w("q")];
  box.settle(list, api);
  box.settle(list, api);
  await tick();
  box.settle(list, api);
  assert.equal(box.text(), "words k9\n\ntyped since");
  assert.deepEqual(box.images().map((x) => [x.path, x.name]), [["/x/a.png", "a.png"]]);
  assert.equal(box.error(), "It was stopped. Your message is back in the box.");
  assert.deepEqual(seen, ["words k9\n\ntyped since"], "acknowledged once, with the words already back");
});

test("Remove: the words return with no reason; taken in the same moment they don't, and it says so", async () => {
  const ok = rig();
  await ok.box.remove("k1", ok.api);
  assert.deepEqual([ok.box.text(), ok.box.error()], ["words k1", ""]);
  for (const status of [404, 409]) {
    const late = rig({ takeBack: async () => Promise.reject(http(status)) });
    await late.box.remove("k1", late.api);
    assert.deepEqual([late.box.text(), late.box.error()], ["", "Already sent. It can't be removed now."]);
  }
});

test("each target of each chat has its own box, and it is the same one when the view opens again", () => {
  const a = outboxOf("s1", { kind: "design", label: "A" });
  a.setText("for A");
  assert.equal(outboxOf("s1", { kind: "design", label: "A" }).text(), "for A");
  for (const other of [outboxOf("s1", { kind: "design", label: "B" }), outboxOf("s1", { kind: "coordinator" }), outboxOf("s2", { kind: "design", label: "A" })]) assert.equal(other.text(), "");
});

// ---- on screen exactly once ------------------------------------------------------------------------

const none = { takenBack: new Set<string>(), own: new Map() };
const step = (prev: Held, list: DesignWaiting[], now = 0, takenBack: ReadonlySet<string> = new Set()) => nextHeld(prev, list, { ...none, takenBack, now });
const rows = (held: Held, transcript: TranscriptItem[], local: Parameters<typeof waitingRows>[1] = []) => waitingRows(held, local, new Map(), transcript, "chat", new Set());

test("one message shows once at every step, in every order of the server's list and the transcript", () => {
  const local = [{ key: "a", text: "words a", images: [], at: "2026-12-23T10:00:00.000Z" }];
  const count = (held: Held, t: TranscriptItem[]) => rows(held, t, local).length + t.length;
  const taken = [row("a", "words a")];
  let held = NOTHING_HELD;
  assert.deepEqual(rows(held, [], local).map((r) => [r.state, r.canRemove]), [["sending", false]]);
  held = step(held, [w("a")]);
  assert.deepEqual(rows(held, [], local).map((r) => [r.state, r.canRemove]), [["queued", true]]);
  // The transcript first, then the list.
  assert.equal(count(held, taken), 1);
  assert.equal(count(step(held, []), taken), 1);
  // The list first, then the transcript.
  held = step(held, []);
  assert.equal(count(held, []), 1);
  assert.equal(count(held, taken), 1);
  // Taken before any list named it.
  assert.equal(count(NOTHING_HELD, taken), 1);
});

test("two messages with the same words are told apart by their keys", () => {
  const held = step(NOTHING_HELD, [w("a", { text: "again" }), w("b", { text: "again" })]);
  assert.deepEqual(rows(held, [row("a", "again")]).map((r) => r.key), ["b"]);
});

test("a message that left the list waits for its row, by its words where the row has no key, and not for ever", () => {
  const held = step(step(NOTHING_HELD, [w("a")]), [], 1000);
  assert.deepEqual(rows(held, []).map((r) => [r.key, r.state, r.canRemove]), [["a", "sent", false]]);
  assert.equal(rows(held, [row(undefined, "words a")]).length, 0);
  assert.equal(rows(held, [row(undefined, "words a", "2026-12-23T09:00:00.000Z")]).length, 1, "an older message with the same words isn't it");
  assert.equal(rows(step(held, [], 1000 + HANDOVER_MS), []).length, 0);
});

test("one taken back, here or by its sender's other page, leaves nothing behind", () => {
  assert.equal(rows(step(step(NOTHING_HELD, [w("a")]), [], 0, new Set(["a"])), []).length, 0);
  assert.equal(rows(step(step(NOTHING_HELD, [w("a", { state: "undelivered" })]), []), []).length, 0);
});

test("others' waiting words show without a Remove; one with its session already has none either", () => {
  const held = step(NOTHING_HELD, [w("a", { by: "main", where: "main" }), w("b", { by: "coordinator" }), w("c", { handed: true }), w("d", { where: "refine" })]);
  assert.deepEqual(rows(held, []).map((r) => r.canRemove), [false, false, false, true]);
});

test("the folded chat's bar shows the newest waiting message", () => {
  const held = step(NOTHING_HELD, [w("a"), w("b", { text: "make it **blue**" })]);
  const items = [row("z", "older"), ...rows(held, []).map(waitingItem)];
  assert.deepEqual(chatBarLine(latestMessageRow(items, "A"), "A"), { who: "You", text: "make it blue" });
});
