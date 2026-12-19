/**
 * A form's route over its transport, as answers rather than throws: a read's JSON, or a write's JSON, or the
 * server's refusal in its own words (`{ error }` of a 4xx), or a failure (no answer, a 5xx). Every FormSpec reads and
 * writes through these, so a refusal reaches the field in the server's words in the page and in the proof alike.
 * No DOM, no Solid.
 */
import type { Transport } from "../../../shared/settings-kit";

export type RouteAnswer<T> = { ok: true; body: T } | { ok: false; outcome: "refused" | "failed"; message: string; status?: number };

/**
 * What a request that got no answer says: Sova's own sentence, as the app's api (src/lib/api.ts `send`) words it.
 * A browser's fetch rejects with a TypeError in its own words ("Failed to fetch", "NetworkError when attempting to
 * fetch resource.", "Load failed"), which never reach a banner.
 */
export const UNREACHABLE = "The Sova server isn't reachable.";

/** What a refusal or a failure says: the body's `error` when it is a sentence, else the status line. */
async function sayOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Not JSON: the status line says it.
  }
  return `${res.status} ${res.statusText}`.trim();
}

/** Send one request of a form's route: GET for a read, a JSON body for a write. */
export async function route<T>(t: Transport, path: string, init?: { method: "PUT" | "POST" | "PATCH" | "DELETE"; body?: unknown }): Promise<RouteAnswer<T>> {
  let res: Response;
  try {
    res = await t(
      path,
      init ? { method: init.method, headers: { "Content-Type": "application/json" }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) } : undefined,
    );
  } catch (err) {
    const said = !(err instanceof TypeError) && err instanceof Error && err.message ? err.message : UNREACHABLE;
    return { ok: false, outcome: "failed", message: said };
  }
  if (res.ok) return { ok: true, body: (await res.json()) as T };
  return { ok: false, outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed", message: await sayOf(res), status: res.status };
}

/** A read that must succeed: its body, or an Error in the answer's words (the form's load error). */
export async function readRoute<T>(t: Transport, path: string): Promise<T> {
  const a = await route<T>(t, path);
  if (!a.ok) throw new Error(a.message);
  return a.body;
}
