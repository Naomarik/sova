// Settings → Overseer's live wiring (src/lib/overseer-live.ts createOverseerLive): its one staged form, the reads
// the screen makes on open (the settings file's info, the running count on open and every 15 s, the explorer's
// backends, the worker model options), the notes and explorer lines the form decides, the quick-action rows open
// for editing, and what a refused or failed save keeps. Driven over a fake transport, plain cells and stand-in reads
// — the same factory the page uses with Solid's cells and the real API calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DelegateSettingsInfo, OverseerAutonomy, OverseerSettings, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { OVERSEER_POLL_MS, createOverseerLive } from "./overseer-live";
import { NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE } from "./overseer-form";
import { addQuickActionRow, bindQuickActionPart, moveQuickActionRow, quickActionLabelId, removeQuickActionRow } from "./overseer-quick-actions-form";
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

/** A fake server of the screen's two routes; a settings write fails on demand, notes clash when base differs. */
function server(init: ServerOpts = {}) {
  const s = {
    settings: { ...freshSettings(), ...(init.settings ?? {}) } as OverseerSettings,
    notes: init.notes ?? "",
    file: init.file ?? "/home/proof/.pi/agent/sova/overseer.json",
    puts: [] as OverseerSettings[],
    notesPuts: [] as { text: string; base?: string }[],
    failRead: false,
    failSettingsWrite: false,
  };
  const info = (): OverseerSettingsInfo => ({ settings: s.settings, defaults: defaults(), file: s.file });
  const t: Transport = async (path, req) => {
    if (path === SETTINGS_ROUTE) {
      if (!req?.method) {
        if (s.failRead) return Response.json({ error: "boom" }, { status: 500 });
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
      if (!req?.method) return Response.json({ text: s.notes });
      if (req.method === "PUT") {
        const body = JSON.parse(String(req.body)) as { text: string; base?: string };
        s.notesPuts.push(body);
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
  const counts = { info: 0, autonomy: 0, backends: 0, refetch: 0 };
  const polls: { read: () => Promise<void> | void; ms: number; stopped: boolean }[] = [];
  let autonomy: OverseerAutonomy | null = AUTONOMY;
  let autonomyFails = false;
  let backendsFail = false;
  let infoFails = false;
  let optionsFail = false;
  const live = createOverseerLive({
    transport: t,
    cells: plainCells,
    readInfo: async () => {
      counts.info++;
      if (infoFails || s.failRead) throw new Error("no info");
      return info();
    },
    readAutonomy: async () => {
      counts.autonomy++;
      if (autonomyFails) throw new Error("no autonomy");
      return autonomy!;
    },
    readBackends: async () => {
      counts.backends++;
      if (backendsFail) throw new Error("no backends");
      return { backends: [] } as unknown as DelegateSettingsInfo;
    },
    poll: (read, ms) => {
      const p = { read, ms, stopped: false };
      polls.push(p);
      return () => void (p.stopped = true);
    },
  });
  live.setOptionsSource({ failed: () => optionsFail, refetch: () => void counts.refetch++ });
  return {
    s,
    t,
    live,
    counts,
    polls,
    info,
    setAutonomy: (next: OverseerAutonomy | null) => void (autonomy = next),
    setAutonomyFails: (v: boolean) => void (autonomyFails = v),
    setBackendsFail: (v: boolean) => void (backendsFail = v),
    setInfoFails: (v: boolean) => void (infoFails = v),
    setOptionsFail: (v: boolean) => void (optionsFail = v),
  };
}

test("opening the screen reads the form, the file's info, the running count and the backends, and starts the 15 s poll; closing stops it", async () => {
  const x = liveFor();
  assert.equal(x.live.form.loaded(), false, "nothing is read before the screen opens");
  assert.deepEqual(x.counts, { info: 0, autonomy: 0, backends: 0, refetch: 0 });
  await x.live.open();
  assert.equal(x.live.form.loaded(), true, "the form reads on open");
  assert.equal(x.live.form.loadError(), null);
  assert.equal(x.live.source.info()?.file, "/home/proof/.pi/agent/sova/overseer.json", "the stored-in path comes from the info read");
  assert.deepEqual(x.live.source.autonomy(), AUTONOMY, "the running count is read on open");
  assert.equal(x.live.source.explorerLoading(), null, "the backends read finished");
  assert.deepEqual(x.counts, { info: 1, autonomy: 1, backends: 1, refetch: 0 });
  assert.equal(x.polls.length, 1, "one poll is scheduled on open");
  assert.equal(x.polls[0]!.ms, OVERSEER_POLL_MS, "the poll runs every 15 s");
  assert.equal(x.polls[0]!.ms, 15_000);
  assert.equal(x.polls[0]!.stopped, false);
  // A tick reads the running count again and its new value is what the line reads.
  x.setAutonomy({ running: 3, cap: 10, permits: [] });
  await x.polls[0]!.read();
  assert.equal(x.counts.autonomy, 2, "the poll reads the running count again");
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

test("the explorer's backends read as loading, then clear on success or say failed when they can't be read", async () => {
  const ok = liveFor();
  await ok.live.open();
  assert.equal(ok.live.source.delegateLoading(), false);
  assert.equal(ok.live.source.delegateFailed(), false);
  assert.equal(ok.live.source.explorerLoading(), null);
  const bad = liveFor();
  bad.setBackendsFail(true);
  await bad.live.open();
  assert.equal(bad.live.source.delegateFailed(), true, "a failed backends read sets the failed state");
  assert.equal(bad.live.source.delegateLoading(), false);
  assert.equal(bad.live.source.explorerLoading(), "failed", "the explorer's line names the failure");
});

test("the stored-in path stays blank when its own read fails, and the form's read-failed banner is the one failure", async () => {
  const x = liveFor();
  x.setInfoFails(true);
  await x.live.open();
  assert.equal(x.live.source.info(), null, "no path when its read fails");
  assert.equal(x.live.source.autonomy()?.running, 2, "the other reads still land");
  const readFail = liveFor();
  readFail.s.failRead = true;
  await readFail.live.open();
  assert.equal(readFail.live.form.loadError(), "boom", "the form's own read failed with the server's word");
  assert.equal(readFail.live.source.info(), null, "the info read failed beside it; no second banner or stale text");
  assert.equal(readFail.live.source.notesIssue(), null, "no notes warning without a save");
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

test("an unreadable worker model list draws the unchecked banner, and Check Again reads it again", async () => {
  const x = liveFor();
  await x.live.open();
  assert.equal(x.live.source.optionsFailed(), false);
  assert.equal(x.live.source.explorerUnchecked(), false);
  x.setOptionsFail(true);
  assert.equal(x.live.source.optionsFailed(), true, "the resource's error flips the source's flag");
  assert.equal(x.live.source.explorerUnchecked(), true, "the unchecked banner's own getter follows it");
  x.live.source.retryOptions();
  assert.equal(x.counts.refetch, 1, "Check Again refetches the worker options");
  x.setOptionsFail(false);
  assert.equal(x.live.source.explorerUnchecked(), false, "a succeeding read clears the banner");
});

test("the quick-action rows open from the source: Edit opens one, Done closes it, and switching rows closes the one before", async () => {
  const x = liveFor();
  await x.live.open();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "no row is open before any edit");
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.quickActionsOpen()], ["get-moving"]);
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["get-moving"], "opening an open row changes nothing");
  x.live.source.toggleQuickActionOpen("get-moving", false);
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "Done closes it");
  x.live.source.toggleQuickActionOpen("tidy", true);
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["get-moving"], "opening another row closes the one before");
  x.live.source.toggleQuickActionOpen("get-moving", false);
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "and Done closes that one");
});

test("the quick-action rows open for editing are per visit: switching rows, leaving the screen or reopening it closes them", async () => {
  const x = liveFor();
  await x.live.open();
  x.live.source.toggleQuickActionOpen("get-moving", true);
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["get-moving"]);
  x.live.close();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "leaving the screen closes every open row");
  x.live.source.toggleQuickActionOpen("get-moving", true);
  await x.live.open();
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "reopening the screen starts with every row closed");
});

test("the quick-action editor's Add, Move and Remove act through the form and the row state (unit replacement for the retired Chrome case)", async () => {
  const x = liveFor();
  await x.live.open();
  const form = x.live.form as unknown as FormBinding<"overseer.quick-actions">;
  const added = addQuickActionRow(form, x.live.source)!;
  assert.equal(added.id, "custom-3", "Add takes the next free id");
  assert.equal(quickActionLabelId(added.id), "setting-overseer.quick-actions#label-custom-3", "the new row focuses its Label");
  assert.deepEqual([...x.live.source.quickActionsOpen()], ["custom-3"], "Add opens the new row");
  assert.match(x.live.form.problem() ?? "", /Quick action 3's label can't be empty/, "the new empty label holds Save until filled");
  const label = bindQuickActionPart(form, added.id, "label", 2);
  label.input("Tidy Desk");
  const prompt = bindQuickActionPart(form, added.id, "prompt", 2);
  prompt.input("Sort it out.");
  assert.equal(x.live.form.problem(), null, "filled, the row no longer holds Save");
  moveQuickActionRow(form, 2, -1);
  assert.deepEqual(form.field("overseer.quick-actions").value()?.map((a) => a.id), ["get-moving", "custom-3", "tidy"], "Move Up stages the row one place up");
  moveQuickActionRow(form, 1, 1);
  assert.deepEqual(form.field("overseer.quick-actions").value()?.map((a) => a.id), ["get-moving", "tidy", "custom-3"], "Move Down moves it back");
  removeQuickActionRow(form, "custom-3", x.live.source);
  assert.deepEqual([...x.live.source.quickActionsOpen()], [], "Remove closes the removed row");
  assert.deepEqual(form.field("overseer.quick-actions").value()?.map((a) => a.id), ["get-moving", "tidy"], "Remove drops it from the list");
  assert.equal(x.live.form.problem(), null, "the removed row's typed text no longer blocks Save");
  // At 12 rows Add does nothing.
  form.field("overseer.quick-actions").pick(Array.from({ length: 12 }, (_, i) => ({ id: `a-${i}`, label: `A${i}`, description: "", prompt: "Go." })) as never);
  assert.equal(addQuickActionRow(form, x.live.source), null, "Add stops at 12");
  assert.equal(form.field("overseer.quick-actions").value()?.length, 12);
});

test("a refused or failed save keeps what was typed in the limit and notes boxes (desk 2's V2)", async () => {
  const x = liveFor({ notes: "Old notes.\n" });
  await x.live.open();
  const limit = x.live.form.field("overseer.sessions-created") as unknown as { input(raw: string): void; text(): string; dirty(): boolean };
  const notes = x.live.form.field("overseer.notes") as unknown as { input(raw: string): void; text(): string; dirty(): boolean };
  limit.input("7");
  notes.input("New notes.\n");
  x.s.failSettingsWrite = true;
  const failed = await x.live.form.save();
  assert.equal(failed.status, "failed");
  assert.equal(limit.text(), "7", "the typed limit stays after a failed save");
  assert.equal(limit.dirty(), true);
  assert.equal(notes.text(), "New notes.\n", "the typed notes stay after a failed save");
  assert.equal(notes.dirty(), true);
  // A clash refusal keeps the typed notes too (the warning says to Save again or rewrite).
  x.s.failSettingsWrite = false;
  x.s.notes = "Rewritten by the Overseer.\n";
  const refused = await x.live.form.save();
  assert.equal(refused.status, "refused");
  assert.equal(notes.text(), "New notes.\n", "the typed notes stay after the clash refusal");
  assert.ok(x.live.form.dirty(), "the edits stay for the next Save");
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
