import type { Context, Hono } from "hono";
import { isAbsolute } from "node:path";
import type { ExtensionOffers } from "../shared/protocol";
import { READ_AGAIN_ASKS, READ_AGAIN_PER_MINUTE, READ_AGAIN_SCREENS, type ReadAgain, type ReadAgainAsk, type ReadAgainFeed, type ReadAgainPlace } from "../shared/extension-read-again";
import { requestExtension } from "./auth";
import { readExtensionsWithOffers } from "./extensions";

/**
 * POST /api/extensions/read-again {place, session?, project?} (§app.extensions/read-again): an extension says its
 * answer for a place has changed, so no place has to poll it. Its key only, and only for itself. The request carries
 * no content: what follows is that place's own ask, by that place's own rules.
 *
 * A place that keeps an extension's answer listens with onReadAgain. The ones an open page draws reach it as a frame
 * on the session feed (readAgainFeed, published by server/index.ts); src/lib/read-again.ts takes it there.
 */

const SESSION_ID_RE = /^[\w-]{1,100}$/;
const PROJECT_MAX = 4096;
const WINDOW_MS = 60_000;

const listeners = new Set<(r: ReadAgain) => void>();
/** Told of each accepted request. Returns the unsubscribe. */
export function onReadAgain(fn: (r: ReadAgain) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The feed's frame for a request, or null for a place only the server asks. */
export function readAgainFeed(r: ReadAgain): ReadAgainFeed | null {
  if (r.place !== "session-tab") return null;
  return { type: "extension_read_again", extension: r.extension, place: r.place, ...("session" in r && r.session !== undefined ? { session: r.session } : {}) };
}

type AsksDeclared = (extension: string, ask: ReadAgainAsk) => boolean;
let asksDeclared: AsksDeclared | null = null;
/** Set by what reads the `asks` manifest key: whether an active extension declares that one. Until it is, no `asks.*`
    place is one this Sova has. */
export const setReadAgainAsks = (fn: AsksDeclared | null): void => {
  asksDeclared = fn;
};

const isScreen = (p: string): boolean => (READ_AGAIN_SCREENS as readonly string[]).includes(p);
const isAsk = (p: string): p is ReadAgainAsk => (READ_AGAIN_ASKS as readonly string[]).includes(p);

export interface ReadAgainDeps {
  /** What an active extension's `screens` name. */
  screensOf(extension: string): readonly string[];
  now(): number;
}
const DEPS: ReadAgainDeps = {
  screensOf: (id) => (readExtensionsWithOffers().find((e) => e.entry.id === id)?.offers as ExtensionOffers | undefined)?.screens ?? [],
  now: Date.now,
};

/** A body checked: the request, or the sentence that says what is wrong with it. */
export function parseReadAgain(extension: string, body: unknown, screensOf: ReadAgainDeps["screensOf"]): ReadAgain | string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "Expected JSON body { place, session?, project? }";
  const { place, session, project } = body as Record<string, unknown>;
  if (typeof place !== "string" || !(isScreen(place) || isAsk(place))) return "place must be a place an extension adds to that can be read again.";
  if (isAsk(place)) {
    if (session !== undefined) return `${place} takes a project, not a session.`;
    if (project !== undefined && (typeof project !== "string" || !isAbsolute(project) || project.length > PROJECT_MAX)) return "project must be a project's absolute path";
    if (!asksDeclared?.(extension, place)) return `This extension doesn't declare ${place}.`;
    return { extension, place, ...(project !== undefined ? { project } : {}) };
  }
  if (project !== undefined) return `${place} takes a session, not a project.`;
  if (session !== undefined && (typeof session !== "string" || !SESSION_ID_RE.test(session))) return "session must be a session id";
  if (!screensOf(extension).includes(place)) return `This extension doesn't declare ${place}.`;
  return { extension, place: place as Exclude<ReadAgainPlace, ReadAgainAsk>, ...(session !== undefined ? { session } : {}) };
}

export function registerReadAgainRoute(app: Hono<any>, deps: ReadAgainDeps = DEPS): void {
  /** Each extension's current minute: when it began, and how many requests it took. */
  const minutes = new Map<string, { from: number; count: number }>();

  app.post("/api/extensions/read-again", async (c: Context) => {
    const ext = requestExtension(c);
    if (!ext) return c.json({ error: "Only an extension's key asks for its places to be read again (x-sova-token: its key)." }, 403);
    const now = deps.now();
    let m = minutes.get(ext);
    if (!m || now - m.from >= WINDOW_MS || now < m.from) minutes.set(ext, (m = { from: now, count: 0 }));
    if (m.count >= READ_AGAIN_PER_MINUTE) {
      c.header("Retry-After", String(Math.max(1, Math.ceil((m.from + WINDOW_MS - now) / 1000))));
      return c.json({ error: `At most ${READ_AGAIN_PER_MINUTE} a minute. Nothing was read.` }, 429);
    }
    const r = parseReadAgain(ext, await c.req.json().catch(() => null), deps.screensOf);
    if (typeof r === "string") return c.json({ error: `${r.replace(/\.$/, "")}. Nothing was read.` }, 400);
    m.count++;
    for (const fn of [...listeners]) {
      try {
        fn(r);
      } catch (err) {
        console.warn(`[extensions] read again (${ext}, ${r.place}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return c.json({ ok: true }, 200, { "Cache-Control": "no-store" });
  });
}
