import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  ClaudeLogins,
  clearLeaving,
  clearStanding,
  isLoginId,
  loginDir,
  markLeaving,
  planLabel,
  readAccounts,
  readLoginUse,
  updateAccounts,
  type ClaudeLoginIdentity,
} from "../pi-config/extensions/claude-code/accounts.ts";
import { claudeReserved, isGroupId, readReservations, UNREADABLE_TEXT, type ReservationGroup } from "../pi-config/extensions/claude-code/login-reservations.ts";
import { PEER_CALLER_PREFIX } from "../shared/senders";
import type { HandedOverLogin } from "../shared/protocol";
import { poolAgent } from "./claude-pool/index";
import { deleteLoginFiles, plausibleFiles, readLoginFiles, storeLoginFiles, type LoginFiles } from "./claude-pool/creds";
import { dropLoginReservation, setLoginReservation } from "./login-reservations";
import type { MeshApi } from "./mesh";
import { callerOf } from "./session-senders";
import { agentRoot, stateRoot } from "./state-root";

/**
 * Moving a Claude login to a linked Sova that reserves logins, and taking it back (§app.claude-logins/move-to-linked):
 * the one path by which a login moves between two Sovas whose link shares no logins. Both sides are on every Sova.
 * Credentials cross only between the two servers, over the peer listener; nothing here logs them, and no answer to a
 * page carries them.
 *
 * On the computer the login leaves (its own page or an extension's key):
 *   POST /api/claude/accounts/:id/hand-over {peer, group}  the pool agent drains it, sends it, deletes its copy
 *   POST /api/claude/accounts/:id/take-back                 asks it back from the Sova it went to
 *   GET  /api/claude/accounts carries `handedOver` (readHandedOver), the note of where each went.
 * On the Sova that reserves it (peer listener, the sessions grant; only a caller listed in the group):
 *   POST /api/peer/claude-handover/arrive   {login: {id, identity, label?, addedAt}, group, files}
 *   POST /api/peer/claude-handover/return   {id}: its chats stop on it, its files are answered
 *   POST /api/peer/claude-handover/release  {id}: the computer stored it; this copy and its reservation go
 */

const PEER_CALL_TIMEOUT_MS = 20_000;
/** A login's chats on the Sova that reserved it finish their reply first, up to this long. */
const RETURN_DRAIN_MS = 2 * 60_000;
const FILES_LIMIT = 256 * 1024;

export type HandOverCode = "not-held" | "busy" | "peer-offline" | "needs-update" | "reservations-off" | "not-in-group" | "refused" | "not-handed";
type Refusal = { code: HandOverCode; error: string };

// ---- the note on the computer it left ---------------------------------------------------------------

const handedFile = (): string => join(stateRoot(), "claude-handed-over.json");

/** The logins this computer handed over, by id; a missing or unreadable file lists none. */
export function readHandedOver(): Record<string, HandedOverLogin> {
  try {
    const raw = JSON.parse(readFileSync(handedFile(), "utf8")) as { logins?: Record<string, HandedOverLogin> };
    const out: Record<string, HandedOverLogin> = {};
    for (const [id, l] of Object.entries(raw.logins ?? {})) if (isLoginId(id) && l && typeof l.peer === "string") out[id] = l;
    return out;
  } catch {
    return {};
  }
}
function writeHandedOver(change: (logins: Record<string, HandedOverLogin>) => void): void {
  const logins = readHandedOver();
  change(logins);
  const file = handedFile();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, logins }, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

// ---- the reserving Sova's side ----------------------------------------------------------------------

const str = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.trim() && v.length <= max ? v : undefined);
function cleanIdentity(v: unknown): ClaudeLoginIdentity | null {
  if (!v || typeof v !== "object") return null;
  const out: ClaudeLoginIdentity = {};
  for (const key of ["accountUuid", "email", "orgUuid", "orgName", "plan", "rateLimitTier"] as const) {
    const s = str((v as Record<string, unknown>)[key]);
    if (s) out[key] = s;
  }
  return out;
}

/** The group named `group` when reservations are on here and `caller` is one of its callers, or why not. */
function groupFor(group: unknown, caller: string): ReservationGroup | Refusal {
  const state = readReservations(agentRoot());
  if (state.kind === "closed") return { code: "refused", error: UNREADABLE_TEXT };
  if (state.kind === "absent" || !state.record.on) return { code: "reservations-off", error: "This Sova doesn't reserve logins." };
  const g = isGroupId(group) ? state.record.groups.find((x) => x.id === group) : undefined;
  if (!g || !g.callers.includes(caller)) return { code: "not-in-group", error: "This computer isn't in that group here." };
  return g;
}

/** The group login `id` is reserved for, when `caller` is one of its callers (reservations on). */
function groupOfLogin(id: string, caller: string): string | null {
  const state = readReservations(agentRoot());
  if (state.kind !== "ok" || !state.record.on || !isLoginId(id)) return null;
  const group = claudeReserved(state.record)[id];
  const g = group ? state.record.groups.find((x) => x.id === group) : undefined;
  return g?.callers.includes(caller) ? g.id : null;
}

export async function arrive(caller: string, body: unknown): Promise<{ ok: true } | Refusal> {
  const b = (body ?? {}) as { login?: { id?: unknown; identity?: unknown; label?: unknown; addedAt?: unknown }; group?: unknown; files?: unknown };
  const id = b.login?.id;
  if (!isLoginId(id) || !plausibleFiles(b.files)) return { code: "refused", error: "Not a Claude login." };
  const group = groupFor(b.group, caller);
  if ("code" in group) return group;
  const agentDir = agentRoot();
  const logins = new ClaudeLogins({ agentDir });
  const accounts = logins.accounts();
  const known = accounts.logins.some((l) => l.id === id);
  if (known && groupOfLogin(id, caller) !== group.id) return { code: "refused", error: "A Claude login with that id is already here." };
  // Reserved before it is registered: no chat outside its group can take it, even for a moment.
  setLoginReservation(id, group.id, agentDir);
  await storeLoginFiles(agentDir, id, logins.defaultDir, b.files as LoginFiles);
  const identity = cleanIdentity(b.login?.identity);
  const label = str(b.login?.label, 80);
  const addedAt = typeof b.login?.addedAt === "number" && Number.isFinite(b.login.addedAt) ? b.login.addedAt : Date.now();
  updateAccounts(agentDir, (a) => {
    const existing = a.logins.find((l) => l.id === id);
    if (existing) {
      existing.device = logins.device;
      existing.enabled = true;
      if (identity) existing.identity = identity;
    } else a.logins.push({ id, addedAt, enabled: true, device: logins.device, identity, ...(label ? { label } : {}) });
  });
  try {
    clearStanding(agentDir, id);
  } catch {
    /* nothing recorded */
  }
  clearLeaving(agentDir, id);
  return { ok: true };
}

export async function giveBack(caller: string, body: unknown, drainMs = RETURN_DRAIN_MS): Promise<{ files: LoginFiles; identity: ClaudeLoginIdentity | null; label?: string; addedAt: number } | Refusal> {
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !groupOfLogin(id, caller)) return { code: "not-handed", error: "That Claude login isn't reserved for this computer's group here." };
  const agentDir = agentRoot();
  const record = readAccounts(agentDir).value.logins.find((l) => l.id === id);
  if (!record) return { code: "not-handed", error: "That Claude login isn't here." };
  // Its chats here stop on it (each moves to its group's next login, or waits); a reply in flight finishes first.
  markLeaving(agentDir, id, "user");
  const until = Date.now() + drainMs;
  while (readLoginUse(agentDir, id).inUse && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
  try {
    const files = await readLoginFiles(loginDir(agentDir, id));
    return { files, identity: record.identity, ...(record.label ? { label: record.label } : {}), addedAt: record.addedAt };
  } catch {
    clearLeaving(agentDir, id);
    return { code: "refused", error: "Its sign-in couldn't be read here." };
  }
}

export function release(caller: string, body: unknown): { ok: true } | Refusal {
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !groupOfLogin(id, caller)) return { code: "not-handed", error: "That Claude login isn't reserved for this computer's group here." };
  const agentDir = agentRoot();
  updateAccounts(agentDir, (a) => {
    a.logins = a.logins.filter((l) => l.id !== id);
    for (const entry of Object.values(a.devices)) entry.order = entry.order.filter((x) => x !== id);
  });
  deleteLoginFiles(agentDir, id);
  try {
    clearStanding(agentDir, id);
  } catch {
    /* nothing recorded */
  }
  dropLoginReservation(id, agentDir);
  return { ok: true };
}

// ---- the routes ---------------------------------------------------------------------------------------

async function json(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/** A peer's call answered: its JSON body, or the refusal its status means. Never echoes the body of an error. */
async function peerCall<T>(mesh: Pick<MeshApi, "peerFetch">, peer: string, name: string, path: string, body: unknown): Promise<T | Refusal> {
  let res: Response;
  try {
    res = await mesh.peerFetch(peer, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(PEER_CALL_TIMEOUT_MS) });
  } catch {
    return { code: "peer-offline", error: `${name} can't be reached.` };
  }
  if (res.status === 404) {
    await res.body?.cancel();
    return { code: "needs-update", error: `${name} needs an update.` };
  }
  let out: unknown;
  try {
    out = await res.json();
  } catch {
    out = undefined;
  }
  if (!res.ok) {
    const r = out as { code?: unknown; error?: unknown } | undefined;
    const code = typeof r?.code === "string" ? (r.code as HandOverCode) : "refused";
    return { code, error: typeof r?.error === "string" ? r.error.slice(0, 300) : `${name} refused it (HTTP ${res.status}).` };
  }
  return out as T;
}

/** A linked Sova as messages name it: its label, else its id. */
const sovaName = (peer: { id: string; label?: string }): string => peer.label?.trim() || peer.id;
const nameOf = (note: HandedOverLogin): string => note.peerLabel?.trim() || note.peer;

export function mountClaudeHandover(app: Hono, mesh: Pick<MeshApi, "peerFetch" | "peers">): void {
  const limit = bodyLimit({ maxSize: FILES_LIMIT, onError: (c) => c.json({ error: "Too large" }, 413) });
  /** The calling linked computer's caller, or null (not a peer: these routes are the peer listener's only). */
  const peerOf = (c: Context): string | null => {
    const by = callerOf(c).by;
    return by.startsWith(PEER_CALLER_PREFIX) ? by : null;
  };
  const answer = (c: Context, r: object) => c.json(r, "code" in r ? 409 : 200, { "Cache-Control": "no-store" });

  app.post("/api/peer/claude-handover/arrive", limit, async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, await arrive(caller, await json(c)));
  });
  app.post("/api/peer/claude-handover/return", async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, await giveBack(caller, await json(c)));
  });
  app.post("/api/peer/claude-handover/release", async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, release(caller, await json(c)));
  });

  app.post("/api/claude/accounts/:id/hand-over", async (c) => {
    const id = c.req.param("id");
    const b = ((await json(c)) ?? {}) as { peer?: unknown; group?: unknown };
    if (typeof b.peer !== "string" || !isGroupId(b.group)) return c.json({ error: "Expected { peer, group }" }, 400);
    const peer = mesh.peers().find((p) => p.id === b.peer);
    if (!peer) return answer(c, { code: "peer-offline", error: "No such linked Sova." });
    const agent = poolAgent();
    if (!agent) return answer(c, { code: "refused", error: "The mesh is off on this computer." });
    const group = b.group;
    const before = readAccounts(agentRoot()).value.logins.find((l) => l.id === id);
    const done = await agent.handOver(id, async (files, info) => {
      const r = await peerCall<{ ok: true }>(mesh, peer.id, sovaName(peer), "/api/peer/claude-handover/arrive", { login: { id, ...info }, group, files });
      return "code" in r ? r : { ok: true };
    });
    if ("code" in done) return answer(c, done);
    const plan = planLabel(before?.identity);
    const row: HandedOverLogin = {
      id,
      ...(before?.identity?.email ? { email: before.identity.email } : {}),
      ...(plan ? { plan } : {}),
      ...(before?.label ? { label: before.label } : {}),
      peer: peer.id,
      ...(peer.label ? { peerLabel: peer.label } : {}),
      at: Date.now(),
      group,
    };
    writeHandedOver((l) => {
      l[id] = row;
    });
    return answer(c, { ok: true, handedOver: row });
  });

  app.post("/api/claude/accounts/:id/take-back", async (c) => {
    const id = c.req.param("id");
    const note = readHandedOver()[id];
    if (!note) return answer(c, { code: "not-handed", error: "This computer didn't hand over that login." });
    // Back here already, its release by the linked Sova still owed: ask that again only.
    if (note.releasePending) return answer(c, await finishRelease(id, note));
    const agent = poolAgent();
    if (!agent) return answer(c, { code: "refused", error: "The mesh is off on this computer." });
    // Credentials are taken only from the Sova it went to, only for a login it handed over.
    const back = await peerCall<{ files: LoginFiles; identity: ClaudeLoginIdentity | null; label?: string; addedAt: number }>(mesh, note.peer, nameOf(note), "/api/peer/claude-handover/return", { id });
    if ("code" in back) return answer(c, back);
    if (!back || !plausibleFiles(back.files)) return answer(c, { code: "refused", error: `${nameOf(note)} sent no usable sign-in.` });
    await agent.takenBack(id, back.files, { identity: cleanIdentity(back.identity), ...(str(back.label, 80) ? { label: back.label } : {}), addedAt: typeof back.addedAt === "number" ? back.addedAt : Date.now() });
    writeHandedOver((l) => {
      l[id] = { ...note, releasePending: true };
    });
    return answer(c, await finishRelease(id, note));
  });

  /** Tell the linked Sova to drop its copy; the note stays (releasePending) until it has, and a take-back asks again. */
  async function finishRelease(id: string, note: HandedOverLogin): Promise<{ ok: true }> {
    const released = await peerCall<{ ok: true }>(mesh, note.peer, nameOf(note), "/api/peer/claude-handover/release", { id });
    if ("code" in released) {
      console.warn(`[claude-handover] ${id} is back here; the linked Sova's copy stays unused until it is released (${released.code})`);
      return { ok: true };
    }
    writeHandedOver((l) => {
      delete l[id];
    });
    return { ok: true };
  }
}
