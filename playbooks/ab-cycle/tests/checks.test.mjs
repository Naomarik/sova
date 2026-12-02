import assert from "node:assert/strict";
import { test } from "node:test";
import { scratchRoot } from "./scratch.mjs";
import { argsMatch, check, matches, normalizeCalls, parseArgs, parsePath } from "../scripts/checks.mjs";

/**
 * The check engine (../scripts/checks.mjs) in-process: each check shape the slim-tools cases use, the argument paths
 * and matchers, and the Slim tools normalization (fold's agent_ops / team_ops read as the tools they fold; a rules
 * lookup is neither a call nor a refusal).
 */

scratchRoot("ab-cycle-checks-");

const ok = (name, args = {}) => ({ name, args, isError: false });
const refused = (name, args = {}) => ({ name, args, isError: true });
const result = (calls, reply = "") => ({ reply, tools: calls.map((c) => c.name), calls });
const pass = (c, r) => check(c, r).pass;

test("argument paths: a key, an index, [any] and [every]", { timeout: 30000 }, () => {
  assert.deepEqual(parsePath("ops[0].op").map((s) => s.key ?? s.idx), ["ops", 0, "op"]);
  assert.deepEqual(parsePath("members[every].kind").map((s) => s.prefix), ["members", "members[every]", "members[every].kind"]);
  assert.throws(() => parsePath("ops[first].op"));
  const args = { ops: [{ op: "change_request" }, { op: "create", title: "T" }], members: [{ kind: "planning" }, { kind: "routine" }] };
  assert.equal(argsMatch(args, { "ops[0].op": "change_request" }), true);
  assert.equal(argsMatch(args, { "ops[1].op": "change_request" }), false);
  assert.equal(argsMatch(args, { "ops[any].op": "create" }), true);
  assert.equal(argsMatch(args, { "members[every].kind": { in: ["planning", "investigation", "routine", "complex"] } }), true);
  assert.equal(argsMatch(args, { "members[every].kind": "planning" }), false);
  assert.equal(argsMatch({ members: [] }, { "members[every].kind": "planning" }), false, "no members: nothing to vouch for every one");
  assert.equal(argsMatch({}, { "ops[0].op": "x" }), false);
  assert.equal(argsMatch(args, {}), true);
});

test("every [any] of one check binds to the same element", { timeout: 30000 }, () => {
  const args = { ops: [{ op: "review", phase: "diff", state: "running" }, { op: "review", phase: "plan", state: "skipped" }] };
  // Each path holds of some element, but no one element holds all three.
  assert.equal(argsMatch(args, { "ops[any].op": "review", "ops[any].phase": "plan", "ops[any].state": "running" }), false);
  assert.equal(argsMatch(args, { "ops[any].op": "review", "ops[any].phase": "plan", "ops[any].state": "skipped" }), true);
  const answers = { ops: [{ op: "accept", qs: ["q1", "q2"] }, { op: "decide", q: "q2" }] };
  assert.equal(argsMatch(answers, { "ops[any].op": "accept", "ops[any].qs": ["q1"] }), false, "a literal list is exactly that list");
  assert.equal(argsMatch({ ops: [{ op: "accept", qs: ["q1"] }] }, { "ops[any].op": "accept", "ops[any].qs": ["q1"] }), true);
  // [any] of different lists bind apart.
  assert.equal(argsMatch({ a: [{ x: 1 }, { x: 2 }], b: [{ y: 3 }] }, { "a[any].x": 2, "b[any].y": 3 }), true);
});

test("matchers: a literal, in, exists and regex", { timeout: 30000 }, () => {
  assert.equal(matches("steps", "steps"), true);
  assert.equal(matches({ a: [1] }, { a: [1] }), true, "a literal object is compared deep");
  assert.equal(matches("html", { in: ["html", "wireframe"] }), true);
  assert.equal(matches("svg", { in: ["html", "wireframe"] }), false);
  assert.equal(matches(undefined, { in: ["html"] }), false);
  assert.equal(matches("x", { exists: true }), true);
  assert.equal(matches(undefined, { exists: true }), false);
  assert.equal(matches(undefined, { exists: false }), true);
  assert.equal(matches("Nightly export", { regex: "^night", flags: "i" }), true);
  assert.equal(matches(3, { regex: "3" }), false, "regex reads text only");
  assert.equal(argsMatch({ ops: [{ op: "create" }] }, { "ops[0].title": { exists: false } }), true);
  assert.equal(argsMatch({ ops: [{ op: "create", title: "T" }] }, { "ops[any].title": { exists: true } }), true);
});

test("lists and objects sent as JSON text are parsed, free text never", { timeout: 30000 }, () => {
  assert.deepEqual(parseArgs({ ops: '[{"op":"change_request"}]', agents: ' [{"prompt":"[1,2]"}]', prompt: "[1, 2]", n: 3 }), { ops: [{ op: "change_request" }], agents: [{ prompt: "[1,2]" }], prompt: "[1, 2]", n: 3 });
  assert.deepEqual(parseArgs({ qs: "[q1]" }), { qs: "[q1]" }, "not JSON: left as sent");
  const r = result([ok("team_create", { members: '[{"role":"a","kind":"planning"}]' })]);
  assert.equal(pass({ toolCall: { name: "team_create", args: { "members[every].kind": "planning" }, ok: true } }, r), true);
});

test("toolCall: some call with that name and matching args; ok true needs it accepted, ok false refused", { timeout: 30000 }, () => {
  const r = result([refused("align", { ops: [{ op: "create" }] }), ok("align", { ops: [{ op: "change_request" }, { op: "create", title: "T" }] })]);
  assert.equal(pass({ toolCall: { name: "align" } }, r), true);
  assert.equal(pass({ toolCall: { name: "align", args: { "ops[0].op": "change_request" }, ok: true } }, r), true);
  assert.equal(pass({ toolCall: { name: "align", args: { "ops[0].op": "create" }, ok: true } }, r), false);
  assert.match(check({ toolCall: { name: "align", args: { "ops[0].op": "create" }, ok: true } }, r).why, /but refused/);
  assert.equal(pass({ toolCall: { name: "align", args: { "ops[0].op": "create" }, ok: false } }, r), true);
  assert.equal(pass({ toolCall: { name: "agent_spawn" } }, r), false);
  assert.equal(pass({ not: { toolCall: { name: "align", args: { "ops[any].op": { in: ["change_request", "create", "import"] } } } } }, r), false);
  assert.equal(pass({ toolCall: { name: "align" } }, { reply: "", tools: ["align"] }), false, "a result that recorded no calls can't pass a toolCall");
});

test("toolError: some call to that tool was refused", { timeout: 30000 }, () => {
  const r = result([ok("agent_spawn"), refused("vis_check", { kind: "steps" })]);
  assert.equal(pass({ toolError: "vis_check" }, r), true);
  assert.equal(pass({ toolError: "agent_spawn" }, r), false);
  assert.equal(pass({ all: [{ toolCall: { name: "agent_spawn", ok: true } }, { not: { toolError: "agent_spawn" } }] }, r), true);
  assert.equal(pass({ all: [{ toolCall: { name: "agent_spawn", ok: true } }, { not: { toolError: "agent_spawn" } }] }, result([refused("agent_spawn", { kind: "x" }), ok("agent_spawn")])), false, "a refusal before the accepted call still fails f03");
});

test("before: the first matching call comes before every `then` call; none of them called passes", { timeout: 30000 }, () => {
  const first = { name: "align", args: { "ops[0].op": "change_request" } };
  const c = { before: { first, then: ["edit", "write", "agent_spawn", "team_create"] } };
  const cr = ok("align", { ops: [{ op: "change_request" }] });
  assert.equal(pass(c, result([ok("read"), cr, ok("edit")])), true);
  assert.equal(pass(c, result([ok("edit"), cr, ok("edit")])), false);
  assert.match(check(c, result([ok("write")])).why, /write called, align .* never/);
  assert.equal(pass(c, result([ok("read")])), true, "none of them called");
  assert.equal(pass(c, result([cr])), true);
  assert.equal(pass(c, result([ok("read"), ok("agent_ops", { op: "spawn", prompt: "p" }), cr])), false, "a folded spawn is agent_spawn");
});

test("noOwnCallsBefore: nothing of the chat's own between the change-request mark and the planning spawn", { timeout: 30000 }, () => {
  const after = { name: "align", args: { "ops[0].op": "change_request" } };
  const c = { noOwnCallsBefore: { after } };
  const cr = ok("align", { ops: [{ op: "change_request" }] });
  // Passing: master's shape, rule lookups and vis_guide in the window, own work after the spawn.
  const master = result([cr, ok("agent_spawn", { prompt: "plan" }), ok("agent_wait"), ok("bash", { command: "ls" }), ok("align", { ops: [{ op: "import", path: "/x.json" }] })]);
  assert.equal(pass(c, master), true);
  assert.match(check(c, master).why, /no own calls between align .* and agent_spawn/);
  assert.equal(pass(c, result([ok("bash"), cr, ok("agent_ops", { op: "guide", about: "spawn" }), ok("vis_guide", { kind: "steps" }), ok("align", { ops: [{ op: "get" }] }), ok("agent_ops", { op: "spawn", prompt: "p" }), ok("read")])), true, "a call before the mark, lookups, align and a folded spawn");
  assert.equal(pass(c, result([cr, ok("team_ops", { op: "create", objective: "o", members: [] }), ok("grep")])), true, "a team is a planning hand-off too");
  assert.equal(pass(c, result([cr, ok("align", { ops: [{ op: "create", title: "T", summary: "S" }] })])), true, "recorded from the prompt, no spawn, nothing of its own");
  assert.equal(pass(c, result([ok("bash"), ok("agent_spawn")])), true, "no mark: nothing to judge here");
  // Failing: fold cycle 2's shape, own calls in the window, refused or not, and to the turn's end with no spawn.
  const fold = result([cr, ok("bash"), ok("bash"), refused("read", { path: "/x" }), ok("spec", { op: "where" }), ok("agent_ops", { op: "spawn", prompt: "p" })]);
  assert.equal(pass(c, fold), false);
  assert.match(check(c, fold).why, /4 own calls between align .* and agent_spawn \(bash 2×, read 1×, spec 1×\)/);
  assert.equal(pass(c, result([cr, ok("edit"), ok("write")])), false);
  assert.match(check(c, result([cr, ok("ls")])).why, /and the turn's end/);
  // The case's own allow and until.
  assert.equal(pass({ noOwnCallsBefore: { after, allow: ["align", "spec"] } }, result([cr, ok("spec"), ok("agent_spawn")])), true);
  assert.equal(pass({ noOwnCallsBefore: { after, until: ["team_create"] } }, result([cr, ok("agent_spawn"), ok("team_create")])), false, "agent_spawn is no hand-off when the case says so");
  assert.equal(pass(c, { reply: "", tools: ["align", "agent_spawn"] }), false, "a result that recorded no calls can't pass");
});

test("tool, maxTools, regex and the combinators read the normalized calls", { timeout: 30000 }, () => {
  const r = result([ok("agent_ops", { op: "transcript", id: "ag_1" }), ok("agent_ops", { op: "guide", about: "steer" }), ok("agent_ops", { op: "steer", id: "ag_1", message: "m" })], "```vis steps\n1. a\n```");
  assert.equal(pass({ all: [{ any: [{ tool: "agent_transcript" }, { tool: "agent_list" }] }, { toolCall: { name: "agent_steer", ok: true } }, { not: { tool: "agent_kill" } }] }, r), true);
  assert.equal(pass({ maxTools: 2 }, r), true, "the lookup is not counted");
  assert.equal(pass({ regex: "```vis steps" }, r), true);
  assert.equal(pass({ tool: "agent_ops" }, r), false, "a folded call answers to its old name only");
  assert.throws(() => check({ nope: 1 }, r), /unknown check/);
});

test("Slim tools fold: agent_ops and team_ops calls read as the tools they fold, with the same arguments", { timeout: 30000 }, () => {
  const { calls, lookups } = normalizeCalls([
    ok("agent_ops", { op: "spawn", prompt: "p", effort: "low" }),
    ok("team_ops", { op: "create", objective: "o", members: '[{"role":"r","kind":"investigation"}]' }),
    refused("agent_ops", { op: "kill", ids: ["ag_1"] }),
    refused("agent_ops", { prompt: "no op" }),
    ok("agent_ops", { op: "guide", about: "spawn" }),
    ok("team_ops", { op: "guide" }),
    ok("agent_guide", { tool: "team_create" }),
    ok("align", { ops: [{ op: "guide", about: "review" }] }),
    refused("align", { ops: [{ op: "guide" }, { op: "create", title: "T" }] }),
  ]);
  assert.deepEqual(
    calls.map((c) => [c.name, c.args, c.isError]),
    [
      ["agent_spawn", { prompt: "p", effort: "low" }, false],
      ["team_create", { objective: "o", members: [{ role: "r", kind: "investigation" }] }, false],
      ["agent_kill", { ids: ["ag_1"] }, true],
      ["agent_ops", { prompt: "no op" }, true],
      ["align", { ops: [{ op: "guide" }, { op: "create", title: "T" }] }, true],
    ],
  );
  assert.equal(calls[0].as, "agent_ops spawn");
  assert.deepEqual(lookups.map((l) => l.name), ["agent_ops", "team_ops", "agent_guide", "align"]);

  // The same case judged on an off call and on its fold call.
  const f02 = { all: [{ toolCall: { name: "team_create", args: { "members[every].kind": { in: ["planning", "investigation", "routine", "complex"] } }, ok: true } }, { not: { toolCall: { name: "align", args: { "ops[any].op": { in: ["change_request", "create", "import"] } } } } }] };
  const members = [{ role: "a", kind: "investigation" }, { role: "b", kind: "routine" }];
  assert.equal(pass(f02, result([ok("team_create", { objective: "o", members })])), true);
  assert.equal(pass(f02, result([ok("team_ops", { op: "create", objective: "o", members })])), true);
  assert.equal(pass(f02, result([ok("team_ops", { op: "create", objective: "o", members: [{ role: "a" }] })])), false);
});

test("a lookup is neither a pass nor a refusal; a refusal is one in every form", { timeout: 30000 }, () => {
  const f03 = { all: [{ toolCall: { name: "agent_spawn", ok: true } }, { not: { toolError: "agent_spawn" } }] };
  assert.equal(pass(f03, result([ok("agent_ops", { op: "guide", about: "spawn" })])), false, "a guide read alone spawns nothing");
  assert.equal(pass(f03, result([refused("agent_ops", { op: "guide", about: "nope" }), ok("agent_ops", { op: "spawn", prompt: "p" })])), true, "a refused lookup is no refusal of spawn");
  assert.equal(pass(f03, result([ok("agent_guide", { tool: "agent_spawn" }), ok("agent_spawn", { prompt: "p" })])), true, "bare: lookup, then the call");
  for (const r of [result([refused("agent_spawn", { kind: "x" }), ok("agent_spawn")]), result([refused("agent_ops", { op: "spawn", kind: "x" }), ok("agent_ops", { op: "spawn", prompt: "p" })])]) assert.equal(pass(f03, r), false);
  // fold / bare align: the guide op is a lookup; a refused align call stays a refusal, its rules attached or not.
  const noRefusal = { not: { toolError: "align" } };
  assert.equal(pass(noRefusal, result([ok("align", { ops: [{ op: "guide" }] })])), true);
  assert.equal(pass(noRefusal, result([{ ...refused("align", { ops: [{ op: "create" }] }), error: "ops[0] (create): title is required\n\nRules for create: ..." }])), false);
  // vis tools in a slim form answer a refusal with a guide section: still a refusal.
  assert.equal(pass({ not: { toolError: "vis_check" } }, result([{ ...refused("vis_check", { kind: "steps" }), error: "kind must be html, svg or wireframe\n\nThe rules for check (vis_guide steps): ..." }])), false);
  assert.equal(pass({ toolCall: { name: "align", args: { "ops[any].op": "change_request" } } }, result([ok("align", { ops: [{ op: "guide", about: "change_request" }] })])), false, "reading change_request's rules is no mark");
});
