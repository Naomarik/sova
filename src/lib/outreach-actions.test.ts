// Run: pnpm test -- src/lib/outreach-actions.test.ts
// Settings → Outreach's own buttons and per-number state, pressed for real through the one DOM-free factory
// (src/lib/outreach-screen.ts) over a stand-in transport: the route, the body, the number named, the blocked
// reconnect's one warning, the exact UNLINK word, Cancel sending nothing, Manage/close clearing the per-number
// visit state, the local draft buttons, the roster's failure line and the shared read's sorted values.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OutreachFile, OutreachInfo, SenderEntry, SenderLinkView, SenderStatus } from "../../shared/outreach";
import type { Transport } from "../../shared/settings-kit";
import { OUTREACH_FORM, OUTREACH_PAUSED_FORM } from "./settings-forms/outreach";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { gatedForms } from "./settings-draft";
import { createOutreachScreen } from "./outreach-screen";
import {
  adding,
  codeEntry as codeEntrySignal,
  confirmBlocked as confirmBlockedSignal,
  linkView as linkViewSignal,
  managed as managedSignal,
  noteOutreachInfo,
  noteOutreachSenders,
  outreachInfo,
  outreachSenders,
  phoneError as phoneErrorSignal,
  unlinked,
  unlinkConfirming as unlinkConfirmingSignal,
  setOutreachInfo,
} from "./outreach";
import { ACCEPT_MODE, labelPart, NEW_NAME, NEW_SOCKET, peerPart, SENDER_PHONE, SENDER_UNLINK_CONFIRM } from "./outreach-parts";

export {};

const OPEN: SenderStatus = { state: "open", me: "…400" };
const LOCAL: SenderEntry = { id: "local", where: "local", label: "This host", status: OPEN, chosen: true };
const OFFICE: SenderEntry = { id: "local:office", where: "local", label: "office", status: { state: "open", me: "…456" }, chosen: false, socket: "/srv/wa/office/sender.sock" };

interface Call {
  path: string;
  method: string;
  body: unknown;
}

interface WorldOpts {
  file?: Partial<OutreachFile>;
  sender?: SenderStatus;
  selected?: string;
  peers?: { nodeId: string; label: string }[];
  unit?: OutreachInfo["unit"];
  senders?: SenderEntry[];
  rosterFails?: string;
  getFails?: string;
  linkAfterStart?: SenderLinkView;
  senderAfterLink?: SenderStatus;
  senderAfterCancel?: SenderStatus;
  senderAfterReconnect?: SenderStatus;
  senderAfterStart?: SenderStatus;
}

/** The route over a stand-in server: records every call and answers as the real one does. */
function world(opts: WorldOpts = {}) {
  const calls: Call[] = [];
  let file: OutreachFile = { version: 1, sender: { local: {} }, acceptFrom: [], paused: false, ...(opts.file ?? {}) };
  let sender: SenderStatus = opts.sender ?? OPEN;
  let selected = opts.selected;
  let link: SenderLinkView = { phase: "idle" };
  const info = (sel = selected): OutreachInfo => ({
    file,
    ...(sel ? { selected: sel } : {}),
    sender,
    protected: [],
    sandboxWarning: null,
    peers: opts.peers ?? [],
    ...(opts.unit ? { unit: opts.unit } : {}),
  });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const url = new URL(path, "http://x");
    const body = req?.body ? (JSON.parse(String(req.body)) as Record<string, unknown>) : undefined;
    calls.push({ path, method, body });
    if (url.pathname === "/api/outreach/senders") {
      if (opts.rosterFails) return Response.json({ error: opts.rosterFails }, { status: 500 });
      return Response.json({ senders: opts.senders ?? [] });
    }
    if (url.pathname === "/api/outreach/sender/link") {
      if (method === "POST") {
        link = opts.linkAfterStart ?? { phase: "waiting", mode: "qr", qr: "2@abcdefghijklmnop" };
        if (opts.senderAfterLink) sender = opts.senderAfterLink;
        return Response.json(link);
      }
      return Response.json(link);
    }
    if (url.pathname === "/api/outreach/sender/link/cancel" && method === "POST") {
      link = { phase: "idle" };
      if (opts.senderAfterCancel) sender = opts.senderAfterCancel;
      return Response.json(link);
    }
    if (url.pathname === "/api/outreach/sender/unlink" && method === "POST") {
      sender = { state: "unpaired" };
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach/sender/reconnect" && method === "POST") {
      sender = opts.senderAfterReconnect ?? OPEN;
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach/sender/pause" && method === "POST") {
      sender = { ...sender, paused: body?.on === true };
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach/sender/start" && method === "POST") {
      sender = opts.senderAfterStart ?? { state: "connecting" };
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach" && method === "PUT") {
      file = { ...file, ...(body ?? {}) };
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach") {
      if (opts.getFails) return Response.json({ error: opts.getFails }, { status: 500 });
      const q = url.searchParams.get("sender");
      if (q) selected = q;
      return Response.json(info(q ?? selected));
    }
    return Response.json({ error: "no route" }, { status: 404 });
  };
  return { t, calls, info, setSender: (s: SenderStatus) => (sender = s), setFile: (f: OutreachFile) => (file = f), setLink: (l: SenderLinkView) => (link = l) };
}

/** Reset the module state and open a screen over the world, forms loaded over the stand-in transport. */
async function opened(opts: WorldOpts = {}, screenOpts: { withPaused?: boolean } = {}) {
  const w = world(opts);
  setOutreachInfo(null);
  noteOutreachSenders({ list: [], loading: false, error: null });
  const staged = createForm(OUTREACH_FORM, w.t, plainCells);
  const paused = createForm(OUTREACH_PAUSED_FORM, w.t, plainCells);
  const sc = createOutreachScreen(screenOpts.withPaused === false ? [staged] : [staged, paused], w.t, plainCells);
  sc.open();
  await Promise.all(screenOpts.withPaused === false ? [staged.load()] : [staged.load(), paused.load()]);
  assert.equal(staged.loadError(), null);
  return { w, staged, paused, sc };
}

type Ask = (q: string, opts: readonly unknown[]) => Promise<boolean>;
const asker = () => {
  const asked: string[] = [];
  const ask: Ask = async (q) => {
    asked.push(q);
    return true;
  };
  return { ask, asked };
};
const press = (a: { press(ask: Ask): Promise<unknown> }, ask: Ask = asker().ask) => a.press(ask);
const partOf = <P,>(form: { part(id: never, spec: never): unknown }, id: string, spec: unknown) => form.part(id as never, spec as never) as unknown as { input(v: string): void; pick(v: unknown): void; text(): string; value(): P };
const pick = (form: { field(id: never): unknown }, id: string, v: unknown) => (form.field(id as never) as { pick(x: unknown): void }).pick(v);

test("Reconnect Now on a blocked sender opens the screen's own warning and sends nothing; Reconnect Anyway sends one request, one question only", async () => {
  const { w, sc } = await opened({ selected: "local", sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true }, senders: [LOCAL] });
  const { ask, asked } = asker();
  const before = w.calls.length;
  const first = await press(sc.actions["outreach.reconnect"]!, ask);
  assert.deepEqual(first, { status: "saved", notes: [] });
  assert.equal(w.calls.length, before, "blocked: Reconnect Now sends nothing");
  assert.equal(confirmBlockedSignal(), true, "the blocked warning is open (the screen's one question)");
  assert.equal(asked.length, 0, "the kit's inline question never asks: no second question");
  const again = await press(sc.actions["outreach.reconnect#anyway"]!, ask);
  assert.deepEqual(again, { status: "saved", notes: [] });
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/reconnect", { sender: "local" }]],
  );
  assert.equal(confirmBlockedSignal(), false);
  assert.equal(asked.length, 0);
  // Cancel declines without a request (the sender blocked again, as a fresh read shows).
  noteOutreachInfo({ ...outreachInfo()!, sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true } });
  await press(sc.actions["outreach.reconnect"]!, ask);
  assert.equal(confirmBlockedSignal(), true);
  const n = w.calls.length;
  await press(sc.actions["outreach.reconnect#cancel"]!, ask);
  assert.equal(confirmBlockedSignal(), false);
  assert.equal(w.calls.length, n, "Cancel sends nothing");
});

test("Reconnect Now on a down sender sends one request naming the managed number", async () => {
  const { w, sc } = await opened({ selected: "local:office", sender: { state: "down", why: "The sender stopped." }, senders: [LOCAL, OFFICE] });
  await press(sc.actions["outreach.reconnect"]!);
  assert.deepEqual(
    w.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/reconnect", { sender: "local:office" }]],
  );
});

test("Pause Sender sends on:true and Resume Sender on:false, both naming the sender", async () => {
  const a = await opened({ selected: "local", sender: { state: "open", paused: false }, senders: [LOCAL] });
  await press(a.sc.actions["outreach.pause-sender"]!);
  assert.deepEqual(a.w.calls.filter((c) => c.method !== "GET").map((c) => [c.path, c.body]), [["/api/outreach/sender/pause", { on: true, sender: "local" }]]);
  const b = await opened({ selected: "local", sender: { state: "open", paused: true }, senders: [LOCAL] });
  await press(b.sc.actions["outreach.pause-sender#resume"]!);
  assert.deepEqual(b.w.calls.filter((c) => c.method !== "GET").map((c) => [c.path, c.body]), [["/api/outreach/sender/pause", { on: false, sender: "local" }]]);
});

test("Start Sender posts start naming the sender; Check Again reads the standing and the roster naming the managed sender", async () => {
  const a = await opened({
    selected: "local",
    sender: { state: "unreachable", why: "no process answers its socket." },
    unit: { name: "sova-whatsapp.service", active: "inactive" },
    senders: [LOCAL],
  });
  await press(a.sc.actions["outreach.start-sender"]!);
  assert.deepEqual(a.w.calls.filter((c) => c.method !== "GET").map((c) => [c.path, c.body]), [["/api/outreach/sender/start", { sender: "local" }]]);
  const b = await opened({ selected: "local:office", sender: OPEN, senders: [LOCAL, OFFICE] });
  const before = b.w.calls.length;
  await press(b.sc.actions["outreach.check"]!);
  assert.deepEqual(
    b.w.calls.slice(before).map((c) => c.path).sort(),
    ["/api/outreach/senders", "/api/outreach?sender=local%3Aoffice"].sort(),
  );
});

test("Check Again shows the roster's failure line again when the senders can't be read", async () => {
  const { sc } = await opened({ selected: "local", sender: OPEN, senders: [LOCAL], rosterFails: "The roster didn't answer." });
  // The open read loaded the roster before this world's failure was switched on; make it fail now.
  const failing = world({ selected: "local", sender: OPEN, senders: [LOCAL], rosterFails: "The roster didn't answer." });
  const sc2 = createOutreachScreen([sc.staged], failing.t, plainCells);
  await press(sc2.actions["outreach.check"]!);
  assert.ok(outreachSenders().error !== null, "the list's line shows again after Check Again failed");
  assert.deepEqual(outreachSenders().list, []);
});

test("Link a Phone posts the link naming the sender and reads the state at once", async () => {
  const { w, sc } = await opened({ selected: "local", sender: { state: "unpaired" }, senders: [LOCAL], senderAfterLink: { state: "linking" } });
  const before = w.calls.length;
  await press(sc.actions["outreach.link-phone"]!);
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [
      ["POST", "/api/outreach/sender/link", { sender: "local" }],
      ["GET", "/api/outreach?sender=local", undefined],
    ],
  );
  assert.equal(linkViewSignal()?.phase, "waiting");
  assert.equal(outreachInfo()?.sender.state, "linking", "the state is read at once after Link a Phone");
});

test("Use a Pairing Code Instead opens the phone box; Get Pairing Code refuses a bad number and sends the valid one naming the sender", async () => {
  const { w, sc } = await opened({ selected: "local", sender: { state: "unpaired" }, senders: [LOCAL], linkAfterStart: { phase: "waiting", mode: "code", code: "12345678", phoneTail: "234" }, senderAfterLink: { state: "linking" } });
  await press(sc.actions["outreach.link-phone#pairing-code"]!);
  assert.equal(codeEntrySignal(), true);
  const phone = partOf(sc.staged, "outreach.sender", SENDER_PHONE);
  phone.input("555");
  const before = w.calls.length;
  const bad = await press(sc.actions["outreach.link-phone#get-code"]!);
  assert.equal((bad as { status: string }).status, "skipped");
  assert.equal(phoneErrorSignal(), "Country code first, digits only: 7 to 15.");
  assert.equal(w.calls.length, before, "an invalid number sends nothing");
  phone.input("15550001234");
  await press(sc.actions["outreach.link-phone#get-code"]!);
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [
      ["POST", "/api/outreach/sender/link", { phone: "15550001234", sender: "local" }],
      ["GET", "/api/outreach?sender=local", undefined],
    ],
  );
  assert.equal(codeEntrySignal(), false);
  assert.equal(phoneErrorSignal(), null);
  assert.equal(linkViewSignal()?.mode, "code");
});

test("Cancel on the phone box returns to the QR options and sends nothing; Cancel ends a running link naming the sender and reads the state at once", async () => {
  const a = await opened({ selected: "local", sender: { state: "unpaired" }, senders: [LOCAL] });
  await press(a.sc.actions["outreach.link-phone#pairing-code"]!);
  const n = a.w.calls.length;
  await press(a.sc.actions["outreach.link-phone#cancel-code"]!);
  assert.equal(codeEntrySignal(), false);
  assert.equal(a.w.calls.length, n, "Cancel on the box sends nothing");
  const b = await opened({ selected: "local", sender: { state: "linking" }, senders: [LOCAL], senderAfterCancel: { state: "unpaired" } });
  b.w.setLink({ phase: "waiting", mode: "qr" });
  const before = b.w.calls.length;
  await press(b.sc.actions["outreach.link-phone#cancel"]!);
  assert.deepEqual(
    b.w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [
      ["POST", "/api/outreach/sender/link/cancel", { sender: "local" }],
      ["GET", "/api/outreach?sender=local", undefined],
    ],
  );
  assert.equal(linkViewSignal(), null);
  assert.equal(outreachInfo()?.sender.state, "unpaired");
});

test("Try Again starts a link on a QR that ended and reopens the phone box on a code that ended, sending nothing for the latter", async () => {
  const a = await opened({ selected: "local", sender: { state: "unpaired" }, senders: [LOCAL] });
  // A link that ended on QR: the screen's view, then Try Again.
  const { setLinkView } = await import("./outreach");
  setLinkView({ phase: "ended", mode: "qr", why: "The QR code expired before the phone scanned it." });
  const before = a.w.calls.length;
  await press(a.sc.actions["outreach.link-phone#try-again"]!);
  assert.deepEqual(a.w.calls.slice(before).map((c) => [c.method, c.path, c.body]), [
    ["POST", "/api/outreach/sender/link", { sender: "local" }],
    ["GET", "/api/outreach?sender=local", undefined],
  ]);
  // A code link that ended: Try Again reopens the number box without a request.
  setLinkView({ phase: "ended", mode: "code" });
  const n = a.w.calls.length;
  await press(a.sc.actions["outreach.link-phone#try-again"]!);
  assert.equal(a.w.calls.length, n);
  assert.equal(codeEntrySignal(), true);
  assert.equal(linkViewSignal(), null);
});

test("Unlink This Number opens today's warning and sends nothing; Cancel sends nothing; Unlink Number needs the exact word UNLINK and names the managed number", async () => {
  const { w, sc, staged } = await opened({ selected: "local:office", sender: OPEN, senders: [LOCAL, OFFICE] });
  const { ask, asked } = asker();
  const before = w.calls.length;
  const openedWarn = await press(sc.actions["outreach.unlink#open"]!, ask);
  assert.deepEqual(openedWarn, { status: "saved", notes: [] });
  assert.equal(unlinkConfirmingSignal(), true);
  assert.equal(w.calls.length, before, "opening the warning sends nothing");
  assert.equal(asked.length, 0, "the kit asks no question of its own: the warning is the one question");
  const word = partOf(staged, "outreach.sender", SENDER_UNLINK_CONFIRM);
  for (const wrong of ["unlink", "Unlink", "UNLINK ", " UNLINK", "UNLIN"]) {
    word.input(wrong);
    assert.notEqual(sc.actions["outreach.unlink"]!.disabled(), null, `"${wrong}" keeps Unlink Number off`);
    const out = await press(sc.actions["outreach.unlink"]!, ask);
    assert.equal((out as { status: string }).status, "skipped");
    assert.equal(w.calls.length, before, `"${wrong}" sends nothing`);
  }
  word.input("UNLINK");
  assert.equal(sc.actions["outreach.unlink"]!.disabled(), null);
  const done = await press(sc.actions["outreach.unlink"]!, ask);
  assert.deepEqual(done, { status: "saved", notes: [] });
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/unlink", { confirm: "UNLINK", sender: "local:office" }]],
  );
  assert.equal(unlinkConfirmingSignal(), false);
  assert.equal(unlinked(), "The number is unlinked.");
  assert.equal(asked.length, 0);
  // Cancel: warning closes, the typed word goes, nothing sent.
  await press(sc.actions["outreach.unlink#open"]!, ask);
  word.input("UNLINK");
  const n = w.calls.length;
  await press(sc.actions["outreach.unlink#cancel"]!, ask);
  assert.equal(unlinkConfirmingSignal(), false);
  assert.equal(word.text(), "");
  assert.equal(w.calls.length, n, "Cancel sends nothing");
});

test("Manage another number clears the unlink warning, typed word, phone box, link view and blocked question; so does closing and reopening the screen", async () => {
  const { staged, sc } = await opened({
    selected: "local",
    sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true },
    senders: [LOCAL, OFFICE],
    peers: [{ nodeId: "nDESK", label: "Desk" }],
  });
  const dirtyState = async () => {
    const { setLinkView, setConfirmBlocked, setCodeEntry, setUnlinkConfirming } = await import("./outreach");
    setUnlinkConfirming(true);
    partOf(staged, "outreach.sender", SENDER_UNLINK_CONFIRM).input("UNLINK");
    await press(sc.actions["outreach.link-phone#pairing-code"]!);
    partOf(staged, "outreach.sender", SENDER_PHONE).input("15550001234");
    setLinkView({ phase: "waiting", mode: "code", code: "12345678" });
    setConfirmBlocked(true);
    setCodeEntry(true);
  };
  const assertClear = (why: string) => {
    assert.equal(unlinkConfirmingSignal(), false, `unlink warning closed: ${why}`);
    assert.equal(partOf(staged, "outreach.sender", SENDER_UNLINK_CONFIRM).text(), "", `typed word cleared: ${why}`);
    assert.equal(codeEntrySignal(), false, `phone form closed: ${why}`);
    assert.equal(partOf(staged, "outreach.sender", SENDER_PHONE).text(), "", `phone box cleared: ${why}`);
    assert.equal(linkViewSignal(), null, `link view cleared: ${why}`);
    assert.equal(confirmBlockedSignal(), false, `blocked question closed: ${why}`);
  };
  await dirtyState();
  await press(sc.manageAction("local:office"));
  assert.equal(managedSignal(), "local:office");
  assert.equal(outreachInfo()?.selected, "local:office");
  assertClear("after Manage another number");
  assert.notEqual(sc.actions["outreach.unlink"]!.disabled(), null, "Unlink Number is off for the new number until its warning is opened");

  await dirtyState();
  sc.close();
  assert.equal(managedSignal(), null, "the managed number is forgotten when the screen closes");
  assertClear("after closing");
  sc.open();
  assert.equal(managedSignal(), null, "a reopened screen starts from the default");
  assertClear("after opening again");
});

test("the local draft buttons: Add a Number, Add Number (both fields valid), Cancel and Remove Number", async () => {
  const { sc, staged } = await opened({ selected: "local", sender: OPEN, senders: [LOCAL] });
  await press(sc.actions["outreach.numbers#add"]!);
  assert.equal(adding(), true);
  const name = partOf(staged, "outreach.numbers", NEW_NAME);
  const socket = partOf(staged, "outreach.numbers", NEW_SOCKET);
  name.input("Sales!");
  socket.input("relative.sock");
  assert.notEqual(sc.actions["outreach.numbers#stage"]!.disabled(), null, "invalid fields keep Add Number off");
  const bad = await press(sc.actions["outreach.numbers#stage"]!);
  assert.equal((bad as { status: string }).status, "skipped");
  assert.deepEqual(staged.field("outreach.numbers" as never).value(), [], "nothing staged while invalid");
  name.input("sales");
  socket.input("/srv/wa/sales.sock");
  assert.equal(sc.actions["outreach.numbers#stage"]!.disabled(), null);
  await press(sc.actions["outreach.numbers#stage"]!);
  assert.equal(adding(), false);
  assert.deepEqual(staged.field("outreach.numbers" as never).value(), [{ id: "sales", socket: "/srv/wa/sales.sock" }]);
  assert.equal(name.text(), "");
  assert.equal(socket.text(), "");
  // Cancel leaves the form and stages nothing.
  await press(sc.actions["outreach.numbers#add"]!);
  name.input("temp");
  socket.input("/srv/wa/temp.sock");
  await press(sc.actions["outreach.numbers#cancel"]!);
  assert.equal(adding(), false);
  assert.deepEqual(staged.field("outreach.numbers" as never).value(), [{ id: "sales", socket: "/srv/wa/sales.sock" }]);
  // Remove Number drops the unsaved number from the draft.
  await press(sc.removeUnsavedAction("local:sales"));
  assert.deepEqual(staged.field("outreach.numbers" as never).value(), []);
});

test("Remove Number on an added number is off while it is the default and stages the removal otherwise", async () => {
  const { sc, staged, w } = await opened({ selected: "local:office", sender: OPEN, senders: [LOCAL, OFFICE], file: { sender: { number: { id: "office" } }, numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] } });
  await press(sc.manageAction("local:office"));
  assert.notEqual(sc.removeStagedAction("local:office").disabled(), null, "the default can't be removed");
  pick(staged, "outreach.sender", { local: {} });
  assert.equal(sc.removeStagedAction("local:office").disabled(), null);
  const before = w.calls.length;
  await press(sc.removeStagedAction("local:office"));
  assert.deepEqual(staged.field("outreach.numbers" as never).value(), []);
  assert.ok(w.calls.length > before, "the screen reads the next number's state after removing the managed one");
});

test("a peer switched off and on again is not an unsaved change: the list compares sorted, as today", async () => {
  const w = world({ file: { acceptFrom: ["nB", "nA"] }, peers: [{ nodeId: "nB", label: "B" }, { nodeId: "nA", label: "A" }] });
  const form = createForm(OUTREACH_FORM, w.t, plainCells);
  await form.load();
  const part = form.part("outreach.accept-from" as never, peerPart("nB", "B") as never) as unknown as { pick(v: boolean): void };
  part.pick(false);
  part.pick(true);
  assert.equal(form.dirty(), false, "back to the same peers (in another order) is no change");
  const first = form.part("outreach.accept-from" as never, peerPart("nA", "A") as never) as unknown as { pick(v: boolean): void };
  first.pick(false);
  first.pick(true);
  assert.equal(form.dirty(), false, "the first peer switched off and on again is no change either");
  const p = form.part("outreach.accept-from" as never, ACCEPT_MODE as never) as unknown as { value(): unknown };
  assert.equal(p.value(), undefined, "some peers check neither named mode");
});

test("a cleared label typed again, and a label saved with spacing, are not changes after the read normalizes them", async () => {
  const w = world({ file: { labels: { local: "", "local:office": " Sales " }, numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] } });
  const form = createForm(OUTREACH_FORM, w.t, plainCells);
  await form.load();
  assert.deepEqual(form.field("outreach.labels" as never).value(), { "local:office": "Sales" }, "labels read trimmed, the empty one dropped");
  const label = form.part("outreach.labels" as never, labelPart("local:office") as never) as unknown as { input(v: string): void };
  label.input("");
  label.input("Sales");
  assert.equal(form.dirty(), false, "cleared and typed again is not a change");
  const fresh = createForm(OUTREACH_FORM, w.t, plainCells);
  await fresh.load();
  const saved = fresh.part("outreach.labels" as never, labelPart("local:office") as never) as unknown as { input(v: string): void };
  saved.input("Sales");
  assert.equal(fresh.dirty(), false, "typing the saved label's own words is not a change");
});

test("the staged form joins the footer and the screen hears its forms' answers", async () => {
  const draft = await import("./outreach-draft");
  assert.ok(gatedForms().some((f) => f.label === "Outreach" && f.kit === true), "the staged Outreach form joins the footer");
  assert.ok(draft.outreachForm, "the app's forms are made");
  const w = world({ selected: "local", sender: OPEN, senders: [LOCAL], file: { sender: { local: { socket: "/srv/wa/sender.sock" } } } });
  setOutreachInfo(null);
  noteOutreachSenders({ list: [], loading: false, error: null });
  const staged = createForm(OUTREACH_FORM, w.t, plainCells);
  const paused = createForm(OUTREACH_PAUSED_FORM, w.t, plainCells);
  createOutreachScreen([staged, paused], w.t, plainCells);
  await Promise.all([staged.load(), paused.load()]);
  assert.deepEqual(outreachInfo()?.file, { version: 1, sender: { local: { socket: "/srv/wa/sender.sock" } }, acceptFrom: [], paused: false }, "the screen knows what the form read");
});
