/**
 * The settings proof's in-process world: the real app on the scratch agent dir the test file made
 * first (server/testing/scratch-agent-dir.ts), reached as the operator's page reaches it (a loopback
 * caller with the page's cookie, origin and fetch metadata: server/auth-gate.test.ts), with no socket.
 * Test code only.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv } from "./engine.test.helper";

/**
 * The pi models the proof's world offers (`<agent dir>/models.json`, a provider of its own whose models reason),
 * so a pi pick saves through the routes that check pi's list. Its address answers nothing: a place that would
 * call it has its model runtime replaced.
 */
export const PROOF_PI_MODEL = "proof-pi/thinker";
/** Two more of its models: another pick, and one a conversation already runs on before a save. */
export const PROOF_PI_OTHER = "proof-pi/plain";
export const PROOF_PI_BASE = "proof-pi/base";
/** One that sees images (its `input` lists "image"): where a place asks whether a model sees photos. */
export const PROOF_PI_SEER = "proof-pi/seer";
const PROOF_MODELS = {
  providers: {
    "proof-pi": {
      baseUrl: "http://127.0.0.1:9/v1",
      api: "openai-completions",
      apiKey: "proof-key",
      // Every thinking level, so a level set is a level kept (none clamped).
      models: ["thinker", "plain", "base", "seer"].map((id) => ({
        id,
        name: id,
        reasoning: true,
        thinkingLevelMap: { xhigh: "xhigh", max: "max" },
        input: id === "seer" ? ["text", "image"] : ["text"],
        contextWindow: 32000,
        maxTokens: 4000,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      })),
    },
  },
};

/** The app proofEnv built: for a seam that is reached as another caller than the page (a paired peer through the peer
    listener's gate, which hands each request to the app's fetch itself). */
let builtApp: { fetch(req: Request, env?: unknown): Response | Promise<Response> } | null = null;
export function proofApp(): { fetch(req: Request, env?: unknown): Response | Promise<Response> } {
  if (!builtApp) throw new Error("proofApp: proofEnv has not built the app yet");
  return builtApp;
}

/** The port this listener would be bound to: no socket is opened (as server/auth-gate.test.ts). */
const PORT = 47_915;

export async function proofEnv(agentDir: string): Promise<ProofEnv> {
  // Before anything loads pi's model runtime, which reads it once.
  if (!existsSync(join(agentDir, "models.json"))) writeFileSync(join(agentDir, "models.json"), JSON.stringify(PROOF_MODELS));
  const { testApp } = await import("../mesh/app-test-fixtures");
  const app = await testApp();
  builtApp = app;
  const { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } = await import("../auth");
  initAuthToken();
  setAuthPort(PORT);
  const self = `127.0.0.1:${PORT}`;
  const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    for (const [k, v] of Object.entries({ Host: self, Origin: `http://${self}`, "Sec-Fetch-Site": "same-origin", Cookie: `${AUTH_COOKIE}=${sovaToken()}` })) headers.set(k, v);
    if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
    const lower: Record<string, string> = {};
    headers.forEach((v, k) => (lower[k] = v));
    const incoming = { headers: lower, socket: { remoteAddress: "127.0.0.1" }, url: path, method: init.method ?? "GET" };
    return app.fetch(new Request(`http://${self}${path}`, { ...init, headers }), { incoming });
  };
  return { agentDir, request, files: { agentDir, stateDir: join(agentDir, "sova"), browser: pageStorage() } };
}

/**
 * This browser's storage, as the page's own modules (src/lib) read and write it: a stand-in localStorage, installed
 * once as the global the page uses, so a setting kept in the browser is saved and read through the page's own code.
 */
function pageStorage(): Storage {
  const g = globalThis as { localStorage?: Storage };
  if (g.localStorage) return g.localStorage;
  const items = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, String(v)),
  };
  g.localStorage = storage;
  return storage;
}

/** A JSON body for `request`. */
export const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
