// Run: pnpm test server/model-instructions-starts.test.ts. Who gets the instructions per model, for the starts whose
// functions need the server's own process: a schedule's and an automation's session, the Transport agent's chat, and a
// Lookbook's two kinds of session. Real chats in this process, only the model a script; what is read is the prompt a
// request carries, first and again once the chat was closed and opened from its file. Every other start is in
// model-instructions-starts.integration.test.ts, over a whole server.
import { dropScratchAgentDir, scratchAgentDir as agentDir } from "./testing/scratch-agent-dir"; // first: before any product module
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkerHost, WorkerSpec, WorkerStart } from "../shared/chat-runtime";
import { piSession } from "./harness/pi/testing/handle";
import { SCRIPTED_MODEL, ScriptedModel, scriptedModelsJson } from "./harness/pi/testing/scripted-model";

const MODEL = `${SCRIPTED_MODEL.provider}/${SCRIPTED_MODEL.id}`;
const cwd = join(agentDir, "cwd");
for (const d of [cwd, join(agentDir, "sessions", "live"), join(agentDir, "sova")]) mkdirSync(d, { recursive: true });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: SCRIPTED_MODEL.provider, defaultModel: SCRIPTED_MODEL.id, retry: { enabled: false } }));
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 } };
writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...half, id: "plain", label: "Plain" }] }));
globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch; // no request leaves this process

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, modelInstructionsStamped, setWorkerSpec } = await import("./chat-manager");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { statingOwnNumber } = await import("./wire-gate");
const { createAutomationSession, createScheduledSession } = await import("./automation-session");
const { liveAgentDeps } = await import("./transport/agent-wire");
const { specFor } = await import("./design/batch");
const { realCoordinatorSpec } = await import("./design/coordinator");
const { DESIGN_MIXED_DIRECTION } = await import("../pi-config/extensions/mode/design-guide.ts");
const { createSessionFile } = await import("./harness/pi/state");
const { canonicalPath } = await import("./paths");
const { saveModelInstructions } = await import("./model-instructions");
const { DEFAULT_LIMITS } = await import("../shared/profiles");

after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});
assert.equal(saveModelInstructions({ models: { [MODEL]: { main: "TEXT-FOR-MAIN-CHATS", subagents: "TEXT-FOR-SUBAGENTS" } } }).status, 200);

/** How often each text is in the prompt of the next request the chat of `path` makes: [Main chat, Subagents]. */
async function textsIn(path: string): Promise<[number, number]> {
  const chat = await acquireChat(path, true);
  for (let i = 0; i < 400 && chat.harness.isRunning(); i++) await new Promise((r) => setTimeout(r, 25)); // its start's own message
  const model = new ScriptedModel();
  model.attach(piSession(chat));
  await chat.acceptPrompt("hi", undefined, "server").turn;
  assert.equal(model.calls.length, 1, "the control: one request was read");
  const messages = (model.calls[0]!.context as { messages: { role: string; sections?: Record<string, string | null> }[] }).messages;
  const sections = new Map<string, string>();
  for (const m of messages) if (m.role === "system") for (const [k, v] of Object.entries(m.sections ?? {})) v === null ? sections.delete(k) : sections.set(k, v);
  const prompt = [...sections.values()].join("\n\n");
  assert.ok(prompt.length > 200, "the control: it has a prompt");
  return [prompt.split("TEXT-FOR-MAIN-CHATS").length - 1, prompt.split("TEXT-FOR-SUBAGENTS").length - 1];
}
/** The same twice: as started, and opened again from its file. */
async function bothTimes(path: string): Promise<[number, number][]> {
  const first = await textsIn(path);
  await disposeHeldChat(path, "test: reopen");
  return [first, await textsIn(path)];
}

const request = statingOwnNumber(app);
/** The fork route's answer for a copy of the chat through its last whole reply. */
const askFork = async (path: string) => {
  const entries = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; message?: { role: string; stopReason?: string } });
  const entryId = entries.reverse().find((e) => e.message?.role === "assistant" && e.message.stopReason === "stop")!.id;
  return request("/api/sessions/fork", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path, entryId }) });
};
const forkOf = async (path: string) => {
  const res = await askFork(path);
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { path: string }).path;
};
const permissions = { remove: [], grant: [], oneAtATime: false, limits: { ...DEFAULT_LIMITS } };

test("a session a schedule or an automation starts has the Main chat text", async () => {
  const made = {
    "a schedule": await createScheduledSession(request, cwd, { source: "user", id: "plain" }, "Go.", "Nightly"),
    "an automation": await createAutomationSession(request, cwd, { id: "nightly", label: "Nightly", when: "", triggers: [], playbook: "nightly", session: "long-running", settings: {}, permissions }, "Go.", "Nightly"),
  };
  for (const [what, r] of Object.entries(made)) {
    assert.ok(r.ok, `${what}: ${JSON.stringify(r)}`);
    assert.deepEqual(await bothTimes(r.path), [[1, 0], [1, 0]], what);
  }
});

test("the Transport agent's chat has neither text", async () => {
  const scope = { version: 1, state: "on", workspaceRoot: cwd, writableRoots: [cwd] };
  const { path } = await liveAgentDeps(app).startChat({ cwd, title: "Transport", prompt: "Set it up.", model: MODEL, thinking: "off", tid: "tr_test", scope } as never);
  assert.deepEqual(await bothTimes(path), [[0, 0], [0, 0]]);
  // Its scope is recorded under its own id, so nothing but the mark tells a fork of it.
  const fork = await forkOf(path);
  const again = await forkOf(fork);
  for (const [what, p] of [["its fork", fork], ["that one's", again]] as const) assert.deepEqual(await bothTimes(p), [[0, 0], [0, 0]], what);
});

test("a Lookbook's designers and its Creative Director have neither text", async () => {
  const parent = { sessionId: "p", path: join(agentDir, "p.jsonl") };
  const specs = {
    "a designer": specFor(parent as never, { label: "A", direction: DESIGN_MIXED_DIRECTION.name, model: MODEL, route: "tool", vision: false, effort: null } as never, cwd, "none"),
    "the Creative Director": realCoordinatorSpec(parent as never, cwd, MODEL, "You direct."),
  };
  for (const [what, spec] of Object.entries(specs)) {
    // As the host each is started through hands it over, and as its record keeps it.
    const starts: WorkerStart[] = [];
    await modelInstructionsStamped({ start: async (r: WorkerStart) => (starts.push(r), {}) } as unknown as WorkerHost).start({ key: "k", spec, session: { new: { dir: "/d" } }, task: null });
    const path = canonicalPath(createSessionFile({ cwd, seed: [] }).path);
    setWorkerSpec(path, JSON.parse(JSON.stringify(starts[0]!.spec)) as WorkerSpec);
    assert.deepEqual(await bothTimes(path), [[0, 0], [0, 0]], what);
    const res = await askFork(path);
    assert.deepEqual([res.status, await res.json()], [400, { error: "Subagent sessions cannot be forked." }], `${what}: never forked`);
  }
});

test("a Setup build whose session file couldn't be made at first still carries its job when it is tried again", async (t) => {
  const { registerBuildEffects, setBuildSessionMakerForTest } = await import("./build-loadout");
  const { expectJob } = await import("./chat-job");
  const { markOwned } = await import("./write-guard");
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-mi-project-"))); // a project never lives in Sova's own state
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const res = await request("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "P", root }) });
  const made = (await res.json()) as { project: { id: string } };
  assert.ok(made.project, JSON.stringify(made));
  const projectId = made.project.id;
  type Effect = (e: { sessionId: string }) => Promise<unknown>;
  const effects = new Map<string, Effect>();
  const sessionId = "01a2b3c4-0000-7000-8000-0000000000b1";
  // Of kind operator-coding, as the Setup chat's build is: nothing but the note under its id names the job.
  registerBuildEffects({ effects: { register: (name: string, run: Effect) => void effects.set(name, run) }, sessions: () => [], data: () => ({ projectId, sessionId, kind: "operator-coding", worktree: "later", model: MODEL }) } as never, "test");
  const seeds: unknown[] = [];
  setBuildSessionMakerForTest(async (at, id, seed) => {
    seeds.push(seed?.map(([kind, value]) => [kind.type, value]));
    if (seeds.length === 1) throw new Error("no room on the disk");
    const path = canonicalPath(createSessionFile({ cwd: at, id, seed: seed ?? [] }).path);
    markOwned(path);
    return path;
  });
  try {
    expectJob(sessionId, "setup");
    await assert.rejects(effects.get("make-worktree")!({ sessionId: "b" }), /no room/);
    await effects.get("make-worktree")!({ sessionId: "b" });
    const job = [["sova-chat-job", { v: 1, job: "setup" }]];
    assert.deepEqual(seeds, [job, job]);
  } finally {
    setBuildSessionMakerForTest(null);
  }
});
