import { routeEntryId, type LocalNumber, type OutreachInfo, type SenderEntry, type SenderLinkView, type SenderRoute } from "../../shared/outreach";
import type { Action } from "../../shared/settings/declare";
import type { ActionBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { OUTREACH } from "../../shared/settings/outreach";
import {
  PHONE_DIGITS,
  UNLINK_WORD,
  baseLabel,
  managed,
  newNumberProblem,
  noteOutreachInfo,
  noteOutreachSenders,
  outreachInfo,
  outreachSenders,
  senderActions,
  setAdding,
  setCodeEntry,
  setConfirmBlocked,
  setLastRead,
  setLinkError,
  setLinkView,
  setManaged,
  setPhoneError,
  setUnlinked,
  setUnlinkConfirming,
  linkView,
} from "./outreach";
import { localText, NEW_NAME, NEW_SOCKET, SENDER_PHONE, SENDER_UNLINK_CONFIRM } from "./outreach-parts";
import { followOutreachAnswers } from "./settings-forms/outreach";
import { createAction } from "./settings-kit/actions";
import { route, type RouteAnswer } from "./settings-kit/http";
import { solidCells } from "./settings-kit/solid";
import type { Cells } from "./settings-kit/cells";
import { announce } from "./ui-state";

/**
 * Settings → Outreach's DOM-free wiring: the screen's own state (shared module signals) over its two forms and one
 * transport, the button bindings and their work, the link flow's reads, and the open/live lifecycle. The component
 * draws the views and editors from it, the tests press the same bindings over a stand-in transport, and the R1 named
 * states build it over the fake transport. Main listener only: plain routes through the transport.
 */

export const done: SaveOutcome = { status: "saved", notes: [] };
export const failed = (a: Extract<RouteAnswer<unknown>, { ok: false }>): SaveOutcome => ({
  status: a.outcome,
  message: a.message,
  partial: false,
  ...(a.status ? { http: a.status } : {}),
});

const which = (id?: string) => (id ? `?sender=${encodeURIComponent(id)}` : "");
const isoNow = () => new Date().toISOString();

/** A page-only button's stand-in declaration until Kit's local button: id, label and nothing of another action's. */
const localDecl = (id: string, label: string): Action => ({ id, label, kind: "action", save: "action", words: [], effects: [] }) as unknown as Action;
/** A step of a declared action (its parity part): the action's own declaration with the part's id and words, no question. */
const partDecl = (base: keyof typeof OUTREACH, id: string, label: string): Action =>
  ({ ...(OUTREACH[base] as Action), id, label, confirm: undefined, confirmBy: undefined } as unknown as Action);
/** A declared action whose question the screen draws itself (its own warning banner), never twice: Kit item 51's gap. */
const declaredDecl = (base: keyof typeof OUTREACH): Action => ({ ...(OUTREACH[base] as Action), confirm: undefined, confirmBy: undefined } as unknown as Action);

/** A binding over the same part that adds the screen's own reason to be off (e.g. All peers disables every peer switch). */
export const offWhen = (p: PartBinding<boolean>, off: () => boolean): PartBinding<boolean> =>
  ({ ...p, disabled: () => p.disabled() ?? (off() ? "" : null) }) as PartBinding<boolean>;

/**
 * Clear what belongs to one managed number's visit: the unlink warning, its typed word, the pairing phone box, the link
 * view and the blocked-account question (and their errors), as today's SenderLink made anew for each number did.
 */
export function clearNumberVisit(): void {
  setConfirmBlocked(false);
  setUnlinkConfirming(false);
  localText.setUnlink("");
  setCodeEntry(false);
  localText.setPhone("");
  setPhoneError(null);
  setLinkView(null);
  setLinkError(null);
  setUnlinked(null);
}

/** The screen opens: forget the last visit's managed number and every per-number state, as today's unmounting did. */
export function openOutreach(): void {
  setManaged(null);
  setAdding(false);
  localText.setNewName("");
  localText.setNewSocket("");
  setLastRead("");
  clearNumberVisit();
}

/** The screen closes: forget the managed number and the per-number state; the next open reads the default afresh. */
export function closeOutreach(): void {
  setManaged(null);
  setAdding(false);
  localText.setNewName("");
  localText.setNewSocket("");
  clearNumberVisit();
}

export interface OutreachScreen {
  staged: FormBinding<any>;
  paused?: FormBinding<any>;
  transport: Transport;
  info(): OutreachInfo | null;
  selected(): string | null;
  here(): boolean;
  draftSender(): SenderRoute;
  draftNumbers(): LocalNumber[];
  draftLabels(): Record<string, string>;
  labelFor(id: string): string;
  field(id: string): unknown;
  entries(): (SenderEntry & { unsaved?: true })[];
  waits(): string | null;
  problemText(): string | null;
  problemMark(): string | undefined;
  defaultRemoved(): boolean;
  manageAction(id: string): ActionBinding;
  removeUnsavedAction(id: string): ActionBinding;
  removeStagedAction(id: string): ActionBinding;
  actions: Record<string, ActionBinding>;
  senderActionErrors(): boolean;
  linkActionErrors(): boolean;
  readInfo(id?: string): Promise<boolean>;
  readLink(id?: string): Promise<SenderLinkView | null>;
  /** One read of the roster (this host's and its peers' senders) over this screen's transport. */
  readSenders(): Promise<void>;
  /** Clear one number's visit state and the form's typed boxes for its local fields. */
  clearVisit(): void;
  /** The screen opens: forget the last visit's state and clear its typed boxes. */
  open(): void;
  /** The screen closes: forget the managed number and every per-number state; the next open reads the default afresh. */
  close(): void;
}

/** The page's own transport: fetch with the app's same-origin credentials. */
const pageFetch: Transport = (path, init) => fetch(path, { ...(init ?? {}), credentials: "same-origin" });

/** Build the screen's actions and helpers over its forms and transport (the one factory the screen and tests share). */
export function createOutreachScreen(forms: readonly FormBinding<any>[], t: Transport = pageFetch, cells: Cells = solidCells, withFollow = true): OutreachScreen {
  const staged = forms.find((f) => f.label === "Outreach") ?? forms[0]!;
  const paused = forms.find((f) => f.label === "Pause all sending");
  const sf = staged as FormBinding<any>;
  const info = (): OutreachInfo | null => (staged.loaded() && staged.loadError() === null ? outreachInfo() : null);
  if (withFollow) {
    followOutreachAnswers((next) => {
      noteOutreachInfo(next);
      setLastRead(isoNow());
    });
  }

  const field = (id: string) => (sf.field(id as never) as unknown as { value(): unknown }).value();
  const pickField = (id: string, v: unknown) => (sf.field(id as never) as unknown as { pick(x: unknown): void }).pick(v);
  const part = <P,>(id: string, spec: PartSpec<any, P>): PartBinding<P> => sf.part(id as never, spec as never) as unknown as PartBinding<P>;

  const phonePart = () => part("outreach.sender", SENDER_PHONE);
  const unlinkPart = () => part("outreach.sender", SENDER_UNLINK_CONFIRM);
  const newNamePart = () => part("outreach.numbers", NEW_NAME);
  const newSocketPart = () => part("outreach.numbers", NEW_SOCKET);

  const draftSender = (): SenderRoute => (field("outreach.sender") as SenderRoute | undefined) ?? "off";
  const draftNumbers = (): LocalNumber[] => (field("outreach.numbers") as LocalNumber[] | undefined) ?? [];
  const draftLabels = (): Record<string, string> => (field("outreach.labels") as Record<string, string> | undefined) ?? {};
  const selected = (): string | null => info()?.selected ?? null;
  const here = (): boolean => {
    const id = selected() ?? "";
    return id === "local" || id.startsWith("local:");
  };
  const labelFor = (id: string): string => draftLabels()[id]?.trim() || baseLabel(id, info()?.peers ?? []);

  const entries = (): (SenderEntry & { unsaved?: true })[] => {
    const st = outreachSenders();
    const listed = st.error ? [] : st.list;
    const nums = draftNumbers();
    const kept = listed.filter((e) => !e.id.startsWith("local:") || nums.some((n) => `local:${n.id}` === e.id));
    const added = nums
      .filter((n) => !kept.some((e) => e.id === `local:${n.id}`))
      .map((n) => ({ id: `local:${n.id}`, where: "local" as const, socket: n.socket, label: n.id, status: { state: "unreachable" as const }, chosen: false, unsaved: true as const }));
    const firstPeer = kept.findIndex((e) => e.where === "peer");
    return firstPeer < 0 ? [...kept, ...added] : [...kept.slice(0, firstPeer), ...added, ...kept.slice(firstPeer)];
  };

  const waits = (): string | null => {
    if (staged.loadError() !== null) return "Not read yet.";
    if (!staged.loaded()) return "Not read yet.";
    if (paused && !paused.loaded() && paused.loadError() === null) return "Not read yet.";
    if (staged.saving()) return "Saving…";
    return null;
  };

  /** One GET of the sender's standing over this screen's transport: what the screen knows now. */
  const readInfo = async (id?: string): Promise<boolean> => {
    const a = await route<OutreachInfo>(t, `/api/outreach${which(id)}`);
    if (!a.ok) return false;
    noteOutreachInfo(a.body);
    setLastRead(isoNow());
    return true;
  };
  /** One GET of the link's newest view over this screen's transport. */
  const readLink = async (id?: string): Promise<SenderLinkView | null> => {
    const a = await route<SenderLinkView>(t, `/api/outreach/sender/link${which(id)}`);
    return a.ok ? a.body : null;
  };
  /** One read of the roster over this screen's transport: a failure is the list's own line. */
  const readSenders = async (): Promise<void> => {
    noteOutreachSenders({ loading: true, error: null });
    const a = await route<{ senders: SenderEntry[] }>(t, "/api/outreach/senders");
    if (a.ok) noteOutreachSenders({ list: a.body.senders, loading: false, error: null });
    else noteOutreachSenders({ list: [], loading: false, error: a.message });
  };

  let all: Record<string, ActionBinding> = {};
  const anyRunning = (): boolean => Object.values(all).some((a) => a.running());
  const make = (decl: Action, run: (tr: Transport) => Promise<SaveOutcome>, opts: { disabled?: () => string | null; busy?: string } = {}): ActionBinding =>
    createAction(decl, run, t, cells, {
      ...(opts.busy ? { busy: opts.busy } : {}),
      disabled: () => waits() ?? opts.disabled?.() ?? null,
    });
  const idle = (): string | null => (anyRunning() ? "" : null);

  const postSender = (tr: Transport, op: "reconnect" | "pause" | "start", body: Record<string, unknown> = {}) => {
    const id = selected() ?? undefined;
    return route<OutreachInfo>(tr, `/api/outreach/sender/${op}`, { method: "POST", body: { ...body, ...(id ? { sender: id } : {}) } });
  };

  // ---- the staged draft's own buttons (no request: they change the form's draft or open a panel) ----

  const manageAction = (id: string): ActionBinding =>
    make(localDecl("outreach.sender#manage", "Manage"), async () => {
      setManaged(id);
      clearVisit();
      const ok = await readInfo(id);
      return ok ? done : { status: "failed", message: "The sender's state couldn't be read.", partial: false };
    });

  const removeUnsavedAction = (id: string): ActionBinding =>
    make(localDecl("outreach.numbers#remove-unsaved", "Remove Number"), async () => {
      const name = id.slice("local:".length);
      pickField("outreach.numbers", draftNumbers().filter((n) => n.id !== name));
      const labels = { ...draftLabels() };
      delete labels[id];
      pickField("outreach.labels", labels);
      if (managed() === id) setManaged(draftSender() === "off" ? "local" : routeEntryId(draftSender()) ?? "local");
      return done;
    });

  const addOpenAction = make(localDecl("outreach.numbers#add", "Add a Number"), async () => {
    setAdding(true);
    return done;
  });
  const cancelAddAction = make(localDecl("outreach.numbers#cancel", "Cancel"), async () => {
    setAdding(false);
    return done;
  });
  const stageAddAction = make(
    localDecl("outreach.numbers#stage", "Add Number"),
    async () => {
      const rawName = newNamePart().text();
      const rawSocket = newSocketPart().text();
      if (newNumberProblem(rawName, rawSocket) !== null) return { status: "skipped", why: "invalid" };
      const name = rawName.trim();
      const socket = rawSocket.trim();
      pickField("outreach.numbers", [...draftNumbers(), { id: name, socket }]);
      setAdding(false);
      newNamePart().input("");
      newSocketPart().input("");
      return done;
    },
    { disabled: () => (newNumberProblem(newNamePart().text(), newSocketPart().text()) !== null ? "" : null) },
  );

  const removeStagedAction = (id: string): ActionBinding =>
    make(
      localDecl("outreach.numbers#remove", "Remove Number"),
      async () => {
        const name = id.slice("local:".length);
        pickField("outreach.numbers", draftNumbers().filter((n) => n.id !== name));
        const labels = { ...draftLabels() };
        delete labels[id];
        pickField("outreach.labels", labels);
        if (managed() === id) {
          const next = routeEntryId(draftSender()) ?? "local";
          setManaged(next);
          clearVisit();
          await readInfo(next);
        }
        return done;
      },
      { disabled: () => (routeEntryId(draftSender()) === id ? "" : null) },
    );

  // ---- the sender's own controls (each answers the page's info about it afresh) ----

  const reconnectNowAction = make(
    declaredDecl("outreach.reconnect"),
    async (tr) => {
      const acts = info() ? senderActions(info()!) : null;
      if (acts?.reconnect === "blocked") {
        setConfirmBlocked(true);
        return done;
      }
      const a = await postSender(tr, "reconnect");
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      announce("Reconnecting the sender.");
      return done;
    },
    { busy: "Reconnecting…", disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).reconnect ? null : "") },
  );
  const reconnectAnywayAction = make(
    partDecl("outreach.reconnect", "outreach.reconnect#anyway", "Reconnect Anyway"),
    async (tr) => {
      const a = await postSender(tr, "reconnect");
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      setConfirmBlocked(false);
      announce("Reconnecting the sender.");
      return done;
    },
    { busy: "Reconnecting…", disabled: idle },
  );
  const reconnectCancelAction = make(
    partDecl("outreach.reconnect", "outreach.reconnect#cancel", "Cancel"),
    async () => {
      setConfirmBlocked(false);
      return done;
    },
    { disabled: idle },
  );

  const pauseAction = make(
    OUTREACH["outreach.pause-sender"] as Action,
    async (tr) => {
      const a = await postSender(tr, "pause", { on: true });
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      announce("The sender is paused.");
      return done;
    },
    { disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).pause === "pause" ? null : "") },
  );
  const resumeAction = make(
    partDecl("outreach.pause-sender", "outreach.pause-sender#resume", "Resume Sender"),
    async (tr) => {
      const a = await postSender(tr, "pause", { on: false });
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      announce("The sender is resumed.");
      return done;
    },
    { disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).pause === "resume" ? null : "") },
  );
  const startAction = make(
    OUTREACH["outreach.start-sender"] as Action,
    async (tr) => {
      const a = await postSender(tr, "start");
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      announce("Starting the sender.");
      return done;
    },
    { busy: "Starting…", disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).start ? null : "") },
  );
  const checkAction = make(
    OUTREACH["outreach.check"] as Action,
    async (tr) => {
      const id = selected();
      const path = id ? `/api/outreach?sender=${encodeURIComponent(id)}` : "/api/outreach";
      const [a, l] = await Promise.all([route<OutreachInfo>(tr, path), route<{ senders: SenderEntry[] }>(tr, "/api/outreach/senders")]);
      if (l.ok) noteOutreachSenders({ list: l.body.senders, loading: false, error: null });
      else noteOutreachSenders({ list: [], loading: false, error: l.message });
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      return done;
    },
    { disabled: idle },
  );

  // ---- linking and unlinking a phone ----

  const linkStartRun = async (tr: Transport, phone?: string): Promise<SaveOutcome> => {
    const id = selected() ?? undefined;
    const a = await postSenderLink(tr, phone, id);
    if (!a.ok) return failed(a);
    setLinkError(null);
    setUnlinked(null);
    setLinkView(a.body);
    setCodeEntry(false);
    announce(phone ? "The pairing code is ready." : "Scan the QR code with WhatsApp on the phone.");
    await readInfo(id);
    return done;
  };
  const linkStartAction = make(OUTREACH["outreach.link-phone"] as Action, (tr) => linkStartRun(tr), { busy: "Starting…", disabled: idle });
  const linkCodeOpenAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#pairing-code", "Use a Pairing Code Instead"),
    async () => {
      setCodeEntry(true);
      setPhoneError(null);
      return done;
    },
    { disabled: idle },
  );
  const linkGetCodeAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#get-code", "Get Pairing Code"),
    async (tr) => {
      const p = phonePart().text().trim();
      if (!PHONE_DIGITS.test(p)) {
        setPhoneError("Country code first, digits only: 7 to 15.");
        return { status: "skipped", why: "invalid" };
      }
      setPhoneError(null);
      return linkStartRun(tr, p);
    },
    { busy: "Asking…", disabled: idle },
  );
  const linkCancelCodeAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#cancel-code", "Cancel"),
    async () => {
      setCodeEntry(false);
      return done;
    },
    { disabled: idle },
  );
  const linkCancelAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#cancel", "Cancel"),
    async (tr) => {
      const id = selected() ?? undefined;
      const a = await route<SenderLinkView>(tr, "/api/outreach/sender/link/cancel", { method: "POST", body: id ? { sender: id } : {} });
      if (!a.ok) return failed(a);
      setLinkView(null);
      announce("Linking was cancelled.");
      await readInfo(id);
      return done;
    },
    { disabled: idle },
  );
  const linkTryAgainAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#try-again", "Try Again"),
    async (tr) => {
      if (linkView()?.mode === "code") {
        setLinkView(null);
        setCodeEntry(true);
        return done;
      }
      return linkStartRun(tr);
    },
    { disabled: idle },
  );
  const unlinkOpenAction = make(
    partDecl("outreach.unlink", "outreach.unlink#open", "Unlink This Number"),
    async () => {
      setUnlinkConfirming(true);
      unlinkPart().input("");
      setLinkView(null);
      return done;
    },
    { disabled: idle },
  );
  const unlinkAction = make(
    declaredDecl("outreach.unlink"),
    async (tr) => {
      const typed = unlinkPart().text();
      if (typed !== UNLINK_WORD) return { status: "skipped", why: "invalid" };
      const id = selected() ?? undefined;
      const a = await route<OutreachInfo>(tr, "/api/outreach/sender/unlink", { method: "POST", body: { confirm: typed, ...(id ? { sender: id } : {}) } });
      if (!a.ok) return failed(a);
      setUnlinkConfirming(false);
      unlinkPart().input("");
      setLinkView(null);
      const said = a.body.sender.why ?? "The number is unlinked.";
      setUnlinked(said);
      announce(said);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      return done;
    },
    { busy: "Unlinking…", disabled: () => (unlinkPart().text() !== UNLINK_WORD ? "" : idle()) },
  );
  const unlinkCancelAction = make(
    partDecl("outreach.unlink", "outreach.unlink#cancel", "Cancel"),
    async () => {
      setUnlinkConfirming(false);
      unlinkPart().input("");
      return done;
    },
    { disabled: idle },
  );

  const actions: Record<string, ActionBinding> = {
    "outreach.reconnect": reconnectNowAction,
    "outreach.reconnect#anyway": reconnectAnywayAction,
    "outreach.reconnect#cancel": reconnectCancelAction,
    "outreach.pause-sender": pauseAction,
    "outreach.pause-sender#resume": resumeAction,
    "outreach.start-sender": startAction,
    "outreach.check": checkAction,
    "outreach.link-phone": linkStartAction,
    "outreach.link-phone#pairing-code": linkCodeOpenAction,
    "outreach.link-phone#get-code": linkGetCodeAction,
    "outreach.link-phone#cancel-code": linkCancelCodeAction,
    "outreach.link-phone#cancel": linkCancelAction,
    "outreach.link-phone#try-again": linkTryAgainAction,
    "outreach.unlink#open": unlinkOpenAction,
    "outreach.unlink": unlinkAction,
    "outreach.unlink#cancel": unlinkCancelAction,
    "outreach.numbers#add": addOpenAction,
    "outreach.numbers#stage": stageAddAction,
    "outreach.numbers#cancel": cancelAddAction,
  };
  all = actions;

  const senderActionErrors = () => [reconnectNowAction, reconnectAnywayAction, pauseAction, resumeAction, startAction, checkAction].some((a) => a.error() !== null);
  const linkActionErrors = () => [linkStartAction, linkCodeOpenAction, linkGetCodeAction, linkCancelCodeAction, linkCancelAction, linkTryAgainAction, unlinkOpenAction, unlinkAction, unlinkCancelAction].some((a) => a.error() !== null);

  const problemText = (): string | null => {
    const p = staged.problem();
    if (!p) return null;
    return p.startsWith("Outreach: ") ? p.slice("Outreach: ".length) : p;
  };
  const problemMark = (): string | undefined => {
    const p = problemText() ?? "";
    if (p.includes("same name")) return "outreach.numbers#same-name";
    if (p.includes("same socket")) return "outreach.numbers#same-socket";
    if (p.includes("default number was removed")) return "outreach.sender#default-removed";
    return undefined;
  };
  const defaultRemoved = (): boolean => {
    const s = draftSender();
    return !!s && typeof s === "object" && "number" in s && !draftNumbers().some((n) => n.id === s.number.id);
  };

  const clearVisit = (): void => {
    clearNumberVisit();
    unlinkPart().input("");
    phonePart().input("");
    newNamePart().input("");
    newSocketPart().input("");
  };
  const open = (): void => {
    openOutreach();
    clearVisit();
  };
  const close = (): void => {
    closeOutreach();
    clearVisit();
  };

  return {
    staged,
    ...(paused ? { paused } : {}),
    transport: t,
    info,
    selected,
    here,
    draftSender,
    draftNumbers,
    draftLabels,
    labelFor,
    field,
    entries,
    waits,
    problemText,
    problemMark,
    defaultRemoved,
    manageAction,
    removeUnsavedAction,
    removeStagedAction,
    actions,
    senderActionErrors,
    linkActionErrors,
    readInfo,
    readLink,
    readSenders,
    clearVisit,
    open,
    close,
  };
}

const postSenderLink = (tr: Transport, phone: string | undefined, id: string | undefined): Promise<RouteAnswer<SenderLinkView>> =>
  route<SenderLinkView>(tr, "/api/outreach/sender/link", { method: "POST", body: { ...(phone ? { phone } : {}), ...(id ? { sender: id } : {}) } });

/** The sender's own name, before the operator's label: This host, the added number's name, or the peer's. */
export { baseLabel };

/** The screen's open, live and watch parts, DOM- and Solid-free: the component wires them to its effects and timer. */
export interface OutreachLive {
  /** The screen opens: clear the last visit, read the two forms (one shared read), the roster and the link once. */
  open(): Promise<void>;
  /** The screen closes: forget the managed number and every per-number state, and stop the link poll. */
  close(): void;
  /** The 5-second read of the sender's state (also while a link runs, as today). */
  live(): void;
  /** The saved file's text changed (the component's memo): reload the roster only when it really changed after the open. */
  watchFile(text: string | null): void;
  /** The managed number changed (the component's memo): clear the per-number visit state and read the link once. */
  watchSelected(id: string | null): Promise<void>;
  /** The staged form recovered from a failed read (the component's effect): read the paused form again. */
  syncPaused(): Promise<void>;
  /** The link view's phase changed (the component's memo): poll the link every second while it runs. */
  scheduleLinkPoll(phase: string | null): void;
  /** One poll of a running link. */
  pollLink(): Promise<void>;
  /** Stop timers (dispose). */
  stop(): void;
}

/**
 * The live wiring over the screen's factory: open clears the last visit and reads the settings (one shared read of the
 * two forms), the roster and the link once; every 5 s the sender's state is read again (also while a link runs), the
 * roster only when the saved file really changed, and the link only when the managed number really changed.
 */
export function createOutreachLive(sc: OutreachScreen, opts: { pollMs?: number } = {}): OutreachLive {
  let linkTimer: ReturnType<typeof setInterval> | undefined;
  let lastFile: string | null = null;
  let lastSelected: string | null = null;
  let stopped = false;
  const savedText = () => JSON.stringify(outreachInfo()?.file ?? null);

  const watchSelected = async (id: string | null): Promise<void> => {
    if (id !== null && id === lastSelected) return;
    if (lastSelected !== null && id !== lastSelected) sc.clearVisit();
    lastSelected = id;
    if (!id) return;
    const v = await sc.readLink(id);
    if (v && (v.phase === "starting" || v.phase === "waiting")) setLinkView(v);
  };

  const open = async (): Promise<void> => {
    sc.open();
    lastFile = null;
    lastSelected = null;
    await Promise.all([sc.staged.load(), ...(sc.paused ? [sc.paused.load()] : [])]);
    lastFile = savedText();
    await sc.readSenders();
    await watchSelected(outreachInfo()?.selected ?? null);
  };

  const live = (): void => {
    if (stopped || (typeof document !== "undefined" && document.hidden)) return;
    void sc.readInfo(managed() ?? undefined);
  };

  const watchFile = (text: string | null): void => {
    if (lastFile !== null && text !== null && text !== lastFile) void sc.readSenders();
    lastFile = text;
  };

  const syncPaused = async (): Promise<void> => {
    if (sc.paused && sc.paused.loadError() !== null) await sc.paused.load();
  };

  const pollLink = async (): Promise<void> => {
    const id = outreachInfo()?.selected ?? undefined;
    const v = await sc.readLink(id);
    if (!v) return;
    const cur = linkView()?.phase;
    if (!(cur === "starting" || cur === "waiting")) return;
    setLinkView(v.phase === "idle" ? { phase: "ended", why: "Linking stopped." } : v);
    if (v.phase === "linked") announce(`Linked: number ending ${v.me ?? ""}.`);
    if (v.phase === "linked" || v.phase === "ended" || v.phase === "idle") void sc.readInfo(outreachInfo()?.selected ?? undefined);
  };

  const scheduleLinkPoll = (phase: string | null): void => {
    if (linkTimer) clearInterval(linkTimer);
    linkTimer = undefined;
    if (stopped || (phase !== "starting" && phase !== "waiting")) return;
    linkTimer = setInterval(() => void pollLink(), opts.pollMs ?? 1_000);
  };

  const stop = (): void => {
    stopped = true;
    if (linkTimer) clearInterval(linkTimer);
    linkTimer = undefined;
  };
  const close = (): void => {
    stop();
    sc.close();
  };

  return { open, close, live, watchFile, watchSelected, syncPaused, scheduleLinkPoll, pollLink, stop };
}

/**
 * The forms as the page draws them: the two forms over one route share one failed-read banner (the staged form's).
 * After a failed read the paused form stays off (its own read failed) while the page draws only the one banner; when
 * Try Again lands on the staged form, the live wiring reads the paused form again and the wrapper steps aside.
 */
export function pageForms(forms: readonly FormBinding<any>[]): FormBinding<any>[] {
  const lead = forms.find((f) => f.label === "Outreach") ?? forms[0]!;
  return forms.map((f) => {
    if (f === lead) return f;
    const sameError = () => f.loadError() !== null && f.loadError() === lead.loadError();
    const view = Object.create(f) as FormBinding<any>;
    Object.defineProperty(view, "loadError", { value: () => (sameError() ? null : f.loadError()) });
    Object.defineProperty(view, "loaded", { value: () => f.loaded() || sameError() });
    return view;
  });
}
