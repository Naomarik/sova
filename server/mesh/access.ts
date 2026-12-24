import { chmodSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { COMMANDS } from "../../shared/commands-catalog";
import { EVENTS_PATH } from "../../shared/events";
import { grantCaps, MESH_CAPS, MESH_PRESETS, type MeshAccessFile, type MeshCap, type MeshGrant } from "../../shared/mesh-access";
import { stateRoot } from "../state-root";
import { isLanNodeId } from "./lan-cert";
import { judgedPath } from "./paths";

// Per-peer grants (§mesh.peers/grants): `<state root>/mesh-access.json`, what each peer may see and
// do on THIS host. The peer listener asks `allows` after the identity check, and this host's own
// pushes ask `mayShareWith` before calling a peer. Only a MISSING file is today's behaviour (every
// peer `full`); a file that exists but can't be read or parsed fails CLOSED (hello only), unlike
// peers.json, which turns the mesh off. Keyed by node identity, so a peer's id can be renamed
// without losing its grant.

/** What a request needs: a capability, `hello` (presence, or a broken file), or `full` (every cap). */
/** `never`: a socket the peer listener never serves, whatever the grant (/ws/events, §app.events/listeners). */
export type Need = MeshCap | "hello" | "full" | "sync.docs" | "never" | "ticket";

export type AccessRead = { kind: "missing" } | { kind: "ok"; file: MeshAccessFile } | { kind: "error"; error: string };

export const accessFile = (): string => join(stateRoot(), "mesh-access.json");

const LOGIN_KEY_RE = /^(?:pi|claude):[A-Za-z0-9._@:-]{1,128}$/;

/** Validate a whole access document. Every error is fatal (the caller fails closed on it). */
export function validateAccess(raw: unknown): { file: MeshAccessFile } | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "expected an object" };
  const r = raw as Record<string, unknown>;
  if (r.version !== 1) return { error: `unsupported version ${JSON.stringify(r.version)}` };
  const peersRaw = r.peers ?? {};
  if (typeof peersRaw !== "object" || peersRaw === null || Array.isArray(peersRaw)) return { error: "peers must be an object" };
  const peers: Record<string, MeshGrant> = {};
  for (const [node, g] of Object.entries(peersRaw)) {
    if (!node || node.length > 128) return { error: `peers: bad node id ${JSON.stringify(node)}` };
    const v = validateGrant(g);
    if ("error" in v) return { error: `peers[${JSON.stringify(node)}]: ${v.error}` };
    peers[node] = v.grant;
  }
  return { file: { version: 1, peers } };
}

/** One grant, strictly. */
export function validateGrant(raw: unknown): { grant: MeshGrant } | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "a grant is an object" };
  const g = raw as Record<string, unknown>;
  if (!(MESH_PRESETS as readonly unknown[]).includes(g.preset)) return { error: `preset must be one of ${MESH_PRESETS.join(", ")}` };
  const grant: MeshGrant = { preset: g.preset as MeshGrant["preset"] };
  if (g.caps !== undefined) {
    if (typeof g.caps !== "object" || g.caps === null || Array.isArray(g.caps)) return { error: "caps must be an object" };
    const caps: Partial<Record<MeshCap, boolean>> = {};
    for (const [k, v] of Object.entries(g.caps)) {
      if (!(MESH_CAPS as readonly string[]).includes(k)) return { error: `caps.${k} is not a capability` };
      if (typeof v !== "boolean") return { error: `caps.${k} must be true or false` };
      caps[k as MeshCap] = v;
    }
    if (Object.keys(caps).length) grant.caps = caps;
  }
  if (g.logins !== undefined) {
    if (!Array.isArray(g.logins) || g.logins.some((k) => typeof k !== "string" || !LOGIN_KEY_RE.test(k))) return { error: "logins must be a list of login keys" };
    if (new Set(g.logins).size !== g.logins.length) return { error: "logins lists a login twice" };
    grant.logins = [...(g.logins as string[])].sort();
  }
  return { grant };
}

/** The file, parsed and validated. */
export function readAccess(file = accessFile()): AccessRead {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return { kind: "error", error: `mesh-access.json: ${(err as Error).message}` };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    return { kind: "error", error: `mesh-access.json: not JSON (${(err as Error).message})` };
  }
  const v = validateAccess(json);
  return "error" in v ? { kind: "error", error: `mesh-access.json: ${v.error}` } : { kind: "ok", file: v.file };
}

/** Write the file atomically at 0600 (tmp + rename). */
export function writeAccess(doc: MeshAccessFile, file = accessFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, peers: doc.peers }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

// ---- the current state, re-read with one stat per question (the peers.json pattern) -------------

let stamp = "";
let current: AccessRead = { kind: "missing" };
const changeHooks: Array<() => void> = [];

function stampOf(file: string): string {
  try {
    const st = statSync(file);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : `error:${(err as Error).message}`;
  }
}

/** The grants as the file has them now (a hand edit is picked up with one stat). */
export function access(): AccessRead {
  const file = accessFile();
  const now = stampOf(file);
  if (now !== stamp) {
    const before = JSON.stringify(current);
    stamp = now;
    current = now === "missing" ? { kind: "missing" } : readAccess(file);
    if (current.kind === "error" && JSON.stringify(current) !== before) console.warn(`[mesh] ${current.error}; every peer gets hello only until it is fixed`);
    if (JSON.stringify(current) !== before) for (const h of changeHooks) h();
  }
  return current;
}

/** Fires after the grants changed (a write here, or a hand edit noticed by the next question). */
export function onAccessChange(fn: () => void): void {
  changeHooks.push(fn);
}

/** Tests: forget the cached read. */
export function resetAccessCache(): void {
  stamp = "";
  current = { kind: "missing" };
}

/** Change the file: `change` gets it as it is now (missing = empty) and returns the next one. A
    file that is there but unusable is never overwritten. */
export function updateAccess(change: (doc: MeshAccessFile) => MeshAccessFile): { ok: true } | { error: string } {
  const now = access();
  if (now.kind === "error") return { error: `${now.error}; fix or remove it first` };
  const base: MeshAccessFile = now.kind === "ok" ? now.file : { version: 1, peers: {} };
  const next = change(structuredClone(base));
  const v = validateAccess(next);
  if ("error" in v) return { error: v.error };
  writeAccess(v.file);
  access();
  return { ok: true };
}

// ---- decisions --------------------------------------------------------------------------------

/** What a node has with no file or no entry: `full` for a tailnet peer (as before grants), but only
    `presence` for a dial-out pairing (`lan:` node), which fails closed (§mesh.lan/pairing). */
export const defaultPreset = (nodeId: string): "full" | "presence" => (isLanNodeId(nodeId) ? "presence" : "full");

/** The caps a node has now: its grant's; with no file or no entry, its default preset's; none
    (hello only) on a broken file. */
export function capsOf(nodeId: string): Record<MeshCap, boolean> | "hello-only" {
  const a = access();
  if (a.kind === "error") return "hello-only";
  const grant = a.kind === "ok" ? a.file.peers[nodeId] : undefined;
  return grantCaps(grant ?? { preset: defaultPreset(nodeId) });
}

/** Whether `nodeId` may have what a request needs. */
export function allows(nodeId: string, need: Need): boolean {
  if (need === "never") return false;
  const caps = capsOf(nodeId);
  if (caps === "hello-only") return need === "hello";
  if (need === "hello") return caps.presence;
  // Any peer not set to none: the route's own ticket check is the permission (§mesh.peers/transport-ticket).
  if (need === "ticket") return caps.presence;
  if (need === "full") return MESH_CAPS.every((c) => caps[c]);
  if (need === "sync.docs") return caps["sync.settings"] || caps["sync.themes"];
  return caps[need];
}

/** Whether this host's grant to `nodeId` is anything but `full` (a broken file counts as restricted). */
export function restricted(nodeId: string): boolean {
  const a = access();
  if (a.kind === "missing") return defaultPreset(nodeId) !== "full";
  return !allows(nodeId, "full");
}

/** The logins `nodeId` receives now: "all", or the chosen keys ([] without sync.logins). */
export function loginsOf(nodeId: string): "all" | string[] {
  if (!allows(nodeId, "sync.logins")) return [];
  const a = access();
  const grant = a.kind === "ok" ? a.file.peers[nodeId] : undefined;
  return grant?.logins ?? "all";
}

/** Whether login `key` is exchanged with `nodeId` (both directions, logouts included). */
export function mayShareLoginNode(nodeId: string, key: string): boolean {
  const l = loginsOf(nodeId);
  return l === "all" || l.includes(key);
}

// ---- the route classifier ---------------------------------------------------------------------

export interface Classified {
  need: Need;
  /** Which rule matched; "default" = no rule (the route needs `full`). The completeness test
      fails on any registered route that falls to it. */
  rule: string;
}

// Peer-only routes, by their judged path.
const PEER_RULES: Array<[RegExp, Need]> = [
  [/^\/api\/peer\/hello$/, "hello"],
  // A one-time random id checked and burnt: it shows the peer nothing, and a grant must not stop your click.
  [/^\/api\/peer\/click-proof$/, "hello"],
  // A transport's package (§mesh.peers/transport-ticket): no grant covers it. The route itself checks the one-time
  // ticket your click minted for this chat and this caller; every other transport route is a sessions route.
  [/^\/api\/peer\/transport\/[^/]+\/package$/, "ticket"],
  [/^\/api\/peer\/transport(?:\/.*)?$/, "sessions"],
  [/^\/api\/peer\/details$/, "presence"],
  [/^\/api\/peer\/(?:label|browser-access)$/, "presence"],
  [/^\/api\/peer\/(?:rename|set-browser-access)$/, "admin"],
  [/^\/api\/peer\/sync\/(?:manifest|doc|push)$/, "sync.docs"],
  [/^\/api\/peer\/sync\/extensions$/, "sync.extensions"],
  [/^\/api\/peer\/credentials\/[^/]+$/, "sync.logins"],
  // The Claude login pool goes with the logins grant (§mesh.peers/grants).
  [/^\/api\/peer\/claude-pool\/[^/]+$/, "sync.logins"],
  // A linked computer moving one of its logins to this Sova, or taking it back (§app.claude-logins/move-to-linked): it
  // shares no logins, so the sessions grant; the routes admit only a caller listed in the login's group.
  [/^\/api\/peer\/claude-handover\/[^/]+$/, "sessions"],
  // A session's transcript, read by id: it belongs to sessions, not links (§mesh.peers/grants).
  [/^\/api\/peer\/links\/read$/, "sessions"],
  [/^\/api\/peer\/links(?:\/.*)?$/, "links"],
  // Reconnecting the sender is the host's own control: only a peer trusted with full control (§app.outreach/sender-controls).
  [/^\/api\/peer\/outreach\/reconnect$/, "admin"],
  [/^\/api\/peer\/outreach\/[^/]+$/, "outreach"],
  [/^\/api\/peer\/share-gateway\/[^/]+$/, "share"],
];

// Driving sessions: every method. A browser relayed by the peer drives a session here through these.
const SESSION_PREFIXES = [
  "sessions",
  "session-groups",
  "transcript",
  "attachment",
  "upload",
  "files",
  "folders",
  "cwds",
  "targets",
  "models",
  "mode",
  // A chat's memory outline (§chat.memory/status): read with the session it belongs to.
  "memory",
  "subagents",
  "workers",
  "worktrees",
  "sandbox",
  // A going page's chat frames (POST /api/chat/frames): what /ws/chat itself takes, so the same need.
  "chat",
  "diff",
  "explanations",
  "insights",
  "links",
  "baton",
  "health",
  // Time Spent (§app.subagents-pane/time-spent-record): a page reports and reads a session's record with the session.
  "time-spent",
];
// Read with `sessions` (GET/HEAD: the remote session pane and an org page on a peer read them);
// every write needs `admin`.
const READ_PREFIXES = [
  "settings",
  "themes",
  "extensions",
  "claude",
  // Logins reserved for groups of computers (§app.claude-logins/reserved): a look with sessions, a change with admin, as under /api/claude.
  "login-reservations",
  "orgs",
  "projects",
  "project-services",
  "overseer",
  "schedules",
  "previews",
  "monitor",
  "push",
  "services",
  "outreach",
  "public-links",
  "shares-overview",
  "session-shares",
  "visitor-logging",
  "voice",
  "profiles",
  "playbooks",
  "provider-limits",
  "usage",
  // One chat's usage and time, on request (§app.extensions/chat-usage): a look, with the sessions grant.
  "chats",
  // Session offers (§chat/offers): reading a session's cards is a read; a click sends or runs, an admin act.
  "session-offers",
  // Transcript cards (§chat/transcript-cards): reading a session's cards is a read; raising, answering and trust are admin acts.
  "session-cards",
  // The edits extensions refused in a chat (§app.extensions/edit-refused): a read; Allow Once stays under extensions.
  "session-edits",
  // The merge queue's chat cards (GET /api/merge-queue/cards): a read. Its verbs stay under project-services.
  "merge-queue",
  // Any folder's context files and skills (shared/approvals.ts): reading is a read; a decision an admin act, as a project's.
  "folder-approvals",
];
// Never below `full`: the operator's credentials, the share pages' own routes, this machine's
// updates (whose writes refuse the peer listener outright), and conversations' draft specs (the
// operator's private review, §app.requirements/draft-specs).
// `commands`: the catalogue a script reads (server/commands-routes.ts), this machine's own door only.
// `mcp`: this computer's servers (§app.mcp/this-computer): a peer's own page is where they're read and changed.
// `audit`: the record of who ran what (server/command-audit.ts): the operator's, never below `full`.
const FULL_PREFIXES = [
  // A chat dismissed from Needs you (§app.session-list/needs-you-dismiss): the operator's own list.
  "attention","auth", "h", "i", "s", "t", "updates", "commands", "audit", "draft-specs", "mcp",
  // Transport (§app.transport/start): only your click on this device's own page starts or steers one.
  "transport",
  // The Chats folder (§app.chat-homes/chats-folder): where this computer keeps its chats, and their move (your click only).
  "chats-folder"];
// A project mode's command (§chat.mode-menu/project-mode-commands) runs one of the project's own programs: `full`,
// whatever method, though it sits under `mode`, which stays `sessions`.
const MODE_COMMAND_PATH = "/api/mode/command";
/** The idle read-out: `never` (no peer), ahead of the `monitor` read rule. */
const IDLE_READOUT_PATH = "/api/monitor/idle";
/** A project's conversation drafts (approve, build): `full`, ahead of the `projects` read rule. */
const PROJECT_DRAFT_SPECS_RE = /^\/api\/projects\/[^/]+\/draft-specs(?:\/|$)/;

function tourRequest(method: string, path: string): Classified {
  const read = method === "GET" || method === "HEAD";
  const edition = /^\/api\/tours\/[^/]+\/[^/]+\/editions\/[^/]+(.*)$/.exec(path);
  const tail = edition?.[1];
  if (tail !== undefined) {
    if (read && (tail === "" || tail === "/progress" || /^\/assets\/[^/]+$/.test(tail)) || method === "PUT" && tail === "/progress") return { need: "sessions", rule: "tour:checked-reader" };
    if (method === "POST" && ["/share-preview", "/shares", "/binding-preview", "/bindings"].includes(tail)
      || read && ["/bindings", "/binding-destinations"].includes(tail)
      || method === "DELETE" && /^\/(?:shares|bindings)\/[^/]+$/.test(tail)) return { need: "admin", rule: "tour:outside-sharing" };
  }
  // Recording, runtime controls and unknown operations never inherit reader authority.
  return { need: "full", rule: "tour:full" };
}

const prefixRe = (list: string[]) => new RegExp(`^/api/(${list.map((p) => p.replace(/[-]/g, "\\-")).join("|")})(?:/|$)`);
const SESSION_RE = prefixRe(SESSION_PREFIXES);
const READ_RE = prefixRe(READ_PREFIXES);
const FULL_RE = prefixRe(FULL_PREFIXES);

/** A remote command run on the peer listener (§mesh.peers/remote-commands): `POST /api/commands/<id>`,
    on the judged path. Its one group is the id. Anything else under /api/commands stays `full`. */
export const PEER_COMMAND_RE = /^\/api\/commands\/([^/]+)$/;

/** The catalogue id a peer-listener request runs, or null when it is not a remote command run.
    The gate's door (server/commands-routes.ts) and classifyRequest both read it from here. */
export function peerCommandId(method: string, pathname: string): string | null {
  if (method !== "POST") return null;
  const path = judgedPath(pathname);
  const m = path ? PEER_COMMAND_RE.exec(path) : null;
  return m ? m[1]! : null;
}

const concrete = (path: string) => path.replace(/:[^/]+/g, "x").replace(/\*/g, "x");
let pinned: Map<string, Need> | null = null;

/** Each core entry's need: its own route's, so the remote door never reaches further than the
    route (an entry pointing under /api/commands itself is `full`). Built on first use. */
function pinnedNeeds(): Map<string, Need> {
  if (!pinned) {
    pinned = new Map();
    for (const e of COMMANDS) {
      const own = /^\/api\/commands(?:\/|$)/.test(e.route.path) ? "full" : classifyRequest(e.route.method, concrete(e.route.path)).need;
      pinned.set(e.id, own);
    }
  }
  return pinned;
}

/** The need of running `id` through the remote door: its entry's own route's; an unknown id `full`. */
export const commandNeed = (id: string): Need => pinnedNeeds().get(id) ?? "full";

/** Tests only: pin `id` to `need` (null: forget every override), so the door's own re-check of the
    request it builds can be shown to hold when the pin is wrong. */
export function pinCommandNeedForTest(id: string | null, need?: Need): void {
  if (id === null) pinned = null;
  else pinnedNeeds().set(id, need ?? "full");
}

/** The one capability a peer-listener request needs, from its method and path (judged as the router
    will route it). An unjudgeable path needs `full`. */
export function classifyRequest(method: string, pathname: string): Classified {
  const path = judgedPath(pathname);
  if (!path) return { need: "full", rule: "unjudgeable" };
  const cmd = method === "POST" && path.startsWith("/api/commands/") ? PEER_COMMAND_RE.exec(path) : null;
  if (cmd) {
    const known = pinnedNeeds().has(cmd[1]!);
    return { need: commandNeed(cmd[1]!), rule: known ? `command:${cmd[1]}` : "command:unknown" };
  }
  if (path.startsWith("/api/peer/") || path === "/api/peer") {
    for (const [re, need] of PEER_RULES) if (re.test(path)) return { need, rule: re.source };
    return { need: "full", rule: "default" };
  }
  if (path === MODE_COMMAND_PATH) return { need: "full", rule: "full:mode-command" };
  // Settings → Extensions: every entry names its folder and commands, and a change is your own page's. GET /api/extensions itself stays a read.
  if (path.startsWith("/api/extensions/")) return { need: "full", rule: "full:extensions-loader" };
  if (path === "/api/tours" || path.startsWith("/api/tours/")) return tourRequest(method, path);
  // A chat's designs stay on the host that owns the chat.
  if (path === "/api/design" || path.startsWith("/api/design/")) return { need: "full", rule: "full:design" };
  // A playbook run's card makes chats and grants a playbook's powers on the host that owns its chats; Start and
  // Save as My Defaults are click doors a peer's relay never passes (server/page-only.ts).
  if (path === "/api/playbook-runs" || path.startsWith("/api/playbook-runs/")) return { need: "full", rule: "full:playbook-runs" };
  const read = method === "GET" || method === "HEAD";
  if (PROJECT_DRAFT_SPECS_RE.test(path)) return { need: "full", rule: "full:project-draft-specs" };
  // The idle read-out (server/idle-readout-view.ts): this machine's own door only, never a peer's, though the rest of /api/monitor is a read.
  if (path === IDLE_READOUT_PATH) return { need: "never", rule: "never:idle-readout" };
  let m = SESSION_RE.exec(path);
  if (m) return { need: "sessions", rule: `sessions:${m[1]}` };
  m = READ_RE.exec(path);
  if (m) return read ? { need: "sessions", rule: `read:${m[1]}` } : { need: "admin", rule: `write:${m[1]}` };
  m = FULL_RE.exec(path);
  if (m) return { need: "full", rule: `full:${m[1]}` };
  return { need: "full", rule: "default" };
}

/** What a peer-listener WebSocket needs: the LLM count feed is `llm`, every other socket `sessions`. */
export function classifyUpgrade(pathname: string, search: URLSearchParams): Classified {
  // Sova's event stream is this machine's own door only (server/events-ws.ts).
  if (pathname === EVENTS_PATH) return { need: "never", rule: "ws:events:main-only" };
  if (pathname === "/ws/watch" && search.get("feed") === "llm") return { need: "llm", rule: "ws:llm" };
  if (pathname === "/ws/chat" || pathname === "/ws/watch") return { need: "sessions", rule: `ws:${pathname}` };
  return { need: "full", rule: "default" };
}

// ---- what peers deny THIS host (learnt from their answers, never from their claims) ------------

const theirs = new Map<string, { denied: Set<MeshCap>; at: number }>();

/** A peer answered `denied` to a call needing `cap`. */
export function noteDenied(peerId: string, cap: MeshCap): void {
  const t = theirs.get(peerId) ?? { denied: new Set<MeshCap>(), at: 0 };
  t.denied.add(cap);
  t.at = Date.now();
  theirs.set(peerId, t);
}

/** A peer answered a call needing `cap`: it grants it (again). */
export function noteGranted(peerId: string, cap: MeshCap): void {
  const t = theirs.get(peerId);
  if (t?.denied.delete(cap) && !t.denied.size) theirs.delete(peerId);
}

/** What `peerId` has denied this host since this server started. */
export function deniedBy(peerId: string): { denied: MeshCap[]; at: number } | null {
  const t = theirs.get(peerId);
  return t ? { denied: MESH_CAPS.filter((c) => t.denied.has(c)), at: t.at } : null;
}

/** Tests: forget what peers denied. */
export const clearDenied = (): void => theirs.clear();

/** peerFetch's rejection of a call this host's own grant withholds from the peer: never sent, so
    the peer is not down (§mesh.peers/grants). */
export class NotShared extends Error {
  constructor(readonly peerId: string) {
    super(`not shared with ${peerId}`);
    this.name = "NotShared";
  }
}

// ---- the grant API as server/sync, the pool and the details call it ----------------------------
// Through these, a mesh surface without the grant methods (an older stub) shares everything, which
// is exactly today's behaviour.

interface GrantApi {
  mayShareWith?: (peerId: string, cap: MeshCap) => boolean;
  mayShareLogin?: (peerId: string, key: string) => boolean;
  noteAnswer?: (peerId: string, cap: MeshCap, res: Response) => boolean;
}

/** Whether this host shares `cap` with `peerId` (§mesh.peers/grants). */
export const sharesWith = (mesh: GrantApi, peerId: string, cap: MeshCap): boolean => mesh.mayShareWith?.(peerId, cap) ?? true;

/** Whether login `key` is exchanged with `peerId`. */
export const sharesLogin = (mesh: GrantApi, peerId: string, key: string): boolean => mesh.mayShareLogin?.(peerId, key) ?? true;

/** Record a peer's answer to a call needing `cap`; true when it was `denied`. */
export const answerDenied = (mesh: GrantApi, peerId: string, cap: MeshCap, res: Response): boolean => mesh.noteAnswer?.(peerId, cap, res) ?? false;
