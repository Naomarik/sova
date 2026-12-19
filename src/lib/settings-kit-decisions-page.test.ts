// Settings → Decisions on the Settings kit, page side: its page (src/lib/settings-pages/decisions.ts) and the
// screen's views and G3 editors (src/components/DecisionSettings.tsx), string-rendered over its real forms in the
// read state and in every named state (src/lib/decisions-states.test.helper.ts), with every parity mark and quoted
// word found.
// Time (R6): cold in a fresh scratch copy about 1.1-1.2 s (the shared kit SSR helper compiles 8 modules since
// trunk 1c1f3eded; the closure guard holds the count); later runs reuse .cache/settings-kit-ssr by content hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { DecisionSaveResult, DecisionSettings, DecisionSettingsInfo } from "../../shared/protocol";
import type { ActionBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { PAGE } from "./settings-pages/decisions";
import { snapshotSource } from "./decisions-states.test.helper";
import { setFormSource, type DecisionSource } from "./decisions-screen";
import { DECISIONS_FORM_OPTIONS } from "./decisions-draft";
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
  makeDecisionsViews(source: DecisionSource): Readonly<Record<string, () => unknown>>;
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
  // source with no server answer yet.
  const source = snapshotSource({}, forms);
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
    "Compares decisions recorded in hand-off sessions and sends contradictions to whoever decides. Only the decision text is sent.",
    "Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label.",
    "Sessions started in the pi terminal stay on this machine.",
    "One per line. Sessions in these folders, and their subfolders, are never checked.",
    "Checked with Jev before it's stored, and kept on this machine only. Sova never shows it again.",
  ]) {
    assert.ok(textOf(out).includes(words), words);
  }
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

test("DEC-025/026/027: None and A model are kit choice cards over the fallback field, and the picker shows under A model", async () => {
  // The read state: a fallback of none draws both cards and no picker; no interim None switch remains.
  const { out } = await renderState();
  const noneCard = elementsOf(out, "decisions.fallback#none")[0] ?? "";
  assert.ok(noneCard.length > 0, "the None card is drawn");
  assert.match(noneCard, /<label class="choice" data-item="decisions\.fallback#none">[\s\S]*?<input\b[^>]*type="radio"/, "None is a kit choice card with a radio");
  assert.match(textOf(noneCard), /None/);
  const modelCard = elementsOf(out, "decisions.fallback#model").find((el) => /<input\b[^>]*type="radio"/.test(el)) ?? "";
  assert.match(textOf(modelCard), /A model/, "A model is the other card, on decisions.fallback#model");
  assert.doesNotMatch(noneCard, /role="switch"/, "the interim None switch is gone");
  assert.ok(!elementsOf(out, "decisions.fallback").some((el) => /role="switch"/.test(el)), "the fallback row draws no switch");
  // A saved model: the A model card is checked and the worker picker shows under decisions.fallback#model.
  const { out: saved } = await renderState("fallback-chain");
  const savedCard = elementsOf(saved, "decisions.fallback#model").find((el) => /<input\b[^>]*type="radio"/.test(el)) ?? "";
  assert.match(savedCard, /<input\b[^>]*type="radio"[^>]*checked/, "A model is checked with a saved fallback");
  const picker = elementsOf(saved, "decisions.fallback#model").find((el) => /<select\b/.test(el)) ?? "";
  assert.ok(picker.length > 0, "the picker is drawn under decisions.fallback#model");
  assert.match(textOf(picker), /Backend[\s\S]*Model[\s\S]*Effort/);
  assert.match(textOf(elementsOf(saved, "decisions.fallback")[0] ?? ""), /Fallback model/, "the row keeps its Fallback model legend");
});

test("the screen component passes PageView its row drawers, so Folders draws as the kit list row (Kit item 138)", async () => {
  assert.ok(screen.DECISIONS_ROW_DRAWERS.list, "the screen's own module exports the list drawer");
  // SSR of the component itself: onMount does not run, so it reads nothing and draws the page's rows over its forms.
  const out = html(() => screen.DecisionSettingsSection());
  const folders = elementsOf(out, "decisions.exclusions")[0] ?? "";
  assert.ok(folders.length > 0, "Folders is drawn");
  assert.match(folders, /class="field row-list"/, "Folders is drawn through the list drawer PageView was given, never a blank row");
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
