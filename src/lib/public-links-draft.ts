import { check, firstIssue, problemOf, type FieldCheck } from "../../shared/form-rules";
import { INGRESS_PORT_RULE, PREVIEW_URL_RULE, PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../shared/public-links-limits";
import { SHARE_PORT_DEFAULT, type PublicLinksFile, type PublicLinksInfo, type PublicLinksPatch, type ShareFront, type ShareGatewaySetting, type CloudflareAccountSetting, type VisitorLogging } from "../../shared/public-links";
import { createDraftStore } from "./settings-draft";
import {
  acceptedPublicLinksInfo,
  followPublicLinksInfo,
  getPublicLinks,
  notePublicLinksInfo,
  publicLinksInfo,
  putAccountToken,
  putPublicLinks,
  putVisitorLogging,
} from "./public-links";

/**
 * Settings → Public links' unsaved edits (§mesh.public/setting): the draft and its checks, and the two stores that
 * join the Settings footer (settings-draft.ts: module state, held on close, forgotten once closed). Only the screen
 * and its forms import this, so the app's first load never carries the draft registry; public-links.ts holds the
 * API and what the app knows now.
 */

// ---- the draft -----------------------------------------------------------------------------------

export type RouteChoice = "off" | "quick" | "account" | "self" | "via";

export interface PublicLinksDraft {
  route: RouteChoice;
  /** The via gateway's StableID; "" when none is picked. */
  viaNodeId: string;
  /** As typed. */
  publicUrl: string;
  front: ShareFront;
  /** As typed. */
  sharePort: string;
  /** Which peers may register their links here: every peer, or these StableIDs. */
  acceptFrom: "all" | string[];
  /** A routed host's ingress port, as typed. */
  ingressPort: string;
  /** The gateway's preview address (§mesh.public/preview-address), as typed; "" for none. */
  previewUrl: string;
  /** Cloudflare Account's address and preview address, as typed (§mesh.tunnel/account). */
  accountUrl: string;
  accountPreviewUrl: string;
  /** A connector token pasted since the last save; "" for none. Never read back from the server. */
  accountToken: string;
}

const routeOf = (f: PublicLinksFile): RouteChoice => (typeof f.route === "string" ? f.route : "via");

export const publicLinksDraftOf = (f: PublicLinksFile): PublicLinksDraft => ({
  route: routeOf(f),
  viaNodeId: typeof f.route === "object" ? f.route.via.nodeId : "",
  publicUrl: f.gateway?.publicUrl ?? "",
  front: f.gateway?.front ?? "vhost",
  sharePort: String(f.gateway?.sharePort ?? SHARE_PORT_DEFAULT),
  acceptFrom: f.gateway?.acceptFrom === undefined || f.gateway.acceptFrom === "all" ? "all" : [...f.gateway.acceptFrom],
  ingressPort: String(f.ingressPort ?? SHARE_PORT_DEFAULT),
  previewUrl: f.gateway?.previewUrl ?? "",
  accountUrl: f.account?.publicUrl ?? "",
  accountPreviewUrl: f.account?.previewUrl ?? "",
  accountToken: "",
});

const sameAccept = (a: "all" | readonly string[], b: "all" | readonly string[]): boolean =>
  a === "all" || b === "all" ? a === b : a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** A typed port's number, or null when its rule refuses it. */
export function parsePort(s: string): number | null {
  const r = check(SHARE_PORT_RULE, s);
  return r.ok ? r.value : null;
}

/** A typed public address as the setting stores it: trimmed, without a trailing slash. */
export const normalizeUrl = (s: string): string => s.trim().replace(/\/+$/, "");

/** Why the public address can't be saved, one sentence, or null. */
export const urlIssue = (s: string): string | null => problemOf(PUBLIC_URL_RULE, s);

/** A typed preview address as the setting stores it: trimmed, lowercase, no trailing slash. */
export const normalizePreviewUrl = (s: string): string => s.trim().toLowerCase().replace(/\/+$/, "");

export type PublicLinksField = "publicUrl" | "sharePort" | "via" | "ingressPort" | "previewUrl" | "accountUrl" | "accountPreviewUrl" | "accountToken";

/** The route's boxes in page order (the ones an env pin decides are left out). Only the gateway choice and a routed host have fields. */
export function publicLinksFields(d: PublicLinksDraft, pinned: readonly string[] = [], hasToken = false): (FieldCheck<PublicLinksField> | { message: string | null; at: PublicLinksField })[] {
  if (d.route === "account")
    return [
      { rule: PUBLIC_URL_RULE, value: d.accountUrl, at: "accountUrl" },
      { rule: PREVIEW_URL_RULE, value: d.accountPreviewUrl, at: "accountPreviewUrl" },
      { message: hasToken || d.accountToken.trim() ? null : "Paste the tunnel's token first.", at: "accountToken" },
    ];
  if (d.route === "via") return [{ message: d.viaNodeId ? null : "Pick the gateway.", at: "via" }, { rule: INGRESS_PORT_RULE, value: d.ingressPort, at: "ingressPort" }];
  if (d.route !== "self") return [];
  const open = (env: string, f: FieldCheck<PublicLinksField>) => (pinned.includes(env) ? [] : [f]);
  return [
    ...open("SOVA_SHARE_PUBLIC_URL", { rule: PUBLIC_URL_RULE, value: d.publicUrl, at: "publicUrl" }),
    ...open("SOVA_SHARE_PORT", { rule: SHARE_PORT_RULE, value: d.sharePort, at: "sharePort" }),
    ...open("SOVA_SHARE_PREVIEW_URL", { rule: PREVIEW_URL_RULE, value: d.previewUrl ?? "", at: "previewUrl" }),
  ];
}

/** Why the draft can't be saved (the field's own words) and where, or null. */
export function draftIssue(d: PublicLinksDraft, pinned: readonly string[] = [], hasToken = false): { field: PublicLinksField; text: string } | null {
  const bad = firstIssue(publicLinksFields(d, pinned, hasToken));
  return bad && { field: bad.at!, text: bad.message };
}

/**
 * What a save sends: the route when it changed, and the whole gateway setting when any of its
 * fields did (the server keeps it while the route is not "self", so switching back restores it).
 * The ingress port goes when a routed host changed it. Empty when nothing changed.
 */
export function publicLinksChanges(d: PublicLinksDraft, f: PublicLinksFile, opts: { broken?: boolean } = {}): PublicLinksPatch {
  const out: PublicLinksPatch = {};
  const was = f.route;
  const route: PublicLinksFile["route"] = d.route === "via" ? { via: { nodeId: d.viaNodeId } } : d.route;
  const sameRoute = typeof route === "string" || typeof was === "string" ? route === was : route.via.nodeId === was.via.nodeId;
  // An unreadable setting is replaced by the first save, whatever it picks.
  if (!sameRoute || opts.broken) out.route = route;
  if (d.route === "account") {
    const account: CloudflareAccountSetting = { publicUrl: normalizeUrl(d.accountUrl) };
    const preview = normalizePreviewUrl(d.accountPreviewUrl);
    if (preview) account.previewUrl = preview;
    if (f.account?.publicUrl !== account.publicUrl || (f.account?.previewUrl ?? "") !== (account.previewUrl ?? "") || out.route) out.account = account;
  }
  if (d.route === "self") {
    const gateway: ShareGatewaySetting = {
      publicUrl: normalizeUrl(d.publicUrl),
      front: d.front,
      sharePort: parsePort(d.sharePort) ?? SHARE_PORT_DEFAULT,
      acceptFrom: d.acceptFrom === "all" ? "all" : [...d.acceptFrom],
    };
    const preview = normalizePreviewUrl(d.previewUrl ?? "");
    if (preview) gateway.previewUrl = preview;
    const g = f.gateway;
    if (
      !g ||
      g.publicUrl !== gateway.publicUrl ||
      g.front !== gateway.front ||
      g.sharePort !== gateway.sharePort ||
      !sameAccept(g.acceptFrom, gateway.acceptFrom) ||
      (g.previewUrl ?? "") !== (gateway.previewUrl ?? "")
    )
      out.gateway = gateway;
  }
  if (d.route === "via") {
    const port = parsePort(d.ingressPort) ?? SHARE_PORT_DEFAULT;
    if (port !== (f.ingressPort ?? SHARE_PORT_DEFAULT)) out.ingressPort = port;
  }
  return out;
}

export const samePublicLinks = (d: PublicLinksDraft, f: PublicLinksFile, opts: { broken?: boolean } = {}): boolean =>
  !d.accountToken.trim() && Object.keys(publicLinksChanges(d, f, opts)).length === 0;

/** The env pins the last answer reported; the fields they decide can't be edited. Seeded from the answer the app
    already holds when this module loads, then following each answer (public-links.ts's followers). */
let pins: readonly string[] = publicLinksInfo()?.pinnedByEnv ?? [];
/** The last answer's facts the draft's checks and save depend on. */
let savedBroken = !!publicLinksInfo()?.broken;
let savedHasToken = !!publicLinksInfo()?.account?.hasToken;

const store = createDraftStore<PublicLinksDraft, PublicLinksFile, PublicLinksInfo>({
  tab: "public-links",
  label: "Public links",
  toDraft: publicLinksDraftOf,
  same: (d, f) => samePublicLinks(d, f, { broken: savedBroken }),
  fields: (d) => publicLinksFields(d, pins, savedHasToken),
  write: async (d, f) => {
    // The token first: the Account route is refused without one (§mesh.tunnel/account).
    if (d.accountToken.trim()) savedHasToken = (await putAccountToken(d.accountToken.trim())).hasToken;
    const changes = publicLinksChanges(d, f, { broken: savedBroken });
    const next = Object.keys(changes).length ? await putPublicLinks(changes) : await getPublicLinks();
    notePublicLinksInfo(next);
    return { saved: next.file, result: next };
  },
});

followPublicLinksInfo({
  note(next) {
    pins = next.pinnedByEnv;
    savedBroken = !!next.broken;
    savedHasToken = !!next.account?.hasToken;
  },
  read: (next) => store.refreshSaved(next.file),
  accept: (next) => store.setSaved(next.file),
});
// An answer accepted before this module loaded is the saved side it starts from.
const acceptedBefore = acceptedPublicLinksInfo();
if (acceptedBefore) store.setSaved(acceptedBefore.file);

export const publicLinksDraft = store.draft;
export const publicLinksSaved = store.saved;
export const setPublicLinksDraft = store.setDraft;
export const setPublicLinksSaved = store.setSaved;
export const publicLinksSaving = store.saving;
export const publicLinksSaveError = store.error;
export const publicLinksDirty = store.dirty;
export const resetPublicLinksDraft = store.reset;

// ---- the visitor logging draft (§mesh.public/visitor-log) ---------------------------------------


/** The two switches, staged like the panel's other fields and written by Save Changes. */
const visitorStore = createDraftStore<VisitorLogging, VisitorLogging>({
  tab: "public-links",
  label: "Visitor logging",
  toDraft: (v) => ({ ...v }),
  same: (a, b) => a.logVisitors === b.logVisitors && a.forwardIp === b.forwardIp,
  write: async (d) => {
    const saved = await putVisitorLogging(d);
    return { saved, result: saved };
  },
});

export const visitorLoggingDraft = visitorStore.draft;
export const setVisitorLoggingDraft = visitorStore.setDraft;
export const setVisitorLoggingSaved = visitorStore.setSaved;
export const visitorLoggingSaving = visitorStore.saving;
export const visitorLoggingSaveError = visitorStore.error;
