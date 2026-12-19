// Run: pnpm test -- src/lib/settings-kit-summaries.test.ts
// Settings → Summaries on the Settings kit: its two staged forms (src/lib/settings-forms/summaries.ts) driven through
// createForm over a fake server of both routes: the summary line's two-model chain (per-slot rebase, only the two
// models written, today's sentences for Save waiting) and Session titles' switch, minute boxes and model rows.
// Time (R6): under 0.2 s warm; no SSR compile and no server app here (plain cells, fake transport).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionTitleSettings, SessionTitleSettingsInfo, SummarizerSettings, SummarizerSettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { withoutSubagentMarks } from "./session-title-settings-form";
import { FALLBACK_SWITCH, SESSION_TITLES_FORM, SUMMARY_LINE_FORM } from "./settings-forms/summaries";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

const DEEPSEEK = { backend: "pi" as const, model: "ollama-cloud/deepseek-v4.1-flash" };
const SONNET = { backend: "claude-code" as const, model: "claude-sonnet-5-5" };
const HAIKU = { backend: "pi" as const, model: "proof-pi/haiku" };

const titleDefaults = (): SessionTitleSettings => ({
  version: 1,
  enabled: true,
  intervalMinutes: 5,
  quietMinutes: 5,
  primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" },
  fallback: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" },
});

/** The two routes: the summary line's chain (topic-outline.json's summarizers) and Session titles' file. */
function server(init: { chain?: SummarizerSettings; titles?: SessionTitleSettings; unreadable?: string } = {}) {
  const s = {
    chain: init.chain ?? { primary: { ...DEEPSEEK }, fallback: { ...SONNET } },
    titles: init.titles ?? titleDefaults(),
    unreadable: init.unreadable,
    puts: [] as { path: string; body: unknown }[],
    fail: null as null | { path: string; status: number; error: string },
  };
  const summarizerInfo = (): SummarizerSettingsInfo => ({
    settings: s.chain,
    defaults: { primary: { ...DEEPSEEK }, fallback: { ...SONNET } },
    usingDefaults: false,
    beyond: 0,
    file: "/home/proof/.pi/agent/topic-outline.json",
    ...(s.unreadable ? { unreadable: s.unreadable } : {}),
  });
  const titlesInfo = (): SessionTitleSettingsInfo => ({
    settings: s.titles,
    defaults: titleDefaults(),
    backends: [
      { id: "pi", label: "pi", efforts: ["off", "low", "high"] },
      { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"] },
    ],
    file: "/home/proof/.pi/agent/sova/session-titles-settings.json",
  });
  const t: Transport = async (path, req) => {
    if (req?.method === "PUT") {
      const body = JSON.parse(String(req.body));
      s.puts.push({ path, body });
      if (s.fail?.path === path) return Response.json({ error: s.fail.error }, { status: s.fail.status });
      if (path === "/api/settings/summarizer") s.chain = body as SummarizerSettings;
      if (path === "/api/settings/session-titles") s.titles = body as SessionTitleSettings;
    }
    if (path === "/api/settings/summarizer") return Response.json(summarizerInfo());
    if (path === "/api/settings/session-titles") return Response.json(titlesInfo());
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

test("summary line: reads the two models; save writes only primary and fallback, each clean without extra keys", async () => {
  const { s, t } = server();
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  assert.deepEqual(form.field("summaries.line-models").value(), { primary: DEEPSEEK, fallback: SONNET });
  form.field("summaries.line-models").pick({ primary: DEEPSEEK, fallback: null });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ path: "/api/settings/summarizer", body: { primary: DEEPSEEK, fallback: null } }]);
  assert.ok(!form.dirty());
});

test("summary line: save rebases each slot on the fresh read — a slot the person left alone keeps the terminal's pick", async () => {
  const { s, t } = server();
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  // The terminal changes the primary while the person edits only the fallback.
  s.chain = { primary: { ...HAIKU }, fallback: { ...SONNET } };
  form.field("summaries.line-models").pick({ primary: DEEPSEEK, fallback: { backend: "claude-code", model: "claude-haiku-5-5" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [{ path: "/api/settings/summarizer", body: { primary: HAIKU, fallback: { backend: "claude-code", model: "claude-haiku-5-5" } } }], "the untouched primary keeps the terminal's pick");
  assert.deepEqual(form.field("summaries.line-models").saved(), s.chain);
});

test("summary line: an edit the fresh file already holds writes nothing", async () => {
  const { s, t } = server();
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  // The terminal changes the fallback to what the person then picks.
  s.chain = { primary: { ...DEEPSEEK }, fallback: null };
  form.field("summaries.line-models").pick({ primary: DEEPSEEK, fallback: null });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts, [], "nothing left to write once the edited slot matches the fresh file");
  assert.deepEqual(form.field("summaries.line-models").saved(), { primary: DEEPSEEK, fallback: null });
});

test("summary line: Save waits in today's sentences for a missing model or a fallback that is its primary", async () => {
  const { s, t } = server();
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  const set = (next: SummarizerSettings) => form.field("summaries.line-models").pick(next);
  set({ primary: { backend: "pi", model: "" }, fallback: null });
  assert.equal(form.problem(), "Summaries needs a primary model.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  set({ primary: DEEPSEEK, fallback: { backend: "pi", model: "" } });
  assert.equal(form.problem(), "Summaries needs a fallback model.");
  set({ primary: DEEPSEEK, fallback: { ...DEEPSEEK } });
  assert.equal(form.problem(), "Summaries has a fallback that's the same model as its primary.");
  set({ primary: DEEPSEEK, fallback: { ...SONNET } });
  assert.equal(form.problem(), null);
  assert.deepEqual(s.puts, [], "a held Save sends nothing");
});

test("summary line: an unreadable file holds the form in today's sentence", async () => {
  const { t } = server({ unreadable: "/home/proof/.pi/agent/topic-outline.json isn't valid JSON (Unexpected end of input)" });
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  assert.equal(form.problem(), "Summaries can't be saved: its file can't be read.");
});

test("summary line: a refusal keeps the edit in the server's words; a failed read is the form's load error", async () => {
  const { s, t } = server();
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  s.fail = { path: "/api/settings/summarizer", status: 409, error: "/tmp/topic-outline.json isn't valid JSON. Fix or remove it, then save again" };
  form.field("summaries.line-models").pick({ primary: DEEPSEEK, fallback: null });
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(form.error()?.message, s.fail.error);
  assert.ok(form.dirty(), "the edit waits");
  assert.deepEqual(form.field("summaries.line-models").value(), { primary: DEEPSEEK, fallback: null }, "a refusal keeps the edit");
  s.fail = null;
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.ok(!form.dirty());
});

test("session titles: a refused or failed save keeps what was typed and shows the server's words", async () => {
  for (const [status, outcome] of [[409, "refused"], [500, "failed"]] as const) {
    const { s, t } = server();
    const form = createForm(SESSION_TITLES_FORM, t, plainCells);
    await form.load();
    form.field("summaries.titles-on").pick(false);
    form.field("summaries.titles-interval").input("7");
    s.fail = { path: "/api/settings/session-titles", status, error: "The server said no." };
    const out = await form.save();
    assert.equal(out.status, outcome);
    assert.equal(form.error()?.message, "The server said no.");
    assert.ok(form.dirty(), `${status}: the edit waits`);
    assert.equal(form.field("summaries.titles-on").value(), false, `${status}: the switch keeps its edit`);
    assert.equal(form.field("summaries.titles-interval").text(), "7", `${status}: the typed minutes stay as typed`);
    assert.equal(form.field("summaries.titles-interval").value(), 7);
    s.fail = null;
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.equal(s.puts.at(-1)?.body && (s.puts.at(-1)!.body as SessionTitleSettings).intervalMinutes, 7);
  }
});

test("summary line: a saved fallback turns off and on through the Fallback switch (SUM-011, V3)", async () => {
  const { s, t } = server({ chain: { primary: { ...DEEPSEEK }, fallback: { ...SONNET } } });
  const form = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await form.load();
  const fallback = form.part("summaries.line-models", FALLBACK_SWITCH);
  assert.equal(fallback.value(), true, "a saved fallback is on");
  fallback.pick(false);
  assert.deepEqual(form.field("summaries.line-models").value(), { primary: DEEPSEEK, fallback: null });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(s.puts.at(-1)?.body, { primary: DEEPSEEK, fallback: null }, "the switch off writes no fallback");
  const reopened = createForm(SUMMARY_LINE_FORM, t, plainCells);
  await reopened.load();
  assert.deepEqual(reopened.field("summaries.line-models").value(), { primary: DEEPSEEK, fallback: null }, "the none choice reads back");
  const back = reopened.part("summaries.line-models", FALLBACK_SWITCH);
  back.pick(true);
  assert.deepEqual(reopened.field("summaries.line-models").value(), { primary: DEEPSEEK, fallback: { backend: "pi", model: "" } }, "on adds a row on the primary's backend with no model yet");
  assert.equal(reopened.problem(), "Summaries needs a fallback model.");
  assert.deepEqual(await reopened.save(), { status: "skipped", why: "invalid" });
});

test("session titles: reads the five settings; save puts the whole file and returns what the server holds", async () => {
  const { s, t } = server();
  const form = createForm(SESSION_TITLES_FORM, t, plainCells);
  await form.load();
  assert.equal(form.field("summaries.titles-on").value(), true);
  assert.equal(form.field("summaries.titles-interval").value(), 5);
  assert.equal(form.field("summaries.titles-quiet").value(), 5);
  form.field("summaries.titles-on").pick(false);
  form.field("summaries.titles-interval").input("30");
  form.field("summaries.titles-quiet").input("10");
  form.field("summaries.titles-primary").pick({ backend: "pi", model: "proof-pi/haiku", effort: "low" });
  form.field("summaries.titles-fallback").pick(null);
  assert.equal(form.problem(), null);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(s.puts.length, 1);
  assert.deepEqual(s.puts[0], {
    path: "/api/settings/session-titles",
    body: {
      version: 1,
      enabled: false,
      intervalMinutes: 30,
      quietMinutes: 10,
      primary: { backend: "pi", model: "proof-pi/haiku", effort: "low" },
      fallback: null,
    },
  });
  assert.ok(!form.dirty());
  assert.equal(form.field("summaries.titles-on").saved(), false);
});

test("session titles: Save waits in today's sentences, one at a time", async () => {
  const { t } = server();
  const form = createForm(SESSION_TITLES_FORM, t, plainCells);
  await form.load();
  const primary = (c: WorkerChoice) => form.field("summaries.titles-primary").pick(c);
  const fallback = (c: WorkerChoice | null) => form.field("summaries.titles-fallback").pick(c);
  const problem = () => form.problem();
  primary({ backend: "pi", model: "", effort: "off" });
  assert.equal(problem(), "Session titles: Choose a primary model.");
  primary({ backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "" });
  assert.equal(problem(), "Session titles: Choose an effort for the primary model.");
  primary(titleDefaults().primary);
  fallback({ backend: "claude-code", model: "", effort: "low" });
  assert.equal(problem(), "Session titles: Choose a fallback model, or no fallback.");
  fallback({ backend: "claude-code", model: "claude-sonnet-5-5", effort: "" });
  assert.equal(problem(), "Session titles: Choose an effort for the fallback model.");
  fallback({ ...titleDefaults().primary });
  assert.equal(problem(), "Session titles: The fallback is the same as the primary. Choose another model, or no fallback.");
  fallback(null);
  assert.equal(problem(), null);
});

test("session titles: typed minutes keep their raw text, are refused in the shared rule's words, and block Save", async () => {
  const { s, t } = server();
  const form = createForm(SESSION_TITLES_FORM, t, plainCells);
  await form.load();
  const interval = form.field("summaries.titles-interval");
  interval.input("1e");
  assert.equal(interval.text(), "1e");
  assert.equal(interval.problem(), "Minutes between checks must be a whole number from 1 to 1,440.");
  assert.deepEqual(await form.save(), { status: "skipped", why: "invalid" });
  assert.deepEqual(s.puts, []);
  form.field("summaries.titles-quiet").input("1441");
  form.discard();
  assert.equal(form.field("summaries.titles-quiet").text(), "5");
  form.field("summaries.titles-quiet").input("1441");
  assert.equal(form.field("summaries.titles-quiet").problem(), "Quiet minutes must be a whole number from 0 to 1,440.");
});

test("session titles' offer drops Delegate's subagent marks: a title model obeys only the global policy (SUM-032)", () => {
  const opts = { backends: [{ id: "pi" as const, label: "pi", models: [{ id: "a/b", efforts: ["off"], denied: "off for subagents" }] }, { id: "claude-code" as const, label: "Claude Code", models: null }] };
  const out = withoutSubagentMarks(opts as never)!;
  assert.deepEqual(out.backends[0]!.models, [{ id: "a/b", efforts: ["off"] }]);
  assert.equal(out.backends[1]!.models, null);
  assert.equal(withoutSubagentMarks(undefined), undefined);
});
