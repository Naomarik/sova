// Settings → General on the Settings kit: its hand-written form edges over a fake server of its routes — the Updates
// staged form's whole policy (holding a release saves Upgrade automatically off, branch and release checks, a refusal
// keeping the edits), the browser preferences' immediate saves and refusals in the rule's own words, the blur repair's
// announcement, and Agents' CPU's announcement and unsupported reason. The page, its views and its named states are
// checked by the generated R1 render test (src/lib/settings-kit-r1-general.test.ts) and the generated per-setting suite
// (src/lib/settings-r2-general.test.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { UpdateRelease, UpdatesSettings, UpdatesState } from "../../shared/protocol";
import type { FieldBinding, FormBinding, PartSpec, Transport } from "../../shared/settings-kit";
import { announcement, unannounce } from "./ui-state";
import { noteAgentCpu } from "./general-state";
import { repairRecentCount } from "./recent";
import { AGENT_CPU_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, END_REVIEW_FORM, GENERAL_FORM_OPTIONS, UPDATES_FORM, updatesBodyOf } from "./settings-forms/general";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { gatedForms } from "./settings-draft";
import "./general-draft";
import { FORMS } from "./settings-forms/index";

// A stand-in localStorage for this browser's four keys.
const items = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  get length() {
    return items.size;
  },
  clear: () => items.clear(),
  getItem: (k) => items.get(k) ?? null,
  key: (i) => [...items.keys()][i] ?? null,
  removeItem: (k) => void items.delete(k),
  setItem: (k, v) => void items.set(k, String(v)),
};

const stateOf = (settings: UpdatesSettings): UpdatesState => ({
  settings,
  running: { head: "a".repeat(40), startedHead: "a".repeat(40), version: null, baseVersion: "v0.3.2", pastBase: 86, branch: "master", kind: "developer", canUpgrade: true, whyNot: null },
  lastCheck: null,
  checking: false,
  checksOff: false,
  nextCheckAt: null,
  job: null,
  available: false,
  autoRefusal: null,
  notesAvailable: false,
  releases: null,
});

/** The Updates routes: GET /api/updates answers the settings; PUT records the body and refuses on demand. */
function updatesServer(init: Partial<UpdatesSettings> = {}) {
  const s = {
    settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false, ...init } as UpdatesSettings,
    puts: [] as UpdatesSettings[],
    fail: null as null | { status: number; error: string },
  };
  const t: Transport = async (path, req) => {
    if (path === "/api/updates" && !req?.method) return Response.json(stateOf(s.settings));
    if (path === "/api/updates/settings" && req?.method === "PUT") {
      const body = JSON.parse(String(req.body)) as UpdatesSettings;
      s.puts.push(body);
      if (s.fail) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      s.settings = body;
      return Response.json(stateOf(s.settings));
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

test("the Updates form saves the whole policy; holding a release saves Upgrade automatically off", async () => {
  const { s, t } = updatesServer();
  const form = createForm(UPDATES_FORM, t, plainCells);
  await form.load();
  form.field("general.auto-check").pick(false);
  form.field("general.auto-upgrade").pick(true);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ source: { kind: "stable" }, autoCheck: false, autoUpgrade: true }]);
  assert.equal(form.dirty(), false);
  s.puts.length = 0;
  form.field("general.update-source").pick({ kind: "release", tag: "v0.18.2" } as never);
  assert.equal(form.field("general.auto-upgrade").value(), true, "the switch keeps what the user left until saved");
  await form.save();
  assert.deepEqual(s.puts, [{ source: { kind: "release", tag: "v0.18.2" }, autoCheck: false, autoUpgrade: false }], "holding saves Upgrade automatically off");
  assert.equal(form.field("general.auto-upgrade").saved(), false);
});

test("a branch needs a name git takes and a held release needs one chosen; Save waits with the form's sentence", async () => {
  const { s, t } = updatesServer();
  const form = createForm(UPDATES_FORM, t, plainCells);
  await form.load();
  form.field("general.update-source").pick({ kind: "branch", branch: "" } as never);
  assert.equal(form.problem(), "Updates: Name the branch.");
  assert.equal((await form.save()).status, "skipped");
  form.field("general.update-source").pick({ kind: "branch", branch: "two words" } as never);
  assert.equal(form.problem(), "Updates: two words isn't a branch name git takes.");
  form.field("general.update-source").pick({ kind: "release", tag: "" } as never);
  assert.equal(form.problem(), "Updates: Choose a release.");
  assert.deepEqual(s.puts, [], "nothing written while the form waits");
});

test("a refused Updates save keeps the edits and says the server's words", async () => {
  const { s, t } = updatesServer();
  const form = createForm(UPDATES_FORM, t, plainCells);
  await form.load();
  s.fail = { status: 400, error: "Updates: Sova's repository has no branch feat/none." };
  form.field("general.update-source").pick({ kind: "branch", branch: "feat/none" } as never);
  const out = await form.save();
  assert.deepEqual(out, { status: "refused", message: s.fail.error, partial: false, http: 400 });
  assert.equal(form.error()?.message, s.fail.error);
  assert.ok(form.dirty(), "the edit stays to fix");
  assert.equal(updatesBodyOf({ "general.update-source": { kind: "release", tag: "v0.18.2" }, "general.auto-check": true, "general.auto-upgrade": true }).autoUpgrade, false);
});

test("General's release choices provider holds the live list: a live pick is taken, an outside pick is refused in the part's words, a saved outside tag stays pickable", async () => {
  const SHA = "a".repeat(40);
  const live: UpdateRelease[] = [
    { tag: "v0.19.0", sha: SHA, date: null, newest: true, running: false, older: false, withdrawn: null, notesUrl: null },
    { tag: "v0.18.2", sha: SHA, date: null, newest: false, running: true, older: false, withdrawn: null, notesUrl: null },
  ];
  const s = { settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false } as UpdatesSettings };
  const t: Transport = async (path, req) => {
    if (path === "/api/updates" && !req?.method) return Response.json({ ...stateOf(s.settings), releases: { at: "2026-12-01T10:00:00Z", releases: live } });
    if (path === "/api/updates/settings" && req?.method === "PUT") {
      s.settings = JSON.parse(String(req.body)) as UpdatesSettings;
      return Response.json({ ...stateOf(s.settings), releases: { at: "2026-12-01T10:00:00Z", releases: live } });
    }
    return new Response("no route", { status: 404 });
  };
  const form = createForm(UPDATES_FORM, t, plainCells, GENERAL_FORM_OPTIONS(UPDATES_FORM, () => []));
  await form.load();
  const options = GENERAL_FORM_OPTIONS(UPDATES_FORM, () => []);
  assert.deepEqual(options.choicesNow?.("general.update-source#tag"), ["v0.19.0", "v0.18.2"], "the provider answers the live list's tags");
  assert.equal(options.choicesNow?.("general.update-source#branch-name"), undefined, "another part has no live choices");
  const TAG: PartSpec<{ kind: string; tag?: string }, string> = {
    key: "tag",
    label: "Release",
    kind: "choice",
    choices: [],
    choicesFrom: "release-choices",
    read: (w) => (w?.kind === "release" && w.tag ? w.tag : undefined),
    toValue: (_, tag) => ({ kind: "release", tag }),
  };
  const tag = form.part("general.update-source", TAG);
  tag.pick("v0.18.2");
  assert.equal(tag.value(), "v0.18.2", "a live pick is taken");
  assert.throws(
    () => tag.pick("v0.99.0"),
    (err: unknown) => err instanceof Error && err.message === 'settings kit: general.update-source#tag has no choice "v0.99.0"',
    "a pick outside the live list is refused in the part's own words",
  );
  // A saved tag outside the live list stays pickable (and is labelled outside by the row).
  s.settings = { source: { kind: "release", tag: "v0.16.0" }, autoCheck: true, autoUpgrade: false };
  await form.load();
  tag.pick("v0.16.0");
  assert.equal(tag.value(), "v0.16.0", "the saved tag outside the live list stays pickable");
});

test("Sessions in Recent is a page number row with Kit 66's repairOnBlur (GEN-004), not its interim editor", async () => {
  const { PAGE } = await import("./settings-pages/general");
  const section = PAGE.sections.find((s) => s.id === "sidebar-transcript")!;
  const item = section.items.find((i) => "row" in i && i.row === "general.recent-count") as { copy?: { hint?: string; repairOnBlur?: { announce?: string } } } | undefined;
  assert.ok(item, "general.recent-count is a page row, not an editor");
  assert.equal(item.copy?.repairOnBlur?.announce, "Recent shows {n} sessions.", "the row carries GEN-004's announced sentence");
  assert.match(item.copy?.hint ?? "", /^The top of the sidebar lists this many sessions/);
  assert.equal(section.items.some((i) => "editor" in i && i.editor === "recent-count"), false, "the interim editor is gone");
});

test("the browser preferences save at once in this browser's storage; a count the rule refuses is stored never, said in its words, and repaired on leaving", async () => {
  const t: Transport = async () => new Response("no route", { status: 404 });
  items.clear();
  const form = createForm(BROWSER_FORM, t, plainCells);
  await form.load();
  const recent = form.field("general.recent-count") as FieldBinding<number>;
  recent.input("7");
  await form.save();
  assert.equal(items.get("sova:recent-count"), "7", "a valid count applies as typed");
  recent.input("2");
  assert.equal(recent.problem(), "Sessions in Recent must be a whole number from 3 to 20.");
  assert.equal((await form.save()).status, "skipped");
  assert.equal(items.get("sova:recent-count"), "7", "an invalid count is never stored");
  const was = { "general.recent-count": 7, "general.compress-work": true, "general.summary-line": true, "general.hover-details": false };
  const refused = await BROWSER_FORM.write(t, { ...was, "general.recent-count": 2 } as never, { values: was });
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.message, "Sessions in Recent must be a whole number from 3 to 20.");
  // Leaving the field repairs it through Kit 66's number drawer (settings-rows-number / settings-kit-number-drawers): 7.5 -> 8,
  // unusable text -> the default; the immediate form saves the repaired count at once. GEN-004's sentence and the
  // page's own repair copy are checked by settings-kit-r1-general's "recent repaired" state.
  recent.input(String(repairRecentCount("7.5")));
  await form.save();
  await Promise.resolve();
  assert.equal(items.get("sova:recent-count"), "8");
  recent.input(String(repairRecentCount("abc")));
  await form.save();
  await Promise.resolve();
  assert.equal(items.get("sova:recent-count"), "5", "unusable text means the default");
  form.field("general.compress-work").pick(false);
  form.field("general.summary-line").pick(false);
  form.field("general.hover-details").pick(true);
  await form.save();
  assert.equal(items.get("sova:compress-work"), "false");
  assert.equal(items.get("sova:show-summaries"), "false");
  assert.equal(items.get("sova:row-hover-card"), "true");
});

test("General has three footer forms, End review, How the coordinator briefs and Updates, made by the kit; the immediate forms never join it", () => {
  const mine = gatedForms().filter((f) => f.tab === "general");
  assert.deepEqual(mine.map((f) => f.label), ["End review", "How the coordinator briefs", "Updates"]);
  assert.ok(mine.every((f) => f.kit === true));
});

test("Agents' CPU announces the accepted ceiling, or that every core is available again, and is disabled with its reason when unsupported", async () => {
  const cpu: AgentCpuState = { available: true, why: null, cores: 8, maxCores: null, inForce: null };
  const t: Transport = async (path, req) => {
    if (path !== "/api/settings/agent-cpu") return new Response("no route", { status: 404 });
    if (req?.method === "PUT") cpu.maxCores = (JSON.parse(String(req.body)) as { maxCores: number | null }).maxCores;
    return Response.json(cpu);
  };
  const form = createForm(AGENT_CPU_FORM, t, plainCells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
  await form.load();
  const f = form.field("general.agent-cpu");
  f.input("4");
  await form.save();
  await Promise.resolve();
  assert.equal(announcement(), "Agents may now use at most 4 of 8 cores.");
  unannounce(announcement());
  f.input("");
  await form.save();
  await Promise.resolve();
  assert.equal(announcement(), "Agents may use every core again.");
  unannounce(announcement());
  cpu.available = false;
  cpu.why = "Only Sova's installed service sets this; this copy runs outside a systemd service.";
  f.input("3");
  await form.save();
  await form.load();
  assert.equal(f.disabled(), cpu.why, "unsupported: the field is off in the answer's words");
  noteAgentCpu(null);
  assert.equal(GENERAL_FORM_OPTIONS(UPDATES_FORM, () => []).locked, undefined);
});

test("each server-backed form's failed read draws its own read-failed words in its own banner (GEN-009, GEN-030, GEN-036, GEN-046)", async () => {
  const { loadR1Screen, elementsOf, textOf } = await import("./settings-kit/r1.test.helper");
  const { renderToString } = await import("solid-js/web");
  const { PAGES } = await import("./settings-pages/index");
  const { GENERAL_WORDS } = await import("./settings-forms/general");
  const loaded = await loadR1Screen("general", { component: new URL("../components/GeneralSettings.r1.test.helper.tsx", import.meta.url), words: "GENERAL_WORDS", views: "GENERAL_VIEWS", editors: "GENERAL_EDITORS", rowDrawers: "GENERAL_ROW_DRAWERS" });
  const ok = (path: string): Response => {
    if (path === "/api/updates") return Response.json(stateOf({ source: { kind: "stable" }, autoCheck: true, autoUpgrade: false }));
    if (path === "/api/settings") return Response.json({ experimental: { antigravity: false }, alignment: { review: false }, storage: { chatHomes: true } });
    if (path === "/api/settings/context-approval") return Response.json({ allowWithoutAsking: true });
    if (path === "/api/settings/agent-cpu") return Response.json({ available: true, why: null, cores: 8, maxCores: null, inForce: null });
    if (path === "/api/settings/team-briefing-mode") return Response.json({ mode: "all", file: "/agent/team-briefing-mode.json" });
    if (path === "/api/settings/end-review") return Response.json({ on: true, file: "/agent/end-review.json" });
    return new Response("no route", { status: 404 });
  };
  const html = (f: () => unknown) =>
    renderToString(f as never)
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  const check = [
    { label: "Chat homes", form: CHAT_HOMES_FORM, readFailed: "Couldn't read these settings.", readUnchanged: "Nothing was changed." },
    { label: "Context files and skills", form: CONTEXT_FORM, readFailed: "Couldn't read this setting.", readUnchanged: "Nothing was changed." },
    { label: "Agents' CPU", form: AGENT_CPU_FORM, readFailed: "Couldn't read this setting.", readUnchanged: "Nothing was changed." },
    { label: "Updates", form: UPDATES_FORM, readFailed: "Couldn't read this machine's update settings.", readUnchanged: "Nothing was changed. Close and open Settings to try again." },
    { label: "End review", form: END_REVIEW_FORM, readFailed: "Couldn't read End review.", readUnchanged: "Nothing was changed." },
  ];
  for (const c of check) {
    const forms: FormBinding<any>[] = [];
    for (const spec of FORMS.general) {
      const t: Transport = async (path) => (spec === c.form ? new Response(JSON.stringify({ error: "boom" }), { status: 500 }) : ok(path));
      const form = createForm(spec, t, plainCells, GENERAL_FORM_OPTIONS(spec, () => []));
      await form.load();
      forms.push(form);
    }
    const out = html(() => loaded.PageView({ page: PAGES.general, forms, words: GENERAL_WORDS, views: loaded.views, editors: loaded.editors, rowDrawers: loaded.rowDrawers }));
    const banners = elementsOf(out, "frame:general#load-error");
    assert.equal(banners.length, 1, `${c.label}: one failed form draws one read-failed banner`);
    const said = textOf(banners[0]!);
    assert.ok(said.includes(c.readFailed), `${c.label}: its banner says its own readFailed "${c.readFailed}" (got: ${said.slice(0, 160)})`);
    assert.ok(said.includes(c.readUnchanged), `${c.label}: its banner says its own readUnchanged "${c.readUnchanged}" (got: ${said.slice(0, 160)})`);
    assert.equal(said.includes("boom"), false, `${c.label}: its banner never carries the server's raw error text (got: ${said.slice(0, 160)})`);
    for (const other of check) if (other !== c && other.readFailed !== c.readFailed) assert.ok(!said.includes(other.readFailed), `${c.label}: its banner doesn't say another form's words "${other.readFailed}"`);
  }
  // Several failed forms draw the page's one banner, titled with the page's words and saying each unique unchanged sentence once,
  // never the server's raw error text (Kit item 118).
  {
    const failed = new Set<unknown>([CHAT_HOMES_FORM, CONTEXT_FORM, AGENT_CPU_FORM, UPDATES_FORM, END_REVIEW_FORM]);
    const forms: FormBinding<any>[] = [];
    for (const spec of FORMS.general) {
      const t: Transport = async (path) => (failed.has(spec) ? new Response(JSON.stringify({ error: "boom" }), { status: 500 }) : ok(path));
      const form = createForm(spec, t, plainCells, GENERAL_FORM_OPTIONS(spec, () => []));
      await form.load();
      forms.push(form);
    }
    const out = html(() => loaded.PageView({ page: PAGES.general, forms, words: GENERAL_WORDS, views: loaded.views, editors: loaded.editors, rowDrawers: loaded.rowDrawers }));
    const banners = elementsOf(out, "frame:general#load-error");
    assert.equal(banners.length, 1, "several failed forms draw the page's one read-failed banner");
    const said = textOf(banners[0]!);
    assert.ok(said.includes("Couldn't read these settings."), `several failed: the banner title is the page's own words (got: ${said.slice(0, 160)})`);
    assert.ok(said.includes("Nothing was changed. Close and open Settings to try again."), `several failed: Updates' unchanged sentence is said (got: ${said.slice(0, 200)})`);
    assert.equal((said.match(/Nothing was changed\./g) ?? []).length, 2, `several failed: each unique unchanged sentence is said once (got: ${said.slice(0, 200)})`);
    assert.equal(said.includes("boom"), false, `several failed: the banner never carries the server's raw error text (got: ${said.slice(0, 160)})`);
    assert.equal(said.includes("Couldn't read this setting."), false, "several failed: no single form's own title is drawn");
    assert.equal(said.includes("Couldn't read this machine's update settings."), false, "several failed: no single form's own title is drawn");
  }
});
