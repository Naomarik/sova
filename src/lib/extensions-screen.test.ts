// Settings → Extensions' live wiring, through the one DOM-free factory the component also builds
// (src/lib/extensions-screen.ts createExtensionsLive): the add flow's inspection, review/approve, remove with its
// confirm and deleteData option, Restart Program/Start and View Log, Restart Sova/Open Updates, the switch saves
// (refused, failed, and a network failure that says Sova's UNREACHABLE sentence, never the browser's words), and the
// list's timer.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionInspect, ExtensionRow, ExtensionsInstalled } from "../../shared/extension-loader";
import type { Transport } from "../../shared/settings-kit";
import { EXT_APPROVE_CHANGED, onToast } from "./extensions-settings";
import { createExtensionsLive, EXTENSIONS_POLL_MS, type ExtensionsDeps } from "./extensions-screen";
import { SAMPLE_REVIEW } from "./extensions-states.test.helper";
import { plainCells } from "./settings-kit/cells";
import { UNREACHABLE } from "./settings-kit/http";

/** One row on the fake host's list. */
const row = (over: Partial<ExtensionRow> & { key: string; state: ExtensionRow["state"] }): ExtensionRow => ({
  id: over.key,
  title: over.key[0]!.toUpperCase() + over.key.slice(1),
  folder: `/home/me/extensions/${over.key}`,
  ...over,
});

const ROWS = (): ExtensionRow[] => [
  row({ key: "notes", title: "Notes", state: "running", on: true, hasProgram: true, hasCards: true, linkTrust: false }),
  row({ key: "pg", title: "Pg", state: "stopped", on: true, hasProgram: true }),
  row({ key: "old", title: "Old", state: "needs-newer" }),
];

interface Fail {
  match: string;
  status: number;
  error: string;
}

/** A fake host: the list route, inspect, review/approve/folder, remove, program, log and the two switches. */
function makeHost(rows: ExtensionRow[] = ROWS()) {
  const h: {
    rows: ExtensionRow[];
    calls: string[];
    fail: Fail | null;
    inspectGate: Promise<void> | null;
    inspectAnswer: ExtensionInspect | null;
    listError: Error | null;
    transportError: Error | null;
    inspect: ((what: { folder?: string; id?: string }) => Promise<Response>) | null;
    info(): ExtensionsInstalled;
    transport: Transport;
  } = {
    rows,
    calls: [],
    fail: null,
    inspectGate: null,
    inspectAnswer: null,
    listError: null,
    transportError: null,
    inspect: null,
    info: () => ({ rows: h.rows, others: [], has: "1.22", home: "/home/me" }),
    transport: async () => new Response("no route", { status: 404 }),
  };
  h.transport = async (path, init) => {
    if (h.transportError) throw h.transportError;
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    h.calls.push(`${method} ${path} ${JSON.stringify(body)}`);
    if (h.fail && path.includes(h.fail.match)) return Response.json({ error: h.fail.error }, { status: h.fail.status });
    if (method === "GET" && path === "/api/extensions/installed") return Response.json(h.info());
    if (method === "POST" && path === "/api/extensions/inspect") {
      if (h.inspect) return h.inspect(body);
      if (h.inspectGate) await h.inspectGate;
      if (h.inspectAnswer) return Response.json(h.inspectAnswer);
      const folder = String(body.folder ?? "");
      return Response.json(folder.startsWith("/home/me/extensions/notes") || body.id === "notes" ? { ok: true, review: SAMPLE_REVIEW } : { ok: false, reason: `No extension.json in ${folder}.` });
    }
    if (method === "POST" && path === "/api/extensions/install") return Response.json({ id: "notes" });
    if (method === "POST" && /\/approve$/.test(path)) return Response.json({ ok: true });
    if (method === "POST" && /\/folder$/.test(path)) return Response.json({ ok: true });
    if (method === "POST" && /\/program$/.test(path)) return Response.json({ ok: true });
    if (method === "POST" && /\/link-trust$/.test(path)) return Response.json({ ok: true });
    if (method === "POST" && /\/on$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/on`) ? { ...r, on: true, linkTrust: false } : r));
      return Response.json({ ok: true });
    }
    if (method === "POST" && /\/off$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/off`) ? { ...r, state: "off", on: false, linkTrust: undefined } : r));
      return Response.json({ ok: true });
    }
    if (method === "DELETE" && /^\/api\/extensions\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.split("/").pop()!);
      h.rows = h.rows.filter((r) => r.key !== id);
      return Response.json({ ok: true });
    }
    if (method === "GET" && /\/log$/.test(path)) return Response.json({ lines: path.includes("/pg/") ? [] : [{ t: "10:00", text: "line one" }, { t: "10:01", text: "line two" }] });
    return new Response("no route", { status: 404 });
  };
  return h;
}

function manualTimer() {
  const ticks: { ms: number; fn: () => void }[] = [];
  let stops = 0;
  const every = (ms: number, fn: () => void): (() => void) => {
    ticks.push({ ms, fn });
    return () => {
      stops++;
    };
  };
  return { every, ticks, stops: () => stops };
}

/** The live factory over a fake host with stand-in outside calls. */
function liveOf(h: ReturnType<typeof makeHost>, extra: Partial<ExtensionsDeps> = {}) {
  const said: string[] = [];
  const servers: number[] = [];
  let changed = 0;
  let reads = 0;
  const timer = manualTimer();
  const live = createExtensionsLive({
    transport: h.transport,
    cells: plainCells,
    fetchInstalled: async () => {
      reads++;
      if (h.listError) throw h.listError;
      return h.info();
    },
    updates: async () => ({ running: { diskAhead: { commits: 1, dirty: false }, canRestart: true } }),
    every: timer.every,
    announce: (text) => said.push(text),
    openGeneralServer: () => servers.push(1),
    listChanged: () => changed++,
    ...extra,
  });
  return { live, said, servers, timer, changed: () => changed, reads: () => reads };
}

/** The live factory over the host's rows read once, with the list's timer left to the test. */
async function openLive(rows?: ExtensionRow[]) {
  const h = makeHost(rows);
  const made = liveOf(h);
  await made.live.open();
  return { h, ...made };
}

test("the add flow inspects the picked folder: loading, then found or its reason; Review opens only after a found one", async () => {
  const { h, live } = await openLive();
  await live.source.addStart.press(() => Promise.resolve(true));
  assert.equal(live.source.add().step, "folder");

  let release!: () => void;
  h.inspectGate = new Promise<void>((r) => (release = r));
  const inspecting = live.source.inspectFolder("/home/me/extensions/notes");
  const during = live.source.add();
  assert.equal(during.step, "folder");
  assert.equal(during.step === "folder" ? during.inspect?.state : null, "loading", "loading while the inspect is in flight");
  assert.equal(during.step === "folder" ? during.picked : null, "/home/me/extensions/notes");
  release();
  await inspecting;
  const found = live.source.add();
  assert.equal(found.step === "folder" ? found.inspect?.state : null, "ok");
  assert.equal(found.step === "folder" && found.inspect?.state === "ok" ? found.inspect.review.title : null, "Notes");
  assert.ok(h.calls.includes('POST /api/extensions/inspect {"folder":"/home/me/extensions/notes"}'));
  live.source.openReview();
  const review = live.source.add();
  assert.equal(review.step, "review");
  assert.equal(review.step === "review" ? review.mode : null, "install");
  assert.equal(review.step === "review" ? review.folder : null, "/home/me/extensions/notes");

  // A folder that isn't an extension says why, and Review stays closed.
  const other = await openLive();
  await other.live.source.addStart.press(() => Promise.resolve(true));
  await other.live.source.inspectFolder("/home/me/chats");
  const bad = other.live.source.add();
  assert.equal(bad.step === "folder" && bad.inspect?.state === "error" ? bad.inspect.reason : null, "No extension.json in /home/me/chats.");
  other.live.source.openReview();
  assert.equal(other.live.source.add().step, "folder", "Review doesn't open on a folder that isn't an extension");
});

test("Install and Turn On posts the reviewed folder and version, refreshes the list, closes the panel and announces it is on", async () => {
  const { h, live, said, changed } = await openLive();
  await live.source.addStart.press(() => Promise.resolve(true));
  await live.source.inspectFolder("/home/me/extensions/notes");
  live.source.openReview();
  const before = changed();
  await live.source.pressReviewPrimary();
  assert.ok(h.calls.includes('POST /api/extensions/install {"folder":"/home/me/extensions/notes","version":"0.2.0"}'));
  assert.equal(live.source.add().step, "closed");
  assert.deepEqual(said, [onToast("Notes", true)]);
  assert.ok(changed() > before, "the app's extensions were told the list changed");
  assert.ok(live.source.answer()?.rows.length, "the list is read again");
});

test("Approve posts the changed extension's version, folder replacement its own route, and a refusal says what changed or the server's words", async () => {
  const { h, live, said } = await openLive();
  live.setAdd({ step: "review", mode: "approve", review: SAMPLE_REVIEW, changed: true });
  await live.source.pressReviewPrimary();
  assert.ok(h.calls.includes('POST /api/extensions/notes/approve {"version":"0.2.0"}'));
  assert.deepEqual(said, [onToast("Notes", true)]);
  assert.equal(live.source.add().step, "closed");

  live.setAdd({ step: "review", mode: "folder", review: SAMPLE_REVIEW, folder: "/home/me/extensions/notes", forId: "notes" });
  await live.source.pressReviewPrimary();
  assert.ok(h.calls.includes('POST /api/extensions/notes/folder {"folder":"/home/me/extensions/notes","version":"0.2.0"}'));
  assert.equal(live.source.add().step, "closed");

  live.setAdd({ step: "review", mode: "approve", review: SAMPLE_REVIEW, changed: true });
  h.fail = { match: "/approve", status: 409, error: "This extension changed since you looked." };
  await live.source.pressReviewPrimary();
  assert.equal(live.source.flowError(), EXT_APPROVE_CHANGED);
  const named = 'This extension changed since you looked. What changed: "state.json". Check what it asks for, then approve it again. A file it writes itself belongs in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR).';
  h.fail = { match: "/approve", status: 409, error: named };
  await live.source.pressReviewPrimary();
  assert.equal(live.source.flowError(), named, "the file the server names is shown");
  assert.equal(live.source.add().step, "review", "the panel stays open on a failure");

  live.setFlowError(null);
  h.fail = { match: "/folder", status: 409, error: "That folder has another extension" };
  live.setAdd({ step: "review", mode: "folder", review: SAMPLE_REVIEW, folder: "/home/me/extensions/notes", forId: "notes" });
  await live.source.pressReviewPrimary();
  assert.equal(live.source.flowError(), "That folder has another extension.");
});

test("Turn on development mode goes with Install and with Approve only when ticked, starts unticked in each review, and never goes with a chosen folder", async () => {
  const { h, live } = await openLive();
  const folder = "/home/me/extensions/notes";
  const sent = async (mode: "install" | "approve" | "folder", tick: boolean) => {
    live.setAdd({ step: "review", mode, review: SAMPLE_REVIEW, folder, forId: "notes" });
    if (tick) live.source.setReviewDev(true);
    h.calls.length = 0;
    await live.source.pressReviewPrimary();
    return JSON.parse(h.calls.find((c) => c.startsWith("POST"))!.split(" ").slice(2).join(" ")).dev;
  };
  assert.deepEqual([await sent("install", true), await sent("install", false)], [true, undefined]);
  assert.deepEqual([await sent("approve", true), await sent("approve", false)], [true, undefined]);
  assert.equal(await sent("folder", true), undefined);
  // Unticked again before the press.
  live.setAdd({ step: "review", mode: "install", review: SAMPLE_REVIEW, folder });
  live.source.setReviewDev(true);
  live.source.setReviewDev(false);
  h.calls.length = 0;
  await live.source.pressReviewPrimary();
  assert.ok(h.calls.includes(`POST /api/extensions/install {"folder":"${folder}","version":"0.2.0"}`));
});

test("Remove opens its inline confirm, Keep cancels, and Remove sends DELETE with its deleteData option and refreshes", async () => {
  const { h, live, changed } = await openLive();
  const notes = live.source.answer()!.rows[0]!;
  const before = changed();
  const cancelling = live.source.pressRemove(notes);
  assert.equal(live.source.rowUi("notes").confirm, true);
  assert.equal(live.source.rowUi("notes").busy, undefined, "nothing is busy while the confirm is open (Remove and Keep stay pressable)");
  assert.ok(!h.calls.some((c) => c.startsWith("DELETE")), "nothing is deleted while the confirm is open");
  live.source.replyConfirm("notes", false);
  await cancelling;
  assert.equal(live.source.rowUi("notes").confirm, false);
  assert.ok(!h.calls.some((c) => c.startsWith("DELETE")));

  const removing = live.source.pressRemove(notes);
  live.source.replyConfirm("notes", true);
  await removing;
  assert.equal(live.source.rowUi("notes").busy, false, "not busy once the DELETE settled");
  assert.ok(h.calls.includes('DELETE /api/extensions/notes {"deleteData":false}'));
  assert.equal(live.source.rowUi("notes").confirm, false);
  assert.ok(changed() > before, "the list is read again");
  assert.ok(!live.source.answer()!.rows.some((r) => r.key === "notes"), "the removed extension is gone from the list");

  const pgRow = { key: "pg", id: "pg", title: "Pg", folder: "/home/me/extensions/pg", state: "stopped" as const };
  const deleting = live.source.pressRemove(pgRow);
  assert.deepEqual(live.source.rowUi("pg").confirmOptions?.map((o) => [o.key, o.label, o.default]), [["delete-data", "Also delete its data", false]], "the declaration's option is offered, unchecked by default");
  live.source.setConfirmOption("pg", "delete-data", true);
  live.source.replyConfirm("pg", true);
  await deleting;
  assert.ok(h.calls.includes('DELETE /api/extensions/pg {"deleteData":true}'));
});

test("Restart Program and Start post the program action and refresh; View Log reads, clears, and puts a failed read on the row", async () => {
  const { h, live, changed } = await openLive();
  const notes = live.source.answer()!.rows[0]!;
  const pg = live.source.answer()!.rows[1]!;
  const before = changed();
  await live.source.pressRestart(notes);
  assert.ok(h.calls.includes('POST /api/extensions/notes/program {"action":"restart"}'));
  await live.source.pressStart(pg);
  assert.ok(h.calls.includes('POST /api/extensions/pg/program {"action":"start"}'));
  assert.ok(changed() > before, "each program action refreshes the list");

  await live.source.toggleLog(notes);
  assert.deepEqual(live.source.rowUi("notes").log, ["line one", "line two"]);
  assert.equal(live.source.rowUi("notes").error, null);
  await live.source.toggleLog(notes);
  assert.equal(live.source.rowUi("notes").log, null, "the second press closes the log");

  await live.source.toggleLog(pg);
  assert.deepEqual(live.source.rowUi("pg").log, [], "an empty log is drawn empty");

  h.fail = { match: "/notes/log", status: 500, error: "Its folder is gone." };
  await live.source.toggleLog(notes);
  assert.equal(live.source.rowUi("notes").error, "Its folder is gone.");
});

test("Restart Sova and Open Updates both switch to General at Server; Restart Sova is offered only when newer code can restart", async () => {
  const h = makeHost([row({ key: "old", title: "Old", state: "needs-newer" })]);
  const a = liveOf(h, { updates: async () => ({ running: { diskAhead: { commits: 2, dirty: false }, canRestart: true } }) });
  await a.live.open();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(a.live.source.restartAvailable(), true);
  await a.live.source.pressUpdates(a.live.source.answer()!.rows[0]!);
  assert.equal(a.servers.length, 1);
  assert.equal(a.live.source.rowUi("old").error, null);

  const b = liveOf(h, { updates: async () => ({ running: { diskAhead: { commits: 2, dirty: false }, canRestart: false } }) });
  await b.live.open();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(b.live.source.restartAvailable(), false);
  await b.live.source.pressUpdates(b.live.source.answer()!.rows[0]!);
  assert.equal(b.servers.length, 1);
});

test("a refused switch goes back to its saved value, says the server's words and names its setting", async () => {
  const { h, live } = await openLive();
  const field = live.form.field("extensions.installed");
  h.fail = { match: "/notes/off", status: 409, error: "The list changed. Read it again." };
  field.pick([{ id: "notes", off: true }, { id: "pg", off: true }, { id: "old", off: true }]);
  const out = await live.form.save();
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" ? out.message : "", "The list changed. Read it again.");
  assert.equal(out.status === "refused" ? out.setting : "", "extensions.installed");
  assert.deepEqual(live.form.error(), { message: "The list changed. Read it again.", partial: false, setting: "extensions.installed" });
  assert.equal(field.atOnce()?.state, "failed");
  assert.deepEqual(field.value(), field.saved(), "the draft went back to the saved value");
  assert.equal(h.rows.find((r) => r.key === "notes")?.on, true, "nothing changed on the host");
});

test("an immediate switch save that fails says its reason and setting, and the draft goes back", async () => {
  const { h, live } = await openLive();
  const field = live.form.field("extensions.installed");
  h.fail = { match: "/notes/off", status: 500, error: "The disk is full." };
  field.pick([{ id: "notes", off: true }, { id: "pg", off: true }, { id: "old", off: true }]);
  const out = await live.form.save();
  assert.equal(out.status, "failed");
  assert.equal(out.status === "failed" ? out.message : "", "The disk is full.");
  assert.equal(out.status === "failed" ? out.partial : true, false);
  assert.deepEqual(live.form.error(), { message: "The disk is full.", partial: false, setting: "extensions.installed" });
  const once = field.atOnce();
  assert.equal(once?.state, "failed");
  assert.equal(once?.state === "failed" ? once.failure.message : "", "The disk is full.");
  assert.deepEqual(field.value(), field.saved(), "the draft went back to the saved value");
});

test("a network failure says Sova's UNREACHABLE sentence everywhere and never the browser's words", async () => {
  const h = makeHost();
  const { live } = liveOf(h);
  await live.open();
  const browserError = new TypeError("Failed to fetch");
  h.transportError = browserError;
  h.listError = browserError;

  // The form's read and an immediate switch save.
  await live.form.load();
  assert.equal(live.form.loadError(), UNREACHABLE);
  const field = live.form.field("extensions.installed");
  field.pick([{ id: "notes", off: true }, { id: "pg", off: true }, { id: "old", off: true }]);
  field.pick([{ id: "notes", off: false }, { id: "pg", off: true }, { id: "old", off: true }]);
  const saveOut = await live.form.save();
  assert.equal(saveOut.status, "failed");
  const near = (text: string) => text.replace(/\.$/, "");
  assert.equal(near(saveOut.status === "failed" ? saveOut.message : ""), near(UNREACHABLE));
  assert.equal(near(field.atOnce()?.state === "failed" ? (field.atOnce() as { failure: { message: string } }).failure.message : ""), near(UNREACHABLE));

  // The add flow's folder inspection.
  live.setAdd({ step: "folder", browsing: true, picked: "" });
  await live.source.inspectFolder("/home/me/extensions/notes");
  const inspected = live.source.add();
  assert.equal(inspected.step === "folder" && inspected.inspect?.state === "error" ? inspected.inspect.reason : "", UNREACHABLE);

  // A row action's failure (Remove).
  live.noteAnswer(makeHost().info());
  live.setAdd({ step: "closed" });
  const notes = live.source.answer()!.rows[0]!;
  const removing = live.source.pressRemove(notes);
  live.source.replyConfirm("notes", true);
  await removing;
  assert.equal(live.source.rowUi("notes").busy, false, "not busy once the DELETE settled");
  assert.equal(live.source.rowUi("notes").error, UNREACHABLE);

  const said = [
    live.form.loadError() ?? "",
    saveOut.status === "failed" ? saveOut.message : "",
    inspected.step === "folder" && inspected.inspect?.state === "error" ? inspected.inspect.reason : "",
    live.source.rowUi("notes").error ?? "",
  ];
  for (const text of said) {
    assert.ok(text.length > 0);
    assert.doesNotMatch(text, /Failed to fetch/, `never the browser's words: ${text}`);
  }
});

test("the list reads again on the injected timer while open, and stops on dispose", async () => {
  const { h, live, timer, reads } = await openLive();
  assert.equal(timer.ticks.length, 1);
  assert.equal(timer.ticks[0]!.ms, EXTENSIONS_POLL_MS);
  const before = reads();
  h.rows = h.rows.map((r) => (r.key === "notes" ? { ...r, state: "off", on: false } : r));
  timer.ticks[0]!.fn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(reads(), before + 1);
  assert.equal(live.source.answer()?.rows.find((r) => r.key === "notes")?.state, "off");
  live.dispose();
  assert.equal(timer.stops(), 1);
});

test("the kit's action-button bindings carry their parity marks and press the same actions as the source's own presses", async () => {
  const { h, live, said, servers } = await openLive();
  const notes = live.source.answer()!.rows[0]!;
  const pg = live.source.answer()!.rows[1]!;
  const old = live.source.answer()!.rows[2]!;
  const press = () => Promise.resolve(true);

  assert.equal(live.source.reviewButton(notes).decl.id, "extensions.approve#open");
  assert.equal(live.source.startButton(pg).decl.id, "extensions.program");
  assert.equal(live.source.restartButton(notes).decl.id, "extensions.program#restart");
  assert.equal(live.source.logButton(notes).decl.id, "extensions.installed#log");
  assert.equal(live.source.chooseFolderButton(pg).decl.id, "extensions.choose-folder");
  assert.equal(live.source.removeButton(notes).decl.id, "extensions.remove");
  assert.equal(live.source.updatesButton(old).decl.id, "extensions.installed#restart-sova");
  assert.equal(live.source.confirmRemoveButton(notes.key).decl.id, "extensions.remove#confirm-button");
  assert.equal(live.source.folderReviewButton.decl.id, "extensions.add#review");
  assert.equal(live.source.installButton.decl.id, "extensions.add");
  assert.equal(live.source.approveButton.decl.id, "extensions.approve");

  await live.source.reviewButton(notes).press(press);
  assert.equal(live.source.add().step, "review", "Review opens the entry's approval panel");
  assert.ok(h.calls.includes('POST /api/extensions/inspect {"id":"notes"}'));
  live.source.closeAdd();

  await live.source.startButton(pg).press(press);
  await live.source.restartButton(notes).press(press);
  assert.ok(h.calls.includes('POST /api/extensions/pg/program {"action":"start"}'));
  assert.ok(h.calls.includes('POST /api/extensions/notes/program {"action":"restart"}'));

  await live.source.logButton(notes).press(press);
  assert.deepEqual(live.source.rowUi("notes").log, ["line one", "line two"]);
  await live.source.logButton(notes).press(press);
  assert.equal(live.source.rowUi("notes").log, null, "the second press closes the log");

  live.setRestartAvailable(false);
  assert.equal(live.source.updatesButton(old).decl.label, "Open Updates");
  live.setRestartAvailable(true);
  assert.equal(live.source.updatesButton(old).decl.label, "Restart Sova");
  await live.source.updatesButton(old).press(press);
  assert.equal(servers.length, 1, "the updates button calls the frame's General at Server link");

  await live.source.chooseFolderButton({ ...pg, state: "folder-not-found" }).press(press);
  const choosing = live.source.add();
  assert.equal(choosing.step, "folder");
  assert.equal(choosing.step === "folder" ? choosing.forId : null, "pg");
  live.source.closeAdd();

  await live.source.addStart.press(press);
  await live.source.inspectFolder("/home/me/extensions/notes");
  await live.source.folderReviewButton.press(press);
  const installing = live.source.add();
  assert.equal(installing.step, "review");
  assert.equal(installing.step === "review" ? installing.mode : null, "install");
  await live.source.installButton.press(press);
  assert.ok(h.calls.includes('POST /api/extensions/install {"folder":"/home/me/extensions/notes","version":"0.2.0"}'));
  assert.deepEqual(said, [onToast("Notes", true)]);

  live.setAdd({ step: "review", mode: "approve", review: SAMPLE_REVIEW, changed: true });
  await live.source.approveButton.press(press);
  assert.ok(h.calls.includes('POST /api/extensions/notes/approve {"version":"0.2.0"}'));
  assert.equal(live.source.add().step, "closed");

  const removing = live.source.pressRemove(pg);
  assert.equal(live.source.rowUi("pg").confirm, true);
  await live.source.confirmRemoveButton("pg").press(press);
  await removing;
  assert.ok(h.calls.includes('DELETE /api/extensions/pg {"deleteData":false}'));
});
