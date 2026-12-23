// R6: the first run in a fresh checkout compiles the screen's TSX for Solid's SSR build (shared kit compile); later
// runs reuse .cache/settings-kit-ssr by content hash. The E2 card-row render compiles form/rows.tsx once per run
// (align-card-ssr, uncached): a fresh run stays under 2 s, a cold compile can reach about 2 s.
// Settings → Extensions on the Settings kit: its one immediate form (src/lib/settings-forms/extensions.ts) driven
// through createForm over a fake server of the list route and the on/off and link-trust routes. Both settings are
// composites drawn by the screen's G3 editors, which R2's generator exempts ("composite editor: hand-written over its
// field bindings"); their saves and the owner's re-read are proven here through the same form and the same per-card
// part bindings the cards' SwitchRows use (src/lib/extensions-parts.ts). R2's suite (settings-r2-extensions) holds
// the generated coverage test.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionRow, ExtensionsInstalled } from "../../shared/extension-loader";
import type { SaveOutcome, Transport } from "../../shared/settings-kit";
import { devPart, onPart, trustPart } from "./extensions-parts";
import { countLine } from "./extensions-settings";
import { createExtensionsLive } from "./extensions-screen";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { devValueOf, EXTENSIONS_FORM, installedChanges, installedEntries, installedValueOf, trustChanges, trustValueOf } from "./settings-forms/extensions";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rowComponents = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

/** One row on the fake host's list. */
const row = (over: Partial<ExtensionRow> & { key: string; state: ExtensionRow["state"] }): ExtensionRow => ({
  id: over.key,
  title: over.key,
  folder: `/home/me/extensions/${over.key}`,
  ...over,
});

const ROWS = (): ExtensionRow[] => [
  row({ key: "notes", title: "Notes", state: "running", on: true, hasCards: true, linkTrust: false }),
  row({ key: "pg", title: "Postgres inspector", state: "off", on: false }),
  row({ key: "wait", title: "Waiting One", state: "waiting", line: "Added or edited outside this screen." }),
];

type Fail = { match: string; status: number; error: string };
/** The list route and the three change routes over one host's rows; `fail` refuses the first route whose path contains `match`. */
function server(rows: ExtensionRow[] = ROWS()) {
  const s = { rows, others: [], through: undefined as string | undefined, posts: [] as string[], fail: null as Fail | null };
  const info = (): ExtensionsInstalled => ({ rows: s.rows, others: [], has: "1.22", home: "/home/me", ...(s.through ? { through: s.through } : {}) });
  const t: Transport = async (path, req) => {
    if (!req?.method) return Response.json(info());
    const body = req.body ? (JSON.parse(String(req.body)) as Record<string, unknown>) : {};
    s.posts.push(`${req.method} ${path} ${JSON.stringify(body)}`);
    if (s.fail && path.includes(s.fail.match)) return Response.json({ error: s.fail.error }, { status: s.fail.status });
    if (req.method === "POST" && /\/on$/.test(path)) {
      s.rows = s.rows.map((r) => (path.includes(`/${r.key}/on`) ? { ...r, on: true, linkTrust: false } : r));
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && /\/off$/.test(path)) {
      s.rows = s.rows.map((r) => (path.includes(`/${r.key}/off`) ? { ...r, state: "off", on: false, linkTrust: undefined } : r));
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && /\/link-trust$/.test(path)) {
      s.rows = s.rows.map((r) => (path.includes(`/${r.key}/link-trust`) ? { ...r, linkTrust: body.on === true } : r));
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && /\/dev$/.test(path)) {
      // As the server does: Development mode holds link trust off, and a trust given before is gone.
      s.rows = s.rows.map((r) => (path.includes(`/${r.key}/dev`) ? { ...r, linkTrust: false, dev: { on: body.on === true } } : r));
      return Response.json({ ok: true });
    }
    if (req.method === "DELETE" && /^\/api\/extensions\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.split("/").pop()!);
      s.rows = s.rows.filter((r) => r.key !== id);
      return Response.json({ ok: true });
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t, info };
}

async function loaded(rows?: ExtensionRow[]) {
  const { s, t, info } = server(rows);
  const form = createForm(EXTENSIONS_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return { s, t, form, info };
}

/** An immediate field's save finishes in its flight; form.save() awaits it. */
const settle = (form: { save(): Promise<SaveOutcome> }): Promise<SaveOutcome> => form.save();

test("the read: only the rows with a switch and the trusts that are on are the form's values; a waiting row holds none", async () => {
  const { form } = await loaded();
  assert.deepEqual(form.field("extensions.installed").saved(), [
    { id: "notes", off: false },
    { id: "pg", off: true },
  ]);
  assert.deepEqual(form.field("extensions.link-trust").saved(), {});
  assert.ok(!form.dirty());
  // Pure edges: malformed values read as none; a row with no `on` isn't a switch.
  assert.deepEqual(installedEntries(null), []);
  assert.deepEqual(installedEntries([{ id: "a", off: true }, "bad", { no: "id" }]), [{ id: "a", off: true }]);
  const info: ExtensionsInstalled = { rows: ROWS(), others: [], has: "1.22", home: "/home/me" };
  assert.deepEqual(installedValueOf(info), [{ id: "notes", off: false }, { id: "pg", off: true }]);
  assert.deepEqual(trustValueOf(info), {});
});

test("turning an extension off posts only that switch (POST :id/off); the form's saved state and the owner's list agree", async () => {
  const { s, form, info } = await loaded();
  const field = form.field("extensions.installed");
  field.pick([{ id: "notes", off: true }, { id: "pg", off: true }]);
  const out = await settle(form);
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ["POST /api/extensions/notes/off {}"], "only the changed switch, nothing for the untouched entry");
  assert.equal(s.rows.find((r) => r.key === "notes")?.on, false);
  assert.equal(s.rows.find((r) => r.key === "pg")?.on, false);
  assert.deepEqual(field.saved(), [{ id: "notes", off: true }, { id: "pg", off: true }]);
  assert.deepEqual(installedValueOf(info()), field.saved(), "the owner's list read back as the form's value");
  assert.ok(!form.dirty());
  assert.equal(field.atOnce()?.state, "saved");
});

test("turning an extension on posts POST :id/on, and a row with no switch is never sent", async () => {
  const { s, form } = await loaded();
  form.field("extensions.installed").pick([{ id: "notes", off: false }, { id: "pg", off: false }]);
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ["POST /api/extensions/pg/on {}"]);
  assert.equal(s.rows.find((r) => r.key === "pg")?.on, true);
  // An id the host doesn't hold (or a waiting row with no switch) is never sent; the read drops it again.
  s.posts.length = 0;
  form.field("extensions.installed").pick([{ id: "notes", off: false }, { id: "pg", off: false }, { id: "ghost", off: true }]);
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, [], "no changed entry among the ones the server holds: no route sent");
  assert.deepEqual(form.field("extensions.installed").saved(), [{ id: "notes", off: false }, { id: "pg", off: false }]);
});

test("link trust saves through its own route (POST :id/link-trust { on }), and off removes the extension from the record", async () => {
  const { s, form, info } = await loaded();
  const field = form.field("extensions.link-trust");
  field.pick({ notes: true });
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ['POST /api/extensions/notes/link-trust {"on":true}']);
  assert.equal(s.rows.find((r) => r.key === "notes")?.linkTrust, true);
  assert.deepEqual(trustValueOf(info()), { notes: true });
  assert.deepEqual(field.saved(), { notes: true });
  s.posts.length = 0;
  field.pick({});
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ['POST /api/extensions/notes/link-trust {"on":false}']);
  assert.deepEqual(trustValueOf(info()), {});
});

test("the per-card part bindings the SwitchRows use: each reads its entry and writes only its own", async () => {
  const { s, form } = await loaded();
  const notes = form.field("extensions.installed").saved() as { id: string; off: boolean }[];
  assert.deepEqual(notes, [{ id: "notes", off: false }, { id: "pg", off: true }]);
  const rows = ROWS();
  const notesRow = rows[0]!;
  const pgRow = rows[1]!;
  const onNotes = form.part("extensions.installed", onPart(notesRow));
  const onPg = form.part("extensions.installed", onPart(pgRow));
  assert.equal(onNotes.value(), true, "Notes is on");
  assert.equal(onPg.value(), false, "pg reads off from its entry");
  onNotes.pick(false);
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ["POST /api/extensions/notes/off {}"]);
  assert.equal(onNotes.value(), false);
  assert.equal(onPg.value(), false, "the other card's switch is untouched");
  s.posts.length = 0;
  const trusted = form.part("extensions.link-trust", trustPart(pgRow));
  assert.equal(trusted.value(), false, "no trust yet");
  // The trust part reads the record; picking it true writes just that extension's trust.
  const trustNotes = form.part("extensions.link-trust", trustPart(notesRow));
  trustNotes.pick(true);
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ['POST /api/extensions/notes/link-trust {"on":true}']);
  assert.equal(trustNotes.value(), true);
});

test("Development mode saves through its own route for its own extension, and holds linking without asking off, with why", async () => {
  const notes = row({ key: "notes", title: "Notes", state: "running", on: true, linkTrust: true, dev: { on: false } });
  const tasks = row({ key: "tasks", title: "Tasks", state: "running", on: true, linkTrust: true, dev: { on: false } });
  const { s, form, info } = await loaded([notes, tasks]);
  const [devNotes, devTasks] = [notes, tasks].map((r) => form.part("extensions.dev-mode", devPart(r)));
  const [trustNotes, trustTasks] = [notes, tasks].map((r) => form.part("extensions.link-trust", trustPart(r)));
  assert.deepEqual([devNotes!.value(), trustNotes!.disabled()], [false, null]);
  devNotes!.pick(true);
  assert.deepEqual(await settle(form), { status: "saved", notes: [] });
  assert.deepEqual(s.posts, ['POST /api/extensions/notes/dev {"on":true}']);
  assert.deepEqual([devNotes!.value(), devTasks!.value()], [true, false]);
  assert.deepEqual([trustNotes!.disabled(), trustTasks!.disabled()], ["Off while development mode is on.", null]);
  const drawn = html(() => rowComponents.SwitchRow({ field: trustNotes, copy: {} }));
  assert.match(drawn, /<input[^>]*\bdisabled/);
  assert.doesNotMatch(drawn, /<input[^>]*\bchecked(?!=["']?false)/, "and drawn off");
  assert.match(drawn, /Off while development mode is on\./);
  assert.match(html(() => rowComponents.SwitchRow({ field: devNotes, name: "Development mode for Notes", copy: {} })), /aria-label="Development mode for Notes"/);

  s.posts.length = 0;
  devNotes!.pick(false);
  await settle(form);
  assert.deepEqual(s.posts, ['POST /api/extensions/notes/dev {"on":false}']);
  assert.equal(trustNotes!.disabled(), null, "and lets it go again");
  assert.deepEqual(devValueOf(info()), {});

  // Refused (not on as approved, or from a page Sova doesn't take for your click): the switch goes back, with the server's words.
  s.fail = { match: "/tasks/dev", status: 409, error: "This extension isn't on as you approved it." };
  devTasks!.pick(true);
  assert.equal((await settle(form)).status, "refused");
  assert.equal(devTasks!.value(), false);
  assert.match(html(() => rowComponents.SwitchRow({ field: devTasks, copy: {} })), /This extension isn't on as you approved it\./);
});

test("a switch whose row was on when it was first drawn reads off once it is turned off, here or elsewhere", async () => {
  for (const [id, over, part] of [
    ["extensions.dev-mode", { dev: { on: true } }, devPart],
    ["extensions.link-trust", { linkTrust: true }, trustPart],
  ] as const) {
    const first = row({ key: `was-on-${id}`, state: "running", on: true, ...over });
    const { s, form } = await loaded([first]);
    const field = form.part(id, part(first));
    assert.equal(field.value(), true);
    field.pick(false);
    assert.equal((await settle(form)).status, "saved");
    assert.equal(field.value(), false, `${id}, by its own press`);
    s.rows = [first];
    await form.load();
    s.rows = [{ ...first, dev: { on: false }, linkTrust: false }];
    await form.load();
    assert.equal(field.value(), false, `${id}, elsewhere`);
  }
});

test("a refused switch goes back to its saved value, says the server's words and names its setting", async () => {
  const { s, form } = await loaded();
  s.fail = { match: "/notes/off", status: 409, error: "The list changed. Read it again." };
  const field = form.field("extensions.installed");
  field.pick([{ id: "notes", off: true }, { id: "pg", off: true }]);
  const out = await settle(form);
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" ? out.message : "", "The list changed. Read it again.");
  assert.equal(out.status === "refused" ? out.setting : "", "extensions.installed");
  assert.deepEqual(form.error(), { message: "The list changed. Read it again.", partial: false, setting: "extensions.installed" });
  assert.equal(field.atOnce()?.state, "failed");
  assert.deepEqual(field.value(), field.saved(), "the draft went back to the saved value");
  assert.equal(s.rows.find((r) => r.key === "notes")?.on, true, "nothing changed on the host");
});

test("a write that lands one switch and is refused the next is partial, and the form takes what landed", async () => {
  const { s, form } = await loaded();
  s.fail = { match: "/pg/on", status: 409, error: "The list changed." };
  form.field("extensions.installed").pick([{ id: "notes", off: true }, { id: "pg", off: false }]);
  const out = await settle(form);
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" ? out.partial : false, true);
  assert.equal(form.error()?.partial, true);
  assert.equal(s.rows.find((r) => r.key === "notes")?.on, false, "Notes' switch landed");
  assert.equal(s.rows.find((r) => r.key === "pg")?.on, false, "pg's switch did not land");
  assert.deepEqual(form.field("extensions.installed").saved(), [{ id: "notes", off: true }, { id: "pg", off: true }], "the read takes what the host holds");
});

test("a change made elsewhere reaches an untouched form on its next read (the poll's reload)", async () => {
  const { s, form } = await loaded();
  s.rows = s.rows.map((r) => (r.key === "notes" ? { ...r, on: false, state: "off", linkTrust: undefined } : r));
  await form.load();
  assert.deepEqual(form.field("extensions.installed").saved(), [{ id: "notes", off: true }, { id: "pg", off: true }]);
  assert.deepEqual(form.field("extensions.installed").value(), [{ id: "notes", off: true }, { id: "pg", off: true }]);
  assert.ok(!form.dirty());
});

test("pure patches: entries keyed by id, only changed flags, no duplicates", () => {
  const was = [{ id: "a", off: false }, { id: "b", off: true }];
  assert.deepEqual(installedChanges(was, was), []);
  assert.deepEqual(installedChanges([{ id: "a", off: true }, { id: "b", off: false }], was), [
    { id: "a", on: false },
    { id: "b", on: true },
  ]);
  assert.deepEqual(installedChanges([{ id: "c", off: true }], was), [], "an id the old value didn't hold writes nothing");
  assert.deepEqual(trustChanges({ a: true }, { b: true }), [
    { id: "a", on: true },
    { id: "b", on: false },
  ]);
  assert.deepEqual(trustChanges({}, {}), []);
});

test("the count line puts every one of the nine states in exactly one bucket", () => {
  const states: ExtensionRow["state"][] = ["not-usable", "folder-not-found", "needs-newer", "waiting", "changed", "off", "stopped", "starting", "running"];
  const all = states.map((state, i) => row({ key: `e${i}`, state }));
  assert.equal(countLine(all), "9 installed: 2 running, 6 need attention, 1 off.");
  assert.equal(countLine([row({ key: "a", state: "starting" })]), "1 installed: 1 running, 0 need attention, 0 off.");
  assert.equal(countLine([row({ key: "a", state: "stopped" })]), "1 installed: 0 running, 1 needs attention, 0 off.");
  assert.equal(countLine([]), "0 installed: 0 running, 0 need attention, 0 off.");
});

test("Remove's declared option reaches DELETE: the default sends deleteData false, the chosen box true", async () => {
  const { s, t, info } = server();
  const live = createExtensionsLive({
    transport: t,
    cells: plainCells,
    fetchInstalled: async () => info(),
    updates: async () => null,
    every: () => () => {},
    announce: () => {},
    openGeneralServer: () => {},
  });
  live.noteAnswer(info());
  const pg = live.source.answer()!.rows.find((r) => r.key === "pg")!;
  const first = live.source.pressRemove(pg);
  assert.deepEqual(live.source.rowUi("pg").confirmOptions, [{ key: "delete-data", label: "Also delete its data", default: false }], "the declaration's option is offered, unchecked");
  assert.deepEqual(live.source.rowUi("pg").confirmChosen, { "delete-data": false });
  live.source.replyConfirm("pg", true);
  await first;
  assert.ok(s.posts.includes('DELETE /api/extensions/pg {"deleteData":false}'), "left unchecked, the option is false on the route");
  s.posts.length = 0;
  const second = live.source.pressRemove(pg);
  live.source.setConfirmOption("pg", "delete-data", true);
  live.source.replyConfirm("pg", true);
  await second;
  assert.ok(s.posts.includes('DELETE /api/extensions/pg {"deleteData":true}'), "checked, the option is true on the route");
});

test("E2: a switch's failed or landed save shows on its own card only, never another extension's", async () => {
  const notes = row({ key: "notes", title: "Notes", state: "running", on: true });
  const tasks = row({ key: "tasks", title: "Tasks", state: "running", on: true });
  const { s, form } = await loaded([notes, tasks]);
  const notesSwitch = form.part("extensions.installed", onPart(notes));
  const tasksSwitch = form.part("extensions.installed", onPart(tasks));
  const cardRows = () => ({
    notes: html(() => rowComponents.SwitchRow({ field: notesSwitch })),
    tasks: html(() => rowComponents.SwitchRow({ field: tasksSwitch })),
  });

  // Notes' switch fails: only Notes' row says why.
  s.fail = { match: "/notes/off", status: 500, error: "The disk is full." };
  form.field("extensions.installed").pick([{ id: "notes", off: true }, { id: "tasks", off: false }]);
  assert.equal((await settle(form)).status, "failed");
  const failed = cardRows();
  assert.match(failed.notes, /The disk is full\./, "Notes' row shows its failed save");
  assert.doesNotMatch(failed.tasks, /The disk is full\./, "Tasks' row shows no other extension's failure");
  assert.doesNotMatch(failed.tasks, /#failed|role="alert"/, "Tasks' row has no failure line or alert");

  // A later save that lands on Notes: only Notes' row says "Saved."; Tasks' row shows neither the failure nor "Saved.".
  s.fail = null;
  form.field("extensions.installed").pick([{ id: "notes", off: true }, { id: "tasks", off: false }]);
  assert.equal((await settle(form)).status, "saved");
  const landed = cardRows();
  assert.match(landed.notes, /Saved\./, "Notes' row shows the save landed");
  assert.doesNotMatch(landed.tasks, /Saved\./, "Tasks' row shows no other switch's save");
  assert.doesNotMatch(landed.tasks, /The disk is full\.|#failed/, "Tasks' row shows neither line");
});
