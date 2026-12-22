// Run: pnpm test -- src/lib/outreach-actions.test.ts
// Settings → Outreach's own buttons and per-number state, pressed for real through the one DOM-free factory
// (src/lib/outreach-screen.ts) over a stand-in transport: the route, the body, the number named, the blocked
// reconnect's one warning, the exact UNLINK word, Cancel sending nothing, Manage/close clearing the per-number
// visit state, the local draft buttons, the roster's failure line and the shared read's sorted values.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OutreachFile, OutreachInfo, SenderEntry, SenderLinkView, SenderStatus } from "../../shared/outreach";
import type { ButtonBinding, ConfirmAnswer, ConfirmOptionAsk, ConfirmQuestion, EditorProps, FormBinding, PartBinding, PartSpec, Transport } from "../../shared/settings-kit";
import { BLOCKED_RECONNECT_QUESTION, UNLINK_QUESTION } from "./outreach";
import { OUTREACH_FORM, OUTREACH_PAUSED_FORM, type OutreachStagedIds } from "./settings-forms/outreach";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { gatedForms } from "./settings-draft";
import { createOutreachScreen, type OutreachActionKey, type OutreachScreen } from "./outreach-screen";
import {
  adding,
  codeEntry as codeEntrySignal,
  linkView as linkViewSignal,
  managed as managedSignal,
  noteOutreachInfo,
  noteOutreachSenders,
  outreachInfo,
  outreachSenders,
  phoneError as phoneErrorSignal,
  unlinked,
  setOutreachInfo,
} from "./outreach";
import { ACCEPT_MODE, labelPart, NEW_NAME, NEW_SOCKET, peerPart, SENDER_PHONE } from "./outreach-parts";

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
  pauseFails?: string;
  linkFails?: string;
  unlinkFails?: string;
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
        if (opts.linkFails) return Response.json({ error: opts.linkFails }, { status: 500 });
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
      if (opts.unlinkFails) return Response.json({ error: opts.unlinkFails }, { status: 500 });
      sender = { state: "unpaired" };
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach/sender/reconnect" && method === "POST") {
      sender = opts.senderAfterReconnect ?? OPEN;
      return Response.json(info());
    }
    if (url.pathname === "/api/outreach/sender/pause" && method === "POST") {
      if (opts.pauseFails) return Response.json({ error: opts.pauseFails }, { status: 500 });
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

type Ask = (q: ConfirmQuestion, opts: readonly ConfirmOptionAsk[]) => Promise<ConfirmAnswer>;
const qtext = (q: ConfirmQuestion): string => (typeof q === "string" ? q : q.join("\n"));
const asker = () => {
  const asked: string[] = [];
  const ask: Ask = async (q) => {
    asked.push(qtext(q));
    return true;
  };
  return { ask, asked };
};
const press = (a: ButtonBinding, ask: Ask = asker().ask) => a.press(ask);
const partOf = <P,>(form: FormBinding<OutreachStagedIds>, id: OutreachStagedIds, spec: PartSpec<unknown, P>): PartBinding<P> => form.part(id, spec);
const pick = (form: FormBinding<OutreachStagedIds>, id: OutreachStagedIds, v: unknown) => form.field(id).pick(v);

test("Reconnect Now on a blocked sender asks once in today's fixed lines: Cancel sends nothing; Reconnect Anyway sends one request; other states ask nothing", async () => {
  const { w, sc } = await opened({ selected: "local", sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true }, senders: [LOCAL] });
  const reconnect = sc.actions["outreach.reconnect"]!;
  const lines = `${BLOCKED_RECONNECT_QUESTION.title}\n${BLOCKED_RECONNECT_QUESTION.body}`;
  const asked: string[] = [];
  const question = async (q: ConfirmQuestion) => (asked.push(qtext(q)), false);
  const before = w.calls.length;
  // Declined: the confirm asked once with the title and body lines and nothing was sent.
  const declined = await press(reconnect, question);
  assert.deepEqual(declined, { status: "skipped", why: "clean" });
  assert.deepEqual(asked, [lines], "asked once, with today's title line and body");
  assert.equal(w.calls.length, before, "Cancel sends nothing");
  assert.equal(reconnect.asking(), null, "the confirm closes");
  // Accepted: Reconnect Anyway sends the one request naming the sender.
  asked.length = 0;
  const accepted = await press(reconnect, async (q) => (asked.push(qtext(q)), true));
  assert.deepEqual(accepted, { status: "saved", notes: [] });
  assert.deepEqual(asked, [lines], "one question, in the same lines");
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/reconnect", { sender: "local" }]],
  );
  // A down sender asks nothing and sends at once.
  const b = await opened({ selected: "local:office", sender: { state: "down", why: "The sender stopped." }, senders: [LOCAL, OFFICE] });
  const downAsked: string[] = [];
  const out = await press(b.sc.actions["outreach.reconnect"]!, async (q) => (downAsked.push(qtext(q)), false));
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.equal(downAsked.length, 0, "a down sender asks nothing");
  assert.deepEqual(
    b.w.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/reconnect", { sender: "local:office" }]],
  );
});

test("the part buttons are declared parts of their actions: today's labels and marks", async () => {
  const { sc } = await opened();
  const expected: readonly (readonly [OutreachActionKey, string])[] = [
    ["outreach.pause-sender#resume", "Resume Sender"],
    ["outreach.link-phone#pairing-code", "Use a Pairing Code Instead"],
    ["outreach.link-phone#get-code", "Get Pairing Code"],
    ["outreach.link-phone#cancel", "Cancel"],
    ["outreach.link-phone#try-again", "Try Again"],
  ];
  for (const [id, label] of expected) {
    const b = sc.actions[id]!;
    assert.equal(b.decl.id, id, `binding id ${id}`);
    assert.equal(b.decl.label, label, `${id} has today's label`);
    const of = (b.decl as { of?: { id?: string } }).of;
    assert.equal(of?.id, id.slice(0, id.indexOf("#")), `${id} is declared on its action`);
  }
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
  await a.sc.cancelCodeButton.press();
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

test("Unlink This Number opens Kit's confirm with today's question and typed-word gate; Unlink Number needs the exact word UNLINK and names the managed number; Cancel sends nothing", async () => {
  const { w, sc } = await opened({ selected: "local:office", sender: OPEN, senders: [LOCAL, OFFICE] });
  const unlink = sc.actions["outreach.unlink"]!;
  const before = w.calls.length;
  // Opening with a held ask: the confirm asks today's question and carries Kit's typed-word gate.
  let release!: (a: ConfirmAnswer) => void;
  let seenGate: unknown;
  let seenQ: ConfirmQuestion = "";
  const first = unlink.press((q, _opts, gate) => ((seenQ = q), (seenGate = gate), new Promise<ConfirmAnswer>((r) => (release = r))));
  assert.ok(unlink.asking() !== null, "the warning is open");
  assert.equal(qtext(seenQ), `${UNLINK_QUESTION.title} ${UNLINK_QUESTION.body}`, "today's question once");
  assert.deepEqual(seenGate, { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" });
  assert.equal(w.calls.length, before, "opening the warning sends nothing");
  release(false);
  assert.deepEqual(await first, { status: "skipped", why: "clean" });
  assert.equal(unlink.asking(), null, "Cancel closes the warning");
  assert.equal(unlink.typed(), "", "Cancel clears the typed word");
  assert.equal(w.calls.length, before, "Cancel sends nothing");
  // Any other text than exact UNLINK (case-sensitive, untrimmed) runs nothing.
  for (const wrong of ["unlink", "Unlink", "UNLINK ", " UNLINK", "UNLIN", ""]) {
    const out = await press(unlink, async () => ({ yes: true, options: {}, typed: wrong }));
    assert.deepEqual(out, { status: "skipped", why: "invalid" }, `"${wrong}" doesn't run`);
    assert.equal(w.calls.length, before, `"${wrong}" sends nothing`);
    assert.equal(unlink.typed(), "", "the typed word clears after each answer");
  }
  // The exact word runs once and is sent as the action's confirm field, naming the managed number.
  let typedAtOpen = "unset";
  const done = await unlink.press(async () => {
    typedAtOpen = unlink.typed();
    unlink.input("UNLINK");
    return { yes: true, options: {}, typed: unlink.typed() };
  });
  assert.equal(typedAtOpen, "", "the gate's box starts empty on open");
  assert.deepEqual(done, { status: "saved", notes: [] });
  assert.deepEqual(
    w.calls.slice(before).map((c) => [c.method, c.path, c.body]),
    [["POST", "/api/outreach/sender/unlink", { confirm: "UNLINK", sender: "local:office" }]],
  );
  assert.equal(unlink.asking(), null);
  assert.equal(unlink.typed(), "");
  assert.equal(unlinked(), "The number is unlinked.");
});

test("Manage another number clears the open unlink confirm and its typed word, the phone box, the link view and the blocked question; so does closing and reopening the screen", async () => {
  const { staged, sc } = await opened({
    selected: "local",
    sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true },
    senders: [LOCAL, OFFICE],
    peers: [{ nodeId: "nDESK", label: "Desk" }],
  });
  const unlink = sc.actions["outreach.unlink"]!;
  const reconnect = sc.actions["outreach.reconnect"]!;
  const dirtyState = async () => {
    const { setLinkView, setCodeEntry } = await import("./outreach");
    void unlink.press(() => new Promise<ConfirmAnswer>(() => {}));
    unlink.input("UNLINK");
    void reconnect.press(() => new Promise<ConfirmAnswer>(() => {}));
    await press(sc.actions["outreach.link-phone#pairing-code"]!);
    partOf(staged, "outreach.sender", SENDER_PHONE).input("15550001234");
    setLinkView({ phase: "waiting", mode: "code", code: "12345678" });
    setCodeEntry(true);
  };
  const assertClear = (why: string) => {
    assert.equal(unlink.asking(), null, `unlink warning closed: ${why}`);
    assert.equal(unlink.typed(), "", `typed word cleared: ${why}`);
    assert.equal(codeEntrySignal(), false, `phone form closed: ${why}`);
    assert.equal(partOf(staged, "outreach.sender", SENDER_PHONE).text(), "", `phone box cleared: ${why}`);
    assert.equal(linkViewSignal(), null, `link view cleared: ${why}`);
    assert.equal(reconnect.asking(), null, `blocked question closed: ${why}`);
  };
  await dirtyState();
  await sc.manageButton("local:office").press();
  assert.equal(managedSignal(), "local:office");
  assert.equal(outreachInfo()?.selected, "local:office");
  assertClear("after Manage another number");
  assert.equal(unlink.asking(), null, "the unlink confirm is closed for the new number");

  await dirtyState();
  sc.close();
  assert.equal(managedSignal(), null, "the managed number is forgotten when the screen closes");
  assertClear("after closing");
  sc.open();
  assert.equal(managedSignal(), null, "a reopened screen starts from the default");
  assertClear("after opening again");
});

type SendersIds = "outreach.sender" | "outreach.numbers" | "outreach.labels";
/** The Sender numbers editor as the component draws it, over a stand-in server. */
async function renderSenders(opts: WorldOpts) {
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const { renderToString } = await import("solid-js/web");
  const mod = (await importSsr(new URL("../components/OutreachSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
    screenOver: (forms: readonly FormBinding<any>[], t?: Transport) => { editors: { senders: (p: EditorProps<SendersIds>) => unknown }; source: OutreachScreen };
  };
  const w = world(opts);
  const staged = createForm(OUTREACH_FORM, w.t, plainCells);
  const paused = createForm(OUTREACH_PAUSED_FORM, w.t, plainCells);
  const screen = mod.screenOver([staged, paused], w.t);
  await Promise.all([staged.load(), paused.load()]);
  await screen.source.readSenders();
  const props: EditorProps<SendersIds> = {
    fields: { "outreach.sender": staged.field("outreach.sender"), "outreach.numbers": staged.field("outreach.numbers"), "outreach.labels": staged.field("outreach.labels") },
    part: (id, spec) => staged.part(id, spec),
  };
  const html = () =>
    renderToString(() => screen.editors.senders(props) as never)
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  return { w, staged, sc: screen.source, html };
}
const OFFICE_FILE: Partial<OutreachFile> = { numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] };

test("opening another sender's row reads it and never changes the default or the draft", async () => {
  const c = await renderSenders({ file: OFFICE_FILE, selected: "local", senders: [LOCAL, OFFICE] });
  const rows = () => [...c.html().matchAll(/<button type="button"[^>]*data-local="Open Row"[^>]*>([^<]*)</g)].map((m) => [m[1], /aria-expanded="true"/.test(m[0]), /disabled/.test(m[0])]);
  assert.deepEqual(rows(), [["This host", true, false], ["office", false, false]], "each row is a plain button, so Enter and Space open it");
  const before = c.w.calls.length;
  await c.sc.manageButton("local:office").press();
  assert.deepEqual(rows(), [["This host", false, false], ["office", true, false]], "one is open at a time");
  assert.deepEqual(c.staged.field("outreach.sender").value(), { local: {} });
  assert.equal(c.staged.dirty(), false);
  assert.ok(c.w.calls.slice(before).every((x) => x.method === "GET"), "it only reads");
  assert.match(c.html(), /<option value="local"[^>]* selected/);
});

test("the list can't be read: the default still shows, and a saved number doesn't say it is added when you save", async () => {
  const c = await renderSenders({
    file: { ...OFFICE_FILE, sender: { via: { nodeId: "nDESK" } } },
    selected: "peer:nDESK",
    peers: [{ nodeId: "nDESK", label: "Desk" }],
    rosterFails: "no answer",
  });
  const out = c.html();
  assert.match(out, /The list of senders can't be read\. Check Again to retry\./);
  assert.match(out, /<option value="peer:nDESK"[^>]* selected[^>]*>Desk</, "never Off in its place");
  assert.match(out, /data-local="Open Row"[^>]*>office</, "the saved number keeps its row");
  assert.doesNotMatch(out, /Added when you save|Remove Number|No sender answers/);
  // One added here and not saved yet does say it.
  c.staged.field("outreach.numbers").pick([...OFFICE_FILE.numbers!, { id: "sales", socket: "/srv/wa/sales/sender.sock" }]);
  assert.equal((c.html().match(/Added when you save/g) ?? []).length, 1);
});

test("a failed action's error clears when another sender's row opens: control, link and unlink alike", async () => {
  // Pause Sender fails: the reason shows on the card and #control-failed marks it; Manage office clears both.
  const c = await renderSenders({ file: OFFICE_FILE, selected: "local", sender: OPEN, senders: [LOCAL, OFFICE], pauseFails: "The sender didn't answer.", unlinkFails: "The sender didn't answer." });
  await press(c.sc.actions["outreach.pause-sender"]!);
  assert.equal(c.sc.actions["outreach.pause-sender"]!.error()?.message, "The sender didn't answer.");
  assert.ok(c.sc.senderActionErrors());
  const controlFailed = c.html();
  assert.match(controlFailed, /data-item="outreach\.sender#control-failed"/, "the card is marked control-failed while the error stands");
  assert.ok(controlFailed.includes("The sender didn't answer."), "the sentence shows on the card");
  await c.sc.manageButton("local:office").press();
  assert.equal(c.sc.actions["outreach.pause-sender"]!.error(), null, "the pause error clears on Manage");
  assert.equal(c.sc.senderActionErrors(), false);
  const cleared = c.html();
  assert.doesNotMatch(cleared, /data-item="outreach\.sender#control-failed"/, "the #control-failed mark is gone");
  assert.ok(!cleared.includes("The sender didn't answer."), "the old sentence is gone from the new number's card");
  // Unlink fails: its sentence and the link-failed mark clear on Manage too.
  const unlink = c.sc.actions["outreach.unlink"]!;
  await unlink.press(async () => ({ yes: true, options: {}, typed: "UNLINK" }));
  assert.equal(unlink.error()?.message, "The sender didn't answer.");
  assert.ok(c.sc.linkActionErrors());
  const unlinkFailed = c.html();
  assert.match(unlinkFailed, /data-item="outreach\.link-phone#failed"/);
  assert.ok(unlinkFailed.includes("The sender didn't answer."));
  await c.sc.manageButton("local").press();
  assert.equal(unlink.error(), null, "the unlink error clears on Manage");
  assert.equal(c.sc.linkActionErrors(), false);
  const unlinkCleared = c.html();
  assert.doesNotMatch(unlinkCleared, /data-item="outreach\.link-phone#failed"/);
  assert.ok(!unlinkCleared.includes("The sender didn't answer."));
  // A failed Link a Phone clears on Manage as well (the link action's own error).
  const l = await renderSenders({ file: OFFICE_FILE, selected: "local", sender: { state: "unpaired" }, senders: [LOCAL, OFFICE], linkFails: "The sender didn't answer." });
  await press(l.sc.actions["outreach.link-phone"]!);
  assert.equal(l.sc.actions["outreach.link-phone"]!.error()?.message, "The sender didn't answer.");
  assert.ok(l.sc.linkActionErrors());
  const linkFailed = l.html();
  assert.match(linkFailed, /data-item="outreach\.link-phone#failed"/);
  assert.ok(linkFailed.includes("The sender didn't answer."));
  await l.sc.manageButton("local:office").press();
  assert.equal(l.sc.actions["outreach.link-phone"]!.error(), null, "the link error clears on Manage");
  assert.equal(l.sc.linkActionErrors(), false);
  const linkCleared = l.html();
  assert.doesNotMatch(linkCleared, /data-item="outreach\.link-phone#failed"/);
  assert.ok(!linkCleared.includes("The sender didn't answer."));
});

test("the local draft buttons: Add a Number, Add Number (both fields valid), Cancel and Remove Number", async () => {
  const { sc, staged } = await opened({ selected: "local", sender: OPEN, senders: [LOCAL] });
  await sc.addOpenButton.press();
  assert.equal(adding(), true);
  const name = partOf(staged, "outreach.numbers", NEW_NAME);
  const socket = partOf(staged, "outreach.numbers", NEW_SOCKET);
  name.input("Sales!");
  socket.input("relative.sock");
  assert.notEqual(sc.stageAddButton.disabled(), null, "invalid fields keep Add Number off");
  await sc.stageAddButton.press();
  assert.deepEqual(staged.field("outreach.numbers").value(), [], "nothing staged while invalid");
  name.input("sales");
  socket.input("/srv/wa/sales.sock");
  assert.equal(sc.stageAddButton.disabled(), null);
  await sc.stageAddButton.press();
  assert.equal(adding(), false);
  assert.deepEqual(staged.field("outreach.numbers").value(), [{ id: "sales", socket: "/srv/wa/sales.sock" }]);
  assert.equal(name.text(), "");
  assert.equal(socket.text(), "");
  // Cancel leaves the form and stages nothing.
  await sc.addOpenButton.press();
  name.input("temp");
  socket.input("/srv/wa/temp.sock");
  await sc.cancelAddButton.press();
  assert.equal(adding(), false);
  assert.deepEqual(staged.field("outreach.numbers").value(), [{ id: "sales", socket: "/srv/wa/sales.sock" }]);
  // Remove Number drops the unsaved number from the draft.
  await sc.removeUnsavedButton("local:sales").press();
  assert.deepEqual(staged.field("outreach.numbers").value(), []);
});

test("Remove Number on an added number is off while it is the default and stages the removal otherwise", async () => {
  const { sc, staged, w } = await opened({ selected: "local:office", sender: OPEN, senders: [LOCAL, OFFICE], file: { sender: { number: { id: "office" } }, numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] } });
  await sc.manageButton("local:office").press();
  assert.notEqual(sc.removeStagedButton("local:office").disabled(), null, "the default can't be removed");
  pick(staged, "outreach.sender", { local: {} });
  assert.equal(sc.removeStagedButton("local:office").disabled(), null);
  const before = w.calls.length;
  await sc.removeStagedButton("local:office").press();
  assert.deepEqual(staged.field("outreach.numbers").value(), []);
  assert.ok(w.calls.length > before, "the screen reads the next number's state after removing the managed one");
});

test("a peer switched off and on again is not an unsaved change: the list compares sorted, as today", async () => {
  const w = world({ file: { acceptFrom: ["nB", "nA"] }, peers: [{ nodeId: "nB", label: "B" }, { nodeId: "nA", label: "A" }] });
  const form = createForm(OUTREACH_FORM, w.t, plainCells);
  await form.load();
  const part = form.part("outreach.accept-from", peerPart("nB", "B"));
  part.pick(false);
  part.pick(true);
  assert.equal(form.dirty(), false, "back to the same peers (in another order) is no change");
  const first = form.part("outreach.accept-from", peerPart("nA", "A"));
  first.pick(false);
  first.pick(true);
  assert.equal(form.dirty(), false, "the first peer switched off and on again is no change either");
  const p = form.part("outreach.accept-from", ACCEPT_MODE);
  assert.equal(p.value(), "some", "some peers is These peers");
});

test("a cleared label typed again, and a label saved with spacing, are not changes after the read normalizes them", async () => {
  const w = world({ file: { labels: { local: "", "local:office": " Sales " }, numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] } });
  const form = createForm(OUTREACH_FORM, w.t, plainCells);
  await form.load();
  assert.deepEqual(form.field("outreach.labels").value(), { "local:office": "Sales" }, "labels read trimmed, the empty one dropped");
  const label = form.part("outreach.labels", labelPart("local:office"));
  label.input("");
  label.input("Sales");
  assert.equal(form.dirty(), false, "cleared and typed again is not a change");
  const fresh = createForm(OUTREACH_FORM, w.t, plainCells);
  await fresh.load();
  const saved = fresh.part("outreach.labels", labelPart("local:office"));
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
