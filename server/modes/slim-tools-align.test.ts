// Run: pnpm test server/modes/slim-tools-align.test.ts. The Slim tools setting's align forms (pi-config/extensions/mode/
// align-slim.ts) on Sova's mode engine, on a fake pi host (tests/engine-host.fixture.ts); no model.
// Off: every align declaration and every mode prompt hashes as Off's golden (tests/fixtures/slim-tools-off.json, today's tools).
// fold: the compact tool (one flat op object, the op table, a guide op, a refusal carrying its op's rules). It keeps the
// review decision rule; only the how-to-review paragraphs move into the result of review state running.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { Value } from "typebox/value";

const { fakePi } = await import("./tests/engine-host.fixture");
type Tool = import("./tests/engine-host.fixture").Tool;
const { REVIEW_FLAG } = await import("./engine");
const { SLIM_TOOLS_FLAG, foldToolNames } = await import("../../pi-config/extensions/mode/slim-tools.ts");
const { composePrompt, DEFAULT_ROUTES, buildDelegateAlignBridge } = await import("../../pi-config/extensions/mode/prompt.ts");
const { ALIGN_TRIGGER_SHARED } = await import("../../pi-config/extensions/mode/minor.ts");
const { registerAlignTool, alignCompactParameters } = await import("../../pi-config/extensions/mode/align-tool.ts");
const slim = await import("../../pi-config/extensions/mode/align-slim.ts");
const { marksChangeRequest } = await import("../../pi-config/extensions/mode/align.ts");

const fixture = JSON.parse(readFileSync(new URL("./tests/fixtures/slim-tools-off.json", import.meta.url), "utf8")) as { tools: Record<string, string>; prompts: Record<string, string | null> };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
/** A prompt names this checkout's own folders (the vis guide's, with Visuals on): hashed with the root as <repo>, so any checkout matches. */
const REPO = resolve(import.meta.dirname, "../..");
const promptSha = (text: string) => sha(text.split(REPO).join("<repo>"));
const declaration = (t: Tool) => ({ name: t.name, label: t.label, description: t.description, promptSnippet: t.promptSnippet, promptGuidelines: t.promptGuidelines, parameters: t.parameters, executionMode: t.executionMode });
const FORMS = [false, true].flatMap((review) => [false, true].map((visual) => ({ review, visual })));
const SLIM = ["fold"] as const;

/** The align tool registered in a form, on a host with no alignments; `review`: a reviewer that runs. */
function toolOf(form: { review: boolean; visual: boolean; slim?: "off" | "fold" }) {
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
  registerAlignTool({ registerTool: (t: Tool) => reg.push(t) } as never, host as never, form);
  const tool = reg[0]!;
  const exec = (params: unknown) => tool.execute("c", (tool as { prepareArguments?: (a: unknown) => unknown }).prepareArguments?.(params) ?? params, undefined, undefined, { cwd: "/" }) as Promise<{ content: { text: string }[]; details: unknown }>;
  return { tool, exec };
}

test("off: every align form and every mode prompt are byte-identical to Off's golden (today's)", () => {
  for (const form of FORMS) {
    for (const off of [undefined, "off" as const]) {
      const { tool } = toolOf({ ...form, ...(off ? { slim: off } : {}) });
      assert.equal(sha(JSON.stringify(declaration(tool))), fixture.tools[`review=${form.review},visual=${form.visual}`], `align ${JSON.stringify(form)} slim ${off ?? "absent"}`);
    }
  }
  for (const [key, hash] of Object.entries(fixture.prompts)) {
    const [modeMinors, eagerness, style, visuals] = key.split("|");
    const [mode, minors] = modeMinors!.split("+");
    const minorModes = (minors ? minors.split(",") : []) as never[];
    const align = { eagerness, style, visuals: visuals === "true" } as never;
    for (const args of [[], ["off"]] as const) {
      const text = composePrompt({ mode: mode as never, strict: false, minorModes }, DEFAULT_ROUTES, null, minorModes, align, [], ...(args as [])) ?? null;
      assert.equal(text === null ? null : promptSha(text), hash, `prompt ${key}`);
    }
  }
});

test("the engine reads the flag at session_start: fold re-registers the compact tool; off and workers keep today's", async () => {
  const off = fakePi([], { flags: { [REVIEW_FLAG]: true as never } });
  await off.start();
  assert.equal(sha(JSON.stringify(declaration(off.tools.get("align")!))), fixture.tools["review=true,visual=false"]);

  const fold = fakePi([], { flags: { [REVIEW_FLAG]: true as never, [SLIM_TOOLS_FLAG]: "fold" } });
  await fold.start();
  const tool = fold.tools.get("align")!;
  assert.equal(tool.description, slim.alignCompactDescription({ review: true, visual: false }));
  assert.equal(tool.promptGuidelines, undefined, "no guidelines: the align block says it once");
  await fold.start("new");
  assert.equal(fold.registrations.filter((n) => n === "align").length, 2, "registered at load, then once in its form");

  // The earlier experiment's values read off: today's tool.
  for (const old of ["bare", "rules"]) {
    const stale = fakePi([], { flags: { [REVIEW_FLAG]: true as never, [SLIM_TOOLS_FLAG]: old } });
    await stale.start();
    assert.equal(sha(JSON.stringify(declaration(stale.tools.get("align")!))), fixture.tools["review=true,visual=false"], `${old} reads off`);
  }

  const worker = fakePi([], { flags: { [SLIM_TOOLS_FLAG]: "fold" }, worker: true });
  await worker.start();
  assert.equal(worker.registrations.filter((n) => n === "align").length, 1, "a worker never takes the slim form");
});

test("fold always carries the review decision rule; the how-to paragraphs only arrive with review state running", async () => {
  const always = [
    /Decide by one rule, at two points: right after create or import \(phase plan\), and while implementing once the build and tests pass, before done \(phase diff\)/,
    /Complex by Delegate's definition — ambiguous, cross-cutting, or high-risk — or touches permissions or trust boundaries, persistence, migrations or data formats, shared or public contracts, concurrency or process lifecycle, or anything hard to roll back/,
    /Record every skip: \{op: "review", phase, state: "skipped", reason: "<one line>"\}/,
    /the card's Review Plan or Review Implementation, or \/review\) starts it, whatever the rule says/,
  ];
  const moved = [slim.ALIGN_REVIEW_HOW_TO, slim.ALIGN_REVIEW_PHASE_HOW_TO.plan, slim.ALIGN_REVIEW_PHASE_HOW_TO.diff];
  for (const s of SLIM) {
    for (const visual of [false, true]) {
      const { tool, exec } = toolOf({ review: true, visual, slim: s });
      // What the model always reads: the description.
      const carried = tool.description as string;
      for (const rule of always) assert.match(carried, rule, `${s}: ${rule}`);
      for (const text of moved) assert.ok(!carried.includes(text), `${s}: a how-to paragraph is not carried`);
      await exec({ ops: [{ op: "create", title: "Queue", summary: "Persist the queue." }] });
      const plan = (await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "persistence" }] })).content[0]!.text;
      // fold names the folded helper tool (agent_ops spawn) where the paragraph says agent_spawn.
      const said = foldToolNames;
      assert.ok(plan.includes("START") && plan.includes(said(slim.ALIGN_REVIEW_HOW_TO)) && plan.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.plan), `${s}: the plan review's how-to comes with its start`);
      assert.ok(!plan.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.diff));
      await exec({ ops: [{ op: "review", phase: "plan", state: "clear", reason: "ok" }, { op: "status", to: "implementing" }] });
      const diff = (await exec({ ops: [{ op: "review", phase: "diff", state: "running", reason: "persistence" }] })).content[0]!.text;
      assert.ok(diff.includes(slim.ALIGN_REVIEW_PHASE_HOW_TO.diff), `${s}: the implementation review's how-to comes with its start`);
    }
  }
  // Off: the description keeps all of it, and the started review's result is the reviewer's text alone.
  const { exec } = toolOf({ review: true, visual: false });
  await exec({ ops: [{ op: "create", title: "Queue", summary: "S." }] });
  assert.equal((await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] })).content[0]!.text.endsWith("START"), true);
});

test("fold says when an alignment opens once, and keep the answers, the trade-off wording and the worked examples", () => {
  const count = (text: string, part: string) => text.split(part).length - 1;
  for (const s of SLIM) {
    for (const visual of [false, true]) {
      const { tool } = toolOf({ review: true, visual, slim: s });
      const prompt = composePrompt({ mode: "delegate", strict: false, minorModes: ["align"] }, DEFAULT_ROUTES, null, ["align"], { style: "default", visuals: visual }, [], s)!;
      const all = [tool.description, ...((tool.promptGuidelines as string[] | undefined) ?? []), prompt].join("\n");
      assert.equal(count(all, ALIGN_TRIGGER_SHARED), 1, `${s}: the trigger sentence once (the align block)`);
      assert.ok(!buildDelegateAlignBridge(visual, s).includes(ALIGN_TRIGGER_SHARED));
      const rules = tool.description as string;
      // fold says each thing once: the answer rules are the align block's (step 5), the tool keeps the answer example,
      // and its guide op has the create example and the answers paragraph too.
      assert.ok(rules.includes(slim.ALIGN_EXAMPLE_ANSWER), `${s}: the answer example`);
      assert.match(prompt, /Record each answer they gave with decide \(in their words\), accept only the questions they told you to take your recommendation on \(accept_all only when they said it for every open one\), and leave the rest open/);
      assert.ok(!rules.includes(slim.ALIGN_EXAMPLE_CREATE) && !rules.includes(slim.ALIGN_ANSWERS), "fold: said once, elsewhere");
      const tradeoff = "what they will see, what it costs and what it buys";
      assert.ok(JSON.stringify(tool.parameters).includes(tradeoff), `${s}: the trade-off wording`);
      assert.match(prompt, /"3a" is q3's option a: decide it with that option's label/, `${s}: answer by number and option letter (the align block)`);
    }
  }
});

test("the compact schema: one flat op object that takes every call today's takes; applyAlignCall stays the gate", async () => {
  for (const s of SLIM) {
    for (const form of FORMS) {
      const params = alignCompactParameters({ ...form, slim: s });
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
  const { exec } = toolOf({ review: false, visual: false, slim: "fold" });
  await exec({ ops: [{ op: "create", title: "T", summary: "S.", questions: [{ topic: "t", ask: "a?", recommendation: { choice: "x", why: "w" } }] }] });
  await assert.rejects(exec({ ops: [{ op: "decide", q: "q1", decision: "Yes" }, { op: "decide", q: "q1", text: "x" }] }), (e: Error) => {
    assert.match(e.message, /ops\[1\] \(decide\): unknown field "text"/);
    assert.match(e.message, /Nothing was changed\./);
    assert.match(e.message, /Rules for decide:\n- decide \{q, decision\}: Record the user's own answer/);
    return true;
  });
  const after = await exec({ ops: [{ op: "get" }] });
  assert.match(after.content[0]!.text, /q1/, "nothing applied");
});

test("guide: the full rules or one op's, alone in its call, marking nothing", async () => {
  const { exec } = toolOf({ review: true, visual: true, slim: "fold" });
  const all = (await exec({ ops: [{ op: "guide" }] })).content[0]!.text;
  for (const op of ["change_request", "create", "import", "edit_question", "decide", "accept_all", "status", "review", "close_blocker"]) assert.match(all, new RegExp(`^- ${op} \\{`, "m"), op);
  assert.ok(all.includes(slim.ALIGN_EXAMPLES) && all.includes(slim.ALIGN_REVIEW_RULE));
  const one = (await exec({ ops: [{ op: "guide", about: "status" }] })).content[0]!.text;
  assert.match(one, /^- status \{to\}: Move the alignment's lifecycle/);
  assert.ok(!one.includes("- decide {"));
  await assert.rejects(exec({ ops: [{ op: "guide" }, { op: "get" }] }), /guide is alone in its call/);
  assert.equal(marksChangeRequest({ ops: [{ op: "guide" }] }), false, "reading the rules is no change request");
});

test("fold names the folded helper tools in the mode section and a started review; off keeps every name", async () => {
  const prompt = (s: "off" | "fold") => composePrompt({ mode: "delegate", strict: false, minorModes: ["align", "spec"] }, DEFAULT_ROUTES, null, ["align", "spec"], { style: "default", visuals: false }, [], s)!;
  const helper = /\b(?:agent|team)_(?:spawn|models|list|transcript|steer|kill|wait|resume|create|add|eject|succeed)\b/;
  assert.doesNotMatch(prompt("fold"), helper);
  assert.match(prompt("fold"), /agent_ops steer/);
  assert.match(prompt("off"), /agent_spawn/);
  const { exec } = toolOf({ review: true, visual: false, slim: "fold" });
  await exec({ ops: [{ op: "create", title: "Q", summary: "S." }] });
  const started = (await exec({ ops: [{ op: "review", phase: "plan", state: "running", reason: "r" }] })).content[0]!.text;
  assert.doesNotMatch(started, helper);
  assert.match(started, /spawn it with agent_ops spawn exactly as the result says/);
});

test("token estimates of the align tool per form (chars / 2.82), for the report", () => {
  const sizes: Record<string, number> = {};
  for (const s of ["off", ...SLIM] as const) {
    const { tool } = toolOf({ review: true, visual: false, slim: s });
    const chars = JSON.stringify(declaration(tool)).length;
    sizes[s] = Math.round(chars / 2.82);
  }
  // fold must be smaller than today's.
  for (const s of SLIM) assert.ok(sizes[s]! < sizes.off!, `${s} ${sizes[s]} < off ${sizes.off}`);
  console.log(`align tokens (review on, Visuals off): ${JSON.stringify(sizes)}`);
});
