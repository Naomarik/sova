import type { SessionSummary } from "../../shared/protocol";
import { isMainThread, isOrdinarySession, isOrgSession, isProjectOwned } from "./regions";

/**
 * Whether the session list may keep a row's old summary object. `reuseUnchanged` (App.tsx) keeps
 * the previous object for an unchanged row so <For> updates the list in place and focus survives;
 * a field left out of the comparison is a field whose change never reaches the screen until a
 * reload (the unread dot that never cleared). So every field is listed here, and the type makes
 * a field added to SessionSummary later a compile error until it is: compared (deeply), or
 * exempt with the reason it can't matter.
 */
const FIELDS: { [K in keyof Required<SessionSummary>]: "compare" | { exempt: string } } = {
  id: "compare",
  path: "compare",
  cwd: "compare",
  title: "compare",
  originalTitle: "compare",
  titleBy: "compare",
  fixedName: "compare",
  createdAt: "compare",
  lastActiveAt: "compare",
  model: "compare",
  outlineNow: "compare",
  outlineGist: "compare",
  outlineAt: "compare",
  outlineTopics: "compare",
  context: "compare",
  live: "compare",
  workers: "compare",
  workerSession: "compare",
  workerOf: "compare",
  busy: "compare",
  chat: "compare",
  jobsRunning: "compare",
  origin: "compare",
  archived: "compare",
  scratch: "compare",
  compressed: "compare",
  moved: "compare",
  align: "compare",
  alignOpen: "compare",
  differencesCard: "compare",
  groupId: "compare",
  parent: "compare",
  parentId: "compare",
  target: "compare",
  remoteCwd: "compare",
  draftPreview: "compare",
  hasDraft: "compare",
  overseer: "compare",
  baton: "compare",
  projectOverseer: "compare",
  org: "compare",
  folderOrg: "compare",
  project: "compare",
  profile: "compare",
  queueChat: "compare",
  checkChat: "compare",
  activity: "compare",
  pendingDialogs: "compare",
  seenAt: { exempt: "Nothing renders it (`unread`, which does, is compared); it moves at every open and close of any tab, and a new row object would re-mount the row for nothing." },
  unread: "compare",
  unreadReplies: "compare",
  turnError: "compare",
  signals: "compare",
  workerSignals: "compare",
  tags: "compare",
  labels: "compare",
  readiness: "compare",
  branches: "compare",
};

export const COMPARED_FIELDS = (Object.keys(FIELDS) as (keyof SessionSummary)[]).filter((k) => FIELDS[k] === "compare");
export const EXEMPT_FIELDS = (Object.keys(FIELDS) as (keyof SessionSummary)[]).filter((k) => FIELDS[k] !== "compare");

/** Plain-JSON deep equality (the summary is JSON off the wire). */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** True when nothing a row can show differs: every compared field, deeply. */
export const sameSummary = (a: SessionSummary, b: SessionSummary): boolean => COMPARED_FIELDS.every((k) => same(a[k], b[k]));

/** Keeps the previous object for unchanged rows so <For> updates the list in place (focus survives).
    When no row changed and none moved, it hands back `prev` itself, so a memo or signal holding the
    list sees no change at all and nothing downstream re-runs. */
export function reuseUnchanged(next: SessionSummary[], prev: SessionSummary[] | undefined): SessionSummary[] {
  if (!prev) return next;
  const old = new Map(prev.map((s) => [s.path, s]));
  const out = next.map((s) => {
    const o = old.get(s.path);
    return o && sameSummary(o, s) ? o : s;
  });
  return out.length === prev.length && out.every((s, i) => s === prev[i]) ? prev : out;
}

// ---- Row deltas (the session feed's `rows` frames, §app.decisions/push) -----------------------
// Imported by the server too (server/session-feed.ts): stays DOM- and Solid-free.

/** What of a row a delta compares: every compared field, in COMPARED_FIELDS order, as JSON.
    A row and its JSON round trip give the same key, so the server and a tab agree on it. */
export function rowKey(s: SessionSummary): string {
  const o: Record<string, unknown> = {};
  for (const k of COMPARED_FIELDS) if (s[k] !== undefined) o[k] = s[k];
  return JSON.stringify(o);
}

/** 32-bit FNV-1a over UTF-16 code units. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const keys = new WeakMap<SessionSummary, { key: string; hash: number }>();

/** A row's key and its hash (path and key), cached per row object: an unchanged row object is never
    stringified twice. */
export function rowEntry(s: SessionSummary): { key: string; hash: number } {
  let e = keys.get(s);
  if (!e) {
    const key = rowKey(s);
    e = { key, hash: fnv1a(`${s.path}\n${key}`) };
    keys.set(s, e);
  }
  return e;
}

/** The order-free digest of a list (`rows_check`): the 32-bit sum of its rows' hashes, as hex. */
export function rowsDigest(rows: Iterable<SessionSummary>): string {
  let sum = 0;
  for (const s of rows) sum = (sum + rowEntry(s).hash) >>> 0;
  return sum.toString(16);
}

/** The list order of GET /api/sessions (server/sessions-index.ts sorts with it): newest activity
    first, the path breaking a tie, so a tab merging deltas orders rows exactly as a full read does. */
export function byActivity(a: SessionSummary, b: SessionSummary): number {
  return b.lastActiveAt.localeCompare(a.lastActiveAt) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

/** The list version header of GET /api/sessions: `<epoch>:<version>`. */
export const LIST_VERSION_HEADER = "X-Sova-List-Version";
/** On a list answered from the server's saved copy, right after its start: `1`. */
export const LIST_SAVED_HEADER = "X-Sova-List-Saved";
/** The query flag (`saved=1`) by which a window's first read says it may take that saved copy. */
export const LIST_SAVED_QUERY = "saved";

/**
 * Whether a row is in a window's first read (GET /api/sessions?scope=open): every live row (a live archived chat
 * stays on top, §app.session-list/regions-top-and-archive), and every other row that isn't a worker's own session
 * (never a sidebar row, and most of the list) and isn't archived, unless an organization or a project owns it (their
 * regions and the overview's project cards show those). The held-back rows come with a full read, when something needs
 * them. The server's scope, its counts and the feed's `open` digest all read this, and so does the page following
 * the feed's deltas.
 */
export const inOpenScope = (s: Pick<SessionSummary, "archived" | "live" | "workerSession" | "org" | "project">): boolean =>
  s.live !== null || (s.workerSession !== true && (s.archived !== true || isOrgSession(s) || isProjectOwned(s)));

/** What a window holding only the open scope can't count from its rows, over the WHOLE list: `archive`, the held-back
    rows the sidebar's Archive counts (isOrdinarySession); `main`, the held-back main threads (isMainThread); `folders`,
    the distinct folders of those that no open-scope main thread is in. The open rows' own counts plus `main` and
    `folders` are the overview's sessions and folders over every row. */
export function archivedGlance(rows: Iterable<SessionSummary>): { archive: number; main: number; folders: number } {
  let archive = 0;
  let main = 0;
  const openCwds = new Set<string>();
  const heldCwds = new Set<string>();
  for (const s of rows) {
    const mainThread = isMainThread(s);
    if (inOpenScope(s)) {
      if (mainThread) openCwds.add(s.cwd);
      continue;
    }
    if (isOrdinarySession(s)) archive++;
    if (mainThread) {
      main++;
      heldCwds.add(s.cwd);
    }
  }
  let folders = 0;
  for (const cwd of heldCwds) if (!openCwds.has(cwd)) folders++;
  return { archive, main, folders };
}

/** GET /api/sessions?scope=open: archivedGlance's `archive`, the held-back rows the Archive counts. */
export const ARCHIVED_COUNT_HEADER = "X-Sova-Archived-Count";
/** GET /api/sessions?scope=open: archivedGlance's `main` and `folders`, as `<main>,<folders>`. */
export const ARCHIVED_GLANCE_HEADER = "X-Sova-Archived-Glance";

export function parseListVersion(v: string | null | undefined): { epoch: string; version: number } | null {
  const m = v ? /^([A-Za-z0-9_-]+):(\d+)$/.exec(v) : null;
  return m ? { epoch: m[1]!, version: Number(m[2]) } : null;
}
