// Settings → Decisions on the Settings kit, page side: its page (src/lib/settings-pages/decisions.ts) and the
// screen's views and G3 editors (src/components/DecisionSettings.tsx), string-rendered over its real forms in the
// read state and in every named state (src/lib/decisions-states.test.helper.ts), with every parity mark and quoted
// word found.
// Time (R6): cold in a fresh scratch copy about 1.1-1.2 s (the shared kit SSR helper compiles 8 modules since
// trunk 1c1f3eded; the closure guard holds the count); later runs reuse .cache/settings-kit-ssr by content hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { DecisionKeyInfo, DecisionSaveResult, DecisionSettings, DecisionSettingsInfo } from "../../shared/protocol";
import type { ActionBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { PAGE } from "./settings-pages/decisions";
import { DECISION_SNAPSHOTS, snapshotSource } from "./decisions-states.test.helper";
import { createKeyAreaState, setFormSource, type DecisionSource } from "./decisions-screen";
import { createDecisionsLive, DECISIONS_FORM_OPTIONS, liveDecisionActions } from "./decisions-draft";
import { DECISIONS_FORM, DECISIONS_KEY_FORM } from "./settings-forms/decisions";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { compileSsr, elementsOf, loadR1Screen, parityItemsOf, textOf } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

const { renderToString } = await import("solid-js/web");
const componentUrl = new URL("../components/DecisionSettings.r1.test.helper.tsx", import.meta.url);
const { PageView, words, views, editors, actions, rowDrawers } = await loadR1Screen("decisions", {
  component: componentUrl,
  words: "DECISIONS_WORDS",
  views: "DECISIONS_VIEWS",
  editors: "DECISIONS_EDITORS",
  actions: "DECISIONS_ACTIONS",
  rowDrawers: "DECISIONS_ROW_DRAWERS",
});
type ScreenModule = {
  DECISIONS_STATES: Readonly<{
    [name: string]: { shows: readonly string[]; enter(ctx: { forms: readonly FormBinding<any>[] }): unknown };
  }>;
  DECISIONS_ROW_DRAWERS: { list?: unknown };
  DecisionSettingsSection(): unknown;
  endVisit(forms: readonly FormBinding<any>[], actions?: readonly ActionBinding[]): void;
  makeDecisionsEditors(source: DecisionSource): Readonly<Record<string, (props: unknown) => unknown>>;
  makeDecisionsViews(source: DecisionSource): Readonly<Record<string, () => unknown>>;
  tryAgainFailed(forms: readonly FormBinding<any>[]): () => void;
};
const screen = (await import(pathToFileURL(compileSsr(componentUrl.pathname)).href)) as ScreenModule;

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const marksIn = (out: string): Set<string> => new Set([...out.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]!));

const defaults = (): DecisionSettings => ({
  version: 1,
  jev: { enabled: true },
  fallback: null,
  features: { attention: false, tags: false, reconcile: true },
  exclusions: [],
  neverSendTui: false,
});

/** A fake server for the staged and key routes; only read and key writes succeed in memory. */
function fakeServer() {
  const s = { doc: defaults(), keyPuts: [] as unknown[], infoExtra: {} as Partial<DecisionSettingsInfo> };
  const info = (): DecisionSettingsInfo => ({
    settings: s.doc,
    defaults: defaults(),
    key: { present: false, status: "absent" },
    chain: { ready: false, providers: [] },
    suggestions: [],
    backends: [],
    file: "/home/proof/.pi/agent/sova/decisions.json",
    ...s.infoExtra,
  });
  const t: Transport = async (path, req) => {
    if (path === "/api/settings/decisions/key" && req?.method === "PUT") {
      s.keyPuts.push(JSON.parse(String(req.body)));
      return Response.json({ present: true, last4: "abcd", source: "file", status: "ok" });
    }
    if (path !== "/api/settings/decisions") return new Response("no route", { status: 404 });
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as DecisionSettings;
      s.doc = body;
      return Response.json({ ...info(), warnings: [] } satisfies DecisionSaveResult);
    }
    return Response.json(info());
  };
  return { s, t };
}

/** A live screen over a stand-in server for the visit-end, Try Again and single-reason tests (W1/W3/W4). */
function pageLive(init: Partial<{ key: DecisionKeyInfo; failGet: boolean; keyFail: 422 | 500 | null; deleteFail: boolean; optionsFail: boolean }> = {}) {
  const s = {
    doc: defaults(),
    key: init.key ?? ({ present: false, status: "absent" } as DecisionKeyInfo),
    calls: [] as string[],
    failGet: init.failGet === true,
    optionsFail: init.optionsFail === true,
    keyFail: init.keyFail ?? (null as 422 | 500 | null),
    deleteFail: init.deleteFail === true,
    keyDeletes: 0,
  };
  const info = (): DecisionSettingsInfo => ({
    settings: s.doc,
    defaults: defaults(),
    key: s.key,
    chain: { ready: s.key.present === true, providers: s.key.present ? [{ id: "jev", label: "Jev", state: "ok" }] : [] },
    suggestions: [],
    backends: [],
    file: "/home/proof/.pi/agent/sova/decisions.json",
  });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    s.calls.push(`${method} ${path}`);
    if (path === "/api/settings/decisions/options" && method === "GET") {
      if (s.optionsFail) return Response.json({ error: "options broke" }, { status: 500 });
      return Response.json({ backends: [] });
    }
    if (path === "/api/settings/decisions" && method === "GET") {
      if (s.failGet) return Response.json({ error: "boom" }, { status: 500 });
      return Response.json(info());
    }
    if (path === "/api/settings/decisions" && method === "PUT") {
      const body = JSON.parse(String(req?.body)) as DecisionSettings;
      s.doc = body;
      return Response.json({ ...info(), warnings: [] } satisfies DecisionSaveResult);
    }
    if (path === "/api/settings/decisions/key" && method === "PUT") {
      if (s.keyFail === 422) return Response.json({ present: false, status: "rejected", message: "invalid api key." }, { status: 422 });
      if (s.keyFail === 500) return Response.json({ error: "The server isn't reachable" }, { status: 500 });
      s.key = { present: true, last4: "ab12", source: "file", status: "ok" };
      return Response.json(s.key);
    }
    if (path === "/api/settings/decisions/key" && method === "DELETE") {
      s.keyDeletes++;
      if (s.deleteFail) return Response.json({ error: "The server isn't reachable" }, { status: 500 });
      s.key = { present: false, status: "absent" };
      return Response.json(s.key);
    }
    if (path === "/api/settings/decisions/probe" && method === "POST") {
      return Response.json({ ok: true, provider: "jev", latencyMs: 400, chain: { ready: true, providers: [{ id: "jev", label: "Jev", state: "ok" }] } });
    }
    return new Response("no route", { status: 404 });
  };
  const getJson = async <T,>(path: string): Promise<T> => {
    const res = await t(path);
    const body = (await res.json().catch(() => null)) as { error?: string } | T | null;
    if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
    return body as T;
  };
  const announces: string[] = [];
  const live = createDecisionsLive({
    transport: t,
    cells: plainCells,
    announce: (word) => announces.push(word),
    readInfo: () => getJson<DecisionSettingsInfo>("/api/settings/decisions"),
    readOptions: async () => (await getJson<{ backends: [] }>("/api/settings/decisions/options")) as never,
  });
  return { s, t, live, announces };
}

const renderKeyEditor = (live: ReturnType<typeof pageLive>["live"]) =>
  html(() =>
    screen.makeDecisionsEditors(live.source)["secret-key"]!({
      fields: { "decisions.jev-key": live.keyForm.field("decisions.jev-key") },
    }),
  );

const renderLivePage = (live: ReturnType<typeof pageLive>["live"]) =>
  html(() =>
    PageView({
      page: PAGE,
      forms: live.forms,
      words,
      views: screen.makeDecisionsViews(live.source),
      editors: screen.makeDecisionsEditors(live.source),
      actions,
      rowDrawers,
    }),
  );

const waitFor = async (ok: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  assert.fail(`timed out waiting for ${what}`);
};

async function loadedForms(): Promise<readonly FormBinding<any>[]> {
  const { t } = fakeServer();
  const forms: FormBinding<any>[] = [];
  forms.push(createForm(DECISIONS_FORM, t, plainCells, DECISIONS_FORM_OPTIONS(DECISIONS_FORM, () => forms)));
  forms.push(createForm(DECISIONS_KEY_FORM, t, plainCells, DECISIONS_FORM_OPTIONS(DECISIONS_KEY_FORM, () => forms)));
  for (const f of forms) await f.load();
  return forms;
}

async function renderState(name?: string): Promise<{ out: string; forms: readonly FormBinding<any>[] }> {
  const forms = await loadedForms();
  if (name) {
    const b = (await screen.DECISIONS_STATES[name]!.enter({ forms })) as {
      views?: Readonly<Record<string, () => unknown>>;
      actions?: Readonly<Record<string, ActionBinding>>;
    };
    const out = html(() => PageView({ page: PAGE, forms, words, views: b.views ?? views, editors, actions: { ...actions, ...b.actions }, rowDrawers }));
    return { out, forms };
  }
  // The read state over the live views and editors, drawn over the test's own forms: the same factory, a stand-in
  // source with the default server answer (the forms' read is what brings it, its file included).
  const source = snapshotSource({ info: DECISION_SNAPSHOTS.default!.snapshot.info }, forms);
  for (const f of forms) setFormSource(f, source);
  const out = html(() => PageView({ page: PAGE, forms, words, views: screen.makeDecisionsViews(source), editors, actions, rowDrawers }));
  return { out, forms };
}

test("the page is the brief's five sections in order, with the intro, today's headings and the two G3 editors", () => {
  assert.match(PAGE.intro ?? "", /^Sova can ask a small classifier about your sessions, for the features switched on below\./);
  assert.match(PAGE.intro ?? "", /The Overseer's own sessions are never checked\.$/);
  assert.deepEqual(
    PAGE.sections.map((s) => s.id),
    ["jev-classifier", "secret-key", "fallback", "features", "never-send"],
  );
  assert.deepEqual(
    PAGE.sections.map((s) => s.title),
    ["Jev classifier", "Secret key", "Fallback", "Features", "Never send"],
  );
  const items = (PAGE.sections as readonly { items: readonly unknown[] }[]).flatMap((s) => s.items) as readonly Record<string, unknown>[];
  assert.ok(items.some((i) => "editor" in i && i.editor === "secret-key" && (i.settings as string[]).includes("decisions.jev-key")));
  assert.ok(items.some((i) => "editor" in i && i.editor === "fallback" && (i.settings as string[]).includes("decisions.fallback")));
});

test("the read state draws the switch rows with today's hints, Jev's about line, stored-in with Copy Path and the key box", async () => {
  const { out } = await renderState();
  for (const mark of ["decisions.jev", "decisions.attention", "decisions.reconcile", "decisions.message-labels", "decisions.never-send-tui", "decisions.exclusions"]) {
    assert.ok(marksIn(out).has(mark), mark);
  }
  for (const words of [
    "TypeSafe's classifier. Fast and cheap — about $0.0001 a check.",
    "After a turn, checks whether the reply waits on you (a decision, an approval or information) or says it is done without checking, notices a team gone quiet and whether a merge left work open, and marks the row. The Overseer and Needs you list them too.",
    "Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label.",
    "Sessions started in the pi terminal stay on this machine.",
    "One per line. Sessions in these folders, and their subfolders, are never checked.",
    "Checked with Jev before it's stored, and kept on this machine only. Sova never shows it again.",
  ]) {
    assert.ok(textOf(out).includes(words), words);
  }
  // Reconcile decisions is on unless saved off, so its own hint stands only while somebody can answer (DEC-036 below).
  const { out: answering } = await renderState("answering");
  assert.ok(textOf(answering).includes("Compares decisions recorded in hand-off sessions and sends contradictions to whoever decides. Only the decision text is sent."));
  assert.match(out, /data-item="frame:decisions#stored-in"[\s\S]*Stored in[\s\S]*Copy Path/);
  assert.ok(marksIn(out).has("decisions.jev-key#enter"));
  assert.ok(marksIn(out).has("decisions.fallback"));
});

test("DEC-036: while a feature switch is on and nobody can answer, its hint is the Unavailable line in warning colour, not a separate line after the rows", async () => {
  const unavailable = "Unavailable: Jev can't answer (no key) and no fallback model is set. Nothing is checked until one of them can.";
  const reconcileHint = "Compares decisions recorded in hand-off sessions and sends contradictions to whoever decides. Only the decision text is sent.";
  const attentionHint = "After a turn, checks whether the reply waits on you (a decision, an approval or information) or says it is done without checking, notices a team gone quiet and whether a merge left work open, and marks the row. The Overseer and Needs you list them too.";
  const labelsHint = "Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label.";
  // The default state: Reconcile decisions is on, nobody can answer (no key, no fallback).
  const { out } = await renderState("default");
  const marked = elementsOf(out, "decisions.chain#unavailable");
  assert.equal(marked.length, 1, "the unavailable line is drawn once (not also as a separate line after the rows)");
  assert.match(textOf(marked[0]!), /Unavailable: Jev can't answer \(no key\) and no fallback model is set\. Nothing is checked until one of them can\./);
  assert.ok(marked[0]!.includes("decisions-feature-unavailable"), "the replaced hint is in warning colour");
  const reconcileRow = elementsOf(out, "decisions.reconcile")[0] ?? "";
  assert.ok(reconcileRow.length > 0, "the reconcile switch row is drawn");
  assert.ok(marked[0]!.includes(reconcileRow), "the mark is on the replaced hint inside the on switch's row");
  assert.ok(!textOf(reconcileRow).includes(reconcileHint), "a switch that is on kept its normal hint while nobody can answer");
  const features = /data-section="features"[\s\S]*?<\/section>/.exec(out)?.[0] ?? "";
  assert.ok(features.length > 0, "the Features section is drawn");
  assert.equal(textOf(features).split("Unavailable: Jev can't answer (no key)").length - 1, 1, "a separate Unavailable line came back alongside the row hint");
  // A switch that is off keeps its hint while nobody can answer.
  assert.ok(textOf(elementsOf(out, "decisions.attention")[0] ?? "").includes(attentionHint), "an off switch lost its hint");
  assert.ok(textOf(elementsOf(out, "decisions.message-labels")[0] ?? "").includes(labelsHint), "an off switch lost its hint");
  // Someone can answer (Jev is keyed): the normal hint is back and the Unavailable mark is gone.
  const { out: answerable } = await renderState("answering");
  assert.equal(elementsOf(answerable, "decisions.chain#unavailable").length, 0, "the Unavailable hint stayed while Jev can answer");
  assert.ok(textOf(elementsOf(answerable, "decisions.reconcile")[0] ?? "").includes(reconcileHint), "the normal hint didn't come back when Jev can answer");
});

test("DEC-025/026/027: None and A model are the fallback row's select, in the list with its picker, suggestions and who answers", async () => {
  const chosen = (html: string) => [...html.matchAll(/<option[^>]*data-item="decisions\.fallback#(none|model)"[^>]*>/g)].filter((m) => /\sselected/.test(m[0])).map((m) => m[1]);
  // The read state: a fallback of none has None chosen and no picker; no card and no switch.
  const { out } = await renderState();
  const row = elementsOf(out, "decisions.fallback")[0] ?? "";
  assert.match(row, /<label class="field-label" for="setting-decisions\.fallback-none">Fallback model<\/label>/, "the select is named Fallback model");
  assert.match(textOf(elementsOf(out, "decisions.fallback#none")[0] ?? ""), /^None$/);
  assert.match(textOf(elementsOf(out, "decisions.fallback#model")[0] ?? ""), /^A model$/);
  assert.deepEqual(chosen(row), ["none"]);
  assert.doesNotMatch(row, /type="radio"|role="switch"|fallback-backend/, "no cards, no switch, no picker while None is chosen");
  // A saved model: A model is chosen and the worker picker shows under decisions.fallback#model.
  const { out: saved } = await renderState("fallback-chain");
  assert.deepEqual(chosen(elementsOf(saved, "decisions.fallback")[0] ?? ""), ["model"], "A model is chosen with a saved fallback");
  const picker = elementsOf(saved, "decisions.fallback#model").find((el) => /<select\b/.test(el)) ?? "";
  assert.ok(picker.length > 0, "the picker is drawn under decisions.fallback#model");
  assert.match(textOf(picker), /Backend[\s\S]*Model[\s\S]*Effort/);
  const list = saved.slice(saved.indexOf('data-editor="fallback"'), saved.indexOf('data-item="decisions.chain#line"'));
  assert.equal(list.match(/class="form-list"/g)?.length, 1, "the choice, the picker and Who answers are rows of one list");
});

test("the screen component passes PageView its row drawers, so Folders draws as the kit list row (Kit item 138)", async () => {
  assert.ok(screen.DECISIONS_ROW_DRAWERS.list, "the screen's own module exports the list drawer");
  // SSR of the component itself: onMount does not run, so it reads nothing and draws the page's rows over its forms.
  const out = html(() => screen.DecisionSettingsSection());
  const folders = elementsOf(out, "decisions.exclusions")[0] ?? "";
  assert.ok(folders.length > 0, "Folders is drawn");
  assert.match(folders, /class="field row-list"/, "Folders is drawn through the list drawer PageView was given, never a blank row");
});

test("W1: the page is handed all three actions so Kit's visit end clears Save Key / Remove Key reasons and an open confirm", async () => {
  assert.ok(actions, "the screen exports DECISIONS_ACTIONS");
  const productActions = actions;
  assert.deepEqual(Object.keys(productActions).sort(), ["decisions.remove-key", "decisions.save-key", "decisions.test"], "PageView receives Test Decisions, Save Key and Remove Key");
  assert.equal(productActions["decisions.save-key"], liveDecisionActions.saveKey, "Save Key is the live action");
  assert.equal(productActions["decisions.remove-key"], liveDecisionActions.removeKey, "Remove Key is the live action");
  const kindOf: Record<string, "test" | "saveKey" | "removeKey"> = { "decisions.test": "test", "decisions.save-key": "saveKey", "decisions.remove-key": "removeKey" };
  for (const where of ["leaving the screen", "closing and reopening Settings"]) {
    const pageActionsFor = (live: ReturnType<typeof pageLive>["live"]) => Object.keys(productActions).map((id) => live.actions[kindOf[id]!]!).filter(Boolean);
    const life = (live: ReturnType<typeof pageLive>["live"]) => ({
      leave: () => {
        live.close();
        screen.endVisit(live.forms, pageActionsFor(live));
      },
      enter: async () => {
        screen.endVisit(live.forms, pageActionsFor(live));
        await live.open();
      },
    });
    // Save Key 422 and 500: the reason is gone after the visit ends and never drawn again when back (no key stored).
    const save = pageLive();
    const saveLife = life(save.live);
    await saveLife.enter();
    const saveField = save.live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void; atOnce(): { state: string } | null };
    for (const [code, drawn] of [[422, /Jev didn't accept that key, so it wasn't saved/], [500, /The server isn't reachable\. The key wasn't saved\./]] as const) {
      save.s.keyFail = code;
      saveField.input(`ts_${"a".repeat(32)}`);
      await save.live.actions.saveKey.press(() => Promise.resolve(true));
      assert.ok(save.live.keyForm.error() !== null, `${where}: Save Key ${code} failed on the key form`);
      assert.match(textOf(renderKeyEditor(save.live)), drawn, `${where}: Save Key ${code} reason is drawn on failure`);
      saveLife.leave();
      assert.equal(save.live.actions.saveKey.error(), null, `${where}: Save Key's action error is cleared by the visit's end`);
      await saveLife.enter();
      assert.equal(save.live.keyForm.error(), null, `${where}: Save Key ${code} reason is gone after coming back`);
      assert.equal(saveField.atOnce(), null, `${where}: Save Key ${code} failed state is cleared`);
      const back = renderKeyEditor(save.live);
      assert.doesNotMatch(textOf(back), drawn, `${where}: Save Key ${code} reason is still drawn after coming back`);
      assert.equal([...back.matchAll(/class="field-error[^"]*"/g)].length, 0, `${where}: no error line remains after coming back`);
    }
    // Remove Key 500: the reason is gone after the visit ends; Remove Key works afterwards.
    const remove = pageLive({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
    const removeLife = life(remove.live);
    await removeLife.enter();
    remove.s.deleteFail = true;
    assert.equal((await remove.live.actions.removeKey.press(() => Promise.resolve(true))).status, "failed");
    assert.match(renderKeyEditor(remove.live), /The key is still stored\./, `${where}: the Remove Key failure is drawn before leaving`);
    removeLife.leave();
    assert.equal(remove.live.actions.removeKey.error(), null, `${where}: Remove Key's action error is cleared by the visit's end`);
    await removeLife.enter();
    assert.doesNotMatch(renderKeyEditor(remove.live), /The key is still stored\./, `${where}: the Remove Key failure is gone after coming back`);
    remove.s.deleteFail = false;
    assert.equal((await remove.live.actions.removeKey.press(() => Promise.resolve(true))).status, "saved", `${where}: Remove Key works after coming back`);
    assert.equal(remove.s.key.present, false, `${where}: Remove Key deleted the stored key`);
    // An open Remove Key confirm: closed by the visit's end, and Remove Key opens a fresh question and works.
    const confirm = pageLive({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
    const confirmLife = life(confirm.live);
    await confirmLife.enter();
    const pending = confirm.live.actions.removeKey.press(() => new Promise<boolean>(() => {}));
    assert.ok(confirm.live.actions.removeKey.asking() !== null, `${where}: the confirm is open`);
    confirmLife.leave();
    assert.equal(confirm.live.actions.removeKey.asking(), null, `${where}: leaving closes the open confirm`);
    await confirmLife.enter();
    assert.equal(confirm.live.actions.removeKey.asking(), null, `${where}: coming back leaves no confirm open`);
    const fresh = confirm.live.actions.removeKey.press(() => Promise.resolve(true));
    assert.ok(confirm.live.actions.removeKey.asking() !== null, `${where}: Remove Key opens a fresh question after coming back`);
    assert.equal((await fresh).status, "saved", `${where}: Remove Key works after coming back`);
    assert.equal(confirm.s.keyDeletes, 1, `${where}: Remove Key sent its DELETE once`);
    assert.equal(confirm.live.actions.removeKey.asking(), null, `${where}: the answered confirm is closed`);
    void pending;
  }
});

test("W3: Try Again after a failed read re-runs the screen's reads and restores the key row, chain, path and status chip", async () => {
  const { s, live } = pageLive({ key: { present: true, last4: "ab12", source: "file", status: "ok" }, failGet: true });
  await live.open();
  assert.ok(live.staged.loadError() !== null, "the first read failed");
  assert.ok(marksIn(renderLivePage(live)).has("frame:decisions#load-error"), "the one load-error banner is drawn");
  s.failGet = false;
  screen.tryAgainFailed(live.forms)();
  await waitFor(() => live.staged.loaded() && live.source.info() !== null, "the retry read to land");
  const recovered = renderLivePage(live);
  const marks = marksIn(recovered);
  assert.ok(marks.has("decisions.jev-key#replace"), "the stored-key row is back (Replace Key)");
  assert.ok(marks.has("decisions.remove-key"), "Remove Key is back");
  assert.match(textOf(elementsOf(recovered, "decisions.chain")[0] ?? ""), /Asks Jev\./, "the chain line is back");
  const storedIn = textOf(elementsOf(recovered, "frame:decisions#stored-in")[0] ?? "");
  assert.match(storedIn, /decisions\.json/, "the stored-in path is back");
  assert.doesNotMatch(storedIn, /Stored in …/, "no placeholder path");
  const status = textOf(elementsOf(recovered, "decisions.jev-status")[0] ?? "");
  assert.match(status, /Working/, "the Jev status chip is back");
  assert.match(status, /Key ending ab12/, "the status fact line is back");
  // When the model list's own read failed as well, Try Again reads it again too (every read the open does).
  const both = pageLive({ key: { present: true, last4: "ab12", source: "file", status: "ok" }, failGet: true, optionsFail: true });
  await both.live.open();
  assert.equal(both.live.source.optionsFailed(), true, "the model list read failed too");
  both.s.failGet = false;
  both.s.optionsFail = false;
  both.s.calls = [];
  screen.tryAgainFailed(both.live.forms)();
  await waitFor(() => both.live.staged.loaded() && both.live.source.info() !== null && both.live.source.optionsFailed() === false, "the retry reads to land");
  assert.equal(both.s.calls.filter((c) => c === "GET /api/settings/decisions").length, 1, "Try Again reads the decisions once");
  assert.equal(both.s.calls.filter((c) => c === "GET /api/settings/decisions/options").length, 1, "Try Again retries a failed model-list read too");
});

test("W4: Save Key's refusal or failure is drawn once, under the key box (DEC-016)", async () => {
  const cases: readonly [422 | 500, string][] = [
    [422, "Jev didn't accept that key, so it wasn't saved. invalid api key."],
    [500, "The server isn't reachable. The key wasn't saved."],
  ];
  for (const [code, message] of cases) {
    const { s, live } = pageLive();
    await live.open();
    s.keyFail = code;
    (live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void }).input(`ts_${"a".repeat(32)}`);
    await live.actions.saveKey.press(() => Promise.resolve(true));
    const out = renderKeyEditor(live);
    const errors = [...out.matchAll(/class="field-error[^"]*"/g)].length;
    assert.equal(errors, 1, `${code}: one error line in the key area, not two`);
    assert.equal(textOf(out).split(message).length - 1, 1, `${code}: the sentence appears once`);
    assert.ok(elementsOf(out, "decisions.jev-key#failed").length > 0, `${code}: said under the key box by the row (where today draws it)`);
    assert.ok(elementsOf(out, "decisions.jev-key#refused").length > 0, `${code}: the refused mark is on the box`);
  }
  for (const state of ["key-refused", "key-not-saved"]) {
    const { out } = await renderState(state);
    assert.equal([...out.matchAll(/class="field-error[^"]*"/g)].length, 1, `${state}: one error line in the key area`);
  }
});

test("a successful key save closes the Replace Key box and brings Replace Key and Remove Key back", async () => {
  // Master resets keyEditing when the key save succeeds: src/components/DecisionSettings.tsx:112-116, setKeyEditing(false) at :114.
  const { s, live } = pageLive({ key: { present: true, last4: "ab12", source: "file", status: "ok" } });
  await live.open();
  const ui = createKeyAreaState(live.source);
  // Replace Key: discards the typed text and opens the box (DEC-019).
  live.keyForm.discard();
  ui.setEditing(true);
  assert.equal(ui.editing(), true, "Replace Key opens the box");
  const open = renderKeyEditor(live);
  assert.match(open, /placeholder="Paste a key"/, "the paste box is open while replacing");
  assert.equal(elementsOf(open, "decisions.jev-key#replace").length, 0, "Replace Key is hidden while editing");
  (live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void }).input(`ts_${"a".repeat(32)}`);
  assert.equal((await live.actions.saveKey.press(() => Promise.resolve(true))).status, "saved");
  await waitFor(() => live.source.info()?.key.present === true, "the refreshed info");
  assert.equal(ui.editing(), false, "a successful save closes the editing box");
  const closed = renderKeyEditor(live);
  assert.doesNotMatch(closed, /placeholder="Paste a key"/, "the paste box is closed after the save");
  assert.ok(elementsOf(closed, "decisions.jev-key#replace").length > 0, "Replace Key is back");
  assert.ok(elementsOf(closed, "decisions.remove-key").length > 0, "Remove Key is back");
});

test("every named state draws all the parity targets it says it shows", async () => {
  for (const [name, state] of Object.entries(screen.DECISIONS_STATES)) {
    const { out } = await renderState(name);
    const marks = marksIn(out);
    for (const target of state.shows) assert.ok(marks.has(target), `${name}: ${target} is not drawn`);
  }
});

test("every parity item is found by its mark in the read state or a named state that names it (frame-drawn parts and retired values skipped)", async () => {
  const { out: ready } = await renderState();
  const drawn = marksIn(ready);
  const found = new Set<string>(drawn);
  const shown = new Set<string>();
  for (const [name, state] of Object.entries(screen.DECISIONS_STATES)) {
    const { out } = await renderState(name);
    for (const m of marksIn(out)) found.add(m);
    for (const t of state.shows) shown.add(t);
  }
  const skip = (to: string | null): boolean => {
    if (!to) return false;
    if (to.startsWith("retired:")) return true;
    return /^frame:decisions#(heading|where|way-in|field-problems|chunk-error|chunk-loading|load-error|save-error|save-notes)$/.test(to);
  };
  const missing = parityItemsOf("decisions")
    .filter(([, it]) => it.to !== null && !skip(it.to))
    .filter(([, it]) => !drawn.has(it.to!) && !(shown.has(it.to!) && found.has(it.to!)))
    .map(([id, it]) => `${id} → ${it.to}`);
  assert.deepEqual(missing, [], "parity items missing their data-item mark");
});

test("the named states draw the brief's words: key area, fallback warnings, chain, test result, unavailable and Folders problems", async () => {
  const cases: [string, string, RegExp][] = [
    ["jev-env", "decisions.jev-key#from-env", /The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here\./],
    ["key-refused", "decisions.jev-key#refused", /Jev didn't accept that key, so it wasn't saved\. That key was revoked\./],
    ["key-not-saved", "decisions.jev-key#refused", /Paste the whole key: 20 to 512 characters, no spaces\. The key wasn't saved\./],
    ["key-confirm", "decisions.remove-key#confirm", /The stored key is deleted from this machine\. Jev stays switched on but can't answer until you save another\.[\s\S]*Remove Key[\s\S]*Cancel/],
    ["key-removing", "decisions.remove-key", /Removing…/],
    ["key-remove-failed", "decisions.remove-key", /The key is still stored\./],
    ["test-ok", "decisions.test#result", /Answered by Jev in 0\.4 s\./],
    ["test-fellback", "decisions.test#result", /Answered by haiku in 4\.1 s, after Jev was rate-limited\./],
    ["test-failure-timeout", "decisions.test#result", /No answer\. Jev timed out\. No answer in 8 s\./],
    ["fallback-options-unchecked", "decisions.fallback#options-unchecked", /Couldn't check which models are offered\.[\s\S]*Your saved choice stays, marked not verified\.[\s\S]*Check Again/],
    ["fallback-refused", "decisions.fallback#refused", /Claude Code doesn't offer haiku\. Your saved fallback model is unchanged\./],
    ["fallback-notes", "decisions.fallback#notes", /haiku is off by policy/],
    ["fallback-chain", "decisions.chain", /Asks Jev, then Claude Code · haiku\./],
    ["fallback-chain-none", "decisions.chain", /Unavailable: nothing can answer right now\. Nothing is checked\./],
    ["exclusions-invalid", "decisions.exclusions", /"relative\/path" isn't a full path\. Start it with \/ or ~\/\./],
    ["exclusions-many", "decisions.exclusions", /That's 101 folders\. Use at most 100\./],
  ];
  for (const [state, mark, want] of cases) {
    const { out } = await renderState(state);
    const inside = elementsOf(out, mark).map(textOf).join(" ");
    assert.ok(inside.length > 0, `${state}: ${mark} is drawn`);
    assert.match(inside, want, `${state}: ${mark}`);
  }
});
