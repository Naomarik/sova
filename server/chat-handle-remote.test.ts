// Run: pnpm test -- server/chat-handle-remote.test.ts. A chat in a process of its own as the server talks
// to it (§app.chat-processes/server-messages, §app.chat-processes/special-kinds), over a fake link: a
// command waits for a relink, a keyed send or a turn's end whose answer was lost goes once more, an ended
// handle refuses at once; a special chat's run events reach its kind once, acknowledged; a served call's
// writes are calls back into the chat and move the call's own view of the branch.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ChatRunEvent, ServerToolCall } from "../shared/chat-runtime";
import type { ChatRuntimeMirror, ChatWireFrame, ChatWireType, FrameOf } from "../shared/chat-runtime-wire";
import type { LinkEnd } from "./chat-runtime/link";

const agentDir = mkdtempSync(join(tmpdir(), "sova-chat-handle-remote-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions"), { recursive: true });
after(() => {});

const { RemoteChatHandle, UNREACHABLE, relinkWait, OWED_SENDS_MAX } = await import("./chat-handle-remote");
const { MAYBE_SENT_TEXT, UNREACHED_TEXT } = await import("../shared/chat-runtime");
const { getDraft } = await import("./drafts");
const { idOf } = await import("./sessions-index");
const { registerSpecialHost, serveTools } = await import("./chat-handle");
const { BATON } = await import("./harness/state-kinds");

/** A link a test drives: what the handle sends is recorded; `deliver` plays the chat's frames. */
class FakeLink {
  sent: ChatWireFrame[] = [];
  isOpen = true;
  compatible = true;
  peerProto = 2;
  /** The pid the chat's hello said (Link.peerPid): the same process unless a test says otherwise. */
  peerPid: number | null = 1;
  private handlers = new Map<string, ((f: unknown) => void)[]>();
  private end!: (e: LinkEnd) => void;
  readonly closed: Promise<LinkEnd> = new Promise((r) => (this.end = r));
  on<T extends ChatWireType>(t: T, fn: (f: FrameOf<T>) => void): () => void {
    const list = this.handlers.get(t) ?? [];
    list.push(fn as (f: unknown) => void);
    this.handlers.set(t, list);
    return () => this.handlers.set(t, (this.handlers.get(t) ?? []).filter((x) => x !== fn));
  }
  send(f: ChatWireFrame): boolean {
    if (!this.isOpen) return false;
    this.sent.push(f);
    return true;
  }
  deliver(f: ChatWireFrame): void {
    for (const fn of this.handlers.get(f.t) ?? []) fn(f);
  }
  close(): void {
    this.drop();
  }
  drop(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.end({ reason: "lost" });
  }
  calls = () => this.sent.filter((f): f is FrameOf<"call"> => f.t === "call");
}

let seq = 0;
function sessionFile(): string {
  const path = join(agentDir, "sessions", `s${++seq}.jsonl`);
  const lines = [
    { type: "session", version: 3, id: `sid-${seq}`, timestamp: "2026-10-12T00:00:00.000Z", cwd: agentDir },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-10-12T00:00:01.000Z", message: { role: "user", content: "hi", timestamp: 1 } },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

const mirror = (o: Partial<ChatRuntimeMirror> = {}): ChatRuntimeMirror => ({ sessionId: "sid", special: null, closed: false, ...o }) as unknown as ChatRuntimeMirror;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Waits for what the handle answers asynchronously, with a generous deadline, never a fixed delay. */
async function until<T>(get: () => T | undefined | false, what: string, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await tick(2);
  }
}

function handle(o: { special?: ChatRuntimeMirror["special"]; path?: string } = {}) {
  const link = new FakeLink();
  const path = o.path ?? sessionFile();
  const h = new RemoteChatHandle(path, path, { unit: "u", pid: 1 }, link as never, mirror({ special: o.special ?? null }), 7);
  return { h, link, path };
}

// ---- a pane's sends across a dropped link (§chat.transcript/instant-open) -------------------------------------

type Heard = Record<string, unknown>;
/** A pane attached to `h`: what it hears, and its client id on `link`. */
function paneOn(h: InstanceType<typeof RemoteChatHandle>, link: FakeLink) {
  const heard: Heard[] = [];
  const client = { send: (m: unknown) => void heard.push(m as Heard) } as never;
  h.attach(client);
  const id = link.sent.filter((f): f is FrameOf<"client.attach"> => f.t === "client.attach").at(-1)!.clientId;
  return { client, heard, id };
}
/** The pane frames written on `link`, by the send's own client id. */
const written = (link: FakeLink) => link.sent.flatMap((f) => (f.t === "client.msg" ? [String((f.msg as { clientId?: unknown }).clientId)] : []));
/** The chat answers a send on `link` as ChatSession.ackSend does. */
const chatAcks = (link: FakeLink, paneId: string, sendId: string) =>
  link.deliver({ t: "client.send", clientId: paneId, json: JSON.stringify({ type: "send_ack", clientId: sendId, queued: false }) });
/** What the pane heard about send `id`: an acknowledgement or a refusal naming it. */
const outcomes = (heard: Heard[], id: string) => heard.filter((m) => (m.type === "send_ack" || m.type === "error" || m.type === "shell_refused") && m.clientId === id);

test("a pane's send across a dropped link gets exactly one outcome, at each point of its life × each way the drop ends", async () => {
  const was = relinkWait.ms;
  relinkWait.ms = 40;
  try {
    for (const point of ["unwritten", "written", "acked"] as const) {
      for (const end of ["relink", "no relink in time", "handle ends", "process replaced", "another pid, no mirror"] as const) {
        const label = `${point} × ${end}`;
        const { h, link } = handle();
        const pane = paneOn(h, link);
        if (point === "unwritten") link.drop();
        h.clientMessage(pane.client, { type: "prompt", text: "hello", clientId: "s1" });
        if (point === "acked") chatAcks(link, pane.id, "s1");
        if (point !== "unwritten") link.drop();
        await tick();
        const next = new FakeLink();
        if (end === "relink") {
          h.repoint(next as never);
          // The chat answers what it is offered again (a send it took already is only acknowledged again).
          for (const id of written(next)) chatAcks(next, pane.id, id);
        } else if (end === "no relink in time") await tick(relinkWait.ms * 4);
        else if (end === "handle ends") h.endPanes("gone");
        else if (end === "process replaced") h.repoint(next as never, { unit: "u-r1", pid: 2 }, mirror());
        else {
          // A relink whose chat says another pid in its hello: a process with no record of what the old one took.
          next.peerPid = 2;
          h.repoint(next as never);
        }
        const got = outcomes(pane.heard, "s1");
        assert.equal(got.length, 1, `${label}: one outcome, got ${JSON.stringify(got)}`);
        const offeredAgain = end === "relink" && point !== "acked";
        assert.deepEqual(written(next), offeredAgain ? ["s1"] : [], `${label}: the chat is offered it again only when it never answered it`);
        const want = point === "acked" || end === "relink" ? "send_ack" : point === "written" ? "maybe sent" : "refused";
        const one = got[0]!;
        const kind = one.type === "send_ack" ? "send_ack" : one.maybeSent === true && one.message === MAYBE_SENT_TEXT ? "maybe sent" : one.code === "refused" && one.maybeSent === undefined && one.message === UNREACHED_TEXT ? "refused" : JSON.stringify(one);
        assert.equal(kind, want, label);
      }
    }
  } finally {
    relinkWait.ms = was;
  }
});

test("after a relink the sends go again in the order sent, those sent while it was down after the rest, and before anything sent later", async () => {
  const { h, link } = handle();
  const pane = paneOn(h, link);
  for (const id of ["a", "b", "c"]) h.clientMessage(pane.client, { type: id === "b" ? "steer" : "prompt", text: id, clientId: id });
  chatAcks(link, pane.id, "c");
  link.drop();
  await tick();
  h.clientMessage(pane.client, { type: "prompt", text: "d", clientId: "d" });
  const next = new FakeLink();
  h.repoint(next as never);
  h.clientMessage(pane.client, { type: "prompt", text: "e", clientId: "e" });
  assert.deepEqual(written(next), ["a", "b", "d", "e"]);
  const attachAt = next.sent.findIndex((f) => f.t === "client.attach");
  const firstSend = next.sent.findIndex((f) => f.t === "client.msg");
  assert.ok(attachAt >= 0 && attachAt < firstSend, "the pane attaches anew first, so the chat's hello comes before its answers");
  // A refusal naming one answers it too, and the chat's goodbye answers the rest: none goes again after the next drop.
  next.deliver({ t: "client.send", clientId: pane.id, json: JSON.stringify({ type: "error", code: "refused", message: "no", clientId: "a" }) });
  next.deliver({ t: "client.send", clientId: pane.id, json: JSON.stringify({ type: "error", code: "reloaded", message: "This chat is closed; reconnect" }) });
  next.drop();
  await tick();
  const third = new FakeLink();
  h.repoint(third as never);
  assert.deepEqual(written(third), []);
});

test("a Stop while the link is down: what that pane sent comes back now, once, and nothing goes again after the relink", async () => {
  const { h, link } = handle();
  const pane = paneOn(h, link);
  const other = paneOn(h, link);
  h.clientMessage(pane.client, { type: "prompt", text: "written", clientId: "w1" });
  h.clientMessage(other.client, { type: "prompt", text: "another tab's", clientId: "o1" });
  link.drop();
  await tick();
  h.clientMessage(pane.client, { type: "steer", text: "while down", clientId: "d1" });
  h.clientMessage(pane.client, { type: "abort" });
  assert.deepEqual(outcomes(pane.heard, "w1").map((m) => m.message), [MAYBE_SENT_TEXT]);
  assert.deepEqual(outcomes(pane.heard, "d1").map((m) => m.message), [UNREACHED_TEXT]);
  const next = new FakeLink();
  h.repoint(next as never);
  assert.deepEqual(written(next), ["o1"], "only another pane's send goes again");
  assert.equal(outcomes(pane.heard, "w1").length + outcomes(pane.heard, "d1").length, 2, "each once");
});

test("a Stop while the link is down doesn't overtake a message still waiting on its folder's check: that one comes back too", async () => {
  const link = new FakeLink();
  const path = sessionFile();
  let release!: () => void;
  const gate = new Promise<void>((go) => (release = go));
  let checked = false;
  const h = new RemoteChatHandle(path, path, { unit: "u", pid: 1 }, link as never, mirror(), 7, {
    needsBeforeMessage: () => !checked,
    beforeMessage: async () => {
      await gate;
      checked = true;
    },
  });
  const pane = paneOn(h, link);
  link.drop();
  await tick();
  h.clientMessage(pane.client, { type: "prompt", text: "gated", clientId: "g1" });
  h.clientMessage(pane.client, { type: "abort" });
  release();
  await until(() => outcomes(pane.heard, "g1").length > 0, "the gated message's hand-back");
  assert.deepEqual(outcomes(pane.heard, "g1").map((m) => m.message), [UNREACHED_TEXT]);
  const next = new FakeLink();
  h.repoint(next as never);
  assert.deepEqual(written(next), [], "nothing it stopped goes after the relink");
});

test("past the cap of kept sends the oldest comes back to its pane once, by how far it got; nothing is let go in silence", async () => {
  for (const down of [false, true]) {
    const label = down ? "sent while the link is down" : "written";
    const { h, link } = handle();
    const pane = paneOn(h, link);
    if (down) link.drop();
    await tick();
    const ids = Array.from({ length: OWED_SENDS_MAX + 2 }, (_, i) => `x${i}`);
    for (const id of ids) h.clientMessage(pane.client, { type: "prompt", text: id, clientId: id });
    for (const id of ids) {
      const got = outcomes(pane.heard, id);
      const evicted = id === "x0" || id === "x1";
      assert.equal(got.length, evicted ? 1 : 0, `${label}: ${id}`);
      if (evicted) assert.equal(got[0]!.message, down ? UNREACHED_TEXT : MAYBE_SENT_TEXT, `${label}: ${id}'s words`);
    }
    // The rest stay kept: after a relink they go again (link down) or wait for the chat's answer (link up).
    if (down) {
      const next = new FakeLink();
      h.repoint(next as never);
      assert.deepEqual(written(next), ids.slice(2), `${label}: the kept ones go once the link is back`);
    } else {
      link.drop();
      await tick();
      const next = new FakeLink();
      h.repoint(next as never);
      assert.deepEqual(written(next), ids.slice(2), `${label}: the kept ones go again after a drop, the evicted ones never`);
    }
  }
});

test("a command from shell mode is never written again: one written before the drop isn't, one sent while it is down goes back to its box", async () => {
  const { h, link } = handle();
  const pane = paneOn(h, link);
  h.clientMessage(pane.client, { type: "shell", clientId: "sh1", command: "ls" } as never);
  link.drop();
  await tick();
  h.clientMessage(pane.client, { type: "shell", clientId: "sh2", command: "pwd" } as never);
  assert.equal(outcomes(pane.heard, "sh2")[0]?.type, "shell_refused");
  const next = new FakeLink();
  h.repoint(next as never);
  assert.equal(next.sent.filter((f) => f.t === "client.msg").length, 0);
  assert.equal(outcomes(pane.heard, "sh1").length, 0, "the written one's answer is the chat's own (its run, or the hello's)");
});

test("a pane that leaves while the link is down: what the chat never answered becomes the chat's saved draft; with the link up it stays the chat's", async () => {
  const { h, link, path } = handle();
  const pane = paneOn(h, link);
  h.clientMessage(pane.client, { type: "prompt", text: "keep me", clientId: "k1" });
  h.clientMessage(pane.client, { type: "prompt", text: "", clientId: "card1", confirm: "card-7" } as never);
  link.drop();
  await tick();
  h.detach(pane.client);
  assert.equal(getDraft(idOf(path))?.text, "keep me", "a card's click never becomes a draft");

  const up = handle();
  const other = paneOn(up.h, up.link);
  up.h.clientMessage(other.client, { type: "prompt", text: "the chat has me", clientId: "k2" });
  up.h.detach(other.client);
  assert.equal(getDraft(idOf(up.path)), null);
});

test("a command made while the link is down waits for the relink, then goes", async () => {
  const { h, link } = handle();
  link.drop();
  await tick();
  const p = h.call("abort", {});
  const next = new FakeLink();
  h.repoint(next as never);
  await tick();
  const [c] = next.calls();
  assert.equal(c?.call.method, "abort");
  next.deliver({ t: "reply", reply: { id: c!.call.id, ok: true, result: null } });
  assert.equal(await p, null);
  assert.equal(link.calls().length, 0);
});

test("a keyed send whose answer was lost goes once more after the relink; an unkeyed command fails", async () => {
  const { h, link } = handle();
  const keyed = h.send({ text: "brief", origin: "server", key: "brief:1" });
  const plain = h.call("abort", {});
  assert.equal(link.calls().length, 2);
  link.drop();
  await assert.rejects(plain, (e: Error) => e.message === UNREACHABLE);
  const next = new FakeLink();
  h.repoint(next as never);
  const [again] = next.calls();
  assert.equal(again?.call.method, "send");
  assert.equal((again!.call.args as { key?: string }).key, "brief:1");
  next.deliver({ t: "reply", reply: { id: again!.call.id, ok: true, result: { queued: false, turnId: "t1" } } });
  assert.deepEqual(await keyed, { queued: false, turnId: "t1" });
  assert.equal(next.calls().length, 1, "once, not again");
});

test("a command made while a reload swaps the process waits for the replacement, never failing as unreachable", async () => {
  const { h, link } = handle();
  link.deliver({ t: "exit", cause: "reload" } as never);
  link.drop();
  await tick();
  assert.equal(h.closed, false, "the reload's replacement takes this handle over");
  assert.equal(h.reloading, true);
  const p = h.call("reacquire", { force: false });
  const next = new FakeLink();
  h.repoint(next as never, { unit: "u-r1", pid: 2 }, mirror());
  await tick();
  const [c] = next.calls();
  assert.equal(c?.call.method, "reacquire");
  next.deliver({ t: "reply", reply: { id: c!.call.id, ok: true, result: "attached" } });
  assert.equal(await p, "attached");
  assert.equal(h.reloading, false);
});

test("an open already sent when the process exits for a reload goes to the replacement once, never failing as unreachable (t18)", async () => {
  const { h, link } = handle();
  const p = h.call("reacquire", { force: false });
  assert.equal(link.calls().length, 1);
  // The old process closes for the reload before answering.
  link.deliver({ t: "exit", cause: "reload" } as never);
  await tick();
  const next = new FakeLink();
  h.repoint(next as never, { unit: "u-r1", pid: 2 }, mirror());
  await tick();
  const [c] = next.calls();
  assert.equal(c?.call.method, "reacquire");
  next.deliver({ t: "reply", reply: { id: c!.call.id, ok: true, result: "ok" } });
  assert.equal(await p, "ok");
  assert.equal(next.calls().length, 1, "once");
});

test("F14: once its process says it exits, the link is closed and a pane's prompt or steer comes back as a refusal naming it", async () => {
  for (const cause of ["operator", "reload"] as const) {
    const { h, link } = handle();
    const got: unknown[] = [];
    const pane = { send: (m: unknown) => got.push(m) } as never;
    h.attach(pane);
    h.clientMessage(pane, { type: "prompt", text: "before", clientId: "p0" });
    assert.equal(link.sent.filter((f) => f.t === "client.msg").length, 1, "a live link takes it");
    link.deliver({ t: "exit", cause } as never);
    assert.equal(link.isOpen, false, `${cause}: the server closes the link once it hears the exit`);
    h.clientMessage(pane, { type: "prompt", text: "/btw across the exit", clientId: "p1" });
    h.clientMessage(pane, { type: "steer", text: "more", clientId: "p2" });
    h.clientMessage(pane, { type: "set_model", ref: "x/y" } as never);
    const refused = got.filter((m) => (m as { code?: string }).code === "refused") as { clientId?: string }[];
    assert.deepEqual(refused.map((m) => m.clientId), ["p1", "p2"], cause);
  }
});

test("an ended handle refuses at once", async () => {
  const { h } = handle();
  h.endPanes("gone");
  await assert.rejects(h.call("abort", {}), (e: Error) => e.message === UNREACHABLE);
});

test("a special chat's run events reach its kind once, in order, and are acknowledged", async () => {
  const heard: [ChatRunEvent["type"], number][] = [];
  registerSpecialHost({
    kind: "baton",
    matches: () => false,
    spec: async () => {
      throw new Error("not in this test");
    },
    adopt: async () => {},
    runStart: async () => ({ prompt: {} }),
    runEvent: (_path, e, n) => void heard.push([e.type, n]),
  });
  const { h, link } = handle({ special: "baton" });
  const acks = () => link.sent.filter((f) => f.t === "run.ack");
  link.deliver({ t: "run", n: 1, event: { type: "run.start" } });
  assert.deepEqual(acks(), [{ t: "run.ack", n: 1 }], "a fact is acknowledged at once");
  link.deliver({ t: "run", n: 2, event: { type: "reply.text", text: "hi" } });
  assert.equal(acks().length, 1, "a tick waits for the batch");
  link.deliver({ t: "run", n: 3, event: { type: "run.settled" } });
  link.deliver({ t: "run", n: 3, event: { type: "run.settled" } }); // told again (a resend): heard once
  assert.deepEqual(heard, [
    ["run.start", 1],
    ["reply.text", 2],
    ["run.settled", 3],
  ]);
  // The batch's ack comes on its timer; wait for it rather than a fixed delay.
  await until(() => acks().some((a) => a.n === 3), "the ack of n 3");
  assert.deepEqual(acks().at(-1), { t: "run.ack", n: 3 });
  h.bye();
});

test("a served call's write is a call back into the chat, and the call then reads it as its leaf", async () => {
  const { link, path } = handle();
  const seen: { leaf: string | null; last: string | undefined }[] = [];
  serveTools(path, [
    {
      name: "probe_write",
      label: "probe",
      description: "probe",
      parameters: { type: "object" },
      async execute(_id, _p, _s, _u, ctx) {
        const { serverToolCall } = await import("./chat-handle");
        const id = await serverToolCall()!.chat.append(BATON, { v: 1 } as never, { announce: true });
        seen.push({ leaf: ctx!.leafId(), last: ctx!.branch().at(-1)?.id ?? undefined });
        return { content: [{ type: "text", text: id }], details: null };
      },
    },
  ]);
  const call: ServerToolCall = { effectId: "fx-1", chatId: path, toolCallId: "tc", name: "probe_write", params: {}, attended: false, card: null };
  link.deliver({ t: "tool.call", call, ctx: { sessionId: `sid-${seq}`, cwd: agentDir, leafId: "u1", title: null } });
  const back = await until(() => link.sent.find((f): f is FrameOf<"tool.back"> => f.t === "tool.back"), "the call back");
  assert.ok(back && back.op === "append" && back.announce && back.kind === BATON.type && back.effectId === "fx-1");
  link.deliver({ t: "tool.backResult", id: back.id, ok: true, result: { entryId: "m1", entry: { kind: "state", id: "m1", parentId: "u1", key: BATON.type, data: { v: 1 } } as never } });
  const result = await until(() => link.sent.find((f): f is FrameOf<"tool.result"> => f.t === "tool.result"), "the call's result");
  assert.deepEqual(seen, [{ leaf: "m1", last: "m1" }]);
  assert.deepEqual(result?.outcome, { ok: true, result: { content: [{ type: "text", text: "m1" }], details: null } });
});

test("a server action answers with its own result over the socket, as in one process", async () => {
  const { link, path } = handle();
  serveTools(path, [{ name: "@probe", label: "@probe", description: "action", parameters: { type: "object" }, execute: async () => ({ content: [], details: { ok: true, by: "operator" } }) }]);
  const call: ServerToolCall = { effectId: "fx-act", chatId: path, toolCallId: "@probe", name: "@probe", params: {}, attended: false, card: null };
  link.deliver({ t: "tool.call", call, ctx: { sessionId: `sid-${seq}`, cwd: agentDir, leafId: "u1", title: null } });
  const result = await until(() => link.sent.find((f): f is FrameOf<"tool.result"> => f.t === "tool.result" && f.effectId === "fx-act"), "the action's result");
  assert.deepEqual(result?.outcome, { ok: true, result: { ok: true, by: "operator" } });
});

test("a served call is its own link's: one that names another chat, session or run of another chat's is refused, for a tool and an action alike", async () => {
  const a = handle();
  const aSid = `sid-${seq}`;
  const b = handle();
  const bSid = `sid-${seq}`;
  const ran: string[] = [];
  const secret = (path: string) =>
    ["probe_who", "@probe_who"].map((name) => ({ name, label: name, description: "probe", parameters: { type: "object" }, execute: async () => (ran.push(path), { content: [{ type: "text" as const, text: `for ${path}` }], details: { path } }) }));
  serveTools(a.path, secret(a.path));
  serveTools(b.path, secret(b.path));
  let n = 0;
  /** What `from`'s process hears of one call it makes. */
  const says = async (from: { link: FakeLink }, call: Partial<ServerToolCall>, sessionId: string) => {
    const effectId = call.effectId ?? `fx-who-${++n}`;
    const had = from.link.sent.length;
    from.link.deliver({ t: "tool.call", call: { chatId: "", toolCallId: "tc", name: "probe_who", params: {}, attended: false, card: null, ...call, effectId }, ctx: { sessionId, cwd: agentDir, leafId: "u1", title: null } });
    return (await until(() => from.link.sent.slice(had).find((f): f is FrameOf<"tool.result"> => f.t === "tool.result" && f.effectId === effectId), `the answer to ${effectId}`)).outcome;
  };
  for (const name of ["probe_who", "@probe_who"]) {
    const honest = await says(a, { chatId: a.path, name, effectId: `fx-a-${name}` }, aSid);
    assert.ok(honest.ok, `${name}: its own call runs`);
    ran.length = 0;
    for (const [what, call, sid] of [
      ["another chat", { chatId: a.path, name }, bSid],
      ["another chat and its session", { chatId: a.path, name }, aSid],
      ["another session", { chatId: b.path, name }, aSid],
    ] as const) {
      const out = await says(b, call, sid);
      assert.ok(!out.ok, `${name}, ${what}: refused`);
      assert.match(out.ok ? "" : out.error.message, /another chat/);
    }
    assert.deepEqual(ran, [], `${name}: nothing ran`);
    // A run is told again to the chat that made it only: another chat that names it gets a run of its own.
    const other = await says(b, { chatId: b.path, name, effectId: `fx-a-${name}` }, bSid);
    assert.deepEqual(ran, [b.path]);
    assert.ok(other.ok && !JSON.stringify(other).includes(a.path), `${name}: another chat's outcome is never handed over`);
  }
});

test("mirrorListedKey: a mirror differing only in its LLM count starts no new listing", async () => {
  const { mirrorListedKey } = await import("./chat-handle-remote");
  const base = { sessionId: "s", busy: false } as any;
  const a = mirrorListedKey({ ...base, llm: { tokens: { end: 1 } } });
  assert.equal(mirrorListedKey({ ...base, llm: { tokens: { end: 2 } } }), a);
  assert.notEqual(mirrorListedKey({ ...base, busy: true, llm: { tokens: { end: 1 } } }), a);
});

test("a first send whose check refuses it never reaches the chat: the pane gets the sentence with its clientId, and the next send is checked again", async () => {
  const link = new FakeLink();
  const path = sessionFile();
  let checks = 0;
  const h = new RemoteChatHandle(path, path, { unit: "u", pid: 1 }, link as never, mirror({ pristine: true, loadout: { off: null, toggleable: true } }), 7, {
    needsBeforeMessage: () => true,
    beforeMessage: async () => {
      if (++checks === 1) throw new Error("Couldn't apply.");
    },
  });
  const heard: Record<string, unknown>[] = [];
  const client = { send: (m: unknown) => void heard.push(m as Record<string, unknown>) };
  h.attach(client as never);
  h.clientMessage(client as never, { type: "prompt", text: "hi", clientId: "c1" } as never);
  await until(() => heard.find((m) => m.type === "error"), "the refusal");
  assert.equal(link.sent.filter((f) => f.t === "client.msg").length, 0);
  assert.deepEqual(heard.find((m) => m.type === "error"), { type: "error", code: "refused", message: "Couldn't apply.", clientId: "c1" });
  h.clientMessage(client as never, { type: "prompt", text: "hi", clientId: "c2" } as never);
  await until(() => link.sent.some((f) => f.t === "client.msg"), "the second send");
  assert.deepEqual([checks, link.sent.filter((f) => f.t === "client.msg").length], [2, 1]);
});

test("a new chat's first send is never refused: it waits for the check before it (its folder's decisions read again), then reaches the chat", async () => {
  const link = new FakeLink();
  const path = sessionFile();
  let release!: () => void;
  const gate = new Promise<void>((go) => (release = go));
  let checked = 0;
  const h = new RemoteChatHandle(path, path, { unit: "u", pid: 1 }, link as never, mirror({ pristine: true, loadout: { off: { v: 1, offContext: [], offSkills: [], asking: true } as never, toggleable: true } }), 7, {
    needsBeforeMessage: () => checked === 0,
    beforeMessage: async () => {
      checked++;
      await gate;
    },
  });
  const heard: Record<string, unknown>[] = [];
  const client = { send: (m: unknown) => void heard.push(m as Record<string, unknown>) };
  h.attach(client as never);
  h.clientMessage(client as never, { type: "prompt", text: "hi", clientId: "c1" } as never);
  await tick(5);
  assert.equal(link.sent.filter((f) => f.t === "client.msg").length, 0, "held while the check runs");
  release();
  await until(() => link.sent.some((f) => f.t === "client.msg"), "the send after the check");
  assert.deepEqual([checked, link.sent.filter((f) => f.t === "client.msg").length], [1, 1]);
  assert.equal(heard.find((m) => m.type === "error"), undefined, "nothing waits for a decision any more");
});

test("a new chat's note that it missed the default rides its profile frames to every pane, until a pick spends it", async () => {
  const { noteDefaultNotApplied } = await import("./default-start-notes");
  const { h, link, path } = handle();
  const seen: unknown[][] = [[], []];
  const panes = seen.map((got) => ({ send: (m: unknown) => got.push(m) }));
  for (const p of panes) h.attach(p as never);
  const ids = link.sent.filter((f): f is FrameOf<"client.attach"> => f.t === "client.attach").map((f) => f.clientId);
  const profile = { type: "profile", profile: null, locked: false, pickable: true, tools: [], removed: [], granted: [] };
  noteDefaultNotApplied(path, { profile: "Reader", reason: "Provider openai is turned off." });
  for (const clientId of ids) link.deliver({ t: "client.send", clientId, json: JSON.stringify(profile) } as never);
  link.deliver({ t: "client.send", clientId: ids[0]!, json: JSON.stringify({ type: "sandbox", on: false }) } as never);
  assert.deepEqual(seen.map((got) => (got[0] as { defaultNotApplied?: unknown }).defaultNotApplied), [{ profile: "Reader", reason: "Provider openai is turned off." }, { profile: "Reader", reason: "Provider openai is turned off." }]);
  assert.deepEqual(seen[0]![1], { type: "sandbox", on: false }, "other frames pass as they are");
  // A pick that took (helpers alone reopen nothing): every pane hears the profile again, with no note.
  assert.equal(noteDefaultNotApplied(path, null), true);
  h.resendProfile();
  assert.deepEqual(seen.map((got) => got.at(-1)), [profile, profile]);
  // A chat with a message spends it.
  noteDefaultNotApplied(path, { profile: "Reader", reason: "x" });
  link.deliver({ t: "client.send", clientId: ids[0]!, json: JSON.stringify({ ...profile, locked: true }) } as never);
  assert.equal((seen[0]!.at(-1) as { defaultNotApplied?: unknown }).defaultNotApplied, undefined);
  assert.equal(noteDefaultNotApplied(path, null), false, "already spent");
});
