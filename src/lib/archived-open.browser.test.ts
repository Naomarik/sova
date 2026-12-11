// Run: pnpm test -- src/lib/archived-open.browser.test.ts (Solid's reactive build, a stand-in WebSocket).
// An archived chat opens on its file's rows, read even when the tab keeps some, and starts nothing (§chat.transcript/instant-open, "An
// archived chat"): the view composes its socket and wait as ChatView does, and no trigger (the open
// itself, a reload, its tab coming to the front, another tab's open, a send) makes a socket until it
// is unarchived; then the first send connects, once.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptItem } from "../../shared/protocol";
import { summarize } from "../../shared/row-counts";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const g = globalThis as Record<string, unknown>;
const made: string[] = [];
class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  constructor(url: string) {
    made.push(url);
  }
  send() {}
  close() {
    this.readyState = 3;
  }
}
g.WebSocket = FakeSocket;

g.location ??= { protocol: "http:", host: "sova.test", origin: "http://sova.test", href: "http://sova.test/" };
/** Every /api/transcript request; the file's newest rows: u2, a2 with u1, a1 above. */
const reads: string[] = [];
g.fetch = async (url: string) => {
  reads.push(String(url));
  if (String(url).includes("before=u2")) return Response.json({ items: rows.slice(0, 2), older: 0, olderSummary: summarize([]) });
  return Response.json({ items: rows.slice(2), older: 2, olderSummary: summarize(rows.slice(0, 2)) });
};

const solid = await import("solid-js");
const { createReconnectingSocket } = await import("./socket");
const { createOlderRows } = await import("./older-rows-view");
const { readsFileAtOpen } = await import("./older-rows");
const { FILE_READ_WAIT_MS, mayWake, waitAtOpen, waitOnWake, WAIT_START } = await import("./chat-wait");
const rows: TranscriptItem[] = [
  { id: "u1", kind: "user", text: "q1" },
  { id: "a1:0", kind: "assistant-text", text: "a" },
  { id: "u2", kind: "user", text: "q2" },
  { id: "a2:0", kind: "assistant-text", text: "b" },
];

/** A chat view's open, as ChatView makes it: the file read (unless rows kept in the tab are
    current and it isn't archived), then the socket, which an archived view closes at once. */
function openView(archived: () => boolean, keptCurrent: boolean) {
  return solid.createRoot((dispose) => {
    const [wait, setWait] = solid.createSignal(WAIT_START);
    const atOpen = archived();
    const [items, setItems] = solid.createSignal<TranscriptItem[] | null>(keptCurrent ? rows.slice(3) : null);
    const older = createOlderRows({ path: "/s.jsonl", items, setItems, prefetch: false });
    const fileRead = readsFileAtOpen(keptCurrent, atOpen) ? older.readTail().then((r) => void (r && older.paint(r))) : undefined;
    const socket = createReconnectingSocket("ws://h/ws/chat?path=a", { onMessage() {}, after: atOpen ? (fileRead ?? Promise.resolve()) : fileRead, afterMs: FILE_READ_WAIT_MS });
    if (atOpen) {
      setWait(waitAtOpen(true));
      socket.close();
    }
    const wake = () => {
      if (!mayWake(wait(), archived())) return false;
      setWait(waitOnWake(wait()));
      socket.retry();
      return true;
    };
    return { socket, wait, wake, older, items, dispose };
  });
}

test("an archived chat's view makes no socket at open and reads its file once, with rows kept in the tab or none", async () => {
  for (const kept of [true, false]) {
    made.length = 0;
    reads.length = 0;
    const v = openView(() => true, kept);
    await new Promise((r) => setTimeout(r, FILE_READ_WAIT_MS + 50));
    assert.equal(made.length, 0, "no /ws/chat upgrade at all");
    assert.equal(v.wait().asleep, true, "asleep: no Connecting note, no Not connected");
    assert.equal(v.socket.status(), "closed");
    assert.equal(reads.filter((u) => u.includes("tail=1")).length, 1, `kept ${kept}: ${reads.join(" ")}`);
    // What's above is known before any scroll: the count and the top of the list are right.
    assert.equal(v.older.api.left(), 2);
    assert.deepEqual(v.items()!.map((it) => it.id), ["u2", "a2:0"]);
    v.dispose();
  }
});

test("rows kept and current in an ordinary chat: no file read at open (its hello says what's above)", async () => {
  made.length = 0;
  reads.length = 0;
  const v = openView(() => false, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(reads.length, 0);
  assert.equal(made.length, 1);
  v.dispose();
});

test("nothing wakes an archived chat (its tab to the front, another tab's open, a send); after Unarchive the first send connects once", async () => {
  made.length = 0;
  const [archived, setArchived] = solid.createSignal(true);
  const v = openView(archived, false);
  await new Promise((r) => setTimeout(r, 10));
  // Front, held elsewhere, a send: each calls wake.
  for (let i = 0; i < 3; i++) assert.equal(v.wake(), false);
  assert.equal(made.length, 0);
  setArchived(false);
  assert.equal(v.wake(), true, "unarchived: a send wakes it");
  assert.equal(made.length, 1);
  assert.equal(v.wake(), false, "waking already: no second connect");
  assert.equal(made.length, 1);
  v.dispose();
});

test("an ordinary chat still connects at open", async () => {
  made.length = 0;
  const v = openView(() => false, false);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(made.length, 1);
  v.dispose();
});

test("back to an archived chat with rows kept, Unarchive, scroll to the top: its first row, and still no socket", async () => {
  made.length = 0;
  reads.length = 0;
  const [archived, setArchived] = solid.createSignal(true);
  const v = openView(archived, true);
  await new Promise((r) => setTimeout(r, 10));
  setArchived(false); // unarchive starts nothing; only a send wakes it
  await v.older.api.more();
  assert.deepEqual(v.items()!.map((it) => it.id), ["u1", "a1:0", "u2", "a2:0"]);
  assert.equal(v.older.api.left(), 0);
  assert.ok(reads.some((u) => u.includes("before=u2")), reads.join(" "));
  assert.equal(made.length, 0, "no /ws/chat upgrade");
  v.dispose();
});
