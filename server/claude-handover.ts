import { randomUUID } from "node:crypto";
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
  planLabel,
  readAccounts,
  readLeaving,
  readLoginUse,
  updateAccounts,
  writeGiveBack,
  type ClaudeLoginIdentity,
} from "../pi-config/extensions/claude-code/accounts.ts";
import { isGroupId, mayTakeBack, readReservations, UNREADABLE_TEXT, usesReserved, type LoginReservations, type ReservationGroup } from "../pi-config/extensions/claude-code/login-reservations.ts";
import { PEER_CALLER_PREFIX } from "../shared/senders";
import type { HandedOverLogin, TakenBack } from "../shared/protocol";
import { KILL_GRACE_MS } from "./claude-pool/agent";
import { poolAgent } from "./claude-pool/index";
import { deleteLoginFiles, parseMovedFrom, plausibleFiles, readLoginFiles, storeLoginFiles, type LoginFiles, type MovedFrom } from "./claude-pool/creds";
import { dropLoginReservation, setLoginReservation } from "./login-reservations";
import type { MeshApi } from "./mesh";
import { sharesWith } from "./mesh/access";
import type { PeerEntry } from "./mesh/peers";
import { callerOf } from "./session-senders";
import { agentRoot, stateRoot } from "./state-root";

/**
 * Moving a Claude login to a linked Sova that reserves logins, and taking it back (§app.claude-logins/move-to-linked):
 * the one path by which a login moves between two Sovas whose link shares no logins. Both sides are on every Sova.
 * Credentials cross only between the two servers, over the peer listener; nothing here logs them, and no answer to a
 * page carries them.
 *
 * Never over a link that shares logins (both sides' grants of Sync logins: only then do their pools exchange anything):
 * there the two are one pool, which moves logins itself. Both sides refuse it, before anything is stopped or stored.
 * `pool` is what the giving side's pool will say of the login once it is gone (creds.ts MovedFrom), so that word never
 * counts against the copy that moved, should it arrive later or through another Sova.
 *
 * On the computer the login leaves (its own page or an extension's key):
 *   POST /api/claude/accounts/:id/hand-over {peer, group}  the pool agent drains it, sends it, deletes its copy
 *   POST /api/claude/accounts/:id/take-back                 asks it back from the Sova it went to, waiting for it
 *   GET  /api/claude/accounts carries `handedOver` (handedOverRows), the note of where each went.
 * On the Sova that reserves it (peer listener, the sessions grant; a caller listed in the group, or, to take a login
 * back, the one that moved it here, whatever became of its group):
 *   POST /api/peer/claude-handover/check    {group, shares}: whether it would take one, asked before anything stops
 *   POST /api/peer/claude-handover/arrive   {login: {id, identity, label?, addedAt}, group, files, shares, pool}
 *   POST /api/peer/claude-handover/return   {id, attempt}: asked again each second; {waiting: true} while a reply on it
 *                                           runs, then its files
 *   POST /api/peer/claude-handover/cancel   {id, attempt}: the computer gave up without its files; it works here again
 *   POST /api/peer/claude-handover/release  {id}: the computer stored it; this copy and its reservation go
 */

const PEER_CALL_TIMEOUT_MS = 20_000;
/** A login's chats on the Sova that reserved it finish their reply first, up to this long; then it is stopped. SOVA_LOGIN_RETURN_DRAIN_MS: tests. */
const returnDrainMs = (): number => Number(process.env.SOVA_LOGIN_RETURN_DRAIN_MS) || 2 * 60_000;
/** A take-back not asked for again for this long is over (above a call's timeout and a short break). */
const RETURN_LEASE_MS = 30_000;
/** How long the files' read waits for Claude Code's locks: under a call's timeout, so no read outlives its ask. */
const READ_FILES_MS = 10_000;
/** The computer taking a login back asks this often, and for this long in all: past the drain and its stop. */
const ASK_EVERY_MS = 1_000;
const ASK_FOR_MS = 145_000;
/** With the asks' last call, a whole take-back stays under the 180 s its callers wait. */
const RELEASE_TIMEOUT_MS = 10_000;
/** Once answered, a Sova that stops answering (a restart, a break in the link) is asked again for this long. */
const LOST_MS = 45_000;
/** A call-off that can't reach the other Sova is tried again this often, this many times. */
const CALL_OFF_EVERY_MS = 15_000;
const CALL_OFF_TRIES = 40;
const FILES_LIMIT = 256 * 1024;

export type HandOverCode = "not-held" | "busy" | "peer-offline" | "needs-update" | "reservations-off" | "not-in-group" | "refused" | "not-handed" | "not-mover" | "shares-logins";
type Refusal = { code: HandOverCode; error: string };
interface GivenBack { files: LoginFiles; identity: ClaudeLoginIdentity | null; label?: string; addedAt: number; pool?: MovedFrom }

// ---- the note on the computer it left ---------------------------------------------------------------

/** A note as this computer keeps it: `peerNode` is the node id the linked Sova goes by, whatever peer id a later link gives it. */
type HandedOverNote = HandedOverLogin & { peerNode?: string };
type LinkedPeer = Pick<PeerEntry, "id" | "label" | "nodeId">;

const handedFile = (): string => join(stateRoot(), "claude-handed-over.json");

/** The logins this computer handed over, by id; a missing or unreadable file lists none. */
export function readHandedOver(): Record<string, HandedOverNote> {
  try {
    const raw = JSON.parse(readFileSync(handedFile(), "utf8")) as { logins?: Record<string, HandedOverNote> };
    const out: Record<string, HandedOverNote> = {};
    for (const [id, l] of Object.entries(raw.logins ?? {})) if (isLoginId(id) && l && typeof l.peer === "string") out[id] = l;
    return out;
  } catch {
    return {};
  }
}
/**
 * `note` with the linked Sova as it is linked now, or null while it isn't. The same computer linked again may have
 * another peer id, so its node id comes first; then the peer id, for a note without one and for a Sova whose own
 * identity changed since.
 */
function linkedNow(note: HandedOverNote, peers: readonly LinkedPeer[]): HandedOverNote | null {
  const same = note.peerNode ? peers.find((p) => p.nodeId === note.peerNode) : undefined;
  if (same) return { ...note, peer: same.id, ...(same.label ? { peerLabel: same.label } : {}) };
  return peers.some((p) => p.id === note.peer) ? note : null;
}

/** The notes as GET /api/claude/accounts lists them: each says when its Sova isn't linked any more. */
export function handedOverRows(peers: readonly LinkedPeer[]): HandedOverLogin[] {
  return Object.values(readHandedOver()).map((note) => {
    const { peerNode: _node, ...row } = linkedNow(note, peers) ?? { ...note, unlinked: true as const };
    return row;
  });
}

function writeHandedOver(change: (logins: Record<string, HandedOverNote>) => void): void {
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

/** The reservations record while there is one and it can be read, on or off; null otherwise. */
function reservationsHere(): LoginReservations | null {
  const state = readReservations(agentRoot());
  return state.kind === "ok" ? state.record : null;
}

/**
 * Whether this Sova would take a login for `group` from `caller` now, or why not. `granted`: it grants that computer
 * Sync logins; `shares`: that computer says it grants this one the same. Both on, the two are one pool. A computer that
 * doesn't say counts as sharing.
 */
export function check(caller: string, body: unknown, granted = false): { ok: true } | Refusal {
  const b = (body ?? {}) as { group?: unknown; shares?: unknown };
  const group = groupFor(b.group, caller);
  if ("code" in group) return group;
  if (granted && b.shares !== false) return { code: "shares-logins", error: "The two Sovas share logins. Turn off Sync logins between them first, then move the login." };
  return { ok: true };
}

export async function arrive(caller: string, body: unknown, granted = false): Promise<{ ok: true } | Refusal> {
  const b = (body ?? {}) as { pool?: unknown; login?: { id?: unknown; identity?: unknown; label?: unknown; addedAt?: unknown }; group?: unknown; files?: unknown };
  const id = b.login?.id;
  if (!isLoginId(id) || !plausibleFiles(b.files)) return { code: "refused", error: "Not a Claude login." };
  const allowed = check(caller, body, granted);
  if ("code" in allowed) return allowed;
  const group = groupFor(b.group, caller);
  if ("code" in group) return group;
  const agentDir = agentRoot();
  const logins = new ClaudeLogins({ agentDir });
  const accounts = logins.accounts();
  const known = accounts.logins.some((l) => l.id === id);
  const bringer = reservationsHere()?.broughtBy?.[id];
  // Here already (its answer was lost, say): only from the computer that brought it, or another could replace its sign-in.
  if (known && bringer !== caller) return { code: "refused", error: "A Claude login with that id is already here." };
  // Reserved before it is registered: no chat outside its group can take it, even for a moment. Who brought it is kept
  // in the same write.
  setLoginReservation(id, group.id, agentDir, caller);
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
  poolAgent()?.movedIn(id, parseMovedFrom(b.pool));
  return { ok: true };
}

/**
 * One ask of a take-back, answered at once: the computer asks again each second with the same `attempt` until its files
 * come (or a refusal). Everything between asks is in the login's leaving mark, so a restart here changes nothing:
 * - the first ask sets the login aside: its chats here move to their next login, or wait, as their reply ends;
 * - while a reply runs, each ask renews the mark for RETURN_LEASE_MS; an asker that is gone stops renewing it, and the
 *   login works here again. At the drain's end its processes are stopped, as a hand-over stops them;
 * - nothing runs on it: the mark is made to stand, and its files are answered. That computer may hold them from here
 *   on, so only its own release or call-off (callOff) ends the mark: two live copies of one sign-in break each other.
 * It goes by the record, on or off. The mark keeps this Sova's pool off it too, and one the pool moved to another device
 * before it was reserved is refused with nothing changed.
 */
export async function giveBack(caller: string, body: unknown, drainMs = returnDrainMs()): Promise<GivenBack | { waiting: true } | Refusal> {
  const { id, attempt: given } = (body ?? {}) as { id?: unknown; attempt?: unknown };
  const attempt = str(given, 64);
  const rules = reservationsHere();
  if (isLoginId(id) && rules && !mayTakeBack(rules, id, caller) && usesReserved(rules, id, caller)) return { code: "not-mover", error: "Only the computer that moved this login to this Sova can take it back." };
  if (!isLoginId(id) || !attempt || !rules || !mayTakeBack(rules, id, caller)) return { code: "not-handed", error: "That Claude login isn't reserved for this computer's group here." };
  // Called off already: an ask that comes in late never sets the login aside again.
  if (calledOff.get(id) === attempt) return { code: "refused", error: "That take-back was called off." };
  const agentDir = agentRoot();
  const agent = poolAgent();
  if (agent?.moving(id)) return { code: "busy", error: "That Claude login is already moving; try again in a minute." };
  const away = agent?.heldElsewhere(id);
  if (away) return { code: "refused", error: `That Claude login is on ${away} now: the linked Sova's pool moved it there. Take it back once it is on that Sova again.` };
  const record = readAccounts(agentDir).value.logins.find((l) => l.id === id);
  if (!record) return { code: "not-handed", error: "That Claude login isn't here." };
  const mark = readLeaving(agentDir, id);
  const asked = mark?.giveBack;
  if (asked && asked.by !== caller) return { code: "busy", error: "That Claude login is already moving; try again in a minute." };
  const now = Date.now();
  const wait = (at: number, killedAt?: number): { waiting: true } => {
    writeGiveBack(agentDir, id, { at, until: now + RETURN_LEASE_MS, giveBack: { by: caller, attempt, ...(killedAt ? { killedAt } : {}) } });
    return { waiting: true };
  };
  if (!mark || !asked) return wait(now);
  if (!asked.sent) {
    wait(mark.at, asked.killedAt); // renewed first: nothing starts on it while this looks
    const use = agent?.useNow(id) ?? readLoginUse(agentDir, id);
    if (use.inUse || use.children.length) {
      if (now - mark.at < drainMs) return { waiting: true };
      const killedAt = asked.killedAt ?? now;
      if (now - killedAt > 2 * KILL_GRACE_MS) {
        clearLeaving(agentDir, id);
        return { code: "busy", error: "Claude processes on that login didn't stop; try again." };
      }
      for (const pid of use.children) {
        try {
          process.kill(pid, now - killedAt > KILL_GRACE_MS ? "SIGKILL" : "SIGTERM");
        } catch {
          /* gone */
        }
      }
      return wait(mark.at, killedAt);
    }
  }
  // The stamp its removed mark in this pool will carry: kept, so the release writes the one that computer was told.
  const gone = agent?.goneMark(id);
  const goneAt = asked.goneAt ?? gone?.at;
  writeGiveBack(agentDir, id, { at: mark.at, giveBack: { by: caller, attempt, sent: true, ...(goneAt !== undefined ? { goneAt } : {}) } });
  try {
    const files = await readLoginFiles(loginDir(agentDir, id), READ_FILES_MS);
    return { files, identity: record.identity, ...(record.label ? { label: record.label } : {}), addedAt: record.addedAt, ...(gone && goneAt !== undefined ? { pool: { ...gone, at: goneAt } } : {}) };
  } catch {
    clearLeaving(agentDir, id);
    return { code: "refused", error: "Its sign-in couldn't be read here." };
  }
}

/** The last take-back called off, per login (giveBack). */
const calledOff = new Map<string, string>();

/**
 * The computer gave up take-back `attempt` and holds none of the login's files: the login works here again. Only the
 * computer whose try set it aside, and only that try: a later one may hold the files.
 */
export function callOff(caller: string, body: unknown): { ok: true } | Refusal {
  const { id, attempt } = (body ?? {}) as { id?: unknown; attempt?: unknown };
  const asked = isLoginId(id) ? readLeaving(agentRoot(), id)?.giveBack : undefined;
  if (!isLoginId(id) || asked?.by !== caller || asked.attempt !== attempt) return { code: "not-handed", error: "That Claude login isn't being taken back by this computer." };
  calledOff.set(id, asked.attempt);
  clearLeaving(agentRoot(), id);
  return { ok: true };
}

/** The computer stored the files it was answered: this copy and its reservation go. Only the computer that was answered. */
export function release(caller: string, body: unknown): { ok: true } | Refusal {
  const id = (body as { id?: unknown } | null)?.id;
  const asked = isLoginId(id) ? readLeaving(agentRoot(), id)?.giveBack : undefined;
  if (!isLoginId(id) || !asked?.sent || asked.by !== caller) return { code: "not-handed", error: "That Claude login wasn't given back to this computer." };
  const agentDir = agentRoot();
  updateAccounts(agentDir, (a) => {
    a.logins = a.logins.filter((l) => l.id !== id);
    for (const entry of Object.values(a.devices)) entry.order = entry.order.filter((x) => x !== id);
  });
  poolAgent()?.movedOut(id, asked.goneAt);
  try {
    clearStanding(agentDir, id);
  } catch {
    /* nothing recorded */
  }
  dropLoginReservation(id, agentDir);
  deleteLoginFiles(agentDir, id); // last: its mark is what a release asked again goes by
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
async function peerCall<T>(mesh: Pick<MeshApi, "peerFetch">, peer: string, name: string, path: string, body: unknown, timeoutMs = PEER_CALL_TIMEOUT_MS): Promise<T | Refusal> {
  let res: Response;
  try {
    res = await mesh.peerFetch(peer, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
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
  return out && typeof out === "object" ? (out as T) : { code: "refused", error: `${name} sent an answer that couldn't be read.` };
}

/** A linked Sova as messages name it: its label, else its id. */
const sovaName = (peer: { id: string; label?: string }): string => peer.label?.trim() || peer.id;
const nameOf = (note: HandedOverLogin): string => note.peerLabel?.trim() || note.peer;

/** Nothing of the Sova a login went to is linked here: none left (the mesh is off then), or not that one. */
const notLinkedRefusal = (name: string): Refusal => ({
  code: "peer-offline",
  error: `This computer is no longer linked to ${name}. Link this same computer to it again, then take the login back.`,
});

/** What the moving computer says when the two share logins: which Sova, why, and what to do. */
const sharesLoginsRefusal = (name: string): Refusal => ({
  code: "shares-logins",
  error: `This computer and ${name} share logins, so both already use one pool of Claude logins and a login can't be moved between them. On the Mesh page, turn off Sync logins for ${name} first, then move it.`,
});

export function mountClaudeHandover(app: Hono, mesh: Pick<MeshApi, "peerFetch" | "peers" | "mayShareWith" | "requestPeer">): void {
  const limit = bodyLimit({ maxSize: FILES_LIMIT, onError: (c) => c.json({ error: "Too large" }, 413) });
  /** The calling linked computer's caller, or null (not a peer: these routes are the peer listener's only). */
  const peerOf = (c: Context): string | null => {
    const by = callerOf(c).by;
    return by.startsWith(PEER_CALLER_PREFIX) ? by : null;
  };
  const answer = (c: Context, r: object) => c.json(r, "code" in r ? 409 : 200, { "Cache-Control": "no-store" });

  /** Whether this Sova grants the calling one Sync logins. */
  const granted = (c: Context): boolean => {
    const peer = mesh.requestPeer(c);
    return !peer || sharesWith(mesh, peer.id, "sync.logins");
  };
  app.post("/api/peer/claude-handover/check", async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, check(caller, await json(c), granted(c)));
  });
  app.post("/api/peer/claude-handover/arrive", limit, async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, await arrive(caller, await json(c), granted(c)));
  });
  app.post("/api/peer/claude-handover/return", async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, await giveBack(caller, await json(c)));
  });
  app.post("/api/peer/claude-handover/cancel", async (c) => {
    const caller = peerOf(c);
    if (!caller) return c.json({ error: "Not found" }, 404);
    return answer(c, callOff(caller, await json(c)));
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
    /** Both calls say whether this computer grants the other Sync logins, as it stands at that moment. */
    const tell = async (path: string, body: object): Promise<{ ok: true } | Refusal> => {
      const r = await peerCall<{ ok: true }>(mesh, peer.id, sovaName(peer), `/api/peer/claude-handover/${path}`, { group, shares: sharesWith(mesh, peer.id, "sync.logins"), ...body });
      if (!("code" in r)) return { ok: true };
      return r.code === "shares-logins" ? sharesLoginsRefusal(sovaName(peer)) : r;
    };
    // Asked first: a refusal leaves the login working here, with nothing stopped, sent or deleted.
    const would = await tell("check", {});
    if ("code" in would) return answer(c, would);
    const done = await agent.handOver(id, (files, { pool, ...info }) => tell("arrive", { login: { id, ...info }, files, pool }));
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
      l[id] = { ...row, peerNode: peer.nodeId };
    });
    return answer(c, { ok: true, handedOver: row });
  });

  /** One take-back per login at a time: a second press gets the first one's answer. */
  const taking = new Map<string, Promise<TakenBack | Refusal>>();
  app.post("/api/claude/accounts/:id/take-back", async (c) => {
    const id = c.req.param("id");
    let run = taking.get(id);
    if (!run) {
      run = takeBack(id).finally(() => taking.delete(id));
      taking.set(id, run);
    }
    return answer(c, await run);
  });

  /** `releasePending`: the login is back, its release still owed. */
  async function takeBack(id: string): Promise<TakenBack | Refusal> {
    const kept = readHandedOver()[id];
    if (!kept) return { code: "not-handed", error: "This computer didn't hand over that login." };
    const linked = linkedNow(kept, mesh.peers());
    const note = linked ?? kept;
    // Back here already (noted, or stopped just before the note), its release by the linked Sova still owed: ask that
    // only. Its files are never asked for again: they would replace a sign-in used here since.
    if (note.releasePending || readAccounts(agentRoot()).value.logins.some((l) => l.id === id)) return finishRelease(id, note);
    const agent = poolAgent();
    if (!linked || !agent) return notLinkedRefusal(nameOf(note));
    // Credentials are taken only from the Sova it went to, only for a login it handed over.
    const attempt = randomUUID();
    const got = await askBack(id, note, attempt);
    if ("code" in got) return got;
    try {
      await agent.takenBack(id, got.files, { identity: cleanIdentity(got.identity), ...(str(got.label, 80) ? { label: got.label } : {}), addedAt: typeof got.addedAt === "number" ? got.addedAt : Date.now(), pool: parseMovedFrom(got.pool) });
    } catch (err) {
      console.warn(`[claude-handover] ${id} couldn't be stored here: ${err instanceof Error ? err.message : String(err)}`);
      // Called off only once nothing of it is left here; else it stays set aside there until it is taken back again.
      if (agent.undoTakenBack(id)) void sendCallOff(id, note, attempt);
      return { code: "refused", error: "Its sign-in couldn't be stored on this computer." };
    }
    writeHandedOver((l) => {
      l[id] = { ...note, releasePending: true };
    });
    return finishRelease(id, note);
  }

  /** Ask the linked Sova for login `id` until it answers its files; given up, the login works there again. */
  async function askBack(id: string, note: HandedOverNote, attempt: string): Promise<GivenBack | Refusal> {
    const name = nameOf(note);
    const began = Date.now();
    let heard = 0; // when it last answered
    let end: Refusal | undefined;
    while (!end) {
      const r = await peerCall<GivenBack | { waiting: true }>(mesh, note.peer, name, "/api/peer/claude-handover/return", { id, attempt });
      const now = Date.now();
      if (!("code" in r)) {
        heard = now;
        if (!("waiting" in r)) {
          if (plausibleFiles(r.files)) return r;
          end = { code: "refused", error: `${name} sent no usable sign-in.` };
        }
      } else if (r.code === "not-mover") end = { ...r, error: `Only the computer that moved this login to ${name} can take it back.` };
      else if (r.code !== "peer-offline" || !heard || now - heard > LOST_MS) end = r;
      if (!end && now - began > ASK_FOR_MS) end = { code: "busy", error: `${name} is still using that login; try again.` };
      if (!end) await new Promise((ok) => setTimeout(ok, ASK_EVERY_MS));
    }
    // Never answered: the most that happened there is a first ask, whose mark ends by itself.
    if (heard) void sendCallOff(id, note, attempt);
    return end;
  }

  /** Call take-back `attempt` off at the linked Sova, again while it can't be reached: it names its try, so it never undoes a later one. */
  async function sendCallOff(id: string, note: HandedOverNote, attempt: string): Promise<void> {
    for (let i = 0; i < CALL_OFF_TRIES; i++) {
      const r = await peerCall<{ ok: true }>(mesh, note.peer, nameOf(note), "/api/peer/claude-handover/cancel", { id, attempt });
      if (!("code" in r) || r.code !== "peer-offline") return;
      await new Promise((ok) => setTimeout(ok, CALL_OFF_EVERY_MS).unref());
    }
  }

  /** Tell the linked Sova to drop its copy; the note stays (releasePending) until it has, and a take-back asks again. */
  async function finishRelease(id: string, note: HandedOverNote): Promise<TakenBack> {
    // Another computer may be linked under the peer id this note has (linkedNow): its word that it holds no copy isn't that Sova's.
    const itself = !note.peerNode || mesh.peers().some((p) => p.id === note.peer && p.nodeId === note.peerNode);
    const released = await peerCall<{ ok: true }>(mesh, note.peer, nameOf(note), "/api/peer/claude-handover/release", { id }, RELEASE_TIMEOUT_MS);
    // `not-handed`: it holds no copy given back to this computer any more (an earlier release whose answer was lost).
    if ("code" in released && !(released.code === "not-handed" && itself)) {
      writeHandedOver((l) => {
        if (l[id]?.at === note.at) l[id].releasePending = true;
      });
      console.warn(`[claude-handover] ${id} is back here; the linked Sova's copy stays unused until it is released (${released.code})`);
      return { ok: true, releasePending: true };
    }
    writeHandedOver((l) => {
      if (l[id]?.at === note.at) delete l[id]; // not the note of a move made since
    });
    return { ok: true };
  }
}
