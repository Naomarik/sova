import { createEffect, createMemo, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import { EXTENSION_CONTRACT } from "../../shared/extension-contract";
import { ApiError, connectTarget, createScratchSession, createSession, fetchTargets, getSessionSummaryById, listCwds, listProjects, sessionsDir, startProjectCoding } from "../lib/api";
import { tildePath } from "../lib/format";
import { hiddenFolder, setShowHiddenFolders, showHiddenFolders } from "../lib/hidden-folders";
import {
  folderProjectHint,
  folderStart,
  folderStartedToast,
  hiddenRecentNote,
  hostByHand,
  hostChoices,
  hostForTab,
  type HostHold,
  type NewSessionWhere,
  projectAt,
  projectChoices,
  recentFolders,
  recentRemoteFolders,
  startInProject,
  tabsForHost,
  whereForHost,
} from "../lib/new-session";
import { localOnly, remoteLabel, type RemotePlace, remoteRecents, splitRemoteCwd, type TargetInfo, targetDown } from "../lib/remote-session";
import { home, toast } from "../lib/ui-state";
import { meshOn, meshPeers, meshState, noteHost, peerReading, peerUnavailable, selfLabel } from "../lib/mesh";
import { hostTone } from "../lib/mesh-details";
import { formatChord, SUBMIT_CHORD, submitsDialog } from "../lib/key-bindings";
import { keyPlatform } from "../lib/type-anywhere";
import { FolderPicker } from "./FolderPicker";
import { Banner, Chip, Icon, type IconName, trapFocus } from "./ui";
import {
  askNewSessionTabs,
  clampFrameHeight,
  type ExtTabId,
  extTabBlocked,
  extTabId,
  holdsHostHint,
  isExtTabId,
  NS_CONTEXT,
  NS_FRAME_HEIGHT_START,
  NS_PRIMARY_PRESSED,
  type NsExtTab,
  parseTabMessage,
  PRIMARY_START,
  type PrimaryState,
  startFallbackHost,
  tabHolds,
} from "../lib/ns-ext-tab";
import { BUSY_RESULT, type StartRequest, startResultMessage, waitForStartAck } from "../lib/start-session";
import { START_BUSY_WORDS, sovaStart, startBusy, startLock } from "../lib/start-session-sova";
import { extFrameSrc } from "../lib/ext-route";
import "../extensions.css";

/** The most of the window's height an extension's tab may take (§app.new-session-dialog/extension-tab). */
const EXT_FRAME_ROOM = 0.6;

const warned = new Set<string>();
/** An extension that keeps posting the same bad message warns once, not per message. */
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** The targets list is a cached read on the server; past this it's broken, not slow. */
const TARGETS_TIMEOUT_MS = 10_000;
/** A probe still running when /api/targets answers reads "unknown" and finishes in the background:
    ask again this often, at most this many times, so "Not checked" settles into Reachable/Offline. */
const PROBE_RECHECK_MS = 6_000;
const PROBE_RECHECKS = 3;

type Where = NewSessionWhere;

const targetName = (t: TargetInfo) => t.label || t.name;

/** The status chip of a target row: the server's last probe, in words. */
function TargetStatus(props: { target: TargetInfo; checking: boolean }) {
  return (
    <Show
      when={props.target.status === "ok"}
      fallback={
        <Show when={targetDown(props.target)} fallback={props.checking ? <Chip title="The server is still reaching it">Checking…</Chip> : <Chip title="Not checked yet">Not checked</Chip>}>
          <Chip tone="error" title={props.target.error}>
            Offline
          </Chip>
        </Show>
      }
    >
      <Chip tone="success">Reachable</Chip>
    </Show>
  );
}

/**
 * Asks for a folder, creates an empty webapp-owned session, and hands it back.
 * The folder is chosen, never typed: the Folder field opens the folder picker in place. The Remote
 * tab does the same on a configured target, and can start the agent that connects a new one.
 */
export function NewSessionDialog(props: {
  prefill: string;
  /** Folders already used by sessions; the suggestions if /api/cwds is unavailable. */
  knownCwds: string[];
  onCreated(s: SessionSummary): void;
  onCancel(): void;
  /** The page's extension list: each that offers a New Session tab is asked once, when it first is known. */
  extensions?: () => ExtensionInfo[] | undefined;
  /** Open on this extension's own tab, when it offers one this time (§app.extensions/new-session-tab). */
  initialExtension?: string | null;
}) {
  const prefillRemote = splitRemoteCwd(props.prefill);
  /** Where the agent runs and the conversation is stored: null is the host serving this page. Only
      offered while a peer is configured; with none, the dialog is exactly what it always was. */
  const [host, setHost] = createSignal<string | null>(null);
  // The source is an object because a null source means "don't fetch", and null is this host.
  const [cwds] = createResource(
    () => ({ h: host() }),
    ({ h }) => listCwds(h).catch(() => (h ? [] : props.knownCwds)),
  );
  /** A peer Host's own home folder, so its folders read `~/…` too: kept with the Host it came from,
      so one Host's answer never shows for another. A plain signal, not a resource: nothing suspends. */
  const [peerHome, setPeerHome] = createSignal<{ host: string; home: string | null } | null>(null);
  createEffect(() => {
    const h = host();
    if (!h || peerHome()?.host === h) return;
    void sessionsDir(h).then(
      (d) => host() === h && setPeerHome({ host: h, home: d.home || null }),
      () => {}, // unknown: full paths, and the next pick of this Host asks again
    );
  });
  /** The home folder this Host's local folders are shown against: a peer's own, null while unknown, never ours. */
  const shownHome = (): string | null => {
    const h = host();
    if (!h) return home();
    const p = peerHome();
    return p?.host === h ? p.home : null;
  };
  const [where, setWhere] = createSignal<Where>(prefillRemote ? "remote" : "local");
  const [cwd, setCwd] = createSignal(prefillRemote ? "" : props.prefill);
  const [place, setPlace] = createSignal<{ target: string | null; remoteCwd: string }>(
    prefillRemote ?? { target: null, remoteCwd: "" },
  );
  const [picking, setPicking] = createSignal(false);
  /** Each Host's own folder and target (lib/new-session hostChoices). */
  const choicesByHost = hostChoices(() => ({ cwd: "", place: { target: null as string | null, remoteCwd: "" } }));
  /** The Host an extension's tab took the place of, to give back when a built-in tab is chosen (lib/new-session hostForTab). */
  let hostHold: HostHold = null;
  const [fieldError, setFieldError] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  const [connecting, setConnecting] = createSignal(false);
  /** Create Scratch Session in flight, and why it failed (the server's words). */
  const [scratching, setScratching] = createSignal(false);
  const [scratchError, setScratchError] = createSignal<string | null>(null);
  const [connectError, setConnectError] = createSignal<string | null>(null);
  /** The Folder field of the tab that's shown (the Remote one exists once a target is chosen). */
  let field: HTMLButtonElement | undefined;
  let projectListEl: HTMLUListElement | undefined;
  let form!: HTMLFormElement;
  /** Each tab's button, by tab id: the strip changes as the Host and the extensions' answers change. */
  const tabEls = new Map<Where, HTMLButtonElement>();
  /** Stops what this opening still waits for (the extensions' answers, a frame's ack) once the dialog closes. */
  const closed = new AbortController();
  onCleanup(() => closed.abort());
  /** The person pressed a key or the pointer in the dialog: a late extension tab no longer takes them to it. */
  let touched = false;

  /** This computer's own mesh id, which a tab may name. */
  const selfId = () => meshState()?.self.id ?? null;
  // Extensions' own tabs (§app.new-session-dialog/extension-tab): asked once per opening, after Sova's own. Each comes
  // as it answers and goes after the tabs already shown, so nothing moves under the pointer.
  const [extTabs, setExtTabs] = createSignal<NsExtTab[]>([]);
  let extAsked = false;
  createEffect(() => {
    const list = props.extensions?.();
    if (!list || extAsked) return;
    extAsked = true;
    void askNewSessionTabs(list, {
      signal: closed.signal,
      onTab: (t) => {
        setExtTabs([...extTabs(), t]);
        const want = props.initialExtension;
        if (!want || t.id !== extTabId(want) || touched || busyHere() || startBusy()) return;
        switchTo(t.id);
        // Its panel took the place of the one focus was in.
        if (where() === t.id) tabEls.get(t.id)?.focus();
      },
    });
  });
  /** The extension tab shown, or null. */
  const extTab = (w: Where = where()): NsExtTab | null => (isExtTabId(w) ? (extTabs().find((t) => t.id === w) ?? null) : null);
  /** Why an extension's tab can't be chosen now, or null. */
  const extBlocked = (t: NsExtTab) => extTabBlocked(t, meshPeers(), peerUnavailable, selfId());
  /** The shown tab when it holds the Host (it names a host, this computer's own id included), or null when the Host is free. */
  const heldBy = () => {
    const t = extTab();
    return t && tabHolds(t, selfId()) !== undefined ? t : null;
  };
  /** Each tab's frame, mounted the first time it is chosen and kept while the dialog is open. */
  const [mounted, setMounted] = createSignal<ExtTabId[]>([]);
  const frameEls = new Map<ExtTabId, HTMLIFrameElement>();
  const [frameHeights, setFrameHeights] = createSignal<Record<string, number>>({});
  const [primaries, setPrimaries] = createSignal<Record<string, PrimaryState>>({});
  /** Each tab's last failed start, kept under its own panel until its next start. */
  const [extErrors, setExtErrors] = createSignal<Record<string, string>>({});
  /** The tab whose start runs: creating the session, then opening it once the frame has its answer. */
  const [startingTab, setStartingTab] = createSignal<{ id: ExtTabId; phase: "creating" | "opening" } | null>(null);
  /** A start of this dialog's own runs: Create Session, Connect, Create Scratch Session or a tab's. */
  const busyHere = () => pending() || connecting() || scratching() || startingTab() !== null;
  /** Any start runs, this dialog's or one elsewhere in the page (an extension's page): nothing else may start. */
  const anyBusy = () => busyHere() || startBusy();
  /** The shown extension tab's main button, or null on Sova's own tabs. */
  const extPrimary = (): PrimaryState | null => {
    const t = extTab();
    return t ? (primaries()[t.id] ?? PRIMARY_START) : null;
  };
  const postTo = (id: ExtTabId, message: Record<string, unknown>) => frameEls.get(id)?.contentWindow?.postMessage(message, location.origin);

  /** Projects are this host's: the Project tab is offered only while the Host is the one serving the page. */
  const tabs = createMemo(() => tabsForHost(host(), extTabs()));
  onMount(() => (field ?? tabEls.get(where()))?.focus());

  // This host's projects: the Project tab lists them, and This Computer starts a folder in one as that project's
  //. Fetched once this host's Project or This Computer tab shows.
  const [projectsWanted, setProjectsWanted] = createSignal(false);
  createEffect(() => (where() === "project" || (where() === "local" && host() === null)) && setProjectsWanted(true));
  const [projects] = createResource(projectsWanted, () => listProjects());
  const projectList = createMemo(() => (projects.error ? [] : projectChoices(projects()?.projects ?? [])));
  /** A project the user picked; until then, the one the open session's folder is in. */
  const [pickedProject, setPickedProject] = createSignal<string | null>(null);
  const projectId = () => pickedProject() ?? projectAt(projectList(), prefillRemote ? "" : props.prefill);
  const pickProject = (id: string) => {
    setPickedProject(id);
    setFieldError(null);
  };

  // Only fetched once the Remote tab is shown; bounded so "Loading targets…" always ends.
  const [targets, { refetch: refetchTargets }] = createResource(
    () => where() === "remote" && { h: host() },
    ({ h }) =>
      Promise.race([
        fetchTargets(h),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new ApiError(`No answer within ${TARGETS_TIMEOUT_MS / 1000}s.`, 504)), TARGETS_TIMEOUT_MS),
        ),
      ]),
  );
  const targetList = () => (targets.error ? [] : (targets() ?? []));
  const [rechecks, setRechecks] = createSignal(0);
  const checking = () => rechecks() < PROBE_RECHECKS;
  createEffect(() => {
    const list = targets();
    if (!list || targets.loading || !checking()) return;
    if (!list.some((t) => !t.status || t.status === "unknown")) return;
    const timer = setTimeout(() => {
      setRechecks((n) => n + 1);
      void refetchTargets();
    }, PROBE_RECHECK_MS);
    onCleanup(() => clearTimeout(timer));
  });
  const current = createMemo(() => {
    const name = place().target;
    return name ? (targetList().find((t) => t.name === name) ?? null) : null;
  });
  /** A target's display name, also for recents whose target is no longer configured. */
  const nameOf = (target: string) => {
    const t = targetList().find((x) => x.name === target);
    return t ? targetName(t) : target;
  };

  const recent = createMemo(() => recentFolders(cwds() ?? [], showHiddenFolders()));
  const recentRemote = createMemo(() => recentRemoteFolders(cwds() ?? [], showHiddenFolders()));
  /** The same recents unfiltered, for the picker: its own checkbox has to be able to reveal them. */
  const pickerRecents = createMemo(() => localOnly(cwds() ?? []));
  const pickerRemoteRecents = createMemo(() => {
    const t = place().target;
    return t ? remoteRecents(cwds() ?? [], t).map((p) => p.remoteCwd) : [];
  });
  /** How many rows each list dropped for being hidden, 0 while Show hidden folders is on. */
  const droppedLocal = createMemo(() =>
    showHiddenFolders() ? 0 : localOnly(cwds() ?? []).filter((c) => hiddenFolder(c)).length,
  );
  const droppedRemote = createMemo(() =>
    showHiddenFolders() ? 0 : remoteRecents(cwds() ?? []).filter((p) => hiddenFolder(p.remoteCwd)).length,
  );

  const pick = (path: string) => {
    setCwd(path);
    setFieldError(null);
  };
  const pickRemote = (p: RemotePlace) => {
    setPlace(p);
    setFieldError(null);
  };
  const chooseTarget = (t: TargetInfo) => {
    if (place().target === t.name) return;
    setPlace({ target: t.name, remoteCwd: "" });
    setFieldError(null);
    setPicking(false);
  };

  /** A host's name (null: this computer). */
  const nameOfHost = (h: string | null) => {
    const p = h ? meshPeers().find((x) => x.id === h) : undefined;
    return p ? p.label || p.id : h ?? selfLabel();
  };
  /** The chosen host's name, for the title and the hint. */
  const hostName = () => nameOfHost(host());
  /** Peers that can't take a session now, said once under the field (an option can't carry a reason). */
  const unavailableNote = () => {
    const out = meshPeers().map(peerUnavailable).filter((x): x is string => !!x);
    return out.length ? out.join(" ") : null;
  };
  /** Another host: every folder, recent and target the dialog shows is that host's, so the
      choices made for the previous one go. */
  const chooseHost = (h: string | null) => {
    if (h === host()) return;
    // Each Host keeps its own folder and target: what was chosen on the one left never shows on this one.
    const back = choicesByHost.swap(host(), { cwd: cwd(), place: place() }, h);
    setHost(h);
    // Another host's tabs have no Project: the dialog moves to This Computer. An extension's tab stays.
    setWhere(whereForHost(where(), h, extTabs()));
    setCwd(back.cwd);
    setPlace(back.place);
    setPicking(false);
    setFieldError(null);
    setRechecks(0);
  };

  /** What This Computer's Create Session does with the folder it holds: a project's start there, or a plain session. */
  const localStart = createMemo(() => folderStart(projectList(), cwd().trim(), host()));
  const localProject = () => {
    const ls = localStart();
    return ls.kind === "project" ? ls.project : null;
  };
  /** Still reading this host's projects: a folder in one must not start as a plain session in the meantime. */
  const projectsPending = () => host() === null && projects.loading;
  const ready = () =>
    where() === "project" ? !!projectId() : where() === "local" ? !!cwd().trim() && !projectsPending() : !!place().target && !!place().remoteCwd;

  /** The Project tab's Create Session: a project coding session in the root, its worktree adopted later. Once started it
      never comes back to the error path: an unreadable summary closes the dialog and opens the session by its path. */
  const startProjectSession = (pid: string, at?: { cwd: string; started: string }) =>
    startInProject(
      pid,
      { start: startProjectCoding, summary: getSessionSummaryById },
      {
        toast,
        created: (s) => props.onCreated(s),
        open: (href) => {
          props.onCancel();
          location.hash = href;
        },
      },
      at,
    );

  const submit = async (e?: Event) => {
    e?.preventDefault();
    // An extension's tab: Sova's main button is its, and a press is told to it; its own steps follow.
    const t = extTab();
    if (t) {
      const p = extPrimary();
      if (!anyBusy() && p?.enabled && !p.busy) postTo(t.id, { type: NS_PRIMARY_PRESSED });
      return;
    }
    if (anyBusy() || !ready()) return;
    // One start at a time in the whole page (lib/start-session-sova startLock).
    await startLock.run(create);
  };
  const create = async () => {
    setPending(true);
    setFieldError(null);
    setFailed(false);
    try {
      if (where() === "project") {
        await startProjectSession(projectId()!);
        return;
      }
      const ls = localStart();
      if (where() === "local" && ls.kind === "project") {
        const root = ls.cwd.replace(/\/+$/, "") === ls.project.root.replace(/\/+$/, "");
        await startProjectSession(ls.project.id, { cwd: ls.cwd, started: folderStartedToast(ls.project.name, tildePath(ls.cwd, home()), root) });
        return;
      }
      const p = place();
      const h = host();
      const s = await createSession(where() === "local" ? cwd().trim() : { target: p.target!, remoteCwd: p.remoteCwd }, h);
      // A session made on a peer lives there: record it before anything asks for it.
      if (h) noteHost(s.path, h);
      props.onCreated(s);
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setFieldError(err.message || (where() === "project" || localProject() ? "No session was started." : "That folder doesn't exist. Pick one that does."));
        setPicking(false);
        if (where() === "project") (projectListEl?.querySelector<HTMLElement>('[aria-selected="true"]') ?? projectListEl)?.focus();
        else field?.focus();
      } else {
        setFailed(true);
      }
      setPending(false);
    }
  };

  /** Create Scratch Session (§app.session-list/scratch): this host's own, in an empty folder of Sova's; it ignores the tab,
      the Folder field and its project, so it needs nothing chosen. Opens the new session as Create Session does. */
  const scratch = async () => {
    if (anyBusy() || host() !== null) return;
    await startLock.run(async () => {
      setScratching(true);
      setScratchError(null);
      setFailed(false);
      try {
        props.onCreated(await createScratchSession());
      } catch (err) {
        setScratchError((err as Error).message || "Unknown error.");
        setScratching(false);
      }
    });
  };

  /** Starts the connection agent and hands the user straight into it, like a created session. */
  const connect = async () => {
    if (anyBusy()) return;
    await startLock.run(async () => {
      setConnecting(true);
      setConnectError(null);
      try {
        const h = host();
        const s = await connectTarget(h);
        if (h) noteHost(s.path, h);
        props.onCreated(s);
      } catch (err) {
        setConnectError((err as Error).message || "Unknown error.");
        setConnecting(false);
      }
    });
  };

  const switchTo = (w: Where) => {
    if (w === where()) return;
    const t = extTab(w);
    if (t && extBlocked(t)) return;
    // A tab that names a host (this computer's own id included) sets the Host to it and holds it there while it is
    // shown; a built-in tab gives back the Host it replaced, unless the person picked one by hand meanwhile.
    const holds = t ? tabHolds(t, selfId()) : undefined;
    const next = hostForTab({ host: host(), hold: hostHold }, { ext: !!t, host: holds ?? null, holds: holds !== undefined });
    hostHold = next.hold;
    if (next.host !== host()) chooseHost(next.host);
    if (t && !mounted().includes(t.id)) setMounted([...mounted(), t.id]);
    setWhere(t ? w : whereForHost(w, host(), extTabs()));
    setPicking(false);
    setFieldError(null);
  };

  /** The frame's ack of its ok answer, by tab: the start waiting on it. */
  const ackWaiters = new Map<ExtTabId, (id: string | undefined) => void>();
  /**
   * A tab asked Sova to create its session: created as This Computer and Remote do. Its answer goes to the frame, and on
   * success the dialog shows Opening… until the frame acks it (at most START_ACK_TIMEOUT_MS), then closes and opens it.
   */
  const startFromTab = async (id: ExtTabId, req: StartRequest) => {
    if (busyHere() || sovaStart.busy()) return postTo(id, startResultMessage(BUSY_RESULT, req.id));
    const { [id]: _, ...rest } = extErrors();
    setExtErrors(rest);
    setFailed(false);
    setStartingTab({ id, phase: "creating" });
    const r = await sovaStart.run(req, startFallbackHost(extTabs().find((t) => t.id === id), host()), async (r) => {
      if (closed.signal.aborted) return;
      if (!r.ok) return void postTo(id, startResultMessage(r, req.id));
      setStartingTab({ id, phase: "opening" });
      // Listening before the answer goes, so even an ack sent at once counts.
      const acked = waitForStartAck(
        (onAck) => {
          ackWaiters.set(id, onAck);
          return () => ackWaiters.delete(id);
        },
        req.id,
        { signal: closed.signal },
      );
      postTo(id, startResultMessage(r, req.id));
      await acked;
      if (!closed.signal.aborted) props.onCreated(r.session);
    });
    if (closed.signal.aborted || r.ok) return;
    if (r === BUSY_RESULT) postTo(id, startResultMessage(r, req.id));
    // The frame is answered "busy"; the person reads why.
    setExtErrors({ ...extErrors(), [id]: r === BUSY_RESULT ? START_BUSY_WORDS : r.error });
    setStartingTab(null);
  };
  const onFrameMessage = (event: MessageEvent) => {
    const frames = new Map<unknown, ExtTabId>();
    for (const [id, el] of frameEls) if (el.contentWindow) frames.set(el.contentWindow, id);
    const r = parseTabMessage(event, { origin: location.origin, frames });
    if (!r) return;
    const m = r.message;
    if ("error" in m) {
      warnOnce(`[ext ${r.tab.slice(4)}] ignored ${m.error}`);
      // A start always gets its answer, so a tab waiting on it never waits forever.
      if ("start" in m) postTo(r.tab, startResultMessage({ ok: false, error: m.error }));
      return;
    }
    switch (m.kind) {
      case "size":
        // A hidden frame measures nothing (a ResizeObserver says 0): its last height stands until it shows and says again.
        if (where() !== r.tab) return;
        return setFrameHeights({ ...frameHeights(), [r.tab]: clampFrameHeight(m.height, Math.floor(window.innerHeight * EXT_FRAME_ROOM)) });
      case "primary":
        return setPrimaries({ ...primaries(), [r.tab]: m.state });
      case "start":
        return void startFromTab(r.tab, m.request);
      case "ack":
        return ackWaiters.get(r.tab)?.(m.id);
    }
  };
  window.addEventListener("message", onFrameMessage);
  onCleanup(() => window.removeEventListener("message", onFrameMessage));
  /** What a tab is told of where it is: on its load, and again whenever the Host changes. A tab that holds the Host is
      told its own host, which is where its start goes whatever the dialog shows while it is hidden. */
  const contextFor = (t: NsExtTab) => {
    const held = tabHolds(t, selfId());
    const h = held === undefined ? host() : held;
    return { type: NS_CONTEXT, contract: EXTENSION_CONTRACT, extension: t.extension, host: h, hostLabel: nameOfHost(h) };
  };
  createEffect(() => {
    host();
    for (const id of mounted()) {
      const t = extTabs().find((x) => x.id === id);
      if (t) postTo(id, contextFor(t));
    }
  });
  /** A frame's load: its context, and Esc pressed inside it closes the dialog as it does outside (keys never cross the
      frame's edge), unless the page took the key itself (preventDefault). Each load is a new window to listen on. */
  const frameKeyOff = new Map<ExtTabId, () => void>();
  const onFrameLoad = (t: NsExtTab) => {
    postTo(t.id, contextFor(t));
    frameKeyOff.get(t.id)?.();
    frameKeyOff.delete(t.id);
    try {
      const w = frameEls.get(t.id)?.contentWindow;
      if (!w) return;
      const onKey = (e: KeyboardEvent) => {
        touched = true;
        if (e.key === "Escape" && !e.defaultPrevented) cancel();
      };
      w.addEventListener("keydown", onKey);
      frameKeyOff.set(t.id, () => {
        try {
          w.removeEventListener("keydown", onKey);
        } catch {
          // gone
        }
      });
    } catch {
      // not ours to read (it navigated away from Sova's origin): Esc there stays its own
    }
  };
  onCleanup(() => {
    for (const off of frameKeyOff.values()) off();
  });
  const onTabKey = (e: KeyboardEvent, from: Where) => {
    const shown = tabs();
    const i = shown.findIndex((t) => t.id === from);
    if (i < 0) return;
    const last = shown.length - 1;
    const next =
      e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    // A disabled extension tab is passed over, in the direction the key moves.
    const step = e.key === "ArrowLeft" || e.key === "End" ? -1 : 1;
    let at = next;
    for (let tries = 0; tries < shown.length; tries++) {
      const t = extTab(shown[at]!.id);
      if (!t || !extBlocked(t)) break;
      at = (at + step + shown.length) % shown.length;
    }
    const id = shown[at]!.id;
    switchTo(id);
    // By id: the switch may have added or dropped the Project tab before it.
    tabEls.get(id)?.focus();
  };

  const cancel = () => !busyHere() && props.onCancel();
  /** The main button's hover text: Ctrl/⌘+Enter presses it on every tab, an extension's included. */
  const withSubmitKey = (label: string) => `${label} (${formatChord(SUBMIT_CHORD, keyPlatform.mac)})`;
  /** What the foot says while a start runs that the shown tab doesn't show itself. */
  const startNote = () => {
    const s = startingTab();
    if (s) return s.id === where() ? null : `${extTabs().find((t) => t.id === s.id)?.label ?? "An extension"} is creating a session…`;
    return startBusy() && !busyHere() ? "Another session is still starting." : null;
  };
  /** Each tab that can't be chosen now, with its reason (also its button's description). */
  const blockedTabs = createMemo(() => extTabs().flatMap((t) => {
    const why = extBlocked(t);
    return why ? [{ id: t.id, text: `${t.label}: ${why}` }] : [];
  }));

  /** Enter/Space picks a row of a listbox; double-click picks it and submits. */
  const rowKeys = (e: KeyboardEvent, act: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      act();
    }
  };

  return (
    <>
      <div class="scrim" onClick={cancel} />
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ns-title"
        ref={(el) => trapFocus(el)}
        onPointerDown={() => (touched = true)}
        onKeyDown={(e) => {
          touched = true;
          if (e.key === "Escape") cancel();
          // Ctrl/⌘+Enter creates it from anywhere in the dialog: a field, a row, the folder picker (whose Enter
          // picks first). Prevented, so the form's own Enter never submits a second time.
          else if (submitsDialog(e)) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        <div class="modal-head">
          <h2 class="modal-title" id="ns-title">
            {meshOn() ? `New Session on ${hostName()}` : "New Session"}
          </h2>
        </div>
        <form class="modal-body" id="ns-form" ref={form} onSubmit={submit}>
          <Show when={failed()}>
            <Banner tone="error" title="Couldn't create the session." body="Nothing was written. Try again." />
          </Show>
          <Show when={scratchError()}>
            {(msg) => <Banner tone="error" title="Couldn't create the scratch session." body={`Nothing was started. ${msg()}`} />}
          </Show>
          {/* The Host field: only with a peer configured. Host is where the agent runs and the conversation is stored; the tabs below
              are where its tools run, on that host or on one of its targets. */}
          <Show when={meshOn()}>
            <div class="field">
              <label class="field-label" for="ns-host">
                Host
              </label>
              <div class="select-wrap">
                <select class="select" id="ns-host" aria-describedby="ns-host-hint" disabled={anyBusy() || !!heldBy()} onChange={(e) => {
                    hostHold = hostByHand(e.currentTarget.value || null).hold;
                    chooseHost(e.currentTarget.value || null);
                  }}>
                  <option value="" selected={host() === null}>
                    {selfLabel()} (this host)
                  </option>
                  <For each={meshPeers()}>
                    {(p) => (
                      <option value={p.id} selected={host() === p.id} disabled={!!peerUnavailable(p)} data-host-state={peerReading(p)}>
                        {p.label || p.id}
                        {hostTone(peerReading(p)).word ? ` · ${hostTone(peerReading(p)).word}` : ""}
                      </option>
                    )}
                  </For>
                </select>
                <span class="select-caret" aria-hidden="true">
                  ▾
                </span>
              </div>
              <span class="field-hint" id="ns-host-hint">
                The agent runs on {hostName()}, and the conversation is stored there.
                <Show when={heldBy()}>{(t) => <> {holdsHostHint(t().label, hostName())}</>}</Show>
                <Show when={unavailableNote()}>{(note) => <> {note()}</>}</Show>
              </span>
            </div>
          </Show>
          {/* flex: none — .tabs scrolls sideways, so in the scrolling modal body it would otherwise shrink to nothing. */}
          <div class="tabs ns-tabs" role="tablist" aria-label="Where pi runs" style={{ flex: "none" }}>
            <For each={tabs()}>
              {(t) => (
                <button
                  type="button"
                  role="tab"
                  class={where() === t.id ? "tab tab-active" : "tab"}
                  id={`ns-tab-${t.id.replace(":", "-")}`}
                  aria-disabled={extTab(t.id) && extBlocked(extTab(t.id)!) ? "true" : undefined}
                  aria-describedby={extTab(t.id) && extBlocked(extTab(t.id)!) ? `ns-tab-why-${t.id.replace(":", "-")}` : undefined}
                  aria-selected={where() === t.id ? "true" : "false"}
                  aria-controls="ns-tabpanel"
                  tabindex={where() === t.id ? 0 : -1}
                  ref={(el) => tabEls.set(t.id, el)}
                  onClick={() => switchTo(t.id)}
                  onKeyDown={(e) => onTabKey(e, t.id)}
                >
                  <Icon name={t.icon as IconName} small />
                  {/* With peers, "this computer" could be any of them: the tab names the host. */}
                  {t.id === "local" && meshOn() ? hostName() : t.label}
                </button>
              )}
            </For>
          </div>
          {/* Why a tab can't be chosen, said where touch and keyboard reach it too, not only in a tooltip. */}
          <Show when={blockedTabs().length > 0}>
            <div class="ns-tab-why">
              <For each={blockedTabs()}>
                {(b) => (
                  <span class="field-hint" id={`ns-tab-why-${b.id.replace(":", "-")}`}>
                    {b.text}
                  </span>
                )}
              </For>
            </div>
          </Show>
          <div class="stack" role="tabpanel" id="ns-tabpanel" aria-labelledby={`ns-tab-${where().replace(":", "-")}`}>
            {/* Each extension's tab: its own page, same origin and not sandboxed, the trust of its page (§app.extensions/trust).
                Loaded the first time it is chosen, kept while the dialog is open, so switching tabs keeps its state. */}
            <For each={extTabs().filter((t) => mounted().includes(t.id))}>
              {(t) => (
                <iframe
                  class="ns-ext-frame"
                  ref={(el) => frameEls.set(t.id, el)}
                  src={extFrameSrc(t.extension, t.route)}
                  title={t.label}
                  style={{ height: `${frameHeights()[t.id] ?? NS_FRAME_HEIGHT_START}px`, display: where() === t.id ? undefined : "none" }}
                  onLoad={() => onFrameLoad(t)}
                />
              )}
            </For>
            <Show when={extTab() && extErrors()[extTab()!.id]}>
              {(msg) => (
                <span class="field-error" role="alert">
                  {msg()}
                </span>
              )}
            </Show>
            {/* A coding session of a project, started in its root: nothing here names anything, the conversation names
                its worktree later. */}
            <Show when={where() === "project"}>
              <div class="field">
                <span class="field-label" id="ns-projects">
                  Project
                </span>
                <Show
                  when={!projects.loading || projects.latest}
                  fallback={
                    <span class="field-hint" aria-live="polite">
                      Loading projects…
                    </span>
                  }
                >
                  <Show
                    when={!projects.error}
                    fallback={
                      <span class="field-error" role="alert">
                        Couldn't read the projects. {(projects.error as Error)?.message}
                      </span>
                    }
                  >
                    <Show when={projectList().length > 0} fallback={<span class="field-hint">No projects on this host yet. Add one from Projects.</span>}>
                      <ul
                        ref={projectListEl}
                        class="list folder-list"
                        role="listbox"
                        tabindex="-1"
                        aria-labelledby="ns-projects"
                        aria-describedby="ns-project-hint ns-project-error"
                        aria-invalid={fieldError() ? "true" : undefined}
                      >
                        <For each={projectList()}>
                          {(p) => (
                            <li
                              class="list-row list-row-interactive"
                              role="option"
                              tabindex="0"
                              title={p.root}
                              aria-selected={projectId() === p.id ? "true" : "false"}
                              onClick={() => pickProject(p.id)}
                              onDblClick={() => {
                                pickProject(p.id);
                                form.requestSubmit();
                              }}
                              onKeyDown={(e) => rowKeys(e, () => pickProject(p.id))}
                            >
                              <Icon name="branch" small />
                              {/* The name wins: a long root is what gives way. */}
                              <span class="list-title truncate" style={{ flex: "0 0 auto", "max-width": "50%" }}>
                                {p.name}
                              </span>
                              <span class="folder-picker-link truncate" style={{ flex: "1 1 0", "font-family": "var(--font-mono)" }}>
                                {tildePath(p.root, home())}
                              </span>
                              <span class="chip" style={{ flex: "none" }}>
                                {p.place}
                              </span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </Show>
                </Show>
                <span class="field-hint" id="ns-project-hint">
                  pi starts in the project root. When it makes a worktree, the project tracks it.
                </span>
                <span class="field-error" id="ns-project-error">
                  {fieldError()}
                </span>
              </div>
            </Show>
            <Show when={where() === "local"}>
              <div class="field">
                <label class="field-label" for="ns-cwd">
                  Folder
                </label>
                <button
                  ref={field}
                  type="button"
                  class="input input-mono folder-field"
                  id="ns-cwd"
                  title={cwd() || undefined}
                  aria-expanded={picking() ? "true" : "false"}
                  aria-controls="ns-picker"
                  aria-invalid={fieldError() ? "true" : undefined}
                  aria-describedby={localProject() ? "ns-cwd-hint ns-cwd-project ns-cwd-error" : "ns-cwd-hint ns-cwd-error"}
                  onClick={() => setPicking((v) => !v)}
                >
                  <span class="folder-field-value truncate" classList={{ "folder-field-empty": !cwd() }}>
                    {cwd() ? tildePath(cwd(), shownHome()) : "Choose a folder"}
                  </span>
                  <Icon name="chevron-down" small class="icon-twist" />
                </button>
                <span class="field-hint" id="ns-cwd-hint">
                  pi runs in this folder and can read and change files in it.
                </span>
                {/* A folder in a project starts as that project's coding session. */}
                <Show when={localProject()}>
                  {(p) => (
                    <span class="field-hint" id="ns-cwd-project">
                      {folderProjectHint(p().name)}
                    </span>
                  )}
                </Show>
                <span class="field-error" id="ns-cwd-error">
                  {fieldError()}
                </span>
              </div>
              <Show when={picking()}>
                <FolderPicker start={cwd()} recents={pickerRecents()} host={host()} home={shownHome()} onPick={pick} onClose={() => setPicking(false)} />
              </Show>
              <Show when={!picking() && (recent().length > 0 || droppedLocal() > 0)}>
                <div class="field">
                  <div class="spread">
                    <span class="field-label" id="ns-recent">
                      Recent folders
                    </span>
                    <label class="folder-picker-hidden">
                      <input type="checkbox" checked={showHiddenFolders()} onChange={(e) => setShowHiddenFolders(e.currentTarget.checked)} />
                      Show hidden folders
                    </label>
                  </div>
                  <Show when={recent().length > 0}>
                    <ul class="list folder-list" role="listbox" aria-labelledby="ns-recent">
                      <For each={recent()}>
                        {(c) => (
                          <li
                            class="list-row list-row-interactive"
                            role="option"
                            tabindex="0"
                            title={c}
                            aria-selected={c === cwd().trim() ? "true" : "false"}
                            onClick={() => pick(c)}
                            onDblClick={() => {
                              pick(c);
                              form.requestSubmit();
                            }}
                            onKeyDown={(e) => rowKeys(e, () => pick(c))}
                          >
                            <Icon name="folder" small />
                            <span class="list-title truncate">{tildePath(c, shownHome())}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={droppedLocal() > 0}>
                    <span class="field-hint">{hiddenRecentNote(droppedLocal())}</span>
                  </Show>
                </div>
              </Show>
            </Show>

            <Show when={where() === "remote"}>
              <Show when={connectError()}>
                {(msg) => <Banner tone="error" title="Couldn't start the connection agent." body={msg()} />}
              </Show>
              <div class="field">
                <span class="field-label" id="ns-targets">
                  Target
                </span>
                <Show
                  when={!targets.loading || targets.latest}
                  fallback={
                    <span class="field-hint" aria-live="polite">
                      Loading targets…
                    </span>
                  }
                >
                  <Show
                    when={!targets.error}
                    fallback={
                      <span class="field-error" role="alert">
                        Couldn't read the targets. {(targets.error as Error)?.message}
                      </span>
                    }
                  >
                    <Show
                      when={targetList().length > 0}
                      fallback={
                        <span class="field-hint">
                          No targets yet. They live in <code>~/.pi/agent/targets.json</code>, and the connection agent can write one for
                          you.
                        </span>
                      }
                    >
                      <ul class="list folder-list" role="listbox" aria-labelledby="ns-targets">
                        <For each={targetList()}>
                          {(t) => (
                            <li
                              class="list-row list-row-interactive"
                              role="option"
                              tabindex="0"
                              title={[t.host ?? t.name, t.kind, t.error].filter(Boolean).join(" · ")}
                              aria-selected={place().target === t.name ? "true" : "false"}
                              onClick={() => chooseTarget(t)}
                              onKeyDown={(e) => rowKeys(e, () => chooseTarget(t))}
                            >
                              <Icon name="terminal" small />
                              <span class="list-title truncate">{targetName(t)}</span>
                              <span class="folder-picker-link truncate">{t.host ?? t.kind}</span>
                              <TargetStatus target={t} checking={checking()} />
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </Show>
                </Show>
              </div>

              <Show when={place().target}>
                {(name) => (
                  <>
                    <div class="field">
                      <label class="field-label" for="ns-rcwd">
                        Folder on {nameOf(name())}
                      </label>
                      <button
                        ref={field}
                        type="button"
                        class="input input-mono folder-field"
                        id="ns-rcwd"
                        title={place().remoteCwd ? remoteLabel({ target: name(), remoteCwd: place().remoteCwd }) : undefined}
                        aria-expanded={picking() ? "true" : "false"}
                        aria-controls="ns-picker"
                        aria-invalid={fieldError() ? "true" : undefined}
                        aria-describedby="ns-rcwd-hint ns-cwd-error"
                        onClick={() => setPicking((v) => !v)}
                      >
                        <span class="folder-field-value truncate" classList={{ "folder-field-empty": !place().remoteCwd }}>
                          {place().remoteCwd || `Choose a folder on ${nameOf(name())}`}
                        </span>
                        <Icon name="chevron-down" small class="icon-twist" />
                      </button>
                      <span class="field-hint" id="ns-rcwd-hint">
                        <Show
                          when={current() && targetDown(current()!)}
                          fallback={<>pi's tools run in this folder on {current()?.host ?? nameOf(name())}. Its transcript stays here.</>}
                        >
                          The last check couldn't reach {nameOf(name())}
                          {current()?.error ? `: ${current()!.error!.replace(/[.\s]+$/, "")}.` : "."} Browsing tries again.
                        </Show>
                      </span>
                      <span class="field-error" id="ns-cwd-error">
                        {fieldError()}
                      </span>
                    </div>
                    <Show when={picking()}>
                      <Show when={name()} keyed>
                        {(n) => (
                          <FolderPicker
                            start={place().remoteCwd}
                            recents={pickerRemoteRecents()}
                            remote={{ target: n, name: nameOf(n) }}
                            host={host()}
                            onPick={(path) => pickRemote({ target: n, remoteCwd: path })}
                            onClose={() => setPicking(false)}
                          />
                        )}
                      </Show>
                    </Show>
                  </>
                )}
              </Show>

              <Show when={!picking() && (recentRemote().length > 0 || droppedRemote() > 0)}>
                <div class="field">
                  <div class="spread">
                    <span class="field-label" id="ns-rrecent">
                      Recent remote folders
                    </span>
                    <label class="folder-picker-hidden">
                      <input type="checkbox" checked={showHiddenFolders()} onChange={(e) => setShowHiddenFolders(e.currentTarget.checked)} />
                      Show hidden folders
                    </label>
                  </div>
                  <Show when={recentRemote().length > 0}>
                    <ul class="list folder-list" role="listbox" aria-labelledby="ns-rrecent">
                      <For each={recentRemote()}>
                        {(p) => (
                          <li
                            class="list-row list-row-interactive"
                            role="option"
                            tabindex="0"
                            title={remoteLabel(p)}
                            aria-selected={p.target === place().target && p.remoteCwd === place().remoteCwd ? "true" : "false"}
                            onClick={() => pickRemote(p)}
                            onDblClick={() => {
                              pickRemote(p);
                              form.requestSubmit();
                            }}
                            onKeyDown={(e) => rowKeys(e, () => pickRemote(p))}
                          >
                            <Icon name="terminal" small />
                            <span class="list-title truncate">{p.remoteCwd}</span>
                            <span class="folder-picker-link truncate">{nameOf(p.target)}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={droppedRemote() > 0}>
                    <span class="field-hint">{hiddenRecentNote(droppedRemote())}</span>
                  </Show>
                </div>
              </Show>

              <div class="field">
                <span class="field-hint" id="ns-connect-hint">
                  A new host? An agent asks for its address, checks it answers, and adds it to your targets.
                </span>
                <div>
                  <button
                    type="button"
                    class="button"
                    aria-describedby="ns-connect-hint"
                    aria-disabled={anyBusy() ? "true" : undefined}
                    onClick={connect}
                  >
                    <Icon name="plus" />
                    {connecting() ? "Starting…" : "Connect a New Target…"}
                  </button>
                </div>
              </div>
            </Show>
          </div>
        </form>
        <div class="modal-foot ns-foot">
          <Show
            when={extPrimary()}
            fallback={
              <button
                type="submit"
                form="ns-form"
                class="button button-primary"
                title={withSubmitKey("Create Session")}
                aria-keyshortcuts={keyPlatform.mac ? "Meta+Enter" : "Control+Enter"}
                aria-disabled={anyBusy() || !ready() ? "true" : undefined}
              >
                {pending() ? "Creating…" : "Create Session"}
              </button>
            }
          >
            {(p) => {
              /** This tab's own start: creating it, then opening it once the frame has its answer. */
              const mine = () => {
                const s = startingTab();
                return s && s.id === where() ? s.phase : null;
              };
              return (
                <button
                  type="submit"
                  form="ns-form"
                  class="button button-primary"
                  title={withSubmitKey(p().label ?? "Create Session")}
                  aria-keyshortcuts={keyPlatform.mac ? "Meta+Enter" : "Control+Enter"}
                  aria-disabled={anyBusy() || !p().enabled || p().busy ? "true" : undefined}
                  aria-busy={mine() || p().busy ? "true" : undefined}
                >
                  {mine() === "opening" ? "Opening…" : mine() === "creating" ? "Creating…" : (p().label ?? "Create Session")}
                </button>
              );
            }}
          </Show>
          {/* Neutral, beside the primary: a throwaway chat in an empty folder of Sova's own, whatever Sova's own tabs
              hold. This host's only, so another Host drops it; an extension's tab drops it too. */}
          <Show when={host() === null && !extTab()}>
            <button
              type="button"
              class="button"
              title="Starts in an empty folder of its own. Delete it when you're done."
              aria-disabled={anyBusy() ? "true" : undefined}
              onClick={() => void scratch()}
            >
              {scratching() ? "Creating…" : "Create Scratch Session"}
            </button>
          </Show>
          <Show when={startNote()}>
            {(note) => (
              <span class="field-hint" role="status">
                {note()}
              </span>
            )}
          </Show>
          <span class="modal-spacer" />
          <button type="button" class="button button-ghost" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
}
