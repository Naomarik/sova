// Settings → Overseer's live wiring (src/lib/overseer-live.ts createOverseerLive): its one staged form (which reads
// the settings file and the standing notes once each, and carries the file's info beside its values), the running
// count on open and every 15 s, the notes and explorer lines the form decides, the quick-action rows open for
// editing (several at once, as today), the request invariants (one read per route on open, only the running count on a
// poll, only changed routes written), and what a refused or failed save keeps. Driven over a fake transport, plain cells and a stand-in running-count
// read — the same factory the page uses with Solid's cells and the real API call.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { OverseerAutonomy, OverseerSettings, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { OVERSEER_POLL_MS, createOverseerLive } from "./overseer-live";
import { NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE } from "./overseer-form";
import { quickActionIdsChange } from "./overseer-quick-actions-form";
import { NOTES_ROUTE, SETTINGS_ROUTE } from "./settings-forms/overseer";
import { plainCells } from "./settings-kit/cells";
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

interface ServerOpts {
  settings?: Partial<OverseerSettings>;
  notes?: string;
  file?: string;
}

/** A fake server of the screen's two routes, counting every request; failures on demand. */
function server(init: ServerOpts = {}) {
  const s = {
    settings: { ...freshSettings(), ...(init.settings ?? {}) } as OverseerSettings,
    notes: init.notes ?? "",
    file: init.file ?? "/home/proof/.pi/agent/sova/overseer.json",
    puts: [] as OverseerSettings[],
    notesPuts: [] as { text: string; base?: string }[],
    failSettingsRead: false,
    failNotesRead: false,
    failSettingsWrite: false,
    failNotesWrite: false,
    calls: [] as string[],
  };
  const info = (): OverseerSettingsInfo => ({ settings: s.settings, defaults: defaults(), file: s.file });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    s.calls.push(`${method} ${path}`);
    if (path === SETTINGS_ROUTE) {
      if (!req?.method) {
        if (s.failSettingsRead) return Response.json({ error: "boom settings" }, { status: 500 });
        return Response.json(info());
      }
      if (req.method === "PUT") {
        const body = JSON.parse(String(req.body)) as OverseerSettings;
        s.puts.push(body);
        if (s.failSettingsWrite) return Response.json({ error: "disk full" }, { status: 500 });
        s.settings = body;
        return Response.json(info());
      }
    }
    if (path === NOTES_ROUTE) {
      if (!req?.method) {
        if (s.failNotesRead) return Response.json({ error: "boom notes" }, { status: 500 });
        return Response.json({ text: s.notes });
      }
      if (req.method === "PUT") {
        const body = JSON.parse(String(req.body)) as { text: string; base?: string };
        s.notesPuts.push(body);
        if (s.failNotesWrite) return Response.json({ error: "disk full notes" }, { status: 500 });
        if (body.base !== undefined && body.base !== s.notes) {
          return Response.json({ error: NOTES_CONFLICT_MESSAGE, text: s.notes }, { status: 409 });
        }
        s.notes = body.text;
        return Response.json({ text: s.notes });
      }
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t, info };
}

const AUTONOMY: OverseerAutonomy = { running: 2, cap: 10, permits: [] };

function liveFor(init: ServerOpts = {}) {
  const { s, t, info } = server(init);
  const counts = { autonomy: 0 };
  const polls: { read: () => Promise<void> | void; ms: number; stopped: boolean }[] = [];
  let autonomy: OverseerAutonomy | null = AUTONOMY;
  let autonomyFails = false;
  const live = createOverseerLive({
    transport: t,
    cells: plainCells,
    readAutonomy: async () => {
      counts.autonomy++;
      if (autonomyFails) throw new Error("no autonomy");
      return autonomy!;
    },
    poll: (read, ms) => {
      const p = { read, ms, stopped: false };
      polls.push(p);
      return () => void (p.stopped = true);
    },
  });
  return {
    s,
    t,
    live,
    counts,
    polls,
    info,
    setAutonomy: (next: OverseerAutonomy | null) => void (autonomy = next),
    setAutonomyFails: (v: boolean) => void (autonomyFails = v),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const countOf = (calls: readonly string[], entry: string): number => calls.filter((c) => c === entry).length;
/** Every call in `calls` names one of `expected`: no route outside the list. */
const onlyRoutes = (calls: readonly string[], expected: readonly string[], msg: string): void => {
  assert.deepEqual([...new Set(calls.filter((c) => !expected.includes(c)))], [], `${msg}: every request is one of ${expected.join(", ")}`);
};

test("opening the screen reads the two files once and the running count, and starts the 15 s poll; closing stops it", async () => {
  const x = liveFor();
  assert.equal(x.live.form.loaded(), false, "nothing is read before the screen opens");
  assert.equal(x.counts.autonomy, 0);
  await x.live.open();
  assert.equal(x.live.form.loaded(), true, "the form reads on open");
  assert.equal(x.live.form.loadError(), null);
  assert.equal(x.live.source.info()?.file, "/home/proof/.pi/agent/sova/overseer.json", "the stored-in path comes from the form's one settings read");
  assert.equal(countOf(x.s.calls, `GET ${SETTINGS_ROUTE}`), 1, "one GET /api/settings/overseer (no separate info read)");
  assert.equal(countOf(x.s.calls, `GET ${NOTES_ROUTE}`), 1, "one GET /api/overseer/notes");
  assert.deepEqual(x.live.source.autonomy(), AUTONOMY, "the running count is read on open");
  assert.equal(x.counts.autonomy, 1);
  assert.equal(x.polls.length, 1, "one poll is scheduled on open");
  assert.equal(x.polls[0]!.ms, OVERSEER_POLL_MS, "the poll runs every 15 s");
  assert.equal(x.polls[0]!.ms, 15_000);
  assert.equal(x.polls[0]!.stopped, false);
  // A tick reads the running count again and its new value is what the line reads.
  x.setAutonomy({ running: 3, cap: 10, permits: [] });
  const before = x.s.calls.length;
  await x.polls[0]!.read();
  assert.equal(x.counts.autonomy, 2, "the poll reads the running count again");
  assert.deepEqual(x.s.calls.slice(before), [], "the poll reads no file route");
  assert.equal(x.live.source.autonomy()?.running, 3, "the poll's answer replaces the line's count");
  x.live.close();
  assert.equal(x.polls[0]!.stopped, true, "closing stops the poll");
});

test("a running count that can't be read draws no line, on open and on a poll", async () => {
  const x = liveFor();
  x.setAutonomyFails(true);
  await x.live.open();
  assert.equal(x.live.source.autonomy(), null, "unreadable on open: no line");
  x.setAutonomyFails(false);
  await x.live.readAutonomy();
  assert.deepEqual(x.live.source.autonomy(), AUTONOMY);
  x.setAutonomyFails(true);
  await x.polls[0]!.read();
  assert.equal(x.live.source.autonomy(), null, "unreadable on a poll clears the line");
});

test("a failed read of either file fails the form and leaves the stored-in path blank; Try Again re-reads both files once each and recovers the path", async () => {
  const x = liveFor();
  x.s.settings = { ...x.s.settings };
  x.s.failNotesRead = true;
  await x.live.open();
  assert.match(x.live.form.loadError() ?? "", /boom notes/, "the form's read failed (the page banner says the screen's words only)");
  assert.equal(x.live.source.info(), null, "no stored-in path when the read fails");
  assert.equal(x.live.source.autonomy()?.running, 2, "the running count still lands");
  assert.equal(x.live.source.notesIssue(), null, "no notes warning without a save");
  assert.equal(countOf(x.s.calls, `GET ${SETTINGS_ROUTE}`), 1);
  assert.equal(countOf(x.s.calls, `GET ${NOTES_ROUTE}`), 1);
  x.s.failNotesRead = false;
  // Try Again is the form's load (src/components/form/page.tsx tryAgainFailed): it refetches both files.
  const before = x.s.calls.length;
  await x.live.form.load();
  assert.equal(x.live.form.loadError(), null);
  const again = x.s.calls.slice(before);
  assert.equal(countOf(again, `GET ${SETTINGS_ROUTE}`), 1, "Try Again reads the settings file once");
  assert.equal(countOf(again, `GET ${NOTES_ROUTE}`), 1, "Try Again reads the notes file once");
  onlyRoutes(again, [`GET ${SETTINGS_ROUTE}`, `GET ${NOTES_ROUTE}`], "Try Again");
  assert.equal(x.live.source.info()?.file, "/home/proof/.pi/agent/sova/overseer.json", "Try Again recovers the stored-in path from the same read");
});

test("a save reads both files afresh and writes only what changed", async () => {
  // A limit edited only: both files read, then one write of the changed settings, no notes write.
  const x = liveFor({ notes: "Old notes.\n" });
  await x.live.open();
  (x.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void }).input("7");
  let before = x.s.calls.length;
  assert.equal((await x.live.form.save()).status, "saved");
  const limitSave = x.s.calls.slice(before);
  assert.equal(countOf(limitSave, `GET ${SETTINGS_ROUTE}`), 1, "save re-reads the settings file once");
  assert.equal(countOf(limitSave, `GET ${NOTES_ROUTE}`), 1, "save re-reads the notes file once");
  assert.equal(countOf(limitSave, `PUT ${SETTINGS_ROUTE}`), 1, "save writes the changed settings once");
  assert.equal(countOf(limitSave, `PUT ${NOTES_ROUTE}`), 0, "save writes no unchanged notes");
  onlyRoutes(limitSave, [`GET ${SETTINGS_ROUTE}`, `GET ${NOTES_ROUTE}`, `PUT ${SETTINGS_ROUTE}`], "a limit-only save");
  assert.ok(limitSave.indexOf(`PUT ${SETTINGS_ROUTE}`) > limitSave.lastIndexOf(`GET ${NOTES_ROUTE}`), "the changed write follows the fresh reads");
  assert.equal(x.s.puts.length, 1);
  // Both a limit and the notes edited: both files read, then a write of each changed route.
  (x.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void }).input("8");
  (x.live.form.field("overseer.notes") as unknown as { input(raw: string): void }).input("New notes.\n");
  before = x.s.calls.length;
  assert.equal((await x.live.form.save()).status, "saved");
  const bothSave = x.s.calls.slice(before);
  assert.equal(countOf(bothSave, `GET ${SETTINGS_ROUTE}`), 1, "save re-reads the settings file once");
  assert.equal(countOf(bothSave, `GET ${NOTES_ROUTE}`), 1, "save re-reads the notes file once");
  assert.equal(countOf(bothSave, `PUT ${SETTINGS_ROUTE}`), 1, "save writes the changed settings once");
  assert.equal(countOf(bothSave, `PUT ${NOTES_ROUTE}`), 1, "save writes the changed notes once");
  onlyRoutes(bothSave, [`GET ${SETTINGS_ROUTE}`, `GET ${NOTES_ROUTE}`, `PUT ${SETTINGS_ROUTE}`, `PUT ${NOTES_ROUTE}`], "a save of both files");
  // No extra GET after a landed save: the PUT's answer is the new info.
  assert.equal(x.live.source.info()?.settings.caps.createPerTurn, 8, "the info follows the save's answer");
});

test("a failed save keeps its reason and typed text; a partial save's reason survives its settle re-read", async () => {
  const x = liveFor({ notes: "Old notes.\n" });
  await x.live.open();
  const limit = x.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void; text(): string; dirty(): boolean };
  const notes = x.live.form.field("overseer.notes") as unknown as { input(raw: string): void; text(): string; dirty(): boolean };
  limit.input("7");
  x.s.failSettingsWrite = true;
  const failed = await x.live.form.save();
  assert.equal(failed.status, "failed");
  assert.deepEqual(x.live.form.error(), { message: "disk full", partial: false }, "the failed save's reason stays after its fresh read");
  assert.equal(limit.text(), "7", "the typed limit stays");
  assert.equal(limit.dirty(), true);
  // A poll tick (a re-read of the running count) leaves the failed save's reason standing.
  await x.polls[0]!.read();
  assert.deepEqual(x.live.form.error(), { message: "disk full", partial: false }, "a re-read of the count leaves the failed save's reason");
  // A partial save: the settings land, the notes write fails; the kit re-reads to settle and the reason survives it.
  x.s.failSettingsWrite = false;
  x.s.failNotesWrite = true;
  notes.input("New notes.\n");
  const before = x.s.calls.length;
  const partial = await x.live.form.save();
  assert.equal(partial.status, "failed");
  assert.equal(partial.status === "failed" ? partial.partial : null, true);
  assert.deepEqual(x.live.form.error(), { message: "disk full notes", partial: true }, "a partial save's reason survives the settle re-read");
  const partialCalls = x.s.calls.slice(before);
  assert.equal(countOf(partialCalls, `GET ${SETTINGS_ROUTE}`), 2, "the partial save reads the settings file afresh and again to settle");
  assert.equal(countOf(partialCalls, `GET ${NOTES_ROUTE}`), 2, "the partial save reads the notes file afresh and again to settle");
  assert.equal(countOf(partialCalls, `PUT ${SETTINGS_ROUTE}`), 1, "the changed settings written once");
  assert.equal(countOf(partialCalls, `PUT ${NOTES_ROUTE}`), 1, "the changed notes written once");
  onlyRoutes(partialCalls, [`GET ${SETTINGS_ROUTE}`, `GET ${NOTES_ROUTE}`, `PUT ${SETTINGS_ROUTE}`, `PUT ${NOTES_ROUTE}`], "a partial save's settle re-read");
  assert.equal(limit.dirty(), false, "what landed is no longer an edit");
  assert.equal(notes.dirty(), true, "the notes edit stays");
});

test("a plain failed save re-reads both files after the failure, keeping its reason and draft (S4)", async () => {
  const x = liveFor({ notes: "Old notes.\n" });
  await x.live.open();
  const limit = x.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void; text(): string; dirty(): boolean };
  const extra = x.live.form.field("overseer.extra-instructions") as unknown as { text(): string };
  const notes = x.live.form.field("overseer.notes") as unknown as { text(): string };
  limit.input("7");
  x.s.failSettingsWrite = true;
  // Meanwhile the files change elsewhere: the composer wrote extra instructions and the Overseer appended to its notes.
  x.s.settings = { ...x.s.settings, extraSystemPrompt: "Changed elsewhere." };
  x.s.notes = "Old notes.\nAppended elsewhere.\n";
  const before = x.s.calls.length;
  const failed = await x.live.form.save();
  assert.equal(failed.status, "failed");
  // A failed save refreshes the saved state, not only after a partial one.
  await new Promise((r) => setTimeout(r, 0));
  const failedCalls = x.s.calls.slice(before);
  assert.equal(countOf(failedCalls, `GET ${SETTINGS_ROUTE}`), 2, "a plain failed save reads the settings file again after the failure");
  assert.equal(countOf(failedCalls, `GET ${NOTES_ROUTE}`), 2, "a plain failed save reads the notes file again after the failure");
  assert.equal(countOf(failedCalls, `PUT ${SETTINGS_ROUTE}`), 1, "the write was attempted once");
  assert.equal(countOf(failedCalls, `PUT ${NOTES_ROUTE}`), 0, "no notes write when the notes did not change");
  onlyRoutes(failedCalls, [`GET ${SETTINGS_ROUTE}`, `GET ${NOTES_ROUTE}`, `PUT ${SETTINGS_ROUTE}`], "a plain failed save");
  assert.deepEqual(x.live.form.error(), { message: "disk full", partial: false }, "the failure's reason survives the settle re-read");
  assert.equal(limit.text(), "7", "the typed limit stays");
  assert.equal(limit.dirty(), true, "the edit stays an edit");
  assert.equal(extra.text(), "Changed elsewhere.", "an untouched field follows the settle re-read");
  assert.equal(notes.text(), "Old notes.\nAppended elsewhere.\n", "the untouched notes follow the settle re-read");
});

test("the notes clash and merged-too-long warnings come from the form's own refusals and clear on the next edit", async () => {
  const clash = liveFor({ notes: "Old notes.\n" });
  await clash.live.open();
  clash.s.notes = "The Overseer rewrote its notes.\n";
  (clash.live.form.field("overseer.notes") as unknown as { input(raw: string): void }).input("My notes.\n");
  (clash.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void }).input("7");
  assert.equal((await clash.live.form.save()).status, "refused");
  assert.equal(clash.live.source.notesIssue(), "clash", "the rewrite refusal is the clash line");
  (clash.live.form.field("overseer.notes") as unknown as { input(raw: string): void }).input("My notes, edited.\n");
  assert.equal(clash.live.source.notesIssue(), null, "the warning clears on the next edit");

  const base = "x".repeat(5000);
  const tooLong = liveFor({ notes: base });
  await tooLong.live.open();
  tooLong.s.notes = `${base}\n${"y".repeat(4000)}\n`;
  (tooLong.live.form.field("overseer.notes") as unknown as { input(raw: string): void }).input(`${base}my edit\n`);
  (tooLong.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void }).input("7");
  const out = await tooLong.live.form.save();
  assert.equal(out.status, "refused");
  assert.equal(out.status === "refused" ? out.message : "", NOTES_TOO_LONG_MESSAGE);
  assert.equal(tooLong.live.source.notesIssue(), "over-limit", "the merged-too-long refusal is the over-limit line");
});

test("the idea explorer's needs-model line comes from the form's own problem", async () => {
  const x = liveFor();
  await x.live.open();
  assert.equal(x.live.source.explorerNeeds(), false);
  (x.live.form.field("overseer.explorer") as unknown as { pick(v: unknown): void }).pick({ backend: "claude-code", model: "", effort: "medium" });
  assert.match(x.live.form.problem() ?? "", /The idea explorer needs a model and an effort\./);
  assert.equal(x.live.source.explorerNeeds(), true);
  (x.live.form.field("overseer.explorer") as unknown as { pick(v: unknown): void }).pick(defaultExplorer());
  assert.equal(x.live.source.explorerNeeds(), false, "a whole explorer choice clears it");
});

test("the quick-action rows: several may be open at once, as today; leaving the screen or reopening it closes them all", async () => {
  const x = liveFor();
  await x.live.open();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "no row is open before any edit");
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["get-moving"]);
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["get-moving"], "opening an open row changes nothing");
  // setActionOpen adds/removes each id in a set: switching rows leaves the first one open.
  x.live.source.toggleQuickActionOpen("tidy", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()].sort(), ["get-moving", "tidy"], "several rows stay open at once");
  x.live.source.toggleQuickActionOpen("get-moving", false);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["tidy"], "Done closes only its own row");
  x.live.close();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "leaving the screen closes every open row (today the component unmounts)");
  x.live.source.toggleQuickActionOpen("tidy", true);
  await x.live.open();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "reopening the screen starts with every row closed");
});

test("quick action id changes: Add and Remove are computed from the two lists (the editor's row state follows them)", () => {
  assert.deepEqual(quickActionIdsChange(["a", "b"], ["a", "b", "c"]), { added: ["c"], removed: [] });
  assert.deepEqual(quickActionIdsChange(["a", "b", "c"], ["b", "c"]), { added: [], removed: ["a"] });
  const both = quickActionIdsChange(["a", "b"], ["b", "c"]);
  assert.deepEqual(both, { added: ["c"], removed: ["a"] }, "the same change reports both sides");
  assert.deepEqual(quickActionIdsChange(["a"], ["a"]), { added: [], removed: [] });
});

test("the model and the notes limit can be set back to their defaults (desk 2's V3)", async () => {
  const x = liveFor({ settings: { model: "claude-code/claude-sonnet-5-5", pairNotesEachWay: 5 } });
  await x.live.open();
  const model = x.live.form.field("overseer.model") as unknown as { pick(v: unknown): void; value(): unknown };
  const pair = x.live.form.field("overseer.pair-notes") as unknown as { pick(v: unknown): void; value(): unknown };
  assert.equal(model.value(), "claude-code/claude-sonnet-5-5");
  model.pick(null);
  assert.equal(model.value(), null, "picking pi's default sets the model back to none");
  pair.pick(null);
  assert.equal(pair.value(), null, "Unlimited is a value the box can take");
  pair.pick(DEFAULT_PAIR_NOTES);
  assert.equal(pair.value(), DEFAULT_PAIR_NOTES, "the default comes back");
  assert.equal((await x.live.form.save()).status, "saved");
  assert.equal(x.s.puts.at(-1)!.model, null, "the default saves as null");
  assert.equal(x.s.puts.at(-1)!.pairNotesEachWay, DEFAULT_PAIR_NOTES);
});
