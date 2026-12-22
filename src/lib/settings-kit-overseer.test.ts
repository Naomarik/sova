// Run: pnpm test -- src/lib/settings-kit-overseer.test.ts
// Settings → Overseer on the Settings kit: its one staged form (src/lib/settings-forms/overseer.ts) driven through
// createForm over a fake server of its two routes (settings and standing notes): the whole settings read, the
// defaults completed for an older server (OVR-005), the two writes of one Save (OVR-002), newer composer choices and
// notes appended by the Overseer kept (OVR-056), the notes clash and merged-too-long refusals (OVR-008, OVR-046), a
// partial save (OVR-007) and the checks that hold Save (OVR-038…OVR-044, OVR-051).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OverseerSettings, OverseerSettingsInfo } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import {
  NOTES_CONFLICT_MESSAGE,
  NOTES_TOO_LONG_MESSAGE,
  EXPLORER_NEEDS,
  canAddQuickAction,
  capOf,
  capsChangedFromDefault,
  newQuickAction,
  perMessageSummary,
  runningNowLine,
} from "./overseer-form";
import { NOTES_ROUTE, OVERSEER_FORM, SETTINGS_ROUTE } from "./settings-forms/overseer";
import { OVERSEER } from "../../shared/settings/overseer";
import { KIT_DRAWN } from "./settings/kit-drawn";
import { placedSettings, screenScope } from "./settings/screen-scope";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";

const defaults = () => ({
  quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })),
  caps: { ...DEFAULT_CAPS },
  explorer: defaultExplorer(),
  pairNotesEachWay: DEFAULT_PAIR_NOTES,
});

const freshSettings = (): OverseerSettings => ({
  version: 2,
  model: null,
  thinking: null,
  extraSystemPrompt: "",
  proactivity: "badge",
  quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })),
  caps: { ...DEFAULT_CAPS },
  explorer: defaultExplorer(),
  autoResume: true,
  pairNotesEachWay: DEFAULT_PAIR_NOTES,
});

/** A fake server of the two routes; `failSettings`/`failNotes` refuse a write, `notesBase` checks PUT `base`. */
function server(init: { settings?: Partial<OverseerSettings>; notes?: string; defaults?: Partial<ReturnType<typeof defaults>> } = {}) {
  const s = {
    settings: { ...freshSettings(), ...(init.settings ?? {}) } as OverseerSettings,
    notes: init.notes ?? "",
    defaults: { ...defaults(), ...(init.defaults ?? {}) },
    puts: [] as OverseerSettings[],
    notesPuts: [] as { text: string; base?: string }[],
    warnings: [] as string[],
    failSettings: null as null | { status: number; error: string },
    failNotes: null as null | { status: number; error: string },
    readFails: null as null | "settings" | "notes" | "both",
    file: "/home/proof/.pi/agent/sova/overseer.json",
  };
  const info = (): OverseerSettingsInfo => ({ settings: s.settings, defaults: s.defaults, file: s.file });
  const t: Transport = async (path, req) => {
    if (path === SETTINGS_ROUTE) {
      if (!req?.method) {
        if (s.readFails === "settings" || s.readFails === "both") return Response.json({ error: "the settings file couldn't be read" }, { status: 500 });
        return Response.json(info());
      }
      if (req.method === "PUT") {
        const body = JSON.parse(String(req.body)) as OverseerSettings;
        s.puts.push(body);
        if (s.failSettings) return Response.json({ error: s.failSettings.error }, { status: s.failSettings.status });
        // The server keeps the memory switch its own route writes (server/overseer.ts saveOverseerSettings).
        s.settings = { ...body, ...(s.settings.memory ? { memory: s.settings.memory } : {}) };
        return Response.json({ ...info(), warnings: s.warnings });
      }
    }
    if (path === NOTES_ROUTE) {
      if (!req?.method) {
        if (s.readFails === "notes" || s.readFails === "both") return Response.json({ error: "the notes file couldn't be read" }, { status: 500 });
        return Response.json({ text: s.notes });
      }
      if (req.method === "PUT") {
        const body = JSON.parse(String(req.body)) as { text: string; base?: string };
        s.notesPuts.push(body);
        if (s.failNotes) return Response.json({ error: s.failNotes.error, text: s.notes }, { status: s.failNotes.status });
        if (body.base !== undefined && body.base !== s.notes) {
          return Response.json({ error: "The standing notes changed since you opened them (the Overseer added one). Nothing was saved.", text: s.notes }, { status: 409 });
        }
        s.notes = body.text;
        return Response.json({ text: s.notes });
      }
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

async function loaded(init?: Parameters<typeof server>[0]) {
  const { s, t } = server(init);
  const form = createForm(OVERSEER_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return { s, t, form };
}

test("one form reads both files: an older server's missing limits come from the defaults, never blank or red", async () => {
  const caps = { ...DEFAULT_CAPS } as Record<string, unknown>;
  delete caps.archivesPerTurn;
  delete caps.gatherPerTurn;
  delete caps.extRunsPerTurn;
  const { form } = await loaded({ settings: { caps: { ...caps, createPerTurn: 7 } as never, pairNotesEachWay: undefined }, defaults: { caps: { ...DEFAULT_CAPS, archivesPerTurn: 44 } as never } });
  assert.equal(form.field("overseer.sessions-created").value(), 7, "a limit the older server sent keeps its value");
  assert.equal(form.field("overseer.sessions-archived").value(), 44, "a missing limit takes the server's default");
  assert.equal(form.field("overseer.gatherings-started").value(), DEFAULT_CAPS.gatherPerTurn, "else Sova's default");
  assert.equal(form.field("overseer.extension-commands").value(), DEFAULT_CAPS.extRunsPerTurn);
  assert.equal(form.field("overseer.pair-notes").value(), DEFAULT_PAIR_NOTES);
  for (const id of ["overseer.sessions-archived", "overseer.gatherings-started", "overseer.extension-commands", "overseer.pair-notes"] as const) {
    assert.equal(form.field(id).problem(), null, `${id}: never blank or red`);
    assert.equal(form.field(id).text(), String(form.field(id).value()));
  }
  assert.equal(form.dirty(), false);
});

test("a failed read of either file fails the form, and loading again reads both", async () => {
  const { s, t } = await loaded();
  s.readFails = "notes";
  const form = createForm(OVERSEER_FORM, t, plainCells);
  await form.load();
  assert.match(form.loadError() ?? "", /notes file couldn't be read/);
  s.readFails = null;
  await form.load();
  assert.equal(form.loadError(), null);
  assert.equal(form.field("overseer.notes").value(), "");
});

test("one Save writes the settings file and the notes as two writes; untouched newer composer choices keep the file's values", async () => {
  const { s, form } = await loaded({ notes: "Keep it short.\n" });
  // The composer switched the model and the Overseer appended a note while the form was open.
  s.settings.model = "claude-code/claude-sonnet-5-5";
  s.notes = "Keep it short.\nAsk before archiving.\n";
  form.field("overseer.sessions-created").input("7");
  form.field("overseer.notes").input("Keep it short.\nPrefer small branches.\n");
  const out = await form.save();
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.equal(s.puts.length, 1, "one settings write");
  assert.equal(s.puts[0]!.caps.createPerTurn, 7, "the edited limit is applied");
  assert.equal(s.puts[0]!.model, "claude-code/claude-sonnet-5-5", "the newer composer model is kept, not reverted");
  assert.equal(s.puts[0]!.proactivity, "badge", "untouched fields stand");
  assert.deepEqual(s.notesPuts, [{ text: "Keep it short.\nPrefer small branches.\nAsk before archiving.\n", base: "Keep it short.\nAsk before archiving.\n" }], "one notes write, the Overseer's append merged after the user's text");
  assert.equal(s.notes, "Keep it short.\nPrefer small branches.\nAsk before archiving.\n");
  assert.ok(!form.dirty());
});

test("notes left untouched are not written while the settings save keeps the Overseer's appended notes", async () => {
  const { s, form } = await loaded({ notes: "Keep it short.\n" });
  s.settings.model = "claude-code/claude-sonnet-5-5";
  s.notes = "Keep it short.\nAsk before archiving.\n";
  form.field("overseer.sessions-created").input("7");
  assert.equal((await form.save()).status, "saved");
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0]!.model, "claude-code/claude-sonnet-5-5");
  assert.deepEqual(s.notesPuts, [], "the untouched notes are not written");
  assert.equal(s.notes, "Keep it short.\nAsk before archiving.\n");
  assert.equal(form.field("overseer.notes").value(), s.notes, "the form takes the file's appended notes");
});

test("an edit to the notes only writes the notes, and the Overseer's append meanwhile is merged after the user's text", async () => {
  const { s, form } = await loaded({ notes: "Keep it short.\n" });
  s.notes = "Keep it short.\nAsk before archiving.\n";
  form.field("overseer.notes").input("Keep it short.\nPrefer small branches.\n");
  const out = await form.save();
  assert.deepEqual(out, { status: "saved", notes: [] });
  assert.equal(s.puts.length, 0, "no settings changed: no settings write");
  assert.equal(s.notesPuts.length, 1);
  assert.equal(s.notesPuts[0]!.base, "Keep it short.\nAsk before archiving.\n", "the fresh notes are the base");
  assert.equal(s.notes, "Keep it short.\nPrefer small branches.\nAsk before archiving.\n");
  assert.equal(form.field("overseer.notes").value(), s.notes);
});

test("the Overseer rewriting its notes while the user edits them refuses before writing anything; Save again replaces its version", async () => {
  const { s, form } = await loaded({ notes: "Old notes.\n" });
  s.notes = "The Overseer rewrote its notes.\n";
  form.field("overseer.notes").input("My notes.\n");
  form.field("overseer.sessions-created").input("7");
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" || out.status === "failed" ? out.message : "", NOTES_CONFLICT_MESSAGE);
  assert.equal(out.status === "refused" || out.status === "failed" ? out.partial : null, false);
  assert.deepEqual(s.puts, [], "nothing of the settings was written");
  assert.deepEqual(s.notesPuts, [], "nothing of the notes was written");
  assert.ok(form.dirty(), "the edit stays");
  assert.equal(form.problem(), null, "the conflict is not a field problem");
  // Save Changes again replaces the Overseer's version (today's words in the message).
  const again = await form.save();
  assert.equal(again.status, "saved");
  assert.equal(s.notes, "My notes.\n");
  assert.equal(s.puts.length, 1, "the settings edit lands on the second save");
});

test("notes merged past 8,000 characters refuse before writing either file, in the notes' own sentence", async () => {
  const base = "x".repeat(5000);
  const { s, form } = await loaded({ notes: base });
  s.notes = `${base}\n${"y".repeat(4000)}\n`;
  form.field("overseer.notes").input(`${base}my edit\n`);
  form.field("overseer.sessions-created").input("7");
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" || out.status === "failed" ? out.message : "", NOTES_TOO_LONG_MESSAGE);
  assert.equal(out.status === "refused" || out.status === "failed" ? out.partial : null, false);
  assert.deepEqual(s.puts, [], "nothing of the settings was written");
  assert.deepEqual(s.notesPuts, []);
  assert.equal(form.error()?.message, NOTES_TOO_LONG_MESSAGE);
  assert.ok(form.dirty());
});

test("the settings landing before the notes write fails is a partial save: the landed edit is no longer dirty", async () => {
  const { s, form } = await loaded({ notes: "Old.\n" });
  s.failNotes = { status: 500, error: "disk full" };
  form.field("overseer.sessions-created").input("7");
  form.field("overseer.notes").input("New.\n");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.equal(out.status === "failed" ? out.partial : null, true);
  assert.equal(s.puts.length, 1);
  assert.equal(s.settings.caps.createPerTurn, 7, "the settings edit landed");
  assert.deepEqual(form.error(), { message: "disk full", partial: true }, "a partial save never says the saved settings are unchanged");
  assert.equal(form.field("overseer.sessions-created").dirty(), false, "what landed is no longer an edit");
  assert.equal(form.field("overseer.notes").dirty(), true, "the notes edit stays");
});

test("the server's warnings come back as the save's notes ('Saved, with notes.')", async () => {
  const { s, form } = await loaded();
  s.warnings = ["Exploratory agent: Exploratory agent model is turned off in Settings → Models; explorers will be refused until it is allowed."];
  form.field("overseer.model").pick("claude-code/claude-sonnet-5-5");
  const out = await form.save();
  assert.deepEqual(out, { status: "saved", notes: s.warnings });
  assert.deepEqual(form.said(), s.warnings);
  assert.equal(form.error(), null);
});

test("the form's checks hold Save in today's sentences: over 12 quick actions, quick action boxes, the explorer's model and effort", async () => {
  const { form } = await loaded();
  // Over 12 quick actions (an older file).
  const thirteen = Array.from({ length: 13 }, (_, i) => ({ id: `x-${i}`, label: `A${i}`, description: "", prompt: "Go." }));
  form.field("overseer.quick-actions").pick(thirteen);
  assert.equal(form.problem(), "Overseer: There can be at most 12 quick actions.");
  assert.equal((await form.save()).status, "skipped");
  // An invalid quick-action label, named by its number.
  const eleven = Array.from({ length: 11 }, (_, i) => ({ id: `x-${i}`, label: i === 2 ? "" : `A${i}`, description: "", prompt: "Go." }));
  form.field("overseer.quick-actions").pick(eleven);
  assert.equal(form.problem(), "Overseer: Quick action 3's label can't be empty.");
  // No quick action issues: the explorer is checked last.
  form.field("overseer.quick-actions").pick(DEFAULT_QUICK_ACTIONS);
  form.field("overseer.explorer").pick({ backend: "claude-code", model: "", effort: "medium" });
  assert.equal(form.problem(), `Overseer: ${EXPLORER_NEEDS}`);
  form.field("overseer.explorer").pick({ backend: "claude-code", model: "claude-opus-5-5", effort: "" });
  assert.equal(form.problem(), `Overseer: ${EXPLORER_NEEDS}`);
  form.field("overseer.explorer").pick({ backend: "claude-code", model: "claude-opus-5-5", effort: "medium" });
  assert.equal(form.problem(), null);
});

test("a limit box keeps what was typed, goes red in the limit's own words and blocks Save; typing the saved number back is no change", async () => {
  const { form } = await loaded();
  form.field("overseer.running-at-once").input("1e");
  assert.equal(form.field("overseer.running-at-once").text(), "1e");
  assert.equal(form.field("overseer.running-at-once").problem(), "Running at once must be a whole number from 0 to 1,000.");
  assert.ok((form.problem() ?? "").includes("Running at once must be a whole number from 0 to 1,000."));
  assert.equal((await form.save()).status, "skipped");
  form.discard();
  form.field("overseer.running-at-once").input("10");
  assert.equal(form.field("overseer.running-at-once").problem(), null);
  assert.equal(form.dirty(), false, "the saved number typed back is no change");
  form.field("overseer.pair-notes").input("0");
  assert.equal(form.field("overseer.pair-notes").problem(), "Notes each way, per pairing must be a whole number from 1 to 1,000.");
});

test("notes each way: Unlimited (null) saves through the same form and reads back as null; missing reads as the default", async () => {
  const { s, t, form } = await loaded();
  (form.field("overseer.pair-notes") as unknown as { pick(v: unknown): void }).pick(null);
  assert.equal(form.problem(), null);
  assert.equal(form.dirty(), true);
  assert.equal((await form.save()).status, "saved");
  assert.equal(s.puts.at(-1)!.pairNotesEachWay, null, "stored as no limit");
  assert.equal(form.field("overseer.pair-notes").value(), null);
  const again = createForm(OVERSEER_FORM, t, plainCells);
  await again.load();
  assert.equal(again.field("overseer.pair-notes").value(), null, "a fresh read holds Unlimited");
});

test("a notes edit the file already holds, or the Overseer's append to an untouched box, writes only what changed", async () => {
  const { s, form } = await loaded({ notes: "Old.\n" });
  // The Overseer appended while the box was untouched.
  s.notes = "Old.\nNew line.\n";
  assert.equal((await form.save()).status, "skipped", "nothing to save when the form is clean");
  await form.load();
  assert.equal(form.field("overseer.notes").value(), "Old.\nNew line.\n", "a fresh read takes the appended note");
  assert.equal(s.puts.length, 0);
  assert.equal(s.notesPuts.length, 0);
});

test("quick action helpers: new ids skip taken ones, moves stay in range, add stops at 12; limits' summary and live line", () => {
  const one = newQuickAction([]);
  assert.equal(one.id, "custom-1");
  assert.deepEqual([one.label, one.description, one.prompt], ["", "", ""]);
  const taken = [{ ...one, id: "custom-2" }, { ...one, id: "custom-1" }];
  assert.equal(newQuickAction(taken).id, "custom-3");
  assert.equal(newQuickAction(Array.from({ length: 12 }, (_, i) => ({ ...one, id: `custom-${i + 1}` }))).id, "custom-13");
  assert.equal(canAddQuickAction(Array.from({ length: 11 }, () => one)), true);
  assert.equal(canAddQuickAction(Array.from({ length: 12 }, () => one)), false);
  assert.equal(capOf("1000"), 1000);
  assert.equal(capOf("1001"), null);
  assert.equal(capOf("1e"), null);
  assert.equal(capsChangedFromDefault({ ...DEFAULT_CAPS, createPerTurn: 7, gatherPerTurn: "1e" }, DEFAULT_CAPS), 2, "a cleared field counts changed");
  assert.equal(perMessageSummary(0), "All at default");
  assert.equal(perMessageSummary(2), "2 changed from default");
  assert.equal(runningNowLine(3, "10", 7), "Now: 3 of 10 running.", "of the number in the field");
  assert.equal(runningNowLine(3, "1e", 7), "Now: 3 of 7 running.", "or the saved limit while the field isn't a whole number");
  assert.equal(runningNowLine(3, "", 7), "Now: 3 of 7 running.");
});

// ---- The page, its views, resets and G3 editor (String-rendered over the screen's live words, views and editors) ----

const { compileSsr, loadR1Screen } = await import("./settings-kit/r1.test.helper");
const { renderToString } = await import("solid-js/web");
const { pathToFileURL } = await import("node:url");
const componentUrl = new URL("./overseer-screen.test.helper.tsx", import.meta.url);
const { PageView, words: pageWords, views: pageViews, editors: pageEditors, rowDrawers: pageRowDrawers } = await loadR1Screen("overseer", {
  component: componentUrl,
  words: "OVERSEER_WORDS",
  views: "OVERSEER_VIEWS",
  editors: "OVERSEER_EDITORS",
  rowDrawers: "OVERSEER_ROW_DRAWERS",
  offer: "OVERSEER_OFFER",
  states: "OVERSEER_STATES",
});
type ScreenModule = {
  makeOverseerViews(source: import("./overseer-screen").OverseerSource): Readonly<Record<string, (ctx: { forms: readonly unknown[]; reading: () => boolean }) => unknown>>;
};
const screenModule = (await import(pathToFileURL(compileSsr(componentUrl.pathname)).href)) as ScreenModule;
const { PAGE } = await import("./settings-pages/overseer");
const { setHome } = await import("./ui-state");
const { setOverseerSource } = await import("./overseer-screen");
const { snapshotSource } = await import("./overseer-snapshot.test.helper");
const { bindQuickActionPart, retireQuickAction } = await import("./overseer-quick-actions-form");

const html = (f: () => unknown): string =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
type Snapshot = Parameters<typeof snapshotSource>[0];
/** The page drawn over one form and a stand-in source (the live wiring is driven in overseer-live.test.ts). */
const renderPage = (form: unknown, spec: Snapshot = { shows: [] }) => {
  const source = snapshotSource(spec, [form as never]);
  setOverseerSource(form as object, source);
  return html(() =>
    PageView({
      page: PAGE,
      forms: [form as never],
      words: pageWords,
      views: screenModule.makeOverseerViews(source) as never,
      editors: pageEditors,
      rowDrawers: pageRowDrawers,
      ...(spec.folds ? { openFolds: spec.folds } : {}),
    }),
  );
};

test("the page draws the brief's sections in order, with today's hints, about lines and stored-in path", async () => {
  setHome("/home/proof");
  const { form } = await loaded();
  const closed = renderPage(form);
  assert.deepEqual([...closed.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["proactivity", "model", "overseer-limits", "quick-actions", "standing-notes", "advanced", "stored-in"]);
  assert.deepEqual([...closed.matchAll(/class="form-title[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]), ["Proactivity", "Model", "Limits", "Quick actions", "Standing notes", "Advanced"]);
  assert.equal((closed.match(/>Reset to Defaults</g) ?? []).length, 2, "Limits and Quick actions draw their head resets");
  assert.ok(!closed.includes('data-item="overseer.explorer#about"'), "Advanced starts folded: its body is not drawn");
  assert.ok(closed.includes("All at default"), "the Per-message limits fold's summary is drawn closed");
  const out = renderPage(form, { shows: [], folds: ["advanced"] });
  for (const words of [
    "No Needs you list. The Overseer chat still works.",
    "Lists the sessions that need you in the sidebar. No messages from the Overseer.",
    "The list, plus an Overseer message when something new needs you, at most once every 10 minutes.",
    "Applies when the Overseer is idle. It never changes the model new sessions start with.",
    "Before acting, the Overseer checks these. When one is reached it stops and asks you instead. \"Per message\" counts restart each time you message it.",
    "Now: 2 of 10 running.",
    "Between paired chats",
    "The Quick Actions button in the Overseer's composer foot lists these. Picking one sends its prompt.",
    "The Overseer reads these every turn and can add to them. They survive /clear.",
    "When you keep working on an idea, the Overseer can launch an agent to plan it with you. It reads, never edits a repository, and reports back to the Overseer.",
    "Added after the Overseer's own prompt. Applies from its next run.",
    "A session whose turn the server's restart cut off gets one message to continue. Sessions a usage limit or you stopped stay stopped.",
    "Stored in <code>~/.pi/agent/sova/overseer.json</code>.",
  ]) {
    assert.ok(out.includes(words), words);
  }
  assert.match(out, /data-item="frame:overseer#stored-in"/);
  assert.equal((out.match(/>Reset to Defaults</g) ?? []).length, 3, "one Reset to Defaults in Limits, Quick actions and Idea explorer");
  assert.ok(!/Paused|Suggests|Acts|Turns per chat|Paired chats per session/.test(out), "none of J's sample content");
});

test("the notes and extra-instructions boxes keep their names read aloud, not drawn (Kit 75a hideLabel; OVR-045/052)", async () => {
  const { form } = await loaded();
  const out = renderPage(form, { shows: [], folds: ["advanced"] });
  const labelOf = (id: string) => {
    const m = out.match(new RegExp(`data-item="${id.replace(/\./g, "\\.")}">[\\s\\S]*?<label class="([^"]+)"[^>]*>([^<]*)</label>`));
    assert.ok(m, `${id}: its row and label are drawn`);
    return { cls: m[1], text: m[2] };
  };
  assert.deepEqual(labelOf("overseer.notes"), { cls: "visually-hidden", text: "Standing notes" }, "the standing notes row's label is read aloud, not drawn (OVR-045)");
  assert.deepEqual(labelOf("overseer.extra-instructions"), { cls: "visually-hidden", text: "Extra instructions" }, "the extra instructions row's label is read aloud, not drawn (OVR-052)");
});

test("each Reset to Defaults stages its own group's defaults only, is off at defaults and on once edited, and writes nothing", async () => {
  const { s, form } = await loaded();
  type ResetItem = { reset: readonly string[]; label: string; part?: string };
  const flatItems = (items: readonly unknown[]): unknown[] => items.flatMap((i) => (typeof i === "object" && i !== null && "items" in i && Array.isArray((i as { items: unknown[] }).items) ? [i, ...flatItems((i as { items: unknown[] }).items)] : [i]));
  const sectionResets: ResetItem[] = (PAGE.sections as readonly { readonly reset?: { readonly settings: readonly string[]; readonly label: string; readonly part?: string }; readonly items: readonly unknown[] }[])
    .filter((sec) => sec.reset !== undefined)
    .map((sec) => ({ reset: sec.reset!.settings, label: sec.reset!.label, part: sec.reset!.part }));
  const groupResets: ResetItem[] = PAGE.sections
    .flatMap((sec) => flatItems(sec.items))
    .filter((i): i is { reset: { settings: readonly string[]; label: string; part?: string } } => typeof i === "object" && i !== null && "group" in i && "reset" in i)
    .map((i) => ({ reset: i.reset.settings, label: i.reset.label, part: i.reset.part }));
  const resets = [...sectionResets, ...groupResets];
  const byPart = (part: string): ResetItem => resets.find((r) => r.part === part)!;
  assert.equal(resets.length, 3, "Limits and Quick actions in their section heads; Idea explorer in its group");
  const disabled = (out: string, part: string) => new RegExp(`data-item="${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"><button[^>]*disabled`).test(out);
  const open = { shows: [], folds: ["advanced"] };
  const out0 = renderPage(form, open);
  for (const part of ["overseer.running-at-once#reset", "overseer.quick-actions#reset", "overseer.explorer#reset"]) assert.ok(disabled(out0, part), `${part} off at defaults`);
  form.field("overseer.running-at-once").input("7");
  form.field("overseer.pair-notes").pick(null as never);
  form.field("overseer.quick-actions").pick([{ id: "x", label: "X", description: "", prompt: "Go." }]);
  form.field("overseer.explorer").pick({ backend: "claude-code", model: "claude-haiku-4-5", effort: "low" });
  const out1 = renderPage(form, open);
  for (const part of ["overseer.running-at-once#reset", "overseer.quick-actions#reset", "overseer.explorer#reset"]) assert.ok(!disabled(out1, part), `${part} on once edited`);
  // Limits: the nine limits and Notes each way; Quick actions and Idea explorer keep their edits.
  for (const id of byPart("overseer.running-at-once#reset").reset) form.field(id as never).toDefault();
  assert.equal(form.field("overseer.running-at-once").value(), DEFAULT_CAPS.concurrentSessions);
  assert.equal(form.field("overseer.pair-notes").value(), DEFAULT_PAIR_NOTES);
  assert.deepEqual(form.field("overseer.quick-actions").value(), [{ id: "x", label: "X", description: "", prompt: "Go." }]);
  assert.equal(form.field("overseer.explorer").value()?.model, "claude-haiku-4-5");
  // Quick actions: the shipped list; Idea explorer keeps its edit.
  for (const id of byPart("overseer.quick-actions#reset").reset) form.field(id as never).toDefault();
  assert.deepEqual(form.field("overseer.quick-actions").value(), DEFAULT_QUICK_ACTIONS);
  assert.equal(form.field("overseer.explorer").value()?.model, "claude-haiku-4-5");
  // Idea explorer: the default worker; nothing has been written until Save.
  for (const id of byPart("overseer.explorer#reset").reset) form.field(id as never).toDefault();
  assert.deepEqual(form.field("overseer.explorer").value(), defaultExplorer());
  assert.equal(s.puts.length, 0, "resets stage only; no write until Save");
  const out2 = renderPage(form, open);
  for (const part of ["overseer.running-at-once#reset", "overseer.quick-actions#reset", "overseer.explorer#reset"]) assert.ok(disabled(out2, part), `${part} off again at its group's defaults`);
});

test("the Quick actions editor draws the open row's boxes and part errors; a removed row's typed error stops blocking Save", async () => {
  const { s, form } = await loaded();
  const qform = form as unknown as Parameters<typeof bindQuickActionPart>[0];
  const label = bindQuickActionPart(qform, "get-moving", "label", 0);
  label.input("");
  assert.equal(form.problem(), "Overseer: Quick action 1's label can't be empty.");
  const out = renderPage(form, { shows: [], quickActionsOpen: ["get-moving"] });
  for (const mark of ["overseer.quick-actions", "overseer.quick-actions#row", "overseer.quick-actions#edit", "overseer.quick-actions#move", "overseer.quick-actions#remove", "overseer.quick-actions#add"]) assert.ok(out.includes(`data-item="${mark}"`), mark);
  assert.ok(out.includes("Quick action 1's label can't be empty."));
  for (const labelText of [">Label", ">Description", ">Prompt", ">Move Up<", ">Move Down<", ">Remove<", ">Done<", ">Add Quick Action<", "2 of at most 12."]) assert.ok(out.includes(labelText), labelText);
  assert.ok(out.includes('data-local="Quick action edit"'), "Edit/Done is a view-only local button");
  // Remove the row that carries the invalid typed text: it no longer blocks Save, and one save writes the list without it.
  form.field("overseer.quick-actions").pick((form.field("overseer.quick-actions").value() ?? []).filter((a) => a.id !== "get-moving") as never);
  retireQuickAction("get-moving");
  assert.equal(form.problem(), null);
  assert.deepEqual(form.field("overseer.quick-actions").value()?.map((a) => a.id), ["tidy"]);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.puts.at(-1)!.quickActions.map((a) => a.id), ["tidy"]);
});

test("the notes clash is drawn once in the save-failed banner (S3 option a) and the over-limit warning inline; the explorer's lines are drawn in their own marks with today's words", async () => {
  // Desk 6 S3 option (a): no inline clash copy; master draws the clash sentence only in the save-failed banner (:111,518).
  // A copied spec refuses the notes save with the clash sentence, leaving the screen's shared OVERSEER_FORM untouched.
  const { t } = server();
  const clashForm = createForm({ ...OVERSEER_FORM, write: async () => ({ ok: false, outcome: "refused", message: NOTES_CONFLICT_MESSAGE, partial: false }) }, t, plainCells);
  await clashForm.load();
  clashForm.field("overseer.notes").input("My notes.\n");
  assert.equal((await clashForm.save()).status, "refused");
  const clashOut = renderPage(clashForm, { shows: [], notesIssue: "clash" });
  assert.equal(clashOut.includes('data-item="overseer.notes#clash"'), false, "no inline clash copy is drawn");
  assert.equal(clashOut.split("rewrote its standing notes").length - 1, 1, "the clash sentence is drawn exactly once");
  assert.match(clashOut, /data-item="frame:overseer#save-error"[^]*The Overseer rewrote its standing notes while you were editing them/);
  const { form } = await loaded();
  const out = renderPage(form, { shows: [], notesIssue: "over-limit" });
  assert.match(out, /data-item="overseer.notes#over-limit"[^>]*>The Overseer added to its standing notes while you were editing them, and together they're over 8,000 characters, so nothing was saved\. Shorten the notes, then Save Changes again\./);
  let explorerOut = renderPage(form, { shows: [], folds: ["advanced"] });
  assert.match(explorerOut, /data-item="overseer.explorer#loading"[^>]*>Loading the backends…/, "the kit worker row draws the loading line (OVR-050)");
  explorerOut = renderPage(form, { shows: [], folds: ["advanced"], explorerNeeds: true });
  assert.match(explorerOut, /data-item="overseer.explorer#needs-model"[^>]*>The idea explorer needs a model and an effort\./);
  // The explorer row is the kit's worker picker with today's offer and words (OVR-048/049/050).
  const rows = (PAGE.sections as readonly { readonly items: readonly unknown[] }[]).flatMap((sec) => sec.items).flatMap((i) => (typeof i === "object" && i !== null && "items" in i ? (i as { items: readonly unknown[] }).items : [i]));
  const explorer = rows.find((i): i is { row: string; copy: Record<string, unknown> } => typeof i === "object" && i !== null && "row" in i && (i as { row: string }).row === "overseer.explorer")!;
  assert.equal(explorer.copy.picker, "worker");
  assert.equal(explorer.copy.offer, "overseer");
  assert.deepEqual(explorer.copy.words, {
    loading: "Loading the backends…",
    failed: "Couldn't load the backends. Saved: {backend} · {model} · {effort}.",
  });
  assert.deepEqual(explorer.copy.unchecked, {
    title: "Couldn't check which models are offered.",
    body: "Your saved choice stays, marked not verified.",
    retry: "Check Again",
  });
});

test("the lead line is the page's intro view and appends the Overseer's key only while one is bound", async () => {
  const { keyHint } = await import("../commands/keys");
  const { form } = await loaded();
  const out = renderPage(form);
  assert.match(out, /<p class="settings-intro" data-item="frame:overseer#intro">The Overseer watches every session and acts on them for you\. Open it with the eye beside the session search/);
  const intro = pageViews!.intro as (ctx: unknown) => unknown;
  const viewOut = html(() => intro({ forms: [form], reading: () => false }));
  assert.equal(viewOut.includes("Open it with the eye beside the session search"), true);
  assert.equal(viewOut.includes("data-item"), false, "the page draws the intro mark, not the view");
  if (keyHint("overseer.open")) assert.ok(viewOut.includes(`, or ${keyHint("overseer.open")}.`));
});

test("a fresh read lays the file's newer values under the user's edits (OVR-004) and each edited limit lands without reverting the others (OVR-056)", async () => {
  const { s, form } = await loaded();
  form.field("overseer.sessions-created").input("7");
  // Meanwhile the file changed: another limit and the composer's model.
  s.settings.caps.promptsPerTurn = 11;
  s.settings.model = "claude-code/claude-sonnet-5-5";
  await form.load();
  assert.equal(form.field("overseer.sessions-created").value(), 7, "the user's edit is kept");
  assert.equal(form.field("overseer.sessions-created").dirty(), true);
  assert.equal(form.field("overseer.prompts-sent").value(), 11, "every field the user left alone follows the file");
  assert.equal(form.field("overseer.model").value(), "claude-code/claude-sonnet-5-5");
  assert.equal((await form.save()).status, "saved");
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0]!.caps.createPerTurn, 7, "the edited limit is applied");
  assert.equal(s.puts[0]!.caps.promptsPerTurn, 11, "another limit changed meanwhile is not reverted");
  assert.equal(s.puts[0]!.model, "claude-code/claude-sonnet-5-5", "the composer's newer model is not reverted");
});

test("the screen head says This host and Applies when you save for the settings Overseer's page draws (desk 6 B5; Frame FR-8)", () => {
  // The page places every staged setting the screen draws; overseer.memory (set from the Overseer chat, immediate) is not on it.
  const placed = placedSettings(PAGE);
  assert.equal(placed.has("overseer.memory"), false, "overseer.memory is set from the Overseer chat, not drawn on this screen");
  assert.equal(placed.has("overseer.notes"), true, "the page places the standing notes");
  assert.equal(KIT_DRAWN.has("overseer"), true, "the frame hands the page's placed set over only for a screen the kit draws");
  assert.deepEqual(screenScope("overseer", () => false, Object.values(OVERSEER), { placed }), {
    where: { word: "This host", place: "host", synced: false },
    save: "Applies when you save",
  });
  // Drawn by hand (no placed set): the unplaced immediate memory setting drops the save word (the defect this pins).
  assert.deepEqual(screenScope("overseer", () => false, Object.values(OVERSEER)), { where: { word: "This host", place: "host", synced: false } });
});

test("the idea explorer reads its default worker row and saves a picked one (OVR-048)", async () => {
  const { s, form } = await loaded();
  assert.deepEqual(form.field("overseer.explorer").value(), defaultExplorer());
  const picked = { backend: "pi" as const, model: "zai/glm-5.3", effort: "high" };
  form.field("overseer.explorer").pick(picked as never);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.puts.at(-1)!.explorer, picked);
});
