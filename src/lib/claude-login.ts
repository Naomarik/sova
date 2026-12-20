import { settingsPath } from "../../shared/settings-screen-names";
import type { ChatClaudeLogin, ClaudeAccountsInfo, ClaudeLoginIdentity, ClaudeLoginStanding, ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";
import { accountGroups, loginName, type LoginFacts } from "./claude-login-groups";
import { holderBlock } from "./claude-pool";
import { formatTokens, type ContextState } from "./context";
import { modelProvider, stampTime } from "./format";

/** The Claude Code provider's model prefix (pi-config claude-code provider CLAUDE_PROVIDER_ID). */
const CLAUDE_PROVIDER = "claude-code-cli";

/** The part of an email before its @, else the whole text. */
const beforeAt = (text: string) => (text.includes("@") ? text.slice(0, text.indexOf("@")) || text : text);

/** One of this device's logins, as the avatar compares them: its id and its name (email, else label or id). */
export interface AvatarLogin {
  id: string;
  name: string;
}

/** This device's logins in its order, each named as the avatar reads it: its email, else its label or id. */
export const avatarLogins = (info: Pick<ClaudeAccountsInfo, "logins"> | null | undefined): AvatarLogin[] =>
  (info?.logins ?? []).map((l) => ({ id: l.id, name: l.identity?.email ?? l.label ?? l.id }));

/** The most letters an avatar holds; past that, prefixes can't separate the logins and it shows a number. */
export const AVATAR_MAX_LETTERS = 3;

/**
 * The login avatar's text (§app.claude-logins/active-login): the shortest start of the login's name
 * (an email's part before the @, in lower case) that no other login of this device shares, usually
 * one letter, at most AVATAR_MAX_LETTERS. A whole short name is its own start ("a" beside "ab").
 * When no start that short separates them (identical names, or names that part only later) it is
 * the login's number in this device's order, from 1. With the device's logins not read yet, its
 * name's first letter.
 */
export function loginAvatar(id: string, name: string, logins: readonly AvatarLogin[]): string {
  const key = (s: string) => beforeAt(s.trim().toLowerCase());
  const own = key(logins.find((l) => l.id === id)?.name ?? name);
  const others = logins.filter((l) => l.id !== id).map((l) => key(l.name));
  for (let k = 1; k <= Math.min(AVATAR_MAX_LETTERS, own.length); k++) {
    const start = own.slice(0, k);
    const whole = k === own.length;
    if (others.every((o) => o.slice(0, k) !== start || (whole && o.length > k))) return start;
  }
  if (!others.length) return own.slice(0, 1) || "?";
  const at = logins.findIndex((l) => l.id === id);
  return String(at >= 0 ? at + 1 : logins.length + 1);
}

/**
 * The composer foot's login indicator (§app.claude-logins/active-login): shown only on a Claude
 * Code model, and only when this host has more than one login to choose from. `avatar` is the round
 * letter avatar's text (loginAvatar, against `logins`, this device's); `text` the name shown beside it
 * where the foot has room (the email, else the login's name); `title` says whether the chat already
 * runs on it or will start on it. While a pick waits (§app.claude-logins/switch-queue) it shows the
 * pick: after the reply when one is `running`, else while it lands (a borrow).
 */
export function composerLogin(
  login: ChatClaudeLogin | null,
  modelRef: string | null,
  running = false,
  logins: readonly AvatarLogin[] = [],
): { text: string; avatar: string; title: string; label: string; pending: boolean } | null {
  if (!login || !login.several || modelProvider(modelRef) !== CLAUDE_PROVIDER) return null;
  // A login asked of the device that holds it: the chat keeps running on its own meanwhile.
  const pull = login.pulling;
  if (pull) {
    const now = login.email ?? login.name;
    return {
      text: `Pulling ${pull.name} from ${pull.from}`,
      avatar: loginAvatar(pull.id, pull.name, logins),
      title: `Pulling ${pull.name} from ${pull.from}: this chat runs on ${now} until it arrives. Open to cancel.`,
      label: `Claude login: pulling ${pull.name} from ${pull.from}`,
      pending: true,
    };
  }
  const pick = login.pending;
  if (pick) {
    const when = running ? " after this reply" : "";
    return {
      text: pick.name,
      avatar: loginAvatar(pick.id, pick.name, logins),
      title: `Switching to ${pick.name}${when}.${running ? " Open to cancel." : ""}`,
      label: `Claude login: switching to ${pick.name}${when}`,
      pending: true,
    };
  }
  const text = login.email ?? login.name;
  const avatar = loginAvatar(login.id, text, logins);
  const who = [login.name !== text ? login.name : null, text, login.planLabel].filter(Boolean).join(" · ");
  // Before the first record, the login may come from the chat's project or its organization (§app.claude-logins/project-login).
  const from = login.source === "project" ? "set for this project" : login.source === "org" ? "set for this project's organization" : "first ready on this device";
  const how = login.recorded ? "This chat runs on this Claude login" : `This chat starts on this Claude login (${from})`;
  return { text, avatar, title: `${how}: ${who}. Order and standing: ${settingsPath("accounts")}.`, label: `Claude login: ${text}`, pending: false };
}

// ---- The login panel (§app.claude-logins/switch-login) ------------------------------------------

/** One row of the login panel. `reason` is why it can't be picked (null: it can). */
export interface LoginMenuRow {
  id: string;
  name: string;
  /** The chat's login. */
  checked: boolean;
  /** The pick waiting for the reply to end (or landing). */
  pending: boolean;
  /** Free at the keeper: picking it borrows it. */
  borrow: boolean;
  /** Held by another device that can hand it over: picking it asks that device for it. */
  pull: boolean;
  reason: string | null;
  /** Muted, after the name: the reason, "Borrow", "On {device}", "After this reply", "Pulling from {device}", or the own login's email. */
  meta: string | null;
  /** What a pick of a pickable row does beyond switching (its title): borrow it, or ask its holder. */
  hint: string | null;
}
export interface LoginMenuGroup {
  key: string;
  /** The account's email, else "Unknown account"; "This device" for the own login. */
  label: string;
  rows: LoginMenuRow[];
}

interface Candidate extends LoginFacts {
  identity: ClaudeLoginIdentity | null;
  reason: string | null;
  borrow: boolean;
  /** Held by this device: its name (a pick asks it for the login), else null. */
  holder: string | null;
}

function standingReason(standing: ClaudeLoginStanding, now: number): string | null {
  if (standing.state === "auth") return "Sign in again";
  if (standing.state === "limited" && standing.until > now) return `Limited until ${stampTime(standing.until, now)}`;
  return null;
}

/**
 * Why a free login can't be borrowed although the pool lists it free: its keeper (a Mac) couldn't
 * read its keychain item to hand it over, so the keeper lends it to nobody until a newer pin or
 * pull (holderBlock, whose words and rules Accounts shares). Null otherwise.
 */
export function keptBlock(l: ClaudePoolLogin, pool: ClaudePoolInfo): string | null {
  return l.holder.free ? (holderBlock(l, pool)?.short ?? null) : null;
}

/**
 * Why a pool login another device holds can't be asked of it, in this order (the holder's own
 * reasons first, holderBlock: offline, not shared, stays there), else null: it can be pulled
 * (§app.claude-logins/switch-login). The server refuses a pick with the same words.
 */
export function pullBlock(pool: ClaudePoolInfo, l: ClaudePoolLogin, now = Date.now()): string | null {
  const block = holderBlock(l, pool);
  if (block) return block.short;
  if (l.pin && l.pin !== pool.self) return `Pinned to ${pool.devices.find((d) => d.id === l.pin)?.label ?? l.pin}`;
  if (!pool.keeper.up) return "Keeper offline";
  if (!l.enabled) return "Off";
  return standingReason(l.standing, now);
}

/**
 * The login panel's groups: every login this device knows of, one group per account, the device's
 * own login last in "This device". Held here: pickable unless leaving, off, not signed in, needing
 * sign-in or limited. With the mesh on, the pool's other logins: free at the keeper ones are
 * borrowed on a pick, another device's are asked of it (pullBlock says why not); both say where
 * they are. With the mesh off, logins assigned to another device say which. `running`: a pick now
 * waits for the reply to end.
 */
export function loginMenu(info: ClaudeAccountsInfo, chat: ChatClaudeLogin | null, running = false, now = Date.now()): LoginMenuGroup[] {
  const pool = info.pool;
  const here = new Set(info.logins.map((l) => l.id));
  const deviceLabel = (id: string | null) => (id ? (pool?.devices.find((d) => d.id === id)?.label ?? id) : "no device");
  const candidates: Candidate[] = [];
  let own: Candidate | null = null;
  for (const l of info.logins) {
    const leaving = pool?.logins.find((p) => p.id === l.id)?.moving?.op === "leave";
    const reason = leaving
      ? "Leaving this device"
      : !l.enabled
        ? "Off"
        : l.id !== "default" && !l.signedIn
          ? "Not signed in"
          : standingReason(l.standing, now);
    // The reservation comes first (§app.claude-logins/reserved-chats): "Reserved for {label}", or in a group's chat "Only logins reserved for {label}".
    const reserved = chat?.reserved?.[l.id] ?? null;
    const c: Candidate = { id: l.id, label: l.label, addedAt: l.addedAt, account: l.identity?.accountUuid, identity: l.identity, reason: reserved ?? reason, borrow: false, holder: null };
    if (l.id === "default") own = c;
    else candidates.push(c);
  }
  if (pool) {
    for (const p of pool.logins) {
      if (here.has(p.id)) continue;
      const h = p.holder;
      // A login this device holds shows up in `logins` once its registry catches up.
      if (!h.free && h.device === pool.self) continue;
      // The reservation comes first here too: a login the chat can't be moved to under the reservations says why.
      const reason = chat?.reserved?.[p.id] ?? (!h.free
        ? pullBlock(pool, p, now)
        : keptBlock(p, pool) ?? (p.pin && p.pin !== pool.self
          ? `Pinned to ${deviceLabel(p.pin)}`
          : !pool.keeper.up
            ? "Keeper offline"
            : !p.enabled
              ? "Off"
              : standingReason(p.standing, now)));
      candidates.push({ id: p.id, label: p.label, addedAt: p.addedAt, account: p.identity?.accountUuid, identity: p.identity, reason, borrow: h.free && reason === null, holder: h.free ? null : h.label });
    }
  } else {
    for (const e of info.elsewhere) {
      if (here.has(e.id)) continue;
      candidates.push({ id: e.id, label: e.label, account: e.identity?.accountUuid, identity: e.identity, reason: `On ${deviceLabel(e.device)}`, borrow: false, holder: null });
    }
  }
  const row = (c: Candidate, account: readonly Candidate[]): LoginMenuRow => {
    const checked = chat?.id === c.id;
    const pulling = chat?.pulling?.id === c.id;
    const pending = pulling || chat?.pending?.id === c.id;
    const pull = c.holder !== null && c.reason === null;
    const meta = pulling
      ? `Pulling from ${chat!.pulling!.from}`
      : pending
        ? running ? "After this reply" : c.borrow ? "Borrowing…" : "Switching…"
        : c.reason ?? (c.borrow ? "Borrow" : pull ? `On ${c.holder}` : c.id === "default" ? (c.identity?.email ?? null) : null);
    const hint = c.reason !== null ? null : c.borrow ? "Borrows this login from the keeper, then moves the chat to it." : pull ? `Asks ${c.holder} to hand it over after its current reply.` : null;
    return { id: c.id, name: loginName(c, account), checked, pending, borrow: c.borrow, pull, reason: c.reason, meta, hint };
  };
  const groups: LoginMenuGroup[] = accountGroups(candidates, (c) => c).map((g) => ({
    key: g.key,
    label: g.logins.find((l) => l.identity?.email)?.identity?.email ?? "Unknown account",
    rows: g.logins.map((c) => row(c, g.logins)),
  }));
  if (own) groups.push({ key: "default", label: "This device", rows: [row(own, [own])] });
  return groups;
}

/**
 * The login panel's closing note (§app.claude-logins/switch-cost): what a switch resends uncached,
 * from the chat's context fill. None before the chat's first reply; no number after a compaction.
 */
export function resendNote(context: ContextState | undefined): { text: string; title: string } | null {
  const title = "An estimate from the last reply's context. The restart folds the history into one message, which the new login reads uncached.";
  if (context === "compacted") return { text: "Switching resends this chat without cache", title };
  if (!context || !(context.tokens > 0)) return null;
  return { text: `Switching resends ~${formatTokens(context.tokens)} tokens without cache`, title };
}
