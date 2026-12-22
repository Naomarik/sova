import { createEffect, createMemo, on, onCleanup, onMount } from "solid-js";
import { routeEntryId, type LocalNumber, type OutreachInfo, type SenderEntry, type SenderLinkView, type SenderRoute } from "../../shared/outreach";
import type { Action, Setting } from "../../shared/settings/declare";
import type { ActionBinding, ActionPartBinding, ButtonBinding, FieldBinding, FormBinding, FormStatus, PartBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { OUTREACH } from "../../shared/settings/outreach";
import {
  PHONE_DIGITS,
  acceptBefore,
  acceptHeld,
  blockedReconnectQuestion,
  baseLabel,
  foldedSender,
  managed,
  newNumberProblem,
  noteOutreachInfo,
  noteOutreachSenders,
  outreachInfo,
  outreachSenders,
  senderActions,
  setAcceptBefore,
  setAcceptHeld,
  setAdding,
  setCodeEntry,
  setFoldedSender,
  setLastRead,
  setLinkError,
  setLinkView,
  setManaged,
  setPhoneError,
  setUnlinked,
  setUnreadSender,
  linkView,
} from "./outreach";
import { localText, NEW_NAME, NEW_SOCKET, SENDER_PHONE, type AcceptMode } from "./outreach-parts";
import { followOutreachAnswers, type OutreachPausedIds, type OutreachStagedIds } from "./settings-forms/outreach";
import { clearActionConfirms, clearActionErrors, createAction, type ActionRun } from "./settings-kit/actions";
import { createActionPart } from "./settings-kit/action-part";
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

/** The field "Accept sends from" and its peers' switches edit whole. */
type AcceptField = Pick<FieldBinding<unknown>, "value" | "saved" | "pick">;
const namedPeers = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0;

/** "These peers" is picked with no peer on yet: the page holds it, over the draft it was picked on. */
export const acceptIsHeld = (field: AcceptField): boolean => acceptHeld() !== null && acceptHeld() === JSON.stringify(field.value());

/**
 * "Accept sends from" as the page shows it. These peers brings back the peers that were on before another choice was
 * picked, unless a save came between; with none to bring back it is held here and leaves the draft as it was.
 */
export const acceptModeOf = (mode: PartBinding<AcceptMode>, field: AcceptField): PartBinding<AcceptMode> => ({
  ...mode,
  value: () => (acceptIsHeld(field) ? "some" : mode.value()),
  pick: (v) => {
    const now = field.value();
    const saved = JSON.stringify(field.saved());
    if (v !== "some") {
      if (namedPeers(now)) setAcceptBefore({ peers: now, saved });
      setAcceptHeld(null);
      mode.pick(v);
      return;
    }
    if (namedPeers(now)) return;
    const before = acceptBefore();
    if (before?.saved === saved) field.pick(before.peers);
    else setAcceptHeld(JSON.stringify(now));
  },
});

/** One peer's switch under These peers: the last one turned off keeps the switches there, held as above. */
export const acceptPeerOf = (peer: PartBinding<boolean>, field: AcceptField): PartBinding<boolean> => ({
  ...peer,
  pick: (on) => {
    peer.pick(on);
    const next = field.value();
    setAcceptBefore(null);
    setAcceptHeld(Array.isArray(next) && next.length === 0 ? JSON.stringify(next) : null);
  },
});

/** A plain object (not an array): what a composite field's unknown value is narrowed through. */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** The default sender's stored shape: off, this host (optional socket), a number by id, or a peer by node id. */
const isSenderRoute = (v: unknown): v is SenderRoute =>
  v === "off" ||
  (isRecord(v) &&
    (("local" in v && isRecord(v.local) && (v.local.socket === undefined || typeof v.local.socket === "string")) ||
      ("number" in v && isRecord(v.number) && typeof v.number.id === "string") ||
      ("via" in v && isRecord(v.via) && typeof v.via.nodeId === "string")));
const isLocalNumber = (v: unknown): v is LocalNumber => isRecord(v) && typeof v.id === "string" && typeof v.socket === "string";
const isLocalNumberList = (v: unknown): v is LocalNumber[] => Array.isArray(v) && v.every(isLocalNumber);
const isLabelMap = (v: unknown): v is Record<string, string> => isRecord(v) && Object.values(v).every((x) => typeof x === "string");

/** The screen's declared actions, keyed by their declared action ids (shared/settings/outreach.ts) and the parts it draws. */
type OutreachDeclaredActionId = { [K in keyof typeof OUTREACH]: (typeof OUTREACH)[K] extends Action ? K : never }[keyof typeof OUTREACH];
export type OutreachActionKey =
  | OutreachDeclaredActionId
  | "outreach.pause-sender#resume"
  | "outreach.link-phone#pairing-code"
  | "outreach.link-phone#get-code"
  | "outreach.link-phone#cancel"
  | "outreach.link-phone#try-again";

/**
 * Clear what belongs to one managed number's visit: the pairing phone box, the link view and their errors (and, in the
 * screen's factory, every open confirm and its typed word), as today's SenderLink made anew for each number did.
 */
export function clearNumberVisit(): void {
  setCodeEntry(false);
  localText.setPhone("");
  setPhoneError(null);
  setLinkView(null);
  setLinkError(null);
  setUnlinked(null);
}

/** The screen opens: forget the last visit's managed number, its answer and every per-number state, as today's unmounting did. */
export function openOutreach(): void {
  setManaged(null);
  setFoldedSender(null);
  setUnreadSender(null);
  setAcceptHeld(null);
  setAcceptBefore(null);
  setAdding(false);
  localText.setNewName("");
  localText.setNewSocket("");
  setLastRead("");
  noteOutreachInfo(null);
  clearNumberVisit();
}

/** The screen closes: forget the managed number, the last answer and the per-number state; the next open reads the default afresh. */
export function closeOutreach(): void {
  setManaged(null);
  setFoldedSender(null);
  setUnreadSender(null);
  setAcceptHeld(null);
  setAcceptBefore(null);
  setAdding(false);
  localText.setNewName("");
  localText.setNewSocket("");
  setLastRead("");
  noteOutreachInfo(null);
  clearNumberVisit();
}

/** A view-only local button (drawn as a raw `<button data-local>` in the screen, Kit item 88): no declaration. */
export interface LocalButton {
  disabled(): string | null;
  /** Off because its own staged form is saving (Kit item 119: draw aria-disabled, not native disabled). */
  saving(): boolean;
  press(): void | Promise<void>;
}

export interface OutreachScreen {
  staged: FormBinding<OutreachStagedIds>;
  paused?: FormBinding<OutreachPausedIds>;
  transport: Transport;
  info(): OutreachInfo | null;
  selected(): string | null;
  here(): boolean;
  draftSender(): SenderRoute;
  draftNumbers(): LocalNumber[];
  draftLabels(): Record<string, string>;
  labelFor(id: string): string;
  /** `unsaved`: added here, not saved yet; `unread`: saved, but the list that says its state isn't read. */
  entries(): (SenderEntry & { unsaved?: true; unread?: true })[];
  waits(): string | null;
  problemText(): string | null;
  problemMark(): string | undefined;
  defaultRemoved(): boolean;
  manageButton(id: string): LocalButton;
  /** A sender's row is pressed: the open one folds; another opens once it is read, and until then nothing else moves. */
  toggleSender(id: string): void;
  removeUnsavedButton(id: string): LocalButton;
  removeStagedButton(id: string): LocalButton;
  addOpenButton: LocalButton;
  stageAddButton: LocalButton;
  cancelAddButton: LocalButton;
  cancelCodeButton: LocalButton;
  actions: Readonly<Record<OutreachActionKey, ButtonBinding>>;
  senderActionErrors(): boolean;
  linkActionErrors(): boolean;
  readInfo(id?: string, wanted?: () => boolean): Promise<boolean>;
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
export function createOutreachScreen(forms: readonly FormStatus[], t: Transport = pageFetch, cells: Cells = solidCells, withFollow = true): OutreachScreen {
  const isStaged = (f: FormStatus): f is FormBinding<OutreachStagedIds> => f.label === "Outreach";
  const isPaused = (f: FormStatus): f is FormBinding<OutreachPausedIds> => f.label === "Pause all sending";
  const staged = forms.find(isStaged);
  if (!staged) throw new Error("createOutreachScreen needs the staged Outreach form");
  const paused = forms.find(isPaused);
  const info = (): OutreachInfo | null => (staged.loaded() && staged.loadError() === null ? outreachInfo() : null);
  if (withFollow) {
    followOutreachAnswers((next) => {
      noteOutreachInfo(next);
      setLastRead(isoNow());
    });
  }

  const draftSender = (): SenderRoute => {
    const v: unknown = staged.field("outreach.sender").value();
    return isSenderRoute(v) ? v : "off";
  };
  const draftNumbers = (): LocalNumber[] => {
    const v: unknown = staged.field("outreach.numbers").value();
    return isLocalNumberList(v) ? v : [];
  };
  const draftLabels = (): Record<string, string> => {
    const v: unknown = staged.field("outreach.labels").value();
    return isLabelMap(v) ? v : {};
  };
  const selected = (): string | null => info()?.selected ?? null;
  const here = (): boolean => {
    const id = selected() ?? "";
    return id === "local" || id.startsWith("local:");
  };
  const labelFor = (id: string): string => draftLabels()[id]?.trim() || baseLabel(id, info()?.peers ?? []);

  const entries = (): (SenderEntry & { unsaved?: true; unread?: true })[] => {
    const st = outreachSenders();
    const listed = st.error ? [] : st.list;
    const nums = draftNumbers();
    const kept = listed.filter((e) => !e.id.startsWith("local:") || nums.some((n) => `local:${n.id}` === e.id));
    const saved: unknown = staged.field("outreach.numbers").saved();
    const isSaved = (n: LocalNumber): boolean => isLocalNumberList(saved) && saved.some((x) => x.id === n.id && x.socket === n.socket);
    const added = nums
      .filter((n) => !kept.some((e) => e.id === `local:${n.id}`))
      .map((n) => ({ id: `local:${n.id}`, where: "local" as const, socket: n.socket, label: n.id, status: { state: "unreachable" as const }, chosen: false, ...(isSaved(n) ? { unread: true as const } : { unsaved: true as const }) }));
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

  /** One GET of the sender's standing over this screen's transport: what the screen knows now, unless it isn't `wanted` any more. */
  const readInfo = async (id?: string, wanted: () => boolean = () => true): Promise<boolean> => {
    const a = await route<OutreachInfo>(t, `/api/outreach${which(id)}`);
    if (!a.ok || !wanted()) return false;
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

  let all: Readonly<Record<OutreachActionKey, ButtonBinding>> | null = null;
  const allActions = (): readonly ButtonBinding[] => (all ? Object.values(all) : []);
  const anyRunning = (): boolean => allActions().some((a) => a.running());
  const make = (
    decl: Action,
    run: ActionRun,
    opts: { disabled?: () => string | null; busy?: string; question?: () => readonly string[] | string | null | undefined } = {},
  ): ActionBinding =>
    createAction(decl, run, t, cells, {
      ...(opts.busy ? { busy: opts.busy } : {}),
      ...(opts.question ? { question: opts.question } : {}),
      disabled: () => waits() ?? opts.disabled?.() ?? null,
    });
  /** A button that is a declared part of an action (Kit 52): its label and mark come from the declaration's parts. */
  const makePart = (decl: Action | Setting, key: string, run: ActionRun, opts: { disabled?: () => string | null; busy?: string } = {}): ActionPartBinding =>
    createActionPart(decl, key, run, t, cells, {
      ...(opts.busy ? { busy: opts.busy } : {}),
      disabled: () => waits() ?? opts.disabled?.() ?? null,
    });
  const idle = (): string | null => (anyRunning() ? "" : null);
  const local = (run: () => void | Promise<void>, disabled: () => string | null = () => null): LocalButton => ({
    disabled: () => waits() ?? disabled(),
    saving: () => staged.saving(),
    press: () => run(),
  });

  const postSender = (tr: Transport, op: "reconnect" | "pause" | "start", body: Record<string, unknown> = {}) => {
    const id = selected() ?? undefined;
    return route<OutreachInfo>(tr, `/api/outreach/sender/${op}`, { method: "POST", body: { ...body, ...(id ? { sender: id } : {}) } });
  };

  // ---- the staged draft's own local buttons (no request: they change the form's draft or open a panel) ----

  const manageButton = (id: string): LocalButton =>
    local(async () => {
      setManaged(id);
      setUnreadSender(null);
      clearVisit();
      await readInfo(id, () => managed() === id);
      // An id the server doesn't know answers with the default's state: that one wasn't read either.
      if (managed() === id && outreachInfo()?.selected !== id) setUnreadSender(id);
    });

  const toggleSender = (id: string): void => {
    if (id !== selected()) return void manageButton(id).press();
    if (foldedSender() !== id) return void setFoldedSender(id);
    // The one already read opens at once, and one pressed meanwhile is no longer asked for.
    setManaged(id);
    setUnreadSender(null);
    setFoldedSender(null);
  };

  const removeUnsavedButton = (id: string): LocalButton =>
    local(() => {
      const name = id.slice("local:".length);
      staged.field("outreach.numbers").pick(draftNumbers().filter((n) => n.id !== name));
      const labels = { ...draftLabels() };
      delete labels[id];
      staged.field("outreach.labels").pick(labels);
      if (managed() === id) setManaged(draftSender() === "off" ? "local" : routeEntryId(draftSender()) ?? "local");
    });

  const addOpenButton: LocalButton = local(() => {
    setAdding(true);
  });
  const cancelAddButton: LocalButton = local(() => {
    setAdding(false);
  });
  const stageAddButton: LocalButton = local(
    () => {
      const rawName = staged.part("outreach.numbers", NEW_NAME).text();
      const rawSocket = staged.part("outreach.numbers", NEW_SOCKET).text();
      if (newNumberProblem(rawName, rawSocket) !== null) return;
      const name = rawName.trim();
      const socket = rawSocket.trim();
      staged.field("outreach.numbers").pick([...draftNumbers(), { id: name, socket }]);
      setAdding(false);
      staged.part("outreach.numbers", NEW_NAME).input("");
      staged.part("outreach.numbers", NEW_SOCKET).input("");
    },
    () => (newNumberProblem(staged.part("outreach.numbers", NEW_NAME).text(), staged.part("outreach.numbers", NEW_SOCKET).text()) !== null ? "" : null),
  );

  const removeStagedButton = (id: string): LocalButton =>
    local(
      async () => {
        const name = id.slice("local:".length);
        staged.field("outreach.numbers").pick(draftNumbers().filter((n) => n.id !== name));
        const labels = { ...draftLabels() };
        delete labels[id];
        staged.field("outreach.labels").pick(labels);
        if (managed() === id) {
          const next = routeEntryId(draftSender()) ?? "local";
          setManaged(next);
          clearVisit();
          await readInfo(next);
        }
      },
      () => (routeEntryId(draftSender()) === id ? "" : null),
    );

  // ---- the sender's own controls (each answers the page's info about it afresh) ----

  const reconnectNowAction = make(
    OUTREACH["outreach.reconnect"],
    async (tr) => {
      const a = await postSender(tr, "reconnect");
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      announce("Reconnecting the sender.");
      return done;
    },
    {
      busy: "Reconnecting…",
      // Only a sender WhatsApp blocked asks first, in today's fixed title and body; every other state asks nothing.
      question: () => (info() ? blockedReconnectQuestion(info()!) : null),
      disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).reconnect ? null : ""),
    },
  );

  const pauseAction = make(
    OUTREACH["outreach.pause-sender"],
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
  const resumeAction = makePart(
    OUTREACH["outreach.pause-sender"],
    "resume",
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
    OUTREACH["outreach.start-sender"],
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
    OUTREACH["outreach.check"],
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
  const linkStartAction = make(OUTREACH["outreach.link-phone"], (tr) => linkStartRun(tr), { busy: "Starting…", disabled: idle });
  const linkCodeOpenAction = makePart(
    OUTREACH["outreach.link-phone"],
    "pairing-code",
    async () => {
      setCodeEntry(true);
      setPhoneError(null);
      return done;
    },
    { disabled: idle },
  );
  const linkGetCodeAction = makePart(
    OUTREACH["outreach.link-phone"],
    "get-code",
    async (tr) => {
      const p = staged.part("outreach.sender", SENDER_PHONE).text().trim();
      if (!PHONE_DIGITS.test(p)) {
        setPhoneError("Country code first, digits only: 7 to 15.");
        return { status: "skipped", why: "invalid" };
      }
      setPhoneError(null);
      return linkStartRun(tr, p);
    },
    { busy: "Asking…", disabled: idle },
  );
  /** Cancel on the pairing-code box only goes back to the QR option and sends nothing: a local button (Kit 137). */
  const cancelCodeButton: LocalButton = local(
    () => {
      setCodeEntry(false);
    },
    idle,
  );
  const linkCancelAction = makePart(
    OUTREACH["outreach.link-phone"],
    "cancel",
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
  const linkTryAgainAction = makePart(
    OUTREACH["outreach.link-phone"],
    "try-again",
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
  const unlinkAction = make(
    OUTREACH["outreach.unlink"],
    async (tr, chosen) => {
      const word = typeof chosen.confirm === "string" ? chosen.confirm : "";
      const id = selected() ?? undefined;
      const a = await route<OutreachInfo>(tr, "/api/outreach/sender/unlink", { method: "POST", body: { confirm: word, ...(id ? { sender: id } : {}) } });
      if (!a.ok) return failed(a);
      setLinkView(null);
      const said = a.body.sender.why ?? "The number is unlinked.";
      setUnlinked(said);
      announce(said);
      noteOutreachInfo(a.body);
      setLastRead(isoNow());
      return done;
    },
    { busy: "Unlinking…", disabled: idle },
  );

  const actions: Readonly<Record<OutreachActionKey, ButtonBinding>> = {
    "outreach.reconnect": reconnectNowAction,
    "outreach.pause-sender": pauseAction,
    "outreach.pause-sender#resume": resumeAction,
    "outreach.start-sender": startAction,
    "outreach.check": checkAction,
    "outreach.link-phone": linkStartAction,
    "outreach.link-phone#pairing-code": linkCodeOpenAction,
    "outreach.link-phone#get-code": linkGetCodeAction,
    "outreach.link-phone#cancel": linkCancelAction,
    "outreach.link-phone#try-again": linkTryAgainAction,
    "outreach.unlink": unlinkAction,
  };
  all = actions;

  const senderActionErrors = () => [reconnectNowAction, pauseAction, resumeAction, startAction, checkAction].some((a) => a.error() !== null);
  const linkActionErrors = () => [linkStartAction, linkCodeOpenAction, linkGetCodeAction, linkCancelAction, linkTryAgainAction, unlinkAction].some((a) => a.error() !== null);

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
    clearActionConfirms(allActions());
    clearActionErrors(allActions());
    staged.part("outreach.sender", SENDER_PHONE).input("");
    staged.part("outreach.numbers", NEW_NAME).input("");
    staged.part("outreach.numbers", NEW_SOCKET).input("");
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
    entries,
    waits,
    problemText,
    problemMark,
    defaultRemoved,
    manageButton,
    toggleSender,
    removeUnsavedButton,
    removeStagedButton,
    addOpenButton,
    stageAddButton,
    cancelAddButton,
    cancelCodeButton,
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
    if (stopped) return;
    if (id !== null && id === lastSelected) return;
    if (lastSelected !== null && id !== lastSelected) sc.clearVisit();
    lastSelected = id;
    if (!id) return;
    const v = await sc.readLink(id);
    // A stale answer (closed since, or the managed number changed while it was on its way) changes nothing.
    if (stopped || lastSelected !== id) return;
    if (v && (v.phase === "starting" || v.phase === "waiting")) setLinkView(v);
  };

  const open = async (): Promise<void> => {
    sc.open();
    lastFile = null;
    lastSelected = null;
    await Promise.all([sc.staged.load(), ...(sc.paused ? [sc.paused.load()] : [])]);
    if (stopped) return;
    lastFile = savedText();
    await sc.readSenders();
    if (stopped) return;
    await watchSelected(outreachInfo()?.selected ?? null);
  };

  const live = (): void => {
    if (stopped || (typeof document !== "undefined" && document.hidden)) return;
    const id = managed();
    void sc.readInfo(id ?? undefined, () => managed() === id);
  };

  const watchFile = (text: string | null): void => {
    if (lastFile !== null && text !== null && text !== lastFile) void sc.readSenders();
    lastFile = text;
  };

  const pollLink = async (): Promise<void> => {
    const id = outreachInfo()?.selected ?? undefined;
    const v = await sc.readLink(id);
    if (stopped || !v) return;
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

  return { open, close, live, watchFile, watchSelected, scheduleLinkPoll, pollLink, stop };
}

/**
 * The screen component's wiring over its screen and module state: the live handle, the saved-file and managed-number
 * memos, the effects that follow real changes, the open on mount and the 5 s read, and the close on cleanup. Kept
 * here (no JSX) so the component only draws PageView. The saved-file and managed-number effects are deferred: a value
 * left from the last visit must not fire a link read before onMount's open resets its last-seen values (B1).
 */
export function useOutreachScreen(sc: OutreachScreen): void {
  const live = createOutreachLive(sc);
  const savedFile = createMemo(() => JSON.stringify(outreachInfo()?.file ?? null));
  const selectedId = createMemo(() => outreachInfo()?.selected ?? null);
  const linkPhase = createMemo(() => linkView()?.phase ?? null);
  createEffect(on(savedFile, (text) => live.watchFile(text), { defer: true }));
  createEffect(on(selectedId, (id) => void live.watchSelected(id), { defer: true }));
  createEffect(on(linkPhase, (phase) => live.scheduleLinkPoll(phase)));
  onMount(() => {
    void live.open();
    const timer = setInterval(live.live, 5_000);
    onCleanup(() => clearInterval(timer));
  });
  onCleanup(() => live.close());
}
