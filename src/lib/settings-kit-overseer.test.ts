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
  NEVER_EXPLORER_MODEL,
  canAddQuickAction,
  capOf,
  capsChangedFromDefault,
  explorerOptions,
  moveQuickAction,
  newQuickAction,
  perMessageSummary,
  runningNowLine,
} from "./overseer-form";
import { NOTES_ROUTE, OVERSEER_FORM, SETTINGS_ROUTE } from "./settings-forms/overseer";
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
  const list = ["a", "b", "c"] as const;
  assert.deepEqual([...moveQuickAction(list, 0, 1)], ["b", "a", "c"]);
  assert.deepEqual([...moveQuickAction(list, 2, 1)], ["a", "b", "c"], "out of range changes nothing");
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

test("the explorer's option lists: Claude Opus 5 is never offered, the shipped default stays, a failed backend stays unlisted", () => {
  const shipped = { backend: "claude-code" as const, model: "claude-opus-5-5", effort: "medium" };
  const info = { backends: [{ id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] }] };
  const options = {
    backends: [
      {
        id: "claude-code" as const,
        label: "Claude Code",
        models: [
          { id: "claude-opus-5", name: "Opus 5", efforts: ["high"] },
          { id: "claude-opus-5[1m]", name: "Opus 5 1m", efforts: ["high"] },
          { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        ],
      },
      { id: "pi" as const, label: "pi", models: null, error: "no CLI" },
    ],
  };
  const out = explorerOptions(options, info, shipped)!;
  assert.deepEqual(out.backends[0]!.models!.map((m) => m.id), ["claude-opus-5-5", "claude-sonnet-5-5"], "Opus 5 dropped, the shipped default kept first");
  assert.equal(out.backends[1]!.models, null, "a backend that couldn't list its models stays unlisted");
  assert.equal(explorerOptions(undefined, info, shipped), undefined);
  assert.ok(NEVER_EXPLORER_MODEL.test("claude-opus-5") && NEVER_EXPLORER_MODEL.test("zai/claude-opus-5[1m]"));
  assert.ok(!NEVER_EXPLORER_MODEL.test("claude-opus-5-5"));
});
