// The Settings kit's edit held for its screen's own confirm (gate G4, src/lib/settings-kit/held.ts), over real
// own-confirm declarations (Merge Queue's project-file values) and a fake of its save route that answers each way the
// real one does: one commit on the target; a save that waits while a branch is checking (the file unchanged, the
// screen locked); a pull request on a project that lands on its host; a refusal while the project folder has an
// uncommitted edit. A time limit that isn't one (the checks editor's value, held by the form's `check`) never opens
// the confirm. And the held form is the close-hold's, never the footer's.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormRead, FormSpec, Transport, Values } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { createHeld } from "./settings-kit/held";
import { readRoute, route } from "./settings-kit/http";

type Ids = "merge-queue.squash" | "merge-queue.delete-branches" | "merge-queue.checks";
const IDS: readonly Ids[] = ["merge-queue.squash", "merge-queue.delete-branches", "merge-queue.checks"];
type Mode = "commit" | "waits" | "pr" | "uncommitted";

/** The project's file on its target, and what the route does with a save. */
function server(mode: Mode) {
  const s = {
    mode,
    file: { "merge-queue.squash": false, "merge-queue.delete-branches": true, "merge-queue.checks": [{ id: "unit", maxMin: 10 }] } as Record<string, unknown>,
    commits: [] as Record<string, unknown>[],
    waiting: null as Record<string, unknown> | null,
    uncommitted: mode === "uncommitted",
  };
  const t: Transport = async (_path, init) => {
    if (!init?.method) return Response.json({ values: s.file, editBlocked: s.uncommitted, pending: s.waiting !== null });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    if (s.uncommitted) return Response.json({ error: "The project folder has an uncommitted edit: commit or discard it first. Nothing was saved." }, { status: 409 });
    if (s.mode === "waits") {
      s.waiting = body;
      return Response.json({ values: s.file, notes: ["A branch is checking: this commits on master once it's done."] });
    }
    s.file = body;
    s.commits.push(body);
    return Response.json({ values: s.file, notes: [s.mode === "pr" ? "Opened a pull request for the change." : "Committed on master."] });
  };
  return { s, t };
}

function make(mode: Mode) {
  const { s, t } = server(mode);
  let locks: { editBlocked: boolean; pending: boolean } = { editBlocked: false, pending: false };
  const toRead = (b: { values: Record<string, unknown> }): FormRead<Ids> => ({ values: Object.fromEntries(IDS.map((id) => [id, b.values[id]])) as Values<Ids> });
  const spec: FormSpec<Ids> = {
    screen: "merge-queue",
    label: "Merge Queue",
    save: "own-confirm",
    settings: IDS,
    async read(tr) {
      const b = await readRoute<{ values: Record<string, unknown>; editBlocked: boolean; pending: boolean }>(tr, "/api/mq");
      locks = { editBlocked: b.editBlocked, pending: b.pending };
      return toRead(b);
    },
    async write(tr, next) {
      const a = await route<{ values: Record<string, unknown>; notes: string[] }>(tr, "/api/mq", { method: "POST", body: next });
      if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
      locks = { ...locks, pending: s.waiting !== null };
      return { ok: true, read: toRead(a.body), notes: a.body.notes };
    },
    // A stand-in for the checks editor's own rule: a time limit that isn't a whole number of minutes is red.
    check: (next) =>
      (next["merge-queue.checks"] as { id: string; maxMin: unknown }[] | null)?.some((c) => !Number.isInteger(c.maxMin)) ? "Unit tests' time limit must be a whole number of minutes." : null,
  };
  const locked = () => (locks.editBlocked ? "The project folder has an uncommitted edit." : locks.pending ? "A save is waiting for a branch's check." : null);
  const form = createForm(spec, t, plainCells, { locked });
  return { s, form, held: createHeld(form, plainCells, { locked }) };
}

test("commit: the confirm opens only over edits, sends the form's own save, closes, and says what the server said", async () => {
  const { s, form, held } = make("commit");
  assert.equal(held.waits(), "not-loaded");
  await form.load();
  assert.equal(held.waits(), "clean");
  assert.equal(held.begin(), false, "nothing to confirm");
  form.field("merge-queue.squash").pick(true);
  assert.equal(held.begin(), true);
  assert.ok(held.confirming());
  held.cancel();
  assert.ok(!held.confirming() && form.dirty(), "Cancel keeps the edit");
  held.begin();
  assert.deepEqual(await held.confirm(), { status: "saved", notes: ["Committed on master."] });
  assert.deepEqual(s.commits, [{ "merge-queue.squash": true, "merge-queue.delete-branches": true, "merge-queue.checks": [{ id: "unit", maxMin: 10 }] }], "one commit, the whole file");
  assert.ok(!held.confirming() && !form.dirty());
  assert.deepEqual(held.said(), ["Committed on master."]);
  form.field("merge-queue.delete-branches").pick(false);
  assert.equal(held.said(), null, "an edit makes it old news");
});

test("a project that lands on its host: the save opens a pull request, said in the server's words", async () => {
  const { s, form, held } = make("pr");
  await form.load();
  form.field("merge-queue.delete-branches").pick(false);
  held.begin();
  assert.deepEqual(await held.confirm(), { status: "saved", notes: ["Opened a pull request for the change."] });
  assert.equal(s.commits.length, 1);
});

test("while a branch is checking the save waits: the file is unchanged, the edit leaves the hold, and the form locks", async () => {
  const { s, form, held } = make("waits");
  await form.load();
  form.field("merge-queue.squash").pick(true);
  held.begin();
  const out = await held.confirm();
  assert.equal(out.status, "saved");
  assert.deepEqual(s.commits, [], "nothing committed yet");
  assert.equal(s.waiting?.["merge-queue.squash"], true, "the change waits on the server");
  assert.ok(!form.dirty(), "the form shows the file as it is; the waiting change is the server's now");
  assert.equal(form.field("merge-queue.squash").disabled(), "A save is waiting for a branch's check.");
  assert.equal(held.waits(), "locked");
});

test("an uncommitted edit in the project folder: the read locks the form; a refusal keeps the edit in the server's words", async () => {
  const { s, form, held } = make("uncommitted");
  await form.load();
  assert.equal(form.field("merge-queue.squash").disabled(), "The project folder has an uncommitted edit.");
  assert.equal(held.begin(), false);
  // The folder was clean when the confirm opened and changed before it was sent: the server refuses.
  s.uncommitted = false;
  await form.load();
  form.field("merge-queue.squash").pick(true);
  held.begin();
  s.uncommitted = true;
  const out = await held.confirm();
  assert.equal(out.status, "refused");
  assert.match((out as { message: string }).message, /uncommitted edit/);
  assert.ok(form.dirty(), "the edit waits");
  assert.equal(form.error()?.message, "The project folder has an uncommitted edit: commit or discard it first. Nothing was saved.");
});

test("a time limit that isn't one holds it: the confirm doesn't open, and nothing is sent", async () => {
  const { s, form, held } = make("commit");
  await form.load();
  form.field("merge-queue.checks").pick([{ id: "unit", maxMin: "1e" }]);
  assert.equal(form.problem(), "Merge Queue: Unit tests' time limit must be a whole number of minutes.");
  assert.equal(held.waits(), "invalid");
  assert.equal(held.begin(), false);
  assert.deepEqual(await held.confirm(), { status: "skipped", why: "invalid" });
  assert.deepEqual(s.commits, []);
});

test("the held form is the close-hold's, never the footer's: Save Changes doesn't write it, closing discards it", async () => {
  const { heldEdits, gatedForms, saveAllDrafts, resetAllDrafts, joinHold, joinFooter } = await import("./settings-draft");
  const { s, form } = make("commit");
  assert.throws(() => joinFooter(form), /not with the footer/);
  joinHold(form);
  await form.load();
  assert.ok(!gatedForms().some((g) => g.label === "Merge Queue"));
  assert.deepEqual(heldEdits().filter((h) => h.label === "Merge Queue"), []);
  form.field("merge-queue.squash").pick(true);
  assert.deepEqual(heldEdits().filter((h) => h.label === "Merge Queue").length, 1);
  await saveAllDrafts();
  assert.deepEqual(s.commits, [], "Save Changes never writes it");
  resetAllDrafts();
  assert.ok(!form.dirty(), "closing the dialog drops it");
  assert.throws(() => createForm({ ...form.spec, save: "staged" }, server("commit").t, plainCells), /saves own-confirm, but its form/, "a form saves as its settings are declared to");
  assert.throws(() => joinHold({ ...form, saves: "staged" }), /not by its screen's own confirm/);
});
