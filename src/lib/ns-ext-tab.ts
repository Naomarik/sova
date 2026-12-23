/**
 * An extension's tab in New Session (ext-contract-v1.23, §app.extensions/new-session-tab,
 * §app.new-session-dialog/extension-tab). The place asks only the running extensions whose offers name
 * `new-session`, once per opening of the dialog: `GET /ext/<id>/api/screens/new-session`. The answer is
 * data: a label, an icon, the host the tab works on and the extension's own route to draw. The tab's
 * panel is the extension's own page, same origin, with the trust of its page (§app.extensions/trust);
 * it talks to the dialog by postMessage, checked here.
 */
import type { ExtensionInfo } from "../../shared/protocol";
import { offersPlace, screenPath } from "../../shared/extension-offers";
import { PEER_ID_RE } from "../../shared/mesh-id";
import { createSignal } from "solid-js";
import { onExtensionReloaded } from "./extension-reloads";
import { createSlotPolicy, readCappedJson, SLOT_TIMEOUT_MS, type SlotPolicy, type SlotStorage } from "./reply-slot";
import { isIconName } from "./icon-names";
import { parseStartAck, parseStartSession, START_SESSION, START_SESSION_ACK, type StartRefusal, type StartRequest } from "./start-session";

export const NS_TAB_LABEL_MAX = 24;
export const NS_TAB_ANSWER_MAX_BYTES = 16 * 1024;
/** The frame's height before it says, and the least it may ask. */
export const NS_FRAME_HEIGHT_START = 240;
export const NS_FRAME_HEIGHT_MIN = 120;

/** Plain text only, the card line's alphabet and the ellipsis a busy button reads ("Starting…"): never `<`,
    `>`, quotes, `&`, backticks or controls. */
const PLAIN = /^[\p{L}\p{N} .,:;!?()/+#%_…-]+$/u;
const ICON_RE = /^[a-z0-9-]{1,32}$/;
/** An extension's own route, after its `#/` (the page's alphabet, src/lib/ext-route.ts). */
const ROUTE_RE = /^[A-Za-z0-9._~:%/-]*$/;

/** A tab id in the dialog's strip: `ext:<extension id>`. */
export type ExtTabId = `ext:${string}`;
export const extTabId = (extension: string): ExtTabId => `ext:${extension}`;
export const isExtTabId = (where: string): where is ExtTabId => where.startsWith("ext:");

export interface NsExtTab {
  id: ExtTabId;
  extension: string;
  label: string;
  /** A name in Sova's icon set (`/icons/<icon>.svg`); one Sova doesn't have gives the extension's own icon. */
  icon: string;
  /** The linked computer the tab works on, or null: whatever Host is chosen. */
  host: string | null;
  /** The extension's own route drawn in the panel, without `#/`; null for its home. */
  route: string | null;
}

/** A plain label of 1 to NS_TAB_LABEL_MAX characters, trimmed. */
export const plainLabel = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= NS_TAB_LABEL_MAX && v.trim() === v && PLAIN.test(v);

/** An answer → the tab it gives, or none; `bad` when the answer broke the rules (warned once). */
export function validateTabAnswer(raw: unknown, ext: Pick<ExtensionInfo, "id" | "icon">): { tab: NsExtTab | null; bad: boolean } {
  const no = { tab: null, bad: true };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return no;
  const t = (raw as Record<string, unknown>).tab;
  if (t === undefined || t === null) return { tab: null, bad: false };
  if (typeof t !== "object" || Array.isArray(t)) return no;
  const { label, icon, host, route } = t as Record<string, unknown>;
  if (!plainLabel(label)) return no;
  if (icon !== undefined && !(typeof icon === "string" && ICON_RE.test(icon))) return no;
  if (host !== undefined && host !== null && !(typeof host === "string" && PEER_ID_RE.test(host))) return no;
  if (route !== undefined && route !== null && !(typeof route === "string" && ROUTE_RE.test(route))) return no;
  const own = ext.icon && isIconName(ext.icon) ? ext.icon : "sliders";
  return {
    tab: { id: extTabId(ext.id), extension: ext.id, label, icon: typeof icon === "string" && isIconName(icon) ? icon : own, host: (host as string | null | undefined) ?? null, route: (route as string | null | undefined) || null },
    bad: false,
  };
}

/** The extensions New Session asks: running, with a page Sova serves, whose offers name the place. */
export const newSessionTabExtensions = (list: readonly ExtensionInfo[] | undefined): ExtensionInfo[] =>
  (list ?? []).filter((e) => e.status === "ok" && e.page !== false && !e.changed && offersPlace(e.offers, "new-session"));

/** The off switch's own key, so hiding a tab never hides what the extension adds anywhere else. */
export const NS_TAB_OFF_KEY = "sova.ns-tab-place.off";

const storage = (): SlotStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The user's switch (Hide in New Session on the extension's page) and Sova's mute for the place, shared by the page:
    an off or muted extension isn't asked; MUTE_AFTER bad, failed or late answers in a row mute it until the page reloads. */
export const nsTabPolicy = createSlotPolicy(storage(), NS_TAB_OFF_KEY);
onExtensionReloaded(nsTabPolicy.fresh);
const [nsTabPolicyVersion, setNsTabPolicyVersion] = createSignal(0);
nsTabPolicy.subscribe(() => setNsTabPolicyVersion((v) => v + 1));
/** The user turned this extension's New Session tab off, reactive. */
export const nsTabOff = (id: string): boolean => (nsTabPolicyVersion(), nsTabPolicy.isOff(id));
/** Sova muted its New Session tab until the page reloads, reactive. */
export const nsTabMuted = (id: string): boolean => (nsTabPolicyVersion(), nsTabPolicy.isMuted(id));

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Asks each extension once, all at the same time, each bounded by the slot time limit; at most one tab each. `onTab`
 * gets each tab as its answer arrives, so one slow extension never holds the others back; the result lists them in
 * that same order. A bad, late or failed answer is no tab, warned once and counted against the extension (`policy`);
 * one the person turned off, or Sova muted, isn't asked. Once `signal` aborts, every ask stops and nothing more is told.
 */
export async function askNewSessionTabs(
  list: readonly ExtensionInfo[] | undefined,
  opts: { fetch?: Fetch; timeoutMs?: number; warn?: (msg: string) => void; policy?: SlotPolicy; onTab?: (tab: NsExtTab) => void; signal?: AbortSignal } = {},
): Promise<NsExtTab[]> {
  const fetch: Fetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const timeoutMs = opts.timeoutMs ?? SLOT_TIMEOUT_MS;
  const warn = opts.warn ?? warnOnce;
  const policy = opts.policy ?? nsTabPolicy;
  const stopped = () => opts.signal?.aborted === true;
  const got: NsExtTab[] = [];
  const asked = newSessionTabExtensions(list).filter((ext) => !policy.isOff(ext.id) && !policy.isMuted(ext.id)).map(async (ext) => {
    if (stopped()) return;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    const stop = () => ac.abort();
    opts.signal?.addEventListener("abort", stop, { once: true });
    // The time limit holds even for an answer that never heeds the abort.
    const late = new Promise<never>((_, fail) => ac.signal.addEventListener("abort", () => fail(new Error(`no answer in ${timeoutMs / 1000} s`)), { once: true }));
    try {
      const raw = await Promise.race([
        fetch(`/ext/${encodeURIComponent(ext.id)}${screenPath("new-session")}`, { signal: ac.signal, headers: { accept: "application/json" }, credentials: "same-origin" }).then((res) =>
          readCappedJson(res, NS_TAB_ANSWER_MAX_BYTES),
        ),
        late,
      ]);
      if (stopped()) return;
      const v = validateTabAnswer(raw, ext);
      policy.note(ext.id, !v.bad);
      if (v.bad) warn(`[ext ${ext.id}] New Session tab: its answer broke Sova's rules for it`);
      if (!v.tab) return;
      got.push(v.tab);
      opts.onTab?.(v.tab);
    } catch (err) {
      if (stopped()) return;
      policy.note(ext.id, false);
      warn(`[ext ${ext.id}] New Session tab: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", stop);
    }
  });
  await Promise.all(asked);
  return got;
}

const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/**
 * The Host a tab holds the dialog at while it is shown: undefined when it names no host (the Host stays free), null
 * when it names this computer's own id, else the linked computer's id.
 */
export const tabHolds = (tab: Pick<NsExtTab, "host">, selfId: string | null): string | null | undefined =>
  tab.host === null ? undefined : tab.host === selfId ? null : tab.host;

/**
 * Why a tab can't be chosen now, or null. A tab that names no host works anywhere; one that names a
 * host needs that host linked and able to take a session (`unavailable`: the Host option's reason).
 */
export function extTabBlocked<P extends { id: string }>(tab: Pick<NsExtTab, "host">, peers: readonly P[], unavailable: (p: P) => string | null, selfId: string | null = null): string | null {
  if (tab.host === null || tab.host === selfId) return null;
  const p = peers.find((x) => x.id === tab.host);
  return p ? unavailable(p) : `${tab.host} isn't linked to this computer.`;
}

/** Where a tab's start goes when it names no host: the tab's own host when it names one (shown or not, whatever
    Host the dialog shows meanwhile), else the dialog's Host. */
export const startFallbackHost = (tab: Pick<NsExtTab, "host"> | undefined, dialogHost: string | null): string | null => tab?.host ?? dialogHost;

/** The sentence the Host hint adds while a tab holds the Host. */
export const holdsHostHint = (tab: string, host: string): string => `${tab} works on ${host}.`;

// ---- messages ---------------------------------------------------------------------------------------

export const NS_SIZE = "sova:size";
export const NS_PRIMARY = "sova:primary";
export const NS_PRIMARY_PRESSED = "sova:primary-pressed";
export const NS_CONTEXT = "sova:new-session-context";

export interface PrimaryState {
  /** null: Sova's own "Create Session". */
  label: string | null;
  enabled: boolean;
  busy: boolean;
}
/** Before the tab says anything, its button can't be pressed. */
export const PRIMARY_START: PrimaryState = { label: null, enabled: false, busy: false };

export type TabMessage =
  | { kind: "size"; height: number }
  | { kind: "primary"; state: PrimaryState }
  | { kind: "start"; request: StartRequest }
  | { kind: "ack"; id: string | undefined };
/** A known message with bad fields: warned once; a start's (`start: true`) also gets its answer. */
export type TabRefusal = { error: string } | StartRefusal;

/**
 * A `message` event → what one tab's frame asks, or null (not from one of the tabs' frames, another
 * origin, a type this place doesn't know: ignored without a word), or `{error}` for a known type with
 * bad fields (a bug in the extension, warned once). `frames` maps each mounted tab's window to its id.
 */
export function parseTabMessage(
  event: { origin: string; source: unknown; data: unknown },
  expected: { origin: string; frames: ReadonlyMap<unknown, ExtTabId> },
): { tab: ExtTabId; message: TabMessage | TabRefusal } | null {
  if (event.origin !== expected.origin || !event.source) return null;
  const tab = expected.frames.get(event.source);
  if (!tab) return null;
  const data = event.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  switch (data.type) {
    case NS_SIZE: {
      const h = data.height;
      return { tab, message: typeof h === "number" && Number.isFinite(h) && h >= 0 ? { kind: "size", height: h } : { error: `${NS_SIZE}: height must be a number of px` } };
    }
    case NS_PRIMARY: {
      const { label, enabled, busy } = data;
      if (label !== undefined && label !== null && !plainLabel(label)) return { tab, message: { error: `${NS_PRIMARY}: label must be plain text of 1-${NS_TAB_LABEL_MAX} characters` } };
      if ((enabled !== undefined && typeof enabled !== "boolean") || (busy !== undefined && typeof busy !== "boolean")) return { tab, message: { error: `${NS_PRIMARY}: enabled and busy are true or false` } };
      return { tab, message: { kind: "primary", state: { label: (label as string | null | undefined) ?? null, enabled: enabled === true, busy: busy === true } } };
    }
    case START_SESSION: {
      const r = parseStartSession(data);
      return { tab, message: "error" in r ? r : { kind: "start", request: r } };
    }
    case START_SESSION_ACK: {
      const a = parseStartAck(data);
      return { tab, message: a ? { kind: "ack", id: a.id } : { error: `${START_SESSION_ACK}: id must be the request's id` } };
    }
    default:
      return null;
  }
}

/** The height a frame gets for what it asked: never under the least, never over the room it has. */
export const clampFrameHeight = (asked: number, room: number): number => Math.round(Math.max(NS_FRAME_HEIGHT_MIN, Math.min(asked, Math.max(NS_FRAME_HEIGHT_MIN, room))));
