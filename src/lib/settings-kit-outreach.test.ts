// Run: pnpm test -- src/lib/settings-kit-outreach.test.ts
// R6: first run in a fresh checkout compiles the screen's TSX for Solid's SSR build (0.6-0.9 s, the shared PageView
// graph, cached by content hash in .cache/settings-kit-ssr); later runs reuse it. The rest is in-memory forms.
// Settings → Outreach on the Settings kit: its two forms (src/lib/settings-forms/outreach.ts) driven through
// createForm over a fake /api/outreach server, the composites' parts (src/lib/outreach-parts.ts), the page's words,
// and the screen's own named states (src/lib/settings-kit-r1-outreach.test.helper.tsx) for the behaviour the generated R2
// suite (settings-r2-outreach: the paused switch) cannot cover.
import assert from "node:assert/strict";
import { test } from "node:test";
import { stampTime } from "./format";
import type { OutreachFile, OutreachInfo, OutreachPatch, SenderStatus } from "../../shared/outreach";
import type { FieldBinding, Transport } from "../../shared/settings-kit";
import { ACCEPT_MODE, labelPart, NEW_NAME, NEW_SOCKET, peerPart, SENDER_PHONE, SENDER_SOCKET } from "./outreach-parts";
import { newNumberProblem, senderActions, senderFactLines, senderStatePart, senderWords, setAcceptBefore, setAcceptHeld } from "./outreach";
import { acceptIsHeld, acceptModeOf, acceptPeerOf } from "./outreach-screen";
import { OUTREACH_FORM, OUTREACH_PAUSED_FORM, outreachProblem, outreachValuesOf } from "./settings-forms/outreach";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { elementsOf, formsOver, loadR1Screen, textOf } from "./settings-kit/r1.test.helper";
import { FORMS } from "./settings-forms/index";
import { PAGE } from "./settings-pages/outreach";
import "./settings-kit/all-declarations.test.helper";

const screen = await loadR1Screen("outreach", {
  component: new URL("./settings-kit-r1-outreach.test.helper.tsx", import.meta.url),
  words: "OUTREACH_WORDS",
  views: "OUTREACH_VIEWS",
  editors: "OUTREACH_EDITORS",
  actions: "OUTREACH_ACTIONS",
  states: "OUTREACH_STATES",
});

const ST: SenderStatus = { state: "open", me: "…400" };
const FILE: OutreachFile = { version: 1, sender: { local: {} }, acceptFrom: [], paused: false };

type Fail = { status: number; error: string };
/** The one route (/api/outreach), as the server answers it: GET info, PUT a patch and answer info. */
function server(init: { file?: Partial<OutreachFile>; info?: Partial<OutreachInfo>; fail?: Fail | null } = {}) {
  const s = {
    file: { ...FILE, ...(init.file ?? {}) } as OutreachFile,
    info: init.info ?? {},
    puts: [] as string[],
    fail: init.fail ?? null,
  };
  const answer = (): OutreachInfo => ({
    file: s.file,
    sender: ST,
    protected: [],
    sandboxWarning: null,
    peers: [],
    ...s.info,
  });
  const t: Transport = async (path, req) => {
    if (!path.startsWith("/api/outreach")) return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as OutreachPatch & { paused?: boolean };
      s.puts.push(JSON.stringify(body));
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (body.paused !== undefined) s.file = { ...s.file, paused: body.paused };
      else {
        s.file = {
          ...s.file,
          ...(body.sender !== undefined ? { sender: body.sender } : {}),
          ...(body.acceptFrom !== undefined ? { acceptFrom: body.acceptFrom } : {}),
          ...(body.numbers !== undefined ? { numbers: body.numbers } : {}),
          ...(body.labels !== undefined ? { labels: body.labels } : {}),
        };
      }
    }
    return Response.json(answer());
  };
  return { s, t };
}

async function loaded(file?: Partial<OutreachFile>, info?: Partial<OutreachInfo>) {
  const { s, t } = server({ file, info });
  const form = createForm(OUTREACH_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return { s, t, form };
}

const pick = (form: any, id: string, v: unknown) => (form.field(id) as { pick(x: unknown): void }).pick(v);
const part = (form: any, id: string, spec: unknown) => form.part(id, spec);
/** The button a mark names: Kit 125 puts an action's mark on its ButtonRow root around opener and confirm; an opener part is on the button itself. */
const buttonOf = (out: string, mark: string): string => {
  const el = elementsOf(out, mark)[0] ?? "";
  return /^<button\b/.test(el) ? el : /<button\b[^>]*>/.exec(el)?.[0] ?? "";
};
/** Every button inside the elements a mark names (a ButtonRow root or a local button's wrapper span). */
const buttonsOf = (out: string, mark: string): string[] => elementsOf(out, mark).map((el) => (/^<button\b/.test(el) ? el : /<button\b[^>]*>/.exec(el)?.[0] ?? ""));

test("the staged form reads the file and saves sender, acceptFrom, numbers and labels whole; labels trimmed, empty dropped", async () => {
  const { s, form } = await loaded({ sender: { local: {} }, numbers: [{ id: "office", socket: "/srv/wa/office.sock" }], labels: { local: " Front desk " }, acceptFrom: ["nDESK"] });
  assert.deepEqual(outreachValuesOf(s.file), {
    "outreach.sender": { local: {} },
    "outreach.numbers": [{ id: "office", socket: "/srv/wa/office.sock" }],
    "outreach.labels": { local: "Front desk" },
    "outreach.accept-from": ["nDESK"],
  });
  part(form, "outreach.labels", labelPart("local")).input("Lobby");
  part(form, "outreach.sender", SENDER_SOCKET).input("/srv/wa/sender.sock");
  pick(form, "outreach.accept-from", "all");
  assert.ok(form.dirty());
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(JSON.parse(s.puts[0]!), {
    sender: { local: { socket: "/srv/wa/sender.sock" } },
    acceptFrom: "all",
    numbers: [{ id: "office", socket: "/srv/wa/office.sock" }],
    labels: { local: "Lobby" },
  });
  assert.ok(!form.dirty());
  assert.equal((form.field("outreach.labels").value() as Record<string, string>).local, "Lobby");
});

test("each staged composite with nothing stored reads its default (off, empty list, empty map, no other host)", async () => {
  const { form } = await loaded({ sender: "off" });
  assert.equal(form.field("outreach.sender").value(), "off");
  assert.deepEqual(form.field("outreach.numbers").value(), []);
  assert.deepEqual(form.field("outreach.labels").value(), {});
  assert.deepEqual(form.field("outreach.accept-from").value(), []);
  assert.equal(form.problem(), null);
  assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
});

test("a refused save keeps the edits in the server's words and the saved values", async () => {
  const { s, form } = await loaded();
  s.fail = { status: 400, error: "sender.local.socket must be an absolute path" };
  part(form, "outreach.sender", SENDER_SOCKET).input("/srv/wa/sender.sock");
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(form.error()?.message, s.fail.error);
  assert.ok(form.dirty(), "the edit waits");
  s.puts.length = 0;
  s.fail = null;
  await form.save();
  assert.equal(s.file.sender && typeof s.file.sender === "object" && "local" in s.file.sender ? s.file.sender.local.socket : null, "/srv/wa/sender.sock");
});

test("the problems are today's sentences, the same the server's strict parse refuses in", () => {
  const base = outreachValuesOf(FILE);
  assert.equal(outreachProblem(base), null);
  assert.equal(outreachProblem({ ...base, "outreach.sender": { local: { socket: "relative.sock" } } }), "The socket path must be absolute.");
  assert.equal(outreachProblem({ ...base, "outreach.numbers": [{ id: "Sales!", socket: "/srv/a.sock" }] }), "A number's name is lowercase letters, digits and dashes, at most 32.");
  assert.equal(outreachProblem({ ...base, "outreach.numbers": [{ id: "office", socket: "relative.sock" }] }), "office: the socket path must be absolute.");
  assert.equal(
    outreachProblem({ ...base, "outreach.numbers": [{ id: "sales", socket: "/srv/a.sock" }, { id: "sales", socket: "/srv/b.sock" }] }),
    "Two numbers have the same name.",
  );
  assert.equal(
    outreachProblem({ ...base, "outreach.numbers": [{ id: "a", socket: "/srv/a.sock" }, { id: "b", socket: "/srv/a.sock" }] }),
    "Two numbers use the same socket.",
  );
  assert.equal(outreachProblem({ ...base, "outreach.sender": { number: { id: "sales" } } }), "The default number was removed: pick another default.");
  assert.equal(outreachProblem({ ...base, "outreach.labels": { local: "Call 5550001234" } }), "A label can't hold a phone number: use a name, like Office.");
  assert.equal(outreachProblem({ ...base, "outreach.labels": { local: "x".repeat(25) } }), "Label can be at most 24 characters.");
});

test("the sender's socket part keeps what is typed, carries the shared rule's words, blocks Save, and saves absolute", async () => {
  const { s, form } = await loaded({ sender: { local: {} } });
  const socket = part(form, "outreach.sender", SENDER_SOCKET);
  socket.input("relative.sock");
  assert.equal(socket.text(), "relative.sock", "kept exactly as typed");
  assert.equal(socket.problem(), "The socket path must be absolute.");
  assert.equal(form.problem(), "Outreach: The socket path must be absolute.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.deepEqual(s.puts, []);
  form.discard();
  assert.equal(socket.problem(), null);
  socket.input("/srv/wa/sender.sock");
  assert.equal(form.problem(), null);
  await form.save();
  assert.deepEqual(s.file.sender, { local: { socket: "/srv/wa/sender.sock" } });
});

test("a label part trims its value, an empty label drops it, and a phone number or over-long label is refused", async () => {
  const { s, form } = await loaded({ labels: {} });
  const label = part(form, "outreach.labels", labelPart("local"));
  label.input(" Office ");
  assert.equal(label.value(), "Office");
  assert.equal((form.field("outreach.labels").value() as Record<string, string>).local, "Office");
  label.input("+971 50 123 4567");
  assert.equal(label.problem(), "A label can't hold a phone number: use a name, like Office.");
  assert.equal(form.problem(), "Outreach: A label can't hold a phone number: use a name, like Office.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  label.input("Office");
  await form.save();
  assert.deepEqual(s.file.labels, { local: "Office" });
  label.input("");
  assert.equal(label.problem(), null);
  assert.deepEqual(form.field("outreach.labels").value(), {});
});

test("accept-from: No other host empties the list, All peers holds all, a peer's switch adds and removes it", async () => {
  const { s, form } = await loaded({ sender: { local: {} }, acceptFrom: ["nDESK"] });
  const mode = part(form, "outreach.accept-from", ACCEPT_MODE);
  const desk = part(form, "outreach.accept-from", peerPart("nDESK", "Desk"));
  const other = part(form, "outreach.accept-from", peerPart("nOTHER", "Other"));
  assert.equal(mode.value(), "some", "a saved list of some peers is These peers");
  mode.pick("some");
  assert.deepEqual(form.field("outreach.accept-from").value(), ["nDESK"], "picking it again changes nothing");
  assert.equal(desk.value(), true);
  assert.equal(other.value(), false);
  other.pick(true);
  assert.deepEqual(form.field("outreach.accept-from").value(), ["nDESK", "nOTHER"]);
  mode.pick("all");
  assert.equal(form.field("outreach.accept-from").value(), "all");
  assert.equal(desk.value(), false, "All peers: the individual switches are unchecked");
  mode.pick("none");
  assert.deepEqual(form.field("outreach.accept-from").value(), []);
  mode.pick("all");
  await form.save();
  assert.equal(s.file.acceptFrom, "all");
});

test("local fields never dirty the staged form or block Save Changes", async () => {
  const { form } = await loaded();
  part(form, "outreach.numbers", NEW_NAME).input("Sales!");
  part(form, "outreach.numbers", NEW_SOCKET).input("not/absolute");
  part(form, "outreach.sender", SENDER_PHONE).input("12");
  assert.equal(form.dirty(), false);
  assert.equal(form.problem(), null);
  assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
});

test("the add number's check takes lowercase names up to 32, never starting with a dash, and an absolute socket", () => {
  assert.equal(newNumberProblem("sales", "/srv/wa/sales.sock"), null);
  assert.equal(newNumberProblem(`a${"-".repeat(31)}`, "/srv/wa/a.sock"), null);
  assert.match(newNumberProblem("Sales", "/srv/wa/s.sock") ?? "", /lowercase letters, digits and dashes, at most 32/);
  assert.match(newNumberProblem("-x", "/srv/wa/s.sock") ?? "", /lowercase letters/);
  assert.match(newNumberProblem(`a${"b".repeat(32)}`, "/srv/wa/s.sock") ?? "", /at most 32/);
  assert.match(newNumberProblem("sales", "relative.sock") ?? "", /absolute/);
});

test("pause all sending is its own immediate form: it writes only paused, and a refusal says so on the field", async () => {
  const { s, t } = server();
  const form = createForm(OUTREACH_PAUSED_FORM, t, plainCells);
  await form.load();
  form.field("outreach.paused").pick(true);
  assert.ok(form.field("outreach.paused").atOnce()?.state === "saving" || form.saving());
  await form.save();
  assert.deepEqual(s.puts, ['{"paused":true}']);
  assert.equal(s.file.paused, true);
  assert.ok(!form.dirty());
  s.fail = { status: 400, error: "paused must be true or false" };
  form.field("outreach.paused").pick(false);
  await form.save();
  assert.equal(form.error()?.message, s.fail.error);
  assert.equal(form.field("outreach.paused").atOnce()?.state, "failed");
  assert.equal(form.field("outreach.paused").value(), true, "back to the saved value");
});

test("the screen's failures say today's words, never the kit's", () => {
  const words: Record<string, unknown> = Object.fromEntries(Object.entries(screen.words));
  assert.equal(words.readFailed, "Outreach settings can't be read.");
  assert.equal(words.readFailedPage, "Outreach settings can't be read.");
  assert.equal(words.saveFailed, "Outreach wasn't saved:");
  assert.equal(words.readUnchanged, "Nothing was changed.");
  assert.equal(words.saveUnchanged, "Nothing was changed.");
});

test("the page has J's two sections in order: Sender numbers, each sender managed in its own row, and Defaults", () => {
  assert.equal(PAGE.screen, "outreach");
  assert.equal(PAGE.intro, "Send a person their gathering link on WhatsApp, from a sender that holds your number.");
  assert.deepEqual(
    (PAGE.sections as readonly { id: string; title?: string }[]).map((s) => [s.id, s.title ?? null]),
    [
      ["sender-numbers", "Sender numbers"],
      ["defaults", "Defaults"],
    ],
  );
});

const { renderToString } = await import("solid-js/web");
/** The page in one of the screen's named states, as R1 draws it. */
async function drawn(state: string): Promise<string> {
  const forms = formsOver(FORMS.outreach);
  for (const f of forms) await f.load();
  const b = await screen.states![state]!.enter({ forms });
  return renderToString(() => screen.PageView({ page: PAGE, forms, words: screen.words, views: b.views ?? screen.views, editors: screen.editors, actions: b.actions ?? screen.actions }))
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** The Default sender select's options: each one's mark, words and whether it is the one shown. */
const optionsIn = (html: string) =>
  [...html.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map((m) => ({ mark: /data-item="([^"]*)"/.exec(m[1]!)?.[1], words: textOf(m[2]!), on: /\sselected/.test(m[1]!) }));
const defaultOptions = (out: string) => optionsIn(elementsOf(out, "outreach.sender").find((el) => el.includes("<select"))!);

test("the default sender is one select: each sender and Off, the chosen one shown", async () => {
  assert.deepEqual(defaultOptions(await drawn("default this host")), [
    { mark: "outreach.sender#this-host", words: "This host", on: true },
    { mark: "outreach.sender#number", words: "office", on: false },
    { mark: "outreach.sender#peer", words: "Desk", on: false },
    { mark: "outreach.sender#off", words: "Off", on: false },
  ]);
  const off = await drawn("state off");
  assert.deepEqual(defaultOptions(off).filter((o) => o.on).map((o) => o.words), ["Off"]);
  assert.match(textOf(elementsOf(off, "outreach.sender#state-off")[0]!), /Nothing is sent from this host\./);
});

test("a removed default is still the one the select shows, never another", async () => {
  const removed = defaultOptions(await drawn("default removed"));
  assert.deepEqual(removed.filter((o) => o.on), [{ mark: "outreach.sender#number", words: "sales", on: true }]);
});

test("These peers picked with none on is held on the page: the draft stays as it was until a peer is on", async () => {
  for (const saved of [[], "all"] as const) {
    setAcceptHeld(null);
    setAcceptBefore(null);
    const { s, form } = await loaded({ sender: { local: {} }, acceptFrom: saved as OutreachFile["acceptFrom"] });
    const field = form.field("outreach.accept-from") as FieldBinding<unknown>;
    const mode = acceptModeOf(part(form, "outreach.accept-from", ACCEPT_MODE), field);
    const desk = acceptPeerOf(part(form, "outreach.accept-from", peerPart("nDESK", "Desk")), field);
    mode.pick("some");
    assert.equal(mode.value(), "some", "the choice shows");
    assert.ok(acceptIsHeld(field), "as unfinished");
    assert.deepEqual(field.value(), saved, "and changes nothing yet");
    assert.equal(form.dirty(), false);
    desk.pick(true);
    assert.deepEqual(field.value(), ["nDESK"]);
    assert.equal(acceptIsHeld(field), false);
    assert.equal(mode.value(), "some");
    await form.save();
    assert.deepEqual(s.file.acceptFrom, ["nDESK"]);
    desk.pick(false);
    assert.equal(mode.value(), "some", "the last peer off keeps the switches on the page");
    assert.ok(acceptIsHeld(field));
    assert.deepEqual(field.value(), [], "and allows no one");
    form.discard();
    assert.equal(acceptIsHeld(field), false, "a discard ends the hold");
    mode.pick("none");
    assert.equal(mode.value(), "none");
  }
  setAcceptHeld(null);
  setAcceptBefore(null);
});

test("These peers after All peers brings back the peers that were on, until a save comes between", async () => {
  setAcceptBefore(null);
  const { s, form } = await loaded({ sender: { local: {} }, acceptFrom: ["nDESK"] });
  const field = form.field("outreach.accept-from") as FieldBinding<unknown>;
  const mode = acceptModeOf(part(form, "outreach.accept-from", ACCEPT_MODE), field);
  const other = acceptPeerOf(part(form, "outreach.accept-from", peerPart("nOTHER", "Other")), field);
  other.pick(true);
  mode.pick("all");
  assert.equal(field.value(), "all");
  mode.pick("none");
  mode.pick("some");
  assert.deepEqual(field.value(), ["nDESK", "nOTHER"], "both are back, the unsaved one too");
  mode.pick("all");
  await form.save();
  assert.equal(s.file.acceptFrom, "all");
  mode.pick("some");
  assert.equal(field.value(), "all", "saved in between: nothing comes back");
  assert.ok(acceptIsHeld(field));
  setAcceptHeld(null);
  setAcceptBefore(null);
});

test("picking the default sender and Off through the composite saves them through the form", async () => {
  const { s, t } = server({ file: { sender: "off", numbers: [{ id: "office", socket: "/srv/wa/office/sender.sock" }] } });
  const form = createForm(OUTREACH_FORM, t, plainCells);
  await form.load();
  pick(form, "outreach.sender", { number: { id: "office" } });
  assert.ok(form.dirty());
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.file.sender, { number: { id: "office" } });
  pick(form, "outreach.sender", "off");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(s.file.sender, "off");
  pick(form, "outreach.sender", { local: { socket: "/srv/wa/sender.sock" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.file.sender, { local: { socket: "/srv/wa/sender.sock" } });
});

test("a failed read draws one banner for the two forms, and after Try Again none stays", async () => {
  let fail = true;
  const calls: string[] = [];
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    calls.push(`${method} ${path}`);
    if (path === "/api/outreach" && method === "GET") {
      if (fail) return Response.json({ error: "The outreach file can't be read. EACCES: /secret/place/outreach.json" }, { status: 500 });
      return Response.json({ file: FILE, sender: ST, protected: [], sandboxWarning: null, peers: [] });
    }
    return Response.json({ senders: [] });
  };
  const staged = createForm(OUTREACH_FORM, t, plainCells);
  const paused = createForm(OUTREACH_PAUSED_FORM, t, plainCells);
  await Promise.all([staged.load(), paused.load()]);
  assert.equal(calls.filter((c) => c === "GET /api/outreach").length, 1, "the two forms share one read");
  const forms = [staged, paused];
  const render = () =>
    renderToString(() => screen.PageView({ page: PAGE, forms, words: screen.words, views: screen.views, editors: screen.editors, actions: screen.actions }))
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  const bad = render();
  assert.equal((bad.match(/data-item="frame:outreach#load-error"/g) ?? []).length, 1, "one failed-read banner, not two");
  assert.equal(bad.split("Outreach settings can't be read.").length - 1, 1);
  fail = false;
  await Promise.all([staged.load(), paused.load()]);
  const good = render();
  assert.equal((good.match(/data-item="frame:outreach#load-error"/g) ?? []).length, 0, "after Try Again no banner stays");
  assert.equal(paused.field("outreach.paused").disabled(), null, "the paused switch is usable after one Try Again");
});

test("the roster: today's hint, the Default chip on the chosen row, the open sender's row not marked to manage, the refresh line", async () => {
  const out = await drawn("default this host");
  const text = textOf(out);
  assert.ok(text.includes("The default sends for every organization that doesn't pick its own number in its settings. A message never moves to another number."));
  const row = elementsOf(out, "outreach.sender#row")[0]!;
  assert.match(textOf(row), /This host/);
  assert.match(textOf(row), /Default/);
  assert.match(textOf(row), /Connected/);
  const selectedRow = out.slice(0, out.indexOf('data-item="outreach.sender#manage"'));
  assert.equal((selectedRow.match(/data-item="outreach.sender#manage"/g) ?? []).length, 0, "the managed sender is already open");
  assert.equal((out.match(/data-item="outreach\.sender#manage"/g) ?? []).length, 2, "each other saved sender opens (office and the peer)");
  assert.ok(text.includes(`Refreshes every 5 seconds. Last: ${stampTime(new Date(Date.UTC(2026, 11, 1, 12, 0, 0)).toISOString(), Date.now())}.`), "the refresh line says the last read in the same clock as Since");
  const note = /<span[^>]*>Refreshes every 5 seconds[\s\S]*?<\/span>/.exec(out)?.[0] ?? "";
  assert.notEqual(note, "", "the refresh line is drawn");
  assert.doesNotMatch(note, /role="status"/, "the refresh line is not a live region (not read out every 5 seconds)");
  assert.ok(text.includes("Another sender") === false, "the add form is closed");
  assert.equal(elementsOf(out, "outreach.numbers#add").length, 1);
});

test("the add form: Name and Socket are kit rows under 'Add a Number'; Add Number is enabled only with both valid", async () => {
  const out = await drawn("add form open");
  const form = elementsOf(out, "outreach.numbers")[0]!;
  assert.match(textOf(form), /Add a Number/);
  assert.match(textOf(form), /Name/);
  assert.match(textOf(form), /Socket/);
  assert.ok(textOf(form).includes("docs/outreach/whatsapp.md"));
  const stageOf = (html: string) => buttonOf(html, "outreach.numbers#stage");
  const stage = stageOf(out);
  assert.ok(stage.length > 0 && !/\sdisabled(?:=""|\s|>)/.test(stage), "valid name and socket: Add Number is on");
  assert.equal((out.match(/data-item="outreach\.numbers#cancel"/g) ?? []).length, 1, "Cancel once");
  const invalid = await drawn("add form invalid");
  const bad = stageOf(invalid);
  assert.ok(bad.length > 0 && /\sdisabled(?:=""|\s|>)/.test(bad), "an invalid name and a relative socket keep Add Number off");
});

test("accept-from: a saved list marks These peers, with a switch per peer; All peers draws none; a held pick says what is missing", async () => {
  const chosen = (out: string) => optionsIn(elementsOf(out, "outreach.accept-from")[0]!);
  const mixed = await drawn("accept mixed");
  assert.match(textOf(elementsOf(mixed, "outreach.accept-from")[0]!), /Accept sends from/);
  assert.deepEqual(chosen(mixed), [
    { mark: "outreach.accept-from#mode#none", words: "No other host", on: false },
    { mark: "outreach.accept-from#mode#some", words: "These peers", on: true },
    { mark: "outreach.accept-from#mode#all", words: "All peers", on: false },
  ]);
  const switches = [...elementsOf(mixed, "outreach.accept-from#peer")[0]!.matchAll(/<input[^>]*role="switch"[^>]*>/g)].map((m) => /\schecked/.test(m[0]));
  assert.deepEqual(switches, [true, false], "Desk is on, Other is off");
  const all = await drawn("accept all");
  assert.deepEqual(chosen(all).filter((o) => o.on).map((o) => o.words), ["All peers"]);
  assert.equal(elementsOf(all, "outreach.accept-from#peer").length, 0);
  const held = await drawn("accept held");
  assert.deepEqual(chosen(held).filter((o) => o.on).map((o) => o.words), ["These peers"]);
  assert.match(textOf(elementsOf(held, "outreach.accept-from#peer")[0]!), /Turn on a peer\. Until then it stays on No other host\./);
});

test("the link flow draws today's states: the pairing form's sentence, Kit's unlink confirm with today's question and typed-word gate, and Unlink Number off until UNLINK", async () => {
  const pairing = await drawn("pairing code invalid");
  assert.match(textOf(elementsOf(pairing, "outreach.sender#link-phone#problems")[0]!), /Country code first, digits only: 7 to 15\./);
  const confirm = await drawn("unlink confirm");
  assert.match(textOf(elementsOf(confirm, "outreach.unlink#input")[0]!), /Type UNLINK to confirm/);
  assert.match(textOf(elementsOf(confirm, "outreach.unlink#confirm")[0]!), /Unlinking logs this device out of WhatsApp and deletes its keys on this host\./);
  assert.match(textOf(elementsOf(confirm, "outreach.unlink#confirm")[0]!), /Sending from this number stops until you link a phone again; the chats on the phone stay\./);
  const opener = buttonOf(confirm, "outreach.unlink#open");
  assert.match(textOf(opener), /Unlink This Number/, "the opener says Unlink This Number");
  assert.doesNotMatch(textOf(opener), /Unlink Number/, "the opener is not Unlink Number");
  assert.match(textOf(elementsOf(confirm, "outreach.unlink")[0]!), /Unlink Number/, "the row root carries outreach.unlink around opener and confirm (Kit 125)");
  const yesButton = (out: string) => buttonOf(out, "outreach.unlink#now");
  assert.match(textOf(elementsOf(confirm, "outreach.unlink#now")[0]!), /Unlink Number/);
  assert.equal((confirm.match(/>Unlink Number</g) ?? []).length, 1, "'Unlink Number' shows once, on the confirm's button");
  assert.match(yesButton(confirm), /\sdisabled(?:=""|\s|>)/, "Unlink Number is off until UNLINK is typed");
  const ready = await drawn("unlink ready");
  assert.doesNotMatch(yesButton(ready), /\sdisabled(?:=""|\s|>)/, "Unlink Number is on once UNLINK is typed");
  assert.equal((ready.match(/>Unlink This Number</g) ?? []).length, 1, "'Unlink This Number' shows once, on the opener");
  const blocked = await drawn("state blocked confirm");
  const reconnect = elementsOf(blocked, "outreach.reconnect#confirm")[0]!;
  assert.match(textOf(reconnect), /WhatsApp blocked this account\./);
  assert.match(textOf(reconnect), /Reconnecting soon after a block can get the number banned for good; waiting a day or more is safer\. Sending stays paused until you press Resume Sender too\./);
  assert.match(textOf(elementsOf(blocked, "outreach.reconnect#anyway")[0]!), /Reconnect Anyway/);
  assert.match(textOf(elementsOf(blocked, "outreach.reconnect#cancel")[0]!), /Cancel/);
  assert.equal((blocked.match(/data-item="outreach\.reconnect#confirm"/g) ?? []).length, 1, "one reconnect question");
  const failed = await drawn("link failed");
  assert.match(textOf(elementsOf(failed, "outreach.link-phone#failed")[0]!), /The sender didn't answer\./);
});

test("today's names and looks: Unlink This Number is destructive; Cancel and Check Again are quiet", async () => {
  const roster = await drawn("default this host");
  const check = buttonOf(roster, "outreach.check");
  assert.match(check, /button-ghost/, "Check Again is the quiet one");
  const loggedOut = await drawn("state logged out");
  const open = /<button[^>]*data-item="outreach\.unlink#open"[^>]*>/.exec(loggedOut)?.[0] ?? "";
  assert.match(open, /button-destructive/, "Unlink This Number is destructive");
  const confirm = await drawn("unlink confirm");
  const unlink = /<button[^>]*data-item="outreach\.unlink#open"[^>]*>/.exec(confirm)?.[0] ?? "";
  assert.match(unlink, /button-destructive/, "Unlink This Number stays destructive while its confirm is open");
  const cancel = /<button[^>]*data-item="outreach\.unlink#cancel"[^>]*>/.exec(confirm)?.[0] ?? "";
  assert.match(cancel, /button-ghost/, "Cancel is quiet");
  const blocked = await drawn("state blocked confirm");
  const blockedCancel = /<button[^>]*data-item="outreach\.reconnect#cancel"[^>]*>/.exec(blocked)?.[0] ?? "";
  assert.match(blockedCancel, /button-ghost/, "Cancel blocked reconnect is quiet");
  // Kit's inline confirm buttons stay its own plain buttons (Kit item 90: the confirm row unchanged).
  const again = /<button[^>]*data-item="outreach\.reconnect#anyway"[^>]*>/.exec(blocked)?.[0] ?? "";
  assert.match(again, /class="button"/, "Reconnect Anyway is Kit's confirm button");
});

test("each sender's row is a button named by the sender, described by its chips; the managed one is open", async () => {
  const roster = await drawn("default this host");
  const toggles = [...roster.matchAll(/<button\b[^>]*data-local="Open Row"[^>]*>[\s\S]*?<\/button>/g)].map((m) => ({ name: textOf(m[0]), open: /aria-expanded="true"/.test(m[0]), described: /aria-describedby="([^"]*)"/.exec(m[0])?.[1] ?? "" }));
  assert.deepEqual(toggles.map((t) => [t.name, t.open]), [["This host", true], ["office", false], ["Desk", false]]);
  for (const t of toggles) assert.match(t.described, /-tag\b/, `${t.name}: its chips describe it`);
});

test("the sender's words and parts: every state's chip, the facts' order, and the controls offered", () => {
  const at = (h: number, m: number) => new Date(2026, 9, 9, h, m).toISOString();
  assert.equal(senderWords({ state: "off" }).chip, "Off");
  assert.equal(senderStatePart({ state: "open", paused: true }), "state-paused");
  assert.equal(senderStatePart({ state: "connecting", retryAt: at(14, 20) }), "state-reconnecting");
  assert.equal(senderStatePart({ state: "connecting" }), "state-connecting");
  const facts = senderFactLines(
    { state: "down", since: at(14, 5), me: "…111", usage: { hour: 1, day: 4 }, limits: { gapS: 3, perHour: 20, perDay: 60 }, reconnects: { hour: 3, day: 3, perHour: 3, perDay: 10 } },
    new Date(2026, 9, 9, 14, 20).getTime(),
  );
  assert.deepEqual(
    facts.map((f) => f.part),
    ["since", "phone-number", "sends-used", "reconnects-used"],
  );
  assert.deepEqual(senderActions({ selected: "local", sender: { state: "unpaired" } }), { reconnect: false, pause: "pause", start: false, link: true, unlink: false });
  assert.deepEqual(senderActions({ selected: "local", sender: { state: "blocked", paused: true } }).reconnect, "blocked");
  assert.equal(senderActions({ selected: "peer:n", sender: { state: "down" } }).pause, null);
});

test("the screen component draws both forms, the staged page and the paused switch", async () => {
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const mod = (await importSsr(new URL("../components/OutreachSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as { OutreachSettingsSection: () => unknown };
  const out = renderToString(() => mod.OutreachSettingsSection())
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(out.includes('data-section="sender-numbers"'));
  assert.ok(out.includes('data-section="defaults"'));
  assert.ok(out.includes('data-item="outreach.paused"'), "the page is given both forms: the paused switch is drawn");
});

test("W1: the pairing phone box is aria-invalid and described by its error sentence (a kit field problem)", async () => {
  const out = await drawn("pairing code invalid");
  const row = elementsOf(out, "outreach.sender#link-phone")[0]!;
  const input = /<input\b[^>]*>/.exec(row)?.[0] ?? "";
  assert.match(input, /aria-invalid="true"/, "the invalid phone box is marked invalid");
  assert.match(input, /aria-describedby="[^"]*setting-outreach\.sender#link-phone-error/, "the box names its problem line");
  const problem = elementsOf(out, "outreach.sender#link-phone#problems")[0]!;
  assert.match(problem, /id="setting-outreach\.sender#link-phone-error"/);
  assert.match(textOf(problem), /Country code first, digits only: 7 to 15\./);
  assert.equal((out.match(/data-item="outreach\.link-phone#problems"/g) ?? []).length, 0, "no bare error span beside the box");
});

test("W1: the Add a Number Name and Socket boxes are aria-invalid and described by their error sentences (kit field problems)", async () => {
  const out = await drawn("add form invalid");
  for (const [key, sentence] of [
    ["new-name", "A number's name is lowercase letters, digits and dashes, at most 32."],
    ["new-socket", "The socket path must be absolute."],
  ] as const) {
    const mark = `outreach.numbers#${key}`;
    const row = elementsOf(out, mark)[0]!;
    const input = /<input\b[^>]*>/.exec(row)?.[0] ?? "";
    assert.match(input, /aria-invalid="true"/, `${mark}: the invalid box is marked invalid`);
    const errorId = `setting-outreach.numbers#${key}-error`;
    assert.ok((/\saria-describedby="([^"]*)"/.exec(input)?.[1] ?? "").split(" ").includes(errorId), `${mark}: the box names its problem line ${errorId}`);
    const problem = elementsOf(out, `${mark}#problems`)[0]!;
    assert.match(problem, new RegExp(`id="${errorId.replace(/[.#]/g, "\\$&")}"`), `${mark}: the problem line carries its id`);
    assert.equal(textOf(problem), sentence, `${mark}: the problem line is the shared rule's sentence`);
  }
});

test("a part row's error (Kit item 91): the Label box is aria-invalid and described by its sentence", async () => {
  const out = await drawn("label invalid");
  const row = elementsOf(out, "outreach.labels#label-local")[0]!;
  const input = /<input\b[^>]*>/.exec(row)?.[0] ?? "";
  assert.match(input, /aria-invalid="true"/, "the invalid Label box is marked invalid");
  assert.match(input, /aria-describedby="[^"]*setting-outreach\.labels#label-local-error/, "the box names its problem line");
  assert.match(out, /id="setting-outreach\.labels#label-local-error"[^>]*>A label can't hold a phone number: use a name, like Office\.</);
});
