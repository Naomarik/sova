// Run: pnpm test server/modes/slim-tools-align.test.ts. The align tool's one form (pi-config/extensions/mode/align-slim.ts)
// on Sova's mode engine, on a fake pi host (tests/engine-host.fixture.ts); no model: the compact tool (one flat op object,
// the op table, a guide op, a refusal carrying its op's rules). It keeps the review decision rule; only the
// how-to-review paragraphs move into the result of review state running. A main chat's mode section names the folded
// helper tools whatever its flags.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Value } from "typebox/value";

const { fakePi } = await import("./tests/engine-host.fixture");
type Tool = import("./tests/engine-host.fixture").Tool;
const { REVIEW_FLAG } = await import("./engine");
const { foldToolNames } = await import("../../pi-config/extensions/mode/slim-tools.ts");
const { composePrompt, DEFAULT_ROUTES, buildDelegateAlignBridge } = await import("../../pi-config/extensions/mode/prompt.ts");
const { ALIGN_TRIGGER_SHARED } = await import("../../pi-config/extensions/mode/minor.ts");
const { registerAlignTool, alignCompactParameters } = await import("../../pi-config/extensions/mode/align-tool.ts");
const slim = await import("../../pi-config/extensions/mode/align-slim.ts");
const { marksChangeRequest } = await import("../../pi-config/extensions/mode/align.ts");

const declaration = (t: Tool) => ({ name: t.name, label: t.label, description: t.description, promptSnippet: t.promptSnippet, promptGuidelines: t.promptGuidelines, parameters: t.parameters, executionMode: t.executionMode });
const FORMS = [false, true].flatMap((review) => [false, true].map((visual) => ({ review, visual })));
/** The align tool registered in a form, on a host with no alignments; `review`: a reviewer that runs. */
function toolOf(form: { review: boolean; visual: boolean }) {
  const reg: Tool[] = [];
  let docs: unknown[] = [];
  const host = {
    docs: () => docs as never,
    changed: (doc: { id: string }) => {
      docs = [...docs.filter((d) => (d as { id: string }).id !== doc.id), doc];
    },
    remoteTarget: () => undefined,
    review: () => ({
      reviewer: () => ({ use: { backend: "pi", model: "fake/sol", effort: "high" }, via: "primary" as const }),
      startText: () => "START",
    }),
  };
  registerAlignTool({ registerTool: (t: Tool) => reg.push(t), on: () => {} } as never, host as never, form);
  const tool = reg[0]!;
  const exec = (params: unknown) => tool.execute("c", (tool as { prepareArguments?: (a: unknown) => unknown }).prepareArguments?.(params) ?? params, undefined, undefined, { cwd: "/" }) as Promise<{ content: { text: string }[]; details: unknown }>;
  return { tool, exec };
}

test("the engine registers the compact tool in every chat, whatever its flags; a worker's never changes form", async () => {
  for (const flags of [{}, { "slim-tools": "fold" }, { "slim-tools": "off" }] as Record<string, string>[]) {
    const chat = fakePi([], { flags: { [REVIEW_FLAG]: true as never, ...flags } });
    await chat.start();
    const tool = chat.tools.get("align")!;
    assert.equal(tool.description, slim.alignCompactDescription({ review: true, visual: false }), JSON.stringify(flags));
    assert.equal(tool.promptGuidelines, undefined, "no guidelines: the align block says it once");
    await chat.start("new");
    assert.equal(chat.registrations.filter((n) => n === "align").length, 2, "registered at load, then once in its review form");
  }
  const plain = fakePi([]);
  await plain.start();
  assert.equal(plain.registrations.filter((n) => n === "align").length, 1, "no review, no Visuals: the load's registration is the form");
  assert.equal(plain.tools.get("align")!.description, slim.alignCompactDescription({ review: false, visual: false }));

  const worker = fakePi([], { flags: { [REVIEW_FLAG]: true as never }, worker: true });
  await worker.start();
  assert.equal(worker.registrations.filter((n) => n === "align").length, 2, "a worker takes the review flag's form like any chat (it never has align on)");
});

test("fold always carries the review decision rule; the how-to paragraphs only arrive with review state running", async () => {
  const always = [
    /Decide by one rule, at two points: right after create or import \(phase plan\), and while implementing once the build and tests pass, before done \(phase diff\)/,
    /Complex by Delegate's definition — ambiguous, cross-cutting, or high-risk — or touches permissions or trust boundaries, persistence, migrations or data formats, shared or public contracts, concurrency or process lifecycle, or anything hard to roll back/,
    /Record every skip: \{op: "review", phase, state: "skipped", reason: "<one line>"\}/,
    /the card's Review Plan or Review Implementation, or \/review\) starts it, whatever the rule says/,
  ];
  const moved = [slim.ALIGN_REVIEW_HOW_TO, slim.ALIGN_REVIEW_PHASE_HOW_TO.plan, slim.ALIGN_REVIEW_PHASE_HOW_TO.diff];
  for (const s of ["main"]) {
    for (const visual of [false, true]) {
      const { tool, exec } = toolOf({ review: true, visual });
      // What the model always reads: the description.
      const carried = tool.description as string;
      for (const rule of always) assert.match(carried, rule, `${s}: ${rule}`);
      for (const text of moved) assert.ok(!carried.includes(text), `${s}: a how-to paragraph is not carried`);
      await exec({ ops: [{ op: "create", title: "Queue", summary: "Persist the queue." }] });
      const plan = (await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "persistence" }] })).content[0]!.text;
      // A main chat's names the folded helper tool (agent_ops spawn) where the paragraph says agent_spawn.
      const said = foldToolNames;
      assert.ok(plan.includes("START") && plan.includes(said(slim.ALIGN_REVIEW_HOW_TO)) && plan.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.plan), `${s}: the plan review's how-to comes with its start`);
      assert.ok(!plan.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.diff));
      await exec({ ops: [{ op: "review", phase: "plan", state: "clear", reason: "ok" }, { op: "status", to: "implementing" }] });
      const diff = (await exec({ ops: [{ op: "review", phase: "diff", state: "running", reason: "persistence" }] })).content[0]!.text;
      assert.ok(diff.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.diff), `${s}: the implementation review's how-to comes with its start`);
    }
  }
});

test("when an alignment opens is said once, and the answers, the trade-off wording and the worked examples are kept", () => {
  const count = (text: string, part: string) => text.split(part).length - 1;
  for (const s of ["main"]) {
    for (const visual of [false, true]) {
      const { tool } = toolOf({ review: true, visual });
      const prompt = composePrompt({ mode: "delegate", strict: false, minorModes: ["align"] }, DEFAULT_ROUTES, null, ["align"], { style: "default", visuals: visual }, [])!;
      const all = [tool.description, ...((tool.promptGuidelines as string[] | undefined) ?? []), prompt].join("\n");
      assert.equal(count(all, ALIGN_TRIGGER_SHARED), 1, `${s}: the trigger sentence once (the align block)`);
      assert.ok(!buildDelegateAlignBridge(visual).includes(ALIGN_TRIGGER_SHARED));
      const rules = tool.description as string;
      // Each thing is said once: the answer rules are the align block's (step 5), the tool keeps the answer example,
      // and its guide op has the create example and the answers paragraph too.
      assert.ok(rules.includes(slim.ALIGN_EXAMPLE_ANSWER), `${s}: the answer example`);
      assert.match(prompt, /Record each answer they gave with decide \(basis "stated", a project-safe statement, not a quote\), accept only the questions they told you to take your recommendation on \(accept_all only when they said it for every open one\), and leave the rest open/);
      assert.ok(!rules.includes(slim.ALIGN_EXAMPLE_CREATE) && !rules.includes(slim.ALIGN_ANSWERS), "said once, elsewhere");
      const tradeoff = "what they will see, what it costs and what it buys";
      assert.ok(JSON.stringify(tool.parameters).includes(tradeoff), `${s}: the trade-off wording`);
      assert.match(prompt, /"3a" is q3's option a: decide it with that option's label/, `${s}: answer by number and option letter (the align block)`);
    }
  }
});

test("the compact schema: one flat op object that takes every call; applyAlignCall stays the gate", async () => {
  for (const s of ["main"]) {
    for (const form of FORMS) {
      const params = alignCompactParameters(form);
      const ops = (params as { properties: { ops: { items: { anyOf?: unknown; properties: Record<string, unknown> } } } }).properties.ops.items;
      assert.equal(ops.anyOf, undefined, "no per-op branches");
      const call = (o: Record<string, unknown>) => Value.Check(params, { doc: "al_1", ops: [o] });
      const calls = [
        { op: "change_request" },
        { op: "create", title: "T", summary: "S.", findings: ["f"], approach: ["a"], questions: [{ topic: "t", ask: "a?", options: [{ label: "x", tradeoff: "y" }], recommendation: { choice: "x", why: "w" }, basedOn: ["f1"], shapes: ["a1"] }] },
        { op: "edit_question", q: "q1", context: "", options: [], basedOn: [] },
        { op: "decide", q: "q2", decision: "Weekly" },
        { op: "accept", qs: ["q4"] },
        { op: "edit", id: "a2", text: "Upload to GCS" },
        { op: "remove", ids: ["f2", "x1"] },
        { op: "status", to: "implementing" },
        ...(form.visual ? [{ op: "edit_doc", visual: null }] : []),
        ...(form.review ? [{ op: "close_blocker", phase: "diff", id: "b1", by: "check", evidence: "passes" }] : []),
      ];
      for (const o of calls) assert.ok(call(o), `${s} ${JSON.stringify(form)}: ${o.op} passes the schema`);
      assert.ok(!call({ op: "decide", q: "q2", decision: "x", bogus: 1 }), "an unknown field is refused by the schema");
      assert.ok(call({ op: "guide" }), `${s}: the guide op`);
      assert.equal(call({ op: "review", phase: "plan", state: "skipped", reason: "r" }), form.review);
    }
  }
  // A field the op doesn't take passes the flat schema but not applyAlignCall: atomic, named, with the op's rules.
  const { exec } = toolOf({ review: false, visual: false });
  await exec({ ops: [{ op: "create", title: "T", summary: "S.", questions: [{ topic: "t", ask: "a?", recommendation: { choice: "x", why: "w" } }] }] });
  await assert.rejects(exec({ ops: [{ op: "decide", q: "q1", decision: "Yes" }, { op: "decide", q: "q1", text: "x" }] }), (e: Error) => {
    assert.match(e.message, /ops\[1\] \(decide\): unknown field "text"/);
    assert.match(e.message, /Nothing was changed\./);
    assert.match(e.message, /Rules for decide:\n- decide \{q, decision, by\?, reason\?, reasonBy\?, basis\?, rule\?, outcome\?\}: Record what was decided, not a quote/);
    return true;
  });
  const after = await exec({ ops: [{ op: "get" }] });
  assert.match(after.content[0]!.text, /q1/, "nothing applied");
});

test("guide: the full rules or one op's, alone in its call, marking nothing", async () => {
  const { exec } = toolOf({ review: true, visual: true });
  const all = (await exec({ ops: [{ op: "guide" }] })).content[0]!.text;
  for (const op of ["change_request", "create", "import", "edit_question", "decide", "accept_all", "status", "review", "close_blocker"]) assert.match(all, new RegExp(`^- ${op} \\{`, "m"), op);
  assert.ok(all.includes(slim.ALIGN_EXAMPLES) && all.includes(slim.ALIGN_REVIEW_RULE));
  const one = (await exec({ ops: [{ op: "guide", about: "status" }] })).content[0]!.text;
  assert.match(one, /^- status \{to\}: Move the alignment's lifecycle/);
  assert.ok(!one.includes("- decide {"));
  await assert.rejects(exec({ ops: [{ op: "guide" }, { op: "get" }] }), /guide is alone in its call/);
  assert.equal(marksChangeRequest({ ops: [{ op: "guide" }] }), false, "reading the rules is no change request");
});

test("a main chat's mode section and a started review name the folded helper tools", async () => {
  const prompt = composePrompt({ mode: "delegate", strict: false, minorModes: ["align", "spec"] }, DEFAULT_ROUTES, null, ["align", "spec"], { style: "default", visuals: false }, [])!;
  const helper = /\b(?:agent|team)_(?:spawn|models|list|transcript|steer|kill|wait|resume|create|add|eject|succeed)\b/;
  assert.doesNotMatch(prompt, helper);
  assert.match(prompt, /agent_ops steer/);
  const { exec } = toolOf({ review: true, visual: false });
  await exec({ ops: [{ op: "create", title: "Q", summary: "S." }] });
  const started = (await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] })).content[0]!.text;
  assert.doesNotMatch(started, helper);
  assert.match(started, /spawn it with agent_ops spawn exactly as the result says/);
});

test("token estimate of the align tool (chars / 2.82), for the report", () => {
  const { tool } = toolOf({ review: true, visual: false });
  console.log(`align tokens (review on, Visuals off): ${Math.round(JSON.stringify(declaration(tool)).length / 2.82)}`);
});
