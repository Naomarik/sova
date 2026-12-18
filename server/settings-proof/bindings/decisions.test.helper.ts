/**
 * Settings → Decisions, proven (shared/settings/decisions.ts). Saved the way the screen saves: the whole
 * decisions settings as loaded, one field changed, through PUT /api/settings/decisions. The places:
 * - decisions (the checks themselves): who the server's one decision chain asks, in order
 *   (server/decide-runtime.ts decisionRuntime().chain.status(), the chain every feature's check goes
 *   through: attention flags, message labels, reconcile, the merge follow-up);
 * - open-chats: whether a message you type in a chat is labelled (server/message-labeller.ts, driven
 *   through the server's own wiring, server/message-labeller-wiring.ts, with only the decision model
 *   and the session list replaced): only messages sent while the switch is on are;
 * - open-chats, also: a queued message's press, a program's message, a Land press and a button's press are
 *   recorded only while it is on (server/message-labels.ts);
 * - usage: a chat's Time Spent shows Your Messages only while it is on, and the usage view's Time Spent tab
 *   offers Your Messages only while it is on (server/usage-routes.ts, through the usage helper in-process).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { EventEmitter } from "node:events";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import type { DecisionSettings, SessionSummary, WorkerChoice } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_MODEL } from "../harness.test.helper";

/** Save one field of the Decisions form as Save Changes does: the settings as loaded, that field changed. */
async function saveForm(env: ProofEnv, change: (s: DecisionSettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/decisions")).json()) as { settings: DecisionSettings };
  const s = structuredClone(info.settings);
  change(s);
  return env.request("/api/settings/decisions", json("PUT", s));
}

/** A stored Jev key, written by its owner (no check against Jev: the unit tier fetches nothing). */
async function keyed(): Promise<void> {
  (await import("../../decide-secret")).writeJevKey("fake-jev-key".padEnd(24, "x"));
}

/** Who the chain asks now, in order: each provider's id. */
async function asked(): Promise<string[]> {
  return askedBy(await runtime());
}
const runtime = async () => (await import("../../decide-runtime")).decisionRuntime();
const askedBy = (rt: unknown): string[] => (rt as Awaited<ReturnType<typeof runtime>>).chain.status().providers.map((p) => p.id);
/** The server's one runtime, held from before the save: it must follow the next check, not keep what it read first. */
const longLived = { take: runtime, observe: async (rt: unknown) => askedBy(rt) };

let chats = 0;
/** A chat's session file, made before anything is typed in it. */
function openChat(env: ProofEnv): string {
  const dir = join(env.agentDir, "sessions", "--proof-labels--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-label-${++chats}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: new Date().toISOString(), cwd: join(env.agentDir, "proof-cwd") })}\n`);
  return path;
}
/** Type a message in that chat now, then let the labeller run one pass: was it asked to label it? */
async function typedAndLabelled(path: string, env: ProofEnv): Promise<boolean> {
  const sent = Date.now() + 1000;
  const id = `m${sent}`;
  appendFileSync(path, `${JSON.stringify({ type: "message", id, parentId: null, timestamp: new Date(sent).toISOString(), message: { role: "user", timestamp: sent, content: [{ type: "text", text: "make the header smaller" }] } })}\n`);
  const { MessageLabeller } = await import("../../message-labeller");
  const { messageLabellerDeps } = await import("../../message-labeller-wiring");
  const { createFakeProvider } = await import("../../decide-fake");
  const model = createFakeProvider({ id: "jev", reply: { label: { probabilities: { specifying: 0, directing: 0, reworking: 0, asking: 1, unsorted: 0 } } } });
  const row = { id: path, path, cwd: join(env.agentDir, "proof-cwd"), lastActiveAt: new Date(sent).toISOString(), origin: "web", live: null, archived: false } as unknown as SessionSummary;
  const labeller = new MessageLabeller({ ...messageLabellerDeps(), provider: () => model, list: async () => [row], row: async () => row, held: () => true, now: () => sent + 1000 });
  await labeller.tick();
  return model.calls.some((c) => c.purpose === "message-label");
}

let recorded = 0;
/**
 * In a chat already open, a queued message's press, a program's message, a Land press and a button's press,
 * each recorded the way the server records them (server/message-labels.ts): which of them were kept.
 */
async function recordsKept(path: string): Promise<string[]> {
  const ml = await import("../../message-labels");
  const session = path.split("_").pop()!.replace(/\.jsonl$/, "");
  const before = ml.messageLabelStore().read(session);
  const n = ++recorded;
  const now = Date.now();
  ml.recordPress(path, `press-${n}`, now - 5000, now);
  ml.recordProgram(path, `program-${n}`);
  ml.recordLand(session, now + n);
  ml.recordActed(path, `answer ${n}`, now);
  const after = ml.messageLabelStore().read(session);
  return [
    ...(after.presses.size > before.presses.size ? ["press"] : []),
    ...(after.program.size > before.program.size ? ["program"] : []),
    ...(after.lands.length > before.lands.length ? ["land"] : []),
    ...(after.acted.length > before.acted.length ? ["acted"] : []),
  ];
}
const ALL_RECORDS = ["press", "program", "land", "acted"];

/**
 * The usage helper answering in-process, built as the child builds it (server/usage-helper/service.ts) on
 * the scratch agent dir: the route's outer port. A helper made before a save is the long-lived one.
 */
async function usageHelper(env: ProofEnv): Promise<unknown> {
  const { createService } = await import("../../usage-helper/service");
  const { chatStateRoot } = await import("../../state-root");
  const root = join(env.agentDir, "usage-proof", String(++recorded));
  mkdirSync(join(root, "sova"), { recursive: true });
  return createService({ usageRoot: join(root, "usage", "v1"), stateDir: join(root, "sova", "usage-ledger"), pricesPath: join(root, "sova", "model-prices.json"), labelsDir: join(chatStateRoot(), "message-labels"), log: () => {}, prices: { enabled: false } });
}
/** The Time Spent tab as the page loads it (GET /api/usage/time), through that helper: is Your Messages offered? */
async function yourMessagesOffered(helper: unknown, env: ProofEnv): Promise<boolean> {
  const svc = helper as { answer(req: Record<string, unknown>): Promise<unknown> };
  const { setUsageAsker } = await import("../../usage-helper/client");
  setUsageAsker(async (op, params) => ({ status: 200, body: Buffer.from(JSON.stringify(await svc.answer({ ...params, op }))) }));
  try {
    const res = await env.request("/api/usage/time?range=7d");
    if (!res.ok) throw new Error(`GET /api/usage/time: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { messages: { enabled: boolean } }).messages.enabled;
  } finally {
    setUsageAsker(null);
  }
}

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-4-5", effort: "low" };
/** A second claude-code pick that differs from HAIKU in model and effort both. */
const OPUS_HIGH: WorkerChoice = { backend: "claude-code", model: "claude-opus-5-5", effort: "high" };
/** A pi pick (the other branch of server/decide-llm.ts: pi's model runtime, not a `claude` run). */
const PI_MEDIUM: WorkerChoice = { backend: "pi", model: PROOF_PI_MODEL, effort: "medium" };

/**
 * The decision runtime as the server builds it (server/decide-runtime.ts createDecisionRuntime: its own
 * settings and key readers), with only its outer ports faked: Jev unreachable, and `claude` a recording stand-in
 * that answers. One canned check through it: which model and effort the fallback ran, or null if none ran.
 */
type Ran = { backend: string; model: string; effort: string | null };
async function fallbackRuntime(env: ProofEnv): Promise<{ rt: { provider: { decide(r: unknown): Promise<unknown> } }; runs: Ran[] }> {
  const { createDecisionRuntime } = await import("../../decide-runtime");
  const runs: Ran[] = [];
  const at = (args: string[], flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1]! : null);
  // pi's model runtime: every model known, authed and reasoning, each completion recorded with the model and
  // the reasoning it was asked for.
  const runtime = {
    getModel: (provider: string, id: string) => ({ id, provider, reasoning: true }),
    hasConfiguredAuth: () => true,
    completeSimple: async (model: { id: string; provider: string }, _ctx: unknown, options?: { reasoning?: string }) => {
      runs.push({ backend: "pi", model: `${model.provider}/${model.id}`, effort: options?.reasoning ?? "off" });
      return { content: [{ type: "text", text: JSON.stringify({ asks: { p: 0.9 } }) }], stopReason: "stop", usage: { input: 1, output: 1 } };
    },
  };
  const spawn = ((_bin: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => void };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    runs.push({ backend: "claude-code", model: at(args, "--model")!, effort: at(args, "--effort") });
    child.stdin.on("finish", () => {
      child.stdout.end(JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { asks: { p: 0.9 } } }));
      setImmediate(() => child.emit("close", 0));
    });
    child.stdin.resume();
    return child;
  }) as unknown as typeof import("node:child_process").spawn;
  const rt = createDecisionRuntime({
    fetch: (async () => {
      throw new Error("Jev unreachable (the proof's stand-in)");
    }) as unknown as typeof fetch,
    llm: { claudeBin: "claude", spawn, runtime: async () => runtime as never, agentDir: () => env.agentDir },
    callsFile: null,
    log: () => {},
  });
  return { rt, runs };
}
async function fallbackRan(h: Awaited<ReturnType<typeof fallbackRuntime>>): Promise<Ran | null> {
  const before = h.runs.length;
  try {
    await h.rt.provider.decide({ purpose: "attention", state: { assistant_last: "Shall I push?" }, questions: { asks: { type: "boolean", instructions: "Does it ask?" } } });
  } catch {
    // Nobody could answer: nothing ran.
  }
  return h.runs[before] ?? null;
}
/** What a pick runs as: its backend, its model (stored canonical, and handed on as stored) and its effort. */
const ranAs = (v: WorkerChoice | null): Ran | null => (v ? { backend: v.backend, model: v.model, effort: v.effort ?? null } : null);

/** An organization with a project, its reconciler open: made once. */
let reconWorld: Promise<{ orgId: string; projectId: string }> | undefined;
function aReconciler(): Promise<{ orgId: string; projectId: string }> {
  reconWorld ??= (async () => {
    const orgs = await import("../../orgs");
    const { scratchRoot } = await import("../../test-scratch");
    const root = scratchRoot("sova-proof-reconcile-");
    const org = await orgs.createOrg({ name: "Reconcile Proof", dir: join(root, "ws") });
    mkdirSync(join(root, "proj"), { recursive: true });
    const project = await orgs.addProject(org.id, { name: "Reconcile Proof", root: join(root, "proj") });
    return { orgId: org.id, projectId: project.id };
  })();
  return reconWorld;
}
/**
 * The operator asks the project's reconciler to compare its decisions (POST …/reconcile's call): refused while the switch
 * is off, else run (with no provider ready, the run ends at once and records why).
 */
async function reconcileAsked(w: { orgId: string; projectId: string }): Promise<"refused" | "ran"> {
  const { reconcileProject } = await import("../../reconcile");
  try {
    await reconcileProject(w.orgId, w.projectId);
    return "ran";
  } catch (e) {
    if ((e as { status?: number }).status === 409) return "refused";
    throw e;
  }
}

export const DECISIONS_BINDINGS = {
  "decisions.reconcile": {
    save: (v, env) => saveForm(env, (s) => (s.features.reconcile = v)),
    places: {
      "gathering-sessions": {
        seam: "server/reconcile.ts reconcileProject → syncReconcileSwitch → the reconciler statechart",
        observe: async () => reconcileAsked(await aReconciler()),
        expect: (v: boolean) => (v ? "ran" : "refused"),
        // A project's reconciler outlives a save: it goes by the switch at its next request.
        opened: { take: aReconciler, observe: (h) => reconcileAsked(h as { orgId: string; projectId: string }) },
      },
    },
  },
  "decisions.jev": {
    prepare: keyed,
    save: (v, env) => saveForm(env, (s) => (s.jev.enabled = v)),
    places: {
      decisions: { seam: "server/decide-runtime.ts decisionRuntime().chain.status()", observe: asked, expect: (v: boolean) => (v ? ["jev"] : []), opened: longLived },
    },
  },
  "decisions.fallback": {
    prepare: keyed,
    // A Suggested button only puts its pick in the form; Save Changes sends it as any other pick.
    values: [HAIKU, OPUS_HIGH, PI_MEDIUM, null],
    save: (v, env) => saveForm(env, (s) => (s.fallback = v)),
    places: {
      decisions: [
        {
          seam: "server/decide-runtime.ts decisionRuntime().chain.status()",
          observe: asked,
          expect: (v: WorkerChoice | null) => (v ? ["jev", v.backend] : ["jev"]),
          opened: longLived,
        },
        {
          // Jev can't answer: the fallback does, on the backend, model and effort saved (a `claude` run's argv, or
          // the completion pi's runtime is asked for).
          seam: "server/decide-runtime.ts createDecisionRuntime().provider.decide → server/decide-llm.ts claudeArgs, piText",
          observe: async (env) => fallbackRan(await fallbackRuntime(env)),
          expect: ranAs,
          // A runtime made before the save runs the new pick at its next check, not the one it first built.
          opened: { take: fallbackRuntime, observe: (h) => fallbackRan(h as Awaited<ReturnType<typeof fallbackRuntime>>) },
        },
      ],
    },
  },
  "decisions.message-labels": {
    save: (v, env) => saveForm(env, (s) => (s.features.messageLabels = v)),
    places: {
      "open-chats": [{
        seam: "server/message-labeller.ts MessageLabeller.tick over server/message-labeller-wiring.ts",
        observe: (env) => typedAndLabelled(openChat(env), env),
        expect: (v: boolean) => v,
        // A chat already open labels its next message by the switch as it is then.
        opened: { take: async (env) => openChat(env), observe: (h, env) => typedAndLabelled(h as string, env) },
      }, {
        // What tells your messages apart later: kept only while the switch is on.
        seam: "server/message-labels.ts recordPress, recordProgram, recordLand, recordActed",
        observe: (env) => recordsKept(openChat(env)),
        expect: (v: boolean) => (v ? ALL_RECORDS : []),
        opened: { take: async (env) => openChat(env), observe: (h) => recordsKept(h as string) },
      }],
      // The Time Spent tab's Your Messages (server/time-spent-routes.ts readTimeSpent).
      usage: [{
        seam: "server/time-spent-routes.ts readTimeSpent",
        observe: async (env) => {
          const path = openChat(env);
          await typedAndLabelled(path, env);
          const { readTimeSpent } = await import("../../time-spent-routes");
          return (await readTimeSpent(path)).messages !== undefined;
        },
        expect: (v: boolean) => v,
        // A Time Spent view of a chat already open shows its next message by the switch as it is then.
        opened: {
          take: async (env) => openChat(env),
          observe: async (h, env) => {
            await typedAndLabelled(h as string, env);
            return ((await (await import("../../time-spent-routes")).readTimeSpent(h as string)).messages !== undefined);
          },
        },
      }, {
        // The Time Spent tab offers Your Messages only while it is on: the route hands the switch to the helper.
        seam: "server/usage-routes.ts GET /api/usage/time labelsOn → server/usage-helper/service.ts time",
        observe: async (env) => yourMessagesOffered(await usageHelper(env), env),
        expect: (v: boolean) => v,
        // The helper runs for the server's life: one started before the save shows the next load by the new value.
        opened: { take: usageHelper, observe: (h, env) => yourMessagesOffered(h, env) },
      }],
    },
  },
} satisfies Record<string, SettingBinding>;
