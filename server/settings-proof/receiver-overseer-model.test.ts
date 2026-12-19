/**
 * The Overseer on a model turned off in Settings → Models (models.providers-off, models.models-off × overseer). Its
 * start keeps the model it was saved with (server/overseer.ts overseerLoadout reads the policy only when the Overseer's
 * own settings are saved: handoff-overseer.test.ts lists both as outside the record). What follows the policy is its
 * first turn: refused before anything is sent, by the same gate and in the same words as an open chat's next message
 * (server/chat-manager.ts assertModelAllowed, server/model-policy.ts modelDenial), whichever way the turn comes:
 *  - the user's message from the Overseer's page (a client's prompt through its chat handle);
 *  - a brief the server sends it under Brief Me (server/overseer.ts briefOverseer, a send with checkModel);
 *  - the loop's own brief at its check, when something new needs you (server/overseer.ts tick, its send);
 *  - an extension job's end, told by the job watch (server/overseer.ts extJobDeps.send).
 * With the list emptied again, each goes out (the message's request caught at the model's address). Every send the
 * server makes to the Overseer's chat in server/overseer.ts is one of these, and each passes checkModel (a rule below
 * reads them, so a new send is driven here too). The typed message is also the engine's one-place proof of each list at
 * the Overseer (proveOnePlace: each value saved through Settings → Models, the Overseer's own conversation held across
 * the saves); its explorer's spawn waits as pending (pending/models.json). Unit tier: the proof's in-process app and chats in
 * this process; every request is refused before it leaves.
 *
 * Time: about 2.5 s, over the unit tier's 2 s target, and nearly all of it is importing the proof's in-process app
 * (harness.test.helper.ts proofEnv): a test that imports it and in-process chats and does nothing else takes 2.4 to
 * 3.0 s on this machine. Ceiling 5 s.
 */
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import ts from "typescript";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { json, PROOF_PI_MODEL, proofEnv } from "./harness.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { SETTINGS } from "../../shared/settings";
import { type PlaceProof, proveOnePlace, type ProofEnv, type SettingBinding } from "./engine.test.helper";

const offline = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
globalThis.fetch = offline;
await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { ensureOverseer, overseerLoadout, briefOverseer, tickNowForTest, extJobTickForTest } = await import("../overseer");
const { watchExtJob, extJobsFile, readExtJobs, writeExtJobs } = await import("../overseer-ext-jobs");
const { sessionsChanged } = await import("../list-generation");
const { attentionChanged } = await import("../attention-memo");
const { acquireChatHandle } = await import("../chat-handle");
const { until } = await import("../merge-queue/testing/queue-kit");
after(dropScratchAgentDir);

/** The words a refusal by the policy has (server/model-policy.ts modelDenial). */
const TURNED_OFF = "turned off in Settings → Models";
const [PROVIDER] = PROOF_PI_MODEL.split("/") as [string, string];

let env: ProofEnv;
let overseer: string;
let plain: string;

const save = async (id: string, v: unknown) => {
  const r = await ((SERVER_BINDINGS as Record<string, unknown>)[id] as SettingBinding).save(v as never, env);
  assert.ok(r.ok, `${id} = ${JSON.stringify(v)} refused`);
};
/** Save Changes on Settings → Models: the whole policy, one list replaced, as the screen sends it. */
async function policy(key: "disabledProviders" | "disabledModels", list: string[]): Promise<void> {
  const now = (await (await env.request("/api/settings/models")).json()) as Record<string, unknown>;
  const res = await env.request("/api/settings/models", json("PUT", { ...now, disabledProviders: [], disabledModels: [], [key]: list }));
  assert.ok(res.ok, `the policy wasn't saved: ${await res.text()}`);
}

/** Watches the model's address for a request carrying `text`, while `run` goes. */
async function watched(text: string, run: (sent: () => boolean) => Promise<string>): Promise<string> {
  let sent = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/") && (typeof init?.body === "string" ? init.body : await new Request(input, init).text()).includes(text)) sent = true;
    return offline(input, init);
  }) as typeof fetch;
  try {
    return await run(() => sent);
  } finally {
    globalThis.fetch = offline;
  }
}

let sends = 0;
/** A message typed in the chat's page: the refusal's words, or "allowed" (its request reached the model's address, its turn waited out). */
async function typed(path: string): Promise<string> {
  const chat = await acquireChatHandle(path);
  await until(() => !chat.mirror.running, "the chat's earlier turn to end");
  const text = `Go on. (overseer policy ${++sends})`;
  const got: { type: string; message?: string }[] = [];
  const client = { send: (m: { type: string; message?: string }) => void got.push(m) };
  chat.attach(client as never);
  try {
    return await watched(text, async (sent) => {
      chat.clientMessage(client as never, { type: "prompt", text, clientId: `c-${sends}` } as never);
      await until(() => sent() || got.some((m) => m.type === "error"), "the message to go out or be refused");
      const refused = got.find((m) => m.type === "error");
      if (refused) return refused.message ?? "";
      await until(() => !chat.mirror.running, "the message's turn to end");
      return "allowed";
    });
  } finally {
    chat.detach(client as never);
  }
}
/** A brief the server sends the Overseer (Brief Me): the refusal's words, or "allowed". */
async function brief(): Promise<string> {
  const chat = await acquireChatHandle(overseer);
  await until(() => !chat.mirror.running, "the Overseer's earlier turn to end");
  const body = `A session needs you. (overseer policy ${++sends})`;
  return watched(body, async (sent) => {
    try {
      await briefOverseer(body);
    } catch (e) {
      return (e as Error).message;
    }
    await until(sent, "the brief's model request");
    await until(() => !chat.mirror.running, "the brief's turn to end");
    return "allowed";
  });
}

let blockers = 0;
/** A session whose last turn ended in an error, never looked at: something new that needs you (an act item). */
function aBlocker(): void {
  const dir = join(env.agentDir, "sessions", "--overseer-policy-blockers--");
  mkdirSync(dir, { recursive: true });
  const id = `overseer-policy-blocker-${++blockers}`;
  const at = new Date().toISOString();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: dir },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "build it" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", content: [], api: "openai-completions", provider: PROVIDER, model: "thinker", stopReason: "error", errorMessage: "the provider stopped", usage, timestamp: Date.now() } },
  ];
  writeFileSync(join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  // As a session's turn ending tells the server: the list and what needs you are read again.
  sessionsChanged();
  attentionChanged();
}
/** The loop's check (Brief Me) after something new needs you: the refusal's words, or "allowed". */
async function loopBrief(): Promise<string> {
  const chat = await acquireChatHandle(overseer);
  await until(() => !chat.mirror.running, "the Overseer's earlier turn to end");
  aBlocker();
  return watched(`overseer-policy-blocker-${blockers}`, async (sent) => {
    const r = await tickNowForTest({ ignoreGap: true });
    if ("error" in r) return r.error;
    assert.ok(r.briefed.length, "the check briefed nothing: the new blocker wasn't seen");
    await until(sent, "the brief's model request");
    await until(() => !chat.mirror.running, "the brief's turn to end");
    return "allowed";
  });
}
let jobs = 0;
/** An extension job the Overseer watches ends (its watch's pass): the refusal's words its send logged, or "allowed". */
async function jobEnd(): Promise<string> {
  const chat = await acquireChatHandle(overseer);
  await until(() => !chat.mirror.running, "the Overseer's earlier turn to end");
  const job = `policy-job-${++jobs}`;
  // Started long ago: its watch ends at this pass whatever its extension (none here) answers.
  watchExtJob({ extension: "proof-gone", title: "Proof", command: "ext.proof-gone.run", label: "Run", job, toolCallId: `t-${job}`, conversation: overseer, startedAt: 0 });
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  try {
    return await watched(job, async (sent) => {
      await extJobTickForTest();
      const left = readExtJobs(extJobsFile()).jobs.find((j) => j.job === job);
      if (left) {
        assert.ok(left.ended, "the job's watch didn't end");
        const line = logged.find((l) => l.includes("not told yet"));
        // Not told: taken off the watch so the next case starts clean.
        const doc = readExtJobs(extJobsFile());
        writeExtJobs({ ...doc, jobs: doc.jobs.filter((j) => j.job !== job) });
        return line?.replace(/^.*not told yet: /, "") ?? `not told, nothing logged (${logged.join(" | ")})`;
      }
      await until(sent, "the job's end message's model request");
      await until(() => !chat.mirror.running, "the end message's turn to end");
      return "allowed";
    });
  } finally {
    console.warn = warn;
  }
}

before(async () => {
  env = await proofEnv(scratchAgentDir);
  // pi's retry off, so a turn whose request fails ends at once; new chats on the proof's model.
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROVIDER, defaultModel: PROOF_PI_MODEL.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
  await save("overseer.model", PROOF_PI_MODEL);
  await save("overseer.proactivity", "brief");
  // Its memory off: with it on (none stored means on), its engine summarises the turns that go out with a Claude
  // child, which the unit tier refuses. The gate is before memory either way.
  await save("overseer.memory", { on: false, type: "uniichat" });
  overseer = (await ensureOverseer()).path;
  const cwd = join(env.agentDir, "overseer-policy-cwd");
  mkdirSync(cwd, { recursive: true });
  const made = (await (await env.request("/api/sessions", json("POST", { cwd }))).json()) as { path: string };
  plain = made.path;
  // The check's first pass takes what needs you then as already known: made here, so each blocker after it is new. A
  // refused brief leaves its blockers new, so the next pass briefs them with the next one.
  await tickNowForTest({ ignoreGap: true });
  const set = await env.request("/api/sessions/configure", json("POST", { path: plain, model: PROOF_PI_MODEL }));
  assert.ok(set.ok, `the open chat wasn't put on ${PROOF_PI_MODEL}`);
});

describe("the Overseer's first turn follows the model policy as an open chat's does", () => {
  for (const [id, key, list] of [
    ["models.providers-off", "disabledProviders", [PROVIDER]],
    ["models.models-off", "disabledModels", [PROOF_PI_MODEL]],
  ] as const)
    test(`${id}: its model turned off, the Overseer's message and a brief are refused in an open chat's words; on again, both go out`, async () => {
      await policy(key, [...list]);
      // Its start keeps the model (outside the record): the turn is what refuses.
      assert.equal((await overseerLoadout(overseer)).model, PROOF_PI_MODEL);
      const chat = await typed(plain);
      assert.match(chat, new RegExp(TURNED_OFF), "an open chat on the model refuses its next message");
      assert.equal(await typed(overseer), chat, "the Overseer's message: the same refusal");
      assert.equal(await brief(), chat, "a brief to the Overseer: the same refusal");
      assert.equal(await loopBrief(), chat, "the loop's own brief at its check: the same refusal");
      assert.equal(await jobEnd(), chat, "an extension job's end: the same refusal");
      await policy(key, []);
      assert.equal(await typed(overseer), "allowed");
      assert.equal(await brief(), "allowed");
      assert.equal(await loopBrief(), "allowed", "the loop's own brief, the model on again");
      assert.equal(await jobEnd(), "allowed", "an extension job's end, the model on again");
    });
});

/**
 * Every call of a `send` in server/overseer.ts, read from its syntax tree, so the shape of the call can't hide one: a
 * call over several lines, through any handle (`overseer.send`, `chat.send`, `x?.send`, `x["send"]`) or a bare `send(`.
 * Each with its first argument's `checkModel` as written: only a literal `checkModel: true` in an object literal counts.
 */
function sendsIn(file: string): { call: string; checked: boolean }[] {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out: { call: string; checked: boolean }[] = [];
  const named = (e: ts.Expression): boolean =>
    (ts.isIdentifier(e) && e.text === "send") ||
    (ts.isPropertyAccessExpression(e) && e.name.text === "send") ||
    (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression) && e.argumentExpression.text === "send");
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && named(n.expression)) {
      const arg = n.arguments[0];
      const checked =
        !!arg &&
        ts.isObjectLiteralExpression(arg) &&
        arg.properties.some((p) => ts.isPropertyAssignment(p) && p.name.getText(src) === "checkModel" && p.initializer.kind === ts.SyntaxKind.TrueKeyword);
      out.push({ call: `${n.getText(src).replace(/\s+/g, " ").slice(0, 160)} (line ${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1})`, checked });
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return out;
}

test("every send the server makes to the Overseer's chat (server/overseer.ts) passes checkModel, and each is driven above", () => {
  const sends = sendsIn(join(import.meta.dirname, "..", "overseer.ts"));
  // briefOverseer's, the loop's (tick) and the job watch's (extJobDeps.send): a fourth is a new way in, to drive here.
  assert.equal(sends.length, 3, `the Overseer's sends changed:\n${sends.map((s) => s.call).join("\n")}`);
  assert.deepEqual(sends.filter((s) => !s.checked).map((s) => s.call), [], "a send to the Overseer without checkModel: true");
});

/**
 * The engine's one-place proof of each list at the Overseer: its next turn (a message typed in its own conversation,
 * held open across the saves) is refused while its model is off, allowed otherwise. Its loadout's model is unchanged
 * by design (handoff-overseer.test.helper.ts lists both as outside the record); its explorer's spawn waits (pending).
 */
const overseerTurn = (off: (v: string[]) => boolean): PlaceProof<string[], string> => {
  const turn = async () => {
    const said = await typed(overseer);
    return said === "allowed" ? "allowed" : said.includes(TURNED_OFF) ? "refused" : said;
  };
  return {
    seam: "server/overseer.ts overseerLoadout keeps the Overseer's saved model → its conversation's next message, gated by server/chat-manager.ts assertModelAllowed: refused with the policy's words, or sent",
    observe: turn,
    expect: (v) => (off(v) ? "refused" : "allowed"),
    opened: { take: async () => (await acquireChatHandle(overseer), overseer), observe: turn },
  };
};
for (const [id, off] of [
  ["models.providers-off", (v: string[]) => v.includes(PROVIDER)],
  ["models.models-off", (v: string[]) => v.includes(PROOF_PI_MODEL)],
] as const)
  test(`${id} × overseer: the engine's one-place proof (each value saved, the Overseer's next turn, one held across the saves)`, async () => {
    // Its binding without its prepare: that readies the other places (chats, titles, summaries), none of which is this one's.
    const { prepare: _p, ...binding } = (SERVER_BINDINGS as Record<string, SettingBinding<string[]>>)[id]!;
    if (id === "models.providers-off") assert.deepEqual(await proveOnePlace(SETTINGS["models.providers-off"], "overseer", "server/overseer.ts", binding, overseerTurn(off), env), []);
    else assert.deepEqual(await proveOnePlace(SETTINGS["models.models-off"], "overseer", "server/overseer.ts", binding, overseerTurn(off), env), []);
  });
