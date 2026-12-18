/**
 * Settings → Decisions, proven (shared/settings/decisions.ts). Saved the way the screen saves: the whole
 * decisions settings as loaded, one field changed, through PUT /api/settings/decisions. The places:
 * - decisions (the checks themselves): who the server's one decision chain asks, in order
 *   (server/decide-runtime.ts decisionRuntime().chain.status(), the chain every feature's check goes
 *   through: attention flags, message labels, reconcile, the merge follow-up);
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import type { DecisionSettings, WorkerChoice } from "../../../shared/protocol";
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
  const { decisionRuntime } = await import("../../decide-runtime");
  return decisionRuntime().chain.status().providers.map((p) => p.id);
}

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-4-5", effort: "low" };

export const DECISIONS_BINDINGS = {
  "decisions.jev": {
    prepare: keyed,
    save: (v, env) => saveForm(env, (s) => (s.jev.enabled = v)),
    places: {
      decisions: { seam: "server/decide-runtime.ts decisionRuntime().chain.status()", observe: asked, expect: (v: boolean) => (v ? ["jev"] : []) },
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
      },
    },
  },
} satisfies Record<string, SettingBinding>;
