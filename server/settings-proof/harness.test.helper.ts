/**
 * The settings proof's in-process world: the real app on the scratch agent dir the test file made
 * first (server/testing/scratch-agent-dir.ts), reached as the operator's page reaches it (a loopback
 * caller with the page's cookie, origin and fetch metadata: server/auth-gate.test.ts), with no socket.
 * Test code only.
 */
import { join } from "node:path";
import type { ProofEnv } from "./engine.test.helper";

/** The port this listener would be bound to: no socket is opened (as server/auth-gate.test.ts). */
const PORT = 47_915;

export async function proofEnv(agentDir: string): Promise<ProofEnv> {
  const { testApp } = await import("../mesh/app-test-fixtures");
  const app = await testApp();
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
  return { agentDir, request, files: { agentDir, stateDir: join(agentDir, "sova") } };
}

/** A JSON body for `request`. */
export const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
