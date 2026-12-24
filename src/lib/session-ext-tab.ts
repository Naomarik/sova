/**
 * An extension's tab in the session pane (ext-contract-v1.27, §app.extensions/session-tab). For the session the pane
 * shows, Sova asks each running extension whose offers name `session-tab`, `GET /ext/<id>/api/screens/session-tab?
 * session=<id>`; the answer is data, `{label, icon?, route?}`, or `{}` for no tab in this session. The tab's panel is
 * the extension's own page, same origin, with the trust of its page (§app.extensions/trust): components/SessionExtTab.
 *
 * The pane never waits: Sova's own tabs stand from the start, and each extension's joins at the end as it answers. With
 * no extension naming the place: no request, and no tab but Sova's.
 */
import { batch, createEffect, createMemo, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import { offersPlace, screenPath } from "../../shared/extension-offers";
import { askExtension, type ExtFetch, warnOnce } from "./ext-ask";
import { type ExtTabId, extTabId } from "./ext-tab-id";
import { validateTabAnswer } from "./ns-ext-tab";
import { leftSince, openExtensionTab } from "./open-extension-tab";
import { sessionProjectOf } from "./projects";
import { onExtensionReloaded } from "./extension-reloads";
import { onReadAgain, onReadAgainGap } from "./read-again";
import { createSlotPolicy, SLOT_TIMEOUT_MS, type SlotPolicy, type SlotStorage } from "./reply-slot";

export const SESSION_TAB_ANSWER_MAX_BYTES = 16 * 1024;
/** What Sova tells the tab's page each time its frame loads. */
export const SESSION_TAB_CONTEXT = "sova:session-tab-context";
/** The off switch's own key, so hiding this tab never hides what the extension adds anywhere else. */
export const SESSION_TAB_OFF_KEY = "sova.session-tab-place.off";

export interface SessionExtTab {
  id: ExtTabId;
  extension: string;
  /** The extension's title: the tab's name says whose it is. */
  title: string;
  label: string;
  /** A name in Sova's icon set: the answer's, else the extension's own. */
  icon: string;
  /** The extension's own route the frame starts at, without `#/`; null for its home. */
  route: string | null;
  /** The version it was last asked at (versionsShown): its page is that version's. */
  version?: string;
}

/** An answer → the tab it gives, or none; `bad` when it broke the rules, which are New Session's (label, icon, route).
    Only `{}` says "no tab in this session": anything else without a good label is a mistake worth telling. */
export function validateSessionTabAnswer(raw: unknown, ext: Pick<ExtensionInfo, "id" | "title" | "icon">): { tab: SessionExtTab | null; bad: boolean } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { tab: null, bad: true };
  if (Object.keys(raw).length === 0) return { tab: null, bad: false };
  const { label, icon, route } = raw as Record<string, unknown>;
  const { tab } = validateTabAnswer({ tab: { label, icon, route } }, ext);
  if (!tab) return { tab: null, bad: true };
  return { tab: { id: extTabId(ext.id), extension: ext.id, title: ext.title, label: tab.label, icon: tab.icon, route: tab.route }, bad: false };
}

const storage = (): SlotStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The user's switch (Hide in Session Pane on the extension's page) and Sova's mute for the place, shared by the page. */
export const sessionTabPolicy = createSlotPolicy(storage(), SESSION_TAB_OFF_KEY);
onExtensionReloaded(sessionTabPolicy.fresh);
const [policyVersion, setPolicyVersion] = createSignal(0);
sessionTabPolicy.subscribe(() => setPolicyVersion((v) => v + 1));
// The switch pressed in another window of this browser.
if (typeof window !== "undefined") window.addEventListener?.("storage", (e) => (e.key === SESSION_TAB_OFF_KEY || e.key === null) && setPolicyVersion((v) => v + 1));
/** The user hid this extension's tab in the session pane, reactive. */
export const sessionTabOff = (id: string): boolean => (policyVersion(), sessionTabPolicy.isOff(id));
/** Sova muted its session pane tab until the page reloads, reactive. */
export const sessionTabMuted = (id: string): boolean => (policyVersion(), sessionTabPolicy.isMuted(id));

/** The extensions that may have a tab there: on, approved as they stand, with a page Sova serves, naming the place. One
    whose program stopped answering still counts (an open tab stays); it just isn't asked. */
export const sessionTabExtensions = (list: readonly ExtensionInfo[] | undefined): ExtensionInfo[] =>
  (list ?? []).filter((e) => e.page !== false && !e.changed && offersPlace(e.offers, "session-tab"));

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/**
 * Which version of each extension an open pane shows: the approved one (ExtensionInfo.version). In Development mode, where
 * every save is approved by itself, it is the one of the last reload, and each reload is another: what is typed in the tab
 * is lost to a reload, never to a mere save. Turning the mode on, or off with nothing saved since, changes nothing.
 */
export function versionsShown(): (e: Pick<ExtensionInfo, "id" | "version" | "dev">) => string | undefined {
  const held = new Map<string, { rev?: number; approved?: string; shown?: string }>();
  return (e) => {
    const h = held.get(e.id);
    if (!e.dev) {
      held.set(e.id, { approved: e.version, shown: h && h.approved === e.version ? h.shown : e.version });
    } else if (h?.rev === undefined) held.set(e.id, { ...(h ?? { approved: e.version, shown: e.version }), rev: e.dev.rev });
    else if (h.rev !== e.dev.rev) held.set(e.id, { rev: e.dev.rev, approved: e.version, shown: `${e.version ?? ""}+${e.dev.rev}` });
    return held.get(e.id)!.shown;
  };
}
/** An extension that can be asked, and the version of it to show. */
type Askable = Pick<ExtensionInfo, "id" | "version">;
const sameAskable = (a: readonly Askable[], b: readonly Askable[]) => a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.version === b[i]!.version);

/** The extension tabs of one pane. */
export interface SessionExtTabs {
  /** The tabs the strip has now, in the order they came. */
  tabs: Accessor<readonly SessionExtTab[]>;
  /** Whether that extension's tab may still come: its answer is out, or the page doesn't have its extensions yet. */
  pending(id: ExtTabId): boolean;
  /** Asks that extension again; false when it can't be asked. */
  ask(extension: string): boolean;
}

/**
 * The extensions' tabs for the pane's session. Asks each when the pane has its session, when it moves to another, and
 * when an extension comes up (turned on, shown again, approved, answering again), when another version of it was approved
 * though it never read Changed here, or when it asks to be read again; `ask` asks one more time. A miss (a
 * late, failed, oversize or malformed answer) counts against the extension and leaves the tab the pane has; `{}` takes
 * it away, and so does an extension that is gone, off, Changed, hidden or muted. `local` false: a session on another
 * computer, never asked about, since an extension is this computer's.
 */
export function createSessionExtTabs(opts: {
  session: Accessor<string | null>;
  local: Accessor<boolean>;
  extensions: Accessor<readonly ExtensionInfo[] | undefined>;
  fetch?: ExtFetch;
  policy?: SlotPolicy;
  timeoutMs?: number;
  warn?: (message: string) => void;
}): SessionExtTabs {
  const fetch: ExtFetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const policy = opts.policy ?? sessionTabPolicy;
  const warn = opts.warn ?? warnOnce;
  const [version, setVersion] = createSignal(0);
  onCleanup(policy.subscribe(() => setVersion((v) => v + 1)));

  const session = createMemo(() => (opts.local() ? opts.session() : null));
  const shownOf = versionsShown();
  const listed = createMemo(() => sessionTabExtensions(opts.extensions()).map((e): ExtensionInfo => ({ ...e, version: shownOf(e) })));
  const allowed = createMemo(() => {
    version();
    policyVersion();
    return listed().filter((e) => !policy.isOff(e.id) && !policy.isMuted(e.id));
  });
  const allowedIds = createMemo(() => allowed().map((e) => e.id), [], { equals: sameIds });
  const askable = createMemo(() => allowed().filter((e) => e.status === "ok").map((e): Askable => ({ id: e.id, version: e.version })), [], { equals: sameAskable });

  const [held, setHeld] = createSignal<readonly SessionExtTab[]>([]);
  /** The newest question out to each extension. */
  const [out, setOut] = createSignal<ReadonlyMap<string, AbortController>>(new Map());
  const settle = (id: string) => setOut((m) => new Map([...m].filter(([x]) => x !== id)));

  const ask = (id: string): boolean =>
    untrack(() => {
      const at = session();
      const ext = allowed().find((e) => e.id === id);
      if (!at || !ext || !askable().some((e) => e.id === id)) return false;
      const ac = new AbortController();
      out().get(id)?.abort();
      setOut((m) => new Map(m).set(id, ac));
      // Only the newest question of a session still shown counts: one replaced or stopped is dropped without a word.
      const mine = () => out().get(id) === ac;
      const about = { id, title: ext.title, icon: ext.icon };
      const { version } = ext;
      /** The tab the pane has is this version's from now on, whatever its answer was. */
      const kept = () => setHeld((h) => (h.some((t) => t.extension === id && t.version !== version) ? h.map((t) => (t.extension === id ? { ...t, version } : t)) : h));
      const said = askExtension(fetch, `/ext/${encodeURIComponent(id)}${screenPath("session-tab")}?session=${encodeURIComponent(at)}`, {
        timeoutMs: opts.timeoutMs ?? SLOT_TIMEOUT_MS,
        maxBytes: SESSION_TAB_ANSWER_MAX_BYTES,
        signal: ac.signal,
      });
      void said.then(
        (raw) => {
          if (!mine()) return;
          const v = validateSessionTabAnswer(raw, about);
          if (v.bad) warn(`[ext ${id}] session pane tab: its answer broke Sova's rules for it`);
          batch(() => {
            policy.note(id, !v.bad);
            if (v.tab) {
              const tab: SessionExtTab = { ...v.tab, ...(version === undefined ? {} : { version }) };
              setHeld((h) => (h.some((t) => t.id === tab.id) ? h.map((t) => (t.id === tab.id ? tab : t)) : [...h, tab]));
            } else if (!v.bad) setHeld((h) => h.filter((t) => t.extension !== id));
            else kept();
            settle(id);
          });
        },
        (err) => {
          if (!mine()) return;
          warn(`[ext ${id}] session pane tab: ${err instanceof Error ? err.message : String(err)}`);
          batch(() => {
            policy.note(id, false);
            kept();
            settle(id);
          });
        },
      );
      return true;
    });

  const stop = () => {
    for (const ac of untrack(out).values()) ac.abort();
    setOut(new Map());
  };
  let asked: { session: string | null; who: readonly Askable[] } = { session: null, who: [] };
  createEffect(
    on([session, askable], ([at, who]) => {
      if (at !== asked.session) {
        batch(() => {
          stop();
          setHeld([]);
        });
        asked = { session: at, who: [] };
      }
      const before = asked.who;
      asked = { session: at, who };
      for (const e of who) if (!before.some((b) => b.id === e.id && b.version === e.version)) ask(e.id);
    }),
  );
  // One that may no longer add a tab is forgotten, so it comes back only with a new answer, and at the end.
  createEffect(
    on(allowedIds, (ids) => {
      setHeld((h) => (h.every((t) => ids.includes(t.extension)) ? h : h.filter((t) => ids.includes(t.extension))));
      for (const [id, ac] of untrack(out))
        if (!ids.includes(id)) {
          settle(id);
          ac.abort();
        }
    }),
  );
  onCleanup(stop);
  // The extension says its answer changed (§app.extensions/read-again).
  onCleanup(onReadAgain("session-tab", () => untrack(session) ?? undefined, ask));
  // The page was cut off from Sova, so such a request may have been lost: each is asked once.
  onCleanup(onReadAgainGap(() => untrack(askable).forEach((e) => ask(e.id))));

  return {
    tabs: createMemo(() => held().filter((t) => allowedIds().includes(t.extension))),
    pending: (id) => session() !== null && (opts.extensions() === undefined || [...out().keys()].some((x) => extTabId(x) === id)),
    ask,
  };
}

/**
 * Opens an extension's tab in the session pane from a press on a finished branch's Details, wherever that branch shows:
 * at `route`, or where its own answer starts it. Its answer for this session says whether there is a tab at all, asked
 * now, since the pane may never have been open. False: none here (or hidden, off, or no answer in time), and the pane
 * stays as it is. When the user went to another chat meanwhile it stays as it is too, and there is nothing to say:
 * opening it would bring them back.
 */
export async function openTabHere(ext: ExtensionInfo | undefined, route: string, at: { session: string; path: string }, fetch: ExtFetch = (url, init) => globalThis.fetch(url, init), timeoutMs = SLOT_TIMEOUT_MS): Promise<boolean> {
  if (!ext || !sessionTabExtensions([ext]).length || sessionTabOff(ext.id) || sessionTabMuted(ext.id)) return false;
  const left = leftSince();
  try {
    const raw = await askExtension(fetch, `/ext/${encodeURIComponent(ext.id)}${screenPath("session-tab")}?session=${encodeURIComponent(at.session)}`, { timeoutMs, maxBytes: SESSION_TAB_ANSWER_MAX_BYTES });
    const { tab } = validateSessionTabAnswer(raw, ext);
    if (left(at.path)) return true;
    if (!tab) return false;
    openExtensionTab(ext.id, route || tab.route, at.path);
    return true;
  } catch {
    return left(at.path);
  }
}

/** What a press that opened no tab says: that you hid it, and where to show it again, or that there is none here. */
export const noTabWords = (title: string, ext: ExtensionInfo | undefined): string =>
  ext && sessionTabExtensions([ext]).length && sessionTabOff(ext.id) ? `You hid ${title}'s tab in the session pane. To show it again, press Show in Session Pane on ${title}'s page.` : `${title} has no tab in this chat.`;

/** Where the pane's session works, as the tab's page is told it: null for what isn't known, or isn't. */
export interface SessionTabPlace {
  folder: string | null;
  /** The root of the registered project the folder is in. */
  project: string | null;
}

/**
 * The session's folder and its project's root, from its row in the list (which may arrive late) and this computer's
 * projects. Never waits for either: what isn't known yet is null, and the value changes once it is. The projects are
 * read when the row is there, and again when its folder or project becomes another one.
 */
export function createSessionTabPlace(row: Accessor<Pick<SessionSummary, "cwd" | "project"> | undefined>, loadProjects: () => Promise<readonly { id: string; name: string; root: string }[]>): Accessor<SessionTabPlace> {
  const [projects, setProjects] = createSignal<readonly { id: string; name: string; root: string }[]>([]);
  const folder = createMemo(() => row()?.cwd ?? null);
  const projectId = createMemo(() => row()?.project?.projectId ?? null);
  let reads = 0;
  createEffect(
    on([folder, projectId], ([at]) => {
      if (at === null) return;
      const mine = ++reads;
      // Unreadable: no more is known than before.
      loadProjects().then((list) => mine === reads && setProjects(list), () => {});
    }),
  );
  onCleanup(() => void reads++);
  return createMemo(
    (): SessionTabPlace => {
      const r = row();
      const project = r ? sessionProjectOf(r, r.cwd, projects()) : null;
      return { folder: folder(), project: project ? (projects().find((p) => p.id === project.id)?.root ?? null) : null };
    },
    undefined,
    { equals: (a, b) => a.folder === b.folder && a.project === b.project },
  );
}
