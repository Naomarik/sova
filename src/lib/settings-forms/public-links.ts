import { problemOf } from "../../../shared/form-rules";
import { SHARE_PORT_DEFAULT, type CloudflareAccountSetting, type PublicLinksFile, type PublicLinksInfo, type PublicLinksPatch, type ShareGatewaySetting, type ShareRoute, type VisitorLogging } from "../../../shared/public-links";
import { PREVIEW_URL_RULE, PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../../shared/public-links-limits";
import type { FormRead, FormSpec, ScreenForm, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { PUBLIC_LINKS } from "../../../shared/settings/public-links";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(PUBLIC_LINKS);

/** Settings → Public links' setting: the route, this host as a gateway, the Cloudflare Account, the ingress port. */
export const PUBLIC_LINKS_ROUTE = "/api/public-links";
/** The Cloudflare Account's connector token: its own file, written by its own route, never read back. */
export const ACCOUNT_TOKEN_ROUTE = "/api/public-links/account-token";
/** The host's two visitor switches. */
export const VISITOR_LOGGING_ROUTE = "/api/visitor-logging";

type LinkIds = "public-links.route" | "public-links.gateway" | "public-links.account" | "public-links.ingress-port" | "public-links.account-token";
type VisitorIds = "public-links.log-visitors" | "public-links.forward-ip";

/**
 * What the read answered besides the values, by the read itself: whether the stored setting can't be read (its first
 * save always writes the chosen route, PUB-049) and whether a connector token is held (an Account needs one, PUB-068).
 * The write and the check take it from the read they are given, so the page and the proof each use their own.
 */
const ANSWERED = new WeakMap<object, PublicLinksInfo>();
/** The last answer's token fact, for the check (it sees the draft's values only). */
let tokenHeld = false;
/** The last answer's environment pins (SOVA_SHARE_*): a field one decides is never checked, as today. */
let pinnedNow: readonly string[] = [];
/** Who hears each answer of the setting's route (a read or a save's), whole: the screen's facts follow it. */
const answered = new Set<(info: PublicLinksInfo) => void>();
/** Hear each answer of the setting's route: the address, its state and the route's facts the screen shows. */
export function followLinksAnswers(f: (info: PublicLinksInfo) => void): () => void {
  answered.add(f);
  return () => answered.delete(f);
}
const heard = (info: PublicLinksInfo): void => {
  tokenHeld = !!info.account?.hasToken;
  pinnedNow = info.pinnedByEnv ?? [];
  for (const f of answered) f(info);
};

/** A typed public address as the setting stores it: trimmed, without a trailing slash (PUB-046). */
export const normalizeUrl = (s: string): string => s.trim().replace(/\/+$/, "");
/** A typed preview address as the setting stores it: trimmed, lowercase, no trailing slash. */
export const normalizePreviewUrl = (s: string): string => s.trim().toLowerCase().replace(/\/+$/, "");

const asGateway = (v: unknown): ShareGatewaySetting | null => (v && typeof v === "object" ? (v as ShareGatewaySetting) : null);
const asAccount = (v: unknown): CloudflareAccountSetting | null => (v && typeof v === "object" ? (v as CloudflareAccountSetting) : null);
const sameRoute = (a: unknown, b: unknown): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : (a as { via: { nodeId: string } }).via.nodeId === (b as { via: { nodeId: string } }).via.nodeId;
/** Two accept lists name the same hosts: their order alone is no edit (PUB-048). */
const sameAccept = (a: ShareGatewaySetting["acceptFrom"], b: ShareGatewaySetting["acceptFrom"]): boolean =>
  a === "all" || b === "all" ? a === b : a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** The setting's values from the effective file: the route, the gateway and Account (null for none), the ingress port; a token is never read back. */
export const linkValuesOf = (f: PublicLinksFile): Values<LinkIds> => ({
  "public-links.route": f.route,
  // The declarations type a composite as a plain record.
  "public-links.gateway": (f.gateway ?? null) as Record<string, unknown> | null,
  "public-links.account": (f.account ?? null) as Record<string, unknown> | null,
  "public-links.ingress-port": f.ingressPort ?? SHARE_PORT_DEFAULT,
  "public-links.account-token": "",
});

async function readLinks(t: Transport): Promise<FormRead<LinkIds>> {
  const info = await readRoute<PublicLinksInfo>(t, PUBLIC_LINKS_ROUTE);
  tokenHeld = !!info.account?.hasToken;
  const read = readOf(info);
  ANSWERED.set(read, info);
  heard(info);
  return read;
}

/** The read's values plus the connector token's stored marker (the token is never handed back) and, over a setup that can't be read, the reason it needs a write (kit item 50: today's screen shows it unsaved at once). */
function readOf(info: PublicLinksInfo): FormRead<LinkIds> {
  return {
    values: linkValuesOf(info.file),
    ...(info.account?.hasToken ? { stored: { "public-links.account-token": true } } : {}),
    ...(info.broken ? { needsWrite: "Your public links setup can't be read." } : {}),
  };
}

/** The gateway as it is saved: the addresses as stored, the port and who may send links. */
function gatewayToSave(g: ShareGatewaySetting): ShareGatewaySetting {
  const out: ShareGatewaySetting = { publicUrl: normalizeUrl(g.publicUrl), front: g.front, sharePort: g.sharePort, acceptFrom: g.acceptFrom === "all" ? "all" : [...g.acceptFrom] };
  const preview = normalizePreviewUrl(g.previewUrl ?? "");
  if (preview) out.previewUrl = preview;
  return out;
}
function accountToSave(a: CloudflareAccountSetting): CloudflareAccountSetting {
  const out: CloudflareAccountSetting = { publicUrl: normalizeUrl(a.publicUrl) };
  const preview = normalizePreviewUrl(a.previewUrl ?? "");
  if (preview) out.previewUrl = preview;
  return out;
}

/**
 * What a save sends (today's publicLinksChanges): the route when it changed, or always over a setting that can't be
 * read; the Account when the route is Account and it (or the route) changed; the whole gateway when the route is this
 * host and any of its fields did (the server keeps it while the route is another); the ingress port only while the
 * route is through another computer and it changed (today's behaviour: on any other route an edited port is never
 * sent). Empty when nothing changed.
 */
export function linkPatch(next: Values<LinkIds>, was: Values<LinkIds>, broken: boolean): PublicLinksPatch {
  const out: PublicLinksPatch = {};
  const routeNow = next["public-links.route"] as ShareRoute;
  if (!sameRoute(routeNow, was["public-links.route"]) || broken) out.route = routeNow;
  const account = asAccount(next["public-links.account"]);
  if (routeNow === "account" && account) {
    const a = accountToSave(account);
    const s = asAccount(was["public-links.account"]);
    if (s?.publicUrl !== a.publicUrl || (s?.previewUrl ?? "") !== (a.previewUrl ?? "") || out.route) out.account = a;
  }
  const gateway = asGateway(next["public-links.gateway"]);
  if (routeNow === "self" && gateway) {
    const g = gatewayToSave(gateway);
    const s = asGateway(was["public-links.gateway"]);
    if (!s || s.publicUrl !== g.publicUrl || s.front !== g.front || s.sharePort !== g.sharePort || !sameAccept(s.acceptFrom, g.acceptFrom) || (s.previewUrl ?? "") !== (g.previewUrl ?? ""))
      out.gateway = g;
  }
  // Only through another computer, as today: the port is that route's own.
  if (typeof routeNow === "object" && routeNow !== null && next["public-links.ingress-port"] !== was["public-links.ingress-port"])
    out.ingressPort = next["public-links.ingress-port"];
  return out;
}

/**
 * One write of the setting (PUB-022…PUB-110): a pasted token first (an Account is refused without one), then the
 * patch. A token that landed before the patch was refused is a save in part, never "unchanged".
 */
async function writeLinks(t: Transport, next: Values<LinkIds>, fresh: FormRead<LinkIds>): Promise<WriteAnswer<LinkIds>> {
  const token = next["public-links.account-token"].trim();
  if (token) {
    const a = await route<{ hasToken: boolean }>(t, ACCOUNT_TOKEN_ROUTE, { method: "PUT", body: { token } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, setting: "public-links.account-token", partial: false, ...(a.status ? { status: a.status } : {}) };
    tokenHeld = a.body.hasToken;
  }
  const patch = linkPatch(next, fresh.values, !!ANSWERED.get(fresh)?.broken);
  const answer = Object.keys(patch).length
    ? await route<PublicLinksInfo>(t, PUBLIC_LINKS_ROUTE, { method: "PUT", body: patch })
    : await route<PublicLinksInfo>(t, PUBLIC_LINKS_ROUTE);
  if (!answer.ok) return { ok: false, outcome: answer.outcome, message: answer.message, partial: !!token, ...(answer.status ? { status: answer.status } : {}) };
  tokenHeld = !!answer.body.account?.hasToken;
  const read = readOf(answer.body);
  ANSWERED.set(read, answer.body);
  heard(answer.body);
  return { ok: true, read };
}

/**
 * The problems across the setting's fields, in the words the screen says them under each field (PUB-068, PUB-105,
 * PUB-073…PUB-077), checked over the draft as it would be saved: the chosen route's own fields only.
 */
export function linkProblem(next: Values<LinkIds>, hasToken: boolean, pinned: readonly string[] = []): string | null {
  const r = next["public-links.route"];
  if (typeof r === "object" && r !== null && !(r as { via: { nodeId: string } }).via.nodeId) return "Pick the gateway.";
  if (r === "account") {
    const bad = accountProblem(asAccount(next["public-links.account"]));
    if (bad) return bad;
    if (!hasToken && !next["public-links.account-token"].trim()) return "Paste the tunnel's token first.";
  }
  if (r === "self") return gatewayProblem(asGateway(next["public-links.gateway"]), pinned);
  return null;
}

/** The Account's first problem, in its field's words (the public address, then the preview address), or null. */
export const accountProblem = (a: CloudflareAccountSetting | null): string | null =>
  problemOf(PUBLIC_URL_RULE, a?.publicUrl ?? "") ?? problemOf(PREVIEW_URL_RULE, a?.previewUrl ?? "");

/** The gateway's first problem, in its field's words (PUB-073…PUB-077), or null; a field the environment pins is never checked. */
export const gatewayProblem = (g: ShareGatewaySetting | null, pinned: readonly string[] = []): string | null =>
  (pinned.includes("SOVA_SHARE_PUBLIC_URL") ? null : problemOf(PUBLIC_URL_RULE, g?.publicUrl ?? "")) ??
  (pinned.includes("SOVA_SHARE_PORT") ? null : problemOf(SHARE_PORT_RULE, String(g?.sharePort ?? ""))) ??
  (pinned.includes("SOVA_SHARE_PREVIEW_URL") ? null : problemOf(PREVIEW_URL_RULE, g?.previewUrl ?? ""));

/** Where links open and its route's fields: one staged form, saved with the footer. */
export const PUBLIC_LINKS_FORM: FormSpec<LinkIds> & { readonly screen: "public-links" } = {
  screen: "public-links",
  label: "Public links",
  save: "staged",
  settings: ["public-links.route", "public-links.account", "public-links.account-token", "public-links.gateway", "public-links.ingress-port"],
  read: readLinks,
  write: writeLinks,
  check: (next) => linkProblem(next, tokenHeld, pinnedNow),
};

const visitorValuesOf = (v: VisitorLogging): Values<VisitorIds> => ({ "public-links.log-visitors": v.logVisitors, "public-links.forward-ip": v.forwardIp });

/** The two visitor switches: their own draft (PUB-053), written whole. */
export const VISITOR_LOGGING_FORM: FormSpec<VisitorIds> & { readonly screen: "public-links" } = {
  screen: "public-links",
  label: "Visitor logging",
  save: "staged",
  settings: ["public-links.log-visitors", "public-links.forward-ip"],
  read: async (t) => ({ values: visitorValuesOf(await readRoute<VisitorLogging>(t, VISITOR_LOGGING_ROUTE)) }),
  async write(t, next) {
    const a = await route<VisitorLogging>(t, VISITOR_LOGGING_ROUTE, {
      method: "PUT",
      body: { logVisitors: next["public-links.log-visitors"], forwardIp: next["public-links.forward-ip"] },
    });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    return { ok: true, read: { values: visitorValuesOf(a.body) } };
  },
};

/** Settings → Public links' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"public-links">[] = [PUBLIC_LINKS_FORM, VISITOR_LOGGING_FORM];
