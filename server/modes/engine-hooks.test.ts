// Run: pnpm test -- server/modes/engine-hooks.test.ts. Sova's mode engine as a chat loads it, on a fake pi host
// (tests/engine-host.fixture.ts): its hooks and commands driven directly, no model and no chat. Rules the pi mode
// extension's own tests held before that extension was deleted, now on the engine: Create (strict, restore, the
// last normal-or-Delegate choice, the hook that permits a switch), the align settle nudge under each Eagerness, and
// project minor modes (the kept copy, the mid-chat note, removed and broken modes, the worker hand-off). Project
// tools that run a program are engine-project-tools.integration.test.ts's; the other rules, engine-rules.test.ts's.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const { agentDir, scratch, fakePi, inSova } = await import("./tests/engine-host.fixture");
type Entry = import("./tests/engine-host.fixture").Entry;
const { CREATE_INSTRUCTIONS } = await import("../../pi-config/extensions/mode/create/guide.ts");
const { CARD_RECORD_EVENT } = await import("../../pi-config/extensions/mode/events.ts");
type CardRecordAsk = import("../../pi-config/extensions/mode/events.ts").CardRecordAsk;
type CardAnswer = import("../../pi-config/extensions/mode/events.ts").CardAnswer;
type AlignDocument = import("../../pi-config/extensions/mode/align.ts").AlignDocument;
const { ALIGN_NUDGE_MESSAGE, answerStanding } = await import("../../pi-config/extensions/mode/align.ts");
const { MODE_NOTE_TYPE } = await import("../../pi-config/extensions/mode/state.ts");
const { PROJECT_SNAPSHOT_TYPE } = await import("../../pi-config/extensions/mode/project-format.ts");
const { SPEC_AGREED_PARAGRAPH, SPEC_AGREED_PARAGRAPH_OFF } = await import("../../pi-config/extensions/mode/prompt.ts");

const lastActive = (entries: Entry[]) => (entries.filter((e) => e.customType === "mode").at(-1)?.data as { active?: { mode: string; lastMode?: string } }).active;

// ── Create (§chat/create-mode) ──────────────────────────────────────────────────────────────────

test("Create: a strict Create chat has lost edit and write; they stay gone into Delegate and come back in normal", async () => {
  await inSova(async () => {
    const p = fakePi([]);
    await p.start();
    await p.mode("strict on");
    assert.ok(p.activeTools().includes("edit"), "strict does nothing in normal");
    await p.mode("align on");
    await p.mode("create");
    const tools = p.activeTools();
    assert.ok(!tools.includes("edit") && !tools.includes("write"), `lost: ${tools}`);
    assert.ok(tools.includes("create_guide"), `the lookup: ${tools}`);
    const prompt = await p.prompt();
    assert.ok(prompt?.includes("# Mode: delegate"), "Delegate's block");
    assert.ok(prompt?.includes("takes precedence over delegation"), "the align bridge");
    assert.ok(prompt?.includes(CREATE_INSTRUCTIONS), "Create's block");

    await p.mode("delegate");
    assert.ok(!p.activeTools().includes("edit"), "moving to Delegate keeps them away");
    assert.ok(!p.activeTools().includes("create_guide"), "only Create has the lookup");
    await p.mode("create");
    assert.ok(!p.activeTools().includes("write"), "and back");
    assert.ok(p.activeTools().includes("create_guide"));
    await p.mode("normal");
    assert.ok(p.activeTools().includes("edit") && p.activeTools().includes("write"), "leaving both brings them back");
    assert.ok(!p.activeTools().includes("create_guide"), "leaving Create takes the lookup, strict snapshot included");
  });
});

test("Create: a strict chat restored in Create applies strict on open", async () => {
  await inSova(async () => {
    const entries: Entry[] = [];
    const a = fakePi(entries);
    await a.start();
    await a.mode("strict on");
    await a.mode("create");
    const b = fakePi(entries);
    await b.start("resume");
    assert.ok(!b.activeTools().includes("edit"));
    assert.ok(b.activeTools().includes("create_guide"));
  });
});

test("Create: the chat's entry keeps its last normal or Delegate choice (what Save as Default saves), never Create", async () => {
  await inSova(async () => {
    const entries: Entry[] = [];
    const p = fakePi(entries);
    await p.start();
    await p.mode("delegate");
    await p.mode("create");
    assert.equal(lastActive(entries)?.lastMode, "delegate");
    // Out of Create the field goes; a later entry into Create takes the newer choice.
    await p.mode("normal");
    assert.equal(lastActive(entries)?.lastMode, undefined);
    await p.mode("create");
    assert.equal(lastActive(entries)?.lastMode, "normal");
  });
});

test("Create: a chat Sova isn't applying a switch for can't type its way in (the hook says no), nor can a process with no hook", async () => {
  for (const run of [<T>(fn: () => Promise<T>) => inSova(fn, false), <T>(fn: () => Promise<T>) => fn()]) {
    await run(async () => {
      const entries: Entry[] = [];
      const p = fakePi(entries);
      await p.start();
      await p.mode("create");
      assert.equal(entries.filter((e) => e.customType === "mode").length, 0, "no entry");
      assert.ok(!p.activeTools().includes("create_guide"));
      assert.ok(p.notes.some((n) => n.level === "warning" && n.text.startsWith("Mode not changed: ")), JSON.stringify(p.notes));
    });
  }
});

test("Create: a chat saved in Create, opened with no hook, runs as Delegate and its entry stays", async () => {
  const entries: Entry[] = [{ type: "custom", customType: "mode", data: { mode: "create", active: { version: 1, mode: "create", strict: true, minorModes: ["align"], lastMode: "normal" } } }];
  const before = JSON.stringify(entries);
  const p = fakePi(entries);
  await p.start("resume");
  assert.equal(JSON.stringify(entries), before, "opening writes nothing");
  assert.ok(!p.activeTools().includes("edit"), "strict still holds");
  assert.ok(!p.activeTools().includes("create_guide"));
  const prompt = await p.prompt();
  assert.ok(prompt?.includes("# Mode: delegate"));
  assert.ok(!prompt?.includes(CREATE_INSTRUCTIONS));
});

// ── The align settle nudge (§chat.alignment/when, §chat.alignment/eagerness) ────────────────────

/** Eagerness in mode-align.json: absent is Eager. The nudge reads the value in effect when the run settles. */
const setEagerness = (to: "careful" | "eager" | undefined) =>
  writeFileSync(join(agentDir, "mode-align.json"), JSON.stringify({ version: 1, style: "pm", visuals: false, ...(to ? { eagerness: to } : {}) }));

/** A chat with align on (the `minor` flag), its runs driven one at a time: prompt, align calls, final reply. */
async function nudgeHost(eagerness?: "careful" | "eager") {
  setEagerness(eagerness);
  const p = fakePi([], { flags: { minor: "align" } });
  await p.start();
  const run = async (prompt: string, alignArgs: unknown[], reply: string) => {
    await p.fire("before_agent_start", { type: "before_agent_start", prompt, systemPrompt: "base" });
    for (const [i, args] of alignArgs.entries()) {
      await p.fire("tool_execution_start", { type: "tool_execution_start", toolCallId: `c${i}`, toolName: "align", args });
      // A mark (or a refused call) records nothing: no document, no exemption.
      await p.fire("tool_execution_end", { type: "tool_execution_end", toolCallId: `c${i}`, toolName: "align", isError: false, result: { details: { v: 1, changes: [], line: "" } } });
    }
    await p.fire("turn_end", { type: "turn_end", message: { role: "assistant", content: [{ type: "text", text: reply }] } });
    const settled = (await p.fire("agent_before_settle", { type: "agent_before_settle", entries: [], continue: false, outcome: "completed" })) as { entries: { customType?: string }[]; continue: boolean } | undefined;
    await p.fire("agent_settled", { type: "agent_settled" });
    return settled;
  };
  return { run };
}

const nudgedBy = (settled: { entries: { customType?: string }[] } | undefined) => settled?.entries.some((e) => e.customType === ALIGN_NUDGE_MESSAGE) === true;
const PLAN = "Plan:\n- add the route\n- add the button\n\nShould I go ahead?";
const ASKS = "Playbooks are recipes a project runs, step by step.\n\nShould I go ahead with that?";

test("settle nudge, Eager (the default): any run whose reply reads like a plan is nudged, marked or not", async () => {
  const host = await nudgeHost();
  const settled = await host.run("add an export", [], PLAN);
  assert.equal(nudgedBy(settled), true, "no mark, no file: Eager judges the run's reply");
  assert.equal(settled?.continue, true);
  assert.equal(nudgedBy(await host.run("explain playbooks", [], "Playbooks are recipes a project runs, step by step.")), false, "a reply that reads like no plan is left alone");
  // The Eagerness in effect when the run settles: Careful now, so the same unmarked run is left alone.
  setEagerness("careful");
  assert.equal(nudgedBy(await host.run("add an export", [], PLAN)), false, "Careful: unmarked, never nudged");
  setEagerness("eager");
  assert.equal(nudgedBy(await host.run("add an export", [], PLAN)), true, "back to Eager: nudged again");
});

test("settle nudge, Careful: a run nobody marked as a change request is never nudged, whatever its reply asks", async () => {
  const host = await nudgeHost("careful");
  const settled = await host.run("explain playbooks", [], ASKS);
  assert.equal(nudgedBy(settled), false, "no ALIGN_NUDGE_MESSAGE without the mark");
  assert.equal(settled, undefined, "the run settles as it was");
  // A bare get is no mark either.
  assert.equal(nudgedBy(await host.run("explain playbooks", [{ ops: [{ op: "get" }] }], "Plan:\n- a\n- b\n\nShould I go ahead?")), false);
});

test("settle nudge, Careful: with the change-request mark (or any align op but get) the same reply is nudged once", async () => {
  const host = await nudgeHost("careful");
  const settled = await host.run("explain playbooks", [{ ops: [{ op: "change_request" }] }], ASKS);
  assert.equal(nudgedBy(settled), true, "the marked run gets ALIGN_NUDGE_MESSAGE");
  assert.equal(settled?.continue, true);
  // The mark holds for its run only: the next run, unmarked, is left alone.
  assert.equal(nudgedBy(await host.run("explain playbooks", [], ASKS)), false, "the mark ends with its run");
  // A refused create still marks the run (refused or not); it recorded nothing, so the plan is nudged.
  assert.equal(nudgedBy(await host.run("add an export", [{ ops: [{ op: "create" }] }], ASKS)), true);
  // The whole reply is judged: a summary that asks, above its full report, is nudged; a findings
  // report that asks nothing is not.
  const report = "## Findings\n- the route is missing\n- the button is wired\n\nLooked in: server/export.ts.";
  assert.equal(nudgedBy(await host.run("add an export", [{ ops: [{ op: "change_request" }] }], `I'd add the route. Should I go ahead?\n\n${report}`)), true, "an ask in the summary");
  assert.equal(nudgedBy(await host.run("add an export", [{ ops: [{ op: "change_request" }] }], `The export needs a route; nothing changed.\n\n${report}`)), false, "findings with no ask");
  const endAsk = "The export needs a route.\n\n## Plan\n- add the route\n- add the button\n\nShould I go ahead?\n\nLooked in: server/export.ts.";
  assert.equal(nudgedBy(await host.run("add an export", [{ ops: [{ op: "change_request" }] }], endAsk)), true, "an ask at the end, above the closing note");
});

// ── Project minor modes (§chat.mode-menu/project-modes) ─────────────────────────────────────────

function project(name: string) {
  const root = join(scratch, name);
  mkdirSync(join(root, ".git"), { recursive: true });
  const dirOf = (id: string) => join(root, ".sova", "minor-modes", id);
  const put = (id: string, rel: string, text: string) => {
    mkdirSync(join(dirOf(id), rel, ".."), { recursive: true });
    writeFileSync(join(dirOf(id), rel), text);
  };
  return { root, dirOf, put };
}

const notesMode = (body: string, workers = "no") => `---\ndescription: Keep notes\nworkers: ${workers}\n---\n${body}\n`;

test("project modes: the copy turned on rebuilds byte-identically after the folder changed, on reopen and after a compaction", async () => {
  const p = project("t13");
  p.put("notes", "MODE.md", notesMode("Write notes in ./NOTES.md."));
  const entries: Entry[] = [];
  const a = fakePi(entries, { cwd: p.root });
  await a.start();
  await a.mode("project:notes on");
  assert.ok(entries.some((e) => e.customType === PROJECT_SNAPSHOT_TYPE), "the copy is saved in the chat");
  const first = await a.prompt();
  assert.ok(first?.includes("# Project minor mode: notes\nFolder: "), first);
  assert.ok(first?.includes("Write notes in ./NOTES.md."));

  p.put("notes", "MODE.md", notesMode("EDITED instructions."));
  const b = fakePi(entries, { cwd: p.root });
  await b.start("resume");
  assert.equal(await b.prompt(), first, "byte-identical mode section on reopen");

  await b.compact();
  const c = fakePi(entries, { cwd: p.root });
  await c.start("resume");
  assert.equal(await c.prompt(), first, "after a compaction the head is rebuilt from the copy, never the folder");

  // Off and on again takes the edit.
  await c.mode("notes off");
  await c.mode("notes on");
  const d = fakePi(entries, { cwd: p.root });
  await d.start("resume");
  await d.compact();
  assert.match((await d.prompt()) ?? "", /EDITED instructions\./);
});

test("project modes: turned on mid-chat, the prompt keeps its head, a hidden note carries the block once, a reopen repeats nothing", async () => {
  const p = project("midchat");
  p.put("notes", "MODE.md", notesMode("Mid-chat body."));
  const entries: Entry[] = [];
  const a = fakePi(entries, { cwd: p.root });
  await a.start();
  const head = await a.prompt();
  await a.mode("notes on");
  assert.equal(await a.prompt(), head, "a toggle never rewrites the cached head");
  const note = a.sent.find((m) => m.customType === MODE_NOTE_TYPE);
  assert.ok(note?.content.includes("turned the project minor mode notes on") && note.content.includes("Mid-chat body."), note?.content);

  const b = fakePi(entries, { cwd: p.root });
  await b.start("resume");
  assert.equal(await b.prompt(), head);
  assert.equal(b.sent.filter((m) => m.customType === MODE_NOTE_TYPE).length, 0, "nothing new to tell after a reopen");
  await b.mode("notes off");
  await b.prompt();
  assert.match(b.sent.at(-1)!.content, /turned the project minor mode notes off/);
});

test("project modes: a deleted mode stays on until turned off; broken folders and clashes are never turned on", async () => {
  const p = project("removed");
  p.put("notes", "MODE.md", notesMode("Body."));
  p.put("spec", "MODE.md", notesMode("Clash."));
  p.put("broken", "MODE.md", "no fence");
  const entries: Entry[] = [];
  const a = fakePi(entries, { cwd: p.root });
  await a.start();
  await a.mode("notes on");
  await a.mode("project:broken on");
  assert.match(a.notes.at(-1)!.text, /not turned on: .*MODE\.md must start/);
  await a.mode("project:spec on");
  assert.match(a.notes.at(-1)!.text, /not turned on: .*built-in minor mode/, "a clash never replaces the built-in");
  rmSync(p.dirOf("notes"), { recursive: true });
  const b = fakePi(entries, { cwd: p.root });
  await b.start("resume");
  assert.match((await b.prompt()) ?? "", /# Project minor mode: notes/, "removed from the folder, still on from its copy");
  await b.mode("notes off");
  await b.compact();
  assert.doesNotMatch((await b.prompt()) ?? "", /# Project minor mode: notes/, "off: gone");
});

test("project modes: a workers: yes mode's copy reaches workers, within the cap", async () => {
  const p = project("workers");
  p.put("crew", "MODE.md", notesMode("Crew rules.", "yes"));
  p.put("solo", "MODE.md", notesMode("Solo rules."));
  const a = fakePi([], { cwd: p.root });
  await a.start();
  await a.mode("crew on");
  await a.mode("solo on");
  const last = a.workerEvents.at(-1) as { minorModes: string[]; prompt?: string; projectModes?: { id: string }[] };
  assert.deepEqual(last.projectModes?.map((m) => m.id), ["crew"]);
  assert.ok(last.prompt?.includes("Crew rules.") && !last.prompt.includes("Solo rules."));
});

// ── The Agree step (§tools.spec/agree-source-relay, §tools.spec/writing-on-demand) ──────────────

test("align credits only the responding model for each live call, never the requested model or a previous reply", async () => {
  const p = fakePi([]);
  await p.start();
  await p.mode("align on");
  await p.mode("spec on");
  const run = (id: string, ...ops: unknown[]) => p.tools.get("align")!.execute(id, { ops }, undefined, undefined, p.ctx).then((r) => r.content[0]!.text);
  const message = (ids: string[], responseModel?: string) => p.fire("message_end", { message: { role: "assistant", model: "requested", responseModel,
    content: ids.map((id) => ({ type: "toolCall", name: "align", id })) } });
  const question = { topic: "Format", ask: "Format?", spec: "§files/export", recommendation: { choice: "CSV", why: "Portable" } };
  await message(["create", "stale"], "planner");
  await run("create", { op: "create", title: "Export", summary: "Export", questions: [question] });
  await message(["answer"], "recorder");
  const first = await run("answer", { op: "accept_all" }, { op: "status", to: "implementing" });
  assert.match(first, /"recommendedBy":"planner"/);
  assert.match(first, /"recordedByModel":"recorder"/);
  for (const id of ["stale", "answer", "missing"]) {
    if (id === "missing") await message([id]);
    const result = await run(id, { op: "add", questions: [question] }, { op: "accept_all" });
    assert.doesNotMatch(result, /recommendedBy|recordedByModel/);
  }
});

test("Agree step: align's go-ahead (an alignment moved to implementing) carries the Agree step and then the writing procedure, once, only with spec on too", async () => {
  const goAhead = async (minors: string[]) => {
    const p = fakePi([]);
    await p.start();
    for (const m of minors) await p.mode(`${m} on`);
    const align = p.tools.get("align")!;
    const run = (ops: unknown[], doc?: string) => align.execute("c", { ...(doc ? { doc } : {}), ops }, undefined, undefined, p.ctx).then((r) => r.content[0]!.text);
    assert.ok(p.activeTools().includes("align"));
    await run([{ op: "create", title: "Export", summary: "Add a CSV export.", questions: [{ topic: "Format", ask: "Which format?", spec: "§files/export", recommendation: { choice: "CSV", why: "Portable" } }] }]);
    const text = await run([{ op: "decide", q: "q1", decision: "Use JSON", basis: "stated" }, { op: "status", to: "implementing" }]);
    const later = await run([{ op: "add", questions: [{ topic: "Encoding", ask: "Encoding?", spec: "§files/export", recommendation: { choice: "UTF-8", why: "Standard" } }] }, { op: "accept_all" }]);
    const unchanged = await run([{ op: "edit_doc", title: "New title" }]);
    // A second go-ahead (another alignment's) in the same chat: the procedure was handed over already.
    await run([{ op: "create", title: "Import", summary: "Add a CSV import." }]);
    return { text, later, unchanged, again: await run([{ op: "status", to: "implementing" }], "al_2") };
  };
  for (const spec of [false, true]) {
    const p = fakePi([]);
    await p.start();
    await p.mode("align off");
    await p.mode(`spec ${spec ? "on" : "off"}`);
    assert.ok(!p.activeTools().includes("align"), "without align there is no card or align answer to export");
  }
  const both = await goAhead(["align", "spec"]);
  const rows = both.text.split("\n").filter((line) => line.startsWith('{"spec":')).map((line) => JSON.parse(line));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].decision.statement, "Use JSON");
  assert.equal(rows[0].decision.ask, "Which format?");
  assert.equal(rows[0].decision.basis, "stated");
  assert.match(both.later, /--from-align[\s\S]*"statement":"UTF-8"/);
  assert.doesNotMatch(both.later, /Use JSON|Agree step|Writing procedure/);
  assert.doesNotMatch(both.unchanged, /--from-align/);
  assert.ok(!both.again.includes(rows[0].decision.id), "a later alignment never offers that answer again");
  assert.match(both.text, /Spec mode is on too, so this go-ahead is the Agree step\. .*sova-spec-draft\.mjs" agree <draft> --id '<§id>'/);
  const handover = both.text.search(/Writing procedure \(once; also at [^)]*\/pi-config\/extensions\/spec\/WRITING\.md\):/);
  assert.ok(handover > both.text.indexOf("the Agree step"), "this copy's writing procedure follows the Agree step");
  const agreed = both.text.search(/Agreed list procedure \(once; also at [^)]*\/pi-config\/extensions\/spec\/AGREED\.md\):/);
  assert.ok(agreed > handover, "and the agreed list's follows it");
  assert.doesNotMatch(both.again, /(Writing|Agreed list) procedure \(once/, "handed over once");
  const alignOnly = await goAhead(["align"]);
  assert.doesNotMatch(alignOnly.text, /Agree step|Use JSON|--from-align/,  "align alone never asks for the agree step");
  assert.doesNotMatch(alignOnly.text, /Writing procedure|Agreed list|AGREED/, "nor hands the procedure over");
  assert.doesNotMatch(alignOnly.later, /--from-align/);
});

test("a card of differences: the record handed over with its answer carries the id the work's record waits for; it comes again only when asked for", async () => {
  const entries: { type: string; message?: unknown }[] = [];
  const p = fakePi(entries as never);
  await p.start();
  for (const m of ["align", "spec"]) await p.mode(`${m} on`);
  const run = async (...ops: unknown[]) => {
    const r = await p.tools.get("align")!.execute("c", { ops }, undefined, undefined, p.ctx);
    entries.push({ type: "message", message: { role: "toolResult", toolName: "align", isError: false, content: r.content, details: r.details } });
    return r;
  };
  const records = (text: string) => text.split("\n").filter((l) => l.startsWith('{"spec":')).map((l) => JSON.parse(l) as { spec: string; decision: { id?: string; target: string; statement: string } });
  const question = (topic: string, spec: string) => ({ topic, ask: "Keep it?", spec, finding: `find_${topic.toLowerCase()}`, options: [{ label: "Keep it", tradeoff: "It stays.", outcome: "accept" }, { label: "Change it", tradeoff: "It is changed.", outcome: "change" }], recommendation: { choice: "Keep it", why: "Small" } });
  // No Sova server hosts this chat yet: a new card can't be recorded, so it isn't made.
  await assert.rejects(run({ op: "create", title: "A card", summary: "S.", differences: "boats", questions: [question("Color", "§app.boat/color")] }), /a new card of differences can't be checked.*no Sova server hosts this chat/);
  const recorded: { rev: number; cards: number }[] = [];
  const has = (doc: AlignDocument): CardAnswer => ({ work: "wk_1", findings: {}, sent: {}, answers: Object.fromEntries(doc.questions.map((q) => [q.id, q.decision?.id ? { decision: q.decision.id, choice: q.decision.outcome!, text: q.decision.text, at: q.decision.at, released: answerStanding(doc, q) === "released" } : null])) });
  let record: (doc: AlignDocument) => CardAnswer = has;
  p.on(CARD_RECORD_EVENT, (ask) => {
    const { doc, cards, reply } = ask as CardRecordAsk, card = doc as AlignDocument;
    recorded.push({ rev: card.rev, cards: cards.length });
    reply(Promise.resolve(record(card)));
  });
  await run({ op: "create", title: "2 places where this work differs from what you agreed", summary: "S.", differences: "boats", questions: [question("Color", "§app.boat/color"), question("Name", "§app.boat/name")] });
  assert.deepEqual(records((await run({ op: "decide", q: "q1", decision: "Change it", basis: "stated", outcome: "change" })).content[0]!.text), []);
  const all = await run({ op: "accept", qs: ["q2"] }), given = records(all.content[0]!.text);
  assert.deepEqual(given.map((r) => [r.spec, r.decision.statement]), [["§app.boat/color", "Change it"], ["§app.boat/name", "Keep it"]]);
  assert.match(all.content[0]!.text, /Writing procedure \(once/, "a go-ahead's hand-over");
  assert.deepEqual(records((await run({ op: "status", to: "implementing" })).content[0]!.text), []);
  assert.deepEqual(records((await run({ op: "get" })).content[0]!.text), given, "the same records, asked for");
  assert.deepEqual(recorded, [1, 2, 3, 4, 4].map((rev) => ({ rev, cards: 0 })), "each change of the card is recorded once, before it is saved; get asks what is there");
  // A worker about to start: what it is handed is asked of the record then, whoever it is for.
  const starts = async () => { let asked: Promise<{ card?: string; coordinatorCard?: string }> | undefined; p.emit("mode:worker-discover", { version: 1, reply: (e: typeof asked) => (asked = e) }); const e = await asked!; return [e.card!, e.coordinatorCard!]; };
  for (const card of await starts()) assert.match(card, /Change it/);
  record = (doc) => { const all = has(doc) as Extract<CardAnswer, { answers: unknown }>; return { ...all, answers: { ...all.answers, q1: { decision: "dec_later", choice: "accept", text: "Leave the color", at: "2027-01-01T10:00:00Z", released: false } } }; };
  for (const card of await starts()) { assert.match(card, /Answered, waiting for the user's go-ahead/); assert.doesNotMatch(card.split("Earlier answers")[0]!, /q1 Color[^\n]*Change it|Leave the color/); }
  record = () => ({ unrecorded: "the work's record is damaged" });
  for (const card of [...(await starts()), (p.askWorkerModes() as { card: string }).card]) { assert.match(card, /isn't known which of these answers the user released/); assert.doesNotMatch(card, /Decided with the user|### Decided/); }
  record = has;
  assert.ok(given.every((r) => !("outcome" in r.decision)), "what is done with an answer is no part of the decision");
  // The work's record settles an accept by this id alone, once it stands on the promise.
  const card = (all.details as { doc: { questions: { decision?: { id?: string } }[] } }).doc;
  assert.ok(given[1]!.decision.id);
  assert.deepEqual(given.map((r) => r.decision.id), card.questions.map((q) => q.decision?.id));
});

test("the agreed list's paragraph (§tools.spec-agreed/every-spec-chat): a chat with spec on has it, from its start or from a mid-chat note; one whose tools run on another machine, a worker, or spec off never", async () => {
  const has = (text: string | undefined) => (text ?? "").includes(SPEC_AGREED_PARAGRAPH);
  const chat = async (opts: { remote?: boolean; worker?: boolean; late?: boolean }) => {
    const p = fakePi([], opts.worker ? { worker: true, flags: { minor: "spec" } } : {});
    if (opts.remote) p.emit("remote:session", { target: "box" });
    await p.start();
    const off = opts.worker ? undefined : opts.late ? await p.prompt() : undefined;
    if (!opts.worker) await p.mode("spec on");
    const head = await p.prompt();
    assert.ok(!has(off), "spec off");
    const text = opts.late ? p.sent.at(-1)?.content : head;
    assert.match(text ?? "", /# Minor mode: spec/, `the spec block is there (${JSON.stringify(opts)})`);
    return has(text);
  };
  assert.equal(await chat({}), true);
  assert.equal(await chat({ late: true }), true);
  assert.equal(await chat({ remote: true }), false);
  assert.equal(await chat({ remote: true, late: true }), false);
  assert.equal(await chat({ worker: true }), false);
});

test("a worker told of many changed promises: its tool's result, the tool's own output and every note together, stays within what one result carries", async () => {
  const { AGREED_STATE_ENV, roomBeside, writeAgreedState } = await import("../../pi-config/extensions/mode/agreed-watch.ts");
  const { startHandout } = await import("../../pi-config/extensions/subagents/agreed-handout.ts");
  const { LIST, put, tree } = await import("../../pi-config/extensions/subagents/tests/agreed-tree.ts");
  const ids = Array.from({ length: 22 }, (_, i) => `\u00a7m.x/p-${String.fromCharCode(97 + i)}`), claims = (v: string) => ids.map((id) => `## ${id} \u2014 One\n\n${v}. ${"More words.\n".repeat(400)}`).join("\n");
  const t = tree({ "feature-x": { list: LIST, claims: { "m/x.md": claims("Old") } } }), file = join(t.root, "state/w.json"), before = process.env[AGREED_STATE_ENV];
  writeAgreedState(file, startHandout({ roots: [t.root], worker: { name: "builder", writes: true }, brief: "Build it." }).state);
  put(t.claims("feature-x", "m/x.md"), claims("New"));
  try {
    process.env[AGREED_STATE_ENV] = file;
    const p = fakePi([], { cwd: t.root, worker: true, flags: { minor: "spec" } });
    await p.start();
    const got = (await p.fire("tool_result", { toolCallId: "t1", toolName: "read", input: { path: "x" }, content: [{ type: "text", text: "own\n".repeat(4_000) }] })) as { content: { text: string }[] };
    assert.ok(roomBeside(...got.content.map((c) => c.text)) >= 0 && got.content[0]!.text.startsWith("own"));
    for (const id of ids) assert.ok(got.content[1]!.text.includes(id), id);
  } finally {
    if (before === undefined) delete process.env[AGREED_STATE_ENV]; else process.env[AGREED_STATE_ENV] = before;
  }
});

test("a takeover chat's first tool result touching a draft with an agreed list carries the writing procedure and AGREED.md; spec off, a worker and an unlisted draft get none", async () => {
  const project = mkdtempSync(join(scratch, "draft-touch-"));
  try {
    mkdirSync(join(project, ".sova/spec/drafts/feat"), { recursive: true });
    writeFileSync(join(project, ".sova/spec/drafts/feat/agreed.md"), "- A1. You said (ab12cd34): \"x\".\n");
    mkdirSync(join(project, ".sova/spec/drafts/plain/reports"), { recursive: true });
    writeFileSync(join(project, ".sova/spec/drafts/plain/reports/check.md"), "checked\n");
    const read = (p: ReturnType<typeof fakePi>, path: string) =>
      p.fire("tool_result", { toolCallId: "t1", toolName: "read", input: { path }, content: [{ type: "text", text: "file" }] }) as Promise<{ content?: { text?: string }[] } | undefined>;
    const textOf = (r: { content?: { text?: string }[] } | undefined) => (r?.content ?? []).map((b) => b.text ?? "").join("\n");

    const on = fakePi([], { cwd: project });
    await on.start();
    await on.mode("spec on");
    assert.equal(await read(on, ".sova/spec/drafts/plain/reports/check.md"), undefined, "a draft without agreed.md: nothing");
    const first = textOf(await read(on, ".sova/spec/drafts/feat/agreed.md"));
    assert.match(first, /Writing procedure \(once; also at [^)]*WRITING\.md\):/);
    assert.match(first, /Agreed list procedure \(once; also at [^)]*AGREED\.md\):/);
    assert.equal(await read(on, ".sova/spec/drafts/feat/agreed.md"), undefined, "said once");

    const off = fakePi([], { cwd: project });
    await off.start();
    await off.mode("spec off");
    assert.equal(await read(off, ".sova/spec/drafts/feat/agreed.md"), undefined, "spec off: nothing");

    const working = fakePi([], { cwd: project, worker: true, flags: { minor: "spec" } });
    await working.start();
    assert.ok((await working.prompt())?.includes("# Minor mode: spec"), "the worker has spec on");
    assert.equal(await read(working, ".sova/spec/drafts/feat/agreed.md"), undefined, "a worker: nothing");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("a takeover chat whose cwd is outside its tracked worktree hands over on a relative draft path there", async () => {
  const root = mkdtempSync(join(scratch, "draft-touch-wt-"));
  try {
    const main = join(root, "main");
    const wt = join(root, "wt");
    mkdirSync(join(wt, ".sova/spec/drafts/feat"), { recursive: true });
    mkdirSync(join(main, ".sova/spec/drafts/feat"), { recursive: true });
    writeFileSync(join(wt, ".sova/spec/drafts/feat/agreed.md"), "- A1. You said (ab12cd34): \"x\".\n");
    writeFileSync(join(main, ".sova/spec/drafts/feat/draft.json"), "{}\n");
    const worktreeEntry = {
      type: "custom",
      customType: "worktrees",
      data: { version: 1, trees: [{ path: wt, branch: "feat", base: "abc1234", status: "active", session: "s1", how: "attached", at: Date.now() }] },
    } satisfies Entry;
    const textOf = (r: { content?: { text?: string }[] } | undefined) => (r?.content ?? []).map((b) => b.text ?? "").join("\n");
    const call = (p: ReturnType<typeof fakePi>, command: string, result = "") =>
      p.fire("tool_result", { toolCallId: "t1", toolName: "bash", input: { command }, content: [{ type: "text", text: result }] }) as Promise<{ content?: { text?: string }[] } | undefined>;

    const attached = fakePi([worktreeEntry], { cwd: main });
    await attached.start();
    await attached.mode("spec on");
    const variable = textOf(await call(attached, `W="${wt}"; cd "$W"; ls .sova/spec/drafts/feat`));
    assert.match(variable, /Writing procedure \(once; also at [^)]*WRITING\.md\):/);
    assert.match(variable, /Agreed list procedure \(once; also at [^)]*AGREED\.md\):/);
    assert.equal(await call(attached, `W="${wt}"; cd "$W"; ls .sova/spec/drafts/feat`), undefined, "once");

    const relative = fakePi([worktreeEntry], { cwd: main });
    await relative.start();
    await relative.mode("spec on");
    assert.match(textOf(await call(relative, "true", "?? .sova/spec/drafts/feat/agreed.md\n")), /Agreed list procedure/, "a relative result path under the tracked worktree");

    const detached = fakePi([], { cwd: main });
    await detached.start();
    await detached.mode("spec on");
    assert.equal(await call(detached, `W="${wt}"; cd "$W"; ls .sova/spec/drafts/feat`), undefined, "no tracked worktree: the variable cannot resolve");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── Hand a chat's plan to its workers (§chat.alignment/worker-handoff) ────────────────────────────────

/** An alignment agreed and set implementing, as the chat's tool records it: two questions, both answered. */
async function agreedPlan(p: ReturnType<typeof fakePi>) {
  const align = p.tools.get("align")!;
  const run = (ops: unknown[]) => align.execute("c", { ops }, undefined, undefined, p.ctx).then((r) => r.content[0]!.text);
  await run([{ op: "create", title: "Export settings", summary: "Let the user download the settings as a file.", findings: ["Settings live per machine."], approach: ["Add an Export button."], technical: ["Reuse streamJsonl."], rejected: [{ option: "Copy by hand", why: "too slow" }], questions: [{ topic: "Format", ask: "Which format?", options: [{ label: "CSV", tradeoff: "plain" }, { label: "JSON", tradeoff: "nested" }], recommendation: { choice: "CSV", why: "plainer" } }] }]);
  await run([{ op: "accept_all" }, { op: "status", to: "implementing" }]);
}

test("worker card is standard: an implementing alignment rides every worker event (card and plan, no switch), and an old saved off is ignored and left on disk", async () => {
  // An old Experimental file saying off never turns the hand-off off; it is ignored and left byte for byte.
  const oldFile = join(agentDir, "align-worker-card.json");
  writeFileSync(oldFile, JSON.stringify({ version: 1, on: false }));
  try {
    const p = fakePi([]);
    await p.start();
    await p.mode("align on");
    await agreedPlan(p);
    const last = p.workerEvents.at(-1) as { minorModes: string[]; prompt?: string; card?: string; coordinatorCard?: string; plan?: { id: string; title: string } };
    assert.deepEqual(last.minorModes, [], "the card is not a mode: no worker-scope mode, and none listed");
    assert.equal("prompt" in last, false, "nothing of the chat's modes reaches a worker here");
    const card = last.card ?? "";
    assert.ok(card.startsWith("# The plan this chat is implementing"), card);
    assert.ok(card.includes("- q1 Format: CSV"), "the decision, not the option list");
    assert.ok(card.includes("Turned down: do not build these:") && card.includes("Copy by hand"), "the standalone slice names what was turned down");
    assert.ok(!card.includes("JSON"), "never an option");
    const whole = last.coordinatorCard ?? "";
    assert.ok(whole.startsWith("# The plan this chat is implementing"), whole);
    assert.ok(whole.includes("You hold it for the team and do not build it"), "the coordinator's whole card has T6's opening");
    assert.ok(whole.includes("Options offered (none is open; the question is decided): a. CSV (plain); b. JSON (nested). Taken: a"), "the coordinator sees the options and the recorded choice");
    assert.deepEqual(last.plan, { id: "al_1", title: "Export settings" }, "the row's mark names the plan");
    assert.equal(readFileSync(oldFile, "utf8"), JSON.stringify({ version: 1, on: false }), "the old file is untouched");
  } finally {
    rmSync(oldFile, { force: true });
  }
});

test("worker card: a plan the chat names by id in a prompt or objective attaches as reference only, on the discovery question before a start", async () => {
  const p = fakePi([]);
  await p.start();
  await p.mode("align on");
  const align = p.tools.get("align")!;
  await align.execute("c", { ops: [{ op: "create", title: "Earlier plan", summary: "Decided but not being built.", questions: [{ topic: "Format", ask: "Which?", recommendation: { choice: "CSV", why: "plain" } }] }] }, undefined, undefined, p.ctx);
  await align.execute("c", { ops: [{ op: "decide", q: "q1", decision: "CSV" }] }, undefined, undefined, p.ctx);
  assert.equal((p.workerEvents.at(-1) as { card?: string }).card, undefined, "a confirmed plan attaches nothing automatically");
  p.emit("mode:worker-discover", { version: 1, named: ["al_1"] });
  const last = p.workerEvents.at(-1) as { card?: string; coordinatorCard?: string };
  assert.ok(last.card?.startsWith("# A plan the chat named, for reference only: not a build instruction\n\nThe chat named this plan for your work."), last.card);
  assert.ok(last.card?.includes('- q1 Format: CSV'));
  assert.ok(last.coordinatorCard?.startsWith("# A plan the chat named, for reference only: not a build instruction"), "the coordinator's whole card carries the reference too");
  assert.ok(last.coordinatorCard?.includes("Status: confirmed"));
  p.askWorkerModes();
  assert.equal((p.workerEvents.at(-1) as { card?: string }).card, undefined, "a start that names no plan carries none of the earlier reference");
});

test("worker card: an align call republishes the card for the next worker, and a chat with no plan publishes none", async () => {
  const p = fakePi([]);
  await p.start();
  await p.mode("align on");
  assert.deepEqual(p.workerEvents.at(-1), { version: 1, minorModes: [] }, "no plan: the event is today's bytes");
  await agreedPlan(p);
  const align = p.tools.get("align")!;
  await align.execute("c", { ops: [{ op: "edit_doc", title: "Export settings" }] }, undefined, undefined, p.ctx);
  const last = p.workerEvents.at(-1) as { card?: string; plan?: { id: string } };
  assert.ok(last.card?.includes('## al_1 "Export settings"'), "the next event carries the updated plan");
  assert.deepEqual(last.plan, { id: "al_1", title: "Export settings" });
});

test("worker card: with spec on, the mode text and the plan are both there (the worker joins them); a restored chat publishes the card at session start", async () => {
  {
    const entries: Entry[] = [];
    const a = fakePi(entries);
    await a.start();
    await a.mode("align on");
    await a.mode("spec on");
    await agreedPlan(a);
    const last = a.workerEvents.at(-1) as { minorModes: string[]; prompt?: string; card?: string };
    assert.deepEqual(last.minorModes, ["spec"], "spec still reaches workers, as today");
    assert.ok(last.prompt?.length, "the spec block, as today");
    assert.ok(last.card?.startsWith("# The plan this chat is implementing"), "and the plan beside it");

  }
});

test("worker card: a chat opened on a branch that already holds an implementing alignment publishes the card at session start, before any prompt", async () => {
  const AT = "2026-09-28T10:00:00.000Z";
  // What the chat's branch holds: the tool result that agreed and set this alignment implementing.
  const doc = {
    id: "al_1", title: "Export settings", summary: "Let the user download the settings as a file.",
    findings: [], approach: [], rejected: [], technical: [],
    questions: [{ id: "q1", topic: "Format", ask: "Which format?", recommendation: { choice: "CSV", why: "plainer" }, decision: { text: "CSV", by: "user", at: AT } }],
    phase: "implementing", next: { f: 0, a: 0, x: 0, q: 1 }, rev: 2, createdAt: AT, updatedAt: AT,
  };
  const entries: Entry[] = [{ type: "message", message: { role: "toolResult", toolName: "align", details: { v: 1, doc, changes: [], line: "q1 decided" } } }];
  {
    const p = fakePi(entries);
    await p.start("resume");
    const atStart = p.workerEvents.at(-1) as { card?: string; plan?: { id: string } };
    assert.ok(atStart.card?.includes('## al_1 "Export settings"'), `restored at session start: ${atStart.card}`);
    assert.deepEqual(atStart.plan, { id: "al_1", title: "Export settings" }, "and its mark");
  }
});

test("worker card: a worker's own engine publishes no card, whatever its branch holds", async () => {
  {
    const entries: Entry[] = [];
    const parent = fakePi(entries);
    await parent.start();
    await parent.mode("align on");
    await agreedPlan(parent);
    const worker = fakePi(entries, { worker: true });
    await worker.start("resume");
    const last = worker.workerEvents.at(-1) as { card?: string; plan?: unknown };
    assert.equal(last.card, undefined, "a worker hands nothing on");
    assert.equal(last.plan, undefined);
  }
});

// ── A worker on its worktree's own agent dir: its agreed list changed midway ────────────────────

test("agreed list: a worker's tool result says what changed, once; a nested call and a chat never do", async () => {
  const { C, LIST, put, tree } = await import("../../pi-config/extensions/subagents/tests/agreed-tree.ts");
  const { startHandout } = await import("../../pi-config/extensions/subagents/agreed-handout.ts");
  const { AGREED_STATE_ENV, writeAgreedState } = await import("../../pi-config/extensions/mode/agreed-watch.ts");
  const t = tree({ "feature-x": { list: LIST, claims: { "a/b.md": C } } });
  const file = join(t.root, "state/w.json");
  const before = process.env[AGREED_STATE_ENV];
  try {
    process.env[AGREED_STATE_ENV] = file;
    writeAgreedState(file, startHandout({ roots: [t.root], worker: { name: "b", writes: true }, brief: "§a.b/c" }).state);
    await inSova(async () => {
      const open = async (worker: boolean) => {
        const p = fakePi([], { cwd: t.root, worker, flags: worker ? { minor: "spec" } : {} });
        await p.start();
        if (!worker) await p.mode("spec on");
        return p;
      };
      const read = (p: Awaited<ReturnType<typeof open>>, more: object = {}) => p.fire("tool_result", { toolCallId: "1", toolName: "read", input: { path: "x" }, content: [], ...more });
      const [w, chat] = [await open(true), await open(false)];
      assert.equal(await read(w), undefined, "nothing changed: the result as it was");
      put(join(t.dirOf("feature-x"), "agreed.md"), `${LIST}- A3. You said (ab0114b6): "round"\n`);
      assert.equal(await read(chat), undefined, "a chat keeps the list itself");
      assert.equal(await read(w, { parentToolCallId: "0" }), undefined, "a call inside another: its result is never read");
      assert.match(JSON.stringify(await read(w)), /A3\./);
      assert.equal(await read(w), undefined, "once");
      await w.compact();
      assert.match(JSON.stringify(await read(w)), /Words of c/);
    });
  } finally {
    if (before === undefined) delete process.env[AGREED_STATE_ENV];
    else process.env[AGREED_STATE_ENV] = before;
  }
});

test("q9: spec_review is a spec-mode tool: absent with spec off, added on spec on, removed on spec off, restored on reopen", async () => {
  await inSova(async () => {
    const entries: Entry[] = [];
    const p = fakePi(entries);
    await p.start();
    assert.ok(!p.activeTools().includes("spec_review"), "spec off: not listed at all");
    await p.mode("spec on");
    assert.ok(p.activeTools().includes("spec_review"), "spec on: listed");
    await p.mode("spec off");
    assert.ok(!p.activeTools().includes("spec_review"), "spec off again: removed");
    await p.mode("spec on");
    const reopened = fakePi(entries);
    await reopened.start("resume");
    assert.ok(reopened.activeTools().includes("spec_review"), "reopened with spec on: listed");
    const off = fakePi([{ type: "custom", customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: [] } } }]);
    await off.start("resume");
    assert.ok(!off.activeTools().includes("spec_review"), "reopened with spec off: absent");
  });
});

// ── End review changed later: a running chat with spec on is told once, at its next turn ─────────────

/** One case: the setting starts on. `spec`: a chat with spec on from the start, else turned on after a first turn. */
function endReviewCase(name: string, spec: "from the start" | "later" | "off", body: (t: { p: ReturnType<typeof fakePi>; entries: Entry[]; set: (on: boolean) => void; said: (p: ReturnType<typeof fakePi>) => string[]; reopen: () => Promise<ReturnType<typeof fakePi>>; wake: (p: ReturnType<typeof fakePi>) => Promise<void> }) => Promise<void>) {
  test(`End review changed later: ${name}`, async () => {
    const file = join(agentDir, "end-review.json");
    const set = (on: boolean) => writeFileSync(file, JSON.stringify({ version: 1, on }));
    // What each note that names the change says; a note that brings spec's whole block isn't one.
    const said = (p: ReturnType<typeof fakePi>) => p.sent.map((m) => m.content).filter((text) => text.includes("End review is now"));
    try {
      set(true);
      const entries: Entry[] = [{ type: "custom", customType: "mode", data: { active: { version: 1, mode: "normal", strict: false, minorModes: spec === "from the start" ? ["spec"] : [] } } }];
      const open = async () => {
        const p = fakePi(entries);
        await p.start("resume");
        return p;
      };
      await inSova(async () => {
        const p = await open();
        await p.prompt();
        if (spec === "later") {
          await p.mode("spec on");
          await p.prompt();
          assert.ok(p.sent.at(-1)!.content.includes(SPEC_AGREED_PARAGRAPH), "its block came with the on paragraph");
        }
        // The queue's wake (agent.continue()): no before_agent_start, and pi never settles it.
        const wake = async (q: ReturnType<typeof fakePi>) => {
          await q.fire("agent_start");
          await q.fire("agent_end");
        };
        await body({ p, entries, set, said, reopen: open, wake });
      });
    } finally {
      rmSync(file, { force: true });
    }
  });
}
const saysOff = (text: string | undefined) => assert.ok(text?.includes(SPEC_AGREED_PARAGRAPH_OFF) && !text.includes(SPEC_AGREED_PARAGRAPH), String(text));
const saysOn = (text: string | undefined) => assert.ok(text?.includes(SPEC_AGREED_PARAGRAPH) && !text.includes(SPEC_AGREED_PARAGRAPH_OFF), String(text));

endReviewCase("turned off, spec turned on later: told once, and the prompt stays as it was", "later", async ({ p, set, said }) => {
  const section = await p.prompt();
  assert.equal(said(p).length, 0, "nothing changed, nothing said");
  set(false);
  assert.equal(await p.prompt(), section);
  assert.equal(said(p).length, 1);
  saysOff(said(p)[0]);
  assert.match(said(p)[0]!, /^End review is now off\. .*instead of/);
  assert.equal(await p.prompt(), section);
  assert.equal(said(p).length, 1, "once");
});

endReviewCase("turned off and on again over two turns: told each time", "later", async ({ p, set, said }) => {
  set(false);
  await p.prompt();
  set(true);
  await p.prompt();
  assert.equal(said(p).length, 2);
  saysOn(said(p)[1]);
});

endReviewCase("switched and switched back between two turns: nothing to say", "later", async ({ p, set, said }) => {
  set(false);
  set(true);
  await p.prompt();
  assert.equal(said(p).length, 0);
});

endReviewCase("changed while the chat was closed, spec turned on later: told once on reopening", "later", async ({ set, said, reopen }) => {
  set(false);
  const again = await reopen();
  await again.prompt();
  assert.equal(said(again).length, 1);
  saysOff(said(again)[0]);
  const third = await reopen();
  await third.prompt();
  assert.equal(said(third).length, 0, "it heard already");
});

endReviewCase("a turn the queue starts is told, and so is the next one it starts", "later", async ({ p, set, said, wake }) => {
  set(false);
  await wake(p);
  assert.equal(said(p).length, 1);
  saysOff(said(p)[0]);
  set(true);
  await wake(p);
  assert.equal(said(p).length, 2);
  saysOn(said(p)[1]);
});

endReviewCase("a turn a worker's report starts is told", "later", async ({ p, set, said }) => {
  set(false);
  await p.fire("before_agent_start", { messageType: "custom", message: { customType: "worker-report" }, systemPrompt: "base" });
  await p.fire("agent_start");
  await p.fire("agent_settled");
  assert.equal(said(p).length, 1);
  saysOff(said(p)[0]);
});

endReviewCase("changed while spec was off: said when spec is turned back on, whose note only points at its old block", "later", async ({ p, set, said }) => {
  await p.mode("spec off");
  await p.prompt();
  set(false);
  await p.prompt();
  assert.equal(said(p).length, 0, "spec off: nothing about it");
  await p.mode("spec on");
  await p.prompt();
  assert.equal(said(p).length, 1);
  saysOff(said(p)[0]);
});

endReviewCase("changed before spec was first turned on: its block has the setting as it is", "off", async ({ p, set, said }) => {
  set(false);
  await p.mode("spec on");
  await p.prompt();
  saysOff(p.sent.at(-1)!.content);
  assert.equal(said(p).length, 0);
});

endReviewCase("a compaction: the rebuilt prompt has it, and no note says it too", "later", async ({ p, set, said }) => {
  set(false);
  await p.compact();
  saysOff(await p.prompt());
  assert.equal(said(p).length, 0);
});

endReviewCase("a chat saved before the value was kept is told it once", "later", async ({ entries, said, reopen }) => {
  for (const e of entries) if (e.customType === MODE_NOTE_TYPE) delete (e.details as { endReview?: boolean }).endReview;
  const p = await reopen();
  await p.prompt();
  await p.prompt();
  assert.equal(said(p).length, 1);
  saysOn(said(p)[0]);
});

endReviewCase("spec on from the start: its prompt follows, and it is told once", "from the start", async ({ p, set, said }) => {
  saysOn(await p.prompt());
  assert.equal(said(p).length, 0);
  set(false);
  saysOff(await p.prompt());
  assert.equal(said(p).length, 1);
  saysOff(said(p)[0]);
});

endReviewCase("spec on from the start, turned off while the chat was closed: a first turn the queue starts is told", "from the start", async ({ set, said, reopen, wake }) => {
  set(false);
  const again = await reopen();
  await wake(again); // Its first request goes out on the prompt the transcript recorded, so only a note can say it.
  assert.equal(said(again).length, 1);
  saysOff(said(again)[0]);
  const third = await reopen();
  await wake(third);
  assert.equal(said(third).length, 0, "it heard already");
});

endReviewCase("spec on from the start with End review off, turned on while the chat was closed: the same", "from the start", async ({ p, set, said, reopen, wake }) => {
  set(false);
  await p.compact(); // The prompt is built anew, with the setting off.
  saysOff(await p.prompt());
  set(true);
  const again = await reopen();
  await wake(again);
  assert.equal(said(again).length, 1);
  saysOn(said(again)[0]);
});

endReviewCase("spec on from the start with End review off, by a Sova that kept no word of it, turned on while the chat was closed: told once", "from the start", async ({ p, entries, set, said, reopen, wake }) => {
  set(false);
  await p.compact();
  saysOff(await p.prompt());
  for (const e of entries) if (e.customType === "mode-head") delete (e.data as { endReview?: boolean }).endReview;
  set(true);
  const again = await reopen();
  await wake(again); // The queue's turn: its first request has the old prompt, so the note stands in it.
  assert.equal(said(again).length, 1);
  saysOn(said(again)[0]);
  await wake(again);
  saysOn(await again.prompt());
  assert.equal(said(again).length, 1, "once");
  const third = await reopen();
  await third.prompt();
  assert.equal(said(third).length, 0, "it heard already");
});

endReviewCase("spec on from the start, reopened with nothing changed: nothing said", "from the start", async ({ said, reopen }) => {
  const again = await reopen();
  await again.prompt();
  assert.equal(said(again).length, 0);
});

endReviewCase("a turn under way keeps the setting it began with", "from the start", async ({ p, set }) => {
  await p.fire("before_agent_start", { prompt: "go", systemPrompt: "base" });
  await p.fire("agent_start");
  set(false);
  saysOn(p.engine.modeBlock());
  await p.fire("agent_settled");
  saysOff(p.engine.modeBlock());
});

test("End review changed later: a worker never had the paragraph and is told nothing", async () => {
  const file = join(agentDir, "end-review.json");
  try {
    const worker = fakePi([], { worker: true, flags: { minor: "spec" } });
    await worker.start();
    await worker.prompt();
    writeFileSync(file, JSON.stringify({ version: 1, on: false }));
    await worker.prompt();
    assert.equal(worker.sent.length, 0);
  } finally {
    rmSync(file, { force: true });
  }
});

test("al_4 End review off: the spec paragraph and the agreed-list hand-over tell the chat not to run the end check or show a differences card; on is the default", async () => {
  const file = join(agentDir, "end-review.json");
  try {
    rmSync(file, { force: true });
    await inSova(async () => {
      const on = fakePi([]);
      await on.start();
      await on.mode("spec on");
      const onText = (await on.prompt()) ?? "";
      assert.ok(onText.includes(SPEC_AGREED_PARAGRAPH), "default on: the on paragraph");
      assert.ok(!onText.includes(SPEC_AGREED_PARAGRAPH_OFF), "default on: never the off one");

      writeFileSync(file, JSON.stringify({ version: 1, on: false }));
      const off = fakePi([]);
      await off.start();
      await off.mode("align on");
      await off.mode("spec on");
      const offText = (await off.prompt()) ?? "";
      assert.ok(offText.includes(SPEC_AGREED_PARAGRAPH_OFF), "off: the off paragraph");
      assert.ok(!offText.includes(SPEC_AGREED_PARAGRAPH), "off: never told to run the end check and card");
      assert.match(offText, /do not run an end check or show a differences card; compare affected promises with the code through `spec_review` instead/);
      const align = off.tools.get("align")!;
      const run = (ops: unknown[]) => align.execute("c", { ops }, undefined, undefined, off.ctx).then((r) => r.content[0]!.text);
      await run([{ op: "create", title: "Export", summary: "Add CSV export.", questions: [{ topic: "Format", ask: "Which?", spec: "§files/export", recommendation: { choice: "CSV", why: "plain" } }] }]);
      const handover = await run([{ op: "decide", q: "q1", decision: "CSV", basis: "stated" }, { op: "status", to: "implementing" }]);
      assert.match(handover, /End review is off on this computer: do not run the end check and do not show a differences card; compare affected promises with the code through `spec_review` instead\. The agreed list \(including A small change is one line\), first wording, worker hand-out and worker reports still run\./);
      assert.match(handover, /Agreed list procedure \(once; also at [^)]*AGREED\.md\):/, "the agreed list procedure still runs");

      // The list, its first wording, and the worker hand-out are untouched by the switch: a draft with a list still hands
      // its lines and changed promise to a worker, and its report file is still made beside the draft.
      const { C, LIST, put, tree } = await import("../../pi-config/extensions/subagents/tests/agreed-tree.ts");
      const { startHandout } = await import("../../pi-config/extensions/subagents/agreed-handout.ts");
      const t = tree({ "feature-off": { list: LIST, claims: { "a/b.md": C } } });
      put(join(t.dirOf("feature-off"), "first-wording/claims/a/b.md"), C);
      const hand = startHandout({ roots: [t.root], worker: { name: "b", writes: true }, brief: "§a.b/c" });
      assert.match(hand.standing, /What the user decided, word for word/);
      assert.match(hand.standing, /A1\. You said \(ab0114b6\)/);
      assert.match(hand.brief ?? "", /Words of c/);
      assert.ok(existsSync(t.reportsOf("feature-off")), "the worker's report is still kept beside the draft");
      assert.ok(existsSync(join(t.dirOf("feature-off"), "first-wording/claims/a/b.md")), "the first wording stays untouched");

      rmSync(file, { force: true });
      const back = fakePi([]);
      await back.start();
      await back.mode("spec on");
      const backText = (await back.prompt()) ?? "";
      assert.ok(backText.includes(SPEC_AGREED_PARAGRAPH), "a missing file reads as on again");
      assert.ok(!backText.includes(SPEC_AGREED_PARAGRAPH_OFF));
    });
  } finally {
    rmSync(file, { force: true });
  }
});
