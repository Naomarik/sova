// The Branches tab and Running branches (§app.project-services/services-ui) as words. Pure: no Solid, no DOM.

import type { GiveUpView, InstanceState, LinkView, ServiceState, ServiceView, VerbResult } from "../../shared/project-contract";
import type { CopyLimitView, CopyView, EntryView, ServiceRowView } from "../../shared/services-view";
import { stampTime } from "./format";
import { bytesWord, type ChipTone } from "./project-software";
import { expiresWord } from "./session-shares";

/** A copy's name: `main` for the main checkout's (slot 0), else its branch, else its folder. */
export function copyName(c: Pick<CopyView, "slot" | "branch" | "checkout">): string {
  if (c.slot === 0) return "main";
  return c.branch ?? c.checkout.split("/").filter(Boolean).pop() ?? c.checkout;
}

export const COPY_CHIP: Record<InstanceState, { word: string; tone?: ChipTone }> = {
  running: { word: "Running", tone: "success" },
  degraded: { word: "Degraded", tone: "warn" },
  stopped: { word: "Stopped" },
  absent: { word: "Absent" },
};

export const SERVICE_WORD: Record<ServiceState, string> = {
  stopped: "stopped",
  starting: "starting",
  ready: "ready",
  degraded: "degraded",
  failed: "failed",
  external: "port held by something else",
};

export const SERVICE_CHIP: Record<ServiceState, { word: string; tone?: ChipTone }> = {
  stopped: { word: "Stopped" },
  starting: { word: "Starting", tone: "info" },
  ready: { word: "Ready", tone: "success" },
  degraded: { word: "Degraded", tone: "warn" },
  failed: { word: "Failed", tone: "error" },
  external: { word: "External", tone: "warn" },
};

/** The sum of the services' resident memory, or "—" when none reports one. */
export function copyMemory(services: readonly Pick<ServiceRowView, "rssBytes">[]): string {
  const r = services.filter((s) => typeof s.rssBytes === "number");
  return r.length ? bytesWord(r.reduce((n, s) => n + s.rssBytes!, 0)) : "—";
}
export const memoryOf = (bytes: number | null): string => (bytes === null ? "—" : bytesWord(bytes));

/** Who made the copy, in the page's words; the tag itself is the title. */
export function createdByWord(tag: string): string {
  const kind = tag.split(":")[0];
  if (kind === "operator") return "you";
  if (kind === "overseer") return "the Overseer";
  if (kind === "project-overseer") return "its overseer";
  if (kind === "session") return "a coding session";
  if (kind === "conform") return "conformance";
  return tag;
}

/**
 * The services of a copy that are not ready, as "web stopped · api failed"; null when all are. One retrying within
 * its restart limit reads "api failed · restarting, try 3 of 5"; one that gave up is the failed block's, not this
 * line's (without Sova's record of it, it is named here instead).
 */
export function notReadyLine(services: readonly Pick<ServiceView, "name" | "state" | "restarting" | "gaveUp" | "giveUp">[]): string | null {
  const off = services.filter((s) => (s.state !== "ready" || (s.restarting && !s.gaveUp)) && !(s.gaveUp && s.giveUp));
  const word = (s: (typeof off)[number]): string => {
    if (s.gaveUp) return `${s.name} failed and stopped retrying; Start runs it again`;
    if (s.restarting) return `${s.name} failed · restarting, try ${s.restarting.try} of ${s.restarting.of}`;
    return `${s.name} ${SERVICE_WORD[s.state]}`;
  };
  return off.length ? off.map(word).join(" · ") : null;
}

// ---- the failed block (§app.project-services/services-ui) ------------------------------------------

/** What failed and how many times, by the rule that gave up on it. */
export function giveUpHeading(name: string, g: Pick<GiveUpView, "rule" | "tries">): string {
  if (g.rule === "system-limit") return `${name} was stopped by the system limit after ${g.tries} tries`;
  return `${name} failed ${g.tries} times ${g.rule === "in-an-hour" ? "in an hour" : "in a row"} and stopped retrying`;
}

/** "Last try: 1:43 PM · exit 1" (the day added when it isn't today; "exit unknown" with no exit code). */
export const lastTryLine = (g: Pick<GiveUpView, "at" | "exit">, now = Date.now()): string => `Last try: ${stampTime(g.at, now)} · exit ${g.exit ?? "unknown"}`;

export const START_AGAIN = "Start runs it again.";

/** One block per service that gave up, in the copy's order: its heading, its last try, its last 5 log lines (oldest first). */
export function failedBlocks(services: readonly Pick<ServiceView, "name" | "gaveUp" | "giveUp">[], now = Date.now()): { service: string; heading: string; lastTry: string; lines: string[] }[] {
  return services.flatMap((s) => (s.gaveUp && s.giveUp ? [{ service: s.name, heading: giveUpHeading(s.name, s.giveUp), lastTry: lastTryLine(s.giveUp, now), lines: s.giveUp.lines.slice(-5) }] : []));
}

/** A port with HTTP readiness on `host`, over `scheme` (https on a Tailscale secure name, else http). */
export const httpHref = (host: string, http: { port: number; path: string }, scheme: "http" | "https" = "http"): string =>
  `${scheme}://${host.includes(":") ? `[${host}]` : host}:${http.port}${http.path.startsWith("/") ? http.path : `/${http.path}`}`;

/** A copy's port as written on this computer; the page opens it where it answers from its device (lib/link-reach). */
export const localHref = (http: { port: number; path: string }): string => httpHref("localhost", http);

// ---- the entry point (§app.project-services/services-ui) -------------------------------------------

/**
 * The copy's entry while the entry's own service is ready, whatever the copy's state (Open on the tab, a
 * branch's name on Running branches), else null. The tab reads that service in the copy's services;
 * Running branches, which lists none, reads the entry's `ready`.
 */
export function openEntry(c: { open?: EntryView & { ready?: boolean }; services?: readonly Pick<ServiceRowView, "name" | "state">[] }): EntryView | null {
  const e = c.open;
  if (!e) return null;
  const name = e.endpoint.slice(0, e.endpoint.indexOf("."));
  const ready = c.services ? c.services.some((s) => s.name === name && s.state === "ready") : e.ready === true;
  return ready ? e : null;
}
/** The entry's port and path on `host`, over `scheme`. */
export const entryHref = (host: string, e: Pick<EntryView, "port" | "path">, scheme: "http" | "https" = "http"): string => httpHref(host, e, scheme);
/** Open's title: what it opens. */
export const entryTitle = (name: string, e: Pick<EntryView, "endpoint" | "path">): string => `Open ${name}'s app (${e.endpoint}, ${e.path}) in a new tab`;

/** The verbs a copy's row offers, in order. Apply and Reset are not the page's: a chat runs them with its own tools. */
export type RowVerb = "up" | "down" | "teardown";
export const VERB_LABEL: Record<RowVerb, string> = { up: "Start", down: "Stop", teardown: "Teardown" };
export const VERB_RUNNING: Record<RowVerb, string> = { up: "Starting…", down: "Stopping…", teardown: "Tearing down…" };
/** Asked first: the first click arms the button, the second runs it confirmed. */
export const ASKS_FIRST: ReadonlySet<RowVerb> = new Set(["teardown"]);
export const confirmLabel = (v: RowVerb): string => `Confirm ${VERB_LABEL[v]}`;

/** The toast after a verb that did what it was asked. */
export function doneLine(verb: RowVerb, name: string): string {
  switch (verb) {
    case "up":
      return `Started ${name}.`;
    case "down":
      return `Stopped ${name}.`;
    case "teardown":
      return `Tore down ${name}. Its slot is free.`;
  }
}

/** The engine's message as a sentence, without the CLI's own "(sova-project … --confirm)" hint. */
export function sentence(message: string): string {
  const t = message.replace(/\s*\(sova-project[^)]*\)/g, "").trim();
  if (!t) return "";
  const s = t[0]!.toUpperCase() + t.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/**
 * A refused or failed result, as the sentence under its row, or null when it did what it was asked.
 * `needs-confirm` and `busy` say what to do next; the button arms itself on `needs-confirm`.
 */
export function refusalLine(r: Pick<VerbResult, "ok" | "error">): string | null {
  if (!r.error) return r.ok ? null : "It didn't finish. Read its logs.";
  const said = sentence(r.error.message);
  if (r.error.code === "needs-confirm") return `${said} Press it again to confirm.`;
  if (r.error.code === "busy") return /try again/i.test(said) ? said : `${said} Try again once they are idle.`;
  return said;
}

// ---- Share (§app.project-services/share) -----------------------------------------------------------

/** The Share form's expiry choices, in days (the engine caps a definition's lower `share.maxDays`). */
export const SHARE_DAY_CHOICES = [1, 2, 3, 4, 5, 6, 7] as const;
export const SHARE_SENSITIVE = "Derived from production: copies are never shared.";

/** The port an endpoint (`<service>.<port>`) names in this copy, or null. */
export function endpointPort(c: Pick<CopyView, "services">, endpoint: string): number | null {
  const dot = endpoint.indexOf(".");
  const s = c.services.find((x) => x.name === endpoint.slice(0, dot));
  return s?.ports[endpoint.slice(dot + 1)] ?? null;
}

/** Why Share is unavailable on this copy, or null: sensitive data first, then the engine's own reason. */
export function shareBlocked(c: Pick<CopyView, "share">, sensitive: boolean): string | null {
  if (sensitive) return SHARE_SENSITIVE;
  return c.share?.refused ?? null;
}

/** A link's chip: its endpoint, then when it ends. */
export const linkLine = (l: Pick<LinkView, "endpoint" | "expiresAt">, now: number): string => `${l.endpoint} · ${expiresWord(l.expiresAt, now).replace(/^E/, "e")}`;

/** Why the chosen endpoint can't be shared now (its service isn't ready), or null. Sharing never starts anything. */
export function endpointNotRunning(c: Pick<CopyView, "services">, endpoint: string): string | null {
  const name = endpoint.slice(0, endpoint.indexOf("."));
  const s = c.services.find((x) => x.name === name);
  return s && s.state === "ready" ? null : `This copy isn't running ${name}: start it first. Sharing never starts anything.`;
}

// ---- what a row offers (§app.project-services/services-ui) -----------------------------------------

/**
 * The verbs a copy's row offers, by its state: Start while stopped, absent or degraded; Stop while running
 * or degraded; Teardown never on main (slot 0). An adopted main offers none: it runs as a unit of its own.
 */
export function rowVerbs(c: Pick<CopyView, "slot" | "state" | "adopted"> & { services?: readonly Pick<ServiceView, "state" | "gaveUp">[] }): RowVerb[] {
  if (c.adopted) return [];
  const out: RowVerb[] = [];
  // A copy that gave up with nothing else of it running has nothing to stop: Start, Logs and Teardown.
  const stillRuns = !c.services || !gaveUp(c.services) || c.services.some((s) => !s.gaveUp && (s.state === "ready" || s.state === "starting" || s.state === "degraded"));
  if (c.state === "stopped" || c.state === "absent" || c.state === "degraded") out.push("up");
  if ((c.state === "running" || c.state === "degraded") && stillRuns) out.push("down");
  if (c.slot !== 0) out.push("teardown");
  return out;
}

/** An archived project's copies keep only what stops or removes them: the engine refuses the rest. */
export const archivedVerbs = (verbs: readonly RowVerb[]): RowVerb[] => verbs.filter((v) => v === "down" || v === "teardown");

/** The Branches tab's line while the project is archived. */
export const ARCHIVED_COPIES_LINE = "Archived: its copies can be stopped or torn down, not started. Unarchive it to start one.";

/** The verbs that undo work (asked first, and drawn apart from the rest). */
export const DESTRUCTIVE: ReadonlySet<RowVerb> = new Set(["teardown"]);

/**
 * A row's verbs by weight, never by which appear: the one its state calls for (Start, else Stop), the other
 * quieter, and the destructive one in a group of its own. While the row offers Open (`opens`), Open takes the one
 * plain weight and every verb but the destructive one is quiet.
 */
export function verbGroups(verbs: readonly RowVerb[], opens = false): { primary: RowVerb | null; quiet: RowVerb[]; destructive: RowVerb[] } {
  const primary = opens ? null : ((["up", "down"] as const).find((v) => verbs.includes(v)) ?? null);
  return {
    primary,
    quiet: verbs.filter((v) => v !== primary && !DESTRUCTIVE.has(v)),
    destructive: verbs.filter((v) => DESTRUCTIVE.has(v)),
  };
}

/** One port, compact: its number alone for the generic name `port`, else `name:number`. */
export const portLabel = (name: string, port: number): string => (name === "port" ? String(port) : `${name}:${port}`);

/** Share is offered only on a running copy (the chosen endpoint's own readiness is checked in the form). */
export const shareOffered = (c: Pick<CopyView, "state" | "adopted">): boolean => c.state === "running" && !c.adopted;

/**
 * The copy's chip: Failed while a service of it gave up restarting (it waits for Start), else Restarting while a
 * service failed and is retrying within its restart limit, else Starting while it is degraded only because a
 * service is still starting.
 */
export function copyChip(state: InstanceState, starting: boolean, gaveUp = false, restarting = false): { word: string; tone?: ChipTone } {
  if (gaveUp) return { word: "Failed", tone: "error" };
  if (restarting) return { word: "Restarting", tone: "warn" };
  return starting ? { word: "Starting", tone: "info" } : COPY_CHIP[state];
}

/** A service of the copy gave up restarting after too many failed starts. */
export const gaveUp = (services: readonly Pick<ServiceView, "gaveUp">[]): boolean => services.some((s) => s.gaveUp);

/** A service of the copy failed and is retrying within its restart limit. */
export const restarting = (services: readonly Pick<ServiceView, "restarting">[]): boolean => services.some((s) => !!s.restarting);

/** The line under an adopted main's row. */
export const adoptedLine = (unit: string): string => `Runs as ${unit}.`;

// ---- the copy limit (§app.project-services/services-ui) ---------------------------------------------------

/** Memory in the cost line's words: one decimal under 10 GB, whole gigabytes above ("2.6 GB", "31 GB"). */
export function gbWord(bytes: number): string {
  const gb = bytes / 1e9;
  if (gb < 0.1) return bytesWord(bytes);
  return gb < 10 ? `${gb.toFixed(1)} GB` : `${Math.round(gb)} GB`;
}

/** The tab's opening line: "3 copies on this host, 2 running · up to 12 at once on this machine". */
export const limitLine = (l: Pick<CopyLimitView, "copies" | "running" | "value">): string =>
  `${l.copies === 1 ? "1 copy" : `${l.copies} copies`} on this host, ${l.running} running · up to ${l.value} at once on this machine`;

/** Where the limit comes from, in words. */
export const limitSource = (l: Pick<CopyLimitView, "source">): string => (l.source === "machine" ? "set on this machine" : "from the project's file");

/** The editor's hint: what the project's file says. */
export const limitHint = (l: Pick<CopyLimitView, "file">): string => (l.file === null ? "The project's file sets none: 4 applies." : `The project's file says ${l.file}.`);

/** Why a typed limit can't be saved, or null. */
export function limitInputProblem(text: string): string | null {
  const n = Number(text.trim());
  return text.trim() && Number.isInteger(n) && n >= 1 && n <= 16 ? null : "The copy limit is a whole number from 1 to 16.";
}

/** The cost line under the limit, and whether it warns (the copies at the limit need more than is available now). */
export function costLine(l: Pick<CopyLimitView, "value" | "estimate" | "host">): { text: string; warn: boolean } {
  const host = l.host ? ` This machine: ${gbWord(l.host.totalBytes)}, ${gbWord(l.host.availableBytes)} available now.` : "";
  const e = l.estimate;
  if (!e) return { text: `Not measured yet: the Project verbs chat on this tab's setup line measures it.${host}`, warn: false };
  const total = e.steadyBytes * l.value;
  const copies = l.value === 1 ? "1 copy needs" : `${l.value} copies need`;
  const head =
    e.source === "current"
      ? `Each copy takes about ${gbWord(e.steadyBytes)} (up to ${gbWord(e.peakBytes)} at peak)`
      : `Measured ${new Date(e.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} on an older definition: each copy took about ${gbWord(e.steadyBytes)} (up to ${gbWord(e.peakBytes)} at peak)`;
  return { text: `${head}, so ${copies} about ${gbWord(total)}.${host}`, warn: !!l.host && total > l.host.availableBytes };
}

/** While the definition's usable slots number fewer than the limit: what the limit can reach, else null. */
export const usableLine = (l: Pick<CopyLimitView, "usable" | "value">): string | null =>
  l.usable < l.value ? `Only ${l.usable} slot${l.usable === 1 ? " is" : "s are"} usable, so at most ${l.usable} cop${l.usable === 1 ? "y runs" : "ies run"} at once.` : null;

/** The tab's line of places, by the project card's rule. Other programs not checked (macOS): no free count. */
export function placesLine(l: Pick<CopyLimitView, "usable" | "places">): string {
  const { stopped, elsewhere, free } = l.places;
  const held = `${stopped} stopped · ${elsewhere} used elsewhere`;
  return free === undefined ? `${held} · Other programs were not checked` : `${free} of ${l.usable} places free · ${held}`;
}
