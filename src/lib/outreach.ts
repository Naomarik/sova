import { createSignal } from "solid-js";
import type { OrgSenderView, OutreachFile, OutreachInfo, OutreachPatch, SenderEntry, SenderLinkView, SenderList, SenderState, SenderStatus } from "../../shared/outreach";
import { relativeIn, stampTime } from "./format";
import { problemOf } from "../../shared/form-rules";
import { NUMBER_NAME_RULE, SOCKET_RULE } from "../../shared/outreach-limits";

/**
 * Settings → Outreach (§app.settings-dialog/outreach): the API client, what the screen knows now (the last answer's
 * info, the senders list, the selected sender and the linking flow), and the words for the sender's state. Main
 * listener only, so plain fetches, not api.ts's peer-routed `request`.
 */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("The Sova server isn't reachable.");
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // Non-JSON error body: keep the status line.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/** `?sender=<id>` for one sender (§app.outreach/sender-list); none: the default. */
const which = (id?: string) => (id ? `?sender=${encodeURIComponent(id)}` : "");
export const getOutreach = (id?: string) => call<OutreachInfo>(`/api/outreach${which(id)}`, { cache: "no-store" });
export const putOutreach = (patch: OutreachPatch, id?: string) =>
  call<OutreachInfo>(`/api/outreach${which(id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });

/** A sender's controls (§app.outreach/sender-controls), naming the sender: each answers the page's info about it afresh. */
const post = (op: "reconnect" | "pause" | "start", id: string | undefined, body: Record<string, unknown> = {}) =>
  call<OutreachInfo>(`/api/outreach/sender/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, ...(id ? { sender: id } : {}) }) });
export const reconnectSender = (id?: string) => post("reconnect", id);
export const pauseSender = (on: boolean, id?: string) => post("pause", id, { on });
export const startSender = (id?: string) => post("start", id);

/** Linking a phone (§app.outreach/sender-link): the answer carries the newest QR or code, never cached. */
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const named = (id?: string) => (id ? { sender: id } : {});
export const startLink = (phone?: string, id?: string) => call<SenderLinkView>("/api/outreach/sender/link", json({ ...(phone ? { phone } : {}), ...named(id) }));
export const getLink = (id?: string) => call<SenderLinkView>(`/api/outreach/sender/link${which(id)}`, { cache: "no-store" });
export const cancelLink = (id?: string) => call<SenderLinkView>("/api/outreach/sender/link/cancel", json(named(id)));
export const unlinkSender = (confirm: string, id?: string) => call<OutreachInfo>("/api/outreach/sender/unlink", json({ confirm, ...named(id) }));

/** An organization's number (§app.outreach/org-sender). */
export const getOrgSender = (orgId: string) => call<OrgSenderView>(`/api/outreach/orgs/${encodeURIComponent(orgId)}`, { cache: "no-store" });
export const putOrgSender = (orgId: string, sender: string | null) =>
  call<OrgSenderView>(`/api/outreach/orgs/${encodeURIComponent(orgId)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sender }) });

/** A number as a person reads it: "Sales …456" (its label and last 3 digits). */
export const numberWords = (n: { label?: string; me?: string }): string => [n.label, n.me].filter(Boolean).join(" ");
/** The phone number a pairing code is for: digits only, country code first. */
export const PHONE_DIGITS = /^\d{7,15}$/;

/** Unlink This Number asks first (the warning banner), then wants this word typed before Unlink Number. */
export const UNLINK_QUESTION = {
  title: "Unlinking logs this device out of WhatsApp and deletes its keys on this host.",
  body: "Sending from this number stops until you link a phone again; the chats on the phone stay.",
} as const;
export const UNLINK_WORD = "UNLINK";

/** Reconnect Now on a sender WhatsApp blocked asks first (the warning banner), above Reconnect Anyway. */
export const BLOCKED_RECONNECT_QUESTION = {
  title: "WhatsApp blocked this account.",
  body: "Reconnecting soon after a block can get the number banned for good; waiting a day or more is safer. Sending stays paused until you press Resume Sender too.",
} as const;

/** The blocked-account confirm's lines (today's title and body) when WhatsApp blocked the sender; null otherwise. */
export function blockedReconnectQuestion(info: Pick<OutreachInfo, "selected" | "sender" | "unit">): readonly string[] | null {
  return senderActions(info).reconnect === "blocked" ? [BLOCKED_RECONNECT_QUESTION.title, BLOCKED_RECONNECT_QUESTION.body] : null;
}

/** The senders this host can use (§app.outreach/sender-list). */
export const getSenders = () => call<SenderList>("/api/outreach/senders", { cache: "no-store" }).then((l) => l.senders);

// ---- what the screen knows now (module state: the section unmounts with its tab) -------------------------

const [info, setInfo] = createSignal<OutreachInfo | null>(null);
/** The last GET or PUT answer: the sender's live state, peers, protected paths, warnings and the default selection. */
export const outreachInfo = info;
/** An answer arrived (a form's read or save, a live read, a control's answer): what the screen knows now. */
export const noteOutreachInfo = (next: OutreachInfo | null): void => {
  const moved = next?.selected !== info()?.selected;
  setInfo(next);
  // Another number is shown: what was said about the last one's row is over. After setInfo, or that row opens again.
  if (!moved) return;
  setFoldedSender(null);
  setUnreadSender(null);
};
export const setOutreachInfo = noteOutreachInfo;

const [managed, setManaged] = createSignal<string | null>(null);
/** The number whose state and controls the Manage section shows (null: the default the server selected). */
export { managed, setManaged };

const [foldedSender, setFoldedSender] = createSignal<string | null>(null);
/** The managed number's row while it is folded (null: it is open). */
export { foldedSender, setFoldedSender };

const [unreadSender, setUnreadSender] = createSignal<string | null>(null);
/** The number whose row was pressed and whose state couldn't be read, so its row is still folded. */
export { unreadSender, setUnreadSender };

const [acceptHeld, setAcceptHeld] = createSignal<string | null>(null);
/** "These peers" picked with no peer on yet: the draft's list (as JSON) it was picked over, so any change to it ends the hold. */
export { acceptHeld, setAcceptHeld };

const [acceptBefore, setAcceptBefore] = createSignal<{ peers: string[]; saved: string } | null>(null);
/** The peers that were on when No other host or All peers was picked, and the saved value (as JSON) at that time. */
export { acceptBefore, setAcceptBefore };

const [adding, setAdding] = createSignal(false);
/** The Add a Number form is open. */
export { adding, setAdding };

const [codeEntry, setCodeEntry] = createSignal(false);
/** The pairing-code phone number form is open. */
export { codeEntry, setCodeEntry };

const [phoneError, setPhoneError] = createSignal<string | null>(null);
/** "Country code first, digits only: 7 to 15." while the phone field holds something else (on submit). */
export { phoneError, setPhoneError };

const [linkView, setLinkView] = createSignal<SenderLinkView | null>(null);
/** The newest link state (QR, pairing code, linked, ended), from the start's answer and the once-a-second read. */
export { linkView, setLinkView };

const [linkError, setLinkError] = createSignal<string | null>(null);
/** An inline link or unlink error the screen drew itself (never the server's text twice). */
export { linkError, setLinkError };

const [unlinked, setUnlinked] = createSignal<string | null>(null);
/** "The number is unlinked." or the sender's own sentence, after an unlink. */
export { unlinked, setUnlinked };

const [lastRead, setLastRead] = createSignal("");
/** The time of the last answer from the server: "Refreshes every 5 seconds. Last: <time>." */
export { lastRead, setLastRead };

export interface OutreachSendersState {
  list: SenderEntry[];
  loading: boolean;
  error: string | null;
}
const [senders, setSenders] = createSignal<OutreachSendersState>({ list: [], loading: true, error: null });
/** The roster this host and its peers offer (§app.outreach/sender-list), read on open, after a save and on Check Again. */
export const outreachSenders = senders;
export const noteOutreachSenders = (next: Partial<OutreachSendersState>): void => {
  setSenders((s) => ({ ...s, ...next }));
};

/** Reads the roster again; a failure is the list's own line ("The list of senders can't be read. Check Again to retry."). */
export async function loadOutreachSenders(): Promise<void> {
  setSenders((s) => ({ ...s, loading: true, error: null }));
  try {
    const list = await getSenders();
    setSenders({ list, loading: false, error: null });
  } catch (err) {
    setSenders({ list: [], loading: false, error: err instanceof Error ? err.message : String(err) });
  }
}

// ---- the sender's words ---------------------------------------------------------------------------------

/** When the next automatic attempt is: "2:32 PM, in 12m" (with the day when it isn't today). */
const nextTry = (retryAt: string, now: number) => {
  const rel = relativeIn(retryAt, now);
  return `${stampTime(retryAt, now)}${rel ? `, ${rel}` : ""}`;
};

/**
 * The sender's state in words (a chip and a sentence), as Settings shows it: why it stopped and when it
 * tries again. `here`: the sender is this host's own, so linking a phone is this page's to offer.
 */
export function senderWords(s: Pick<SenderStatus, "state" | "why" | "retryAt" | "paused">, now = Date.now(), here = false): { chip: string; tone: "success" | "warn" | "info" | undefined; text: string } {
  const why = s.why;
  switch (s.state) {
    case "off":
      return { chip: "Off", tone: undefined, text: "Nothing is sent from this host." };
    case "unreachable":
      return { chip: "Not reachable", tone: "warn", text: `Not reachable: ${why ?? "the sender doesn't answer."}` };
    case "open":
      return s.paused
        ? { chip: "Paused", tone: "warn", text: "Connected, but the sender is paused: every send through it is refused until it is resumed." }
        : { chip: "Connected", tone: "success", text: "Connected: sends go at once." };
    case "connecting":
      if (s.retryAt) return { chip: "Reconnecting", tone: "info", text: `${why ?? "The connection closed."} It tries again at ${nextTry(s.retryAt, now)}.` };
      return { chip: "Connecting", tone: "info", text: why ?? "Connecting to WhatsApp." };
    case "linking":
      return { chip: "Linking", tone: "info", text: why ?? "Waiting for the phone to link this device." };
    case "unpaired":
      return here
        ? { chip: "Not paired", tone: "warn", text: "Link a phone to send from: Link a Phone below, or sova-whatsapp pair on this host." }
        : { chip: "Not paired", tone: "warn", text: "Link a phone on the sender's host." };
    case "logged-out":
      return here
        ? { chip: "Logged out", tone: "warn", text: "The phone unlinked this device. Unlink this number, then link a phone again." }
        : { chip: "Logged out", tone: "warn", text: "Link it again on the sender's host." };
    case "replaced":
      return { chip: "Replaced", tone: "warn", text: "Another copy of the sender took over this number. Stop that copy, then reconnect." };
    case "blocked":
      // The sender's own why already says sending is paused: drop that, then say until when.
      return { chip: "Blocked", tone: "warn", text: `${(why ?? "WhatsApp refused the account.").replace(/\s*Sending is paused\.$/, "")} Sending stays paused until the sender is resumed.` };
    case "down":
      if (s.retryAt) return { chip: "Down", tone: "warn", text: `Waiting until ${nextTry(s.retryAt, now)} to reconnect. ${why ?? ""}`.trim() };
      return { chip: "Down", tone: "warn", text: `${why ?? "The sender stopped."} It won't reconnect on its own: reconnect it.` };
  }
}

/** The part of the sender's state mark: `outreach.sender#state-<part>` (OUT-031…OUT-042). */
export function senderStatePart(s: Pick<SenderStatus, "state" | "paused" | "retryAt">): string {
  switch (s.state) {
    case "off":
      return "state-off";
    case "unreachable":
      return "state-unreachable";
    case "open":
      return s.paused ? "state-paused" : "state-connected";
    case "connecting":
      return s.retryAt ? "state-reconnecting" : "state-connecting";
    case "linking":
      return "state-linking";
    case "unpaired":
      return "state-not-paired";
    case "logged-out":
      return "state-logged-out";
    case "replaced":
      return "state-replaced";
    case "blocked":
      return "state-blocked";
    case "down":
      return "state-down";
  }
}

/** One figure under the state, with its parity part (`outreach.sender#<part>`). */
export interface SenderFact {
  part: "since" | "phone-number" | "sends-used" | "reconnects-used";
  /** What it is and what it says now, for a row; `text` is the two as one line. */
  label: string;
  value: string;
  text: string;
}
/** The figures under the state: since when, the number, sends and automatic reconnects against their limits. */
export function senderFactLines(s: SenderStatus, now = Date.now()): SenderFact[] {
  const out: SenderFact[] = [];
  const add = (part: SenderFact["part"], label: string, value: string, colon = false) => out.push({ part, label, value, text: `${label}${colon ? ":" : ""} ${value}` });
  if (s.since && s.state !== "open" && s.state !== "off") add("since", "Since", stampTime(s.since, now));
  if (s.me) add("phone-number", "Number", s.me);
  if (s.usage && s.limits) add("sends-used", "Sends", `${s.usage.hour} of ${s.limits.perHour} this hour, ${s.usage.day} of ${s.limits.perDay} in 24 h`, true);
  if (s.reconnects) add("reconnects-used", "Automatic reconnects", `${s.reconnects.hour} of ${s.reconnects.perHour} this hour, ${s.reconnects.day} of ${s.reconnects.perDay} in 24 h`, true);
  return out;
}
/** The same figures as plain lines (the old shape). */
export const senderFacts = (s: SenderStatus, now = Date.now()): string[] => senderFactLines(s, now).map((f) => f.text);

/** The states with a linked device: Unlink This Number clears it, logged out included (§app.outreach/sender-link). */
const LINKED: ReadonlySet<SenderState> = new Set(["open", "connecting", "down", "replaced", "blocked", "logged-out"]);

/**
 * Which of the sender's controls this page offers now (§app.outreach/sender-controls, /sender-link).
 * Reconnect: down, replaced, or a backoff wait; blocked only on the sender's own host, behind its
 * warning. Pause/Resume: the sender's own host, while it answers. Start: the sender's own host, its unit
 * installed and stopped. Link: the sender's own host, unpaired. Unlink: the sender's own host, linked.
 */
export function senderActions(info: Pick<OutreachInfo, "selected" | "sender" | "unit">): {
  reconnect: false | "plain" | "blocked";
  pause: null | "pause" | "resume";
  start: boolean;
  link: boolean;
  unlink: boolean;
} {
  const id = info.selected ?? "";
  const local = id === "local" || id.startsWith("local:");
  const via = id.startsWith("peer:");
  const s = info.sender;
  const waiting = s.state === "down" || s.state === "replaced" || (s.state === "connecting" && !!s.retryAt);
  const reconnect = local && s.state === "blocked" ? "blocked" : (local || via) && waiting ? "plain" : false;
  const pause = local && s.state !== "off" && s.state !== "unreachable" ? (s.paused ? "resume" : "pause") : null;
  const start = local && s.state === "unreachable" && !!info.unit && (info.unit.active === "inactive" || info.unit.active === "failed");
  return { reconnect, pause, start, link: local && s.state === "unpaired", unlink: local && LINKED.has(s.state) };
}

/** A sender's use against its limits, for its row in the list: "4 of 60 sent in 24 h, 1 of 20 this hour". */
export function senderUse(s: SenderStatus): string | null {
  if (!s.usage || !s.limits) return null;
  return `${s.usage.day} of ${s.limits.perDay} sent in 24 h, ${s.usage.hour} of ${s.limits.perHour} this hour`;
}

/** A sender's own name, before the operator's label: This host, the added number's name, or the peer's. */
export function baseLabel(id: string, peers: { nodeId: string; label: string }[]): string {
  if (id === "local") return "This host";
  if (id.startsWith("local:")) return id.slice("local:".length);
  const nodeId = id.slice("peer:".length);
  return peers.find((p) => p.nodeId === nodeId)?.label ?? nodeId;
}

/** The add form's rules, checked for its two buttons (the same words the server refuses in). */
export const newNumberProblem = (name: string, socket: string): string | null =>
  problemOf(NUMBER_NAME_RULE, name) ?? (socket.trim() ? problemOf(SOCKET_RULE, socket) : "The socket path must be absolute.");

export type { OutreachFile };
