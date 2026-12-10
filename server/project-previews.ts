import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { PREVIEW_PURPOSE_MAX, type PreviewCopyState, type PreviewHandoff, type PreviewTarget, type PreviewView } from "../shared/preview-links";
import { readBuilds, withWorktreePath } from "./build-loadout";
import { projectOf } from "./project-overseer-store";
import { peerPort } from "./mesh/peers";
import { portOwner, type PortOwner } from "./port-owner";
import { dropSiblingLinks, keepPreview, keptPreview, type KeptPreview } from "./preview-kept";
import { checkDays, checkPort, findPreviewByHash, listPreviews, mintPreview, onPreviewEnded, onPreviewStore, PreviewRefused, previewState, revokePreview, type PreviewRecord } from "./preview-links";
import { startStaticServe, staticServes, stopStaticServe } from "./preview-serve";
import { sensitivePortRefusal } from "./project-services/sensitive";
import { readPublicLinks } from "./public-links";
import { readSessionTitles } from "./session-titles";
import { awaitShareLinks } from "./share/links-events";
import { LINK_WARNINGS } from "../shared/public-links";
import { assertSharingOn } from "./share/sharing-off";
import { previewHome, previewLinkOf, previewTunnelsRunning, previewTunnelView, stopEndedPreviewTunnels, type PreviewHome } from "./share/preview-link";
import { dialLoopback, previewDialable, previewRootId } from "./share/preview-proxy";
import { ingressInfo, linkWarning, shareListenerState } from "./share/share-state";

/**
 * A project's previews (§mesh.public/preview, /preview-serve; §app.project-overseer/previews): what
 * the operator's routes and the overseer's tools share. A preview shows one of the project's coding
 * sessions' apps: a port it already serves, or a folder of its worktree that Sova serves itself.
 * preview-links.json keeps its record (its keys never change); preview-kept.json the rest, its link
 * included. Nothing here ever starts an app: a copy's Start is the operator's `up` (§mesh.public/preview-card).
 *
 * `resolvePreview` checks a request and changes nothing (the overseer's call is checked with it before
 * its statechart act, and again when a hold releases it); `makePreview` mints what it resolved.
 */

/** A coding session of the project with its worktree on this host. */
export interface CodingTree {
  sessionId: string;
  branch: string;
  /** The worktree folder (as recorded; may not exist any more). */
  path: string;
  title: string;
  /** Its session file on this host. */
  sessionPath: string | null;
}

/** A copy link's copy now: its endpoint's service state and its slot, or null when the copy is gone. */
export type CopyRead = (instance: string, endpoint: string) => Promise<{ state: PreviewCopyState; slot: number } | null>;

/** Tests: stand-ins for the project's worktrees, the port's listener and a copy's state (the real ones read the statecharts, /proc and the engine). */
let testDeps: { trees?: (projectId: string) => Promise<CodingTree[]>; owner?: (port: number) => PortOwner; copy?: CopyRead } = {};
export function setPreviewDepsForTest(d: typeof testDeps | null): void {
  testDeps = d ?? {};
}
const ownerOf = (port: number): PortOwner => (testDeps.owner ?? portOwner)(port);
const treesFor = (projectId: string): Promise<CodingTree[]> => (testDeps.trees ?? projectTrees)(projectId);
const copyOf: CopyRead = (instance, endpoint) => (testDeps.copy ?? copyNow)(instance, endpoint);

/**
 * A copy's endpoint as the Previews card shows it (§mesh.public/preview-card), from the engine's status as the
 * operator reads it: its service ready or degraded is `running`, starting is `starting`, anything else `stopped`.
 * Reads only: a status starts nothing.
 */
export const copyNow: CopyRead = async (instance, endpoint) => {
  const { projectEngine } = await import("./project-services/routes");
  const r = await projectEngine().run("status", { instance }, { kind: "operator" });
  if (!r.ok || r.slot === null) return null;
  const sv = r.services.find((s) => s.name === endpoint.split(".")[0]);
  const state: PreviewCopyState = sv?.state === "ready" || sv?.state === "degraded" ? "running" : sv?.state === "starting" ? "starting" : "stopped";
  return { state, slot: r.slot };
};

/** The project's coding sessions with a worktree here, newest first (no git: the statechart's records). */
export async function projectTrees(projectId: string): Promise<CodingTree[]> {
  const root = projectOf(projectId).root;
  const titles = readSessionTitles();
  const out: CodingTree[] = [];
  for (const row of readBuilds(projectId).reverse()) {
    if (row.removed || !row.worktree) continue;
    const w = await withWorktreePath(row, root).catch(() => null);
    if (!w) continue;
    out.push({ sessionId: row.sessionId, branch: w.worktree.branch, path: w.worktree.path, title: titles[row.sessionId] || row.title || "Untitled coding session", sessionPath: row.path ?? null });
  }
  return out;
}

const real = (p: string): string | null => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};
/** `child` is `dir` or inside it (both real paths). */
const within = (dir: string, child: string): boolean => {
  const rel = relative(dir, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** The tree whose worktree holds `dir` (at real paths), or null. */
export function treeHolding(trees: readonly CodingTree[], dir: string): CodingTree | null {
  const d = real(dir);
  if (!d) return null;
  for (const t of trees) {
    const top = real(t.path);
    if (top && within(top, d)) return t;
  }
  return null;
}

// ---- resolving a request ----------------------------------------------------------------------------

export interface PreviewRequest {
  projectId: string;
  port?: unknown;
  folder?: unknown;
  sessionId?: unknown;
  purpose?: unknown;
  days?: unknown;
  /** `operator`, or `session:<overseer conversation id>`. */
  createdBy: string;
  /** The overseer's: a port must be served from the named (or some) coding session's worktree. */
  requireOwner: boolean;
}

export interface ResolvedPreview {
  projectId: string;
  target: { kind: "port"; port: number } | { kind: "static"; folder: string };
  tree: CodingTree | null;
  purpose: string | null;
  days: number;
  createdBy: string;
}

export const noteOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Check a request against the project's worktrees, the port's listener and every preview rule. Mints nothing. */
export async function resolvePreview(q: PreviewRequest, deps: { owner?: (port: number) => PortOwner; trees?: CodingTree[]; sovaPorts: ReadonlySet<number> }): Promise<ResolvedPreview> {
  const purposeRaw = q.purpose === undefined || q.purpose === null ? null : typeof q.purpose === "string" ? q.purpose.trim() : undefined;
  if (purposeRaw === undefined || (purposeRaw && (purposeRaw.length > PREVIEW_PURPOSE_MAX || /[\r\n]/.test(purposeRaw)))) throw new PreviewRefused("bad-purpose", `The purpose is one line of at most ${PREVIEW_PURPOSE_MAX} characters.`);
  const days = checkDays(q.days);
  const hasPort = q.port !== undefined && q.port !== null && q.port !== "";
  const hasFolder = typeof q.folder === "string" && q.folder.trim() !== "";
  if (hasPort === hasFolder) throw new PreviewRefused("bad-target", "Give either a port the app listens on or a folder to serve, not both.");
  const trees = deps.trees ?? (await treesFor(q.projectId));
  const sid = noteOf(q.sessionId);
  const named = sid ? trees.find((t) => t.sessionId === sid) ?? null : null;
  if (sid && !named) throw new PreviewRefused("bad-session", `No coding session ${sid} of this project has a worktree on this host.`);
  const base = { projectId: q.projectId, purpose: purposeRaw || null, days, createdBy: q.createdBy };

  if (hasFolder) {
    if (!named) throw new PreviewRefused("bad-session", "Name the coding session whose worktree holds the folder.");
    const raw = (q.folder as string).trim();
    const top = real(named.path);
    if (!top) throw new PreviewRefused("bad-target", "Its worktree folder is missing on this host.");
    const asked = isAbsolute(raw) ? raw : resolve(top, raw);
    const folder = real(asked);
    if (!folder || !statSync(folder).isDirectory()) throw new PreviewRefused("bad-target", `No folder ${raw} in its worktree.`);
    if (!within(top, folder)) throw new PreviewRefused("bad-target", `${raw} is outside its worktree.`);
    const rel = relative(top, folder);
    if (rel.split(sep).some((s) => s.startsWith("."))) throw new PreviewRefused("bad-target", "A folder whose name starts with a dot (.git, .sova, …) is never served.");
    return { ...base, target: { kind: "static", folder }, tree: named };
  }

  const port = checkPort(typeof q.port === "string" && /^\d+$/.test(q.port) ? Number(q.port) : q.port, deps.sovaPorts);
  const sensitive = sensitivePortRefusal(port);
  if (sensitive) throw new PreviewRefused("sensitive", sensitive);
  const owner = (deps.owner ?? ownerOf)(port);
  const holder = typeof owner === "object" ? treeHolding(trees, owner.cwd) : null;
  if (q.requireOwner) {
    if (owner === "none") throw new PreviewRefused("not-listening", `Nothing listens on port ${port}. Have its coding session start the app first.`);
    if (owner === "unknown") throw new PreviewRefused("not-in-worktree", `Sova can't tell which program listens on port ${port} on this host, so it can't check that a coding session of this project serves it.`);
    if (!holder) throw new PreviewRefused("not-in-worktree", `Port ${port} isn't served from a worktree of this project's coding sessions.`);
    if (named && holder.sessionId !== named.sessionId) throw new PreviewRefused("not-in-worktree", `Port ${port} is served from another coding session's worktree (${holder.sessionId}).`);
  }
  return { ...base, target: { kind: "port", port }, tree: named ?? holder };
}

// ---- minting ------------------------------------------------------------------------------------------

export interface MadePreview {
  record: PreviewRecord;
  url: string;
  linkWarning?: string;
}

/** Mint what `resolvePreview` checked: a folder is served first (its port becomes the preview's), then the link is kept. */
export async function makePreview(r: ResolvedPreview, sovaPorts: ReadonlySet<number>): Promise<MadePreview> {
  // Sharing off refuses first; then a port's home (under Free its app's tunnel, started now): nothing is made when it can't have one.
  assertSharingOn();
  let home: PreviewHome | null = r.target.kind === "port" ? await previewHome(r.target.port, r.createdBy) : null;
  const staging = r.target.kind === "static" ? `staging-${process.pid}-${Date.now()}` : null;
  let port = r.target.kind === "port" ? r.target.port : 0;
  if (staging && r.target.kind === "static") port = (await startStaticServe({ id: staging, root: r.target.folder })).port;
  try {
    home ??= await previewHome(port, r.createdBy);
    const { result, outcome } = await awaitShareLinks(() =>
      mintPreview({ projectId: r.projectId, port, days: r.days, createdBy: r.createdBy }, staging ? new Set([...sovaPorts].filter((p) => p !== port)) : sovaPorts),
    );
    const url = previewLinkOf(home, result.label);
    const kept: KeptPreview = {
      ...(home.mode === "tunnel" ? { key: result.label } : { url }),
      target: r.target.kind === "static" ? { kind: "static", folder: r.target.folder } : { kind: "port" },
      ...(r.tree ? { sessionId: r.tree.sessionId, branch: r.tree.branch } : {}),
      ...(r.purpose ? { purpose: r.purpose } : {}),
    };
    keepPreview(result.record.id, kept);
    if (staging && r.target.kind === "static") {
      // The serve moves to the preview's own id, on the port the record names.
      await stopStaticServe(staging);
      await startStaticServe({ id: result.record.id, root: r.target.folder, port });
    }
    // A Free preview's address changes when its tunnel restarts (§mesh.public/preview-tunnels).
    const warning = home.mode === "tunnel" ? LINK_WARNINGS.quick : typeof readPublicLinks().route === "object" ? linkWarning(outcome).linkWarning : undefined;
    return { record: result.record, url, ...(warning ? { linkWarning: warning } : {}) };
  } catch (err) {
    if (staging) await stopStaticServe(staging).catch(() => {});
    throw err;
  }
}

/** Turn one off (never held): 410 from now on, its connections closed, its folder no longer served. */
export async function turnOffPreview(id: string): Promise<PreviewRecord | null> {
  const r = revokePreview(id);
  await stopStaticServe(id).catch(() => false);
  sweepSiblingLinks();
  await stopEndedPreviewTunnels().catch(() => []);
  return r;
}

/** Drop every kept person's link whose sibling is no longer active (turned off, expired, gone): §mesh.public/preview. */
export function sweepSiblingLinks(now = Date.now()): string[] {
  const all = listPreviews({}, now);
  // No record at all is an unreadable (or removed) preview-links.json: nothing is known to have ended, so nothing goes.
  if (!all.length) return [];
  const active = new Set(all.filter((v) => v.siblingOf && v.state === "active").map((v) => v.id));
  try {
    return dropSiblingLinks((id) => active.has(id));
  } catch (err) {
    console.warn(`[preview] couldn't drop ended people's links (${err instanceof Error ? err.name : "error"})`);
    return [];
  }
}

// ---- folder serves: which ports, the proxy's guard, startup and expiry ----------------------------------

/** The ports Sova serves folders on: never a port preview's. */
export const staticPorts = (): number[] => staticServes().map((s) => s.port);

/** Every port this Sova process binds or its settings name: never a preview's. */
export function sovaPorts(env: NodeJS.ProcessEnv = process.env): Set<number> {
  const out = new Set<number>();
  const add = (v: unknown) => {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isInteger(n) && n > 0) out.add(n);
  };
  add(env.PORT ?? 4800);
  add(env.SOVA_PORT);
  add(peerPort());
  add(env.SOVA_SHARE_PORT);
  add(shareListenerState()?.port);
  const file = readPublicLinks();
  add(file.gateway?.sharePort);
  add(file.ingressPort);
  add(ingressInfo()?.port);
  for (const p of staticPorts()) add(p);
  return out;
}

/** Bind every active folder preview again on its recorded port (index.ts, at startup). A taken port serves nothing. */
export async function rebindStaticPreviews(now = Date.now()): Promise<{ bound: string[]; failed: string[] }> {
  const bound: string[] = [];
  const failed: string[] = [];
  for (const v of listPreviews({}, now)) {
    if (v.state !== "active") continue;
    const kept = keptPreview(v.id);
    if (kept?.target.kind !== "static") continue;
    try {
      await startStaticServe({ id: v.id, root: kept.target.folder, port: v.port });
      bound.push(v.id);
    } catch (err) {
      failed.push(v.id);
      console.warn(`[preview] ${v.id}: its folder can't be served on port ${v.port} (${err instanceof Error ? err.message : "bind failed"})`);
    }
  }
  return { bound, failed };
}

/**
 * Stop serving folders of previews that are no longer active (expired, turned off elsewhere, gone).
 * Only a preview's own serve (`pv_…`): a copy's static service (served under its unit name) and a
 * preview being staged are never its to stop. Then drop the kept people's links of ended siblings.
 */
export async function sweepStaticPreviews(now = Date.now()): Promise<void> {
  for (const s of staticServes()) {
    if (!s.id.startsWith("pv_")) continue;
    const v = listPreviews({}, now).find((x) => x.id === s.id);
    if (!v || v.state !== "active") await stopStaticServe(s.id).catch(() => false);
  }
  sweepSiblingLinks(now);
  // A preview tunnel no active preview names stops (§mesh.public/preview-tunnels); nothing is read when none runs.
  await stopEndedPreviewTunnels(now).catch(() => []);
}

/** How often the sweep runs while it has something to look at. */
export const PREVIEW_SWEEP_MS = 60_000;
let started = false;
let sweep: NodeJS.Timeout | null = null;

/** Whether the next sweep could find something: an active preview (it may expire), a preview's folder serve or a
    preview tunnel (either may outlive its preview). */
function sweepWanted(now = Date.now()): boolean {
  return listPreviews({}, now).some((v) => v.state === "active") || staticServes().some((s) => s.id.startsWith("pv_")) || previewTunnelsRunning();
}

function armSweep(): void {
  if (sweep || !started) return;
  sweep = setInterval(() => void previewSweepPass(), PREVIEW_SWEEP_MS);
  sweep.unref();
}

/** One minute's pass: sweep, then stop sweeping when nothing is left to look at. */
export async function previewSweepPass(now = Date.now()): Promise<void> {
  await sweepStaticPreviews(now).catch(() => {});
  // A check that fails keeps the sweep (a timer's rejection would be unhandled).
  let wanted = true;
  try {
    wanted = sweepWanted(now);
  } catch {}
  if (sweep && !wanted) {
    clearInterval(sweep);
    sweep = null;
  }
}

/** Whether the minute's sweep stands (tests). */
export const previewSweepArmed = (): boolean => sweep !== null;

/**
 * Rebind at startup, sweep each minute while there is something to sweep, and stop a folder's serve the moment its
 * preview ends. The sweep stands from startup to its first pass, and again from any write or fresh read of the store
 * that holds an active preview, until a pass finds no active preview, preview serve or preview tunnel left: an
 * expired preview still closes within a minute, and with none nothing is read.
 */
export function startStaticPreviews(): void {
  if (started) return;
  started = true;
  void rebindStaticPreviews().catch(() => {});
  armSweep();
  onPreviewStore((links) => {
    const now = Date.now();
    if (links.some((r) => previewState(r, now) === "active")) armSweep();
  });
  onPreviewEnded((hash) => {
    const r = findPreviewByHash(hash);
    if (r) void stopStaticServe(r.id).catch(() => false);
    if (r?.siblingOf) sweepSiblingLinks();
    void stopEndedPreviewTunnels().catch(() => []);
  });
}

// ---- reading them -----------------------------------------------------------------------------------------

async function isRunning(record: PreviewRecord, kept: KeptPreview | null): Promise<boolean> {
  if (kept?.target.kind === "static" || (kept?.target.kind === "instance" && kept.target.serve)) return previewDialable(record);
  const s = await dialLoopback(record.port);
  if (s === "refused") return false;
  s.destroy();
  return true;
}

/** A folder as the card and the tools show it: relative to its worktree ("." for the worktree), else its last part. */
function shownFolder(folder: string, tree: CodingTree | null): string {
  const top = tree ? real(tree.path) ?? tree.path : null;
  if (top && within(top, folder)) return relative(top, folder) || ".";
  return folder.split(sep).filter(Boolean).pop() ?? folder;
}

/** The project's previews (every project's without a filter), with the kept facts, the running check and the worktree match. */
export async function previewViews(filter: { projectId?: string } = {}, deps: { owner?: (port: number) => PortOwner; trees?: (projectId: string) => Promise<CodingTree[]>; copy?: CopyRead } = {}): Promise<PreviewView[]> {
  const treesOf = new Map<string, Promise<CodingTree[]>>();
  const trees = (p: string) => {
    if (!treesOf.has(p)) treesOf.set(p, (deps.trees ?? treesFor)(p).catch(() => []));
    return treesOf.get(p)!;
  };
  const now = Date.now();
  const out: PreviewView[] = [];
  for (const base of listPreviews(filter, now)) {
    const record = { ...base, hash: "" } as PreviewRecord;
    // A person's sibling (§app.outreach/links) shows its original's app: its target, session and purpose, never its
    // link. Its person's kept link is never in a view (`url` stays null): only the operator's routes add it, as `sentLink`.
    const own = keptPreview(base.id);
    const kept = own ?? (base.siblingOf ? keptPreview(previewRootId(base)) : null);
    const all = await trees(base.projectId);
    let tree = kept?.sessionId ? all.find((t) => t.sessionId === kept.sessionId) ?? null : null;
    let from: "recorded" | "worktree" | undefined = kept?.sessionId ? "recorded" : undefined;
    // An older preview (or the operator's by port): matched now by its listener's worktree, never written.
    if (!kept?.sessionId && (!kept || kept.target.kind === "port") && base.state === "active") {
      const owner = (deps.owner ?? ownerOf)(base.port);
      const holder = typeof owner === "object" ? treeHolding(all, owner.cwd) : null;
      if (holder) {
        tree = holder;
        from = "worktree";
      }
    }
    const copyTarget = kept?.target.kind === "instance" ? kept.target : null;
    const copy = copyTarget && base.state === "active" ? await (deps.copy ?? copyOf)(copyTarget.instance, copyTarget.endpoint).catch(() => null) : null;
    const target: PreviewTarget = kept?.target.kind === "static" ? { kind: "static", folder: shownFolder(kept.target.folder, tree) } : { kind: "port", port: base.port };
    out.push({
      ...base,
      ...(base.state === "active" ? { running: await isRunning(record, kept) } : {}),
      target,
      url: base.siblingOf ? null : own?.url ?? null,
      purpose: kept?.purpose ?? null,
      sessionId: kept?.sessionId ?? tree?.sessionId ?? null,
      branch: kept?.branch ?? tree?.branch ?? null,
      ...(from ? { sessionFrom: from } : {}),
      sessionTitle: tree?.title ?? null,
      sessionPath: tree?.sessionPath ?? null,
      ...(copyTarget ? { instance: copyTarget.instance, endpoint: copyTarget.endpoint } : {}),
      ...(copy ? { copy } : {}),
      ...(base.state === "active" ? tunnelOf(base.port) : {}),
    });
  }
  return out;
}

/** A Free preview's tunnel for the card (§mesh.public/preview-tunnels), when there is one to show. */
function tunnelOf(port: number): { tunnel?: NonNullable<PreviewView["tunnel"]> } {
  const t = previewTunnelView(port);
  return t ? { tunnel: t } : {};
}

/** The one shape a preview leaves the tools in (shared/preview-links.ts PreviewHandoff): its own kept link, never a person's. Pure. */
export function handoffOf(v: PreviewView): PreviewHandoff {
  return {
    v: 1,
    id: v.id,
    linkKept: !!v.url,
    purpose: v.purpose ?? null,
    expiresAt: v.expiresAt,
    projectId: v.projectId,
    sessionId: v.sessionId ?? null,
    branch: v.branch ?? null,
    target: v.target ?? { kind: "port", port: v.port },
    state: v.state,
    running: v.state === "active" ? v.running ?? false : null,
    createdBy: v.createdBy,
    url: v.siblingOf ? null : v.url ?? null,
  };
}

