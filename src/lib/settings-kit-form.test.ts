// The Settings kit's form (src/lib/settings-kit/form.ts): the field model and the page's two save functions,
// staged ("with the footer") and immediate ("at once"), driven over a fake server through the kit's own transport
// helpers (src/lib/settings-kit/http.ts), with plain cells. Real declarations: Hand-off defaults' limits (numbers
// with a rule and a scale, a switch they depend on) and General's Recent count (an immediate number).
import assert from "node:assert/strict";
import { test } from "node:test";
import { problemOf } from "../../shared/form-rules";
import { BATON_RULES } from "../../shared/baton-limits";
import { declOf, settingsList, type Setting } from "../../shared/settings/index";
import { fact, setting } from "../../shared/settings/declare";
import { knowDeclarations } from "./settings-kit/declarations";
import type { FormRead, FormSpec, SettingOnlyId, Transport, Values } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm, formDrawn, labelled, parseTyped } from "./settings-kit/form";
import { route, readRoute } from "./settings-kit/http";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

const MB = 1024 * 1024;
type Org = "organizations.messages-max" | "organizations.photos" | "organizations.photo-mb";
const ORG: readonly Org[] = ["organizations.messages-max", "organizations.photos", "organizations.photo-mb"];

/** A server holding one document, refusing what its rules refuse in their words; `writes` is every body it took. */
function fakeServer(initial: Record<string, unknown>, rules: Record<string, (v: unknown) => string | null> = {}) {
  const state = { doc: { ...initial }, writes: [] as Record<string, unknown>[], hold: null as Promise<void> | null };
  const t: Transport = async (path, init) => {
    if (!init?.method) return Response.json(state.doc);
    await state.hold;
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    for (const [k, rule] of Object.entries(rules)) {
      const why = rule(body[k]);
      if (why) return Response.json({ error: why }, { status: 400 });
    }
    state.writes.push(body);
    state.doc = { ...body };
    return Response.json(state.doc);
  };
  return { state, t };
}

function specOf<Ids extends SettingOnlyId>(ids: readonly Ids[], save: FormSpec<Ids>["save"], label = "Hand-off defaults"): FormSpec<Ids> {
  const toRead = (doc: Record<string, unknown>): FormRead<Ids> => ({ values: Object.fromEntries(ids.map((id) => [id, doc[id]])) as Values<Ids> });
  return {
    screen: ids[0]!.slice(0, ids[0]!.indexOf(".")) as FormSpec<Ids>["screen"],
    label,
    save,
    settings: ids,
    read: async (t) => toRead(await readRoute<Record<string, unknown>>(t, "/api/x")),
    async write(t, next) {
      const a = await route<Record<string, unknown>>(t, "/api/x", { method: "PUT", body: next });
      return a.ok ? { ok: true, read: toRead(a.body) } : { ok: false, outcome: a.outcome, message: a.message, partial: false, status: a.status };
    },
  };
}

const orgDoc = () => ({ "organizations.messages-max": 60, "organizations.photos": true, "organizations.photo-mb": 5 * MB });
const mbRule = { "organizations.photo-mb": (v: unknown) => (typeof v === "number" ? problemOf(BATON_RULES.mb, v / MB) : "bad") };

test("a box keeps what was typed; a value its rule refuses is the field's problem in the shared rule's words, and Save waits", async () => {
  const { state, t } = fakeServer(orgDoc(), mbRule);
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  const mb = form.field("organizations.photo-mb");
  assert.equal(mb.text(), "5", "a stored value shows in the units it is typed in");
  for (const raw of ["", "1e", "-", "11", " 2.5"]) {
    mb.input(raw);
    assert.equal(mb.text(), raw, "kept exactly as typed");
    assert.equal(mb.value(), undefined);
    assert.equal(mb.problem(), problemOf(BATON_RULES.mb, raw), "the shared rule's own words");
    assert.equal(form.problem(), `Hand-off defaults: ${problemOf(BATON_RULES.mb, raw)}`);
    assert.ok(mb.dirty() && form.dirty());
    assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  }
  assert.equal(state.writes.length, 0, "nothing was written");
  mb.input("7");
  assert.equal(mb.problem(), null);
  assert.equal(mb.value(), 7 * MB, "stored = typed × scale");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(state.doc["organizations.photo-mb"], 7 * MB);
  assert.ok(!form.dirty(), "clean once saved");
  assert.equal(mb.text(), "7");
});

test("staged: the save reads afresh and rebases, so a setting the person left alone is written with what the server has now", async () => {
  const { state, t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  form.field("organizations.photo-mb").input("3");
  state.doc["organizations.messages-max"] = 99; // a TUI edit, a peer's sync
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(state.writes, [{ "organizations.messages-max": 99, "organizations.photos": true, "organizations.photo-mb": 3 * MB }]);
  assert.equal(form.field("organizations.messages-max").text(), "99", "the untouched field follows the server");
});

test("staged: an edit the server already has writes nothing; a clean form is skipped", async () => {
  const { state, t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
  form.field("organizations.messages-max").input("80");
  state.doc["organizations.messages-max"] = 80;
  assert.equal((await form.save()).status, "saved");
  assert.equal(state.writes.length, 0);
  assert.ok(!form.dirty());
});

test("staged: a refusal answers in the server's words, keeps the edit, and holds the form's error until the next edit", async () => {
  const { state, t } = fakeServer(orgDoc(), { "organizations.messages-max": () => "Message limit can't be changed while a session runs." });
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  const max = form.field("organizations.messages-max");
  max.input("70");
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: "Message limit can't be changed while a session runs.", partial: false, http: 400 });
  assert.equal(form.error()?.message, "Message limit can't be changed while a session runs.");
  assert.equal(max.text(), "70", "the edit stays");
  assert.equal(state.writes.length, 0);
  max.input("71");
  assert.equal(form.error(), null, "an edit clears it");
});

test("staged: every field waits while a save runs and before the first read; a second press is skipped as busy", async () => {
  const { state, t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  assert.equal(form.field("organizations.photos").disabled(), "Not read yet.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "not-loaded" });
  await form.load();
  let release!: () => void;
  state.hold = new Promise((r) => (release = r));
  form.field("organizations.photos").pick(false);
  const first = form.save();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(form.saving(), true);
  assert.equal(form.field("organizations.messages-max").disabled(), "Saving…");
  assert.deepEqual(await form.save(), { status: "skipped", why: "busy" });
  release();
  assert.equal((await first).status, "saved");
  assert.equal(form.field("organizations.messages-max").disabled(), null);
});

test("a declared condition: Largest photo waits, in its declaration's words, while photos are off in the draft", async () => {
  const { t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  const mb = form.field("organizations.photo-mb");
  assert.equal(mb.disabled(), null);
  form.field("organizations.photos").pick(false);
  assert.equal(mb.disabled(), (declOf("organizations.photo-mb") as Setting<number>).enabledWhen!.because);
});

test("item 11: visibleWhen is transitive: a row is shown only while its condition holds and the declaration it names is shown", async () => {
  const { t } = fakeServer({ "experimental.probe-mid": true, "experimental.probe-leaf": false });
  // A test-only chain: leaf -> mid -> outside probe fact.
  const rootDecl = fact({ id: "mesh.probe-on", label: "Probe on", source: "probe" });
  const midDecl = setting<boolean>({
    id: "experimental.probe-mid" as never,
    kind: "switch",
    label: "Mid",
    default: true,
    store: "decisions",
    key: "probeMid",
    save: "staged",
    visibleWhen: { setting: "mesh.probe-on", equals: true, because: "Turn the probe on first." },
    followers: [{ context: "decisions", when: "next-check", by: ["server/x.ts"] }],
  } as never);
  const leafDecl = setting<boolean>({
    id: "experimental.probe-leaf" as never,
    kind: "switch",
    label: "Leaf",
    default: false,
    store: "decisions",
    key: "probeLeaf",
    save: "staged",
    visibleWhen: { setting: "experimental.probe-mid", equals: true, because: "Turn Mid on first." },
    followers: [{ context: "decisions", when: "next-check", by: ["server/x.ts"] }],
  } as never);
  knowDeclarations({ "mesh.probe-on": rootDecl, "experimental.probe-mid": midDecl as never, "experimental.probe-leaf": leafDecl as never });
  let on = true;
  const form = createForm(specOf(["experimental.probe-mid", "experimental.probe-leaf"] as never, "staged"), t, plainCells, { outside: (id) => (id === "mesh.probe-on" ? on : undefined) });
  await form.load();
  const mid = form.field("experimental.probe-mid" as never);
  const leaf = form.field("experimental.probe-leaf" as never);
  assert.equal(mid.shown(), true);
  assert.equal(leaf.shown(), true);
  mid.pick(false);
  assert.equal(mid.shown(), true, "its own condition still holds");
  assert.equal(leaf.shown(), false, "the declaration its condition names is hidden, so it is too");
  mid.pick(true);
  assert.equal(leaf.shown(), true);
  // The outside answer changes between two reads: the form asks again on each read.
  on = false;
  await form.load();
  assert.equal(mid.shown(), false, "mid's condition failed on the new read");
  assert.equal(leaf.shown(), false, "leaf follows mid through the chain");
  on = true;
  await form.load();
  assert.equal(mid.shown(), true);
  assert.equal(leaf.shown(), true);
});

test("item 11: Mesh's real chain: mesh.on hides sync-logins, and sync-logins' draft hides subscriptions; outside is asked again on each read", async () => {
  const decls = ["mesh.sync-logins", "mesh.subscriptions"] as const;
  const { t } = fakeServer({ "mesh.sync-logins": true, "mesh.subscriptions": "all" });
  let meshOn = true;
  const form = createForm(specOf(decls, "staged"), t, plainCells, { outside: (id) => (id === "mesh.on" ? meshOn : undefined) });
  await form.load();
  const logins = form.field("mesh.sync-logins");
  const subs = form.field("mesh.subscriptions");
  assert.equal(declOf("mesh.on")?.kind, "fact", "mesh.on is a declared fact");
  assert.equal(declOf("mesh.sync-logins")?.visibleWhen?.setting, "mesh.on");
  assert.equal(declOf("mesh.subscriptions")?.visibleWhen?.setting, "mesh.sync-logins");
  assert.equal(logins.shown(), true);
  assert.equal(subs.shown(), true);
  logins.pick(false);
  assert.equal(logins.shown(), true, "Logins itself still shows while the mesh is on");
  assert.equal(subs.shown(), false, "subscriptions hides while the draft Logins switch is off");
  logins.pick(true);
  assert.equal(subs.shown(), true);
  meshOn = false;
  await form.load();
  assert.equal(logins.shown(), false, "the mesh is off on the new read");
  assert.equal(subs.shown(), false, "subscriptions follows Logins through the chain");
  meshOn = true;
  await form.load();
  assert.equal(logins.shown(), true, "on again on the next read");
  assert.equal(subs.shown(), true);
});

test("item 11: no declaration's visibleWhen chain loops (a cycle is refused by a rule test)", () => {
  for (const d of settingsList()) {
    const seen = new Set([d.id]);
    let c = d.visibleWhen;
    while (c) {
      assert.ok(!seen.has(c.setting), `${d.id}: visibleWhen loops through ${c.setting}`);
      seen.add(c.setting);
      c = declOf(c.setting)?.visibleWhen;
    }
  }
});

test("item 11: available: FormOptions.available answers it (required when a setting declares available); disabled() gives its because", async () => {
  const id = "general.agent-cpu" as const;
  const { t } = fakeServer({ [id]: 2 });
  assert.throws(() => createForm(specOf([id], "immediate"), t, plainCells), /general\.agent-cpu is available only when agent-cpu holds: give the form available/);
  let can = false;
  const form = createForm(specOf([id], "immediate"), t, plainCells, { available: (when) => when === "agent-cpu" && can });
  await form.load();
  const decl = declOf(id) as Setting<number | null>;
  assert.equal(decl.available!.because, "This computer can't limit the agents' CPU.");
  assert.equal(form.field(id).disabled(), decl.available!.because);
  assert.equal(form.field(id).value(), 2, "it still holds its value");
  can = true;
  assert.equal(form.field(id).disabled(), null, "read live, as outside is");
});

test("Discard goes back to what was read; reset forgets the read, and a load after it reads afresh", async () => {
  const { state, t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  form.field("organizations.photo-mb").input("1e");
  form.field("organizations.photos").pick(false);
  form.discard();
  assert.ok(!form.dirty());
  assert.equal(form.field("organizations.photo-mb").text(), "5");
  form.field("organizations.photo-mb").toDefault();
  assert.equal(form.field("organizations.photo-mb").value(), (declOf("organizations.photo-mb") as Setting<number>).default);
  form.reset();
  assert.equal(form.loaded(), false);
  state.doc["organizations.messages-max"] = 12;
  await form.load();
  assert.equal(form.field("organizations.messages-max").text(), "12");
  assert.ok(!form.dirty());
});

test("a read again while edits wait keeps the edits, and every field left alone follows the server", async () => {
  const { state, t } = fakeServer(orgDoc());
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  form.field("organizations.photo-mb").input("9");
  state.doc["organizations.messages-max"] = 42;
  await form.load();
  assert.equal(form.field("organizations.photo-mb").text(), "9");
  assert.equal(form.field("organizations.messages-max").text(), "42");
});

test("a failed read is the form's load error; its fields wait, in those words", async () => {
  const t: Transport = async () => Response.json({ error: "Couldn't read the settings." }, { status: 500 });
  const form = createForm(specOf(ORG, "staged"), t, plainCells);
  await form.load();
  assert.equal(form.loadError(), "Couldn't read the settings.");
  assert.equal(form.field("organizations.photos").disabled(), "Couldn't read the settings.");
});

test("immediate: a valid change saves at once and save() answers that save; what its rule refuses saves nothing and stays red", async () => {
  const id = "general.recent-count" as const;
  const rule = (declOf(id) as Setting<number>).rule!;
  const { state, t } = fakeServer({ [id]: 5 }, { [id]: (v) => problemOf(rule, v) });
  const form = createForm(specOf([id], "immediate", "Recent"), t, plainCells);
  await form.load();
  const f = form.field(id);
  f.input("7");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] }, "the save the change started");
  assert.deepEqual(state.writes, [{ [id]: 7 }]);
  f.input("abc");
  assert.equal(f.problem(), problemOf(rule, "abc"));
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.equal(state.writes.length, 1);
  assert.equal(f.text(), "abc", "kept as typed");
});

test("immediate: keys typed while a save runs are saved right after it, the newest last, and the box keeps every key", async () => {
  const id = "general.recent-count" as const;
  const { state, t } = fakeServer({ [id]: 5 });
  const form = createForm(specOf([id], "immediate", "Recent"), t, plainCells);
  await form.load();
  const f = form.field(id);
  let release!: () => void;
  state.hold = new Promise((r) => (release = r));
  f.input("4");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(form.saving(), true);
  assert.equal(f.disabled(), null, "an immediate box never waits on its own save");
  f.input("1");
  f.input("12");
  const last = form.save();
  release();
  assert.equal((await last).status, "saved");
  assert.deepEqual(state.writes, [{ [id]: 4 }, { [id]: 12 }], "the half-typed 1 (under Recent's 3) was never sent");
  assert.equal(f.text(), "12");
  assert.ok(!form.dirty());
  assert.deepEqual(f.atOnce(), { state: "saved", notes: [] }, "a box says its own save landed");
});

test("immediate: a picked field is off while its own change is written, then says it landed, with the server's notes", async () => {
  const id = "general.summary-line" as const;
  const { state, t } = fakeServer({ [id]: false });
  const spec = specOf([id], "immediate", "Summary line");
  const write = spec.write;
  spec.write = async (tr, next, fresh) => {
    const a = await write(tr, next, fresh);
    return a.ok ? { ...a, notes: ["Open chats pick it up at once."] } : a;
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  const f = form.field(id);
  assert.equal(f.atOnce(), null, "nothing before its first change");
  let release!: () => void;
  state.hold = new Promise((r) => (release = r));
  f.pick(true);
  assert.deepEqual(f.atOnce(), { state: "saving" });
  assert.equal(f.disabled(), "Saving…", "a picked immediate field waits for its own write");
  release();
  await form.save();
  assert.deepEqual(f.atOnce(), { state: "saved", notes: ["Open chats pick it up at once."] });
  assert.equal(f.disabled(), null);
  // A staged field never answers an immediate save's state.
  const staged = createForm(specOf(["alignment.style"], "staged", "Alignment"), fakeServer({ "alignment.style": "pm" }).t, plainCells);
  await staged.load();
  staged.field("alignment.style").pick("simplified");
  assert.equal(staged.field("alignment.style").atOnce(), null);
});

test("said(): what the last landed save said, while nothing is unsaved; gone at an edit, a failed save, a discard or a reset", async () => {
  const id = "alignment.style" as const;
  const { state, t } = fakeServer({ [id]: "pm" }, { [id]: (v) => (v === "default" ? "Not that one." : null) });
  const spec = specOf([id], "staged", "Alignment");
  const write = spec.write;
  let notes: string[] | undefined = ["Open chats pick it up at their next message."];
  spec.write = async (tr, next, fresh) => {
    const a = await write(tr, next, fresh);
    return a.ok ? { ...a, notes } : a;
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  const f = form.field(id);
  assert.equal(form.said(), null, "nothing saved yet");
  f.pick("simplified");
  await form.save();
  assert.deepEqual(form.said(), ["Open chats pick it up at their next message."]);
  f.pick("pm");
  assert.equal(form.said(), null, "an edit makes it old news");
  f.pick("simplified");
  assert.equal(form.said(), null, "back to the saved value: still gone, not shown again");
  f.pick("default");
  await form.save();
  assert.equal(form.said(), null, "a refused save said nothing that landed");
  notes = undefined;
  f.pick("pm");
  await form.save();
  assert.deepEqual(form.said(), [], "landed with no notes: said, with none");
  notes = ["A note."];
  f.pick("simplified");
  await form.save();
  form.discard();
  assert.equal(form.said(), null, "discard");
  f.pick("pm");
  await form.save();
  assert.deepEqual(form.said(), ["A note."]);
  form.reset();
  assert.equal(form.said(), null, "reset");
  assert.equal(state.writes.length, 4);
});

test("immediate: a refused change goes back to the saved value, the field says why in the server's words, and its next change clears it", async () => {
  const id = "general.summary-line" as const;
  const { state, t } = fakeServer({ [id]: false }, { [id]: (v) => (v === true ? "Summary lines are off on this host." : null) });
  const form = createForm(specOf([id], "immediate", "Summary line"), t, plainCells);
  await form.load();
  const f = form.field(id);
  f.pick(true);
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(f.value(), false, "back to the saved value");
  assert.ok(!f.dirty() && !form.dirty(), "nothing waits to be saved");
  assert.deepEqual(f.atOnce(), { state: "failed", failure: { message: "Summary lines are off on this host.", partial: false } });
  assert.equal(state.writes.length, 0);
  f.pick(false);
  assert.equal(f.atOnce(), null, "a change after the failure clears it (nothing to save: the value is the saved one)");
  // A box's refused value goes back in its draft; what was typed stays, and a retry sends that same text (item 86).
  const n = "general.recent-count" as const;
  const box = fakeServer({ [n]: 5 }, { [n]: (v) => (v === 9 ? "Recent is capped at 8 on this host." : null) });
  const bform = createForm(specOf([n], "immediate", "Recent"), box.t, plainCells);
  await bform.load();
  bform.field(n).input("9");
  await bform.save();
  assert.equal(bform.field(n).text(), "9", "what was typed stays in the box after a refusal");
  assert.equal(bform.field(n).value(), 9, "and what a retry sends is the kept text");
  assert.equal(bform.field(n).dirty(), true, "the refused edit still waits to be saved");
  assert.equal(bform.field(n).atOnce()?.state, "failed");
});

test("item 86: a secret box after a 422 keeps what was typed and a retry sends exactly that; a landed save and discard clear it", async () => {
  const key = "decisions.jev-key" as const;
  // A key the shared rule takes (JEV_KEY_RULE: 20 to 512 characters, no spaces).
  const KEY = "jev_live_0123456789abcdef";
  const REFUSAL = "Jev didn't accept that key, so it wasn't saved.";
  const rules: Record<string, (v: unknown) => string | null> = { [key]: (v) => (v === KEY ? REFUSAL : null) };
  const server = fakeServer({ [key]: "" }, rules);
  const spec = specOf([key], "immediate", "Jev key");
  const read = spec.read;
  // A secret's read and its write's answer never hand back the value: the default stands (field.ts 49(2)).
  spec.read = async (t) => ({ values: { [key]: "" } as Values<typeof key> });
  const write = spec.write;
  spec.write = async (t, next, fresh) => {
    const a = await write(t, next, fresh);
    return a.ok ? { ok: true, read: { values: { [key]: "" } as Values<typeof key> } } : a;
  };
  void read;
  const form = createForm(spec, server.t, plainCells, { available: () => true });
  await form.load();
  const f = form.field(key);
  f.input(KEY);
  const refused = await form.save();
  assert.equal(refused.status, "refused");
  assert.equal(f.text(), KEY, "the box still holds what was typed after a 422");
  assert.equal(f.value(), KEY, "what a retry would send is the same text");
  assert.equal(f.dirty(), true, "the refused key still waits to be saved");
  assert.deepEqual(f.atOnce(), { state: "failed", failure: { message: REFUSAL, partial: false } });
  assert.equal(server.state.writes.length, 0, "a refusal sent nothing to write");
  // Retry with the server accepting: it sends exactly the kept text, and landing clears it from the box.
  rules[key] = () => null;
  const retried = await form.save();
  assert.equal(retried.status, "saved");
  assert.deepEqual(server.state.writes, [{ [key]: KEY }], "the retry sent exactly the kept text");
  assert.equal(f.text(), "", "a landed save clears the typed text (the secret's default shows)");
  assert.equal(form.dirty(), false);
  // Typed again, then discarded: the typed text goes too.
  f.input(KEY);
  assert.equal(f.text(), KEY);
  form.discard();
  assert.equal(f.text(), "", "discard clears the typed text");
  assert.equal(form.dirty(), false);
});

test("item 92: a successful form.load() clears a prior save error and failed at-once states; the draft and its Changed mark stay", async () => {
  // Staged: a refused save keeps the edit; a successful reload clears the error, the edit stays dirty. Both forms are
  // drawn by their page while they fail (a failure no page shows waits for one read more: the next test).
  const id = "alignment.style" as const;
  const { t } = fakeServer({ [id]: "pm" }, { [id]: (v) => (v === "default" ? "Not that one." : null) });
  const form = createForm(specOf([id], "staged", "Alignment"), t, plainCells);
  formDrawn(form, 1);
  await form.load();
  const f = form.field(id);
  f.pick("default");
  assert.equal((await form.save()).status, "refused");
  assert.equal(form.error()?.message, "Not that one.");
  assert.equal(f.dirty(), true);
  await form.load();
  assert.equal(form.error(), null, "a successful load clears the prior save error");
  assert.equal(f.value(), "default", "the draft stays");
  assert.equal(f.dirty(), true, "Changed stays, so Save is still offered");
  // Immediate: a failed pick's row marker clears on a successful load too.
  const n = "general.summary-line" as const;
  const box = fakeServer({ [n]: false }, { [n]: (v) => (v === true ? "Summary lines are off on this host." : null) });
  const iform = createForm(specOf([n], "immediate", "Summary line"), box.t, plainCells);
  formDrawn(iform, 1);
  await iform.load();
  const g = iform.field(n);
  g.pick(true);
  assert.equal((await iform.save()).status, "refused");
  assert.equal(g.atOnce()?.state, "failed");
  await iform.load();
  assert.equal(g.atOnce(), null, "the failed at-once marker clears on a successful load");
  assert.equal(iform.error(), null);
});

test("a save that fails while no page draws its form keeps its error through the read that opens the next visit, and only that one", async () => {
  // Save Changes from another screen: the dialog goes to the failed form's screen, whose opening read must not
  // clear what it is brought there to show (save-bar). A drawn form's failure is item 92's: the next read clears it.
  const id = "alignment.style" as const;
  const { t } = fakeServer({ [id]: "pm" }, { [id]: (v) => (v === "default" ? "Not that one." : null) });
  const form = createForm(specOf([id], "staged", "Alignment"), t, plainCells);
  await form.load();
  form.field(id).pick("default");
  assert.equal((await form.save()).status, "refused");
  formDrawn(form, 1);
  await form.load();
  assert.equal(form.error()?.message, "Not that one.", "the opening read keeps the unseen failure");
  await form.load();
  assert.equal(form.error(), null, "a later read clears it (item 92)");
  // Drawn when it fails: the very next read clears it.
  assert.equal((await form.save()).status, "refused");
  await form.load();
  assert.equal(form.error(), null, "a failure on a drawn page clears on the next read");
  formDrawn(form, -1);
});

test("a read that hands a secret anything but its default is refused: the form isn't read, a save sends nothing, and no box holds the key", async () => {
  const key = "public-links.account-token" as const;
  const LEAK = "cf_live_x";
  // The read itself: the form stays unread, and its error names the setting, never the value.
  const leaky = fakeServer({ [key]: LEAK });
  const form = createForm(specOf([key], "staged", "Public links"), leaky.t, plainCells, { outside: () => "account" });
  await form.load();
  assert.match(form.loadError() ?? "", /public-links\.account-token is a secret/);
  assert.doesNotMatch(form.loadError() ?? "", new RegExp(LEAK));
  assert.equal(form.field(key).text(), "");
  assert.equal(form.field(key).saved(), undefined);
  // The read a save makes first: nothing is sent.
  const later = fakeServer({ [key]: "" });
  const saving = createForm(specOf([key], "staged", "Public links"), later.t, plainCells, { outside: () => "account" });
  await saving.load();
  saving.field(key).input("cf_new");
  later.state.doc[key] = LEAK;
  const out = await saving.save();
  assert.equal(out.status, "failed");
  assert.equal(later.state.writes.length, 0);
  assert.doesNotMatch(JSON.stringify(out), new RegExp(LEAK));
  // The value it follows (the read point) is the secret's too.
  const inForce = createForm(
    { ...specOf([key], "staged", "Public links"), read: async () => ({ values: { [key]: "" }, inForce: { [key]: { value: LEAK, why: "inherited", stored: undefined } } }) as never },
    leaky.t,
    plainCells,
    { outside: () => "account" },
  );
  await inForce.load();
  assert.match(inForce.loadError() ?? "", /is a secret/);
  // Its default is taken.
  const fine = createForm(specOf([key], "staged", "Public links"), later.t, plainCells, { outside: () => "account" });
  later.state.doc[key] = "";
  await fine.load();
  assert.equal(fine.loadError(), null);
  assert.equal(fine.field(key).disabled(), null);
});

test("a form refuses what can't be: a setting of another save kind, a condition outside it with no lookup, a typed switch, a pick that isn't a choice", () => {
  const { t } = fakeServer({});
  assert.throws(() => createForm(specOf(["organizations.messages-max"], "immediate"), t, plainCells), /saves staged, but its form Hand-off defaults saves immediate/);
  assert.throws(() => createForm(specOf(["organizations.photo-mb"], "staged"), t, plainCells), /depends on organizations.photos, outside its form/);
  assert.doesNotThrow(() => createForm(specOf(["organizations.photo-mb"], "staged"), t, plainCells, { outside: () => true }));
  assert.throws(() => parseTyped(declOf("organizations.photos") as Setting<unknown>, "true"), /is a switch: it is picked, not typed/);
});

test("a choice takes only its declared choices", async () => {
  const id = "alignment.style" as const;
  const { t } = fakeServer({ [id]: "pm" });
  const form = createForm(specOf([id], "staged", "Alignment"), t, plainCells);
  await form.load();
  assert.throws(() => form.field(id).pick("bullets" as never), /has no choice "bullets"/);
  form.field(id).pick("simplified");
  assert.equal(form.field(id).value(), "simplified");
});

test("a choice whose default is null (not among its choices) can be picked back to its default, and toDefault works", async () => {
  const id = "overseer.thinking" as const;
  const { t } = fakeServer({ [id]: "high" });
  const form = createForm(specOf([id], "staged", "Overseer"), t, plainCells);
  await form.load();
  form.field(id).pick(null);
  assert.equal(form.field(id).value(), null, "the declaration's default (null, Model default) is a value the field takes");
  form.field(id).pick("high");
  form.field(id).toDefault();
  assert.equal(form.field(id).value(), null, "toDefault picks the null default");
  assert.throws(() => form.field(id).pick("bogus" as never), /has no choice "bogus"/);
});

test("a list is picked whole: its declared rule checks its lines, its value stays the draft, and Save waits for it", async () => {
  const id = "decisions.exclusions" as const;
  const decl = declOf(id) as Setting<string[]>;
  const { state, t } = fakeServer({ [id]: [] });
  const form = createForm(specOf([id], "staged", "Decisions"), t, plainCells);
  await form.load();
  const f = form.field(id);
  const bad = ["", ""].concat("x".repeat(5000)); // whatever its rule refuses, found by the rule itself
  const refused = problemOf(decl.rule!, bad.join("\n"));
  assert.ok(refused, "the sample is one the rule refuses");
  f.pick(bad);
  assert.equal(f.problem(), refused, "the rule's own words, over the lines");
  assert.deepEqual(f.value(), bad, "the items stay, so the row keeps drawing them");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  f.pick(["~/docs"]);
  assert.equal(f.problem(), null);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(state.doc[id], ["~/docs"]);
});

test("a problem across fields: checked once each field passes its own rule, said as the form's, and Save waits", async () => {
  const { state, t } = fakeServer(orgDoc(), mbRule);
  const spec: FormSpec<Org> = {
    ...specOf(ORG, "staged"),
    check: (next) => (next["organizations.messages-max"] < 10 && next["organizations.photos"] ? "Photos need at least 10 messages." : null),
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  form.field("organizations.messages-max").input("5");
  assert.equal(form.problem(), "Hand-off defaults: Photos need at least 10 messages.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  form.field("organizations.photo-mb").input("1e");
  assert.equal(form.problem(), `Hand-off defaults: ${problemOf(BATON_RULES.mb, "1e")}`, "a field's own problem first");
  form.field("organizations.photo-mb").input("5");
  form.field("organizations.photos").pick(false);
  assert.equal(form.problem(), null);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(state.doc["organizations.messages-max"], 5);
});

test("a form's problem leaves off its \"{label}: \" when the sentence already starts with the label", async () => {
  const { t } = fakeServer(orgDoc(), mbRule);
  const spec: FormSpec<Org> = {
    ...specOf(ORG, "staged", "Photos"),
    check: (next) => (next["organizations.messages-max"] < 10 ? "Photos need at least 10 messages." : next["organizations.messages-max"] > 50 ? "Too many messages for photos." : null),
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  form.field("organizations.messages-max").input("5");
  assert.equal(form.problem(), "Photos need at least 10 messages.", "never \"Photos: Photos need…\"");
  form.field("organizations.messages-max").input("60");
  assert.equal(form.problem(), "Photos: Too many messages for photos.", "a sentence that doesn't start with the label keeps the prefix");
  assert.equal(labelled("Folders", "Folders must be one per line."), "Folders must be one per line.");
  assert.equal(labelled("Folders", "Folders: none given."), "Folders: none given.");
  assert.equal(labelled("Folder", "Folders must be one per line."), "Folder: Folders must be one per line.", "a label that is only the start of a word is no label");
  assert.equal(labelled("Hand-off defaults", "Photos need at least 10 messages."), "Hand-off defaults: Photos need at least 10 messages.");
});

test("a save that landed in part reads again: what landed stops being an edit, the rest stays one; a failed re-read keeps the last read", async () => {
  const doc: Record<string, unknown> = orgDoc();
  let readFails = false;
  let failReread = false;
  const t: Transport = async () => {
    throw new Error("unused");
  };
  const spec: FormSpec<Org> = {
    screen: "organizations",
    label: "Hand-off defaults",
    save: "staged",
    settings: ORG,
    read: async () => {
      if (readFails) throw new Error("no answer");
      return { values: Object.fromEntries(ORG.map((id) => [id, doc[id]])) as Values<Org> };
    },
    // The first store takes the message limit; the second refuses the photos switch.
    write: async (_t, next) => {
      doc["organizations.messages-max"] = next["organizations.messages-max"];
      if (failReread) readFails = true; // the read after the write fails, not the save's own first read
      return { ok: false, outcome: "refused", message: "Photos can't change now.", setting: "organizations.photos", partial: true };
    },
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  form.field("organizations.messages-max").input("30");
  form.field("organizations.photos").pick(false);
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(form.field("organizations.messages-max").saved(), 30, "the re-read takes what landed");
  assert.ok(!form.field("organizations.messages-max").dirty() && form.field("organizations.photos").dirty(), "what landed is no longer an edit; the rest is");
  assert.deepEqual(form.error(), { message: "Photos can't change now.", partial: true, setting: "organizations.photos" });
  // The re-read fails: the last read stands, and both edits stay edits.
  form.discard();
  form.field("organizations.messages-max").input("40");
  form.field("organizations.photos").pick(false);
  failReread = true;
  assert.equal((await form.save()).status, "refused", "the write ran and answered");
  assert.equal(doc["organizations.messages-max"], 40, "it landed on the server");
  assert.equal(form.field("organizations.messages-max").saved(), 30, "the last read stands");
  assert.ok(form.field("organizations.messages-max").dirty() && form.field("organizations.photos").dirty());
});

test("a text whose default is none (null) holds none for an empty box, as its owner stores it, never an empty string", async () => {
  const door = await bindForTest("mesh.front-door", { stored: null, typed: "" });
  assert.equal(door.value(), null, "an empty Front door box is none (null), not \"\"");
  assert.equal(door.problem(), null);
  assert.equal(door.dirty(), false, "an empty box over a stored none is no change");
  assert.equal(door.text(), "", "the box shows what was typed");
  const spaces = await bindForTest("mesh.front-door", { stored: "https://sova.example.ts.net", typed: "   " });
  assert.equal(spaces.value(), null, "a box of spaces is none once the rule trims it");
  assert.equal(spaces.dirty(), true, "clearing a stored front door is a change, to none");
  assert.deepEqual(parseTyped(declOf("mesh.front-door") as Setting<unknown>, ""), { ok: true, value: null });
  // A text whose default is a string keeps "" as typed: only a declared none maps to none.
  const named = { ...(declOf("mesh.front-door") as Setting<unknown>), default: "" };
  assert.deepEqual(parseTyped(named, ""), { ok: true, value: "" });
});

test("item 112: an immediate form with dropLaterEditsOnFailure drops an edit made while a write that fails was in flight (no follow-up write, the draft back to what is saved); without it the edit is saved right after; a retry, a reload or the visit's end clears the failed state", async () => {
  const id = "keyboard.sets" as const;
  type Sets = { sets: { id: string }[] };
  const saved: Sets = { sets: [{ id: "default" }] };
  const first: Sets = { sets: [{ id: "first" }] };
  const later: Sets = { sets: [{ id: "later" }] };
  const run = async (flag: boolean) => {
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const writes: unknown[] = [];
    const spec: FormSpec<any> = {
      screen: "keyboard",
      label: "Keyboard",
      save: "immediate",
      settings: [id],
      ...(flag ? { dropLaterEditsOnFailure: true } : {}),
      read: async () => ({ values: { [id]: saved } }),
      write: async (_t: Transport, next: Record<string, unknown>) => {
        writes.push(next[id]);
        if (writes.length === 1) {
          await hold;
          return { ok: false, outcome: "failed", message: "disk is full", partial: false };
        }
        return { ok: true, read: { values: { [id]: next[id] } } };
      },
    };
    const form = createForm(spec as FormSpec<any>, (async () => Response.json({})) as Transport, plainCells);
    formDrawn(form, 1); // its page shows it, as an immediate form's edits are made there
    await form.load();
    const f = form.field(id as never);
    f.pick(first as never); // write 1 starts (held)
    await new Promise((r) => setTimeout(r, 0));
    f.pick(later as never); // an edit made while that write is in flight
    const follow = form.save(); // the follow save (or the write's own answer when nothing changed)
    release();
    const out = await follow;
    await new Promise((r) => setTimeout(r, 0));
    return { form, f, writes, out };
  };
  const dropped = await run(true);
  assert.equal(dropped.out.status, "failed");
  assert.deepEqual(dropped.writes, [first], "with the flag, no follow-up write after the failed one");
  assert.deepEqual(dropped.f.value(), saved, "the later edit is dropped: the draft is back to what is saved");
  assert.equal(dropped.form.dirty(), false);
  assert.deepEqual(dropped.f.atOnce(), { state: "failed", failure: { message: "disk is full", partial: false } }, "the failed write still shows under the row");
  assert.equal(dropped.form.error()?.message, "disk is full");
  // A retry (a new edit after the failure) saves normally.
  dropped.f.pick(first as never);
  assert.equal((await dropped.form.save()).status, "saved");
  assert.deepEqual(dropped.writes, [first, first], "a retry sends a new write");
  assert.deepEqual(dropped.f.atOnce(), { state: "saved", notes: [] });
  // A reload clears the failed state (and the edit then saves).
  const reloaded = await run(true);
  assert.equal(reloaded.f.atOnce()?.state, "failed");
  await reloaded.form.load();
  assert.equal(reloaded.f.atOnce(), null, "a successful reload clears the failed state");
  assert.equal(reloaded.form.error(), null);
  reloaded.f.pick(later as never);
  assert.equal((await reloaded.form.save()).status, "saved");
  assert.deepEqual(reloaded.writes, [first, later]);
  // The end of a visit clears it too (endVisit calls clearFormSaveError, item 92).
  const visited = await run(true);
  assert.equal(visited.f.atOnce()?.state, "failed");
  const { clearFormSaveError } = await import("./settings-kit/form");
  clearFormSaveError(visited.form);
  assert.equal(visited.f.atOnce(), null, "ending the visit clears the failed state");
  assert.equal(visited.form.error(), null);
  // Without the flag, today's behaviour: the latest edit is saved right after the failed write.
  const plain = await run(false);
  assert.equal(plain.out.status, "saved");
  assert.deepEqual(plain.writes, [first, later], "without the flag, the later edit follows in its own write");
  assert.deepEqual(plain.f.value(), later);
  assert.equal(plain.form.dirty(), false);
});

test("item 124: a save clears typed text only for the fields it carried: typing in A then saving B (staged) keeps A's typed text, draft and dirty state", async () => {
  const A = "mesh.host-name" as const;
  const B = "alignment.visuals" as const;
  const { state, t } = fakeServer({ [A]: "atlas", [B]: false });
  const form = createForm(specOf([A, B], "staged", "Test"), t, plainCells);
  await form.load();
  const a = form.field(A);
  const b = form.field(B);
  // Typed text that parses to the stored value (HOST_LABEL_RULE trims): the draft and dirty state stay as they were.
  a.input(" atlas ");
  assert.equal(a.text(), " atlas ", "the box keeps what was typed");
  assert.equal(a.value(), "atlas", "the draft is the stored value");
  assert.equal(a.dirty(), false, "nothing changed");
  b.pick(true);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(state.writes, [{ [A]: "atlas", [B]: true }]);
  assert.equal(a.text(), " atlas ", "the save of B did not carry A: its typed text stays in the box");
  assert.equal(a.value(), "atlas", "A's draft is unchanged");
  assert.equal(a.dirty(), false, "A's dirty state is unchanged");
});

test("item 126: a composite's save clears typed text only for the parts it wrote, so a sibling part's typed text survives (item 124's rule)", async () => {
  const GW = "public-links.gateway" as const;
  type Gateway = { publicUrl?: string; port?: number } | null;
  const { PUBLIC_URL_RULE, SHARE_PORT_RULE } = await import("../../shared/public-links-limits");
  const { state, t } = fakeServer({ [GW]: { publicUrl: "https://share.example.com", port: 4802 } });
  const form = createForm(specOf([GW], "staged", "Public links"), t, plainCells, { outside: () => "self" });
  await form.load();
  const url = form.part(GW, { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE } as import("../../shared/settings-kit").PartSpec<Gateway, string>);
  const port = form.part(GW, { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE } as import("../../shared/settings-kit").PartSpec<Gateway, number>);
  // The sibling's typed text trims to what is saved: it parses to the stored value, so the save does not write that part.
  url.input(" https://share.example.com ");
  assert.equal(url.value(), "https://share.example.com");
  assert.equal(url.dirty(), false);
  port.input("4900");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(state.writes, [{ [GW]: { publicUrl: "https://share.example.com", port: 4900 } }]);
  assert.equal(url.text(), " https://share.example.com ", "the sibling part the save didn't write keeps what was typed into it");
  assert.equal(url.value(), "https://share.example.com");
  assert.equal(url.dirty(), false);
  assert.equal(port.text(), "4900");
  // A part the save wrote clears its typed text (item 86): the saved value shows without the spaces typed around it.
  port.input(" 4901 ");
  url.input(" https://other.example.com ");
  assert.equal((await form.save()).status, "saved");
  assert.equal(url.text(), "https://other.example.com", "a written part shows the saved value once its typed text cleared");
  assert.equal(port.text(), "4901");
  assert.equal(url.dirty(), false);
});

test("item 124: a secret box over a part its immediate save didn't carry keeps what was typed after an unrelated switch saves", async () => {
  const HOST = "decisions.jev-key" as const;
  const B = "general.summary-line" as const;
  const KEY = "jev_live_0123456789abcdef";
  const { state, t } = fakeServer({ [HOST]: "", [B]: true });
  const form = createForm(specOf([HOST, B], "immediate", "Test"), t, plainCells, { available: () => true });
  await form.load();
  const part = form.part(HOST, { key: "local", label: "Secret", kind: "text", secret: true, read: () => "", toValue: (w: unknown) => w ?? "" } as never);
  (part as unknown as { input(raw: string): void }).input(KEY);
  assert.equal(part.text(), KEY, "the secret box holds what was typed");
  const draftBefore = form.field(HOST).value();
  const dirtyBefore = part.dirty();
  form.field(B).pick(false);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(state.writes, [{ [HOST]: "", [B]: false }], "only the switch was written");
  assert.equal(part.text(), KEY, "the unrelated save did not carry the part: the secret box still shows what was typed");
  assert.equal(form.field(HOST).value(), draftBefore, "the draft is unchanged");
  assert.equal(part.dirty(), dirtyBefore, "the dirty state is unchanged");
});

test("desk 6 B2: a staged draft of null (Unlimited) wins over the read in field.text(); discarding brings the saved number back", async () => {
  const field = await bindForTest("overseer.pair-notes", { stored: 80 });
  assert.equal(field.text(), "80");
  field.pick(null as never);
  assert.ok(Object.is(field.value(), null), "the draft holds null (Unlimited)");
  assert.equal(field.text(), "", "a staged null draft's text is blank, never the saved 80");
  assert.ok(field.dirty(), "a staged null over a saved number is an edit");
  assert.equal(field.saved(), 80, "the saved value is still 80");
  field.form.discard();
  assert.equal(field.text(), "80", "discarding brings the saved number back");
  assert.ok(!field.dirty());
});
