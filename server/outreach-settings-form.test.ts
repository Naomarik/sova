// Run: pnpm test -- server/outreach-settings-form.test.ts
// Settings → Outreach's own form (OUTREACH_FORM, src/lib/settings-forms/outreach.ts) over the real route in-process
// (the app with the outreach routes mounted by outreach-test-fixtures): the staged save writes the socket, a label, an
// added number and All peers, re-read through the owner's readOutreachState; a server refusal arrives in the form in
// the server's words. Desk 3's own test, kept here beside the routes it drives.
// Time (R6): 2.2 s fresh alone at load 30; most of it is importing ./outreach-test-fixtures (the org and outreach
// routes' graph, orgs, Hono) once for the in-process app, as settings-r2-outreach's app import is. Over the 2 s target
// for that cause, under the 5 s ceiling.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { app, cleanup } from "./outreach-test-fixtures";
import type { Transport } from "../shared/settings-kit";
import { OUTREACH_FORM } from "../src/lib/settings-forms/outreach";
import { createForm } from "../src/lib/settings-kit/form";
import { plainCells } from "../src/lib/settings-kit/cells";
import { labelPart, SENDER_SOCKET } from "../src/lib/outreach-parts";

const { setSenderClientOptionsForTest } = await import("./outreach/whatsapp");
const { readOutreachState } = await import("./outreach/settings");
setSenderClientOptionsForTest({ connect: () => { throw new Error("no sender here"); }, retryMs: 0 });

after(async () => {
  setSenderClientOptionsForTest({});
  await cleanup();
});

const t: Transport = async (path, init) => app.request(path, init);
const pick = (form: { field(id: never): unknown }, id: string, v: unknown) => (form.field(id as never) as { pick(x: unknown): void }).pick(v);
const part = (form: { part(id: never, spec: never): unknown }, id: string, spec: unknown) => form.part(id as never, spec as never) as { input(v: string): void; value(): unknown; problem(): string | null };

test("OUTREACH_FORM saves sender socket, label, a number and All peers over the real route; readOutreachState sees them", async () => {
  const form = createForm(OUTREACH_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  assert.equal(form.problem(), null);
  pick(form, "outreach.sender", { local: {} });
  part(form, "outreach.sender", SENDER_SOCKET).input("/srv/wa/sender.sock");
  part(form, "outreach.labels", labelPart("local")).input("Front desk");
  pick(form, "outreach.numbers", [{ id: "office", socket: "/srv/wa/office/sender.sock" }]);
  pick(form, "outreach.accept-from", "all");
  assert.ok(form.dirty());
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(form.error(), null);
  assert.equal(form.dirty(), false);
  const { file, problem } = readOutreachState();
  assert.equal(problem, undefined);
  assert.deepEqual(file.sender, { local: { socket: "/srv/wa/sender.sock" } });
  assert.deepEqual(file.labels, { local: "Front desk" });
  assert.deepEqual(file.numbers, [{ id: "office", socket: "/srv/wa/office/sender.sock" }]);
  assert.equal(file.acceptFrom, "all");
});

test("a server refusal reaches the form in the server's words and leaves the saved file as it was", async () => {
  const before = readOutreachState().file;
  const form = createForm(OUTREACH_FORM, t, plainCells);
  await form.load();
  pick(form, "outreach.accept-from", ["not a stable id"]);
  assert.equal(form.problem(), null, "the client check lets this reach the server");
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.match(form.error()?.message ?? "", /acceptFrom must be "all" or a list of StableIDs/);
  assert.ok(form.dirty(), "the edit stays for the person to fix");
  const after = readOutreachState().file;
  assert.deepEqual(after, before);
});
