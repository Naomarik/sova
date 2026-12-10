// Run: pnpm test -- src/lib/chat-wait.test.ts. A chat view waiting for its chat
// (§chat.transcript/instant-open): what the composer and the note say, and when what the pane sent
// goes back to the composer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeHandsBack, composerWait, CONNECTING, errorHandsBack, TOO_BIG_CLOSE, heldWhileAsleep, holdsSends, mayWake, NOT_CONNECTED, RECONNECTING, STARTING_SLOW, WAIT_START, WakeQueue, slowStartReason, waitOnClose, waitOnHello, waitOnOpen, waitOnSleep, waitOnStatus, waitAtOpen, waitOnWake, waitReason, type ChatWait } from "./chat-wait";
import { CHAT_SLOW_START_CLOSE_CODE } from "../../shared/protocol";
import { UnackedSends } from "./unacked-sends";

/** The first connection, open and helloed. */
const helloed = (): ChatWait => waitOnHello(waitOnOpen(WAIT_START));

test("waitReason: Send waits for this connection's hello, not just an open socket", () => {
  assert.equal(waitReason("connecting", WAIT_START), CONNECTING);
  assert.equal(waitReason("open", WAIT_START), CONNECTING, "open, the chat still starting");
  assert.equal(waitReason("open", helloed()), null);
  assert.equal(waitReason("reconnecting", helloed()), RECONNECTING);
  assert.equal(waitReason("failed", helloed()), NOT_CONNECTED);
  assert.equal(waitReason("closed", WAIT_START), NOT_CONNECTED);
});

test("the connecting and reconnecting words are the note's: quiet in the composer; only the first connect's is held back", () => {
  assert.equal(CONNECTING.quiet, true);
  assert.equal(RECONNECTING.quiet, true);
  assert.equal(CONNECTING.soft, true);
  assert.equal(RECONNECTING.soft, undefined);
  assert.equal(NOT_CONNECTED.quiet, undefined, "giving up is said in the composer, as before");
  assert.equal(STARTING_SLOW.quiet, true, "the slow-start note is said by the eye; the composer's reason is for assistive technology");
  assert.match(STARTING_SLOW.text, /^Starting is slower than usual: the merge queue is checking a branch and its checks go first\.$/);
});

test("a slow start says why in both the note and the composer's quiet reason, and only until the hello", () => {
  assert.equal(slowStartReason(CONNECTING, { slow: true, ready: false }), STARTING_SLOW, "the note and the composer's reason swap together");
  assert.equal(slowStartReason(CONNECTING, { slow: false, ready: false }), CONNECTING);
  assert.equal(slowStartReason(CONNECTING, { slow: true, ready: true }), CONNECTING, "a hello lands: the slow start is over");
  assert.equal(slowStartReason({ icon: "attention", text: "This page can't send to that host." }, { slow: true, ready: false })?.text, "This page can't send to that host.", "a spoken reason is never covered");
  assert.equal(slowStartReason(null, { slow: true, ready: false }), null, "nothing to say once the chat is ready or asleep");
});

test("a start that fails for now: the connection ends before its hello, its own sends go back, the wait reads Reconnecting", () => {
  let w = waitOnOpen(WAIT_START);
  const ended = waitOnStatus(w, "reconnecting", true);
  assert.equal(ended.handBack, w.conn);
  w = waitOnOpen(ended.next);
  assert.equal(waitReason("open", w), RECONNECTING, "reopened, the chat not started yet");
  w = waitOnHello(w);
  assert.equal(waitReason("open", w), null);
});

test("a connection that ends after its hello hands nothing back (the chat had it), and waits again", () => {
  const ended = waitOnStatus(helloed(), "reconnecting", true);
  assert.equal(ended.handBack, null);
  assert.deepEqual(ended.next, { ready: false, lost: true, conn: 1, open: false });
});

test("an internal error before the hello hands back; after it, it is a turn's error", () => {
  assert.equal(errorHandsBack(waitOnOpen(WAIT_START)), 1);
  assert.equal(errorHandsBack(helloed()), null);
});

test("a first connect that never opened is still Connecting while it waits (nothing was lost)", () => {
  assert.deepEqual(waitOnStatus(WAIT_START, "connecting", false).next, { ready: false, lost: false, conn: 0, open: false });
  assert.equal(waitReason("connecting", waitOnStatus(WAIT_START, "connecting", false).next), CONNECTING);
});

/** What ChatView does on each step, with the composer's draft as a list of handed-back texts. */
function pane() {
  const unacked = new UnackedSends();
  const handedBack = new Set<string>();
  const draft: string[] = [];
  let w = WAIT_START;
  let n = 0;
  const handBack = (conn: number | null) => {
    if (conn !== null) draft.push(...unacked.takeFrom(conn, handedBack).map((u) => u.text));
  };
  return {
    draft,
    open: () => void (w = waitOnOpen(w)),
    hello: () => void (w = waitOnHello(w)),
    /** A send; its client id back. */
    send: (text: string) => {
      unacked.sent(`c${++n}`, text, w.conn);
      return `c${n}`;
    },
    /** The server's send_ack: the chat took it. */
    ack: (id: string) => unacked.settled(id),
    error: () => handBack(errorHandsBack(w)),
    status: (s: Parameters<typeof waitOnStatus>[1]) => {
      const r = waitOnStatus(w, s, true);
      handBack(r.handBack);
      w = r.next;
    },
    /** The server ends the connection with `code`: the socket tells the view (onClose), then its status moves. */
    close(code: number) {
      handBack(closeHandsBack(w, code));
      this.status("reconnecting");
    },
  };
}

// ---- A connection closed for a message over the chat limit (shared/chat-frame) -------------------------------------------

test("closeHandsBack: only the server's too-big close of a connection that opened, hello or not", () => {
  const opened = waitOnOpen(WAIT_START);
  assert.equal(closeHandsBack(opened, 1009), opened.conn, "before its hello");
  assert.equal(closeHandsBack(helloed(), 1009), helloed().conn, "after its hello too: the chat answers nothing more on it");
  assert.equal(closeHandsBack(WAIT_START, 1009), null, "never opened: no send of its own");
  for (const code of [1000, 1001, 1006, 1008, 1011, 4500, 4422]) assert.equal(closeHandsBack(helloed(), code), null, `${code}`);
});

test("a too-big close after the hello: that connection's unacknowledged sends come back once, an earlier connection's stay", () => {
  const p = pane();
  p.open();
  p.hello();
  p.send("M"); // on the first connection; the chat may have taken it
  p.status("reconnecting");
  p.open();
  p.hello();
  p.send("P");
  p.send("BIG");
  p.close(1009);
  assert.deepEqual(p.draft, ["P", "BIG"]);
  p.open();
  p.hello();
  p.close(1009);
  assert.deepEqual(p.draft, ["P", "BIG"], "once, and never M");
});

test("a too-big close hands back only what the chat hasn't taken: an acknowledged send never comes back (it would go twice)", () => {
  for (const helloFirst of [true, false]) {
    const p = pane();
    p.open();
    if (helloFirst) p.hello();
    p.ack(p.send("TAKEN"));
    p.send("NOT TAKEN");
    p.close(1009);
    assert.deepEqual(p.draft, ["NOT TAKEN"], helloFirst ? "after the hello" : "before the hello");
  }
});

test("a too-big close before the hello hands back once, not again as a failed start", () => {
  const p = pane();
  p.open();
  p.send("BIG");
  p.close(1009);
  assert.deepEqual(p.draft, ["BIG"]);
});

test("any other close after the hello still hands nothing back", () => {
  const p = pane();
  p.open();
  p.hello();
  p.send("M");
  p.close(1006);
  assert.deepEqual(p.draft, []);
});

test("a send made after a hello never comes back when a later connection fails before its own hello (the chat may have run it)", () => {
  const p = pane();
  p.open();
  p.hello();
  p.send("M"); // taken by the chat, but the connection drops before its ack
  p.status("reconnecting");
  p.status("connecting");
  p.open();
  p.error(); // the chat fails to start on this connection
  p.status("reconnecting");
  p.open();
  p.error(); // and again
  p.status("reconnecting");
  assert.deepEqual(p.draft, [], "M is not put back: it would be sent twice");
});

test("a send made on the connection that fails before its hello comes back, once (the 4500 open failure)", () => {
  const p = pane();
  p.open();
  p.hello();
  p.send("M");
  p.status("reconnecting");
  p.open();
  p.send("P"); // on the new connection, before its hello
  p.error();
  p.status("reconnecting");
  assert.deepEqual(p.draft, ["P"]);
});

// A chat closed while its tab is open (§chat.transcript/instant-open, §app.chat-processes/idle-stop).

test("asleep: the view closed its socket and waits for nothing; Send is usable and no note shows", () => {
  let w = waitOnSleep(helloed());
  // The view's own close of its socket: still asleep, never Reconnecting, nothing handed back.
  const closed = waitOnStatus(w, "closed", true);
  assert.equal(closed.handBack, null);
  w = closed.next;
  assert.equal(w.asleep, true);
  assert.equal(waitReason("closed", w), null, "Send usable");
  assert.equal(waitReason("connecting", w), null);
});

test("waking: Connecting (never Reconnecting) until the woken connection's hello; then ready, nothing of it asleep", () => {
  let w = waitOnStatus(waitOnSleep(helloed()), "closed", true).next;
  w = waitOnWake(w);
  w = waitOnStatus(w, "connecting", true).next;
  assert.equal(waitReason("connecting", w), CONNECTING);
  w = waitOnOpen(w);
  assert.equal(waitReason("open", w), CONNECTING);
  assert.equal(w.conn, 2, "its sends are the new connection's");
  w = waitOnHello(w);
  assert.equal(waitReason("open", w), null);
  assert.deepEqual(w, { ready: true, lost: false, conn: 2, open: true });
});

test("waking: a woken connection that drops after it opened is a reconnect, and hands back its own unacknowledged sends", () => {
  let w = waitOnOpen(waitOnWake(waitOnSleep(helloed())));
  const ended = waitOnStatus(w, "reconnecting", true);
  assert.equal(ended.handBack, w.conn);
  w = ended.next;
  assert.equal(waitReason("reconnecting", w), RECONNECTING);
});

test("WakeQueue: what the tab asked runs once, in order, at the woken chat's hello; never again at a later hello", () => {
  const q = new WakeQueue();
  const sent: string[] = [];
  q.hold(() => sent.push("set_model"));
  q.hold(() => sent.push("prompt: hi"), { id: "c1" });
  assert.equal(q.size, 2);
  assert.deepEqual(sent, [], "nothing goes before the hello");
  q.flush();
  assert.deepEqual(sent, ["set_model", "prompt: hi"]);
  q.flush(); // a reconnect's hello
  assert.deepEqual(sent, ["set_model", "prompt: hi"], "each once");
  assert.equal(q.size, 0);
});

test("WakeQueue: giving up runs nothing and names each held send once", () => {
  const q = new WakeQueue();
  let ran = 0;
  let told = 0;
  q.hold(() => ran++, { id: "c1" });
  q.hold(() => ran++, { dropped: () => told++ });
  q.hold(() => ran++, { id: "c2" });
  assert.deepEqual(q.drop(), ["c1", "c2"]);
  assert.equal(told, 1, "a waiting act is told it won't run");
  assert.deepEqual(q.drop(), []);
  q.flush();
  assert.equal(ran, 0);
});

test("heldWhileAsleep: the closed process still listed never wakes the tab; held again after it was seen gone, the tab connects", () => {
  let seen = false;
  let r = heldWhileAsleep(seen, true);
  assert.deepEqual(r, { sawGone: false, connect: false }, "the list not yet refreshed: the old process");
  r = heldWhileAsleep(r.sawGone, false);
  assert.deepEqual(r, { sawGone: true, connect: false });
  seen = r.sawGone;
  r = heldWhileAsleep(seen, true);
  assert.deepEqual(r, { sawGone: true, connect: true }, "someone else opened it");
});

// A view's first connect (a new session, any chat just opened): a wake, so what the tab asks before
// the chat's hello is held and goes as the connection opens, never dropped.

test("first connect: a view opens waking, not asleep; an archived one asleep", () => {
  assert.deepEqual(waitAtOpen(false), { ...WAIT_START, waking: true });
  assert.equal(waitAtOpen(true).asleep, true);
  assert.equal(waitAtOpen(true).waking, undefined, "an archived view never wakes on its own");
});

test("first connect: a send before the socket opens is held, the note reads Connecting, the composer stands aside; the hold ends as it opens", () => {
  let w = waitAtOpen(false);
  assert.equal(holdsSends(w, 0), true, "held while connecting");
  assert.equal(waitReason("connecting", w), CONNECTING, "the note: Connecting");
  assert.equal(composerWait(w, waitReason("connecting", w)), null, "Send works");
  // A held frame (outbox 1): what follows queues behind it until it went.
  assert.equal(holdsSends(w, 1), true);
  w = waitOnOpen(w);
  assert.equal(w.conn, 1);
  assert.equal(holdsSends(w, 0), false, "open: the outbox drains onto it, later sends go straight");
  assert.equal(waitReason("open", w), CONNECTING, "the note stays until the hello");
  assert.equal(composerWait(w, waitReason("open", w)), null, "Send still works before the hello");
  w = waitOnHello(w);
  assert.deepEqual(w, { ready: true, lost: false, conn: 1, open: true }, "no longer waking");
  assert.equal(composerWait(w, waitReason("open", w)), null);
});

test("first connect: a connection that fails to open and retries stays a first connect (held, Connecting), never lost", () => {
  let w = waitAtOpen(false);
  for (const status of ["connecting", "reconnecting", "connecting"] as const) {
    const r = waitOnStatus(w, status, false);
    assert.equal(r.handBack, null);
    w = r.next;
    assert.equal(w.waking, true);
    assert.equal(w.lost, false);
    assert.equal(holdsSends(w, 0), true);
  }
  assert.equal(waitReason("connecting", w), CONNECTING);
});

test("first connect: one that drops after it opened, before its hello, is a reconnect: its sends come back, the gate is today's", () => {
  let w = waitOnOpen(waitAtOpen(false));
  const ended = waitOnStatus(w, "reconnecting", true);
  assert.equal(ended.handBack, 1, "what it carried goes back to the composer");
  w = ended.next;
  assert.equal(w.waking, undefined);
  assert.equal(w.lost, true);
  assert.equal(holdsSends(w, 0), false, "a reconnect holds nothing");
  assert.equal(composerWait(w, waitReason("connecting", w)), RECONNECTING, "Send waits, as on any reconnect");
});

test("first connect: after its hello, a later reconnect keeps today's gate", () => {
  let w = waitOnHello(waitOnOpen(waitAtOpen(false)));
  w = waitOnStatus(w, "reconnecting", true).next;
  assert.equal(holdsSends(w, 0), false);
  assert.equal(composerWait(w, waitReason("reconnecting", w)), RECONNECTING);
  w = waitOnOpen(w);
  assert.equal(composerWait(w, waitReason("open", w)), RECONNECTING, "until the reconnect's own hello");
});

test("first connect: the server's start failure before the hello hands back that connection's sends", () => {
  const w = waitOnOpen(waitAtOpen(false));
  assert.equal(errorHandsBack(w), 1);
  assert.equal(errorHandsBack(waitOnHello(w)), null);
});

test("a slow start's close reads asleep: no socket, and the person's next send wakes it", () => {
  const w = waitOnHello(waitOnOpen(WAIT_START));
  const slept = waitOnClose(w, CHAT_SLOW_START_CLOSE_CODE)!;
  assert.equal(slept.asleep, true, "no socket until something needs the chat");
  assert.equal(slept.ready, false);
  assert.equal(waitReason("closed", slept), null, "the composer has no reason against sending");
  assert.equal(mayWake(slept, false), true, "Send, a model switch or the tab coming to the front is the retry");
  assert.equal(holdsSends(slept, 0), true, "what is typed now is kept for the connection that wakes it");
  for (const code of [1000, 1001, 1006, 4422, 4500]) assert.equal(waitOnClose(w, code), null, `close ${code} is the socket's to retry`);
});

test("a start given up as slow drops the reads that waited on it; sends typed after it are the retry", () => {
  const readers = new WakeQueue();
  let ran = 0;
  let dropped = 0;
  readers.hold(() => ran++, { dropped: () => dropped++ });
  const slept = waitOnClose(waitOnHello(waitOnOpen(WAIT_START)), CHAT_SLOW_START_CLOSE_CODE)!;
  assert.equal(slept.asleep, true);
  readers.drop(); // what ChatView's giveUpStart does when the close says the start is over
  assert.deepEqual([ran, dropped], [0, 1], "a menu's list is refused, never left loading");
  assert.equal(holdsSends(slept, 0), true, "what the person types next is kept for the wake, not handed back");
});
