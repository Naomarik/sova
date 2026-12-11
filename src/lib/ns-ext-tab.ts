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
import { readCappedJson, SLOT_TIMEOUT_MS } from "./reply-slot";
import { parseStartSession, START_SESSION, type StartRefusal, type StartRequest } from "./start-session";

export const NS_TAB_LABEL_MAX = 24;
export const NS_TAB_ANSWER_MAX_BYTES = 16 * 1024;
/** The frame's height before it says, and the least it may ask. */
export const NS_FRAME_HEIGHT_START = 240;
export const NS_FRAME_HEIGHT_MIN = 120;

/** Plain text only, the card line's alphabet and the ellipsis a busy button reads ("Starting…"): never `<`,
    `>`, quotes, `&`, backticks or controls. */
const PLAIN = /^[\p{L}\p{N} .,:;!?()/+#%_…-]+$/u;
const ICON_RE = /^[a-z0-9-]{1,32}$/;
const PEER_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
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
  /** A name in Sova's icon set (`/icons/<icon>.svg`). */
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
  const own = ext.icon && ICON_RE.test(ext.icon) ? ext.icon : "sliders";
  return {
    tab: { id: extTabId(ext.id), extension: ext.id, label, icon: (icon as string | undefined) ?? own, host: (host as string | null | undefined) ?? null, route: (route as string | null | undefined) || null },
    bad: false,
  };
}

/** The extensions New Session asks: running, with a page Sova serves, whose offers name the place. */
export const newSessionTabExtensions = (list: readonly ExtensionInfo[] | undefined): ExtensionInfo[] =>
  (list ?? []).filter((e) => e.status === "ok" && e.page !== false && !e.changed && offersPlace(e.offers, "new-session"));

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Asks each extension once, all at the same time, each bounded by the slot time limit; answers in the
 * list's (manifest) order, at most one tab each. A bad, late or failed answer is no tab, warned once.
 */
export async function askNewSessionTabs(
  list: readonly ExtensionInfo[] | undefined,
  opts: { fetch?: Fetch; timeoutMs?: number; warn?: (msg: string) => void } = {},
): Promise<NsExtTab[]> {
  const fetch: Fetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const timeoutMs = opts.timeoutMs ?? SLOT_TIMEOUT_MS;
  const warn = opts.warn ?? warnOnce;
  const asked = newSessionTabExtensions(list).map(async (ext) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    // The time limit holds even for an answer that never heeds the abort.
    const late = new Promise<never>((_, fail) => ac.signal.addEventListener("abort", () => fail(new Error(`no answer in ${timeoutMs / 1000} s`)), { once: true }));
    try {
      const raw = await Promise.race([
        fetch(`/ext/${encodeURIComponent(ext.id)}${screenPath("new-session")}`, { signal: ac.signal, headers: { accept: "application/json" }, credentials: "same-origin" }).then((res) =>
          readCappedJson(res, NS_TAB_ANSWER_MAX_BYTES),
        ),
        late,
      ]);
      const v = validateTabAnswer(raw, ext);
      if (v.bad) warn(`[ext ${ext.id}] New Session tab: its answer broke Sova's rules for it`);
      return v.tab;
    } catch (err) {
      warn(`[ext ${ext.id}] New Session tab: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
  return (await Promise.all(asked)).filter((t): t is NsExtTab => !!t);
}

const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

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

export type TabMessage = { kind: "size"; height: number } | { kind: "primary"; state: PrimaryState } | { kind: "start"; request: StartRequest };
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
    default:
      return null;
  }
}

/** The height a frame gets for what it asked: never under the least, never over the room it has. */
export const clampFrameHeight = (asked: number, room: number): number => Math.round(Math.max(NS_FRAME_HEIGHT_MIN, Math.min(asked, Math.max(NS_FRAME_HEIGHT_MIN, room))));
