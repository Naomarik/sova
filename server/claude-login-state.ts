import { agentRoot } from "./state-root";
// The claude-code extension's own registry and its session entry (node built-ins only). See agents/extensions/claude-code/overview.md.
import { ClaudeLogins, planLabel } from "../pi-config/extensions/claude-code/accounts.ts";
import type { ChatClaudeLogin, ChatServerMessage, ClaudePoolInfo } from "../shared/protocol";
import { keptBlock, pullBlock } from "../src/lib/claude-login";
import { handOverReason } from "../src/lib/claude-pool";
import { poolAgent } from "./claude-pool/index";
import type { PullStatus } from "./claude-pool/agent";
import { stateViewOf } from "./harness/pi/state";
import { CLAUDE_LOGIN } from "./harness/state-kinds";
import { setPoolLoginName } from "./claude-login-names";
import { loginContextForCwd } from "./projects/claude-login";
import { ACCOUNTS_FILE_NAME, loginContextFromEnv, NO_LOGIN_ID, type ClaudeLoginContext } from "../pi-config/extensions/claude-code/accounts.ts";
import { followFolder } from "./folder-follow";
import { claudeReserved, groupLabel } from "../pi-config/extensions/claude-code/login-reservations.ts";

// A chat's Claude login (§app.claude-logins/active-login): the login its newest `claude-login`
// entry names, which the provider writes when the session's child first starts and at every
// switch; before that, the login this host would start it on now (its first usable login).

/** The newest `claude-login` record's data on a branch (oldest first; raw entries or HEntries), as recordedLogin reads it. */
function newestLoginEntry(branch: readonly unknown[]): { login: string; label?: string } | undefined {
  const d = stateViewOf(branch).latest(CLAUDE_LOGIN)?.data;
  return d ? { login: d.login, ...(typeof d.label === "string" && d.label ? { label: d.label } : {}) } : undefined;
}

let hostLogins: ClaudeLogins | null = null;

// A login note names a pool login this device's registry doesn't list the way loginName does (§app.claude-logins/login-ids).
setPoolLoginName((id) => {
  const pooled = poolAgent()?.doc().logins[id];
  return pooled && !pooled.removed.value ? (pooled.label.value ?? pooled.identity?.email ?? id) : undefined;
});

/** Tests only: the registry chatClaudeLogin and loginName read when given none (null: this host's). */
export function setHostLogins(logins: ClaudeLogins | null): void {
  hostLogins = logins;
}

/** The pool's logins (mesh on) that are not in `order`, i.e. not on this device; none while the mesh is off. */
function othersInPool(order: readonly string[]): number {
  const doc = poolAgent()?.doc();
  if (!doc) return 0;
  return Object.entries(doc.logins).filter(([id, l]) => !l.removed.value && !order.includes(id)).length;
}

/** What the chat message adds to the registry's reading: a pick waiting for the reply to end. */
export interface ChatLoginExtra {
  pending?: { id: string; name: string } | null;
  /** A pick asked of the device that holds it. */
  pulling?: { id: string; name: string; from: string } | null;
  /** How many logins the pool has besides this device's order (tests pass their own). */
  poolOthers?: (order: readonly string[]) => number;
  /** The chat's folder: before its first record, its project's login comes first (§app.claude-logins/project-login). */
  cwd?: string;
  /** Tests: the login context instead of the one the folder resolves to. */
  context?: ClaudeLoginContext;
  /** The pool's live logins (tests pass their own). */
  poolLogins?: () => readonly string[];
}

/** The pool's live logins, by id; none with the mesh off. */
function poolLoginIds(): string[] {
  const doc = poolAgent()?.doc();
  return doc ? Object.entries(doc.logins).filter(([, l]) => !l.removed.value).map(([id]) => id) : [];
}

/** The chat's login, or null when the registry can't name one. Reads the registry; never touches a login's directory. */
export function chatClaudeLogin(branch: readonly unknown[], logins: ClaudeLogins = (hostLogins ??= new ClaudeLogins({ agentDir: agentRoot() })), extra: ChatLoginExtra = {}): ChatClaudeLogin | null {
  try {
    const accounts = logins.accounts();
    const recorded = newestLoginEntry(branch);
    let ctx: ClaudeLoginContext | undefined;
    if (!recorded) {
      // A chat process holds no project statecharts: it reads what the server handed it at its start for its
      // own folder (the provider reads the same). The server's own process works it out from the folder.
      try { ctx = extra.context ?? (process.env.SOVA_CHAT_UNIT ? loginContextFromEnv() : extra.cwd ? loginContextForCwd(extra.cwd) : undefined); } catch { ctx = undefined; }
    }
    const reserved = reservedLogins(logins, accounts, extra.context ?? ctx ?? chatContextFromEnv(), extra.poolLogins ?? poolLoginIds);
    const id = recorded?.login ?? logins.selectId(undefined, accounts, ctx);
    const source = !recorded && ctx?.prefer && ctx.prefer.login === id ? ctx.prefer.source : undefined;
    const identity = logins.identityOf(id, accounts);
    const label = accounts.logins.find((l) => l.id === id)?.label;
    const plan = planLabel(identity);
    const order = logins.order(accounts);
    return {
      id,
      // A chat the login reservations leave no login (§app.claude-logins/reserved-chats) runs on none.
      name: id === NO_LOGIN_ID ? "No login reserved for this session" : label ?? identity?.email ?? recorded?.label ?? id,
      ...(identity?.email ? { email: identity.email } : {}),
      ...(plan ? { planLabel: plan } : {}),
      recorded: !!recorded,
      // A device holding nothing but its own login still has the pool's to borrow from.
      several: order.length > 1 || (extra.poolOthers ?? othersInPool)(order) > 0,
      ...(extra.pending ? { pending: extra.pending } : {}),
      ...(extra.pulling ? { pulling: { id: extra.pulling.id, name: extra.pulling.name, from: extra.pulling.from } } : {}),
      ...(source ? { source } : {}),
      ...(reserved ? { reserved } : {}),
    };
  } catch {
    return null;
  }
}

/** Why this chat can't be moved to login `id` under the login reservations (the pick's refusal), or undefined. */
export function loginReservationRefusal(id: string, logins: ClaudeLogins = (hostLogins ??= new ClaudeLogins({ agentDir: agentRoot() })), ctx: ClaudeLoginContext | undefined = chatContextFromEnv()): string | undefined {
  try {
    return logins.reservationBlock(id, ctx);
  } catch {
    return undefined;
  }
}

/** The context this chat's process was handed, when this runs in one (who started it, for the login reservations). */
function chatContextFromEnv(): ClaudeLoginContext | undefined {
  try {
    return process.env.SOVA_CHAT_UNIT ? loginContextFromEnv() : undefined;
  } catch {
    return undefined;
  }
}

/** Which of this device's logins the chat can't be moved to under the login reservations, and the row's words; undefined when none. */
function reservedLogins(logins: ClaudeLogins, accounts: ReturnType<ClaudeLogins["accounts"]>, ctx: ClaudeLoginContext | undefined, poolLogins: () => readonly string[]): Record<string, string> | undefined {
  const rules = logins.rules(ctx);
  if (rules.kind === "off") return undefined;
  const out: Record<string, string> = {};
  // The device's order and the pool's other logins (free at the keeper, or held elsewhere): the composer lists both.
  for (const id of new Set([...logins.order(accounts), ...poolLogins()])) {
    if (rules.kind === "closed") {
      out[id] = "Login reservations can't be read";
      continue;
    }
    if (rules.worktree) {
      out[id] = "No login reserved for this session";
      continue;
    }
    const group = claudeReserved(rules.record)[id];
    const b = rules.binding;
    if (b?.group && group === b.group) continue;
    if (group) out[id] = `Reserved for ${groupLabel(rules.record, group)}`;
    else if (b) out[id] = b.group ? `Only logins reserved for ${b.label ?? b.group}` : "No login reserved for this session";
  }
  return Object.keys(out).length ? out : undefined;
}

export const claudeLoginMessage = (branch: readonly unknown[], logins?: ClaudeLogins, extra?: ChatLoginExtra): Extract<ChatServerMessage, { type: "claude_login" }> => ({ type: "claude_login", login: chatClaudeLogin(branch, logins, extra) });

/**
 * After a hello, always: the chat's login when this host has several to choose between, else null,
 * whatever the chat's model, so a client never waits on a message that doesn't come
 * (§chat.composer/known-on-switch).
 */
export function claudeLoginAfterHello(branch: readonly unknown[], logins?: ClaudeLogins, extra?: ChatLoginExtra): Extract<ChatServerMessage, { type: "claude_login" }> {
  const login = chatClaudeLogin(branch, logins, extra);
  return { type: "claude_login", login: login?.several ? login : null };
}

/** How long writes to the logins file gather before `followClaudeLogins` tells of them (a write is a temp file and a rename). */
export const LOGINS_SETTLE_MS = 150;

/**
 * Tells `changed`, once per burst, when this host's Claude logins file (the registry chatClaudeLogin reads: a login's
 * name, its Use, the device's order, a login added or removed) is written by any process. Returns the stop.
 */
export function followClaudeLogins(changed: () => void, settleMs = LOGINS_SETTLE_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = followFolder(agentRoot(), (name) => {
    if ((name !== null && name !== ACCOUNTS_FILE_NAME) || timer) return;
    timer = setTimeout(() => {
      timer = null;
      changed();
    }, settleMs);
    timer.unref?.();
  });
  return () => {
    stop();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/**
 * The name the chat shows for a login it may be moved to: its label, else its email, from this
 * device's registry, else from the pool (a login free at the keeper), else its id.
 */
export function loginName(id: string, logins: ClaudeLogins = (hostLogins ??= new ClaudeLogins({ agentDir: agentRoot() }))): string {
  try {
    const accounts = logins.accounts();
    const record = accounts.logins.find((l) => l.id === id);
    const pooled = poolAgent()?.doc().logins[id];
    return record?.label ?? logins.identityOf(id, accounts)?.email ?? pooled?.label.value ?? pooled?.identity?.email ?? (id === "default" ? "Claude Code's own login" : id);
  } catch {
    return id;
  }
}

export type LoginPickTarget = { id: string; name: string };

/** A pick of a login another device holds, asked of that device (§app.claude-logins/switch-login). */
export interface LoginPull extends LoginPickTarget {
  /** The holder's id and its name, as the pick found it. */
  device: string;
  from: string;
  /** When it was asked (this server's clock). */
  at: number;
}

/** How long a pull may take before the chat gives up on it: the longest hand-over is 15 minutes. */
export const PULL_EXPIRY_MS = 20 * 60_000;

/**
 * What a pick of `id` is, by the pool's view (null: the mesh is off): `null` an ordinary pick (held
 * here, free at the keeper, or not in the pool); `pull` a login another device holds that can be
 * asked of it; `refused` why it can't (the login panel's own words, pullBlock; keptBlock for a free
 * login its keeper can't hand over).
 */
export function pullSource(pool: ClaudePoolInfo | null, id: string, now = Date.now()): { pull: { device: string; from: string } } | { refused: string } | null {
  const l = pool?.logins.find((x) => x.id === id);
  const kept = l && pool ? keptBlock(l, pool) : null;
  if (kept) return { refused: kept };
  if (!pool || !l || l.holder.free || l.holder.device === pool.self) return null;
  const why = pullBlock(pool, l, now);
  return why ? { refused: why } : { pull: { device: l.holder.device, from: l.holder.label } };
}

/**
 * Where a pull stands: "arrived" once the login is held here (or free at the keeper with no pull
 * of ours left on it: the pick then borrows it as any pick does), `failed` with the banner's
 * reason, else null (still asked, or on its way). `status` is the pool's word on this device's
 * pull (PoolAgent.pullStatus), `pool` its view, for names; the chat's own PULL_EXPIRY_MS clock
 * is the backstop.
 */
export function pullOutcome(status: PullStatus | null, pool: ClaudePoolInfo | null, pull: LoginPull, now = Date.now()): "arrived" | { failed: string } | null {
  if (!status || !pool) return { failed: `The mesh is off, so ${pull.from} can't hand over ${pull.name}` };
  const l = pool.logins.find((x) => x.id === pull.id);
  if (!l) return { failed: `${pull.name} was removed` };
  if (status.state === "here") return "arrived";
  if (status.state === "none" && (l.holder.free || l.holder.device === pool.self)) return "arrived";
  if (status.state === "failed") {
    if (status.why === "offline") return { failed: `${pull.from} went offline` };
    if (status.why === "not-shared") return { failed: `This device no longer shares logins with ${pull.from}` };
    if (status.why === "denied") return { failed: `${pull.from} doesn't share logins with this device` };
    if (status.why === "cant-hand-over") return { failed: `${pull.from} couldn't hand it over: ${handOverReason(status.detail ?? "")}` };
    if (status.why === "taken") return { failed: `${l.holder.label} has ${pull.name} now` };
    return { failed: `${pull.from} didn't hand it over in 20 minutes` };
  }
  if (now - pull.at >= PULL_EXPIRY_MS) return { failed: `${pull.from} didn't hand it over in 20 minutes` };
  return null;
}

/**
 * What a chat's pull asks of this device's pool agent (PoolAgent's askPull, cancelPull, pullStatus,
 * view). Each chat's pull is one `ask`, ended by one `cancel` (withdrawn) or one `done` (arrived).
 */
export interface LoginPool {
  view(): ClaudePoolInfo | null;
  ask(id: string): { ok: true } | { refused: string };
  cancel(id: string): void;
  done(id: string): void;
  status(id: string): PullStatus | null;
}

/**
 * The pool is asked per device, a pull per chat: `agent` shared by this host's chats, so a login is
 * withdrawn only when no chat here still pulls it (two chats picking one login share one request).
 */
export function sharedLoginPool(agent: Omit<LoginPool, "done">): LoginPool {
  const pulls = new Map<string, number>();
  const release = (id: string): number => {
    const left = (pulls.get(id) ?? 1) - 1;
    if (left > 0) pulls.set(id, left);
    else pulls.delete(id);
    return left;
  };
  return {
    view: () => agent.view(),
    status: (id) => agent.status(id),
    ask: (id) => {
      const asked = agent.ask(id);
      if ("ok" in asked) pulls.set(id, (pulls.get(id) ?? 0) + 1);
      return asked;
    },
    cancel: (id) => {
      if (release(id) === 0) agent.cancel(id);
    },
    done: (id) => void release(id),
  };
}

/** This host's pool (null pieces while the mesh is off). */
export const hostLoginPool: LoginPool = sharedLoginPool({
  view: () => poolAgent()?.view() ?? null,
  ask: (id) => poolAgent()?.askPull(id) ?? { refused: "mesh-off" },
  cancel: (id) => void poolAgent()?.cancelPull(id),
  status: (id) => poolAgent()?.pullStatus(id) ?? null,
});

/**
 * A pick against the pool (§app.claude-logins/switch-login, /switch-queue): `target` (null: cancel)
 * goes through `pick` as LoginPick.choose does, but a login another device holds is asked of it
 * ("pulling"), and one that can't be throws the panel's reason with nothing changed. A pull this
 * pick replaced or cancelled is withdrawn; an ask the pool refuses drops the new pull and throws.
 */
export function chooseLogin(pick: LoginPick, pool: LoginPool, target: LoginPickTarget | null, current: string | undefined, busy: boolean, now = Date.now()): ReturnType<LoginPick["choose"]> {
  const source = target && target.id !== current && target.id !== pick.pulling?.id ? pullSource(pool.view(), target.id, now) : null;
  if (source && "refused" in source) throw new Error(source.refused);
  const before = pick.pulling;
  const pull = source ? { ...source.pull, at: now } : undefined;
  const outcome = pick.choose(target, current, busy, pull);
  if (outcome === "landing") throw new Error("A switch of Claude login is already landing. Pick again once it has.");
  if (before && pick.pulling !== before) pool.cancel(before.id);
  if (outcome === "pulling") {
    const asked = pool.ask(target!.id);
    if ("refused" in asked) {
      pick.failed();
      throw new Error(pullRefusal(asked.refused, pull!.from));
    }
  }
  return outcome;
}

/**
 * One look at the pull under way: on arrival it becomes the waiting pick ("arrived": apply it now
 * when idle, else at the reply's end); a failure drops it and withdraws it from the pool (`failed`,
 * the banner's reason); null while it is still asked, or when there is none.
 */
export function pullStep(pick: LoginPick, pool: LoginPool, now = Date.now()): "arrived" | { failed: string } | null {
  const pull = pick.pulling;
  if (!pull) return null;
  const outcome = pullOutcome(pool.status(pull.id), pool.view(), pull, now);
  if (outcome === "arrived") {
    pick.arrived();
    pool.done(pull.id);
  } else if (outcome) {
    pick.failed();
    pool.cancel(pull.id);
  }
  return outcome;
}

/** askPull's refusal in the banner's words, for one the panel's own reasons (pullSource) didn't catch first. */
export function pullRefusal(code: string, from: string): string {
  switch (code) {
    case "offline": return `${from} is offline`;
    case "not-shared": return `Not shared with ${from}`;
    case "denied": return `${from} doesn't share logins with this device`;
    case "cant-hand-over": return `Stays on ${from}`;
    case "pinned": return "That Claude login is pinned to another device";
    case "off": return "That Claude login is off in Settings → Accounts";
    case "standing": return "That Claude login is limited or needs to be signed in again";
    case "no-keeper": return "Keeper offline";
    case "mesh-off": return "The mesh is off";
    default: return "That Claude login isn't in the pool";
  }
}


/**
 * A chat's pick of Claude login over its life (§app.claude-logins/switch-queue): made while a
 * reply runs it waits, a later pick replaces it, the chat's own login or a cancel drops it, and it
 * is applied when the reply ends. `applying` covers the landing (a borrow can take 30 s): no pick
 * or cancel then. Pure; ChatSession drives it and runs the switch.
 */
export class LoginPick {
  pending: LoginPickTarget | null = null;
  applying = false;
  /**
   * A pick of a login another device holds, while that device is asked for it: the chat keeps
   * working on its own login meanwhile (it holds nothing: no queue, no Cancel refused). On arrival
   * it becomes `pending`, applied like any pick. Never set together with `pending`.
   */
  pulling: LoginPull | null = null;

  /**
   * `pick` (null: cancel) against the chat's login `current`; `busy`: a reply (or a compaction)
   * runs; `pull`: the pick is held by another device, which is to be asked for it. "apply": call
   * start() and switch now. "pulling": ask the holder. "landing": refused, one is landing. Any
   * outcome but "unchanged" and "landing" drops a pull under way (the caller withdraws it).
   */
  choose(pick: LoginPickTarget | null, current: string | undefined, busy: boolean, pull?: { device: string; from: string; at: number }): "cancelled" | "unchanged" | "queued" | "apply" | "landing" | "pulling" {
    if (pick === null || pick.id === current) {
      if (this.applying || (!this.pending && !this.pulling)) return "unchanged";
      this.pending = null;
      this.pulling = null;
      return "cancelled";
    }
    if (this.applying) return "landing";
    if (this.pulling?.id === pick.id) return "unchanged";
    if (pull) {
      this.pending = null;
      this.pulling = { ...pick, ...pull };
      return "pulling";
    }
    this.pulling = null;
    this.pending = pick;
    return busy ? "queued" : "apply";
  }

  /** The pulled login is on this device now: it becomes the waiting pick (applied now, or at the reply's end). */
  arrived(): LoginPickTarget | null {
    const p = this.pulling;
    if (!p) return null;
    this.pulling = null;
    this.pending = { id: p.id, name: p.name };
    return this.pending;
  }

  /** The pull failed or expired: the chat stays on its login. */
  failed(): LoginPull | null {
    const p = this.pulling;
    this.pulling = null;
    return p;
  }

  /** The reply ended (or an idle pick): the pick to apply now, marked landing; null when none. */
  start(): LoginPickTarget | null {
    if (!this.pending || this.applying) return null;
    this.applying = true;
    return this.pending;
  }

  /** The switch for `pick` landed or failed: it no longer waits. */
  done(pick: LoginPickTarget): void {
    this.applying = false;
    if (this.pending === pick) this.pending = null;
  }
}

export const isClaudeLoginEntry = (entry: unknown): boolean => stateViewOf([entry]).has(CLAUDE_LOGIN);
