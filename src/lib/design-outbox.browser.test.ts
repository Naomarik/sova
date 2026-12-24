// A Lookbook box's sends (lib/design-outbox): the box empties at once, messages go one at a time in order, what
// comes back goes ahead of what was typed since and only once, and a message is on screen exactly once from Send
// until its transcript row, whichever of the list and the transcript moves first.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignWaiting } from "../../shared/design";
import type { TranscriptItem, UploadResult } from "../../shared/protocol";
import { cameBackShort, createOutbox, HANDOVER_MS, nextHeld, NOTHING_HELD, OTHERS_WAIT_MS, outboxOf, QUEUED_GONE_MS, waitingItem, waitingRows, type BoxDrafts, type Held, type OutboxApi } from "./design-outbox";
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
  let now = 0;
  const box = createOutbox({ pause: async () => {}, key: () => `k${++n}`, clock: () => now });
  /** The list as this page hears it, and again once another page's words have waited their time. */
  const settleOthers = (list: DesignWaiting[]) => {
    const wait = box.settle(list, api);
    if (wait !== null) now += wait;
    return box.settle(list, api);
  };
  return { posts, taken, api, box, settleOthers };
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
  assert.equal(cameBackShort(box.error()), "Your message is back in the box. Design A is stopped.", "the folded bar cuts its end, never this");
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

test("a lost answer whose message was then undelivered: sent again unchanged, it goes under a new key", async () => {
  const keys: string[] = [];
  let lost = true;
  const { box, api } = rig({ send: async (_t, key) => (keys.push(key), lost ? Promise.reject(http(0)) : {}) });
  box.setText("one");
  box.send(api);
  await tick();
  box.settle([w("k1", { text: "one", state: "undelivered", error: "It was stopped." })], api);
  assert.equal(box.text(), "one", "already back: not twice");
  lost = false;
  box.send(api);
  await tick();
  assert.equal(keys.at(-1), "k2", "the server remembers k1 and would deliver nothing under it");
  assert.equal(box.text(), "");
});

test("undelivered: a person's words are in the box before they are acknowledged, once; others' never come here", async () => {
  const seen: string[] = [];
  const { box, settleOthers } = rig({ takeBack: async (key) => (seen.push(box.text()), Promise.reject(http(404))) });
  box.setText("typed since");
  const list = [w("k9", { state: "undelivered", error: "It was stopped.", images: ["/x/a.png"] }), w("m", { state: "undelivered", by: "main" }), w("c", { state: "undelivered", by: "coordinator" }), w("q")];
  settleOthers(list);
  await tick();
  settleOthers(list);
  assert.equal(box.text(), "words k9\n\ntyped since");
  assert.deepEqual(box.images().map((x) => [x.path, x.name]), [["/x/a.png", "a.png"]]);
  assert.equal(box.error(), "It was stopped. Your message is back in the box.");
  assert.deepEqual(seen, ["words k9\n\ntyped since"], "acknowledged once, with the words already back");
});

test("words go back to the page that sent them: it takes them at once, another page only after leaving it time", async () => {
  const list = (key: string) => [w(key, { state: "undelivered", error: "It was stopped." })];
  const sender = rig();
  sender.box.setText("words k1");
  sender.box.send(sender.api);
  assert.equal(sender.box.settle(list("k1"), sender.api), null);
  await tick();
  assert.deepEqual([sender.box.text(), sender.taken], ["words k1", ["k1"]]);
  const other = rig();
  assert.equal(other.box.settle(list("k1"), other.api), OTHERS_WAIT_MS);
  assert.deepEqual([other.box.text(), other.taken], ["", []], "left to its sender first");
  assert.equal(other.settleOthers(list("k1")), null);
  await tick();
  assert.deepEqual([other.box.text(), other.taken], ["words k1", ["k1"]], "the sender is gone: they aren't lost");
});

test("once the server lists a send, this page's own copy is done: removed elsewhere, it never reads Sending… again", async () => {
  const { box, api } = rig();
  box.setText("words k1");
  box.send(api);
  assert.equal(box.local().length, 1);
  box.settle([w("k1")], api);
  assert.equal(box.local().length, 0);
  assert.equal(rows(step(step(NOTHING_HELD, [w("k1")]), [], QUEUED_GONE_MS), [], box.local()).map((r) => r.state).includes("sending"), false);
});

test("several undelivered at once read in the order they were sent, ahead of what was typed since", async () => {
  const { box, settleOthers } = rig();
  box.setText("typed since");
  settleOthers([w("a", { state: "undelivered", error: "First reason." }), w("b", { state: "undelivered", images: ["/b.png"] })]);
  assert.equal(box.text(), "words a\n\nwords b\n\ntyped since");
  assert.equal(box.error(), "First reason. Your message is back in the box.");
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

test("another sender's message, queued or undelivered, is only taken off the list: nothing enters the box, gone already is fine", async () => {
  for (const by of ["main", "coordinator"] as const)
    for (const state of ["queued", "undelivered"] as const) {
      const other = rig({ takeBack: async (key) => ({ removed: w(key, { by, state, images: ["/x/1.png"] }) }) });
      other.box.setText("typed");
      await other.box.remove("m", other.api, { undelivered: state === "undelivered" });
      assert.deepEqual([other.box.text(), other.box.images().length, other.box.error()], ["typed", 0, ""]);
    }
  const gone = rig({ takeBack: async () => Promise.reject(http(404)) });
  await gone.box.remove("m", gone.api, { undelivered: true });
  assert.deepEqual([gone.box.text(), gone.box.error()], ["", ""]);
});

/** The server's copy of one box: what a page load finds there. */
function shelf() {
  let kept: { text: string; images: UploadResult[] } = { text: "", images: [] };
  const s = {
    kept: () => [kept.text, kept.images.map((x) => x.path)],
    refuse: false,
    drafts: {
      load: async () => kept,
      save: async (d) => {
        if (s.refuse) throw http(500);
        kept = structuredClone(d);
      },
    } as BoxDrafts,
  };
  return s;
}

test("words that came back undelivered outlive a reload: saved, images too, before the server's copy is given up", async () => {
  const store = shelf();
  const atAck: unknown[] = [];
  const { api } = rig({ takeBack: async (key) => (atAck.push(store.kept()), { removed: w(key) }) });
  let now = 0;
  const page = () => createOutbox({ drafts: store.drafts, pause: async () => {}, clock: () => now });
  const box = page();
  await tick();
  box.setText("typed since");
  const list = [w("a", { state: "undelivered", error: "It was stopped.", images: ["/a.png"] }), w("b", { state: "undelivered" })];
  now += box.settle(list, api)!;
  box.settle(list, api);
  await tick();
  const whole = ["words a\n\nwords b\n\ntyped since", ["/a.png"]];
  assert.deepEqual(atAck, [whole, whole]);
  // The reload: the server no longer lists them.
  const next = page();
  next.settle([], api);
  await tick();
  assert.deepEqual([next.text(), next.images().map((x) => x.path)], whole);
});

test("words the server couldn't save are not acknowledged, so the next page load gets them again", async () => {
  const store = shelf();
  store.refuse = true;
  const { api, taken } = rig();
  let refreshed = 0;
  const box = createOutbox({ drafts: store.drafts, pause: async () => {}, key: () => "k1" });
  await tick();
  box.setText("words k1");
  box.send(api);
  const list = [w("k1", { state: "undelivered" })];
  box.settle(list, { ...api, refresh: () => void refreshed++ });
  await tick();
  assert.deepEqual([box.text(), taken, refreshed], ["words k1", [], 1]);
  store.refuse = false;
  box.settle(list, api);
  await tick();
  assert.deepEqual([box.text(), taken, store.kept()], ["words k1", ["k1"], ["words k1", []]]);
});

test("nothing is acknowledged or saved over the last page load's words before they are read, and a failed read is asked again", async () => {
  const store = shelf();
  await store.drafts.save({ text: "from before", images: [] });
  let answer!: (e: unknown) => void;
  let reads = 0;
  const box = createOutbox({ drafts: { ...store.drafts, load: () => (reads++ ? store.drafts.load() : new Promise((_, no) => (answer = no))) }, pause: async () => {}, key: () => "k1" });
  const { api, taken } = rig();
  box.setText("words k1");
  box.send(api);
  box.setText("typed");
  box.flush();
  const list = [w("k1", { state: "undelivered" })];
  assert.ok(box.settle(list, api)! > 0);
  await tick();
  assert.deepEqual([box.text(), taken, store.kept()[0]], ["typed", [], "from before"]);
  answer(http(0));
  await tick();
  assert.equal(box.settle(list, api), null);
  await tick();
  assert.deepEqual([box.text(), taken, store.kept()[0]], ["words k1\n\nfrom before\n\ntyped", ["k1"], "words k1\n\nfrom before\n\ntyped"]);
});

test("a page going away saves what was typed at once; a sent box is saved empty", async () => {
  const store = shelf();
  const box = createOutbox({ drafts: store.drafts });
  await tick();
  box.setText("half a thought");
  box.flush();
  assert.equal(store.kept()[0], "half a thought");
  box.send(rig().api);
  box.flush();
  assert.equal(store.kept()[0], "");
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
  // Last heard of as being handed over: it still says so. Only queued: gone soon, never shown as sent.
  const held = step(step(NOTHING_HELD, [w("a", { state: "sending", handed: true })]), [], 1000);
  assert.deepEqual(rows(held, []).map((r) => [r.key, r.state, r.canRemove]), [["a", "sending", false]]);
  const queued = step(step(NOTHING_HELD, [w("a")]), [], 1000);
  assert.deepEqual(rows(queued, []).map((r) => [r.key, r.state, r.canRemove]), [["a", "queued", false]]);
  assert.equal(rows(step(queued, [], 1000 + QUEUED_GONE_MS), []).length, 0);
  assert.equal(rows(held, [row(undefined, "words a")]).length, 0);
  assert.equal(rows(held, [row(undefined, "words a", "2026-12-23T09:00:00.000Z")]).length, 1, "an older message with the same words isn't it");
  assert.equal(rows(step(held, [], 1000 + HANDOVER_MS), []).length, 0);
});

test("one taken back, here or by its sender's other page, leaves nothing behind", () => {
  assert.equal(rows(step(step(NOTHING_HELD, [w("a")]), [], 0, new Set(["a"])), []).length, 0);
  assert.equal(rows(step(step(NOTHING_HELD, [w("a", { state: "undelivered" })]), []), []).length, 0);
});

test("every Queued message has a Remove, whoever sent it, until its session has it; an undelivered one only when it isn't yours", () => {
  for (const by of ["user", "main", "coordinator"] as const) {
    const held = step(NOTHING_HELD, [w("a", { by }), w("b", { by, handed: true }), w("c", { by, state: "sending", handed: true }), w("d", { by, state: "undelivered" })]);
    assert.deepEqual(rows(held, []).map((r) => r.canRemove), [true, false, false, by !== "user"], by);
  }
});

test("the main chat's images are counted, never drawn from paths this page may not read", () => {
  const held = step(NOTHING_HELD, [w("a", { by: "main", where: "main", text: "", images: ["/x/1.png"] }), w("b", { by: "main", where: "main", text: "use these", images: ["/x/1.png", "/x/2.png"] })]);
  assert.deepEqual(rows(held, []).map((r) => [r.text, r.images.length]), [["1 image", 0], ["use these\n\n2 images", 0]]);
});

test("the folded chat's bar shows the newest waiting message", () => {
  const held = step(NOTHING_HELD, [w("a"), w("b", { text: "make it **blue**" })]);
  const items = [row("z", "older"), ...rows(held, []).map(waitingItem)];
  assert.deepEqual(chatBarLine(latestMessageRow(items, "A"), "A"), { who: "You", text: "make it blue" });
});
