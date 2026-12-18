/**
 * Settings → Decisions, proven (shared/settings/decisions.ts). Saved the way the screen saves: the whole
 * decisions settings as loaded, one field changed, through PUT /api/settings/decisions. The places:
 * - decisions (the checks themselves): who the server's one decision chain asks, in order
 *   (server/decide-runtime.ts decisionRuntime().chain.status(), the chain every feature's check goes
 *   through: attention flags, message labels, reconcile, the merge follow-up);
 * - open-chats: whether a message you type in a chat is labelled (server/message-labeller.ts, driven
 *   through the server's own wiring, server/message-labeller-wiring.ts, with only the decision model
 *   and the session list replaced): only messages sent while the switch is on are;
 * - usage: a chat's Time Spent shows Your Messages only while it is on.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionSettings, SessionSummary, WorkerChoice } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";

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

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-4-5", effort: "low" };

export const DECISIONS_BINDINGS = {
  "decisions.jev": {
    prepare: keyed,
    save: (v, env) => saveForm(env, (s) => (s.jev.enabled = v)),
    places: {
      decisions: { seam: "server/decide-runtime.ts decisionRuntime().chain.status()", observe: asked, expect: (v: boolean) => (v ? ["jev"] : []), opened: longLived },
    },
  },
  "decisions.fallback": {
    prepare: keyed,
    values: [HAIKU, null],
    save: (v, env) => saveForm(env, (s) => (s.fallback = v)),
    places: {
      decisions: {
        seam: "server/decide-runtime.ts decisionRuntime().chain.status()",
        observe: asked,
        expect: (v: WorkerChoice | null) => (v ? ["jev", "claude-code"] : ["jev"]),
        opened: longLived,
      },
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
      }, { pending: "presses, programs, landings and acted-on messages recorded only while it is on: not yet proven", by: "server/message-labels.ts" }],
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
      }, { pending: "the usage view's labels flag (labelsOn, handed to the usage helper): not yet proven", by: "server/usage-routes.ts" }],
    },
  },
} satisfies Record<string, SettingBinding>;
