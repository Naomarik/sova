import { createMemo, createSignal } from "solid-js";
import {
  FRONT_LABELS,
  type PublicLinksInfo,
  type PublicLinksPatch,
  type ShareFront,
  type PublicLinksCandidate,
  type CloudflaredInfo,
  type SetupChatOption,
  type ShareState,
  type VerifyResult,
  type VisitorLogging,
} from "../../shared/public-links";
import type { SessionSummary } from "../../shared/protocol";

/**
 * Settings → Public links (§mesh.public/setting): the API client, what the app knows of the setting now, and the
 * words the panel and the Mesh card show for its state. The unsaved edits live in public-links-draft.ts, which only
 * the screen and its forms import, so the app's first load never carries the Settings draft registry. Main listener
 * only, so these never go through a peer: plain fetches, not api.ts's peer-routed `request`.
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

export const getPublicLinks = () => call<PublicLinksInfo>("/api/public-links");
export const putPublicLinks = (patch: PublicLinksPatch) =>
  call<PublicLinksInfo>("/api/public-links", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
export const verifyPublicLinks = () => call<VerifyResult>("/api/public-links/verify", { method: "POST" });

const post = <T>(url: string, body: unknown = {}, method = "POST") =>
  call<T>(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** A new Account or own-server address saved while the current route works: not in use until it
    passes Verify. Absent on an older server. */
export const candidateOf = (i: PublicLinksInfo | null | undefined): PublicLinksCandidate | null => i?.candidate ?? null;
/** Cancel: the saved candidate goes; the current route never changed. */
export const cancelCandidate = () => call<PublicLinksInfo>("/api/public-links/candidate", { method: "DELETE" });

/** Turn On (q11): the operator's one click before the first public Free tunnel. Page-only on the server. */
export const turnOnPublicLinks = () => post<PublicLinksInfo>("/api/public-links/turn-on");
/** Try Again on a stopped or failed share tunnel. */
export const startShareTunnel = () => post<PublicLinksInfo>("/api/public-links/tunnel/start");
/** Download cloudflared once, checksum-verified (page-only); answers when it is in place. */
export const downloadCloudflared = () => post<{ ok: true; cloudflared: CloudflaredInfo }>("/api/public-links/cloudflared/download");
/** Cloudflare Account's connector token: stored 0600, never echoed back. */
export const putAccountToken = (token: string) => post<{ hasToken: boolean }>("/api/public-links/account-token", { token }, "PUT");
export const deleteAccountToken = () => call<{ hasToken: boolean }>("/api/public-links/account-token", { method: "DELETE" });
/** Set Up With a Chat: a new chat seeded with the option's setup steps; it never saves a setting. */
export const startSetupChat = (option: SetupChatOption) => post<SessionSummary>("/api/public-links/setup-chat", { option });
/** A link's full URL just left Sova by a Copy click (route quick only): for the broken-links notice. */
export const noteHandedOut = (urls: string[]) =>
  post<{ ok: true }>("/api/public-links/handed-out", { links: urls.map((url) => ({ url })) }).catch(() => null);

// ---- what the app knows now ---------------------------------------------------------------------

const [info, setInfo] = createSignal<PublicLinksInfo | null>(null);
/** The last GET or PUT answer, for the Mesh card's chip; null until one (or on a server without the route). */
export const publicLinksInfo = info;

/** What follows each answer besides the chip: the Settings draft (public-links-draft.ts), once loaded. `note` runs
    before the answer is set, as every answer arrives; `read` after a read of the setting, for a draft that is open;
    `accept` when an answer is taken as the saved setting (acceptPublicLinksInfo). */
export interface PublicLinksFollower {
  note(next: PublicLinksInfo): void;
  read(next: PublicLinksInfo): void;
  accept(next: PublicLinksInfo): void;
}
const followers = new Set<PublicLinksFollower>();
export function followPublicLinksInfo(f: PublicLinksFollower): () => void {
  followers.add(f);
  return () => followers.delete(f);
}

/** An answer arrived (a GET, or a save's PUT): its followers first, then the chip. */
export function notePublicLinksInfo(next: PublicLinksInfo): void {
  for (const f of followers) f.note(next);
  setInfo(next);
}

/** The last answer taken as the saved setting, for a draft that loads after it (it starts from this). */
let accepted: PublicLinksInfo | null = null;
export const acceptedPublicLinksInfo = (): PublicLinksInfo | null => accepted;

/** A GET answer arrived: the draft store and the card's chip follow it. */
export function acceptPublicLinksInfo(next: PublicLinksInfo): void {
  notePublicLinksInfo(next);
  accepted = next;
  for (const f of followers) f.accept(next);
}

/** Read the setting into `publicLinksInfo` (and the Settings draft's saved side). A server without
    the route (older, or M1 not landed) reads as nothing. Read at the app's start, after a feed gap,
    and on the page event `public_links_changed`: never on a timer. */
export async function loadPublicLinks(): Promise<PublicLinksInfo | null> {
  try {
    const next = await getPublicLinks();
    notePublicLinksInfo(next);
    // An open Settings panel follows it; a closed one has no draft to keep.
    for (const f of followers) f.read(next);
    return next;
  } catch {
    return null;
  }
}

/** Sharing is off on this computer (§mesh.public/sharing-off): every Share button and the home page's
    Shares card are hidden. Only this computer's own: a peer's session keeps its own setting. */
const sharingOffNow = createMemo(() => !!info()?.sharingOff);
export const sharingOffHere = (host?: string | null): boolean => !host && sharingOffNow();

/** Route Free: a Copy click is a link leaving Sova, which the broken-links notice judges by
    (§mesh.public/broken-links). Anything else: nothing to report. */
export function copiedLink(url: string | null | undefined, host?: string | null): void {
  if (!url || host || info()?.file.route !== "quick") return;
  void noteHandedOut([url]);
}

// ---- visitor logging (§mesh.public/visitor-log) -------------------------------------------------

export const getVisitorLogging = () => call<VisitorLogging>("/api/visitor-logging");
export const putVisitorLogging = (v: VisitorLogging) =>
  call<VisitorLogging>("/api/visitor-logging", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(v) });

// ---- words ----------------------------------------------------------------------------------------

/** The state chip (§design.copy-deck/public-links): a word and its tone. A share port that won't
    open wins over every state (§mesh.public/listener-failure). */
export function stateChip(s: ShareState, flags: { broken?: boolean } = {}): { word: string; tone?: "success" | "warn" | "error" | "info" } {
  if (s.listener) return { word: "Not listening", tone: "error" };
  if (flags.broken || s.warningCode === "broken") return { word: "Can't read setting", tone: "error" };
  // Free's own words (§mesh.public/panel), from the warning the share state carries.
  switch (s.warningCode) {
    case "quick-starting":
      return { word: "Starting", tone: "info" };
    case "quick-turn-on":
      return { word: "Not turned on", tone: "warn" };
    case "quick-setup":
      return { word: "Needs cloudflared", tone: "warn" };
    case "tunnel-down":
      return { word: "Tunnel down", tone: "error" };
  }
  switch (s.state) {
    case "off":
      return { word: "Off" };
    case "configured":
      return { word: "Not verified", tone: "warn" };
    case "verified":
      return { word: "Verified", tone: "success" };
    case "unreachable":
      return { word: "Unreachable", tone: "error" };
  }
}

/** Where the effective address comes from, as the Address row says it. */
export function sourceLabel(s: ShareState, pinned: readonly string[]): string {
  switch (s.source) {
    case "env":
      return `Set by environment (${pinned.find((v) => v === "SOVA_SHARE_PUBLIC_URL") ?? pinned[0] ?? "SOVA_SHARE_PUBLIC_URL"})`;
    case "setting":
      return "From this setting";
    case "gateway":
      return `From ${s.via ?? "the gateway"}`;
    case "bound":
      return "Bound address";
    case "quick":
      return "Cloudflare Free tunnel";
    case "account":
      return "Cloudflare Account";
  }
}

/** The Mesh card's chip, or null when this host has no public links. */
export function meshChipText(i: PublicLinksInfo | null): string | null {
  if (!i) return null;
  const r = i.file.route;
  if (r === "self") return "Public links: gateway";
  if (typeof r === "object") return `Public links: through ${i.share.via ?? r.via.nodeId}`;
  if (r === "quick" || r === "account") return "Public links: Cloudflare";
  return null;
}

export const FRONTS = Object.keys(FRONT_LABELS) as ShareFront[];

/** The env variable pinning a field, when one does. */
export const PIN_OF = { publicUrl: "SOVA_SHARE_PUBLIC_URL", sharePort: "SOVA_SHARE_PORT", previewUrl: "SOVA_SHARE_PREVIEW_URL" } as const;

/** Your own web server's two fronts (§mesh.public/panel); Funnel and You run it are their own options. */
export const WEB_SERVER_FRONTS: readonly ShareFront[] = ["vhost", "caddy"];

/** The via gateway is behind this host's share protocol (§mesh.public/panel): it answered its info
    and stated no share-protocol number, or a lower one. Absent `gatewayProtocol`: not routed, or not
    asked yet: nothing to say. */
export function gatewayBehind(i: Pick<PublicLinksInfo, "gatewayProtocol"> | null | undefined): boolean {
  const g = i?.gatewayProtocol;
  return !!g && (g.theirs === null || g.theirs < g.ours);
}

/** The "Gateway behind" banner's words (§design.copy-deck/public-links). */
export const gatewayBehindText = (gateway: string): { title: string; body: string } => ({
  title: `${gateway} runs an older version of public links.`,
  body: `Some pages of this host's links may not open until ${gateway} is updated.`,
});

/** The banner's Resync for the gateway's peer, as the host menu offers it (§mesh.peers/resync):
    null when the host menu has no word about that peer (no resync answer, or the peer isn't in
    it); `reason` set when it can't resync it now (the host menu's reason, else what it says under
    the host). */
export function gatewayResync(view: { line: string | null; button: { reason?: string } | null } | null): { reason?: string } | null {
  if (!view) return null;
  if (view.button) return view.button;
  return view.line ? { reason: view.line } : null;
}
