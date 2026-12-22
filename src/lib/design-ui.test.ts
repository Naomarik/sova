import { test } from "node:test";
import assert from "node:assert/strict";
import type { TranscriptItem } from "../../shared/protocol";
import type { DesignRecord, DesignSetup } from "../../shared/design";
import { waitingSentence } from "../../shared/provider-limits";
import type { LiveTool } from "./live";
import { designCardTargets, designFold, liveDesignCalls, newestDesignRows, normalizeDesignCard } from "./design-rows";
import { designEffortWord, designModelName, effortAllMissing, effortForAll, effortLabel, leftOutLine, leftOutSentence, modelsSummary, setEffort, setEffortAll } from "./design-ui";
import { batchLine, briefTitle, lookbookTitle, canShuffle, designSections, pairsLine, setCombine, shufflePairs, tickedLine, toggleLayout, searchModels, sectionSummary, designFixLine, designCanOpen, designHoldEnds, designIsBusy, designMeta, designOpenFollowsLive, designNoteLine, designUnchangedLine, designStatusWord, designQueuedLine, designReadsQueued, designWait, designWaitLine, designCanStop, designCanStartAgain, designsShown, designsRemoved, moveCoordinator, parentsLine, setupBlocked, setupCount, setupSummary, statusCounts, toggleDirection, toggleGroup, toggleModel } from "./design-ui";

const m = (ref: string, design = true, coordinator = false) => ({ ref, name: ref, design, coordinator, vision: true, route: "tool" as const });
const setup = (over: Partial<DesignSetup> = {}): DesignSetup => ({
  brief: "Landing page",
  models: [m("claude-code/opus", false, true), m("claude-code/sonnet"), m("ollama-cloud/glm")],
  directions: [
    { name: "Minimalist", on: true },
    { name: "Heritage", on: true },
    { name: "Immersive", on: false },
  ],
  ...over,
});

test("exactly one model holds the coordinator mark, wherever it moves", () => {
  const moved = moveCoordinator(setup(), "ollama-cloud/glm");
  assert.deepEqual(moved.models.filter((x) => x.coordinator).map((x) => x.ref), ["ollama-cloud/glm"]);
  const again = moveCoordinator(moved, "ollama-cloud/glm");
  assert.deepEqual(again.models.filter((x) => x.coordinator).map((x) => x.ref), ["ollama-cloud/glm"], "pressing the holder keeps it");
});

test("the coordinator mark and designing are separate", () => {
  const s = setup();
  assert.equal(s.models[0]!.design, false);
  assert.equal(s.models[0]!.coordinator, true);
  assert.equal(setupCount(s).models, 2, "a coordinator that doesn't design isn't counted");
  assert.equal(moveCoordinator(s, "claude-code/sonnet").models[1]!.design, true, "moving the mark leaves designing alone");
});

test("a section's All covers its models and only them", () => {
  const off = toggleGroup(setup(), "claude", false);
  assert.deepEqual(off.models.map((x) => x.design), [false, false, true]);
  const on = toggleGroup(off, "claude", true);
  assert.deepEqual(on.models.map((x) => x.design), [true, true, true]);
  const g = designSections(toggleModel(setup(), "claude-code/opus", false).models).find((x) => x.id === "claude")!;
  assert.deepEqual([g.count, g.on], [2, 1], "half ticked");
});

test("local Ollama and Ollama Cloud are two sections: All on one never ticks the other", () => {
  const s = setup({ models: [m("ollama-cloud/glm-5.3", false), m("ollama/gemma3:270m", false), m("ollama/qwen2.5:0.5b", false)] });
  const ticked = toggleGroup(s, "ollama-cloud", true);
  assert.deepEqual(ticked.models.filter((x) => x.design).map((x) => x.ref), ["ollama-cloud/glm-5.3"]);
  assert.deepEqual(designSections(ticked.models).map((x) => [x.name, x.on, x.count]), [["Ollama Cloud", 1, 1], ["Ollama on this computer", 0, 2]]);
});

test("a closed section names its designing models on one line, or none", () => {
  assert.equal(sectionSummary([]), "None designing");
  assert.equal(sectionSummary(["glm-5.3", "glm-5.2"]), "glm-5.3, glm-5.2");
  assert.equal(sectionSummary(["a", "b", "c", "d", "e", "f", "g"]), "a, b, c, +4");
});

const L = ["off", "low", "medium", "high", "xhigh"];
/** A row named by its id's last part, as the picker names a model ("opus"). */
const n = (ref: string, design = true, coordinator = false) => ({ ...m(ref, design, coordinator), name: ref.split("/")[1]! });
test("an effort is named in a summary only where it isn't Low, by its menu's word", () => {
  const s = setup({ models: [n("claude-code/opus"), { ...n("claude-code/sonnet"), efforts: L, effort: "xhigh" }, { ...n("claude-code/haiku"), efforts: L }, { ...n("claude-code/fable", false), efforts: L, effort: "high" }] });
  // opus: no levels offered (no menu): its name alone; haiku: Low by default; fable doesn't design.
  // In the picker's order (unranked ids go alphabetically here).
  // Claude models read by their catalog names, whatever alias the card holds.
  assert.equal(designSections(s.models).find((x) => x.id === "claude")!.summary, "Haiku 4.5, Opus 5.6, Sonnet 5.5 · Extra High");
  assert.deepEqual(["off", "low", "medium", "high", "xhigh", "max"].map(effortLabel), ["Off", "Low", "Medium", "High", "Extra High", "Max"]);
});

test("the closed Models row names every designer with its effort, the Creative Director and the count", () => {
  const s = setup({ models: [{ ...n("claude-code/opus", false, true), efforts: L }, { ...n("claude-code/sonnet"), efforts: L, effort: "high" }, { ...n("ollama-cloud/glm"), efforts: L }, n("zai/glm-5.3")] });
  // In the picker's order (Z.ai's section before Ollama Cloud's); glm-5.3 offers no levels, so it has no effort to name.
  assert.deepEqual(modelsSummary(s), { designers: "Sonnet 5.5 High · glm-5.3 · glm Low", designerList: ["Sonnet 5.5 High", "glm-5.3", "glm Low"], coordinator: "Creative Director: Opus 5.6", count: "3 models" });
  assert.deepEqual(modelsSummary(setup({ models: [n("claude-code/opus", false, true)] })), { designers: "None designing", designerList: [], coordinator: "Creative Director: Opus 5.6", count: "0 models" });
  assert.equal(modelsSummary(setup({ models: [m("claude-code/opus", true)] })).count, "1 model");
});

test("a Claude model reads by its catalog name on the card, any other by the name the card holds", () => {
  const card = setup({ models: [{ ...m("claude-code-cli/claude-opus-5-5", true, true), name: "claude-opus-5-5", efforts: L, effort: "high" }, { ...m("ollama-cloud/deepseek-v4.1-flash"), name: "deepseek-v4.1-flash" }] });
  assert.deepEqual(card.models.map(designModelName), ["Opus 5.5", "deepseek-v4.1-flash"]);
  assert.deepEqual(modelsSummary(card), { designers: "Opus 5.5 High · deepseek-v4.1-flash", designerList: ["Opus 5.5 High", "deepseek-v4.1-flash"], coordinator: "Creative Director: Opus 5.5", count: "2 models" });
  assert.equal(designSections(card.models).find((x) => x.id === "claude")!.summary, "Opus 5.5 · High");
  // Found by either: the name shown or the id it stands for.
  assert.deepEqual(searchModels(card.models, "opus 5.5").map((x) => x.ref), ["claude-code-cli/claude-opus-5-5"]);
  assert.deepEqual(searchModels(card.models, "claude-opus").map((x) => x.ref), ["claude-code-cli/claude-opus-5-5"]);
});

test("a card that picks effort names every designer's level, Low included, and one not picked yet as such", () => {
  const rows = [{ ...n("claude-code/opus", false, true), efforts: L }, { ...n("claude-code/sonnet"), efforts: L, effort: "low" }, { ...n("ollama-cloud/glm"), efforts: L }, n("zai/glm-5.3")];
  const picked = setup({ pickEffort: true, models: rows });
  assert.deepEqual(modelsSummary(picked).designerList, ["Sonnet 5.5 Low", "glm-5.3", "glm (no effort)"]);
  assert.equal(designSections(picked.models, [], picked).find((x) => x.id === "claude")!.summary, "Sonnet 5.5 · Low");
  assert.equal(designSections(picked.models, [], picked).find((x) => x.id === "ollama-cloud")!.summary, "glm · no effort");
  // The same rows on an older card (no marker): absent reads as Low, and Low goes unnamed in a provider's row.
  const older = setup({ models: rows });
  assert.deepEqual(modelsSummary(older).designerList, ["Sonnet 5.5 Low", "glm-5.3", "glm Low"]);
  assert.equal(designSections(older.models, [], older).find((x) => x.id === "ollama-cloud")!.summary, "glm");
});

test("Start Creative Director waits for every designer's effort on a card that picks it, and only there", () => {
  const rows = [{ ...m("claude-code/opus", true, true), efforts: L }, { ...m("claude-code/sonnet"), efforts: L }, m("zai/glm-5.3")];
  assert.equal(setupBlocked(setup({ pickEffort: true, models: rows })), "Pick an effort for 2 models.");
  assert.equal(setupBlocked(setup({ pickEffort: true, models: setEffort(setup({ models: rows }), "claude-code/opus", "high").models })), "Pick an effort for Sonnet 5.5.");
  assert.equal(setupBlocked(setup({ models: rows })), null, "an older card's absent effort is Low");
  // The other reasons come first: an effort is the last thing Start waits for.
  assert.equal(setupBlocked(setup({ pickEffort: true, models: rows, directions: [] })), "Pick at least 1 style.");
});

test("Effort for All sets each designer that takes the level, and says who doesn't", () => {
  const rows = [{ ...m("claude-code/opus", false, true), efforts: L }, { ...m("claude-code/sonnet"), efforts: ["low", "high", "max"] }, { ...m("ollama-cloud/glm"), efforts: ["off", "high", "low"], effort: "high" }, m("zai/glm-5.3")];
  const s = setup({ pickEffort: true, models: rows });
  const menu = effortForAll(s);
  assert.equal(menu.designers, 2, "only designers with efforts; a non-designer and a model with none don't count");
  assert.deepEqual(menu.levels.map((l) => [l.level, l.missing]), [["off", ["Sonnet 5.5"]], ["low", []], ["high", []], ["max", ["ollama-cloud/glm"]]], "lowest first");
  assert.equal(menu.shared, null, "one not picked");
  const high = setEffortAll(s, "high");
  assert.deepEqual(high.models.map((x) => x.effort), [undefined, "high", "high", undefined], "a non-designer keeps its own");
  assert.equal(effortForAll(high).shared, "high");
  assert.deepEqual(setEffortAll(high, "max").models.map((x) => x.effort), [undefined, "max", "high", undefined], "one that doesn't take it keeps what it had");
  assert.equal(effortAllMissing([]), "");
  assert.equal(effortAllMissing(["glm"]), "glm doesn't take it.");
  assert.equal(effortAllMissing(["glm", "Sonnet 5.5"]), "glm and Sonnet 5.5 don't take it.");
  assert.equal(effortAllMissing(["glm", "a", "b"]), "glm and 2 more don't take it.");
});

test("a design's tile names the effort it started with; an older one's absent effort is Low only where its model has a Low", () => {
  const run = { id: "r1", setup: setup({ models: [{ ...m("claude-code/opus"), efforts: L }, m("zai/glm-5.3")] }) };
  const view = { runs: [run] } as unknown as Parameters<typeof designEffortWord>[1];
  const d = (over: Partial<DesignRecord>) => ({ runId: "r1", model: "claude-code/opus", ...over }) as DesignRecord;
  assert.equal(designEffortWord(d({ effort: "xhigh" }), view), "Extra High");
  assert.equal(designEffortWord(d({ effort: null }), view), null, "the model's own");
  assert.equal(designEffortWord(d({}), view), "Low");
  assert.equal(designEffortWord(d({ model: "zai/glm-5.3" }), view), null, "no effort to pick, so none to name");
  assert.equal(designMeta({ ...d({ effort: "high" }), modelName: "Opus", status: "queued", versions: [] } as DesignRecord, undefined, "High"), "Opus 5.6 · High");
});

test("setting one model's effort changes that row only", () => {
  const s = setup({ models: [{ ...m("claude-code/opus"), efforts: L }, { ...m("claude-code/sonnet"), efforts: L }] });
  assert.deepEqual(setEffort(s, "claude-code/sonnet", "high").models.map((x) => x.effort), [undefined, "high"]);
});

test("a section the user hid is left out of the picker's sections, whatever is ticked in it", () => {
  const s = setup();
  assert.deepEqual(designSections(s.models, ["claude"]).map((x) => x.id), ["ollama-cloud"]);
  assert.deepEqual(designSections(s.models, []).map((x) => x.id), ["claude", "ollama-cloud"]);
});

test("the quiet line names each provider left off and why, the models asked for from it, then the hidden count", () => {
  const ollama = { section: "ollama", name: "Ollama on this computer" };
  assert.equal(leftOutSentence({ ...ollama, why: "not-running" }), "Ollama on this computer isn't running, so it isn't listed.");
  assert.equal(leftOutSentence({ section: "gpt", name: "OpenAI", why: "signed-out" }), "OpenAI's sign-in has expired, so it isn't listed.");
  assert.equal(leftOutSentence({ section: "zai", name: "Z.ai", why: "bad-key", models: ["glm-5.3"] }), "Z.ai refused its key, so glm-5.3 isn't listed.");
  assert.equal(leftOutSentence({ section: "deepseek", name: "DeepSeek", why: "no-key", models: ["a", "b"] }), "DeepSeek has no key, so a and b aren't listed.");
  assert.equal(leftOutSentence({ ...ollama, why: "not-downloaded", models: ["qwen3"] }), "qwen3 isn't downloaded in Ollama on this computer, so it isn't listed.");
  assert.deepEqual(leftOutLine({}), { text: "", hidden: "" });
  assert.deepEqual(leftOutLine({ leftOut: [{ ...ollama, why: "not-running" }], hiddenSections: ["gpt", "zai"], hiddenAsked: ["gpt-5.5"] }), {
    text: "Ollama on this computer isn't running, so it isn't listed. gpt-5.5 is in a provider you hid.",
    hidden: "2 hidden",
  });
});

test("the picker's order stays put while models are ticked", () => {
  const models = [m("zai/glm-4.7", false), m("zai/glm-5.3", false), m("claude-code-cli/claude-haiku-4-5", false), m("zai/glm-5.2", false)];
  const order = (ms: readonly DesignSetup["models"][number][]) => designSections(ms).flatMap((x) => x.refs);
  const before = order(models);
  let s = setup({ models });
  for (const ref of ["zai/glm-4.7", "claude-code-cli/claude-haiku-4-5", "zai/glm-5.2"]) {
    s = toggleModel(s, ref, true);
    assert.deepEqual(order(s.models), before, `ticking ${ref} moves no row`);
  }
  s = moveCoordinator(toggleGroup(s, "zai", false), "zai/glm-4.7");
  assert.deepEqual(order(s.models), before, "All and the coordinator move no row either");
});

test("search finds every word in a model's name or provider, in the picker's order", () => {
  const models = [m("zai/glm-5.2"), m("ollama-cloud/glm-5.3"), m("zai/glm-5.3"), m("openai-codex/gpt-6-luna")];
  assert.deepEqual(searchModels(models, "glm 5.3").map((x) => x.ref), ["zai/glm-5.3", "ollama-cloud/glm-5.3"]);
  assert.deepEqual(searchModels(models, "cloud").map((x) => x.ref), ["ollama-cloud/glm-5.3"]);
  assert.deepEqual(searchModels(models, "  "), [], "an empty search shows the sections, not a result");
});

test("a run is models times directions, and says so", () => {
  const c = setupCount(setup());
  assert.deepEqual([c.models, c.styles, c.layouts, c.designs], [2, 2, 0, 4]);
  assert.equal(setupSummary(c), "4 designs · 2 styles · 2 models");
  assert.equal(setupSummary(setupCount(toggleDirection(toggleModel(setup(), "claude-code/sonnet", false), "Heritage", false))), "1 design · 1 style · 1 model");
});

test("Start Creative Director says why it can't go, one reason at a time", () => {
  assert.equal(setupBlocked(setup()), null);
  assert.match(setupBlocked(setup({ brief: " " }))!, /what to design/);
  assert.match(setupBlocked(toggleGroup(toggleGroup(setup(), "claude", false), "ollama-cloud", false))!, /1 model/);
  assert.match(setupBlocked(toggleDirection(toggleDirection(setup(), "Minimalist", false), "Heritage", false))!, /1 style/);
  const noMark = setup();
  assert.match(setupBlocked({ ...noMark, models: noMark.models.map((x) => ({ ...x, coordinator: false })) })!, /Creative Director/);
});

test("no size stops a launch: 30 designs and more can start", () => {
  const many = setup({ directions: Array.from({ length: 15 }, (_, i) => ({ name: `d${i}`, on: true })) });
  assert.equal(setupCount(many).designs, 30);
  assert.equal(setupBlocked(many), null);
  assert.equal(setupSummary(setupCount(many)), "30 designs · 15 styles · 2 models");
  const everyMix = setup({ directions: many.directions, layouts: Array.from({ length: 12 }, (_, i) => ({ name: `l${i}`, on: true })), combine: "every" });
  assert.equal(setupCount(everyMix).designs, 360);
  assert.equal(setupBlocked(everyMix), null);
});

const rec = (label: string, status: DesignRecord["status"], direction = "Minimalist", model = "x/y"): DesignRecord => ({ label, runId: "r", direction, model, modelName: "Opus", parents: [], status, route: "tool", versions: [], vision: true, workerState: "idle", createdAt: "", updatedAt: "" });

test("the card's status line counts what there is, and nothing there isn't", () => {
  assert.equal(statusCounts([rec("A", "ready"), rec("B", "ready"), rec("C", "writing"), rec("D", "failed")]), "2 ready · 1 writing · 1 failed");
  assert.equal(statusCounts([]), "0 designs");
  assert.equal(batchLine([rec("A", "ready", "M", "a"), rec("B", "ready", "H", "b")]), "2 designs · 2 styles · 2 models");
});

test("a removed design counts nowhere on the card, and a stopped one is counted as stopped, never failed", () => {
  const removed: DesignRecord = { ...rec("B", "ready", "Heritage", "z/w"), removed: { at: "", by: "user" } };
  const stopped: DesignRecord = { ...rec("C", "stopped"), stopped: { at: "", by: "user" } };
  const all = [rec("A", "ready"), removed, stopped, rec("D", "failed")];
  assert.equal(statusCounts(all), "1 ready · 1 stopped · 1 failed");
  assert.equal(batchLine(all), "3 designs · 1 style · 1 model", "the removed design's style and model aren't counted either");
  assert.deepEqual(designsShown(all).map((d) => d.label), ["A", "C", "D"]);
  assert.deepEqual(designsRemoved(all).map((d) => d.label), ["B"]);
  assert.equal(statusCounts([removed]), "0 designs");
  const waiting: DesignRecord = { ...rec("E", "stopped"), stopped: { at: "", by: "user", waiting: true } };
  assert.equal(statusCounts([waiting, stopped]), "1 not started · 1 stopped", "removed while queued and restored: it never started, so it isn't stopped");
  assert.equal(designStatusWord(waiting), "Not started");
});

test("Stop is offered while a design waits or writes; Start Again once it ended with no page; neither once it is set aside", () => {
  const can = (status: DesignRecord["status"], removed = false) => {
    const d: DesignRecord = { ...rec("A", status), ...(removed ? { removed: { at: "", by: "user" as const } } : {}) };
    return [designCanStop(d), designCanStartAgain(d)];
  };
  assert.deepEqual(can("queued"), [true, false]);
  assert.deepEqual(can("writing"), [true, false]);
  assert.deepEqual(can("fixing"), [true, false]);
  assert.deepEqual(can("ready"), [false, false]);
  assert.deepEqual(can("stopped"), [false, true]);
  assert.deepEqual(can("failed"), [false, true]);
  for (const s of ["queued", "writing", "fixing", "ready", "stopped", "failed"] as const) assert.deepEqual(can(s, true), [false, false], s);
  const working: DesignRecord = { ...rec("A", "ready"), versions: [{ n: 1, at: "" } as DesignRecord["versions"][number]], sessionId: "s1", workerState: "working" };
  assert.equal(designCanStop(working), true, "a finished design at work on a message can be stopped (its last version stays)");
  assert.equal(designCanStop({ ...working, sessionEnded: true }), false, "an ended session has nothing to stop");
  assert.equal(designCanStop({ ...working, workerState: "idle" }), false);
});

// ---- waiting for the provider

const OLLAMA = { provider: "ollama-cloud", inUse: 10, limit: 10, lowered: false };
const OLLAMA_LINE = "Waiting for Ollama Cloud · 10 of 10 in use";
/** The waiting feed holding one session's wait. */
const feed = (id: string | undefined) => (id === "s1" ? OLLAMA : undefined);
const waitOf = (d: DesignRecord) => designWait(d, feed);

test("until its model's first reply a design reads Starting, its session there or not, and claims no provider", () => {
  for (const d of [rec("A", "queued"), { ...rec("A", "queued"), sessionId: "s2" }, { ...rec("A", "queued"), sessionId: "s1", sessionEnded: true }]) {
    assert.equal(waitOf(d), undefined);
    assert.equal(designStatusWord(d, waitOf(d)), "Starting");
    assert.equal(designQueuedLine(d, waitOf(d)), "Waiting for its model to answer");
    assert.equal(statusCounts([d], waitOf), "1 starting");
  }
  assert.equal(designQueuedLine(rec("A", "writing")), "", "its reply has begun");
});

test("a design waiting for its provider reads Queued and names it, before its first reply and between steps alike", () => {
  const first: DesignRecord = { ...rec("A", "queued"), sessionId: "s1" };
  assert.equal(designStatusWord(first, waitOf(first)), "Queued");
  assert.equal(designQueuedLine(first, waitOf(first)), OLLAMA_LINE);
  for (const status of ["writing", "fixing"] as const)
    for (const over of [{}, { thinking: true as const }, { live: { version: 1, chars: 900 } }]) {
      const d: DesignRecord = { ...rec("A", status), sessionId: "s1", ...over };
      assert.equal(designStatusWord(d, waitOf(d)), "Queued");
      assert.equal(designWaitLine(waitOf(d)), OLLAMA_LINE);
      assert.equal(designIsBusy(d, waitOf(d)), false, "nothing pulses while it waits");
    }
});

test("a design whose turn comes goes back to what it was doing", () => {
  const d: DesignRecord = { ...rec("A", "writing"), sessionId: "s1" };
  assert.equal(designStatusWord(d, waitOf(d)), "Queued");
  const none = designWait(d, () => undefined);
  assert.equal(designStatusWord(d, none), "Writing");
  assert.equal(designWaitLine(none), "");
  assert.equal(designIsBusy(d, none), true);
  assert.equal(statusCounts([d], () => none), "1 writing");
});

test("a design that has finished, failed, stopped or been set aside shows no wait, whatever the feed still holds", () => {
  for (const status of ["ready", "failed", "stopped"] as const) {
    const d: DesignRecord = { ...rec("A", status), sessionId: "s1" };
    assert.equal(waitOf(d), undefined, status);
    assert.equal(statusCounts([d], waitOf), `1 ${status}`);
  }
  assert.equal(waitOf({ ...rec("A", "writing"), sessionId: "s1", removed: { at: "", by: "user" } }), undefined, "removed");
});

test("a finished design being changed stays Working and ready while it waits, and still says what for", () => {
  const d: DesignRecord = { ...rec("A", "ready"), sessionId: "s1", workerState: "working" };
  assert.equal(designWaitLine(waitOf(d)), OLLAMA_LINE);
  assert.equal(designReadsQueued(d, waitOf(d)), false);
  assert.equal(designStatusWord(d, waitOf(d)), "Working");
  assert.equal(designIsBusy(d, waitOf(d)), true);
  assert.equal(statusCounts([d], waitOf), "1 ready");
});

test("the summary counts each design once: starting, queued for its provider and writing apart", () => {
  const all: DesignRecord[] = [rec("A", "ready"), rec("B", "writing"), { ...rec("C", "writing"), sessionId: "s1" }, { ...rec("D", "queued"), sessionId: "s1" }, rec("E", "queued"), { ...rec("F", "queued"), sessionId: "s2" }, rec("G", "stopped")];
  assert.equal(statusCounts(all, waitOf), "1 ready · 1 writing · 2 starting · 2 queued · 1 stopped");
});

test("the waiting line gives the provider's display name, by the key its limit is kept under; chats and worker rows keep the key", () => {
  const line = (provider: string, lowered = false) => designWaitLine({ provider, inUse: 5, limit: 5, lowered });
  assert.equal(line("zai"), "Waiting for z.ai · 5 of 5 in use");
  assert.equal(line("claude-code"), "Waiting for Claude Code · 5 of 5 in use");
  assert.equal(line("openai-codex"), "Waiting for Codex · 5 of 5 in use");
  assert.equal(line("some-provider"), "Waiting for some-provider · 5 of 5 in use", "one with no name is said as it is");
  assert.equal(line("ollama-cloud", true), "Waiting for Ollama Cloud · 5 of 5 in use (lowered after a rate limit)");
  assert.equal(waitingSentence(OLLAMA), "Waiting for ollama-cloud · 10 of 10 in use");
});

test("a design's chip says what its session is doing", () => {
  const word = (over: Partial<DesignRecord>) => designStatusWord({ ...rec("A", "ready"), ...over });
  assert.equal(word({}), "Ready");
  assert.equal(word({ status: "writing" }), "Writing");
  assert.equal(word({ status: "writing", thinking: true }), "Thinking");
  assert.equal(word({ status: "writing", readingSkill: true, thinking: true }), "Reading");
  assert.equal(word({ status: "writing", readingSkill: true, live: { version: 1, chars: 10 } }), "Writing");
  assert.equal(word({ workerState: "working" }), "Working", "a refine with no page yet");
  assert.equal(word({ status: "failed" }), "Failed");
  assert.equal(word({ workerState: "working", waiting: [{ state: "undelivered", key: "j", at: "", text: "", where: "chat", by: "user" }, { state: "queued", key: "k", at: "", text: "", where: "chat", by: "user" }] }), "Queued", "a queued message says so first");
  assert.equal(designIsBusy({ ...rec("A", "ready"), workerState: "working" }), true);
  assert.equal(designIsBusy(rec("A", "ready")), false);
  assert.equal(designIsBusy(rec("A", "queued")), false);
});

test("a thinking design's chip says for how long, from its first full minute, until its page is on the tile", () => {
  const began = Date.parse("2026-12-23T12:00:00.000Z");
  const d: DesignRecord = { ...rec("A", "writing"), thinking: true, thinkingSince: new Date(began).toISOString() };
  const word = (over: Partial<DesignRecord>, after: number) => designStatusWord({ ...d, ...over }, undefined, began + after);
  assert.equal(word({}, 59_999), "Thinking");
  assert.equal(word({}, 60_000), "Thinking · 1 min");
  assert.equal(word({}, 7.9 * 60_000), "Thinking · 7 min");
  assert.equal(word({}, 75 * 60_000), "Thinking · 75 min");
  assert.equal(word({}, -5 * 60_000), "Thinking", "a clock behind the server's");
  assert.equal(word({ thinkingSince: undefined }, 7 * 60_000), "Thinking", "a record that never said when");
  const v = { n: 1, at: "", note: { layout: "", sections: "", type: "", color: "" } } as unknown as DesignRecord["versions"][number];
  assert.equal(word({ versions: [v] }, 7 * 60_000), "Thinking", "a page is on the tile");
  assert.equal(word({ live: { version: 1, chars: 3 } }, 7 * 60_000), "Thinking", "a page is being written");
  assert.equal(designStatusWord(d), "Thinking", "with no clock, the word alone");
});

test("a design being fixed says why and how many tries, and counts as work going on", () => {
  const d: DesignRecord = { ...rec("A", "fixing"), fix: { reason: "The page was cut off.", attempt: 1, of: 2 } };
  assert.equal(designStatusWord(d), "Fixing");
  assert.equal(designFixLine(d), "The page was cut off. Fixing it, try 1 of 2.");
  assert.equal(designIsBusy(d), true);
  assert.equal(designFixLine(rec("A", "writing")), "", "only while fixing");
  assert.equal(designFixLine(rec("A", "fixing")), "Fixing it.", "a server with no reason yet");
  assert.equal(statusCounts([d, rec("B", "ready")]), "1 ready · 1 fixing");
});

test("a design's line names its model, its tokens as far as known, and its cost", () => {
  const d = rec("A", "writing");
  assert.equal(designMeta(d), "Opus");
  assert.equal(designMeta(d, 36_000), "Opus · 10.0k tokens");
  assert.equal(designMeta({ ...d, usage: { input: 1, output: 11_800, cost: 0.19 } }), "Opus · 11.8k tokens · $0.19");
});

test("parents read as words", () => {
  assert.equal(parentsLine([]), "");
  assert.equal(parentsLine(["A"]), "from A");
  assert.equal(parentsLine(["A", "C"]), "from A and C");
  assert.equal(parentsLine(["A", "B", "C"]), "from A, B and C");
});

test("a card's title is the brief's first line, and short", () => {
  assert.equal(briefTitle("Landing page\nmore"), "Landing page");
  assert.equal(briefTitle(""), "New design");
  assert.ok(briefTitle("x".repeat(200)).length <= 64);
});

// ---- the card's place in the transcript

const call = (id: string, text = "lookbook"): TranscriptItem => ({ id, kind: "tool-call", text, toolCallId: `c-${id}` }) as TranscriptItem;
const result = (id: string, details: unknown, isError = false): TranscriptItem => ({ id: `r-${id}`, kind: "tool-result", toolCallId: `c-${id}`, tool: { details, output: "" }, facts: { tool: { isError } } }) as unknown as TranscriptItem;

test("one card per run: only each run's newest successful call draws it", () => {
  const items = [call("1"), result("1", { designCard: { runId: "a" } }), call("2"), result("2", { designCard: { runId: "b" } }), call("3"), result("3", { designCard: { runId: "a" } })];
  assert.deepEqual([...newestDesignRows(items)].sort(), ["2", "3"]);
  assert.equal(designFold(items).rows.size, 3);
});

test("a design call that names no run, fails, or belongs to another tool never takes the card", () => {
  const items = [call("1"), result("1", { designCard: { runId: "a" } }), call("2"), result("2", {}), call("3"), result("3", { designCard: { runId: "a" } }, true), call("4", "other"), result("4", { designCard: { runId: "a" } })];
  assert.deepEqual([...newestDesignRows(items)], ["1"]);
});

test("a run's card is found in light rows too, at its newest call; rows that name no run can't say", () => {
  const light = (id: string, designRun?: string, isError = false) => ({ id: `r-${id}`, kind: "tool-result", toolCallId: `c-${id}`, tool: designRun ? { designRun } : {}, facts: { tool: { isError } } }) as unknown as TranscriptItem;
  const items = [call("1"), light("1", "a"), call("2"), light("2", "b"), call("3"), light("3", "a"), call("4"), light("4"), call("5"), light("5", undefined, true)];
  assert.deepEqual([...designCardTargets(items)!], [["a", { rowId: "3", callId: "c-3" }], ["b", { rowId: "2", callId: "c-2" }]]);
  assert.deepEqual([...newestDesignRows(items)].sort(), ["2", "3"], "the very rows the thread draws a card on");
  assert.equal(designCardTargets([call("1"), light("1")]), null, "an older host");
  assert.deepEqual([designCardTargets([])!.size, designCardTargets([call("1"), light("1", undefined, true)])!.size, designCardTargets([call("1", "bash"), light("1")])!.size], [0, 0, 0], "no card, and nothing left unsaid");
});

test("a streaming turn's own call takes the card from the settled row", () => {
  const items = [call("1"), result("1", { designCard: { runId: "a" } })];
  assert.deepEqual([...newestDesignRows(items, new Set(["a"]))], []);
  const tools = { x: { name: "lookbook", status: "done", details: { designCard: { runId: "a" } } } } as unknown as Record<string, LiveTool>;
  assert.equal(liveDesignCalls(tools).get("a"), "x");
  const running = { x: { name: "lookbook", status: "running", details: { designCard: { runId: "a" } } } } as unknown as Record<string, LiveTool>;
  assert.equal(liveDesignCalls(running).size, 0);
});

test("details that aren't a run are no card", () => {
  assert.equal(normalizeDesignCard({}), undefined);
  assert.equal(normalizeDesignCard({ designCard: {} }), undefined);
  assert.equal(normalizeDesignCard({ designCard: { runId: 3 } }), undefined);
  assert.deepEqual(normalizeDesignCard({ designCard: { runId: "a" } }), { runId: "a" });
});

test("a request that ended with no new version says so, and why, only while the design is ready", () => {
  const d = { ...rec("A", "ready"), unchanged: { reason: "It finished without changing the page.", at: "" } };
  assert.equal(designUnchangedLine(d), "That didn't change the page: It finished without changing the page.");
  assert.equal(designUnchangedLine({ ...d, unchanged: { reason: "script 1, line 2: Unexpected token ';'", at: "" } }), "That didn't change the page: script 1, line 2: Unexpected token ';'.");
  assert.equal(designUnchangedLine(rec("A", "ready")), "", "nothing set, nothing said");
  assert.equal(designUnchangedLine({ ...d, status: "writing" }), "", "a new request in hand");
  assert.equal(designNoteLine({ ...d, status: "fixing", fix: { reason: "The page was cut off.", attempt: 1, of: 2 } }), "The page was cut off. Fixing it, try 1 of 2.");
});

test("a page being written shows its cost as an estimate, and a model with no price shows none", () => {
  const d = { ...rec("A", "writing"), modelName: "Opus" };
  assert.equal(designMeta({ ...d, live: { version: 1, chars: 3600, estimateUsd: 0.023 } }), "Opus · about $0.02");
  assert.equal(designMeta({ ...d, live: { version: 1, chars: 3600, estimateUsd: 0.001 } }), "Opus · under $0.01");
  assert.equal(designMeta({ ...d, live: { version: 1, chars: 3600 } }), "Opus");
  assert.equal(designMeta({ ...d, status: "ready", usage: { input: 1, output: 1000, cost: 0 } }), "Opus · 1.0k tokens");
});

test("a design opens once it has a page or one is being written, never while it only waits", () => {
  const v1 = { n: 1, at: "", chars: 1 } as DesignRecord["versions"][number];
  assert.equal(designCanOpen(rec("A", "queued")), false);
  assert.equal(designCanOpen(rec("A", "failed")), false);
  assert.equal(designCanOpen(rec("A", "writing")), true, "its first page, watched full size");
  assert.equal(designCanOpen(rec("A", "fixing")), true);
  assert.equal(designCanOpen({ ...rec("A", "ready"), versions: [v1] }), true);
});

test("the open view follows the page being written unless a version was picked by hand", () => {
  const writing = { ...rec("A", "writing"), live: { version: 2, chars: 10 } };
  assert.equal(designOpenFollowsLive(writing, null), true);
  assert.equal(designOpenFollowsLive(writing, 1), false, "an older version picked stays on show");
  assert.equal(designOpenFollowsLive(rec("A", "ready"), null), false);
});

test("a held page being written gives way at once when no new version came of it, else only once the new one draws", () => {
  const v = (n: number) => ({ n, at: "", chars: 1 }) as DesignRecord["versions"][number];
  assert.equal(designHoldEnds({ ...rec("A", "ready"), versions: [v(1)] }, 1), true, "a Refine that changed nothing");
  assert.equal(designHoldEnds({ ...rec("A", "ready"), versions: [v(1), v(2)] }, 1), false, "v2 came: wait for it to draw");
  assert.equal(designHoldEnds({ ...rec("A", "writing"), versions: [v(1)] }, 1), false, "still writing");
  assert.equal(designHoldEnds(rec("A", "failed"), 0), true, "a first page that failed");
});

// ---- Style and Layout ------------------------------------------------------------------------------

const lay = (names: string[], on: string[] = []) => names.map((name) => ({ name, on: on.includes(name) }));
const STYLES3 = ["Minimalist", "Bold & Vibrant", "Balanced"];
const LAYOUTS3 = ["Compact", "Bento", "Split Screen"];
const withLayouts = (on: string[], over: Partial<DesignSetup> = {}): DesignSetup =>
  setup({ directions: lay([...STYLES3, "Heritage"], STYLES3), layouts: lay([...LAYOUTS3, "Dashboard"], on), ...over });

test("the count line says how the plan combines, read from the same plan as the count", () => {
  assert.equal(setupSummary(setupCount(withLayouts([]))), "6 designs · 3 styles · 2 models");
  assert.equal(setupSummary(setupCount(withLayouts(LAYOUTS3))), "6 designs · 3 pairs · 2 models");
  assert.equal(setupSummary(setupCount(withLayouts(LAYOUTS3, { combine: "every" }))), "18 designs · 3 styles × 3 layouts · 2 models");
  // The longer list sets the pairs: 3 styles and 4 layouts are 4 pairs per model.
  assert.equal(setupSummary(setupCount(withLayouts([...LAYOUTS3, "Dashboard"]))), "8 designs · 4 pairs · 2 models");
});

test("the combine line names the pairs that launch, and says so when no layout is ticked", () => {
  assert.equal(pairsLine(withLayouts([])).text, "No layout ticked: each designer arranges its own page.");
  const one = withLayouts(LAYOUTS3, { models: [m("claude-code/opus", false, true), m("claude-code/sonnet")] });
  assert.equal(pairsLine(one).text, "Minimalist + Compact · Bold & Vibrant + Bento · Balanced + Split Screen");
  // 2 models: the second model's pairs shift, and the line lists every distinct pair, first model first.
  const two = withLayouts(LAYOUTS3);
  assert.equal(pairsLine(two).text.split(" · ").length, 6);
  assert.ok(pairsLine(two).text.startsWith("Minimalist + Compact · Bold & Vibrant + Bento · Balanced + Split Screen · "));
  assert.match(pairsLine(withLayouts(LAYOUTS3, { combine: "every" })).text, /^Every style in every layout: 9 designs for each model\.$/);
});

test("Shuffle deals different pairs and keeps the count; with nothing to deal it stays put", () => {
  const s = withLayouts(LAYOUTS3);
  assert.equal(canShuffle(s), true);
  const dealt = shufflePairs(s, () => 0.37);
  assert.notEqual(pairsLine(dealt).full, pairsLine(s).full);
  assert.equal(setupCount(dealt).designs, setupCount(s).designs);
  const lone = withLayouts(["Bento"]);
  assert.equal(canShuffle(lone), false);
  assert.equal(canShuffle(withLayouts(LAYOUTS3, { combine: "every" })), false);
});

test("a layout ticks on its own row, and a run from before layouts reads as none ticked", () => {
  const s = toggleLayout(withLayouts([]), "Bento", true);
  assert.deepEqual(s.layouts!.filter((d) => d.on).map((d) => d.name), ["Bento"]);
  assert.equal(tickedLine(s.layouts!, "Designer's Choice"), "Bento");
  assert.equal(tickedLine(withLayouts([]).layouts!, "Designer's Choice"), "Designer's Choice");
  assert.equal(setCombine(s, "every").combine, "every");
  const old = setup();
  assert.equal(old.layouts, undefined);
  assert.equal(setupSummary(setupCount(old)), "4 designs · 2 styles · 2 models");
});

test("a launched run's size line reads like Setup's", () => {
  const r = (label: string, style: string, layout: string | undefined, model: string, parents: string[] = []): DesignRecord => ({ ...rec(label, "ready", style, model), ...(layout ? { layout } : {}), parents });
  const paired = [r("A", "Minimalist", "Compact", "a"), r("B", "Minimalist", "Bento", "b"), r("C", "Balanced", "Bento", "a"), r("D", "Balanced", "Compact", "b")];
  assert.equal(batchLine(paired, "pair"), "4 designs · 2 pairs · 2 models");
  assert.equal(batchLine(paired, "every"), "4 designs · 2 styles × 2 layouts · 2 models");
  assert.equal(batchLine([...paired, r("E", "Mixed", undefined, "a", ["A", "C"])], "pair"), "5 designs · 2 pairs · 2 models", "a design made from others counts as a design, not a style");
});

test("a run's card title names its state: the brief until a design exists, then the count", () => {
  assert.equal(lookbookTitle(0), "Lookbook · Brief");
  assert.equal(lookbookTitle(1), "Lookbook · 1 design");
  assert.equal(lookbookTitle(6), "Lookbook · 6 designs");
});
