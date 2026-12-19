// Settings → Decisions' live wiring (src/lib/decisions-draft.ts createDecisionsLive): both forms, the source the
// views and editors read, and the three declared actions, driven over a fake transport and stand-in announce/reads.
// Each case is one break the desk found in the real wiring (V4), and the failed-read words (V1) and None (V3).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DecisionKeyInfo, DecisionProbeResult, DecisionSaveResult, DecisionSettings, DecisionSettingsInfo, DelegateOptions } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { createDecisionsLive, decisionsFormOptions } from "./decisions-draft";
import { cancelKeyEdit, checkAgainOptions } from "./decisions-screen";
import { DECISIONS_KEY_FORM } from "./settings-forms/decisions";
import { plainCells } from "./settings-kit/cells";

const HAIKU = { backend: "claude-code" as const, model: "claude-haiku-5-5", effort: "low" };

const defaults = (): DecisionSettings => ({
  version: 1,
  jev: { enabled: true },
  fallback: null,
  features: { attention: false, tags: false, reconcile: true },
  exclusions: [],
  neverSendTui: false,
});
const infoOf = (doc: DecisionSettings, key: DecisionKeyInfo, chain: DecisionSettingsInfo["chain"]): DecisionSettingsInfo => ({
  settings: doc,
  defaults: defaults(),
  key,
  chain,
  suggestions: [],
  backends: [],
  file: "/tmp/decisions.json",
});
const OPTIONS: DelegateOptions = { backends: [] };
const READY = { ready: true, providers: [{ id: "jev" as const, label: "Jev", state: "ok" as const }] };

interface ServerOpts {
  doc?: Partial<DecisionSettings>;
  key?: DecisionKeyInfo;
  chainReady?: boolean;
  getFails?: boolean;
  putHangs?: boolean;
  rejectKey?: boolean;
  removeFails?: boolean;
  probeFails?: boolean;
  warnings?: string[];
}

function server(o: ServerOpts = {}) {
  const s = {
    doc: { ...defaults(), ...(o.doc ?? {}) } as DecisionSettings,
    key: o.key ?? ({ present: false, status: "absent" } as DecisionKeyInfo),
    chain: (o.chainReady ? READY : { ready: false, providers: [] }) as DecisionSettingsInfo["chain"],
    calls: [] as string[],
    puts: [] as DecisionSettings[],
    keyPuts: [] as string[],
    keyFail: (o.rejectKey ? 422 : null) as 422 | 500 | null,
    warnings: [...(o.warnings ?? [])],
  };
  const info = (): DecisionSettingsInfo => infoOf(s.doc, s.key, s.chain);
  const probe = (): DecisionProbeResult => ({ ok: true, provider: "jev", latencyMs: 400, chain: READY });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    s.calls.push(`${method} ${path}`);
    if (path === "/api/settings/decisions" && method === "GET") {
      if (o.getFails) return Response.json({ error: "boom" }, { status: 500 });
      return Response.json(info());
    }
    if (path === "/api/settings/decisions" && method === "PUT") {
      if (o.putHangs) return new Promise<never>(() => {});
      const body = JSON.parse(String(req?.body)) as DecisionSettings;
      s.puts.push(body);
      s.doc = body;
      return Response.json({ ...info(), warnings: s.warnings } satisfies DecisionSaveResult);
    }
    if (path === "/api/settings/decisions/key" && method === "PUT") {
      const { key } = JSON.parse(String(req?.body)) as { key: string };
      s.keyPuts.push(key);
      if (s.keyFail === 422) return Response.json({ present: false, status: "rejected", message: "invalid api key." }, { status: 422 });
      if (s.keyFail === 500) return Response.json({ error: "The server isn't reachable" }, { status: 500 });
      s.key = { present: true, last4: key.slice(-4), source: "file", status: "ok" };
      return Response.json(s.key);
    }
    if (path === "/api/settings/decisions/key" && method === "DELETE") {
      if (o.removeFails) return Response.json({ error: "The server isn't reachable" }, { status: 500 });
      s.key = { present: false, status: "absent" };
      return Response.json(s.key);
    }
    if (path === "/api/settings/decisions/probe" && method === "POST") {
      if (o.probeFails) return Response.json({ error: "probe broke" }, { status: 500 });
      return Response.json(probe());
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t, info };
}

function liveFor(o: ServerOpts = {}) {
  const { s, t, info } = server(o);
  const announces: string[] = [];
  let infoReads = 0;
  let optionReads = 0;
  const live = createDecisionsLive({
    transport: t,
    cells: plainCells,
    announce: (w) => announces.push(w),
    readInfo: async () => {
      infoReads++;
      return info();
    },
    readOptions: async () => {
      optionReads++;
      return OPTIONS;
    },
  });
  return { s, t, live, announces, reads: () => ({ infoReads, optionReads }) };
}

test("opening the screen reads both forms, the info and the model list; nothing before open", async () => {
  const { s, live, reads } = liveFor();
  assert.deepEqual(reads(), { infoReads: 0, optionReads: 0 }, "nothing is read before the screen opens");
  assert.deepEqual(s.calls, [], "no request is sent before the screen opens");
  await live.open();
  assert.deepEqual(reads(), { infoReads: 1, optionReads: 1 }, "the info and the model list are read on open");
  assert.ok(s.calls.filter((c) => c === "GET /api/settings/decisions").length >= 2, "both forms read on open");
  assert.deepEqual(live.source.forms(), [live.staged, live.keyForm], "the source carries the page's forms, staged first");
});

test("a failed read says nothing under Test Decisions, never the server's raw words (V1)", async () => {
  const { live } = liveFor({ getFails: true });
  await live.open();
  assert.equal(live.staged.loadError(), "boom", "the form's read failed with the server's word");
  assert.equal(live.actions.test.disabled(), "", "the button is off with no line of its own, never the server's text");
  assert.ok(!String(live.actions.test.disabled()).includes("boom"));
});

test("Test Decisions posts to /api/settings/decisions/probe and is held when nobody can answer", async () => {
  const { s, live } = liveFor({ chainReady: false });
  await live.open();
  assert.equal(live.actions.test.disabled(), "Nobody can answer right now.", "nobody can answer: it is off with the screen's words");
  s.chain = READY;
  await live.open();
  assert.equal(live.actions.test.disabled(), null, "someone can answer: it is on");
  const out = await live.actions.test.press(() => Promise.resolve(true));
  assert.equal(out.status, "saved");
  assert.ok(s.calls.includes("POST /api/settings/decisions/probe"), `probe route called: ${s.calls.join(", ")}`);
  assert.equal(live.source.probe()?.latencyMs, 400, "the probe answer is the source's");
});

test("Save Key saves through the key form, is held for a bad key, and a saved key is announced", async () => {
  const { s, live, announces } = liveFor();
  await live.open();
  const field = live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; text(): string };
  field.input("short");
  assert.equal(live.actions.saveKey.disabled(), "That doesn't look like a Jev key.", "a bad key holds Save Key");
  field.input(`ts_${"a".repeat(32)}`);
  assert.equal(live.actions.saveKey.disabled(), null, "a valid key lets Save Key run");
  const out = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(out.status, "saved");
  assert.deepEqual(s.keyPuts, [`ts_${"a".repeat(32)}`], "Save Key saves through the key form's write");
  assert.ok(s.calls.includes("PUT /api/settings/decisions/key"));
  assert.equal((live.keyForm.field("decisions.jev-key" as never) as unknown as { atOnce(): { state: string } | null }).atOnce()?.state, "saved");
  assert.deepEqual(announces, ["Jev key saved."], "a saved key is announced through the passed announce");
});

test("a refused key save announces nothing", async () => {
  const { live, announces } = liveFor({ rejectKey: true });
  await live.open();
  (live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void }).input(`ts_${"a".repeat(32)}`);
  const out = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(out.status, "refused");
  assert.match(live.keyForm.error()?.message ?? "", /^Jev didn't accept that key, so it wasn't saved\. invalid api key\.$/);
  assert.deepEqual(announces, [], "no announcement on a refusal");
});

test("Remove Key calls DELETE, announces removed, and a failed Remove says the key is still stored", async () => {
  const { s, live, announces } = liveFor({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
  await live.open();
  const out = await live.actions.removeKey.press(() => Promise.resolve(true));
  assert.equal(out.status, "saved");
  assert.ok(s.calls.includes("DELETE /api/settings/decisions/key"), `DELETE route called: ${s.calls.join(", ")}`);
  assert.equal(s.key.present, false, "the stored key is gone");
  assert.deepEqual(announces, ["Jev key removed."], "removing a key is announced through the passed announce");

  const failed = liveFor({ key: { present: true, last4: "ab12", source: "file", status: "ok" }, removeFails: true });
  await failed.live.open();
  const bad = await failed.live.actions.removeKey.press(() => Promise.resolve(true));
  assert.equal(bad.status, "failed");
  assert.equal(failed.live.actions.removeKey.error()?.message, "The server isn't reachable. The key is still stored.");
  assert.deepEqual(failed.announces, [], "a failed Remove announces nothing");
});

test("V2: a refused key (422) keeps the typed key in the box, and Save Key sends that same text again", async () => {
  const { s, live, announces } = liveFor({ rejectKey: true });
  await live.open();
  const field = live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; text(): string };
  const key = `ts_${"a".repeat(32)}`;
  field.input(key);
  const bad = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(bad.status, "refused");
  assert.equal(field.text(), key, "the refused key stays in the box");
  assert.deepEqual(s.keyPuts, [key], "the first Save Key sent the typed key");
  assert.deepEqual(announces, [], "a refused key announces nothing");
  s.keyFail = null;
  const good = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(good.status, "saved");
  assert.deepEqual(s.keyPuts, [key, key], "Save Key again sends the same typed text");
  assert.deepEqual(announces, ["Jev key saved."], "the retry lands and announces");
});

test("V2: a failed key save (500) keeps the typed key in the box, and Save Key sends that same text again", async () => {
  const { s, live, announces } = liveFor();
  await live.open();
  const field = live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; text(): string };
  const key = `ts_${"a".repeat(32)}`;
  field.input(key);
  s.keyFail = 500;
  const bad = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(bad.status, "failed");
  assert.equal(field.text(), key, "the key stays in the box after a failed save");
  assert.deepEqual(announces, [], "a failed key save announces nothing");
  s.keyFail = null;
  const good = await live.actions.saveKey.press(() => Promise.resolve(true));
  assert.equal(good.status, "saved");
  assert.deepEqual(s.keyPuts, [key, key], "Save Key again sends the same typed text");
  assert.deepEqual(announces, ["Jev key saved."], "the retry lands and announces");
});

test("the key area is locked while the staged form saves", async () => {
  const { live } = liveFor({ putHangs: true });
  await live.open();
  (live.staged.field("decisions.attention" as never) as unknown as { pick(v: unknown): void }).pick(true);
  void live.staged.save();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(live.staged.saving(), true, "the staged form is saving");
  const keyField = live.keyForm.field("decisions.jev-key" as never) as unknown as { disabled(): string | null };
  assert.equal(keyField.disabled(), "Saving…", "the key area is locked while the staged form saves");
  assert.equal(live.actions.removeKey.disabled(), "Saving…", "Remove Key waits on the same lock");
});

test("the live page shows a save's notes by section", async () => {
  const featureNote = "Nothing can answer. The features stay unavailable and send nothing until one is.";
  const otherNote = "Open chats pick it up at their next message.";
  const { s, live } = liveFor({ warnings: [featureNote, otherNote] });
  await live.open();
  (live.staged.field("decisions.message-labels" as never) as unknown as { pick(v: unknown): void }).pick(true);
  const out = await live.staged.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(out.status === "saved" && out.notes, [otherNote], "the rest are the form's own save notes");
  assert.deepEqual(s.puts.length, 1);
  const notes = live.source.notes();
  assert.deepEqual(notes?.features, [featureNote], "the features' note is placed under the switches");
});

test("a saved fallback can be set back to None (V3): the None card picks null over a saved model", async () => {
  const { s, live } = liveFor({ doc: { fallback: HAIKU } });
  await live.open();
  const field = live.staged.field("decisions.fallback" as never);
  assert.deepEqual(field.value(), HAIKU, "the saved model is the field's value");
  // Kit's chooseNone on the None card picks null when a model is held (src/components/form/model-row.tsx).
  field.pick(null);
  assert.equal(field.value(), null, "picking the None card sets the model field to none");
  const out = await live.staged.save();
  assert.equal(out.status, "saved");
  assert.equal(s.puts[0]!.fallback, null, "saving writes fallback null");
  assert.equal(s.doc.fallback, null, "the owner reads the saved null");
});

test("the key form's available option holds decisions.jev-key off only while the key comes from SOVA_JEV_KEY (contract change 28)", async () => {
  const env = liveFor({ key: { present: true, last4: "ab12", source: "env", status: "unverified" }, chainReady: true });
  await env.live.open();
  const keyField = env.live.keyForm.field("decisions.jev-key" as never) as unknown as { disabled(): string | null };
  assert.equal(
    keyField.disabled(),
    "The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here.",
    "available false gives the declaration's own reason",
  );
  assert.equal(env.live.actions.test.disabled(), null, "Test Decisions stays available with an environment key");
  const file = liveFor({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
  await file.live.open();
  assert.equal((file.live.keyForm.field("decisions.jev-key" as never) as unknown as { disabled(): string | null }).disabled(), null, "a stored file key leaves the key field available");
  const fromEnv = decisionsFormOptions(() => true)(DECISIONS_KEY_FORM, () => []);
  assert.equal(fromEnv.available?.("jev-key-not-from-env"), false, "the declared condition is off while the key comes from SOVA_JEV_KEY");
  const fromFile = decisionsFormOptions(() => false)(DECISIONS_KEY_FORM, () => []);
  assert.equal(fromFile.available?.("jev-key-not-from-env"), true, "on for a key from the file");
});

test("leaving and reopening the screen clears the Test Decisions result, the last save's notes and the key box's typed text", async () => {
  const { s, live } = liveFor({ chainReady: true });
  await live.open();
  await live.actions.test.press(() => Promise.resolve(true));
  assert.ok(live.source.probe() !== null, "the probe result is shown");
  const keyField = live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; text(): string };
  keyField.input(`ts_${"a".repeat(32)}`);
  assert.equal(keyField.text(), `ts_${"a".repeat(32)}`, "the key box holds the typed text");
  s.warnings = ["Nothing can answer. The features stay unavailable and send nothing until one is."];
  (live.staged.field("decisions.message-labels" as never) as unknown as { pick(v: unknown): void }).pick(true);
  await live.staged.save();
  assert.ok(live.source.notes() !== null, "the last save's notes are shown");

  live.close();
  assert.equal(live.source.probe(), null, "leaving clears the Test Decisions result");
  assert.equal(live.source.notes(), null, "leaving clears the last save's notes");
  assert.equal(keyField.text(), "", "leaving clears the key box's typed text");

  await live.open();
  assert.equal(live.source.probe(), null, "reopening shows no Test Decisions result");
  assert.equal(live.source.notes(), null, "reopening shows no old notes");
  const reopened = live.keyForm.field("decisions.jev-key" as never) as unknown as { text(): string };
  assert.equal(reopened.text(), "", "reopening starts with an empty key box");
});

test("a failing Test Decisions route says its reason once (the result line only; the action carries no error of its own)", async () => {
  const { live } = liveFor({ chainReady: true, probeFails: true });
  await live.open();
  const out = await live.actions.test.press(() => Promise.resolve(true));
  assert.equal(out.status, "skipped");
  assert.equal(live.source.probe(), null);
  assert.match(live.source.probeError() ?? "", /probe broke/);
  assert.equal(live.actions.test.error(), null, "the button row draws no second copy of the reason");
});

test("removing a saved key clears the earlier save's 'Saved.' line under the key box", async () => {
  const { live } = liveFor();
  await live.open();
  const field = live.keyForm.field("decisions.jev-key" as never) as unknown as {
    input(raw: string): void;
    atOnce(): { state: string } | null;
  };
  field.input(`ts_${"a".repeat(32)}`);
  assert.equal((await live.actions.saveKey.press(() => Promise.resolve(true))).status, "saved");
  assert.equal(field.atOnce()?.state, "saved", "the save lands with its Saved. line");
  assert.equal((await live.actions.removeKey.press(() => Promise.resolve(true))).status, "saved");
  assert.equal(field.atOnce(), null, "the box comes back with no earlier Saved. line");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(live.source.info()?.key.present, false, "the key is gone");
});

test("Remove Key asks its declared question through the action first; a no sends nothing and closes the confirm", async () => {
  const { s, live } = liveFor({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
  await live.open();
  let answer!: (yes: boolean) => void;
  const pending = live.actions.removeKey.press(() => new Promise<boolean>((resolve) => (answer = resolve)));
  assert.equal(
    live.actions.removeKey.asking()?.question,
    "The stored key is deleted from this machine. Jev stays switched on but can't answer until you save another.",
    "the declaration's own question is open on the action (Kit item 65)",
  );
  answer(false);
  assert.deepEqual(await pending, { status: "skipped", why: "clean" });
  assert.equal(live.actions.removeKey.asking(), null, "the confirm closes when answered");
  assert.equal(s.key.present, true, "a no deletes nothing");
  assert.ok(!s.calls.includes("DELETE /api/settings/decisions/key"), "a no sends no DELETE");
});

test("a removal that lands clears its open confirm (Kit item 65) and announces once", async () => {
  const { s, live, announces } = liveFor({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
  await live.open();
  const pending = live.actions.removeKey.press(() => Promise.resolve(true));
  assert.ok(live.actions.removeKey.asking() !== null, "the question is open while it is asked");
  assert.equal((await pending).status, "saved");
  assert.equal(live.actions.removeKey.asking(), null, "the confirm is closed once the ask is answered");
  assert.equal(s.key.present, false, "the key is deleted");
  assert.deepEqual(announces, ["Jev key removed."], "removed is announced once");
});

test("Cancel in the key box discards what was typed and closes the box", async () => {
  const { live } = liveFor();
  await live.open();
  const field = live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; text(): string };
  field.input(`ts_${"a".repeat(32)}`);
  let editing = true;
  cancelKeyEdit(live.keyForm, { editing: () => editing, setEditing: (v: boolean) => (editing = v) });
  assert.equal(field.text(), "", "Cancel discards the typed key");
  assert.equal(editing, false, "Cancel closes the box");
});

test("a save that lands re-reads the info (the chip and chain line follow the answer)", async () => {
  const { live, reads } = liveFor();
  await live.open();
  assert.equal(reads().infoReads, 1);
  (live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void }).input(`ts_${"a".repeat(32)}`);
  assert.equal((await live.actions.saveKey.press(() => Promise.resolve(true))).status, "saved");
  assert.ok(reads().infoReads >= 2, "the info was read again after the save landed");
});

test("Check Again reads the model list again through the source", () => {
  let reads = 0;
  checkAgainOptions({ readOptions: async () => void reads++ } as never);
  assert.equal(reads, 1, "Check Again called the source's readOptions");
});
