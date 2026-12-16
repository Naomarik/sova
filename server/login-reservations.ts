import type { Context, Hono } from "hono";
import { isLoginId, type ClaudeLoginContext } from "../pi-config/extensions/claude-code/accounts.ts";
import {
  callerClash,
  callerCount,
  CALLERS_MAX,
  claudeReserved,
  emptyReservations,
  GROUPS_MAX,
  groupLabel,
  isGroupId,
  knownTexts,
  parseGroup,
  parseTexts,
  readReservations,
  replaceGroup,
  replaceTexts,
  reservationsFor,
  ReservationsUnreadable,
  UNLISTED_PEERS,
  unlistedPeersOf,
  updateReservations,
  type LoginReservations,
  type ReservationGroup,
  type UnlistedPeers,
} from "../pi-config/extensions/claude-code/login-reservations.ts";
import type { LoginReservationsView } from "../shared/protocol";
import { agentRoot } from "./state-root";
import { clearLoginAssignments } from "./claude-login-store";
import { topStarterOf } from "./session-senders";

/**
 * Logins reserved for groups of computers (§app.claude-logins/reserved, /reserved-chats): the server's side.
 * The record and its readers are pi-config/extensions/claude-code/login-reservations.ts; who started each chat is
 * Sova's one who-started record (server/session-senders.ts), written once the record exists, switched on or off. With
 * no record, nothing here opens a file beyond its one stat.
 */

/** Where the reservation routes live: the record's read and switch, and `/groups/:id` under it. */
export const RESERVATIONS_ROUTE = "/api/login-reservations";

/**
 * The reservations part of chat `chatId`'s login context (§app.claude-logins/reserved-chats), or undefined with no
 * record: the starter of the chat at the top of its worker chain (`parentOf`), and the server's last good record, which
 * the chat process uses while the file can't be read. Handed over while switched off too: the chat is then bound at its
 * next model call after the switch. Throws when who started it can't be read: never taken for nobody.
 */
export function reservationContext(chatId: string, parentOf?: (id: string) => string | undefined, agentDir = agentRoot()): Pick<ClaudeLoginContext, "starter" | "reservations"> | undefined {
  const state = readReservations(agentDir);
  if (state.kind === "absent") return undefined;
  const by = topStarterOf(chatId, parentOf)?.by;
  return { ...(by ? { starter: by } : {}), ...(state.kind === "ok" ? { reservations: reservationsFor(state.record, by) } : {}) };
}

/** The record as the read answers it; null while it can't be read and no good copy is known. */
export function reservationsView(agentDir = agentRoot()): LoginReservationsView | null {
  const state = readReservations(agentDir);
  if (state.kind === "closed") return null;
  const r = state.kind === "ok" ? state.record : emptyReservations();
  return { v: 1, on: r.on, unlistedPeers: unlistedPeersOf(r), texts: knownTexts(r), groups: r.groups.map((g) => ({ id: g.id, label: g.label, callers: [...g.callers] })), reserved: structuredClone(r.reserved) };
}

/** Login `id`'s reservation, as its row shows it, switched on or off; undefined when none (or unreadable). */
export function reservedForOf(id: string, agentDir = agentRoot()): { group: string; label: string } | undefined {
  const state = readReservations(agentDir);
  if (state.kind !== "ok") return undefined;
  const group = claudeReserved(state.record)[id];
  return group ? { group, label: groupLabel(state.record, group) } : undefined;
}

/** Whether the record can't be read now with no good copy: Settings → Accounts warns. */
export const reservationsUnreadable = (agentDir = agentRoot()): boolean => readReservations(agentDir).kind === "closed";

/**
 * Reserve login `id` for `group` (null: unreserve). Reserving sends its project and organization assignments back to No
 * preference. `broughtBy`: the linked computer moving it here, kept until it is unreserved, removed or taken back;
 * absent, who brought it stays as it was.
 */
export function setLoginReservation(id: string, group: string | null, agentDir = agentRoot(), broughtBy?: string): void {
  updateReservations(agentDir, (r) => {
    if (!group) return unreserve(r, id);
    (r.reserved.claude ??= {})[id] = group;
    if (broughtBy) (r.broughtBy ??= {})[id] = broughtBy;
  });
  if (group) clearLoginAssignments(id);
}

/** Drop login `id`'s reservation if it has one (the login was removed or moved away); never writes when there is none. */
export function dropLoginReservation(id: string, agentDir = agentRoot()): void {
  const state = readReservations(agentDir);
  if (state.kind !== "ok" || !claudeReserved(state.record)[id]) return;
  updateReservations(agentDir, (r) => unreserve(r, id));
}
function unreserve(r: LoginReservations, id: string): void {
  delete r.reserved.claude?.[id];
  delete r.broughtBy?.[id];
}

/** The group a request names, when listed; null otherwise. */
export function listedGroup(group: unknown, agentDir = agentRoot()): ReservationGroup | null {
  if (!isGroupId(group)) return null;
  const state = readReservations(agentDir);
  return state.kind === "ok" ? state.record.groups.find((g) => g.id === group) ?? null : null;
}

// ---- the routes -----------------------------------------------------------------------------------

/** What the routes need of Settings → Accounts (ClaudeAccountsService). */
export interface ReservationAccounts {
  info(): { logins: Array<{ id: string }>; elsewhere: Array<{ id: string }> };
}

/** The refusal of a group write that would list `caller` in a second group. */
const inOtherGroup = (caller: string, group: ReservationGroup): string =>
  `${caller} is already in group "${group.label}" (${group.id}); a caller can be in one group only. Nothing was changed.`;

const TOO_MANY_CALLERS = `At most ${CALLERS_MAX} callers in all groups together. Nothing was changed.`;

async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/**
 * GET/PUT RESERVATIONS_ROUTE, PUT/DELETE RESERVATIONS_ROUTE/groups/:id and
 * PUT /api/claude/accounts/:id/reservation. Reachable from this host's page or an extension's key; a peer reads with
 * the sessions grant and needs admin to write (server/mesh/access.ts).
 */
export function registerLoginReservationRoutes(app: Hono, accounts: ReservationAccounts, agentDir: () => string = agentRoot): void {
  const NO_STORE = { "Cache-Control": "no-store" };
  const view = (c: Context) => {
    const v = reservationsView(agentDir());
    return v ? c.json(v, 200, NO_STORE) : c.json({ error: new ReservationsUnreadable().message }, 409, NO_STORE);
  };
  /** Run a write; while the record can't be read (no good copy) it is refused, and nothing is written. */
  const write = (c: Context, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      if (err instanceof ReservationsUnreadable) return c.json({ error: err.message }, 409, NO_STORE);
      throw err;
    }
    return view(c);
  };

  app.get(RESERVATIONS_ROUTE, (c) => view(c));
  app.put(RESERVATIONS_ROUTE, async (c) => {
    const b = (await body(c)) as { on?: unknown; unlistedPeers?: unknown; texts?: unknown; groups?: unknown } | undefined;
    if (typeof b?.on !== "boolean") return c.json({ error: "Expected { on: true | false, unlistedPeers?, texts?, groups? }" }, 400);
    const unlisted = b.unlistedPeers as UnlistedPeers | undefined;
    if (unlisted !== undefined && !UNLISTED_PEERS.includes(unlisted)) return c.json({ error: 'unlistedPeers is "refuse" or "unreserved"' }, 400);
    const texts = b.texts === undefined ? undefined : parseTexts(b.texts);
    if (texts === null) return c.json({ error: "Texts are noLogin, limited, signIn and off: plain text, at most 200 characters each" }, 400);
    let groups: ReservationGroup[] | undefined;
    if (b.groups !== undefined) {
      if (!Array.isArray(b.groups) || b.groups.length > GROUPS_MAX) return c.json({ error: `Expected at most ${GROUPS_MAX} groups` }, 400);
      groups = [];
      for (const g of b.groups) {
        const parsed = parseGroup(g);
        if (!parsed || groups.some((x) => x.id === parsed.id)) return c.json({ error: "Each group is { id, label, callers } with a unique id, a label of at most 80 characters and callers as peer:<node id>, operator or ext:<id>" }, 400);
        groups.push(parsed);
      }
      const clash = callerClash(groups);
      if (clash) return c.json({ error: inOtherGroup(clash.caller, clash.group) }, 400);
      if (callerCount(groups) > CALLERS_MAX) return c.json({ error: TOO_MANY_CALLERS }, 400);
    }
    const on = b.on;
    return write(c, () =>
      updateReservations(agentDir(), (r) => {
        r.on = on;
        if (unlisted) r.unlistedPeers = unlisted;
        if (texts) r.texts = replaceTexts(r, texts);
        // A group gone from the list leaves its logins reserved: nobody uses them until it is listed again.
        if (groups) r.groups = groups.map((g) => replaceGroup(r, g));
      }),
    );
  });
  app.put(`${RESERVATIONS_ROUTE}/groups/:id`, async (c) => {
    const id = c.req.param("id");
    if (!isGroupId(id)) return c.json({ error: "A group's id is 1 to 64 letters, digits, dots, dashes or underscores" }, 400);
    const group = parseGroup(await body(c), id);
    if (!group) return c.json({ error: "Expected { label, callers } with a label of at most 80 characters and callers as peer:<node id>, operator or ext:<id>" }, 400);
    const state = readReservations(agentDir());
    if (state.kind === "ok" && !state.record.groups.some((g) => g.id === id) && state.record.groups.length >= GROUPS_MAX) return c.json({ error: `At most ${GROUPS_MAX} groups` }, 400);
    if (group.callers.length + (state.kind === "ok" ? callerCount(state.record.groups.filter((g) => g.id !== id)) : 0) > CALLERS_MAX) return c.json({ error: TOO_MANY_CALLERS }, 400);
    if (state.kind === "ok") {
      const other = state.record.groups.find((g) => g.id !== id && g.callers.some((x) => group.callers.includes(x)));
      if (other) return c.json({ error: inOtherGroup(other.callers.find((x) => group.callers.includes(x))!, other) }, 400);
    }
    return write(c, () =>
      updateReservations(agentDir(), (r) => {
        const i = r.groups.findIndex((g) => g.id === id);
        if (i >= 0) r.groups[i] = replaceGroup(r, group);
        else r.groups.push(group);
      }),
    );
  });
  app.delete(`${RESERVATIONS_ROUTE}/groups/:id`, (c) => {
    const id = c.req.param("id");
    const state = readReservations(agentDir());
    if (state.kind === "closed") return view(c);
    if (!isGroupId(id) || state.kind !== "ok" || !state.record.groups.some((g) => g.id === id)) return c.json({ error: "No such group" }, 404);
    return write(c, () =>
      updateReservations(agentDir(), (r) => {
        r.groups = r.groups.filter((g) => g.id !== id); // its logins stay reserved, used by nobody
      }),
    );
  });
  app.put("/api/claude/accounts/:id/reservation", async (c) => {
    const id = c.req.param("id");
    const info = accounts.info();
    if (!isLoginId(id) || ![...info.logins, ...info.elsewhere].some((l) => l.id === id)) return c.json({ error: "No such login" }, 404);
    const raw = ((await body(c)) as { group?: unknown } | undefined)?.group;
    if (raw === null) return write(c, () => setLoginReservation(id, null, agentDir()));
    if (readReservations(agentDir()).kind === "closed") return view(c);
    if (!listedGroup(raw, agentDir())) return c.json({ error: "Expected { group } naming a listed group, or { group: null }" }, 400);
    return write(c, () => setLoginReservation(id, raw as string, agentDir()));
  });
}
