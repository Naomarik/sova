// The projects pages (§app/projects): `#/projects` lists the projects registered on this host (and
// the peers'), `#/projects/<id>` is one project on its Sessions tab, `…/backlog`, `…/spec` (one promise of it,
// `…/spec/<promise>`), `…/requirements`, `…/running-copies`
// (once `…/branches`, which still opens it), `…/merge-queue` (one of its tabs, `…/merge-queue/<tab>`, and one run of it,
// `…/merge-queue[/<tab>]/<run>`), `…/releases`, `…/deploy`, `…/cost` and `…/settings` on its other tabs (Requirements
// only while an organization places it), and
// `…/overseer` is that project's overseer (§app/project-overseer). `?host=<id>` names the peer that
// holds the project (§mesh.remote-sessions/org-pages). Ids are the server's (`prj_…`): plain
// characters that never need encoding, so anything else in the hash is not this route.

import { hostOf, projectHostOf, sessionHrefOn } from "./mesh";

const ID_RE = /^[A-Za-z0-9_-]+$/;

/** A project page's tabs, in their order; Sessions is the bare address. Requirements exists only while placed. */
export const PROJECT_TABS = ["sessions", "backlog", "spec", "requirements", "running-copies", "merge-queue", "releases", "deploy", "cost", "settings"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
/** Each tab's label on the strip. */
export const TAB_LABEL: Record<ProjectTab, string> = {
  sessions: "Sessions",
  backlog: "Backlog",
  spec: "Spec",
  requirements: "Requirements",
  "running-copies": "Running Copies",
  "merge-queue": "Merge Queue",
  releases: "Releases",
  deploy: "Deploy",
  cost: "Cost",
  settings: "Settings",
};
/** Running Copies was Branches: its old address (links the server writes, bookmarks) still opens it. */
const TAB_ALIASES: Record<string, Exclude<ProjectTab, "sessions">> = { branches: "running-copies" };

/**
 * The Merge Queue tab's own tabs, by the word each takes in the address; the first, Ready to land, is the bare
 * `…/merge-queue`. A run opened from a tab keeps that tab's word before its id, so Back to Queue returns there. The
 * words are fixed and carry no `_`, so none is ever a run's id (`mr_…`). A new tab adds its word here.
 */
export const QUEUE_TABS = ["ready", "needs-you", "with-its-chat", "waiting-on-host", "held", "landed", "dry-runs", "queue-chats"] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];
const QUEUE_TAB_WORDS: readonly string[] = QUEUE_TABS.slice(1);
const isQueueTab = (s: string): s is QueueTab => (QUEUE_TABS as readonly string[]).includes(s);

/**
 * The queue screen (§app.merge-queue/explainer): `#/projects/<pid>/pipeline[/<view>[/<item>]]` for the merge queue and
 * `#/projects/<pid>/pipeline/releases[/<view>[/<item>]]` for releases, the same views over each. `item`: the run,
 * branch or release the view has open. The first view of each scope is the bare address.
 */
export const PIPELINE_VIEWS = { queue: ["setup", "runs", "stories", "proposal", "history"], releases: ["setup", "releases", "branches", "proposal", "history"] } as const;
export type PipelineScope = keyof typeof PIPELINE_VIEWS;
export type PipelineView = (typeof PIPELINE_VIEWS)[PipelineScope][number];
export interface PipelineAt {
  scope: PipelineScope;
  view: PipelineView;
  item?: string;
}
const ITEM_RE = /^[A-Za-z0-9._~%-]+$/;

export type ProjectsRoute =
  | { kind: "list" }
  /** No tab = Sessions. */
  | { kind: "project"; projectId: string; tab?: Exclude<ProjectTab, "sessions">; host?: string; /** On the Merge Queue tab: one run's page. */ run?: string; /** On the Merge Queue tab: which of its tabs (absent: Ready to land). On a run's page: the tab it was opened from. */ queueTab?: QueueTab; /** The queue screen, on the Merge Queue tab (scope queue) or the Releases tab (scope releases). */ pipeline?: PipelineAt; /** On the Spec tab: the promise it has open, by the id its spec gives it. */ promise?: string }
  | { kind: "overseer"; projectId: string; host?: string };

export const PROJECTS_HREF = "#/projects";

/** The route, with the project's host when the hash names one (`…?host=<id>`, never on the list). */
export function projectsRouteFromHash(hash: string): ProjectsRoute | null {
  const q = /^(#\/projects\/[^?]+)\?host=([^&]*)$/.exec(hash);
  if (!q) return hashRoute(hash);
  let host = "";
  try {
    host = decodeURIComponent(q[2]!);
  } catch {
    return null;
  }
  const r = hashRoute(q[1]!);
  return host && r && r.kind !== "list" ? { ...r, host } : null;
}

function pipelineRoute(hash: string): ProjectsRoute | null | undefined {
  const p = /^#\/projects\/([^/]+)\/pipeline((?:\/[^/]+){0,3})\/?$/.exec(hash);
  if (!p) return undefined;
  if (!ID_RE.test(p[1]!)) return null;
  const parts = p[2]!.split("/").filter(Boolean);
  const scope: PipelineScope = parts[0] === "releases" ? "releases" : "queue";
  if (scope === "releases") parts.shift();
  const views: readonly string[] = PIPELINE_VIEWS[scope];
  const view = (parts[0] ?? views[0]) as PipelineView;
  if (!views.includes(view) || parts.length > 2) return null;
  const item = parts[1];
  if (item !== undefined && !ITEM_RE.test(item)) return null;
  return { kind: "project", projectId: p[1]!, tab: scope === "releases" ? "releases" : "merge-queue", pipeline: { scope, view, ...(item ? { item: decodeURIComponent(item) } : {}) } };
}

function hashRoute(hash: string): ProjectsRoute | null {
  if (hash === PROJECTS_HREF || hash === `${PROJECTS_HREF}/`) return { kind: "list" };
  const pipe = pipelineRoute(hash);
  if (pipe !== undefined) return pipe;
  const m = /^#\/projects\/([^/]+)(?:\/(backlog|spec|requirements|running-copies|branches|merge-queue|releases|deploy|cost|settings|overseer))?(?:\/([^/]+))?(?:\/([^/]+))?\/?$/.exec(hash);
  if (!m || !ID_RE.test(m[1]!)) return null;
  const projectId = m[1]!;
  // Two tabs have pages under them. The Spec tab: one promise, by its id as one encoded segment (an id holds `/`).
  if (m[2] === "spec" && m[3] !== undefined) {
    if (m[4] !== undefined || !ITEM_RE.test(m[3])) return null;
    const promise = decoded(m[3]);
    return promise ? { kind: "project", projectId, tab: "spec", promise } : null;
  }
  // The Merge Queue tab: one of its tabs by its word, one run by its id, or both (a run opened from that tab).
  if (m[3] !== undefined) {
    if (m[2] !== "merge-queue") return null;
    // `ready` names Ready to land, whose address is the bare one: it is read as no tab (canonicalProjectHash drops it).
    const word = QUEUE_TAB_WORDS.includes(m[3]) ? (m[3] as QueueTab) : undefined;
    const named = word !== undefined || m[3] === "ready";
    if (!named && m[4] !== undefined) return null;
    const run = named ? m[4] : m[3];
    if (run !== undefined && (!ID_RE.test(run) || isQueueTab(run))) return null;
    return { kind: "project", projectId, tab: "merge-queue", ...(word ? { queueTab: word } : {}), ...(run ? { run } : {}) };
  }
  if (m[2] === undefined) return { kind: "project", projectId };
  if (m[2] === "overseer") return { kind: "overseer", projectId };
  return { kind: "project", projectId, tab: TAB_ALIASES[m[2]] ?? (m[2] as Exclude<ProjectTab, "sessions">) };
}

/** A segment's text, or null when its escapes are not text. */
function decoded(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** A typed or pasted `…/merge-queue/ready[/<run>]` as its one address, the bare `…/merge-queue[/<run>]`, and a tab's
    old address (`…/branches`) as its new one; null when the hash is already canonical. */
export function canonicalProjectHash(hash: string): string | null {
  const to = hash
    .replace(/^(#\/projects\/[^/?]+\/merge-queue)\/ready(?=[/?]|$)/, "$1")
    .replace(/^(#\/projects\/[^/?]+\/)([a-z-]+)(?=\/?(?:\?|$))/, (all, head: string, word: string) => (TAB_ALIASES[word] ? head + TAB_ALIASES[word] : all));
  return to === hash ? null : to;
}

/** An address inside project `id`'s pages; a project on a peer carries its host, so a reload opens it there. */
const onHost = (id: string, tail: string): string => {
  const host = projectHostOf(id);
  return `${PROJECTS_HREF}/${id}${tail}${host ? `?host=${encodeURIComponent(host)}` : ""}`;
};
export const projectHref = (projectId: string): string => onHost(projectId, "");
/** Project `id`'s page on a host the caller already knows (a session's: `hostOf(path)`; null is this one), whether
    or not any list has placed the project there yet. */
export const projectHrefOn = (host: string | null, projectId: string): string => `${PROJECTS_HREF}/${projectId}${host ? `?host=${encodeURIComponent(host)}` : ""}`;
/** One tab of a project's page; Sessions is the bare project address. */
export const projectTabHref = (projectId: string, tab: ProjectTab): string => onHost(projectId, tab === "sessions" ? "" : `/${tab}`);
/** One of the Merge Queue tab's tabs; Ready to land is the bare tab address. */
export const mergeQueueTabHref = (projectId: string, tab: QueueTab = "ready"): string => onHost(projectId, `/merge-queue${tab === "ready" ? "" : `/${tab}`}`);
/** One run of a project's merge queue: its steps, why each ran, and their logs. `from`: the queue's tab it is opened
    from, which its Back to Queue returns to (absent or Ready to land: the bare run address). */
export const mergeRunHref = (projectId: string, run: string, from?: QueueTab): string => onHost(projectId, `/merge-queue${from && from !== "ready" ? `/${from}` : ""}/${run}`);
/** One promise open on a project's Spec tab. Its id is the spec's own text: encoded whole, so it stays one segment. */
export const specPromiseHref = (projectId: string, promise: string): string => onHost(projectId, `/spec/${encodeURIComponent(promise)}`);
export const projectOverseerHref = (projectId: string): string => onHost(projectId, "/overseer");
/** The queue screen at one view of one scope, with an item open in it. */
export const pipelineHref = (projectId: string, scope: PipelineScope = "queue", view?: PipelineView, item?: string): string => {
  const first = PIPELINE_VIEWS[scope][0];
  const v = view && (item || view !== first) ? `/${view}` : "";
  return onHost(projectId, `/pipeline${scope === "releases" ? "/releases" : ""}${v}${item ? `/${encodeURIComponent(item)}` : ""}`);
};
/** A session a project's page links to, on the host that holds it: a peer's listed session by its
    path, else the project's own host (a session its page names before any list does). */
export const projectSessionHref = (projectId: string, path: string): string => sessionHrefOn(hostOf(path) ?? projectHostOf(projectId), path);
