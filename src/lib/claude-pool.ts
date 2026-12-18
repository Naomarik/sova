import type { ClaudePoolDevice, ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";

// Words for the pool of Claude logins (§app.claude-logins/pool): Settings → Accounts' one list,
// the chat's login picker's reasons and the Mesh page's chip per device. Pure, so the words are
// tested where they are made. The server imports it too (a pull's banner): no DOM, no Solid.

export type ChipTone = "success" | "warn" | "error" | "info" | "accent" | undefined;

/** The line of a login whose holder and this device don't share logins: Return and a pin can't reach it. */
export function notSharedText(h: ClaudePoolLogin["holder"]): string | undefined {
  if (h.access === "not-shared") return `This device doesn't share logins with ${h.label}, so it can't ask for this login.`;
  if (h.access === "denied") return `${h.label} doesn't share logins with this device, so it can't ask for this login.`;
  return undefined;
}

/** Where a login is, as its row's chip says it. */
export function holderChip(l: ClaudePoolLogin, self: string): { text: string; tone: ChipTone; title: string } {
  const h = l.holder;
  const apart = notSharedText(h);
  if (apart && !h.free && h.device !== self) return { text: `${h.label} · not shared`, tone: "warn", title: apart };
  if (h.stuck) return { text: `Stuck on ${h.label}`, tone: "warn", title: `${h.label} is offline with this login. It frees when ${h.label} is back, or when you sign it in again on another device.` };
  if (h.free) return { text: "Free", tone: "success", title: `Kept by ${h.label} for any device that needs it.` };
  if (h.device === self) return { text: "This device", tone: "accent", title: "Every Claude process here runs on it." };
  return { text: h.label, tone: "info", title: `${h.label} is using it.` };
}

const REASONS: Record<string, string> = {
  limit: "hit its limit",
  auth: "sign-in failed",
  user: "asked to return",
  pin: "pinned to another device",
  idle: "idle for 30 minutes",
  keeper: "moving to the new keeper",
  removed: "removed",
  superseded: "signed in again elsewhere",
};

/** Why a holder couldn't hand a login over (`cantHandOver.reason`), as the end of a sentence: "…: {reason}". */
export function handOverReason(code: string): string {
  switch (code) {
    case "keychain-locked":
      return "its keychain is locked";
    case "keychain-timeout":
      return "its keychain didn't answer in time";
    case "keychain-unreadable":
      return "it couldn't read the login from its keychain";
    default:
      return "it couldn't send the login";
  }
}

/**
 * Why a chat can't pull a login another device holds, checked in this order, or null when it can
 * (or the login is held here): that device is offline, the two don't share logins, or it reported
 * it can't hand this login over. `short` is the picker's reason, `long` the Accounts line. A free
 * login blocks only when its keeper (a Mac, keeping it for a pin or a pull) reported it can't hand
 * it over; a pick would be a plain borrow, which that keeper refuses (the server drops that report
 * once a newer pin or pull stands, so nothing here dates it). Pins, the keeper being offline,
 * Off, sign-in and limits are the picker's own reasons, after these.
 */
export function holderBlock(l: ClaudePoolLogin, pool: ClaudePoolInfo): { code: "offline" | "not-shared" | "stays"; short: string; long: string } | null {
  const h = l.holder;
  if (h.device === pool.self) return null;
  if (h.free) {
    // An offline keeper is the picker's own "Keeper offline", in its place in the order.
    if (!l.cantHandOver || pool.devices.find((d) => d.id === h.device)?.up === false) return null;
    return { code: "stays", short: `Stays on ${h.label}`, long: `${h.label} couldn't hand it over: ${handOverReason(l.cantHandOver.reason)}` };
  }
  if (h.stuck || pool.devices.find((d) => d.id === h.device)?.up === false) {
    return { code: "offline", short: `${h.label} is offline`, long: `${h.label} is offline with this login.` };
  }
  const apart = notSharedText(h);
  if (apart) return { code: "not-shared", short: `Not shared with ${h.label}`, long: apart };
  if (l.cantHandOver && !waitingAgain(l)) {
    return { code: "stays", short: `Stays on ${h.label}`, long: `${h.label} couldn't return it: ${handOverReason(l.cantHandOver.reason)}` };
  }
  return null;
}

/** A Return asked after the holder's last "can't hand it over": a new try stands, so that report is old news. */
const waitingAgain = (l: ClaudePoolLogin): boolean => !!l.returnAsked && !!l.cantHandOver && (l.returnAskedAt ?? 0) > l.cantHandOver.at;

/**
 * The row's status line: a move this device has under way, else where a Return asked of the holder
 * stands (asked, the holder's reason it can't, dropped after 20 minutes); undefined when none. A
 * login apart by a grant says so instead (notSharedText).
 */
export function movingText(l: ClaudePoolLogin): string | undefined {
  const apart = notSharedText(l.holder);
  if (apart && !l.holder.free) return apart;
  const m = l.moving;
  if (!m) {
    // Free at a keeper Mac (kept for a pin or a pull): nothing is being returned, it is being handed over.
    if (l.cantHandOver && !waitingAgain(l)) return `${l.holder.label} couldn't ${l.holder.free ? "hand it over" : "return it"}: ${handOverReason(l.cantHandOver.reason)}`;
    if (l.returnAsked) return "Returning after the current turn";
    if (l.returnExpired) return `${l.holder.label} didn't return it`;
    return undefined;
  }
  if (m.op === "leave") {
    const why = m.reason ? REASONS[m.reason] ?? m.reason : "";
    if (m.state === "draining") return `Leaving this device (${why}): waiting for its Claude processes to finish`;
    if (m.state === "sending") return `Waiting for the keeper to take it back (${why})`;
    return "Leaving this device";
  }
  if (m.op === "borrow") return "Arriving here";
  return "Being lent";
}

const FIVE_HOURS = 5 * 3600_000;
const ONE_WEEK = 7 * 86400_000;

/** A window's figure is still current: its reset is ahead, or, with no reset published, the reading is younger than the window. */
const current = (at: number, resetsAt: number | undefined, span: number, now: number): boolean =>
  typeof resetsAt === "number" ? resetsAt > now : at + span > now;

/**
 * "5h 42% · weekly 18%" of the holder's published reading, each window only while it is current
 * (a figure whose window has reset since is dropped, never shown as today's); undefined when nothing
 * current is left.
 */
export function usageText(l: ClaudePoolLogin, now: number): string | undefined {
  const u = l.usage;
  if (!u) return undefined;
  const parts: string[] = [];
  if (typeof u.fiveHour === "number" && current(u.at, u.fiveHourResetsAt, FIVE_HOURS, now)) parts.push(`5h ${Math.round(u.fiveHour)}%`);
  if (typeof u.sevenDay === "number" && current(u.at, u.sevenDayResetsAt, ONE_WEEK, now)) parts.push(`weekly ${Math.round(u.sevenDay)}%`);
  return parts.length ? parts.join(" · ") : undefined;
}

/** The account head's usage: its newest published reading (its logins share one quota), less what has reset. */
export function accountUsage(logins: readonly ClaudePoolLogin[], now: number): string | undefined {
  const latest = logins.filter((l) => l.usage).sort((a, b) => b.usage!.at - a.usage!.at)[0];
  return latest ? usageText(latest, now) : undefined;
}

/** Which actions a row offers. */
export function poolActions(l: ClaudePoolLogin): { returnable: boolean; pinnable: boolean; signIn: boolean; openMesh: boolean } {
  // A holder apart by a grant can't be asked: no Return, no pin; Sign In Again brings it here by a
  // fresh sign-in. Open Mesh only when this device's own switch is the cause: a refusal is the
  // holder's switch, on its own Mesh page (§app.claude-logins/accounts-tab).
  const apart = !!l.holder.access && !l.holder.free;
  return {
    // A Mac's keychain login moves when asked like any other (§app.claude-logins/macos-keychain); a dropped request is offered again.
    returnable: !apart && !l.holder.free && !l.holder.stuck && !l.returnAsked && l.moving?.op !== "leave",
    pinnable: !apart,
    signIn: l.holder.stuck || apart || l.standing.state === "auth",
    openMesh: apart && l.holder.access === "not-shared",
  };
}

/** How many of the pool's logins a device has: in use there, or kept free there as the keeper. */
export function heldBy(pool: ClaudePoolInfo, device: string): number {
  return pool.logins.filter((l) => l.holder.device === device).length;
}

const logins = (n: number) => `${n} Claude ${n === 1 ? "login" : "logins"}`;

/**
 * The Mesh page's words for a device holding pool logins, by the Sync logins switch this host gives
 * it (§mesh.ui/page): `ask`, the confirm before a change turns it off; `switch` under the switch
 * while it is off; `row` on the host's row while it is off. Undefined when it holds none.
 */
export function heldLoginsWarning(n: number, name: string): { ask: string; switch: string; row: string } | undefined {
  if (n <= 0) return undefined;
  const they = n === 1 ? "it" : "they";
  return {
    ask: `${name} holds ${logins(n)}. While Sync logins is off, ${they} can't come back to this device.`,
    switch: `${name} holds ${logins(n)}. While this is off, ${they} can't come back to this device.`,
    row: `Sync logins is off for ${name}, so the ${logins(n)} it holds can't come back to this device.`,
  };
}

/** The Mesh page's chip for a device: the login(s) it holds, else "No login". */
export function deviceLoginChip(pool: ClaudePoolInfo, device: string): { text: string; title: string } {
  const d: ClaudePoolDevice | undefined = pool.devices.find((x) => x.id === device);
  const held = (d?.logins ?? []).map((id) => pool.logins.find((l) => l.id === id)).filter((l): l is ClaudePoolLogin => !!l);
  const name = (l: ClaudePoolLogin) => l.label ?? l.identity?.email ?? l.id;
  if (!held.length) {
    const keeps = pool.keeper.id === device ? " It is the keeper of the free logins." : "";
    return { text: "No Claude login", title: `Holds no pool login: it borrows one when it needs Claude, else uses its own Claude Code login.${keeps}` };
  }
  const first = name(held[0]!);
  return {
    text: held.length === 1 ? `Claude: ${first}` : `Claude: ${first} +${held.length - 1}`,
    title: `Holds ${held.map(name).join(", ")}.`,
  };
}

/** The pool's banner on a device that syncs API keys only (Settings → Accounts): none on one that may hold a login. */
export function keysOnlyNote(pool: Pick<ClaudePoolInfo, "apiKeysOnly">): { title: string; body: string } | null {
  if (!pool.apiKeysOnly) return null;
  return { title: "This device syncs API keys only, so it never borrows or keeps a Claude login.", body: "Its Claude processes use Claude Code's own login here." };
}

/**
 * Remove Login's confirmation, as a login's row shows it above Cancel and Remove Login: who uses the login and goes back
 * to No preference, then what goes away and what stays (a pooled login leaves the pool on every device; one of this
 * device's is signed out here and its directory deleted).
 */
export function removeLoginQuestion(name: string, pooled: boolean, usedBy?: readonly string[]): string {
  const used = usedBy?.length ? `Used by ${usedBy.join(", ")}: they go back to No preference. ` : "";
  return pooled
    ? `${used}${name} leaves the pool on every device: the device that has it stops its Claude processes on it and deletes its copy. Transcripts stay.`
    : `${used}Sova signs ${name} out of Claude Code and deletes its directory. Its sessions' transcripts stay; work on it moves to the next login.`;
}
