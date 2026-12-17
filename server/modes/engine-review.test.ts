// Run: pnpm test -- server/modes/engine-review.test.ts. Adversarial review behind the `adversarial-review` flag
// (§chat.alignment-review) on Sova's mode engine, on a fake pi host (tests/engine-host.fixture.ts); no model.
// Flag off: the align tool's declaration and the mode prompts equal the pinned ones (tests/fixtures/align-flag-off-master.json,
// first generated from master 043816d4, re-taken at each intended change since), no /review, no review op. Flag on: the
// review form of the tool and /review register at session_start, once; the reviewer comes from the chat's subagent
// profile; the ops run end to end.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const { agentDir, fakePi } = await import("./tests/engine-host.fixture");
type Tool = import("./tests/engine-host.fixture").Tool;
const { REVIEW_FLAG } = await import("./engine");
const { composePrompt, DEFAULT_ROUTES } = await import("../../pi-config/extensions/mode/prompt.ts");

const fixture = JSON.parse(readFileSync(new URL("./tests/fixtures/align-flag-off-master.json", import.meta.url), "utf8")) as { prompt: Record<string, string | null>; tool: unknown };
const declaration = (t: Tool) =>
  JSON.parse(JSON.stringify({ name: t.name, label: t.label, description: t.description, promptSnippet: t.promptSnippet, promptGuidelines: t.promptGuidelines, parameters: t.parameters, executionMode: t.executionMode }));

test("flag off: the mode prompts and the align tool are as before the feature; no /review, no review op", async () => {
  for (const [key, text] of Object.entries(fixture.prompt)) {
    const [mode, minors] = key.split("+");
    assert.equal(composePrompt({ mode: mode as never, strict: false, minorModes: (minors ? minors.split(",") : []) as never }, DEFAULT_ROUTES, null) ?? null, text, `mode prompt ${key} unchanged`);
  }
  const off = fakePi([]);
  await off.start();
  assert.deepEqual(off.registrations.filter((n) => n === "align"), ["align"], "registered once, never re-registered");
  assert.deepEqual(declaration(off.tools.get("align")!), fixture.tool, "align tool declaration byte-identical to before");
  assert.ok(!off.commands.has("review"), "/review not registered");
  await off.mode("align on");
  const align = off.tools.get("align")!;
  const created = await align.execute("c1", { ops: [{ op: "create", title: "T", summary: "S." }] }, undefined, undefined, off.ctx);
  assert.equal((created.details as { doc: { review?: unknown } }).doc.review, undefined);
  await assert.rejects(
    align.execute("c2", { ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] }, undefined, undefined, off.ctx),
    /ops\[0\]\.op must be one of create, import, add, edit, edit_question, edit_rejected, edit_doc, remove, decide, accept, accept_all, reopen, drop_question, drop_alignment, status, exempt, change_request, get\. Nothing was changed\./,
  );
});

test("flag on: the review form and /review at session_start, the reviewer from the chat's profile, the ops end to end", async () => {
  const route = { primary: { backend: "pi", model: "fake/sol", effort: "high" }, fallback: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" } };
  const profile = (id: string, reviewer?: unknown) => ({
    id,
    name: id,
    delegate: Object.fromEntries(["planning", "investigation", "routine", "complex"].map((k) => [k, { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null }])),
    teams: null,
    members: null,
    specWriter: null,
    ...(reviewer === undefined ? {} : { reviewer }),
  });
  const profilesFile = join(agentDir, "subagent-profiles.json");
  const defaultFile = join(agentDir, "subagent-profiles-default.json");
  writeFileSync(profilesFile, JSON.stringify({ version: 1, profiles: [profile("with-reviewer", route), profile("none", null), profile("old")] }));
  writeFileSync(defaultFile, JSON.stringify({ version: 1, default: "with-reviewer" }));

  const on = fakePi([], { flags: { [REVIEW_FLAG]: true as never } });
  assert.deepEqual(declaration(on.tools.get("align")!), fixture.tool, "before session_start the flag is not visible: the flag-off tool");
  await on.start("startup");
  assert.deepEqual(on.registrations.filter((n) => n === "align"), ["align", "align"], "re-registered once with the review form");
  await on.start("new");
  assert.equal(on.registrations.filter((n) => n === "align").length, 2, "and only once per process");
  const tool = on.tools.get("align")!;
  const ops = (tool.parameters as { properties: { ops: { items: { properties: { op: { enum: string[] } } } } } }).properties.ops.items.properties.op.enum;
  assert.deepEqual(ops.slice(-3), ["review", "close_blocker", "guide"]);
  assert.match(tool.description as string, /Adversarial review \(op review, at most once per phase per alignment\)/);
  const head = (text: string) => text.split("\n\n").slice(0, 2).join("\n\n");
  assert.equal(head(tool.description as string), head((fixture.tool as { description: string }).description), "the flag-off text is kept, the review ops in its table and the rule appended");
  assert.match(tool.description as string, / · review \{phase, state, reason, model\?, blockers\?\} · close_blocker \{/);
  assert.equal(tool.promptGuidelines, undefined, "no guidelines: the align block and the description say it");
  const review = on.commands.get("review");
  assert.ok(review, "/review registered");

  // /review needs align on, then sends the card's message.
  await review!.handler("plan", on.ctx);
  assert.match(on.notes.at(-1)!.text, /needs the align minor mode on/);
  await on.mode("align on");
  await review!.handler("plan", on.ctx);
  assert.match(on.notes.at(-1)!.text, /No open alignment to review/);
  const exec = (params: unknown) => tool.execute("x", params, undefined, undefined, on.ctx) as Promise<{ content: { text: string }[]; details: { doc: { phase: string; review: { plan: { model: string } } } } }>;
  await exec({ ops: [{ op: "create", title: "Queue", summary: "Persist the queue.", approach: ["Write it to disk"] }] });
  // "implementation" is the user's word for the diff phase; the message's phase token is always the id.
  const implMessage = { text: "al_1: run the adversarial implementation review now (align review, phase diff), whatever the rule says.", options: undefined };
  await review!.handler("implementation", on.ctx);
  assert.deepEqual(on.userMessages.at(-1), implMessage);
  await review!.handler("diff al_1", on.ctx);
  assert.deepEqual(on.userMessages.at(-1), implMessage, "/review diff keeps working");
  assert.deepEqual(review!.getArgumentCompletions!("")!.map((i) => i.value), ["plan", "implementation"]);
  await review!.handler("bogus", on.ctx);
  assert.match(on.notes.at(-1)!.text, /^Usage: \/review plan\|implementation \[al_N\]$/);

  // The reviewer is the profile's: primary unverified (never probed) is used, its fallback offered for a retry.
  const started = await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "persistence format" }] });
  assert.equal(started.details.doc.review.plan.model, "pi · fake/sol · high");
  assert.match(started.content[0]!.text, /backend "pi", model "fake\/sol", effort "high", tools \["read","grep","find","ls"\]/);
  assert.match(started.content[0]!.text, /retry once with backend "claude-code", model "claude-opus-5-5"/);
  await assert.rejects(exec({ ops: [{ op: "status", to: "implementing" }] }), /plan review is running/);
  await exec({ ops: [{ op: "add", findings: ["Review (plan, fake/sol): the reload path loses the tail"] }, { op: "review", phase: "plan", state: "clear", reason: "1 constraint added" }] });
  await assert.rejects(exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "again" }] }), /no second round/);
  await exec({ ops: [{ op: "status", to: "implementing" }] });
  await exec({ ops: [{ op: "review", phase: "diff", state: "running", reason: "persistence" }] });
  await exec({ ops: [{ op: "review", phase: "diff", state: "blocking", reason: "1 blocking", blockers: [{ title: "reload drops the tail", check: "node --test q.test.ts" }] }] });
  await assert.rejects(exec({ ops: [{ op: "status", to: "done" }] }), /1 open blocker \(diff b1\)/);
  const done = await exec({ ops: [{ op: "close_blocker", phase: "diff", id: "b1", by: "check", evidence: "node --test q.test.ts passes" }, { op: "status", to: "done" }] });
  assert.equal(done.details.doc.phase, "done");

  // A profile with Reviewer None, and an older profile without the key: no reviewer, the start is refused.
  for (const pick of ["none", "old"]) {
    writeFileSync(defaultFile, JSON.stringify({ version: 1, default: pick }));
    await exec({ ops: [{ op: "create", title: `Other ${pick}`, summary: "S." }] });
    await assert.rejects(exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] }), /names no reviewer \(Reviewer: None\)/);
    await exec({ ops: [{ op: "drop_alignment", reason: "test" }] });
  }
  assert.equal(JSON.parse(readFileSync(profilesFile, "utf8")).profiles[2].reviewer, undefined, "nothing was written to the profiles");
});

// The card's reason names a Fireworks model by its readable name; the agent's copy, and
// every text the agent gets, keep the ids they always had, and no other provider's reason changes.
test("no reviewer can run: the card names a Fireworks model readably, the agent's texts keep its id", async () => {
  const US = "fireworks/accounts/fireworks/routers/glm-5p3-flash-us";
  const FAST = "fireworks/accounts/fireworks/models/glm-5p3-fast";
  const policyFile = join(agentDir, "model-policy.json");
  const models = [US, FAST, "fireworks/my-own", "zai/glm-5.3"].map((ref) => ({ provider: ref.slice(0, ref.indexOf("/")), id: ref.slice(ref.indexOf("/") + 1), name: "Named By Pi", reasoning: false }));
  const start = async (primary: string, fallback: string | null, offered: unknown[] = [], off: { models?: string[]; providers?: string[] } = {}) => {
    const slot = (model: string) => ({ backend: "pi", model, effort: "high" });
    const delegate = Object.fromEntries(["planning", "investigation", "routine", "complex"].map((k) => [k, { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null }]));
    const reviewer = { primary: slot(primary), fallback: fallback ? slot(fallback) : null };
    writeFileSync(join(agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "p", name: "p", delegate, teams: null, members: null, specWriter: null, reviewer }] }));
    writeFileSync(join(agentDir, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "p" }));
    writeFileSync(policyFile, JSON.stringify({ version: 1, disabledProviders: off.providers ?? [], disabledModels: off.models ?? [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
    const p = fakePi([], { flags: { [REVIEW_FLAG]: true as never }, models: offered });
    await p.start();
    await p.mode("align on");
    await p.mode("delegate"); // its probe asks pi what it offers, the reviewer's models with it
    const exec = (params: unknown) => p.tools.get("align")!.execute("x", params, undefined, undefined, p.ctx);
    await exec({ ops: [{ op: "create", title: "Queue", summary: "Persist the queue.", approach: ["Write it to disk"] }] });
    const out = await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] });
    const entry = (out.details as { doc: { review: { plan: Record<string, string> } } }).doc.review.plan;
    const got = await exec({ ops: [{ op: "get" }] });
    return { entry, agent: out.content[0]!.text, get: got.content[0]!.text };
  };
  try {
    const NONE = "no reviewer can run: ";
    // Not offered by pi, primary and fallback.
    const absent = await start(US, FAST);
    const raw = `${US} is not offered by pi; ${FAST} is not offered by pi`;
    assert.equal(absent.entry.reason, `${NONE}GLM 5.3 Flash (US) is not offered by pi; GLM 5.3 Fast is not offered by pi`);
    assert.equal(absent.entry.agentReason, NONE + raw);
    assert.ok(absent.agent.includes(`INCOMPLETE: no reviewer can run (${raw}).`), absent.agent);
    assert.ok(absent.get.includes(NONE + raw), absent.get);
    for (const text of [absent.agent, absent.get]) assert.doesNotMatch(text, /GLM 5\.3/, "no readable name reaches the agent");
    assert.deepEqual(Object.keys(absent.entry).sort(), ["agentReason", "at", "reason", "state"], "the record's shape is as before");

    // Offered, but not at the effort.
    const effort = await start(US, null, models);
    assert.equal(effort.entry.reason, effort.entry.agentReason!.replace(US, "GLM 5.3 Flash (US)"));
    assert.match(effort.entry.agentReason!, /glm-5p3-flash-us does not support effort "high"/);

    // Turned off: the model, then its whole provider. The agent reads neither name nor id.
    const offAgent = `${NONE}the primary is turned off in the user's model settings; no fallback is set`;
    const off = await start(US, null, models, { models: [US] });
    assert.equal(off.entry.reason, `${NONE}GLM 5.3 Flash (US) is disabled everywhere by user settings. Choose another model; agent_models lists the allowed ones.; no fallback is set`);
    assert.equal(off.entry.agentReason, offAgent);
    const provider = await start(US, null, models, { providers: ["fireworks"] });
    assert.match(provider.entry.reason!, /^no reviewer can run: Provider Fireworks is disabled everywhere by user settings\./);
    assert.equal(provider.entry.agentReason, offAgent);

    // The fallback runs: the agent is told why in the same words as ever.
    const onFallback = await start(US, "zai/glm-5.3", models.map((m) => ({ ...m, reasoning: m.provider === "zai" })));
    assert.ok(onFallback.agent.includes(`the primary is unavailable (${US} does not support effort "high"`), onFallback.agent);

    // A Fireworks id the naming rule has no name for, and another provider's model, whatever pi calls them: as before.
    for (const ref of ["fireworks/my-own", "zai/glm-5.3"]) {
      const same = await start(ref, null);
      assert.equal(same.entry.reason, `${NONE}${ref} is not offered by pi; no fallback is set`);
      assert.equal(same.entry.agentReason, same.entry.reason);
    }
    const zai = await start("zai/glm-5.3", null, models, { providers: ["zai"] });
    assert.match(zai.entry.reason!, /^no reviewer can run: Provider zai is disabled everywhere/);
  } finally {
    rmSync(policyFile, { force: true });
  }
});
