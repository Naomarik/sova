import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { OPERATOR } from "../../shared/baton";
import { composeMessage, notSentReason, OUTREACH_NOT_READY, senderDownWhy, waDigits, type ChannelId, type LinkRef, type OutreachLogLine, type SendAnswer, type SendOutcome } from "../../shared/outreach";
import { batonById, currentOffer, targetOfPerson } from "../baton";
import { holdSendKey, releaseSendKey } from "../baton-links";
import { hostOf, heldAt, isOrgHostOpen, onOrgHostOpened, openEngineIds, refusalError, setStampOutageSource, type Effect, type OrgHostApi } from "../org-engine";
import type { Envelope } from "../org-envelope";
import { OrgError, orgSid, placementSid, readIndex, readRoster, targetOf } from "../orgs";
import { projectSid } from "../projects/sids";
import { readOverseerState } from "../overseer-store";
import { stateRoot } from "../state-root";
import { keepReadings, onSenderChange, senderReading } from "./health";
import { LinkRefused, parseLinkRef, RESOLVERS } from "./links";
import { appendSendLog, applyReceipt, newSendId, rememberRef } from "./log";
import { readOutreach } from "./settings";
import { orgTarget, targetsInUse, type SenderTarget } from "./targets";
import type { Channel } from "./types";
import { whatsapp } from "./whatsapp";
import { noteSentLink } from "../share/tunnel/routes";

/**
 * The outreach core (§app/outreach): send a roster person a link and/or a short note. The person's
 * address on the channel → pause and readiness → the link's resolver (a reference the server turns
 * into a URL in this step: server/outreach/links.ts) → the channel → the send log. Every trigger
 * goes through the project statechart's `outreach/send` act (holds, confirm kinds, working hours, the
 * confirm card), whose `outreach-send` effect runs `send`. Results name the outcome only: never a
 * token, a link, a number or the message.
 */

export interface SendResult {
  outcome: SendOutcome;
  channel: ChannelId;
  code?: string;
  why?: string;
  retryable?: boolean;
  /** An owner page link send made a new link (§app.owner-page/send): it stays whatever the outcome. */
  madeLink?: boolean;
  /** A sent link's address note (Cloudflare Free), for whoever sent it. */
  linkWarning?: string;
}

export interface SendInput {
  orgId: string;
  /** Absent on an organization's own send (an owner page link, §app.outreach/send): no project, and the
      idempotency key is `org:<orgId>#<personId>#<key>`. */
  projectId?: string;
  personId: string;
  link?: LinkRef;
  note?: string;
  by: OutreachLogLine["by"];
  /** Who a link made in this step records as its maker: `operator`, or the sending overseer's `session:<id>`. */
  createdBy?: string;
  /** The effect's key: part of the channel's idempotency key, and what a step run again finds. */
  key: string;
}

export const NOTE_MAX = 500;

const channels: Record<ChannelId, Channel> = { whatsapp };

let receiptsWired = false;
function wireReceipts(): void {
  if (receiptsWired) return;
  receiptsWired = true;
  for (const ch of Object.values(channels)) ch.onReceipt((r) => applyReceipt(r));
}

/** How often the server reads the sender's status on its own (§app.outreach/sender-health). */
const WATCH_MS = 60_000;
let watch: NodeJS.Timeout | null = null;

/** Read every sender in use (§app.outreach/sender-health), and forget the readings of the ones no longer in use.
    The minute's watch stands only while a sender is in use: each call (start, the minute, a save of Settings →
    Outreach or of an organization's pick) arms or clears it, so with no sender nothing is read. */
export async function watchSenders(): Promise<void> {
  const targets = targetsInUse();
  keepReadings(new Set(targets.map((t) => t.id)));
  armWatch(targets.length > 0);
  await Promise.all(targets.map((t) => whatsapp.status(t).catch(() => {})));
}

function armWatch(inUse: boolean): void {
  if (inUse && !watch && started) {
    watch = setInterval(() => void watchSenders(), WATCH_MS);
    watch.unref?.();
  } else if (!inUse && watch) {
    clearInterval(watch);
    watch = null;
  }
}

let started = false;
/** Whether the minute's sender watch stands (tests). */
export const senderWatchArmed = (): boolean => watch !== null;

/**
 * At server start: receipts of earlier sends find their log lines as soon as a sender replays them,
 * and every sender in use is read now and every minute, so Needs you knows each one's state (a local
 * sender's `state` events say it sooner).
 */
export function startOutreach(): void {
  wireReceipts();
  started = true;
  void watchSenders();
}

/** Read a sender's status again when its last reading is older than `maxAgeMs` (a send, the strip). */
export async function refreshSender(target: SenderTarget | null, maxAgeMs = 5_000): Promise<void> {
  if (!target) return;
  const r = senderReading(target.id);
  if (r && maxAgeMs > 0 && Date.now() - r.at < maxAgeMs) return;
  await whatsapp.status(target).catch(() => {});
}

/** Why the channel can't be used for this person now (§app.outreach/send), or null. The organization's sender
    (§app.outreach/org-sender) and its last reading (refreshSender first for a fresh one): down, it refuses at
    once with the sender's why; another sender is never tried. */
export function notReady(orgId: string, personId: string): { code: string; why: string } | null {
  const f = readOutreach();
  const target = orgTarget(orgId, f).target;
  if (!target) return { code: "off", why: OUTREACH_NOT_READY.off };
  if (f.paused) return { code: "paused", why: OUTREACH_NOT_READY.paused };
  const s = senderReading(target.id)?.status;
  const down = s ? senderDownWhy(s) : null;
  if (down) return { code: "sender-down", why: down };
  if (s?.paused) return { code: "sender-paused", why: OUTREACH_NOT_READY["sender-paused"] };
  const p = readRoster(orgId).find((x) => x.id === personId);
  if (!waDigits(p?.contact?.whatsapp)) return { code: "no-number", why: `${p?.name ?? "They"} ${p ? "has" : "have"} no WhatsApp number on the roster.` };
  return null;
}

// ---- a held send while WhatsApp is down ----------------------------------------------------------------

/** The organization's sender as its last reading has it, for a project overseer's held send at its release: down,
    the send waits for that sender in its hold (in the person's hours, cancellable), at most 24 h from its first
    wait; then it goes ahead, is refused `sender-down`, and its project's Needs you says it was not sent. */
function outageNow(event: string, orgId: string): { why: string } | null {
  if (event !== "outreach/send") return null;
  const target = orgTarget(orgId).target;
  const s = target ? senderReading(target.id)?.status : undefined;
  const why = s ? senderDownWhy(s) : null;
  return why ? { why } : null;
}
setStampOutageSource(outageNow);

/** The organization's sender is up as last read (not down, and read at all). */
function orgSenderUp(orgId: string): boolean {
  const target = orgTarget(orgId).target;
  const s = target ? senderReading(target.id)?.status : undefined;
  return !!s && !senderDownWhy(s);
}

const releaseWaits = (host: OrgHostApi) =>
  host.releaseOutageWaits().catch((err) => console.warn(`[outreach] could not release the sends waiting for WhatsApp: ${err instanceof Error ? err.message : String(err)}`));

/** A sender is back (any reading of it that isn't down, the first after a restart too): every send waiting for it
    goes now, in each organization that sends through it; an engine that opens while its sender is up, as it opens.
    Another sender coming back releases nothing. */
onSenderChange((id, s) => {
  if (senderDownWhy(s)) return;
  for (const engine of openEngineIds()) if (isOrgHostOpen(engine) && orgTarget(engine).target?.id === id) void releaseWaits(hostOf(engine));
});
onOrgHostOpened((host, orgId) => {
  if (orgSenderUp(orgId)) void releaseWaits(host);
});

/** An organization's pick changed (§app.outreach/org-sender): its waits go now if its new sender is up. */
export function orgSenderChanged(orgId: string): void {
  if (isOrgHostOpen(orgId) && orgSenderUp(orgId)) void releaseWaits(hostOf(orgId));
}

// ---- steps in flight: what a step made, so a step run again after a restart turns it off --------------

const pendingFile = () => join(stateRoot(), "outreach-pending.json");
function readPending(): Record<string, { kind: string; minted: Record<string, string> }> {
  try {
    const raw = JSON.parse(readFileSync(pendingFile(), "utf8"));
    return raw && typeof raw === "object" && raw.steps && typeof raw.steps === "object" ? raw.steps : {};
  } catch {
    return {};
  }
}
function writePending(steps: ReturnType<typeof readPending>): void {
  const path = pendingFile();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, steps })}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}
function setPending(key: string, v: { kind: string; minted: Record<string, string> } | null): void {
  const steps = readPending();
  if (v) steps[key] = v;
  else delete steps[key];
  writePending(steps);
}

// ---- the send --------------------------------------------------------------------------------------

let channelForTest: Channel | null = null;
/** Tests: the channel an effect's send uses (a stand-in that fails, or never answers); null: WhatsApp. */
export function setSendChannelForTest(ch: Channel | null): void {
  channelForTest = ch;
}

export async function send(input: SendInput, channel: Channel = channelForTest ?? channels.whatsapp): Promise<SendResult> {
  // What this send mints is never handed out again (Get Link kept, another send) until it settles:
  // a definite failure turns it off.
  holdSendKey(input.key);
  try {
    return await sendStep(input, channel);
  } finally {
    releaseSendKey(input.key);
  }
}

async function sendStep(input: SendInput, channel: Channel): Promise<SendResult> {
  wireReceipts();
  const { orgId, projectId, personId, link, by, key } = input;
  const note = input.note?.trim() || undefined;
  // The organization's sender, resolved now and used alone (§app.outreach/org-sender).
  const target = orgTarget(orgId).target;
  const base: Omit<OutreachLogLine, "at" | "event"> = {
    id: newSendId(),
    personId,
    channel: channel.id,
    intent: "send",
    ...(projectId ? { projectId } : {}),
    ...(link ? { link: link.kind } : {}),
    ...(note ? { note: true as const } : {}),
    by,
    ...(target ? { sender: target.id, senderLabel: target.label } : {}),
  };
  const log = (event: OutreachLogLine["event"], code?: string, extra: Partial<OutreachLogLine> = {}) =>
    appendSendLog(orgId, { at: new Date().toISOString(), ...base, ...extra, event, ...(code ? { code } : {}) });
  const refuse = (code: string, why: string): SendResult => {
    log("refused", code);
    return { outcome: "refused", channel: channel.id, code, why };
  };

  // Run again after a restart: the message may or may not have gone. Nothing is sent twice; what the
  // step made stays (the person may have it), and the send is logged as unknown.
  const again = readPending()[key];
  if (again) {
    setPending(key, null);
    log("unknown", "unknown-after-restart");
    return { outcome: "failed", channel: channel.id, code: "unknown-after-restart", why: "Sova restarted during the send, so it may or may not have gone.", ...(again.minted?.made ? { madeLink: true } : {}) };
  }
  // The sender's state as of now (one status request), so a sender that is down refuses at once.
  await refreshSender(target, 0);
  // Its last 3 digits, as the sender reports them ("…123"): never more of the number.
  const me = target ? senderReading(target.id)?.status.me : undefined;
  if (me && /^…\d{3}$/.test(me)) base.from = me;
  const nr = notReady(orgId, personId);
  if (nr) return refuse(nr.code, nr.why);
  // A held send runs later: its link is checked again now.
  const resolver = link ? RESOLVERS[link.kind] : null;
  const ctx = { orgId, ...(projectId ? { projectId } : {}), personId };
  const bad = resolver && link ? resolver.check(ctx, link) : null;
  if (bad) return refuse(bad.code, bad.why);
  const digits = waDigits(readRoster(orgId).find((x) => x.id === personId)?.contact?.whatsapp)!;

  let resolved: Awaited<ReturnType<NonNullable<typeof resolver>["resolve"]>> | null = null;
  if (resolver && link) {
    try {
      resolved = await resolver.resolve({ ...ctx, key, createdBy: input.createdBy ?? "operator" }, link);
    } catch (err) {
      return refuse(err instanceof LinkRefused ? err.code : "link", err instanceof Error ? err.message : String(err));
    }
    setPending(key, { kind: link.kind, minted: resolved.minted });
  }
  const text = composeMessage(note ?? resolved?.line, resolved?.url);
  // An organization's own send (no project) has a key of its own: the same step still delivers once.
  const idem = projectId ? `${projectId}#${personId}#${key}` : `org:${orgId}#${personId}#${key}`;
  const r = await channel.send({ idem, address: digits, text, target });
  const ids = resolved?.log ?? {};
  const made = resolved?.minted.made ? { madeLink: true } : {};
  if (r.ok) {
    const line: OutreachLogLine = { at: r.at, ...base, ...ids, event: "sent" };
    appendSendLog(orgId, line);
    rememberRef(r.ref, orgId, line);
    if (resolver?.settle && resolved) resolver.settle(resolved.minted);
    setPending(key, null);
    // The link's full URL left Sova (§mesh.public/broken-links).
    if (resolved?.url) noteSentLink(resolved.url);
    return { outcome: "sent", channel: channel.id, ...made, ...(resolved?.warning ? { linkWarning: resolved.warning } : {}) };
  }
  setPending(key, null);
  // Uncertain (the request left, no answer): what the step made stays, and the send is logged as unknown.
  if (r.code === "unknown") {
    log("unknown", r.code, ids);
    return { outcome: "failed", channel: channel.id, code: r.code, why: r.why, retryable: false, ...made };
  }
  // A definite failure: exactly what this step made stops (a hand-off link's Needs you asks again).
  if (resolver && resolved) resolver.revoke(resolved.minted);
  log("failed", r.code, ids);
  return { outcome: "failed", channel: channel.id, code: r.code, why: r.why, retryable: r.retryable, ...made };
}

// ---- the act -----------------------------------------------------------------------------------------

const NOTE_KIND = {
  about: "About this organization",
  notes: "the project overseer's notes",
  goal: "a goal or briefing",
  instructions: "the operator's instructions",
  profile: "a profile",
} as const;

/** A note that holds a preview link this host keeps: a preview goes as its own link (the send's `preview`). */
export const PREVIEW_IN_NOTE = "A preview link goes to people as a link of its own (preview), never in a note.";

/**
 * An overseer's note repeating private text or a contact, refused like an owner update:
 * the refusal names the kind and the words it matched (a contact only as "a contact"). With no project (an
 * organization's own send), the private text of every project of the org. `except`: the conversation whose
 * link the note goes with; its goal and briefings are not private to it. A note the operator writes
 * themselves (`sentBy` operator) is never checked.
 */
async function noteLeak(orgId: string, projectId: string | null, note: string, sentBy: OutreachLogLine["by"], except?: string): Promise<string | null> {
  if (!note || sentBy === "operator") return null;
  const { privateTextHit, orgPrivateTextHit } = await import("../overseer-org-part");
  const { holdsPreviewLink } = await import("../preview-kept");
  if (holdsPreviewLink(note)) return PREVIEW_IN_NOTE;
  const hit = projectId ? privateTextHit(orgId, projectId, note, except) : orgPrivateTextHit(orgId, note);
  if (!hit) return null;
  const what = hit.kind === "contact" ? "a contact" : `${NOTE_KIND[hit.kind]}: "${hit.words}"`;
  return `This note repeats private text (${what}). Write it again in your own words.`;
}

/**
 * The project statechart's `outreach/send`, settled: the statechart checks the person, the link (the host's
 * `invalid`), the note, the card and the level; an unattended overseer's send waits in the hold.
 * A refusal throws as the route answers it.
 */
export async function sendAct(input: { orgId: string; projectId: string; personId: string; link?: LinkRef; note?: string; sentBy: OutreachLogLine["by"] }, envelope: Envelope): Promise<SendAnswer> {
  const { orgId, projectId, personId, link } = input;
  const p = readRoster(orgId).find((x) => x.id === personId);
  const note = (input.note ?? "").trim();
  const invalid = p && link ? (RESOLVERS[link.kind].check({ orgId, projectId, personId }, link)?.why ?? null) : null;
  const leak = await noteLeak(orgId, projectId, note, input.sentBy, link?.kind === "handoff" ? link.session : undefined);
  const payload = {
    ...(p ? { target: targetOfPerson({ ...p, orgId }) } : {}),
    ...(link ? { link } : {}),
    ...(note ? { note } : {}),
    ...(invalid ? { invalid } : {}),
    ...(leak ? { leak } : {}),
    sentBy: input.sentBy,
  };
  const sid = placementSid(orgId, projectId);
  const out = await hostOf(orgId).act(sid, "outreach/send", payload, envelope, { settle: true });
  if (!out.taken) throw refusalError(out.refusal ?? { sentence: "That can't be done now." });
  const name = p?.name ?? "They";
  if (out.held) {
    const h = heldAt(sid, out.held);
    return { outcome: "sent", channel: "whatsapp", name, held: { id: h.id, goesAt: new Date(h.until).toISOString(), what: `A WhatsApp message to ${name}` } };
  }
  const eff = out.effects?.find((e) => e.kind === "outreach-send");
  const r = eff?.result as SendResult | undefined;
  if (!r) return { outcome: "failed", channel: "whatsapp", name, code: "internal", why: eff?.error ?? "The send didn't report back." };
  return { ...r, name };
}

/**
 * The org's owner page link to its owner (§app.owner-page/send): the org statechart's `owner/send-link`,
 * settled. The statechart checks the person (the org's active owner), the note, the card (the global
 * Overseer's envelope carries its turn's card) and the host's `invalid`; its `owner-link-send` effect runs
 * the organization's own send at once. A refusal throws as a route would answer it.
 */
export async function sendOwnerLinkAct(input: { orgId: string; personId: string; note?: string; sentBy: OutreachLogLine["by"] }, envelope: Envelope): Promise<SendAnswer> {
  const { orgId, personId } = input;
  const target = targetOf(orgId, personId);
  const note = (input.note ?? "").trim();
  const invalid = ownerInvalid(orgId);
  const leak = await noteLeak(orgId, null, note, input.sentBy);
  const payload = {
    ...(target ? { target: { id: target.id, name: target.name, status: target.status } } : {}),
    ...(note ? { note } : {}),
    ...(invalid ? { invalid } : {}),
    ...(leak ? { leak } : {}),
    sentBy: input.sentBy,
  };
  const out = await hostOf(orgId).act(orgSid(orgId), "owner/send-link", payload, envelope, { settle: true });
  if (!out.taken) throw refusalError(out.refusal ?? { sentence: "That can't be done now." });
  const name = target?.name ?? "They";
  const eff = out.effects?.find((e) => e.kind === "owner-link-send");
  const r = eff?.result as SendResult | undefined;
  if (!r) return { outcome: "failed", channel: "whatsapp", name, code: "internal", why: eff?.error ?? "The send didn't report back." };
  return { ...r, name };
}

/** The org isn't attached here (a detach under way): the act's host-stamped `invalid`. */
const ownerInvalid = (orgId: string): string | null => (readIndex().orgs.some((o) => o.id === orgId) ? null : "That organization isn't attached here.");

/**
 * The operator's Send on WhatsApp on a gathering (and the global Overseer's, with its card in the
 * envelope): its hand-off link to the holder, or to one reached invitee of the open offer.
 */
export async function sendHandoffLink(sessionId: string, personId: string | undefined, note: string | undefined, envelope: (orgId: string, projectId: string) => Envelope, sentBy: OutreachLogLine["by"]): Promise<SendAnswer> {
  const hit = batonById(sessionId);
  if (!hit) throw new OrgError("Unknown baton session", 404);
  const row = hit.row;
  const offer = currentOffer(row);
  const pid = personId || (offer ? undefined : row.holder && row.holder !== OPERATOR ? row.holder : undefined);
  if (!pid) throw new OrgError(offer ? "Name one of the invitees (person)." : "No person holds the baton, so there is no link to send.", offer ? 400 : 409);
  return sendAct({ orgId: row.orgId, projectId: row.projectId, personId: pid, link: { kind: "handoff", session: sessionId }, ...(note ? { note } : {}), sentBy }, envelope(row.orgId, row.projectId));
}

// ---- the effect --------------------------------------------------------------------------------------

/** Who a link a send makes records as its maker (§app.outreach/links): the operator, else the overseer that sent it —
    the project's overseer conversation (its project statechart's own), or the current global Overseer. */
function makerOf(host: OrgHostApi, projectId: string, by: OutreachLogLine["by"]): string {
  const id = by === "project-overseer" ? (host.data(projectSid(projectId))?.overseer as { id?: unknown } | undefined)?.id : by === "operator-via-overseer" ? readOverseerState()?.current : null;
  return typeof id === "string" && id ? `session:${id}` : "operator";
}

/**
 * A project overseer's send that did not go (§app.outreach/send) is a feed entry of its project, so its
 * pipeline and next look say "not sent" with the reason; the release that ran it never reads as a send.
 */
async function feedNotSent(host: OrgHostApi, orgId: string, sessionId: string, projectId: string, personId: string, r: SendResult): Promise<void> {
  const name = readRoster(orgId).find((x) => x.id === personId)?.name ?? "They";
  await host.logAct({
    session: sessionId,
    statechart: host.statechartOf(sessionId) ?? null,
    event: "outreach/not-sent",
    by: "overseer",
    project: projectId,
    before: [],
    after: [],
    effects: [],
    refused: `Not sent to ${name}: ${r.why ?? notSentReason(r.code)}`,
    ...(r.code ? { code: r.code } : {}),
  });
}

function registerOutreachEffects(host: OrgHostApi, orgId: string): void {
  host.effects.register("outreach-send", async (e: Effect) => {
    // `placement/<org>/<project>`
    const sessionId = String(e.sessionId);
    const projectId = String(host.data(sessionId)?.projectId ?? "");
    const link = parseLinkRef(e.link) ?? undefined;
    const by = e.by === "operator-via-overseer" || e.by === "project-overseer" ? e.by : "operator";
    const key = typeof e.statechartKey === "string" && e.statechartKey ? e.statechartKey : String(e.key);
    const personId = String(e.personId);
    const r = await send({ orgId, projectId, personId, ...(link ? { link } : {}), ...(typeof e.note === "string" ? { note: e.note } : {}), by, createdBy: makerOf(host, projectId, by), key });
    if (r.outcome !== "sent" && by === "project-overseer") await feedNotSent(host, orgId, sessionId, projectId, personId, r).catch((err) => console.warn(`[outreach] could not log a send that did not go: ${err instanceof Error ? err.name : "error"}`));
    return r;
  });
}
onOrgHostOpened(registerOutreachEffects);

/** The org statechart's `owner-link-send` (§app.owner-page/send): the organization's own send of the owner page link. */
function registerOwnerSendEffect(host: OrgHostApi, orgId: string): void {
  host.effects.register("owner-link-send", async (e: Effect) => {
    const by = e.by === "operator-via-overseer" ? e.by : "operator";
    const key = typeof e.statechartKey === "string" && e.statechartKey ? e.statechartKey : String(e.key);
    return send({ orgId, personId: String(e.personId), link: { kind: "owner" }, ...(typeof e.note === "string" ? { note: e.note } : {}), by, key });
  });
}
onOrgHostOpened(registerOwnerSendEffect);
