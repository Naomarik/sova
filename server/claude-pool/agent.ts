import { claudeReserved, groupLabel, readReservations, UNREADABLE_TEXT } from "../../pi-config/extensions/claude-code/login-reservations.ts";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  ACCOUNTS_DIR_NAME,
  LOCAL_DEVICE_ID,
  PICKS_DIR_NAME,
  claudeConfigDirEnv,
  clearLeaving,
  clearLoginPick,
  isLoginId,
  loginDir,
  markLeaving,
  pidAlive,
  planLabel,
  poolAgentPath,
  readAccounts,
  readAccountsState,
  readLeaving,
  readLoginPicks,
  readLoginUse,
  readWants,
  readiness,
  reservedText,
  updateAccounts,
  type ClaudeLoginIdentity,
  type LeavingReason,
} from "../../pi-config/extensions/claude-code/accounts.ts";
import { deleteKeychainItem, keychainApplies, keychainItemState, readKeychainItemText, type KeychainOptions } from "../../pi-config/extensions/claude-code/keychain.ts";
import type { ClaudeLoginStanding, ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";
import { writeFileAtomic } from "../sync/logins-stores";
import { stateRoot } from "../state-root";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import {
  activateStaged,
  credentialsHash,
  credentialsText,
  deleteLoginFiles,
  dropStaged,
  hasCredentials,
  hasStaged,
  loginFilesWith,
  plausibleFiles,
  readLoginFiles,
  stageLoginFiles,
  readMovedFrom,
  storeLoginFiles,
  writeMovedFrom,
  INCOMING_DIR_NAME,
  type LoginFiles,
  type MovedFrom,
} from "./creds";
import {
  accountLimitNow,
  cantMoveNow,
  emptyDoc,
  livePullFor,
  mergeDocs,
  mergeReg,
  MAX_POOL_SKEW_MS,
  newPoolLogin,
  parseDoc,
  plausible,
  poolOrder,
  reg,
  reservedFor,
  returnAskState,
  returnAskedAt,
  expireReturnAsk,
  sameDoc,
  standingNow,
  RETURN_ASK_TTL_MS,
  type PoolCantMoveReason,
  type PoolDoc,
  type PoolLogin,
  type PoolStanding,
  type PoolUsage,
  type Reg,
} from "./doc";
import { readJournal, setOp, type JournalOp } from "./journal";

/**
 * The pool agent (§app.claude-logins/pool … /migration): one per Sova server while the mesh is on.
 * It keeps the pool document, lends free logins while this device is the keeper, borrows for the
 * processes here that need one (their `claude-pool/wants/`), returns logins (limit, sign-in
 * failure, the user's request, a pin elsewhere, 30 minutes idle on a device that is not the
 * keeper and not picked by hand), and replays its journal after a crash. Transport-agnostic: peers are `PoolPeer`s (HTTP over the peer listener in production,
 * direct calls in tests).
 *
 * Invariants (DESIGN-phase2.md §0): a login runs on at most one device (a second copy exists only
 * staged or leaving, never selected, every process on it drained); a copy is deleted only after
 * the receiver stored its own; `holder.seq` is advanced only by the device that durably has the
 * credentials for the new holder.
 */

export interface LendRequest {
  requestId: string;
  excludeAccounts?: string[];
  excludeLogins?: string[];
  /** Only this login (a pinned one the asker takes proactively). */
  only?: string;
}
export type LendReply =
  | { offer: { id: string; seq: number; files: LoginFiles; identity: ClaudeLoginIdentity | null; addedAt: number } }
  | { none: string };
export interface CommitRequest { requestId: string; id: string; seq: number }
export type CommitReply = { ok: true; doc: PoolDoc } | { cancelled: string };
export interface ReturnRequest {
  id: string;
  /** The holder seq the sender held it at. */
  seq: number;
  files: LoginFiles;
  standing: PoolStanding | null;
  identity: ClaudeLoginIdentity | null;
  addedAt: number;
  /** The login's pull register as the sender has it (a chat's pull it is returning for), so the keeper keeps it for the requester even before gossip brings it. Older keepers ignore it. */
  pullFor?: Reg<string | null>;
}
export type ReturnReply = { ok: true; doc: PoolDoc } | { refused: string; superseded?: boolean };

/** How this device reaches a login's holder: itself, up, offline, or kept apart by a grant (§mesh.peers/grants). */
export type HolderReach = "self" | "up" | "offline" | "not-shared" | "denied";
/** Why a chat's pull of a login can't be asked. */
export type PullRefusal = "unknown" | "here" | "free" | "offline" | "not-shared" | "denied" | "pinned" | "off" | "standing" | "cant-hand-over" | "no-keeper";
/** A chat's pull of a login, as this device sees it (`pullStatus`). */
export type PullStatus =
  | { state: "none" }
  | { state: "asked"; at: number }
  | { state: "reserved" }
  | { state: "here" }
  | { state: "failed"; why: "offline" | "not-shared" | "denied" | "cant-hand-over" | "expired" | "taken"; detail?: PoolCantMoveReason };

export interface PoolPeer {
  readonly id: string;
  doc(): Promise<PoolDoc>;
  pushDoc(doc: PoolDoc): Promise<PoolDoc>;
  lend(req: LendRequest): Promise<LendReply>;
  commit(req: CommitRequest): Promise<CommitReply>;
  giveBack(req: ReturnRequest): Promise<ReturnReply>;
}

export interface PoolAgentOptions {
  agentDir: string;
  stateDir: string;
  /** This device's mesh id. */
  self: () => string;
  selfLabel?: () => string;
  peers: () => PoolPeer[];
  /**
   * Peer labels and up-state, for the view and for "stuck". `shared: false`: this device doesn't
   * share logins with it; `denied`: it refuses this device's pool calls (it doesn't share logins
   * with this device). Absent: shared.
   */
  peerInfo?: () => Array<{ id: string; label: string; up: boolean; shared?: boolean; denied?: boolean }>;
  /** Claude Code's own directory here (a login's shared links point into it). */
  defaultClaudeDir: string;
  /** false: this device syncs API keys only and never holds a subscription login. */
  canHold?: () => boolean;
  now?: () => number;
  pidAlive?: (pid: number) => boolean;
  /** Whether a lease's child pid is still a process on that login directory (accounts.ts claudeRunsOn). */
  runsOn?: (pid: number, dir: string, since?: number, now?: number) => boolean;
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  idleMs?: number;
  offerTtlMs?: number;
  /** How long a lend waits for the idle children on a keeper-held login it frees to let go (real time). */
  freeWaitMs?: number;
  /** Drain bounds: after a limit/auth failure or idleness, and after the user's request or a pin. */
  quickCutMs?: number;
  slowCutMs?: number;
  tickMs?: number;
  /** How long a tick reuses its /proc view (procScan); 0 = scan every tick. Actions rescan anyway. */
  procScanMs?: number;
  syncMs?: number;
  /** Test seam: throws at a named step to simulate a crash there. */
  crash?: (step: string) => void;
  /**
   * Processes that run `claude` with CLAUDE_CONFIG_DIR = a login's directory, by directory: the
   * safety net for processes that keep no lease (started before this version, or by hand).
   * Default: Linux /proc; elsewhere nothing.
   */
  procScan?: () => Map<string, number[]>;
  log?: (message: string) => void;
  /** How a login's macOS keychain item is asked (platform, exec); test seam (§app.claude-logins/macos-keychain). */
  keychain?: KeychainOptions;
}

const IDLE_MS = 30 * 60_000;
const OFFER_TTL_MS = 2 * 60_000;
const QUICK_CUT_MS = 2 * 60_000;
const SLOW_CUT_MS = 15 * 60_000;
const TICK_MS = 5_000;
const PROC_SCAN_MS = 60_000;
/** agent.json is rewritten when its device or pid changes, else once this old (readers want < 30 s). */
const HEARTBEAT_MS = 10_000;
const SYNC_MS = 60_000;
export const KILL_GRACE_MS = 10_000;
const FREE_WAIT_MS = 8_000;

/**
 * `claude` processes by the CLAUDE_CONFIG_DIR in their environment (Linux /proc; this user's
 * processes only, the rest are unreadable). A process counts when its command is `claude`, or its
 * command line names claude (a node-run CLI). Its own descendants inherit the variable but are
 * not counted, so a tool's shell is never taken for Claude.
 */
export function scanClaudeProcs(): Map<string, number[]> {
  const out = new Map<string, number[]>();
  if (process.platform !== "linux") return out;
  let pids: string[] = [];
  try { pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n)); } catch { return out; }
  for (const pid of pids) {
    if (Number(pid) === process.pid) continue;
    let comm = "";
    try { comm = readFileSync(`/proc/${pid}/comm`, "latin1").trim(); } catch { continue; }
    if (comm !== "claude") {
      let cmd = "";
      try { cmd = readFileSync(`/proc/${pid}/cmdline`, "latin1"); } catch { continue; }
      if (!/(^|[\/\0 ])claude([\0 .\-]|$)|fake-claude/.test(cmd)) continue;
    }
    let env: string;
    try { env = readFileSync(`/proc/${pid}/environ`, "latin1"); } catch { continue; }
    const at = env.indexOf("CLAUDE_CONFIG_DIR=");
    if (at < 0 || (at > 0 && env[at - 1] !== "\0")) continue;
    const dir = env.slice(at + "CLAUDE_CONFIG_DIR=".length, env.indexOf("\0", at) < 0 ? undefined : env.indexOf("\0", at));
    const list = out.get(dir) ?? [];
    list.push(Number(pid));
    out.set(dir, list);
  }
  return out;
}

export const poolDocPath = (stateDir: string): string => join(stateDir, "claude-pool.json");

/** The pool document's read point answer: the keeper, the lending order and the pooled logins in force. */
export type ClaudePoolInForce = InForceOf<"accounts.pool-keeper" | "accounts.pool-order" | "accounts.pool-logins">;

/** The pool document as its file holds it, parsed strictly; null when it is missing, unreadable or refused. */
function readPoolDocument(stateDir: string): PoolDoc | null {
  try {
    return parseDoc(JSON.parse(readFileSync(poolDocPath(stateDir), "utf8")));
  } catch {
    return null;
  }
}

/** The pool document behind each read point answer: the same single read, so PoolAgent.doc() never opens the file itself. */
const poolDocs = new WeakMap<ClaudePoolInForce, PoolDoc>();

/**
 * The one read point of Settings → Accounts' Claude login pool (rule R3): `accounts.pool-keeper`,
 * `accounts.pool-order` and `accounts.pool-logins` in force from the pool document (<state root>/claude-pool.json),
 * read afresh at every call through the owner's strict whole-document parse (parseDoc): a valid version 1 document
 * is stored (a null keeper, an empty order or no logins included); a missing, unreadable or refused document holds
 * the defaults (null, [], {}). PoolAgent.doc() and every reader answer through the same read.
 */
export function claudePoolInForce(stateDir: string = stateRoot()): ClaudePoolInForce {
  const doc = readPoolDocument(stateDir);
  const answer: ClaudePoolInForce = doc
    ? {
        "accounts.pool-keeper": { value: doc.keeper.value, why: "stored", stored: doc.keeper.value },
        "accounts.pool-order": { value: doc.order.value, why: "stored", stored: doc.order.value },
        "accounts.pool-logins": { value: doc.logins, why: "stored", stored: doc.logins },
      }
    : {
        "accounts.pool-keeper": { value: null, why: "default", stored: undefined },
        "accounts.pool-order": { value: [], why: "default", stored: undefined },
        "accounts.pool-logins": { value: {}, why: "default", stored: undefined },
      };
  poolDocs.set(answer, doc ?? emptyDoc());
  return answer;
}

/** The whole pool document in force: claudePoolInForce's read, not a private one (PoolAgent.doc()). */
function poolDocumentInForce(stateDir: string = stateRoot()): PoolDoc {
  return poolDocs.get(claudePoolInForce(stateDir)) ?? emptyDoc();
}

/** A chat archived or deleted: its hand-picks end, on every login here (`<login dir>/.sova-picks/`). */
export function clearPicksOf(agentDir: string, sessionId: string): void {
  let names: string[] = [];
  try { names = readdirSync(join(agentDir, ACCOUNTS_DIR_NAME)); } catch { return; }
  for (const id of names) if (isLoginId(id)) clearLoginPick(agentDir, id, sessionId);
}

/** A pull register a returning holder sent, when it is one a real edit could have written (doc.ts bounds). */
function sentPull(v: unknown, now: number): Reg<string | null> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const value = r.value;
  if (!(value === null || (typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)))) return null;
  if (typeof r.at !== "number" || !Number.isFinite(r.at) || r.at < 0 || r.at > now + MAX_POOL_SKEW_MS) return null;
  if (typeof r.by !== "string" || r.by.length > 64) return null;
  return { value, at: r.at, by: r.by };
}

/** A pool standing as the wire shows it. */
function wireStanding(s: PoolStanding | null, now: number): ClaudeLoginStanding {
  if (s?.kind === "limit") return { state: "limited", until: s.until ?? now, ...(s.window ? { window: s.window } : {}) };
  return s?.kind === "auth" ? { state: "auth" } : { state: "ready" };
}

/**
 * The Claude logins reserved for groups of computers here (login id → group; §app.claude-logins/reserved), which the
 * pool never lends or frees, switched on or off; null while their record can't be read (nothing is lent).
 */
function reservedLogins(agentDir: string): Record<string, string> | null {
  const state = readReservations(agentDir);
  if (state.kind === "absent") return {};
  return state.kind === "closed" ? null : claudeReserved(state.record);
}

/** Why login `id` can't leave this device for anywhere: it is reserved for a group here, or the record can't be read. */
function reservedHereRefusal(agentDir: string, id: string): string | null {
  const state = readReservations(agentDir);
  if (state.kind === "closed") return UNREADABLE_TEXT;
  if (state.kind !== "ok") return null;
  const group = claudeReserved(state.record)[id];
  return group ? reservedText(groupLabel(state.record, group)) : null;
}

export class PoolAgent {
  private readonly o: Required<Pick<PoolAgentOptions, "idleMs" | "offerTtlMs" | "freeWaitMs" | "quickCutMs" | "slowCutMs" | "tickMs" | "procScanMs" | "syncMs">> & PoolAgentOptions;
  private readonly now: () => number;
  private readonly alive: (pid: number) => boolean;
  private timer?: ReturnType<typeof setInterval>;
  private syncTimer?: ReturnType<typeof setInterval>;
  private pushTimer?: ReturnType<typeof setTimeout>;
  /** Logins with an async step running in this process (one at a time per login). */
  private readonly busyIds = new Set<string>();
  private borrowing = false;
  private readonly startedAt: number;
  private ticking = false;
  /** The last heartbeat written (agent.json): its content, and when. */
  private lastBeat?: { key: string; at: number };
  /** This pass's /proc view (scanClaudeProcs): read once per tick or incoming call, dropped after. */
  private procs?: { at: number; map: Map<string, number[]> };
  /**
   * The last activity seen on each login held here, at its holder seq: a lease goes with its child
   * (reaped idle, torn down), so without this a login would look unused since it was taken.
   */
  private readonly seenActive = new Map<string, { seq: number; at: number }>();

  constructor(options: PoolAgentOptions) {
    this.o = { idleMs: IDLE_MS, offerTtlMs: OFFER_TTL_MS, freeWaitMs: FREE_WAIT_MS, quickCutMs: QUICK_CUT_MS, slowCutMs: SLOW_CUT_MS, tickMs: TICK_MS, procScanMs: PROC_SCAN_MS, syncMs: SYNC_MS, ...options };
    this.now = options.now ?? Date.now;
    this.alive = options.pidAlive ?? pidAlive;
    this.startedAt = this.now();
  }

  private get self(): string { return this.o.self(); }
  private log(message: string): void { (this.o.log ?? ((m) => console.log(`[claude-pool] ${m}`)))(message); }
  private crash(step: string): void { this.o.crash?.(step); }
  private canHold(): boolean { return this.o.canHold?.() ?? true; }

  // ---- lifecycle ------------------------------------------------------------------------------

  /** Recover the journal, form or join the pool (migration), start the timers. */
  async start(): Promise<void> {
    this.heartbeat();
    this.migrate();
    this.dropOwnPulls();
    await this.tick();
    if (this.o.tickMs > 0) {
      this.timer = setInterval(() => void this.tick(), this.o.tickMs);
      this.timer.unref?.();
    }
    if (this.o.syncMs > 0) {
      this.syncTimer = setInterval(() => void this.syncAll(), this.o.syncMs);
      this.syncTimer.unref?.();
    }
    void this.syncAll();
  }

  /**
   * A chat's pull lives in its server's memory: after a restart nothing here waits for it, so this
   * device's own pull marks go (the Return they rode on stays; the login then lands plain Free).
   */
  dropOwnPulls(): void {
    const now = this.now();
    this.updateDoc((doc) => {
      for (const l of Object.values(doc.logins)) if (l.pullFor.value === this.self) l.pullFor = reg(null, now, this.self);
    });
  }

  stop(): void {
    clearInterval(this.timer);
    clearInterval(this.syncTimer);
    clearTimeout(this.pushTimer);
    this.timer = this.syncTimer = this.pushTimer = undefined;
    try { rmSync(poolAgentPath(this.o.agentDir), { force: true }); } catch { /* gone */ }
  }

  private heartbeat(): void {
    try {
      const now = this.now();
      const key = JSON.stringify([process.pid, this.self]);
      if (this.lastBeat?.key === key && now - this.lastBeat.at < HEARTBEAT_MS && existsSync(poolAgentPath(this.o.agentDir))) return;
      mkdirSync(join(this.o.agentDir, "claude-pool"), { recursive: true });
      writeFileAtomic(poolAgentPath(this.o.agentDir), JSON.stringify({ v: 1, pid: process.pid, at: now, device: this.self }));
      this.lastBeat = { key, at: now };
    } catch (err) {
      this.log(`heartbeat: ${String(err)}`);
    }
  }

  // ---- the document -------------------------------------------------------------------------

  doc(): PoolDoc {
    return poolDocumentInForce(this.o.stateDir);
  }
  private writeDoc(doc: PoolDoc): void {
    mkdirSync(this.o.stateDir, { recursive: true });
    writeFileAtomic(poolDocPath(this.o.stateDir), `${JSON.stringify(doc)}\n`);
  }
  /** Read, change, write (when changed), and push to the peers soon. */
  updateDoc(change: (doc: PoolDoc) => void): PoolDoc {
    const before = this.doc();
    const next = structuredClone(before);
    change(next);
    if (!sameDoc(before, next)) {
      this.writeDoc(next);
      this.schedulePush();
    }
    return next;
  }
  /** Merge a peer's document in (its implausible stamps ignored, doc.ts `plausible`); true when ours changed. */
  mergeIn(theirs: PoolDoc, from = "a peer"): boolean {
    const ours = this.doc();
    const { doc, ignored } = plausible(theirs, ours, this.now());
    for (const field of ignored) this.logIgnored(from, field, theirs);
    const merged = mergeDocs(ours, doc);
    if (sameDoc(ours, merged)) return false;
    this.writeDoc(merged);
    return true;
  }
  /** Once per peer, field and value: the same document comes back at every exchange. */
  private readonly ignoredSeen = new Set<string>();
  private logIgnored(from: string, field: string, theirs: PoolDoc): void {
    const [id, name] = field.includes(".") ? field.split(".") as [string, string] : [undefined, field];
    const value = id ? (theirs.logins[id] as unknown as Record<string, unknown>)[name] : (theirs as unknown as Record<string, unknown>)[name];
    const key = `${from}\0${field}\0${JSON.stringify(value)}`;
    if (this.ignoredSeen.has(key)) return;
    if (this.ignoredSeen.size >= 1024) this.ignoredSeen.clear();
    this.ignoredSeen.add(key);
    this.log(`ignored ${field} from ${from}: stamped more than an hour ahead, or its holder counter too far ahead`);
  }
  private schedulePush(): void {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = undefined;
      void this.pushAll();
    }, 300);
    this.pushTimer.unref?.();
  }
  async pushAll(): Promise<void> {
    const doc = this.doc();
    await Promise.all(this.o.peers().map(async (peer) => {
      try {
        const back = await peer.pushDoc(doc);
        if (this.mergeIn(back, peer.id)) this.schedulePush();
      } catch { /* down: it pulls when it comes up */ }
    }));
  }
  /** Pull from and push to every peer (and after a peer comes up: `syncWith`). */
  async syncAll(): Promise<void> {
    await Promise.all(this.o.peers().map((p) => this.syncWith(p)));
  }
  async syncWith(peer: PoolPeer): Promise<void> {
    try {
      const theirs = await peer.doc();
      this.mergeIn(theirs, peer.id);
      const back = await peer.pushDoc(this.doc());
      this.mergeIn(back, peer.id);
    } catch { /* down */ }
  }

  /** POST /api/peer/claude-pool/doc: merge theirs, answer the merged document. */
  receiveDoc(theirs: unknown, from?: string): PoolDoc | null {
    const doc = parseDoc(theirs);
    if (!doc) return null;
    this.mergeIn(doc, from);
    return this.doc();
  }

  // ---- migration (§app.claude-logins/migration) -----------------------------------------------

  /**
   * Every login already here joins the pool where it is: held by this device (or kept free here,
   * `device: null`), `local` rewritten to the mesh id. A login kept free here that a process still
   * runs on (the mesh was off) is claimed as held first, so it is never lent under it. Nothing is
   * signed out, moved or deleted.
   */
  migrate(): void {
    const self = this.self;
    const now = this.now();
    let accounts;
    try {
      accounts = readAccounts(this.o.agentDir);
    } catch {
      return;
    }
    if (accounts.state === "malformed") return;
    const claimed = new Set<string>();
    const rewrite = accounts.value.logins.some((l) => l.device === LOCAL_DEVICE_ID)
      || accounts.value.logins.some((l) => l.device === null && this.use(l.id).inUse);
    if (rewrite) {
      updateAccounts(this.o.agentDir, (a) => {
        for (const l of a.logins) {
          if (l.device === LOCAL_DEVICE_ID) l.device = self;
          if (l.device === null && this.use(l.id).inUse) { l.device = self; claimed.add(l.id); }
        }
        if (a.devices[LOCAL_DEVICE_ID] && !a.devices[self]) {
          a.devices[self] = a.devices[LOCAL_DEVICE_ID]!;
          delete a.devices[LOCAL_DEVICE_ID];
        }
      });
      accounts = readAccounts(this.o.agentDir);
    }
    const journal = readJournal(this.o.stateDir);
    this.updateDoc((doc) => {
      for (const l of accounts.value.logins) {
        if (journal.ops[l.id]) continue;
        // Being taken back by the linked Sova it came from: it joins no pool it is about to leave.
        if (readLeaving(this.o.agentDir, l.id)?.giveBack) continue;
        const here = l.device === self;
        const free = l.device === null;
        if (!here && !free) continue;
        const known = doc.logins[l.id];
        if (!known) {
          doc.logins[l.id] = newPoolLogin({ addedAt: l.addedAt, identity: l.identity, ...(l.label ? { label: l.label } : {}), enabled: l.enabled, device: self, free, now });
          if (here && readMovedFrom(this.o.agentDir, l.id)) this.enter(doc, l.id);
        } else if (claimed.has(l.id) && known.holder.device === self) {
          known.holder = { device: self, free: false, seq: known.holder.seq + 1, at: now };
        }
      }
      const mine = Object.values(doc.logins).some((l) => l.holder.device === self);
      if (!doc.keeper.value && doc.keeper.at === 0 && mine) doc.keeper = reg(self, now, self);
      if (doc.order.at === 0 && accounts.value.devices[self]?.order.length) {
        doc.order = reg(accounts.value.devices[self]!.order.filter(isLoginId), now, self);
      }
    });
  }

  // ---- the tick -------------------------------------------------------------------------------

  /** One pass: heartbeat, journal, wants, what each login here should do next. Never throws. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    if (!this.procs || this.now() - this.procs.at >= this.o.procScanMs) this.procs = undefined;
    try {
      this.heartbeat();
      await this.recover();
      await this.serveWants();
      this.decide();
      await this.progressLeaves();
      await this.takePinned();
      this.expireOffers();
      this.sweepIncoming();
      this.publishUsage();
      this.expireAsks();
      this.followDoc();
    } catch (err) {
      this.log(`tick: ${(err as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }

  /** Registry logins here: id → device (self = held, null = kept free). */
  private registry(): Map<string, { device: string | null; identity: ClaudeLoginIdentity | null; addedAt: number }> {
    const out = new Map<string, { device: string | null; identity: ClaudeLoginIdentity | null; addedAt: number }>();
    const read = readAccounts(this.o.agentDir);
    for (const l of read.value.logins) out.set(l.id, { device: l.device, identity: l.identity, addedAt: l.addedAt });
    return out;
  }
  private registryPut(id: string, device: string | null, identity: ClaudeLoginIdentity | null, addedAt: number, label?: string, enabled = true): void {
    updateAccounts(this.o.agentDir, (a) => {
      const existing = a.logins.find((l) => l.id === id);
      if (existing) {
        existing.device = device;
        if (identity) existing.identity = identity;
        return;
      }
      a.logins.push({ id, addedAt, enabled, device, identity, ...(label ? { label } : {}) });
    });
  }
  private registryDrop(id: string): void {
    updateAccounts(this.o.agentDir, (a) => {
      a.logins = a.logins.filter((l) => l.id !== id);
      for (const entry of Object.values(a.devices)) entry.order = entry.order.filter((x) => x !== id);
    });
  }

  /**
   * Who runs on a login here: the leases (accounts.ts), plus any `claude` process whose
   * environment names the login's directory (no lease: started before this version, or by hand).
   * Such a process counts as busy: nothing says when it last worked.
   */
  private use(id: string): { inUse: boolean; busy: boolean; lastActiveAt: number; children: number[] } {
    const leased = readLoginUse(this.o.agentDir, id, this.alive, this.now(), this.o.runsOn);
    this.procs ??= { at: this.now(), map: (this.o.procScan ?? scanClaudeProcs)() };
    const dir = join(this.o.agentDir, ACCOUNTS_DIR_NAME, id);
    const extra = (this.procs.map.get(dir) ?? []).filter((pid) => !leased.children.includes(pid) && this.alive(pid));
    if (!extra.length) return leased;
    return { inUse: true, busy: true, lastActiveAt: this.now(), children: [...leased.children, ...extra] };
  }

  /** When a login held here was last used: its leases now, or what was seen before they went. */
  private lastActive(id: string, l: PoolLogin, use: ReturnType<PoolAgent["use"]>): number {
    const seen = this.seenActive.get(id);
    const at = Math.max(use.busy ? this.now() : use.lastActiveAt, seen?.seq === l.holder.seq ? seen.at : 0);
    this.seenActive.set(id, { seq: l.holder.seq, at });
    return Math.max(at, l.holder.at, this.startedAt);
  }

  /** A chat here picked this login by hand and is still on it (accounts.ts readLoginPicks). */
  private picked(id: string): boolean {
    return readLoginPicks(this.o.agentDir, id).length > 0;
  }

  // ---- journal recovery -----------------------------------------------------------------------

  private async recover(): Promise<void> {
    const journal = readJournal(this.o.stateDir);
    for (const [id, op] of Object.entries(journal.ops)) {
      if (this.busyIds.has(id)) continue;
      if (op.op === "lend" && op.state === "committing") await this.guard(id, () => this.finishLend(id, op));
      else if (op.op === "borrow") await this.guard(id, () => this.resumeBorrow(id, op));
    }
  }

  private async guard(id: string, fn: () => Promise<void> | void): Promise<void> {
    if (this.busyIds.has(id)) return;
    this.busyIds.add(id);
    try {
      await fn();
    } catch (err) {
      this.log(`${id}: ${(err as Error).message}`);
    } finally {
      this.busyIds.delete(id);
    }
  }

  // ---- keeper: lending ------------------------------------------------------------------------

  private lendable(doc: PoolDoc, asker: string, req: LendRequest): string[] {
    const reg = this.registry();
    const journal = readJournal(this.o.stateDir);
    const now = this.now();
    // A login reserved for a group is never lent; while the reservations can't be read, nothing is (§app.claude-logins/reserved).
    const reserved = reservedLogins(this.o.agentDir);
    if (!reserved) return [];
    const ok = (id: string): boolean => {
      const l = doc.logins[id];
      if (!l || l.removed.value || !l.enabled.value || reserved[id]) return false;
      if (l.holder.device !== this.self || !l.holder.free) return false;
      if (reg.get(id)?.device !== null) return false;
      // A keychain-only one (kept here by a keeper Mac) goes only where it was asked for: a pin or a pull.
      if (!hasCredentials(this.o.agentDir, id)) {
        if (!(req.only === id && this.keychainOnly(id))) return false;
        // Its item couldn't be read since it was pinned or pulled: not read again until asked again.
        if (cantMoveNow(l) && l.cantMove.at >= Math.max(l.pin.at, l.pullFor.at)) return false;
      }
      if (journal.ops[id] || this.busyIds.has(id)) return false;
      // Being taken back by the linked Sova it came from (claude-handover.ts giveBack): it may be live there already.
      if (readLeaving(this.o.agentDir, id)?.giveBack) return false;
      if (l.pin.value && l.pin.value !== asker) return false;
      const kept = reservedFor(doc, id, now);
      if (kept && kept !== asker && l.pin.value !== asker) return false;
      if (standingNow(doc, id, now)) return false;
      if (req.excludeLogins?.includes(id)) return false;
      const account = l.identity?.accountUuid;
      if (account && req.excludeAccounts?.includes(account)) return false;
      if (req.only && req.only !== id) return false;
      if (this.use(id).inUse) return false;
      return true;
    };
    const order = poolOrder(doc).filter(ok);
    return [...order.filter((id) => doc.logins[id]!.pin.value === asker), ...order.filter((id) => doc.logins[id]!.pin.value !== asker)];
  }

  /** POST /api/peer/claude-pool/lend (at the keeper): offer the first lendable login. */
  async lend(asker: string, req: LendRequest): Promise<LendReply> {
    this.procs = undefined;
    const doc = this.doc();
    if (doc.keeper.value !== this.self) return { none: "not the keeper" };
    if (typeof req?.requestId !== "string" || !req.requestId || req.requestId.length > 64) return { none: "bad request" };
    let id = this.lendable(doc, asker, req)[0];
    if (!id) id = await this.freeIdleHeld(asker, req);
    if (!id) return { none: "no free login" };
    this.busyIds.add(id);
    try {
      const read = await this.readMovable(id);
      if (!("files" in read)) {
        this.log(`could not offer ${id}: ${read.failed}`);
        // A keeper Mac that can't read the item: every device is told why (at this hold), as a holder tells it.
        const reason = read.failed;
        if (reason !== "none") {
          this.updateDoc((d) => {
            const l = d.logins[id];
            if (l && l.holder.device === this.self) l.cantMove = reg({ seq: l.holder.seq, reason }, this.now(), this.self);
          });
        }
        return { none: "its sign-in could not be read" };
      }
      const files = read.files;
      const login = this.doc().logins[id]!;
      const seq = login.holder.seq + 1;
      setOp(this.o.stateDir, id, { op: "lend", state: "offered", peer: asker, seq, requestId: req.requestId, at: this.now(), credentialsHash: credentialsHash(files.credentials), ...("itemMtime" in read ? { itemMtime: read.itemMtime } : {}) });
      this.crash("lend-offered");
      this.log(`offered ${id} to ${asker}`);
      return { offer: { id, seq, files, identity: login.identity, addedAt: login.addedAt } };
    } finally {
      this.busyIds.delete(id);
    }
  }

  /**
   * Nothing free, and a peer asks: free one login this keeper holds, so logins still go where they
   * are needed although the keeper never returns its own for idleness. Only one unused for idleMs,
   * not busy, not picked by hand, pinned nowhere (or to the asker), ready. Idle children on it here
   * let go first (the leaving mark; a bounded wait, given up when one gets busy). The keeper's chats
   * lose an idle login only to a real borrow.
   */
  private async freeIdleHeld(asker: string, req: LendRequest): Promise<string | undefined> {
    const doc = this.doc();
    const reg = this.registry();
    const journal = readJournal(this.o.stateDir);
    const state = readAccountsState(this.o.agentDir);
    const now = this.now();
    const found: Array<{ id: string; inUse: boolean }> = [];
    const reserved = reservedLogins(this.o.agentDir);
    if (!reserved) return undefined;
    for (const id of poolOrder(doc)) {
      const l = doc.logins[id]!;
      if (l.removed.value || !l.enabled.value || reserved[id]) continue;
      if (l.holder.device !== this.self || l.holder.free || reg.get(id)?.device !== this.self) continue;
      if (journal.ops[id] || this.busyIds.has(id) || !hasCredentials(this.o.agentDir, id)) continue;
      if (l.pin.value && l.pin.value !== asker) continue;
      if (standingNow(doc, id, now) || readLeaving(this.o.agentDir, id)) continue;
      const s = state.logins[id];
      if (s?.kind === "auth" || (s?.kind === "limit" && (s.until ?? s.at + 15 * 60_000) > now)) continue;
      if (req.excludeLogins?.includes(id) || (req.only && req.only !== id)) continue;
      const account = l.identity?.accountUuid;
      if (account && req.excludeAccounts?.includes(account)) continue;
      if (this.picked(id)) continue;
      const use = this.use(id);
      if (use.busy || now - this.lastActive(id, l, use) < this.o.idleMs) continue;
      found.push({ id, inUse: use.inUse || use.children.length > 0 });
    }
    const pick = found.find((c) => !c.inUse) ?? found[0];
    if (!pick) return undefined;
    const id = pick.id;
    this.busyIds.add(id);
    try {
      if (pick.inUse) {
        markLeaving(this.o.agentDir, id, "idle", now);
        const until = Date.now() + this.o.freeWaitMs;
        for (;;) {
          this.procs = undefined;
          const use = this.use(id);
          if (!use.inUse && !use.children.length) break;
          if (use.busy || Date.now() >= until) {
            clearLeaving(this.o.agentDir, id);
            return undefined;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      this.keepHere(id, `idle, freed for ${asker}`);
    } finally {
      this.busyIds.delete(id);
    }
    this.procs = undefined;
    return this.lendable(this.doc(), asker, req).includes(id) ? id : undefined;
  }

  /** POST /api/peer/claude-pool/lend/commit: the asker staged it; drop ours and hand it over. */
  async commit(asker: string, req: CommitRequest): Promise<CommitReply> {
    if (!req || !isLoginId(req.id)) return { cancelled: "bad request" };
    this.procs = undefined;
    const op = readJournal(this.o.stateDir).ops[req.id];
    if (op?.op === "lend" && op.requestId === req.requestId && op.peer === asker && op.seq === req.seq) {
      if (op.state === "offered") {
        // Nothing here may have run on it since the offer (the mesh was off meanwhile, say):
        // a changed copy would make the staged one stale.
        const text = await this.credentialsNow(req.id);
        if (!text || credentialsHash(text) !== op.credentialsHash || this.use(req.id).inUse) {
          setOp(this.o.stateDir, req.id, undefined);
          return { cancelled: "the login changed here since the offer" };
        }
        setOp(this.o.stateDir, req.id, { ...op, state: "committing" });
        this.crash("lend-committing");
      }
      await this.finishLend(req.id, { ...op, state: "committing" });
      return { ok: true, doc: this.doc() };
    }
    const holder = this.doc().logins[req.id]?.holder;
    if (holder && holder.device === asker && !holder.free && holder.seq >= req.seq) return { ok: true, doc: this.doc() };
    return { cancelled: "no such offer" };
  }

  private async finishLend(id: string, op: Extract<JournalOp, { op: "lend" }>): Promise<void> {
    // Out of the registry first: from here the copy is never selected, even with the mesh off.
    this.registryDrop(id);
    this.updateDoc((doc) => {
      const l = doc.logins[id];
      if (l && l.holder.seq < op.seq) l.holder = { device: op.peer, free: false, seq: op.seq, at: this.now() };
    });
    this.crash("lend-deleting");
    // The receiver stored its copy: a Mac's keychain item goes too (the op stays until it has).
    if (!(await this.dropKeychainItem(id, op))) return;
    deleteLoginFiles(this.o.agentDir, id);
    setOp(this.o.stateDir, id, undefined);
    this.log(`lent ${id} to ${op.peer}`);
  }

  /** Offers nobody committed within the TTL go back to free. */
  private expireOffers(): void {
    const journal = readJournal(this.o.stateDir);
    for (const [id, op] of Object.entries(journal.ops)) {
      if (op.op === "lend" && op.state === "offered" && this.now() - op.at > this.o.offerTtlMs && !this.busyIds.has(id)) {
        setOp(this.o.stateDir, id, undefined);
        this.log(`offer of ${id} to ${op.peer} expired`);
      }
    }
  }

  // ---- borrowing ------------------------------------------------------------------------------

  /** Serve this device's borrow requests, one borrow at a time. */
  private async serveWants(): Promise<void> {
    const wants = readWants(this.o.agentDir);
    if (!wants.length) return;
    for (const { file, want } of wants) {
      if (!this.alive(want.pid)) { rmSync(file, { force: true }); continue; }
      // A pick in the composer names one login: answered once that one is here, never by another.
      const satisfied = want.only
        ? readAccounts(this.o.agentDir).value.logins.some((l) => l.id === want.only && l.device === this.self)
        : this.heldUsable(want.excludeAccounts, want.excludeLogins);
      if (satisfied) { rmSync(file, { force: true }); continue; }
      if (this.borrowing) return;
      const got = await this.borrow({ requestId: randomBytes(8).toString("hex"), ...(want.excludeAccounts ? { excludeAccounts: want.excludeAccounts } : {}), ...(want.excludeLogins ? { excludeLogins: want.excludeLogins } : {}), ...(want.only ? { only: want.only } : {}) });
      if (!got) this.log(`borrow for pid ${want.pid}: nothing to borrow`);
      rmSync(file, { force: true });
    }
  }

  /** A login held here that a spawn could take now (enabled, ready, not leaving, not excluded). */
  private heldUsable(excludeAccounts: readonly string[] = [], excludeLogins: readonly string[] = []): boolean {
    const accounts = readAccounts(this.o.agentDir).value;
    const state = readAccountsState(this.o.agentDir);
    const now = this.now();
    return accounts.logins.some((l) => {
      if (l.device !== this.self || !l.enabled || excludeLogins.includes(l.id)) return false;
      if (l.identity?.accountUuid && excludeAccounts.includes(l.identity.accountUuid)) return false;
      if (readLeaving(this.o.agentDir, l.id)) return false;
      const s = state.logins[l.id];
      if (s?.kind === "limit" && (s.until ?? s.at + 15 * 60_000) > now) return false;
      if (s?.kind === "auth") return false;
      return hasCredentials(this.o.agentDir, l.id) || this.keychainOnly(l.id);
    });
  }

  /** Borrow one login from the keeper (or take one kept here, when this device is the keeper). */
  async borrow(req: LendRequest): Promise<string | undefined> {
    if (!this.canHold() || this.borrowing) return undefined;
    const doc = this.doc();
    const keeper = doc.keeper.value;
    if (!keeper) return undefined;
    this.borrowing = true;
    try {
      if (keeper === this.self) return this.takeLocal(doc, req);
      const peer = this.o.peers().find((p) => p.id === keeper);
      if (!peer) return undefined;
      const reply = await peer.lend(req);
      if (!("offer" in reply)) return undefined;
      const { id, seq, files, identity, addedAt } = reply.offer;
      if (!isLoginId(id) || !plausibleFiles(files) || readJournal(this.o.stateDir).ops[id]) return undefined;
      let result: string | undefined;
      await this.guard(id, async () => {
        stageLoginFiles(this.o.agentDir, id, files);
        setOp(this.o.stateDir, id, { op: "borrow", state: "staged", peer: keeper, seq, requestId: req.requestId, at: this.now() });
        this.crash("borrow-staged");
        // Remember who it is, in case the commit's answer is lost and the doc brings the rest.
        this.pendingIdentity.set(id, { identity, addedAt });
        if (await this.commitBorrow(id, peer, { op: "borrow", state: "staged", peer: keeper, seq, requestId: req.requestId, at: this.now() })) result = id;
      });
      return result;
    } catch (err) {
      this.log(`borrow: ${(err as Error).message}`);
      return undefined;
    } finally {
      this.borrowing = false;
    }
  }
  private readonly pendingIdentity = new Map<string, { identity: ClaudeLoginIdentity | null; addedAt: number }>();

  /** Ask the keeper to commit a staged borrow; activate on its yes, drop the stage on its no. */
  private async commitBorrow(id: string, peer: PoolPeer, op: Extract<JournalOp, { op: "borrow" }>): Promise<boolean> {
    const reply = await peer.commit({ requestId: op.requestId, id, seq: op.seq });
    if ("cancelled" in reply) {
      dropStaged(this.o.agentDir, id);
      setOp(this.o.stateDir, id, undefined);
      this.log(`borrow of ${id} cancelled: ${reply.cancelled}`);
      return false;
    }
    this.mergeIn(reply.doc, peer.id);
    await this.activate(id, op);
    return true;
  }

  private async activate(id: string, op: Extract<JournalOp, { op: "borrow" }>): Promise<void> {
    setOp(this.o.stateDir, id, { ...op, state: "activating" });
    this.crash("borrow-activating");
    await activateStaged(this.o.agentDir, id, this.o.defaultClaudeDir);
    const known = this.doc().logins[id];
    const pending = this.pendingIdentity.get(id);
    clearLeaving(this.o.agentDir, id);
    this.registryPut(id, this.self, known?.identity ?? pending?.identity ?? null, known?.addedAt ?? pending?.addedAt ?? this.now(), known?.label.value ?? undefined, known?.enabled.value ?? true);
    this.updateDoc((doc) => {
      const l = doc.logins[id];
      if (l && l.holder.seq < op.seq) l.holder = { device: this.self, free: false, seq: op.seq, at: this.now() };
      if (l) this.pullDone(l);
    });
    setOp(this.o.stateDir, id, undefined);
    this.pendingIdentity.delete(id);
    this.log(`borrowed ${id} from ${op.peer}`);
  }

  /** A borrow the journal left open: finish it, retry its commit, or drop it. */
  private async resumeBorrow(id: string, op: Extract<JournalOp, { op: "borrow" }>): Promise<void> {
    if (op.state === "activating") { await this.activate(id, op); return; }
    if (!hasStaged(this.o.agentDir, id)) { setOp(this.o.stateDir, id, undefined); return; }
    const holder = this.doc().logins[id]?.holder;
    if (holder && holder.device === this.self && !holder.free && holder.seq >= op.seq) { await this.activate(id, op); return; }
    if (holder && holder.seq >= op.seq) {
      // Committed to someone else (or superseded): our stage is stale.
      dropStaged(this.o.agentDir, id);
      setOp(this.o.stateDir, id, undefined);
      return;
    }
    const peer = this.o.peers().find((p) => p.id === op.peer);
    if (!peer) return;
    try {
      await this.commitBorrow(id, peer, op);
    } catch { /* unreachable: again later, the copy stays staged and unused */ }
  }

  /** The keeper borrowing for itself: a login kept free here becomes held here. */
  private takeLocal(doc: PoolDoc, req: LendRequest): string | undefined {
    const id = this.lendable(doc, this.self, req)[0];
    if (!id) return undefined;
    clearLeaving(this.o.agentDir, id);
    this.registryPut(id, this.self, doc.logins[id]!.identity, doc.logins[id]!.addedAt);
    this.updateDoc((d) => {
      const l = d.logins[id]!;
      l.holder = { device: this.self, free: false, seq: l.holder.seq + 1, at: this.now() };
      this.pullDone(l);
    });
    this.log(`took ${id} (kept here)`);
    return id;
  }

  /** This device's pull of `l` arrived: the request is done (it no longer keeps the login anywhere). */
  private pullDone(l: PoolLogin): void {
    if (l.pullFor.value === this.self) l.pullFor = reg(null, this.now(), this.self);
  }

  /** A free login pinned to this device, or kept at the keeper for this device's pull, ready, at a reachable keeper: take it. */
  private async takePinned(): Promise<void> {
    if (!this.canHold() || this.borrowing) return;
    const doc = this.doc();
    const now = this.now();
    for (const id of poolOrder(doc)) {
      const l = doc.logins[id]!;
      const ours = l.pin.value === this.self || reservedFor(doc, id, now) === this.self;
      if (!ours || !l.holder.free || !l.enabled.value || standingNow(doc, id, now)) continue;
      if (l.holder.device !== doc.keeper.value) continue;
      await this.borrow({ requestId: randomBytes(8).toString("hex"), only: id });
      return;
    }
  }

  // ---- holding: when a login here must leave --------------------------------------------------

  /** Start the leaves this device owes (limit/auth marks, returnAsk, pin, removal, supersede, keeper, idle). */
  private decide(): void {
    const doc = this.doc();
    const journal = readJournal(this.o.stateDir);
    const now = this.now();
    const reserved = reservedLogins(this.o.agentDir);
    for (const [id, r] of this.registry()) {
      if (journal.ops[id] || this.busyIds.has(id)) continue;
      const l = doc.logins[id];
      const held = r.device === this.self;
      const kept = r.device === null;
      if (!held && !kept) continue;
      if (!l) continue; // not in the pool (yet): migrate() adds it
      // Being taken back by the linked Sova it came from (claude-handover.ts): it may be live there already, so it goes
      // nowhere, whatever the pool says of it and whether it is reserved still; its release deletes this copy.
      if (readLeaving(this.o.agentDir, id)?.giveBack) continue;
      // Moved here since what the document says of it: it is held here, not gone and not another device's.
      if (this.saysOfTheCopyThatLeft(id, l)) { this.updateDoc((d) => this.enter(d, id)); continue; }
      if (l.removed.value) { this.leave(id, "drop", "removed"); continue; }
      if (l.holder.device !== this.self) { this.leave(id, "drop", "superseded"); continue; }
      if (l.holder.free !== kept) {
        // A crash between the registry's write and the document's: the registry (what spawns
        // read) is the truth here; bring the document in line.
        this.updateDoc((d) => { const x = d.logins[id]!; x.holder = { device: this.self, free: kept, seq: x.holder.seq + 1, at: now }; });
      }
      // Reserved for a group here, it never leaves this device (idle, a limit, Return, a pin elsewhere, a new keeper):
      // the keeper, which doesn't know the reservation, would lend it outside the group. While the reservations
      // can't be read, no login leaves (§app.claude-logins/reserved).
      // A mark the pool would move it for is called off; a "user" mark stays: the login is being handed to, or
      // back from, a linked Sova (claude-handover.ts) and stays unused here until that is done.
      if (!reserved || reserved[id]) {
        const mark = reserved && readLeaving(this.o.agentDir, id);
        if (mark && mark.reason !== "user") this.stayHere(id, "reserved for a group here");
        continue;
      }
      // Its sign-in is only in this Mac's keychain: it moves only when asked (Return, a pin
      // elsewhere, a chat's pull), never by itself (idle, a limit, a sign-in failure, a new keeper).
      if (this.keychainOnly(id)) {
        this.decideKeychainOnly(id, l, doc, kept, now);
        continue;
      }
      if (kept) {
        const keeper = doc.keeper.value;
        if (keeper && keeper !== this.self) this.leave(id, "return", "keeper");
        continue;
      }
      const mark = readLeaving(this.o.agentDir, id);
      if (mark) { this.leave(id, "return", mark.reason); continue; }
      if (returnAskState(l, now) === "live") { this.leave(id, "return", "user"); continue; }
      if (l.pin.value && l.pin.value !== this.self) { this.leave(id, "return", "pin"); continue; }
      if (l.pin.value === this.self) continue;
      const use = this.use(id);
      const last = this.lastActive(id, l, use);
      // Idleness never takes a login from the keeper (it has nowhere to send it; a peer's borrow
      // frees one instead, freeIdleHeld), nor from a chat that picked it by hand.
      if (!doc.keeper.value || doc.keeper.value === this.self) continue;
      if (this.picked(id)) continue;
      if (!use.busy && now - last >= this.o.idleMs) this.leave(id, "return", "idle");
    }
  }

  /**
   * A keychain-only login here (a Mac): it leaves for a live Return (or pull) or a pin elsewhere,
   * unless this hold already reported it can't hand it over since that request (a new Return tries
   * again). Any other leaving mark is called off. Kept free here (this Mac is the keeper), it stays
   * free only while pinned to, or kept for a pull of, another device; else it is used here again.
   */
  private decideKeychainOnly(id: string, l: PoolLogin, doc: PoolDoc, kept: boolean, now: number): void {
    const why = "its sign-in is in the macOS keychain";
    if (kept) {
      const keptFor = (l.pin.value && l.pin.value !== this.self) || (reservedFor(doc, id, now) ?? this.self) !== this.self;
      if (!keptFor || doc.keeper.value !== this.self) this.stayHere(id, why);
      return;
    }
    const blocked = cantMoveNow(l) && l.cantMove.by === this.self ? l.cantMove.at : undefined;
    const since = (at: number) => blocked === undefined || at > blocked;
    const asked = returnAskState(l, now) === "live" && since(l.returnAsk.at) ? "user"
      : l.pin.value && l.pin.value !== this.self && since(l.pin.at) ? "pin"
      : undefined;
    const mark = readLeaving(this.o.agentDir, id);
    if (asked) this.leave(id, "return", asked);
    else if (mark) this.stayHere(id, why);
  }

  /** Mark the login leaving and journal the drain; nothing picks it from here on. */
  leave(id: string, kind: "return" | "drop", reason: LeavingReason): void {
    const now = this.now();
    const slow = reason === "user" || reason === "pin";
    const drainless = reason === "keeper";
    markLeaving(this.o.agentDir, id, reason, now);
    this.seenActive.delete(id);
    setOp(this.o.stateDir, id, { op: "leave", kind, state: "draining", reason, at: now, cutAt: now + (drainless ? 0 : slow ? this.o.slowCutMs : this.o.quickCutMs) });
    this.log(`${id} leaves (${kind}: ${reason})`);
  }

  private async progressLeaves(): Promise<void> {
    const journal = readJournal(this.o.stateDir);
    for (const [id, op] of Object.entries(journal.ops)) {
      if (op.op !== "leave") continue;
      await this.guard(id, () => this.progressLeave(id, op));
    }
  }

  private async progressLeave(id: string, op: Extract<JournalOp, { op: "leave" }>): Promise<void> {
    // A keychain-only login leaves only when asked (Return, a pin): a move for any other reason is called off.
    if (op.kind === "return" && op.state !== "deleting" && op.reason !== "user" && op.reason !== "pin" && this.keychainOnly(id)) return this.stayHere(id, "its sign-in is in the macOS keychain");
    if (op.kind === "return" && op.state === "draining") {
      // Reserved here since it started leaving: it stays. While the reservations can't be read, it waits.
      const reserved = reservedLogins(this.o.agentDir);
      if (!reserved) return;
      if (reserved[id]) return this.stayHere(id, "reserved for a group here");
    }
    if (op.state === "draining") {
      // A fresh process list before a cut or a hand-over, never the tick's minute-old one.
      this.procs = undefined;
      const use = this.use(id);
      if (use.inUse || use.children.length) {
        if (this.now() < op.cutAt) return;
        // The cut: every `claude` still on it stops; each owner continues on its next login.
        const signal: NodeJS.Signals = op.killedAt && this.now() - op.killedAt > KILL_GRACE_MS ? "SIGKILL" : "SIGTERM";
        for (const pid of use.children) {
          try { (this.o.kill ?? process.kill)(pid, signal); } catch { /* gone */ }
        }
        if (!op.killedAt) setOp(this.o.stateDir, id, { ...op, killedAt: this.now() });
        return;
      }
      if (op.kind === "drop") {
        setOp(this.o.stateDir, id, { ...op, state: "deleting" });
        return this.finishLeave(id, { ...op, state: "deleting" });
      }
      const doc = this.doc();
      const keeper = doc.keeper.value;
      const l = doc.logins[id];
      if (!l) return this.finishLeave(id, op);
      if (keeper === this.self || !keeper) {
        if (!keeper) return; // nowhere to go yet; stays leaving, unused
        this.keepHere(id, op.reason);
        return;
      }
      setOp(this.o.stateDir, id, { ...op, state: "sending", peer: keeper, seq: l.holder.seq });
      this.crash("return-sending");
      return this.send(id, { ...op, state: "sending", peer: keeper, seq: l.holder.seq });
    }
    if (op.state === "sending") return this.send(id, op);
    if (op.state === "deleting") return this.finishLeave(id, op);
  }

  /**
   * macOS: a login here whose credentials are only its keychain item (no file). The pool moves
   * files only, so it can't leave (§app.claude-logins/macos-keychain). Never true elsewhere, where
   * nothing is asked.
   */
  private keychainOnly(id: string, fresh = false): boolean {
    if (hasCredentials(this.o.agentDir, id)) return false;
    // Only a positive "not found" says there is no item: a failed query (a timeout, a busy system)
    // counts as keychain-only, so a blip never lets the login go by itself or be dropped as empty.
    return this.keychainItem(id, fresh).state !== "absent";
  }
  private keychainItem(id: string, fresh = false) {
    return keychainItemState(this.keychainDir(id), { ...this.o.keychain, fresh });
  }
  /** The CLAUDE_CONFIG_DIR a login here runs with: it names the login's keychain item. */
  private keychainDir(id: string): string | undefined {
    return claudeConfigDirEnv(loginDir(this.o.agentDir, id), this.o.keychain?.env ?? process.env);
  }

  /** Call off any move of a keychain-only login: held and used here again (its standing still counts). */
  private stayHere(id: string, reason: string): void {
    updateAccounts(this.o.agentDir, (a) => { const l = a.logins.find((x) => x.id === id); if (l) l.device = this.self; });
    clearLeaving(this.o.agentDir, id);
    this.updateDoc((doc) => {
      const l = doc.logins[id];
      if (l && (l.holder.device !== this.self || l.holder.free)) l.holder = { device: this.self, free: false, seq: l.holder.seq + 1, at: this.now() };
    });
    setOp(this.o.stateDir, id, undefined);
    this.log(`${id} stays on this device (${reason})`);
  }

  /** This device is the keeper: a held login becomes free here, no transfer (its picks end, as a move ends them). */
  private keepHere(id: string, reason: string): void {
    const standing = this.localStanding(id);
    updateAccounts(this.o.agentDir, (a) => { const l = a.logins.find((x) => x.id === id); if (l) l.device = null; });
    clearLeaving(this.o.agentDir, id);
    rmSync(join(this.o.agentDir, ACCOUNTS_DIR_NAME, id, PICKS_DIR_NAME), { recursive: true, force: true });
    this.updateDoc((doc) => {
      const l = doc.logins[id];
      if (!l) return;
      l.holder = { device: this.self, free: true, seq: l.holder.seq + 1, at: this.now() };
      if (standing !== undefined) l.standing = reg(standing, this.now(), this.self);
    });
    setOp(this.o.stateDir, id, undefined);
    this.log(`${id} is free again (${reason})`);
  }

  /**
   * A login this device holds, as its spawns read it: this host's own standing (an auth mark lasts
   * until its credentials, file or keychain item, change; its reason kept for the chip's hover), not
   * the login's own pool standing, which only learns it when the login is handed on and can be stale
   * for one taken back from free. Ready here still shows a limit the pool knows for another login of
   * the same account. Accounts shows it, as the Usage page does (§app.claude-logins/accounts-tab).
   */
  private heldStanding(doc: PoolDoc, id: string, state: ReturnType<typeof readAccountsState>, now: number): ClaudeLoginStanding {
    const r = readiness(state.logins[id], loginDir(this.o.agentDir, id), now, this.o.keychain);
    if (r.state === "auth") return { state: "auth", ...(r.message ? { message: r.message } : {}) };
    if (r.state === "limited") return { state: "limited", until: r.until, ...(r.window ? { window: r.window } : {}) };
    return wireStanding(accountLimitNow(doc, id, now), now);
  }

  /** What this device knows of a login's standing, to hand on with it: undefined = nothing to say. */
  private localStanding(id: string): PoolStanding | null | undefined {
    const s = readAccountsState(this.o.agentDir).logins[id];
    if (!s) return null;
    if (s.kind === "auth") return { kind: "auth" };
    const until = s.until ?? s.at + 15 * 60_000;
    return until > this.now() ? { kind: "limit", until, ...(s.window ? { window: s.window } : {}) } : null;
  }

  private async send(id: string, op: Extract<JournalOp, { op: "leave" }>): Promise<void> {
    const doc = this.doc();
    const keeper = doc.keeper.value;
    const target = keeper && keeper !== op.peer ? keeper : op.peer;
    if (!target) return;
    if (target === this.self) { this.keepHere(id, op.reason); return; }
    const peer = this.o.peers().find((p) => p.id === target);
    if (!peer) return;
    const l = doc.logins[id];
    // A keychain item is read only when the keeper is there to take it (not once per tick while it is away).
    if (!hasCredentials(this.o.agentDir, id) && this.reach(target) === "offline") return;
    const read = await this.readMovable(id);
    if (!("files" in read)) {
      if (read.failed === "none") { setOp(this.o.stateDir, id, { ...op, kind: "drop", state: "deleting" }); return this.finishLeave(id, { ...op, kind: "drop", state: "deleting" }); }
      return this.cantHandOver(id, read.failed);
    }
    const files = read.files;
    if ("itemMtime" in read) {
      // Saved before it goes, so a restart still knows what was sent. An earlier attempt's reading
      // is kept: a copy sent then may be the one the keeper stored.
      op = { ...op, itemMtime: op.itemMtime !== undefined ? op.itemMtime : read.itemMtime };
      setOp(this.o.stateDir, id, op);
    }
    let reply: ReturnReply;
    try {
      reply = await peer.giveBack({ id, seq: op.seq ?? l?.holder.seq ?? 0, files, standing: this.localStanding(id) ?? null, identity: l?.identity ?? null, addedAt: l?.addedAt ?? this.now(), ...(l && l.pullFor.at > 0 ? { pullFor: l.pullFor } : {}) });
    } catch {
      return; // the keeper is away: the login waits here, unused, and goes when it is back
    }
    if ("refused" in reply) {
      if (reply.superseded) { setOp(this.o.stateDir, id, { ...op, kind: "drop", state: "deleting" }); return this.finishLeave(id, { ...op, kind: "drop", state: "deleting" }); }
      this.log(`return of ${id} refused: ${reply.refused}`);
      return;
    }
    this.mergeIn(reply.doc, peer.id);
    setOp(this.o.stateDir, id, { ...op, state: "deleting" });
    this.crash("return-deleting");
    return this.finishLeave(id, { ...op, state: "deleting" });
  }

  private async finishLeave(id: string, op: Extract<JournalOp, { op: "leave" }>): Promise<void> {
    this.registryDrop(id);
    // A Mac's keychain item goes with the files; until it has, the op stays ("deleting") and is tried again.
    if (!(await this.dropKeychainItem(id, op))) return;
    deleteLoginFiles(this.o.agentDir, id);
    setOp(this.o.stateDir, id, undefined);
    this.log(`${id} left this device`);
  }

  // ---- a Mac's keychain-only login on the move (§app.claude-logins/macos-keychain) ------------

  /**
   * A login's files as they travel: its `.credentials.json`, or on a Mac with no file, its keychain
   * item's text verbatim (read once, here, for this move; never logged or kept). `failed: "none"`:
   * it has no sign-in here at all; otherwise why the keychain item could not be read.
   */
  private async readMovable(id: string): Promise<{ files: LoginFiles; itemMtime?: number | null } | { failed: "none" | PoolCantMoveReason }> {
    const dir = loginDir(this.o.agentDir, id);
    if (hasCredentials(this.o.agentDir, id)) {
      try {
        return { files: await readLoginFiles(dir) };
      } catch (err) {
        if (hasCredentials(this.o.agentDir, id)) throw err;
      }
    }
    const found = this.keychainItem(id, true);
    if (found.state === "absent") return { failed: "none" };
    if (found.state === "unknown") return { failed: "keychain-unreadable" };
    const configDir = this.keychainDir(id);
    const writtenAt = found.mtime;
    const item = await readKeychainItemText(configDir, this.o.keychain);
    if ("failed" in item) return { failed: `keychain-${item.failed}` };
    return { files: await loginFilesWith(dir, item.text), itemMtime: writtenAt ?? null };
  }

  /** The login's credentials text now (file, or keychain item), to compare against an offer's. */
  private async credentialsNow(id: string): Promise<string | undefined> {
    const text = credentialsText(this.o.agentDir, id);
    if (text !== undefined || !this.keychainOnly(id)) return text;
    const item = await readKeychainItemText(this.keychainDir(id), this.o.keychain);
    return "text" in item ? item.text : undefined;
  }

  /**
   * The login has moved on (its receiver stored its copy) or is dropped: delete its keychain item on
   * a Mac, so one refresh token never has two live copies. True when this step is done (the item is
   * gone, kept on purpose, or no keychain applies); false to try again.
   *
   * After a send (a return, a lend) it is deleted only when the op saved when the item sent had been
   * written and the item is still that one. Rewritten since (a refresh here), or with no saved reading
   * (an op from before readings were saved, or attributes that didn't say), it is kept: the copy that
   * moved may hold a spent token, and the live one is never destroyed. A drop (removed, superseded)
   * sent nothing and deletes it.
   */
  private async dropKeychainItem(id: string, op: JournalOp): Promise<boolean> {
    if (!keychainApplies(this.o.keychain)) return true;
    const sent = op.op === "lend" || (op.op === "leave" && op.kind === "return");
    if (sent) {
      const item = this.keychainItem(id, true);
      if (item.state === "absent") return true;
      if (item.state === "unknown") {
        this.log(`${id}: its keychain item could not be checked yet; trying again`);
        return false;
      }
      const was = "itemMtime" in op ? op.itemMtime : undefined;
      if (typeof was !== "number" || item.mtime !== was) {
        this.log(`${id}: its keychain item may have changed since it was sent; kept on this Mac, the copy that moved may need signing in again`);
        return true;
      }
    }
    const gone = await deleteKeychainItem(this.keychainDir(id), this.o.keychain);
    if (!gone) this.log(`${id}: its keychain item could not be deleted yet; trying again`);
    return gone;
  }

  /** The keychain item could not be read for a move: the login stays held here, and every device is told why (at this hold). */
  private cantHandOver(id: string, reason: PoolCantMoveReason): void {
    this.updateDoc((doc) => {
      const l = doc.logins[id];
      if (l && l.holder.device === this.self) l.cantMove = reg({ seq: l.holder.seq, reason }, this.now(), this.self);
    });
    this.stayHere(id, `it could not be handed over: ${reason}`);
  }

  /** POST /api/peer/claude-pool/return (at the keeper): store it, then take it over as free. */
  async receiveReturn(from: string, req: ReturnRequest): Promise<ReturnReply> {
    if (!req || !isLoginId(req.id) || !plausibleFiles(req.files) || !Number.isSafeInteger(req.seq)) return { refused: "bad request" };
    if (!this.canHold()) return { refused: "this device holds no subscription login" };
    const doc = this.doc();
    if (doc.keeper.value !== this.self) return { refused: "not the keeper" };
    const l = doc.logins[req.id];
    if (l && l.holder.seq > req.seq) {
      // Already ours (a resend after a lost answer), or it moved on: never overwrite then.
      if (l.holder.device === this.self && l.holder.free) return { ok: true, doc };
      return { refused: "a newer holder has it", superseded: true };
    }
    if (l && l.holder.device !== from) return { refused: "a newer holder has it", superseded: true };
    if (readJournal(this.o.stateDir).ops[req.id]) return { refused: "busy" };
    await this.guard(req.id, async () => {
      await storeLoginFiles(this.o.agentDir, req.id, this.o.defaultClaudeDir, req.files);
      this.registryPut(req.id, null, l?.identity ?? req.identity, l?.addedAt ?? req.addedAt);
      clearLeaving(this.o.agentDir, req.id);
      this.crash("return-stored");
      this.updateDoc((d) => {
        const now = this.now();
        const cur = d.logins[req.id] ?? newPoolLogin({ addedAt: req.addedAt, identity: req.identity, enabled: true, device: this.self, free: true, seq: req.seq, now });
        cur.holder = { device: this.self, free: true, seq: Math.max(cur.holder.seq, req.seq) + 1, at: now };
        cur.standing = reg(req.standing, now, from);
        const pull = sentPull(req.pullFor, now);
        if (pull) cur.pullFor = mergeReg(cur.pullFor, pull);
        d.logins[req.id] = cur;
      });
      this.log(`${req.id} returned by ${from}`);
    });
    const after = this.doc().logins[req.id];
    return after && after.holder.device === this.self ? { ok: true, doc: this.doc() } : { refused: "could not store it" };
  }

  /**
   * The usage of each login held here, from this host's usage cache (`cache/usage-status.json`,
   * `claudeAccounts`: numbers only), into the document, so every device's Accounts row shows it.
   * Written only when a figure changed.
   */
  private publishUsage(): void {
    let cache: { claudeAccounts?: Record<string, { data?: { state?: string; fiveHour?: { pct?: unknown; resetsAt?: unknown }; sevenDay?: { pct?: unknown; resetsAt?: unknown } } }> };
    try {
      cache = JSON.parse(readFileSync(join(this.o.agentDir, "cache", "usage-status.json"), "utf8"));
    } catch {
      return;
    }
    const reading = (w: { pct?: unknown; resetsAt?: unknown } | undefined) => ({
      pct: typeof w?.pct === "number" && Number.isFinite(w.pct) ? Math.round(w.pct) : undefined,
      resetsAt: typeof w?.resetsAt === "string" && Number.isFinite(Date.parse(w.resetsAt)) ? Date.parse(w.resetsAt) : undefined,
    });
    const doc = this.doc();
    const held = [...this.registry()].filter(([, r]) => r.device === this.self).map(([id]) => id);
    const changes: Array<[string, PoolUsage]> = [];
    for (const id of held) {
      const data = cache.claudeAccounts?.[id]?.data;
      if (!doc.logins[id] || data?.state !== "ok") continue;
      const five = reading(data.fiveHour);
      const seven = reading(data.sevenDay);
      const usage: PoolUsage = {
        ...(five.pct !== undefined ? { fiveHour: five.pct } : {}),
        ...(five.resetsAt !== undefined ? { fiveHourResetsAt: five.resetsAt } : {}),
        ...(seven.pct !== undefined ? { sevenDay: seven.pct } : {}),
        ...(seven.resetsAt !== undefined ? { sevenDayResetsAt: seven.resetsAt } : {}),
      };
      if (JSON.stringify(usage) !== JSON.stringify(doc.logins[id]!.usage.value)) changes.push([id, usage]);
    }
    if (!changes.length) return;
    this.updateDoc((d) => {
      for (const [id, usage] of changes) if (d.logins[id]) d.logins[id]!.usage = reg(usage, this.now(), this.self);
    });
  }

  /**
   * The registry follows the document for the logins this device has (held, or kept free): their
   * label, Use and the pool's order, edited on any device, reach this device's spawns and chats.
   * Written only when something differs.
   */
  private followDoc(): void {
    const read = readAccounts(this.o.agentDir);
    if (read.state === "malformed") return;
    const doc = this.doc();
    const order = poolOrder(doc);
    const a = read.value;
    const differs = (l: (typeof a.logins)[number]): boolean => {
      const p = doc.logins[l.id];
      return !!p && !p.removed.value && ((p.label.value ?? undefined) !== l.label || p.enabled.value !== l.enabled);
    };
    const mine = a.devices[this.self]?.order ?? [];
    const wanted = [...order.filter((id) => a.logins.some((l) => l.id === id)), ...mine.filter((id) => !order.includes(id))];
    const reorder = wanted.some((id, i) => mine[i] !== id) || mine.length !== wanted.length;
    if (!a.logins.some(differs) && !reorder) return;
    updateAccounts(this.o.agentDir, (next) => {
      for (const l of next.logins) {
        const p = doc.logins[l.id];
        if (!p || p.removed.value) continue;
        if (p.label.value) l.label = p.label.value;
        else delete l.label;
        l.enabled = p.enabled.value;
      }
      if (reorder) next.devices[this.self] = { ...next.devices[this.self], order: wanted };
    });
  }

  /**
   * Returns (and pulls) asked 20 minutes ago or more and never carried out are rewritten as expired
   * (doc.ts expireReturnAsk), so a holder on an older build, which has no expiry, never carries one
   * out later. Any device does it; they all write the same.
   */
  private expireAsks(): void {
    const now = this.now();
    const doc = this.doc();
    if (!Object.values(doc.logins).some((l) => expireReturnAsk(structuredClone(l), now))) return;
    this.updateDoc((d) => { for (const l of Object.values(d.logins)) expireReturnAsk(l, now); });
  }

  /** Staged copies with no journal op are leftovers of a cancelled borrow: delete them. */
  private sweepIncoming(): void {
    const dir = join(this.o.agentDir, ACCOUNTS_DIR_NAME, INCOMING_DIR_NAME);
    if (!existsSync(dir)) return;
    const ops = readJournal(this.o.stateDir).ops;
    for (const name of readdirSync(dir)) {
      if (isLoginId(name) && !ops[name] && !this.busyIds.has(name)) dropStaged(this.o.agentDir, name);
    }
  }

  // ---- the user's actions ---------------------------------------------------------------------

  /** The one list's order (the order the keeper lends in): every live login once. */
  setOrder(order: string[]): boolean {
    const live = poolOrder(this.doc());
    if (order.length !== live.length || new Set(order).size !== order.length || order.some((id) => !live.includes(id))) return false;
    this.updateDoc((doc) => { doc.order = reg([...order], this.now(), this.self); });
    return true;
  }
  setKeeper(device: string): void {
    this.updateDoc((doc) => { doc.keeper = reg(device, this.now(), this.self); });
  }
  setPin(id: string, device: string | null): boolean {
    if (!this.doc().logins[id]) return false;
    this.updateDoc((doc) => { doc.logins[id]!.pin = reg(device, this.now(), this.self); });
    return true;
  }
  /**
   * "Return" pressed: asks the holder at its current holder seq, so a later hold is not affected; it
   * lives RETURN_ASK_TTL_MS. It replaces a chat's pull of the login (the login comes back free).
   */
  askReturn(id: string): boolean {
    const l = this.doc().logins[id];
    if (!l || l.holder.free) return false;
    const now = this.now();
    this.updateDoc((doc) => {
      doc.logins[id]!.returnAsk = reg(l.holder.seq, now, this.self);
      doc.logins[id]!.pullFor = reg(null, now, this.self);
    });
    return true;
  }

  /** How this device reaches a device of the pool (§mesh.peers/grants: the pool goes with the logins grant). */
  reach(device: string): HolderReach {
    if (device === this.self) return "self";
    const p = (this.o.peerInfo?.() ?? this.o.peers().map((x) => ({ id: x.id, label: x.id, up: true }))).find((x) => x.id === device) as
      | { up: boolean; shared?: boolean; denied?: boolean }
      | undefined;
    if (p?.shared === false) return "not-shared";
    if (p?.denied) return "denied";
    return p?.up ? "up" : "offline";
  }

  /**
   * Why Return, or a pin to `pin`, can't reach the login's holder: it is kept apart from this device
   * by a grant (the request would never be sent). Null when it can be asked (or nothing is held).
   */
  moveRefusal(id: string, pin?: string | null): string | null {
    const l = this.doc().logins[id];
    // A login reserved for a group here stays here: Return and a pin elsewhere are refused with why.
    if (l && pin !== null && pin !== this.self && (l.holder.device === this.self || reservedLogins(this.o.agentDir)?.[id])) {
      const reserved = reservedHereRefusal(this.o.agentDir, id);
      if (reserved) return reserved;
    }
    if (!l || l.holder.free || pin === null || pin === l.holder.device) return null;
    const reach = this.reach(l.holder.device);
    const name = this.label(l.holder.device);
    if (reach === "not-shared") return `This device doesn't share logins with ${name}, so it can't ask for this login.`;
    if (reach === "denied") return `${name} doesn't share logins with this device, so it can't ask for this login.`;
    return null;
  }

  /**
   * A chat here picked a login another device holds: ask that holder to return it (as Return does,
   * so every holder build honours it) and keep it for this device once it is back at the keeper. Live
   * RETURN_ASK_TTL_MS; this device's tick takes it when it is free and kept for it (`takePinned`).
   */
  askPull(id: string): { ok: true } | { refused: PullRefusal } {
    const doc = this.doc();
    const l = doc.logins[id];
    const now = this.now();
    if (!l || l.removed.value) return { refused: "unknown" };
    if (l.holder.device === this.self && !l.holder.free) return { refused: "here" };
    if (!l.enabled.value) return { refused: "off" };
    if (l.pin.value && l.pin.value !== this.self) return { refused: "pinned" };
    if (standingNow(doc, id, now)) return { refused: "standing" };
    if (!doc.keeper.value) return { refused: "no-keeper" };
    if (l.holder.free) return { refused: "free" };
    const reach = this.reach(l.holder.device);
    if (reach !== "up") return { refused: reach === "self" ? "here" : reach };
    if (cantMoveNow(l)) return { refused: "cant-hand-over" };
    this.updateDoc((d) => {
      d.logins[id]!.returnAsk = reg(l.holder.seq, now, this.self);
      d.logins[id]!.pullFor = reg(this.self, now, this.self);
    });
    return { ok: true };
  }

  /**
   * This device's pull withdrawn: not yet let go by its holder, the Return is withdrawn too; already
   * free at the keeper, it simply stays free for anyone. False when this device has no pull of it.
   */
  cancelPull(id: string): boolean {
    const l = this.doc().logins[id];
    if (!l || l.pullFor.value !== this.self) return false;
    const now = this.now();
    this.updateDoc((d) => {
      const x = d.logins[id]!;
      if (!x.holder.free && x.returnAsk.at === x.pullFor.at && x.returnAsk.by === this.self) x.returnAsk = reg(null, now, this.self);
      x.pullFor = reg(null, now, this.self);
    });
    return true;
  }

  /** Where this device's pull of a login stands. */
  pullStatus(id: string): PullStatus {
    const doc = this.doc();
    const l = doc.logins[id];
    const now = this.now();
    if (!l || l.removed.value) return { state: "none" };
    if (l.holder.device === this.self && !l.holder.free) return { state: "here" };
    if (l.pullFor.value !== this.self) return { state: "none" };
    if (!livePullFor(l, now)) return { state: "failed", why: "expired" };
    if (l.holder.free) {
      if (reservedFor(doc, id, now) !== this.self) return { state: "asked", at: l.pullFor.at };
      // Kept for this device by a keeper Mac that couldn't read it for the lend.
      const cant = cantMoveNow(l);
      return cant && l.cantMove.at >= l.pullFor.at ? { state: "failed", why: "cant-hand-over", detail: cant.reason } : { state: "reserved" };
    }
    // Held elsewhere: by the holder asked, or (it moved on since) by another device.
    if (l.returnAsk.value === null || l.returnAsk.value < l.holder.seq) return { state: "failed", why: "taken" };
    const cant = cantMoveNow(l);
    if (cant && l.cantMove.at >= l.pullFor.at) return { state: "failed", why: "cant-hand-over", detail: cant.reason };
    const reach = this.reach(l.holder.device);
    if (reach === "offline" || reach === "not-shared" || reach === "denied") return { state: "failed", why: reach };
    return { state: "asked", at: l.pullFor.at };
  }
  setLabel(id: string, label: string | null): void {
    this.updateDoc((doc) => { const l = doc.logins[id]; if (l) l.label = reg(label, this.now(), this.self); });
  }
  setEnabled(id: string, enabled: boolean): void {
    this.updateDoc((doc) => { const l = doc.logins[id]; if (l) l.enabled = reg(enabled, this.now(), this.self); });
  }
  clearStanding(id: string): void {
    this.updateDoc((doc) => { const l = doc.logins[id]; if (l) l.standing = reg(null, this.now(), this.self); });
  }
  /** Removed everywhere: its holder deletes its copy (after draining). */
  remove(id: string): void {
    this.updateDoc((doc) => { const l = doc.logins[id]; if (l) l.removed = reg(true, this.now(), this.self); });
  }

  // ---- moving a login to a linked Sova that reserves logins (§app.claude-logins/move-to-linked) ----------

  /**
   * Hand login `id`, which this device holds, to a linked Sova that keeps it reserved for a group: every
   * `claude` on it here stops first (idle ones at once, a reply in flight within `drainMs`, then a
   * cut), its files are read (a Mac's keychain item included) and given to `send`; once the receiver
   * stored them, this device drops it from its registry and the pool and deletes its copy as plain files,
   * never signing out. Anything else leaves it held and used here as before.
   */
  async handOver(
    id: string,
    send: (files: LoginFiles, info: { identity: ClaudeLoginIdentity | null; label?: string; addedAt: number; pool: MovedFrom }) => Promise<{ ok: true } | { code: string; error: string }>,
    drainMs = 2 * 60_000,
  ): Promise<{ ok: true } | { code: string; error: string }> {
    const record = readAccounts(this.o.agentDir).value.logins.find((l) => l.id === id);
    if (!isLoginId(id) || !record || record.device !== this.self) return { code: "not-held", error: "That Claude login isn't held on this device." };
    // Moving already, or being taken back by the linked Sova it came from (claude-handover.ts giveBack).
    if (this.moving(id) || readLeaving(this.o.agentDir, id)?.giveBack) return { code: "busy", error: "That Claude login is already moving; try again in a minute." };
    this.busyIds.add(id);
    let leaving = false;
    try {
      markLeaving(this.o.agentDir, id, "user", this.now());
      leaving = true;
      const until = Date.now() + drainMs;
      let killedAt = 0;
      for (;;) {
        this.procs = undefined;
        const use = this.use(id);
        if (!use.inUse && !use.children.length) break;
        if (Date.now() >= until) {
          const signal: NodeJS.Signals = killedAt && Date.now() - killedAt > KILL_GRACE_MS ? "SIGKILL" : "SIGTERM";
          for (const pid of use.children) {
            try { (this.o.kill ?? process.kill)(pid, signal); } catch { /* gone */ }
          }
          if (!killedAt) killedAt = Date.now();
          if (Date.now() - killedAt > 3 * KILL_GRACE_MS) return { code: "busy", error: "Claude processes on that login didn't stop; try again." };
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      const read = await this.readMovable(id);
      if (!("files" in read)) return { code: "refused", error: read.failed === "none" ? "That Claude login isn't signed in on this device." : `Its sign-in couldn't be read (${read.failed}).` };
      const l = this.doc().logins[id];
      // The receiver is told the mark this pool writes once it is gone, so the mark never counts against its copy.
      const pool = this.goneMark(id);
      const reply = await send(read.files, { identity: record.identity, ...(record.label ? { label: record.label } : {}), addedAt: record.addedAt, pool });
      if (!("ok" in reply)) return reply;
      // Stored there: gone from here, from the pool on every device, and its copy deleted (never signed out).
      leaving = false;
      this.registryDrop(id);
      if (l) this.writeGone(id, pool.at);
      const op = { op: "leave", kind: "return", state: "deleting", reason: "user", at: this.now(), cutAt: this.now(), ...("itemMtime" in read ? { itemMtime: read.itemMtime } : {}) } as JournalOp;
      try { await this.dropKeychainItem(id, op); } catch { /* the files go either way */ }
      deleteLoginFiles(this.o.agentDir, id);
      this.log(`${id} was handed over`);
      return { ok: true };
    } finally {
      if (leaving) clearLeaving(this.o.agentDir, id);
      this.busyIds.delete(id);
    }
  }

  /** Whether login `id` is being moved here now: a hand-over, or a move in the journal. */
  moving(id: string): boolean {
    return this.busyIds.has(id) || !!readJournal(this.o.stateDir).ops[id];
  }

  /** The name of the device the pool has login `id` on, when that is another one; undefined otherwise. */
  heldElsewhere(id: string): string | undefined {
    const l = this.doc().logins[id];
    return l && !l.removed.value && l.holder.device !== this.self && !this.saysOfTheCopyThatLeft(id, l) ? this.label(l.holder.device) : undefined;
  }

  /** The removed mark this pool writes of login `id` when it leaves for another Sova now, and its last holder counter. */
  goneMark(id: string): MovedFrom {
    const l = this.doc().logins[id];
    return { at: Math.max(this.now(), (l?.removed.at ?? 0) + 1), by: this.self, seq: l?.holder.seq ?? 0 };
  }
  /** Write that mark, unless the document has newer word of it (the receiver's copy, through a shared pool). */
  private writeGone(id: string, at: number): void {
    this.updateDoc((doc) => { const l = doc.logins[id]; if (l) l.removed = mergeReg(l.removed, reg(true, at, this.self)); });
  }

  /**
   * Login `id` was given back to the linked Sova it came from, and left this registry: gone from the pool too, on every
   * device, so none asks for it or waits for it; `at`: the mark's stamp that Sova was told (goneMark). One another
   * device has signed in again since is that device's.
   */
  movedOut(id: string, at = this.goneMark(id).at): void {
    if (this.doc().logins[id]?.holder.device === this.self) this.writeGone(id, at);
  }

  /**
   * Login `id` was moved here from a linked Sova, whose pool says `from` of it. A pool here that knew it before (it was
   * here, and went back) has it held here again, as it arrived: what the document still says of it would have this
   * device drop the new copy. One the pool doesn't know stays out of it.
   */
  movedIn(id: string, from?: MovedFrom): void {
    writeMovedFrom(this.o.agentDir, id, from);
    if (this.doc().logins[id]) this.updateDoc((doc) => this.enter(doc, id));
  }

  /** Whether what the document says against this device holding `id` is only the word of the Sova it was moved from, of the copy that left. */
  private saysOfTheCopyThatLeft(id: string, l: PoolLogin): boolean {
    if (!l.removed.value && l.holder.device === this.self) return false;
    const from = readMovedFrom(this.o.agentDir, id);
    if (!from) return false;
    return l.removed.value ? l.removed.by === from.by && l.removed.at <= from.at : l.holder.seq <= from.seq;
  }

  /** Put login `id`, moved here and in this registry, in the document as held here, outranking all its former pool says of it. */
  private enter(doc: PoolDoc, id: string): void {
    const record = readAccounts(this.o.agentDir).value.logins.find((x) => x.id === id);
    if (!record) return;
    const from = readMovedFrom(this.o.agentDir, id);
    const known = doc.logins[id];
    const now = Math.max(this.now(), (from?.at ?? 0) + 1, (known?.removed.at ?? 0) + 1);
    const set = <T>(value: T) => reg(value, now, this.self);
    const seq = Math.max(from?.seq ?? 0, known?.holder.seq ?? 0) + 1;
    const fresh = newPoolLogin({ addedAt: record.addedAt, identity: record.identity, ...(record.label ? { label: record.label } : {}), enabled: record.enabled, device: this.self, seq, now });
    doc.logins[id] = {
      ...fresh,
      addedAt: Math.min(known?.addedAt ?? record.addedAt, record.addedAt),
      identity: record.identity ?? known?.identity ?? null,
      usage: known?.usage ?? fresh.usage,
      pin: set(known?.pin.value === this.self ? this.self : null),
      standing: set(null),
      returnAsk: set(null),
      pullFor: set(null),
      removed: set(false),
    };
  }

  /** Who runs on login `id` here, from a process list read now. */
  useNow(id: string): { inUse: boolean; children: number[] } {
    this.procs = undefined;
    return this.use(id);
  }

  /** Drop what a failed takenBack left of login `id`; true once nothing of it is here. */
  undoTakenBack(id: string): boolean {
    try {
      this.registryDrop(id);
      deleteLoginFiles(this.o.agentDir, id);
      return true;
    } catch {
      return false;
    }
  }

  /** A login this device moved came back (§app.claude-logins/move-to-linked): stored, held and used here again, in the pool. */
  async takenBack(id: string, files: LoginFiles, info: { identity: ClaudeLoginIdentity | null; label?: string; addedAt: number; pool?: MovedFrom }): Promise<void> {
    if (!isLoginId(id) || !plausibleFiles(files)) throw new Error("bad login");
    await storeLoginFiles(this.o.agentDir, id, this.o.defaultClaudeDir, files);
    writeMovedFrom(this.o.agentDir, id, info.pool);
    this.registryPut(id, this.self, info.identity, info.addedAt, info.label);
    this.updateDoc((doc) => {
      this.enter(doc, id);
      if (!doc.keeper.value) doc.keeper = reg(this.self, this.now(), this.self);
    });
    this.log(`${id} came back`);
  }
  /**
   * A login was just added here, or signed in again here (a new refresh chain): this device holds
   * it now. For one held by an offline device (stuck), that device deletes its old copy when back.
   */
  addedHere(id: string, info: { identity: ClaudeLoginIdentity | null; addedAt: number; label?: string }): void {
    this.updateDoc((doc) => {
      const now = this.now();
      const l = doc.logins[id];
      if (!l) {
        doc.logins[id] = newPoolLogin({ addedAt: info.addedAt, identity: info.identity, ...(info.label ? { label: info.label } : {}), enabled: true, device: this.self, now });
      } else {
        l.holder = { device: this.self, free: false, seq: l.holder.seq + 1, at: now };
        l.standing = reg(null, now, this.self);
        if (info.identity) l.identity = info.identity;
      }
      if (!doc.keeper.value) doc.keeper = reg(this.self, now, this.self);
    });
  }

  // ---- the view (Settings → Accounts, the Mesh page) ------------------------------------------

  private label(id: string): string {
    if (id === this.self) return this.o.selfLabel?.() ?? id;
    return this.o.peerInfo?.().find((p) => p.id === id)?.label ?? id;
  }

  view(): ClaudePoolInfo {
    const doc = this.doc();
    const now = this.now();
    const peers = (this.o.peerInfo?.() ?? this.o.peers().map((p) => ({ id: p.id, label: p.id, up: true }))).map(({ id, label, up }) => ({ id, label, up }));
    const label = (id: string): string => id === this.self ? (this.o.selfLabel?.() ?? id) : peers.find((p) => p.id === id)?.label ?? id;
    const up = (id: string): boolean => id === this.self || (peers.find((p) => p.id === id)?.up ?? false);
    const journal = readJournal(this.o.stateDir);
    const state = readAccountsState(this.o.agentDir);
    const logins: ClaudePoolLogin[] = poolOrder(doc).map((id) => {
      const l = doc.logins[id]!;
      const standing = l.holder.device === this.self && !l.holder.free ? this.heldStanding(doc, id, state, now) : wireStanding(standingNow(doc, id, now), now);
      const op = journal.ops[id];
      const staysHere = l.holder.device === this.self && this.keychainOnly(id);
      const reach = this.reach(l.holder.device);
      const access = reach === "not-shared" || reach === "denied" ? reach : undefined;
      const cant = cantMoveNow(l);
      // A request the holder answered with "can't hand it over" is spent: Return is offered again.
      const ask = cant && l.cantMove.at >= returnAskedAt(l) ? null : returnAskState(l, now);
      const pullFor = livePullFor(l, now);
      const reserved = reservedFor(doc, id, now);
      return {
        id,
        ...(l.label.value ? { label: l.label.value } : {}),
        identity: l.identity && planLabel(l.identity) ? { ...l.identity, planLabel: planLabel(l.identity) } : l.identity,
        addedAt: l.addedAt,
        enabled: l.enabled.value,
        holder: { device: l.holder.device, label: label(l.holder.device), free: l.holder.free, stuck: !l.holder.free && !access && !up(l.holder.device), since: l.holder.at, ...(access ? { access } : {}) },
        pin: l.pin.value,
        standing,
        ...(l.usage.value ? { usage: { ...l.usage.value, at: l.usage.at } } : {}),
        ...(op ? { moving: { op: op.op, state: op.state, ...(op.op === "leave" ? { reason: op.reason } : {}), ...("peer" in op && op.peer ? { peer: op.peer } : {}) } } : {}),
        ...(staysHere ? { staysHere: true as const } : {}),
        ...(ask === "live" ? { returnAsked: true } : ask === "expired" ? { returnExpired: true as const } : {}),
        ...(ask ? { returnAskedAt: returnAskedAt(l) } : {}),
        ...(pullFor && !l.holder.free && ask === "live" ? { pullFor } : {}),
        ...(reserved ? { reservedFor: reserved } : {}),
        // Kept free by a keeper Mac: a pin (or pull) newer than its report asks it again (as lendable reads it).
        ...(cant && (!l.holder.free || l.cantMove.at >= Math.max(l.pin.at, l.pullFor.at)) ? { cantHandOver: { reason: cant.reason, at: l.cantMove.at } } : {}),
      };
    });
    const devices = [{ id: this.self, label: label(this.self), up: true, self: true }, ...peers.map((p) => ({ ...p, self: false }))].map((d) => ({
      ...d,
      logins: logins.filter((l) => l.holder.device === d.id && !l.holder.free).map((l) => l.id),
    }));
    const keeper = doc.keeper.value;
    return {
      self: this.self,
      keeper: { id: keeper, label: keeper ? label(keeper) : "", up: keeper ? up(keeper) : false },
      devices,
      logins,
      ...(this.canHold() ? {} : { apiKeysOnly: true }),
    };
  }
}
