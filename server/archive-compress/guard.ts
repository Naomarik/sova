/**
 * A compressed chat is an archived chat Sova only reads (§app.session-list/archive-compression):
 *
 * - **Every read** (a GET or HEAD /api route naming it, by a path in its query: its conversation, a helper's, or any
 *   file its home held) runs unchanged against one private checked copy of the chat (server/archive-compress/read.ts
 *   viewOf: the whole home, or an older chat's files): the request's paths are pointed at the copy, the request runs
 *   in the chat's view (server/archive-compress/view.ts: the shared resolvers take the copy as the chat's own place),
 *   and the copy's paths in its answer are put back as the chat's own. Nothing of the chat is written or unpacked in
 *   place. A copy that doesn't check answers 404 with its sentence.
 * - **Every other request** naming it (by path, a list of paths, or its session id) is refused as any archived
 *   chat's act is: 409, "That session is archived; unarchive it first." (code "archived").
 *
 * The answer's paths are put back by replacing the copy's folder (or each copied file's path) as a string: a copy's
 * path (`<state root>/compressed-reads/<id>/<hash>/…`) can't be part of any other.
 *
 * Left to their own routes: Clean Up (deletes it), a Transport's start (refuses it in its own words), Archive/Unarchive (Unarchive is the one unpack in place, Archive
 * of it is refused), a draft's save (PUT /api/sessions/draft: Sova's draft store, by the chat's id, never its files; the
 * composer's last save as it closes lands after the Archive that compressed it), and the transcript's reads (GET /api/transcript, /api/transcript/tool) and a document's
 * (GET /api/sessions/file), which read through readablePath. Free while nothing is compressed (the store is checked first, from memory).
 */
import type { Context, MiddlewareHandler } from "hono";
import { ARCHIVED_REFUSAL } from "../archived-sessions";
import { resolveSessionPath } from "../paths";
import { CompressedReadError, viewOf } from "./read";
import { compressedAt, compressedChats, compressedRows, type CompressedChat } from "./store";
import { type CompressedView, endView, withView } from "./view";

/** The routes that may name a compressed chat and handle it themselves: Clean Up, Archive/Unarchive, a Transport's
    start, which refuses it with its own sentence ("A compressed chat can't be transported.", §app.transport), and a
    draft's save, which writes only Sova's draft store (server/drafts.ts), never anything of the chat. */
const ALLOWED = new Set(["/api/sessions/cleanup", "/api/sessions/archive"]);
const OWN_ACTS = new Set(["POST /api/transport", "PUT /api/sessions/draft"]);
const READS = new Set(["/api/transcript", "/api/transcript/tool", "/api/sessions/file"]);
/** The one route whose body is raw bytes Sova buffers itself (an image): never read here, its chat is named in its
    query (`?draft=`), which is checked. Every other body is read whatever its Content-Type says: the routes read
    JSON regardless of the header, and a body that isn't JSON names nothing. */
const RAW_BODY = new Set(["POST /api/upload"]);
/** Whole-list acts on a group, whose body lists every member (a compressed one too) and whose route handles each
    member itself: a reorder or relabel (`order`, `labels`: the group's own record, nothing of a chat) and a prompt to
    the group (`members`: each member is checked, a compressed one refused as archived, nothing sent). Their bodies
    are not read for names; their queries are. */
const GROUP_LISTS = [/^PATCH \/api\/session-groups\/[^/]+$/, /^POST \/api\/session-groups\/[^/]+\/prompt$/];
/** How deep a body is walked for names (JSON.parse's own nesting is far below anything a route takes). */
const MAX_DEPTH = 64;

/** Every string in `v` (a parsed body: values, list entries, nested objects' values) that names a compressed chat
    exactly: its id, or a path of one of its files. A text that only mentions one inside longer words names none. */
function namedIn(v: unknown, into: Map<string, CompressedChat>, depth = 0): void {
  if (depth > MAX_DEPTH) return;
  if (typeof v === "string") compressedNamed(v, into);
  else if (Array.isArray(v)) for (const x of v) namedIn(x, into, depth + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v)) namedIn(x, into, depth + 1);
}

/** The chats a request body names, whatever its Content-Type says (the routes read JSON regardless of the header):
    any size, chunked or not. A body that isn't JSON names none, as its route can't read it either. */
export function bodyNames(text: string, into: Map<string, CompressedChat> = new Map()): Map<string, CompressedChat> {
  if (!text) return into;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return into;
  }
  namedIn(parsed, into);
  return into;
}

/** The compressed chat a value names (a session id, or a path of one of its files), if any. */
function compressedOf(raw: string): CompressedChat | undefined {
  if (!raw) return undefined;
  const chats = compressedChats();
  if (Object.hasOwn(chats, raw)) return chats[raw];
  if (!raw.startsWith("/")) return undefined;
  const path = raw.endsWith(".jsonl") ? resolveSessionPath(raw) : raw;
  return path ? compressedAt(path) : undefined;
}

/** The compressed chats `raw` names (a path, a session id, or a list of them: a `paths` body). */
function compressedNamed(raw: unknown, into: Map<string, CompressedChat>): void {
  // Every entry: the 64 KB body cap already bounds the list.
  if (Array.isArray(raw)) for (const r of raw) compressedNamed(r, into);
  else if (typeof raw === "string") {
    const e = compressedOf(raw);
    if (e) into.set(e.id, e);
  }
}

/** True when `raw` names a compressed chat or one of its helpers' files. */
export function namesCompressed(raw: unknown): boolean {
  const m = new Map<string, CompressedChat>();
  compressedNamed(raw, m);
  return m.size > 0;
}

/** `p` (one of the chat's own places) as its copy in `view`, or null when it isn't one. */
function toCopy(view: CompressedView, p: string): string | null {
  const f = view.files.get(p);
  if (f) return f;
  const h = view.home;
  if (!h) return null;
  if (p === h.original) return h.copy;
  return p.startsWith(h.original + "/") ? h.copy + p.slice(h.original.length) : null;
}

/** `text` with every copy path of `view` put back as the chat's own place. */
function toOriginal(view: CompressedView, text: string): string {
  let out = text;
  if (view.home) out = out.split(view.home.copy).join(view.home.original);
  for (const [orig, copy] of view.files) out = out.split(copy).join(orig);
  return out;
}

/** Runs a read of compressed chat `e` in its view: its paths at the copy, the answer's paths as the chat's own. */
async function readThrough(c: Context, e: CompressedChat, next: () => Promise<void>): Promise<Response | void> {
  let held: Awaited<ReturnType<typeof viewOf>>;
  try {
    held = await viewOf(e);
  } catch (err) {
    if (err instanceof CompressedReadError) return c.json({ error: err.message }, 404);
    throw err;
  }
  try {
    const { view } = held;
    const url = new URL(c.req.url);
    let moved = false;
    for (const [k, v] of [...url.searchParams]) {
      const resolved = v.endsWith(".jsonl") ? (resolveSessionPath(v) ?? v) : v;
      const copy = toCopy(view, resolved);
      if (copy) {
        url.searchParams.set(k, copy);
        moved = true;
      }
    }
    if (moved) c.req.raw = new Request(url, c.req.raw);
    try {
      await withView(view, next);
    } finally {
      endView(view);
    }
    const type = c.res.headers.get("content-type") ?? "";
    if (!/json|text/.test(type)) return;
    const body = toOriginal(view, await c.res.text());
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    const { status, statusText } = c.res;
    // Unset first: Hono's setter copies the old answer's headers (its length) onto a new one.
    c.res = undefined as unknown as Response;
    c.res = new Response(body, { status, statusText, headers });
  } finally {
    held.release();
  }
}

export function compressedGuard(): MiddlewareHandler {
  return async (c, next) => {
    if (compressedRows().size === 0 || ALLOWED.has(c.req.path) || OWN_ACTS.has(`${c.req.method} ${c.req.path}`)) return next();
    const read = c.req.method === "GET" || c.req.method === "HEAD";
    if (read && READS.has(c.req.path)) return next();
    const named = new Map<string, CompressedChat>();
    for (const values of Object.values(c.req.queries())) compressedNamed(values, named);
    // Every act's body, read as its route would read it: not only one labelled JSON.
    const route = `${c.req.method} ${c.req.path}`;
    if (!read && !RAW_BODY.has(route) && !GROUP_LISTS.some((r) => r.test(route))) bodyNames(await c.req.raw.clone().text(), named);
    if (named.size === 0) return next();
    if (!read) return c.json({ error: ARCHIVED_REFUSAL, code: "archived" }, 409);
    // One chat per read (a read names the chat it is about); a read naming two compressed chats reads the first.
    return readThrough(c, [...named.values()][0]!, next);
  };
}
