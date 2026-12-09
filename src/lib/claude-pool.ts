import type { ClaudePoolDevice, ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";

// Words for the pool of Claude logins (§app.claude-logins/pool): Settings → Accounts' one list and
// the Mesh page's chip per device. Pure, so the words are tested where they are made.

export type ChipTone = "success" | "warn" | "error" | "info" | "accent" | undefined;

/** Where a login is, as its row's chip says it. */
export function holderChip(l: ClaudePoolLogin, self: string): { text: string; tone: ChipTone; title: string } {
  const h = l.holder;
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

/** A move this device has under way for the login, in words; undefined when none. */
export function movingText(l: ClaudePoolLogin): string | undefined {
  if (l.staysHere) return "Stays on this Mac: its sign-in is in the macOS keychain, which the pool can't move.";
  const m = l.moving;
  if (!m) return l.returnAsked ? "Returning after the current turn" : undefined;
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
export function poolActions(l: ClaudePoolLogin): { returnable: boolean; pinnable: boolean; signIn: boolean } {
  return {
    // A login kept in this Mac's keychain never leaves it: no Return, no pin (§app.claude-logins/macos-keychain).
    returnable: !l.staysHere && !l.holder.free && !l.holder.stuck && !l.returnAsked && l.moving?.op !== "leave",
    pinnable: !l.staysHere,
    signIn: l.holder.stuck || l.standing.state === "auth",
  };
}

/** How many of the pool's logins a device has: in use there, or kept free there as the keeper. */
export function heldBy(pool: ClaudePoolInfo, device: string): number {
  return pool.logins.filter((l) => l.holder.device === device).length;
}

const logins = (n: number) => `${n} Claude ${n === 1 ? "login" : "logins"}`;

/**
 * The Mesh page's words for a device holding pool logins, by the Sync logins switch this host gives
 * it (§mesh.ui/page): `switch` under the switch, true whether it is on or off (the warning before
 * turning it off); `row` on the host's row while it is off. Undefined when it holds none.
 */
export function heldLoginsWarning(n: number, name: string): { switch: string; row: string } | undefined {
  if (n <= 0) return undefined;
  const them = n === 1 ? "it" : "them";
  return {
    switch: `${name} holds ${logins(n)}. While this is off, this device can't ask for ${them} back.`,
    row: `Sync logins is off for ${name}, so this device can't ask for the ${logins(n)} it holds.`,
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
