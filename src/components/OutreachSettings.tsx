import { createEffect, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import { problemOf } from "../../shared/form-rules";
import { routeEntryId, type LocalNumber, type OutreachInfo, type SenderEntry, type SenderLinkView, type SenderRoute } from "../../shared/outreach";
import { NUMBER_NAME_RULE, SOCKET_RULE } from "../../shared/outreach-limits";
import type { Action } from "../../shared/settings/declare";
import type { ActionBinding, EditorProps, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { OUTREACH } from "../../shared/settings/outreach";
import { encodeQr } from "../lib/qr";
import {
  BLOCKED_RECONNECT_QUESTION,
  PHONE_DIGITS,
  UNLINK_QUESTION,
  UNLINK_WORD,
  adding,
  baseLabel,
  confirmBlocked,
  codeEntry,
  getLink,
  getOutreach,
  lastRead,
  linkError,
  linkView,
  loadOutreachSenders,
  managed,
  newNumberProblem,
  noteOutreachInfo,
  noteOutreachSenders,
  numberWords,
  outreachInfo,
  outreachSenders,
  phoneError,
  senderActions,
  senderFactLines,
  senderStatePart,
  senderUse,
  senderWords,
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
  unlinkConfirming,
  unlinked,
} from "../lib/outreach";
import { ACCEPT_MODE, NEW_NAME, NEW_SOCKET, SENDER_PHONE, SENDER_SOCKET, SENDER_UNLINK_CONFIRM, labelPart, peerPart } from "../lib/outreach-parts";
import { outreachForm, outreachPausedForm } from "../lib/outreach-draft";
import { PAGE } from "../lib/settings-pages/outreach";
import { createAction } from "../lib/settings-kit/actions";
import { route, type RouteAnswer } from "../lib/settings-kit/http";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { announce } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow, ChoiceRow, SwitchRow, TextRow } from "./form/rows";
import { Banner, Chip } from "./ui";

/** The words Outreach's form failures are said in: today's two sentences. */
export const OUTREACH_WORDS: FormWords = {
  readFailed: "Outreach settings can't be read.",
  saveFailed: "Outreach wasn't saved:",
  readUnchanged: "Nothing was changed.",
  saveUnchanged: "Nothing was changed.",
};

const isLocalRoute = (s: SenderRoute): boolean => !!s && typeof s === "object" && "local" in s;
const done: SaveOutcome = { status: "saved", notes: [] };
const failed = (a: Extract<RouteAnswer<unknown>, { ok: false }>): SaveOutcome => ({
  status: a.outcome,
  message: a.message,
  partial: false,
  ...(a.status ? { http: a.status } : {}),
});

/** A local button's declaration: derived from a declared action so the kit row can draw it, with no confirm of its own. */
const localDecl = (id: string, label: string): Action => ({ ...(OUTREACH["outreach.check"] as Action), id, label, confirm: undefined, confirmBy: undefined } as unknown as Action);
const partDecl = (base: keyof typeof OUTREACH, id: string, label: string): Action =>
  ({ ...(OUTREACH[base] as Action), id, label, confirm: undefined, confirmBy: undefined } as unknown as Action);
/** A declared action drawn by the screen itself (its warning banner shows the confirm text once, never twice). */
const declaredDecl = (base: keyof typeof OUTREACH): Action => ({ ...(OUTREACH[base] as Action), confirm: undefined, confirmBy: undefined } as unknown as Action);

/** A binding over the same part that adds the screen's own reason to be off (e.g. All peers disables every peer switch). */
const offWhen = (p: PartBinding<boolean>, off: () => boolean): PartBinding<boolean> =>
  ({ ...p, disabled: () => p.disabled() ?? (off() ? "" : null) }) as PartBinding<boolean>;

/** What a named state may override: a button's binding, by its id. */
export interface ScreenOverrides {
  actions?: Partial<Record<string, ActionBinding>>;
}

/** The screen's own parts over its two forms: views, editors and the button bindings. */
export function screenOver(forms: readonly FormBinding<any>[], t: Transport = pageTransport, o: ScreenOverrides = {}) {
  const staged = forms.find((f) => f.label === "Outreach") ?? forms[0]!;
  const pausedForm = forms.find((f) => f.label === "Pause all sending");
  const sf = staged as FormBinding<any>;
  const info = (): OutreachInfo | null => (staged.loaded() && staged.loadError() === null ? outreachInfo() : null);
  const now = () => Date.now();

  const field = (id: string) => (sf.field(id as never) as unknown as { value(): unknown }).value();
  const part = <P,>(id: string, spec: PartSpec<any, P>): PartBinding<P> => sf.part(id as never, spec as never) as unknown as PartBinding<P>;

  const senderPart = () => part("outreach.sender", SENDER_SOCKET);
  const phonePart = () => part("outreach.sender", SENDER_PHONE);
  const unlinkPart = () => part("outreach.sender", SENDER_UNLINK_CONFIRM);
  const newNamePart = () => part("outreach.numbers", NEW_NAME);
  const newSocketPart = () => part("outreach.numbers", NEW_SOCKET);
  const labelPartOf = (id: string) => part("outreach.labels", labelPart(id));
  const acceptModePart = () => part("outreach.accept-from", ACCEPT_MODE);
  const peerPartOf = (nodeId: string, name: string) => part("outreach.accept-from", peerPart(nodeId, name));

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
    if (pausedForm && !pausedForm.loaded() && pausedForm.loadError() === null) return "Not read yet.";
    if (staged.saving()) return "Saving…";
    return null;
  };

  const ACT = (id: string): ActionBinding | undefined => o.actions?.[id];
  let all: Record<string, ActionBinding> = {};
  const anyRunning = (): boolean => Object.values(all).some((a) => a.running());
  const make = (decl: Action, run: (tr: Transport) => Promise<SaveOutcome>, opts: { disabled?: () => string | null; busy?: string } = {}): ActionBinding =>
    ACT(decl.id) ??
    createAction(decl, run, t, solidCells, {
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
    make(localDecl("outreach.sender#manage", "Manage"), async (tr) => {
      setManaged(id);
      setConfirmBlocked(false);
      const a = await route<OutreachInfo>(tr, `/api/outreach?sender=${encodeURIComponent(id)}`);
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      return done;
    });

  const removeUnsavedAction = (id: string): ActionBinding =>
    make(localDecl("outreach.numbers#remove-unsaved", "Remove Number"), async () => {
      const name = id.slice("local:".length);
      (sf.field("outreach.numbers") as unknown as { pick(v: unknown): void }).pick(draftNumbers().filter((n) => n.id !== name));
      const labels = { ...draftLabels() };
      delete labels[id];
      (sf.field("outreach.labels") as unknown as { pick(v: unknown): void }).pick(labels);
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
      (sf.field("outreach.numbers") as unknown as { pick(v: unknown): void }).pick([...draftNumbers(), { id: name, socket }]);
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
      async (tr) => {
        const name = id.slice("local:".length);
        (sf.field("outreach.numbers") as unknown as { pick(v: unknown): void }).pick(draftNumbers().filter((n) => n.id !== name));
        const labels = { ...draftLabels() };
        delete labels[id];
        (sf.field("outreach.labels") as unknown as { pick(v: unknown): void }).pick(labels);
        if (managed() === id) {
          const next = routeEntryId(draftSender()) ?? "local";
          setManaged(next);
          const a = await route<OutreachInfo>(tr, `/api/outreach?sender=${encodeURIComponent(next)}`);
          if (a.ok) noteOutreachInfo(a.body);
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
      setConfirmBlocked(false);
      announce("Reconnecting the sender.");
      return done;
    },
    { busy: "Reconnecting…", disabled: idle },
  );
  const reconnectCancelAction = make(partDecl("outreach.reconnect", "outreach.reconnect#cancel", "Cancel"), async () => {
    setConfirmBlocked(false);
    return done;
  }, { disabled: idle });

  const pauseAction = make(
    declaredDecl("outreach.pause-sender"),
    async (tr) => {
      const a = await postSender(tr, "pause", { on: true });
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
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
      announce("The sender is resumed.");
      return done;
    },
    { disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).pause === "resume" ? null : "") },
  );
  const startAction = make(
    declaredDecl("outreach.start-sender"),
    async (tr) => {
      const a = await postSender(tr, "start");
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      announce("Starting the sender.");
      return done;
    },
    { busy: "Starting…", disabled: () => (anyRunning() ? "" : info() && senderActions(info()!).start ? null : "") },
  );
  const checkAction = make(
    declaredDecl("outreach.check"),
    async (tr) => {
      const id = selected();
      const path = id ? `/api/outreach?sender=${encodeURIComponent(id)}` : "/api/outreach";
      const [a, l] = await Promise.all([route<OutreachInfo>(tr, path), route<{ senders: SenderEntry[] }>(tr, "/api/outreach/senders")]);
      if (l.ok) noteOutreachSenders({ list: l.body.senders, loading: false, error: null });
      if (!a.ok) return failed(a);
      noteOutreachInfo(a.body);
      return done;
    },
    { disabled: idle },
  );

  // ---- linking and unlinking a phone ----

  const linkStartRun = async (tr: Transport, phone?: string): Promise<SaveOutcome> => {
    const id = selected() ?? undefined;
    const a = await route<SenderLinkView>(tr, "/api/outreach/sender/link", { method: "POST", body: { ...(phone ? { phone } : {}), ...(id ? { sender: id } : {}) } });
    if (!a.ok) return failed(a);
    setLinkError(null);
    setUnlinked(null);
    setLinkView(a.body);
    setCodeEntry(false);
    announce(phone ? "The pairing code is ready." : "Scan the QR code with WhatsApp on the phone.");
    return done;
  };
  const linkStartAction = make(declaredDecl("outreach.link-phone"), (tr) => linkStartRun(tr), { busy: "Starting…", disabled: idle });
  const linkCodeOpenAction = make(partDecl("outreach.link-phone", "outreach.link-phone#pairing-code", "Use a Pairing Code Instead"), async () => {
    setCodeEntry(true);
    setPhoneError(null);
    return done;
  }, { disabled: idle });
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
  const linkCancelCodeAction = make(partDecl("outreach.link-phone", "outreach.link-phone#cancel-code", "Cancel"), async () => {
    setCodeEntry(false);
    return done;
  }, { disabled: idle });
  const linkCancelAction = make(
    partDecl("outreach.link-phone", "outreach.link-phone#cancel", "Cancel"),
    async (tr) => {
      const id = selected() ?? undefined;
      const a = await route<SenderLinkView>(tr, "/api/outreach/sender/link/cancel", { method: "POST", body: id ? { sender: id } : {} });
      if (!a.ok) return failed(a);
      setLinkView(null);
      announce("Linking was cancelled.");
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
  const unlinkOpenAction = make(partDecl("outreach.unlink", "outreach.unlink#open", "Unlink This Number"), async () => {
    setUnlinkConfirming(true);
    unlinkPart().input("");
    setLinkView(null);
    return done;
  }, { disabled: idle });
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
      return done;
    },
    { busy: "Unlinking…", disabled: () => (unlinkPart().text() !== UNLINK_WORD ? "" : idle()) },
  );
  const unlinkCancelAction = make(partDecl("outreach.unlink", "outreach.unlink#cancel", "Cancel"), async () => {
    setUnlinkConfirming(false);
    unlinkPart().input("");
    return done;
  }, { disabled: idle });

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

  // ---- the link flow (QR / pairing code / unlink) ----

  const qr = () => {
    const text = linkView()?.qr;
    if (!text) return null;
    try {
      const m = encodeQr(text).matrix;
      return { path: m.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4},${y + 4}h1v1h-1z`] : []))).join(""), size: m.length + 8 };
    } catch {
      return null;
    }
  };

  const linkBlock = (): JSX.Element => (
    <Show when={info()}>
      {(i) => {
        const acts = () => senderActions(i());
        const v = () => linkView();
        const running = () => {
          const p = v()?.phase;
          return p === "starting" || p === "waiting";
        };
        const show = () => {
          const id = selected() ?? "";
          if (!(id === "local" || id.startsWith("local:"))) return false;
          return acts().link || acts().unlink || running() || v()?.phase === "linked" || v()?.phase === "ended" || codeEntry() || unlinkConfirming() || unlinked() !== null || linkError() !== null || linkActionErrors();
        };
        return (
          <Show when={show()}>
            <div data-item={linkActionErrors() || linkError() ? "outreach.link-phone#failed" : undefined}>
              <Show when={running() && v()}>
                {(view) => (
                  <div class="sender-link" role="group" aria-label="Linking a phone">
                    <Show
                      when={view().mode === "code"}
                      fallback={
                        <div data-item="outreach.link-phone#qr">
                          <Show when={qr()} fallback={<p class="field-hint">Waiting for the sender's QR code…</p>}>
                            {(q) => (
                              <svg class="sender-link-qr" role="img" aria-label="QR code to link this number's WhatsApp to the sender" viewBox={`0 0 ${q().size} ${q().size}`} shape-rendering="crispEdges">
                                <rect width={q().size} height={q().size} fill="light-dark(var(--color-surface), var(--color-ink))" />
                                <path d={q().path} fill="currentColor" />
                              </svg>
                            )}
                          </Show>
                        </div>
                      }
                    >
                      <div data-item="outreach.link-phone#code">
                        <Show when={view().code} fallback={<p class="field-hint">Waiting for the pairing code…</p>}>
                          {(code) => (
                            <p class="sender-link-code" aria-label={`Pairing code ${code().split("").join(" ")}`}>
                              {code().length === 8 ? `${code().slice(0, 4)}-${code().slice(4)}` : code()}
                            </p>
                          )}
                        </Show>
                      </div>
                    </Show>
                    <p class="sender-link-steps" data-item="outreach.link-phone#how">
                      {view().mode === "code"
                        ? `On the phone with the number ending ${view().phoneTail ?? ""}, open WhatsApp → Settings → Linked devices → Link a Device → Link with phone number instead, and type this code.`
                        : "On the phone, open WhatsApp → Settings → Linked devices → Link a Device, and scan this code."}
                    </p>
                    <p class="field-hint" data-item="outreach.link-phone#private">
                      {view().mode === "code" ? "Keep this code private: it links your number." : "A new code replaces this one now and then, until it expires. Keep it private: it links your number."}
                    </p>
                    <div class="outreach-actions">
                      <ButtonRow action={linkCancelAction} />
                    </div>
                  </div>
                )}
              </Show>
              <Show when={v()?.phase === "linked" && v()}>
                {(view) => (
                  <div data-item="outreach.link-phone#linked">
                    <Banner tone="success" title={`Linked: number ending ${view().me ?? "…"}.`} />
                  </div>
                )}
              </Show>
              <Show when={v()?.phase === "ended" && v()}>
                {(view) => (
                  <div data-item="outreach.link-phone#stopped">
                    <Banner
                      tone="warn"
                      title={view().why ?? "Linking stopped."}
                      body="Nothing is linked. Try again when the phone is at hand."
                      action={<Show when={acts().link}><ButtonRow action={linkTryAgainAction} /></Show>}
                    />
                  </div>
                )}
              </Show>
              <Show when={acts().link && !running()}>
                <Show
                  when={codeEntry()}
                  fallback={
                    <div class="outreach-control">
                      <ButtonRow action={linkStartAction} />
                      <ButtonRow action={linkCodeOpenAction} />
                      <span class="field-hint">Shows a QR code to scan from WhatsApp on the phone.</span>
                    </div>
                  }
                >
                  <form
                    class="stack stack-2 sender-link-phone"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void linkGetCodeAction.press(() => Promise.resolve(true));
                    }}
                  >
                    <div data-item="outreach.link-phone#input">
                      <TextRow field={phonePart()} copy={{ placeholder: "15550001234", hint: "Country code first, digits only: 7 to 15." }} />
                    </div>
                    <Show when={phoneError()}>{(err) => <span class="field-error" role="alert" data-item="outreach.link-phone#problems">{err()}</span>}</Show>
                    <div class="outreach-actions">
                      <ButtonRow action={linkGetCodeAction} />
                      <ButtonRow action={linkCancelCodeAction} />
                    </div>
                  </form>
                </Show>
              </Show>
              <Show when={acts().unlink}>
                <Show
                  when={unlinkConfirming()}
                  fallback={
                    <div class="outreach-control">
                      <ButtonRow action={unlinkOpenAction} />
                      <span class="field-hint">Logs this device out of WhatsApp and deletes its keys on this host.</span>
                    </div>
                  }
                >
                  <div data-item="outreach.unlink#confirm">
                    <Banner
                      tone="warn"
                      title={UNLINK_QUESTION.title}
                      body={
                        <span class="stack stack-2">
                          <span>{UNLINK_QUESTION.body}</span>
                          <div data-item="outreach.unlink#input">
                            <TextRow field={unlinkPart()} />
                          </div>
                        </span>
                      }
                      action={
                        <span class="outreach-actions">
                          <ButtonRow action={unlinkAction} />
                          <ButtonRow action={unlinkCancelAction} />
                        </span>
                      }
                    />
                  </div>
                </Show>
              </Show>
              <Show when={unlinked()}>{(said) => <div data-item="outreach.unlink#unlinked"><Banner tone="info" title={said()} /></div>}</Show>
              <Show when={linkError()}>{(err) => <Banner tone="error" title={err()} />}</Show>
            </div>
          </Show>
        );
      }}
    </Show>
  );

  // ---- views ----

  const views: Record<string, () => JSX.Element> = {
    "defaults-extra": () => (
      <Show when={info()}>
        {(i) => (
          <>
            <Show when={defaultRemoved()}>
              <div data-item="outreach.sender#default-removed">
                <Banner tone="warn" title="The default number was removed: pick another default." />
              </div>
            </Show>
            <Show when={(i().protected ?? []).length > 0}>
              <div class="field" data-item="outreach.sender#protected-paths">
                <span class="field-label">Protected paths</span>
                <span class="field-hint">Hidden from the Overseer's file tools:</span>
                <ul class="outreach-protected">
                  <For each={i().protected}>{(p) => <li class="input-mono">{p}</li>}</For>
                </ul>
              </div>
            </Show>
            <Show when={i().sandboxWarning}>
              {(w) => (
                <div data-item="outreach.sender#sandbox">
                  <Banner tone="warn" title={w()} />
                </div>
              )}
            </Show>
            <p class="settings-intro" data-item="outreach.sender#history-warning">
              Links you send stay in your own WhatsApp chat history: anyone with your phone can open them. Installing a sender: <code>docs/outreach/whatsapp.md</code>.
            </p>
          </>
        )}
      </Show>
    ),
  };

  // ---- editors ----

  const editors: Record<string, (p: any) => JSX.Element> = {
    senders: () => (
      <Show when={info()}>
        {(i) => {
          type Row = SenderEntry & { unsaved?: true };
          const entriesNow = () => entries() as Row[];
          const picked = (e: Row) => routeEntryId(draftSender()) === e.id;
          const choiceMark = (e: Row) => (e.where === "peer" ? "outreach.sender#peer" : e.id === "local" ? "outreach.sender#this-host" : "outreach.sender#number");
          const rowWords = (e: Row) => {
            const s = (e.id === selected() && i().sender) || e.status;
            return senderWords(s, now(), e.where === "local");
          };
          const missing = (e: Row) => e.where === "local" && ((e.id === selected() && i().sender) || e.status).state === "unreachable" && e.id !== selected();
          const factText = (e: Row) => {
            const s = (e.id === selected() && i().sender) || e.status;
            return e.unsaved ? "Added when you save." : missing(e) ? "No sender answers on this host." : s.state === "unreachable" ? (s.why ?? "Not reachable.") : (senderUse(s) ?? "");
          };
          const factMark = (e: Row) => {
            const s = (e.id === selected() && i().sender) || e.status;
            return e.unsaved ? "outreach.numbers#pending" : missing(e) || s.state === "unreachable" ? "outreach.sender#not-answering" : undefined;
          };
          const nameIssue = () => (newNamePart().text() ? problemOf(NUMBER_NAME_RULE, newNamePart().text()) : null);
          const socketIssue = () => problemOf(SOCKET_RULE, newSocketPart().text());
          return (
            <fieldset class="field row-group stack-2" data-item="outreach.sender">
              <legend class="visually-hidden">Sender</legend>
              <Show when={i().problem}>
                {(p) => (
                  <div data-item="outreach.sender#file-ignored">
                    <Banner tone="warn" title={`outreach.json is ignored until it is fixed: ${p()}`} />
                  </div>
                )}
              </Show>
              <span class="field-hint">The default sends for every organization that doesn't pick its own number in its settings. A message never moves to another number.</span>
              <ul class="sender-list">
                <For each={entriesNow()}>
                  {(e) => {
                    const w = () => rowWords(e);
                    return (
                      <li class="sender-row">
                        <div class="public-links-choice">
                          <span class="sender-row-main" data-item={choiceMark(e)}>
                            <span class="sender-row-main" data-item="outreach.sender#row">
                              <span class="sender-row-head">
                                <span class="public-links-choice-name">{labelFor(e.id)}</span>
                                <Show when={((e.id === selected() && i().sender) || e.status).me}>
                                  {(me) => <span class="sender-row-number input-mono">{me()}</span>}
                                </Show>
                                <Show when={picked(e)}>
                                  <span class="sender-row-default">Default</span>
                                </Show>
                                <Show when={!missing(e) && !e.unsaved}>
                                  <Chip tone={w().tone}>{w().chip}</Chip>
                                </Show>
                              </span>
                              <span class="sender-row-facts" data-item={factMark(e)}>
                                {factText(e)}
                              </span>
                              <Show when={e.socket}>{(sock) => <span class="sender-row-facts input-mono">{sock()}</span>}</Show>
                            </span>
                          </span>
                        </div>
                        <Show when={!e.unsaved && e.id !== selected()}>
                          <ButtonRow action={manageAction(e.id)} />
                        </Show>
                        <Show when={e.unsaved}>
                          <ButtonRow action={removeUnsavedAction(e.id)} />
                        </Show>
                        <Show when={e.id === "local" && isLocalRoute(draftSender())}>
                          <TextRow field={senderPart()} copy={{ placeholder: "Default: the sender's own (sova/whatsapp/sender.sock)" }} />
                        </Show>
                      </li>
                    );
                  }}
                </For>
                <Show when={outreachSenders().loading && entriesNow().length === 0}>
                  <li class="field-hint" data-item="frame:outreach#loading">
                    Asking this host and its peers for their senders…
                  </li>
                </Show>
                <li class="sender-row">
                  <span class="public-links-choice" data-item="outreach.sender#off">
                    <span class="public-links-choice-name">Off</span>
                  </span>
                </li>
              </ul>
              <Show when={outreachSenders().error}>
                <span class="field-error" data-item="outreach.sender#list-unreadable">
                  The list of senders can't be read. Check Again to retry.
                </span>
              </Show>
              <Show when={problemText()}>{(p) => <span class="field-error" data-item={problemMark()}>{p()}</span>}</Show>
              <Show
                when={adding()}
                fallback={
                  <div class="button-row">
                    <ButtonRow action={addOpenAction} />
                  </div>
                }
              >
                <div class="sender-add stack-2" data-item="outreach.numbers">
                  <span class="field-label">Add a Number</span>
                  <p class="field-hint" data-item="outreach.numbers#about">
                    Another sender on this host, one number each: its own SOVA_WA_HOME and socket. The guide to running a second number: <code>docs/outreach/whatsapp.md</code>.
                  </p>
                  <TextRow field={newNamePart()} copy={{ placeholder: "sales" }} />
                  <Show when={nameIssue()}>{(why) => <span class="field-error">{why()}</span>}</Show>
                  <TextRow field={newSocketPart()} copy={{ placeholder: "Absolute, like …/sova/whatsapp-sales/sender.sock" }} />
                  <Show when={socketIssue()}>{(why) => <span class="field-error">{why()}</span>}</Show>
                  <div class="button-row">
                    <ButtonRow action={stageAddAction} />
                    <ButtonRow action={cancelAddAction} />
                  </div>
                </div>
              </Show>
              <p class="note" role="status">{`Refreshes every 5 seconds. Last: ${lastRead()}.`}</p>
            </fieldset>
          );
        }}
      </Show>
    ),

    manage: () => (
      <Show when={info()}>
        {(i) => {
          const w = () => senderWords(i().sender, now(), here());
          const acts = () => senderActions(i());
          const facts = () => senderFactLines(i().sender, now());
          return (
            <div class="outreach-sender">
              <Show when={selected()} keyed>
                {(id) => (
                  <div class="sender-manage" data-item="outreach.labels">
                    <h4 class="sender-manage-head">{numberWords({ label: labelFor(id), me: i().sender.me })}</h4>
                    <TextRow
                      field={labelPartOf(id)}
                      copy={{
                        hint: "A short name for this number, like Office. Never the number itself.",
                        placeholder: baseLabel(id, i().peers),
                      }}
                    />
                    <Show when={id.startsWith("local:")}>
                      <div class="outreach-control">
                        <ButtonRow action={removeStagedAction(id)} />
                        <Show
                          when={routeEntryId(draftSender()) === id}
                          fallback={<span class="field-hint">Takes it off this list when you save. Its sender and its linked phone stay as they are.</span>}
                        >
                          <span class="field-hint" data-item="outreach.numbers#remove-default">
                            It is the default: make another number the default first.
                          </span>
                        </Show>
                      </div>
                    </Show>
                  </div>
                )}
              </Show>
              <div class="outreach-state" role="status" data-item={`outreach.sender#${senderStatePart(i().sender)}`}>
                <Chip tone={w().tone}>{w().chip}</Chip>
                <span class="outreach-state-text">{w().text}</span>
              </div>
              <Show when={facts().length > 0}>
                <ul class="outreach-facts">
                  <For each={facts()}>{(f) => <li data-item={`outreach.sender#${f.part}`}>{f.text}</li>}</For>
                </ul>
              </Show>
              <div data-item={senderActionErrors() ? "outreach.sender#control-failed" : undefined}>
                <Show when={confirmBlocked()}>
                  <div data-item="outreach.reconnect#confirm">
                    <Banner
                      tone="warn"
                      title={BLOCKED_RECONNECT_QUESTION.title}
                      body={BLOCKED_RECONNECT_QUESTION.body}
                      action={
                        <span class="outreach-actions">
                          <ButtonRow action={reconnectAnywayAction} />
                          <ButtonRow action={reconnectCancelAction} />
                        </span>
                      }
                    />
                  </div>
                </Show>
                <div class="outreach-controls">
                  <Show when={acts().reconnect && !confirmBlocked()}>
                    <div class="outreach-control">
                      <ButtonRow action={reconnectNowAction} />
                      <span class="field-hint">Tries to connect once now; doesn't count against the automatic limit.</span>
                    </div>
                  </Show>
                  <Show when={acts().pause === "pause"}>
                    <div class="outreach-control">
                      <ButtonRow action={pauseAction} />
                      <span class="field-hint">Refuses every send through this sender, from every host, until you resume it. The connection stays up.</span>
                    </div>
                  </Show>
                  <Show when={acts().pause === "resume"}>
                    <div class="outreach-control">
                      <ButtonRow action={resumeAction} />
                      <span class="field-hint">Sends through this sender go again, from every host it accepts.</span>
                    </div>
                  </Show>
                  <Show when={acts().start}>
                    <div class="outreach-control">
                      <ButtonRow action={startAction} />
                      <span class="field-hint">
                        Runs <code>systemctl --user start {i().unit?.name}</code> once. Sova never restarts or stops it.
                      </span>
                    </div>
                  </Show>
                  <div class="outreach-control">
                    <ButtonRow action={checkAction} />
                  </div>
                </div>
              </div>
              {linkBlock()}
            </div>
          );
        }}
      </Show>
    ),

    "accept-from": () => (
      <Show when={info()}>
        {(i) => {
          const modePart = acceptModePart();
          const localDefault = () => {
            const s = draftSender();
            return !!s && typeof s === "object" && ("local" in s || "number" in s);
          };
          return (
            <Show when={localDefault()}>
              <div class="stack-2" data-item="outreach.accept-from">
                <ChoiceRow field={modePart} copy={{ choices: { none: { label: "No other host" }, all: { label: "All peers" } } } as never} />
                <ul class="public-links-accept-list" data-item="outreach.accept-from#peer">
                  <For each={i().peers}>
                    {(p) => (
                      <li>
                        <SwitchRow field={offWhen(peerPartOf(p.nodeId, p.label), () => modePart.value() === "all")} />
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </Show>
          );
        }}
      </Show>
    ),
  };

  const screen = { views, editors, actions };
  SCREENS.set(staged, screen);
  return screen;
}

/** The page's own rows for the six declared actions: hidden, because the manage card draws each button itself. */
const hiddenAction = (id: keyof typeof OUTREACH): ActionBinding =>
  createAction(OUTREACH[id] as Action, async () => done, pageTransport, solidCells, { hidden: () => true });
export const OUTREACH_ACTIONS: Readonly<Record<string, ActionBinding>> = {
  "outreach.reconnect": hiddenAction("outreach.reconnect"),
  "outreach.pause-sender": hiddenAction("outreach.pause-sender"),
  "outreach.start-sender": hiddenAction("outreach.start-sender"),
  "outreach.check": hiddenAction("outreach.check"),
  "outreach.link-phone": hiddenAction("outreach.link-phone"),
  "outreach.unlink": hiddenAction("outreach.unlink"),
};

/** Each form's screen parts, by its form: an editor finds its form's parts here. */
const SCREENS = new WeakMap<object, ReturnType<typeof screenOver>>();
const screenOf = (f: { form: unknown }) => {
  const form = f.form as FormBinding<any>;
  return SCREENS.get(form) ?? screenOver([form]);
};

const ACCEPT_EDITOR = "accept-from";
const SCREEN = screenOver([outreachForm, outreachPausedForm]);
/** Outreach's own parts that save nothing, by the page's view names. */
export const OUTREACH_VIEWS = SCREEN.views;
/** Outreach's bespoke editors, by the page's editor names: each over the form its fields come from. */
export const OUTREACH_EDITORS = {
  senders: (p: EditorProps<"outreach.sender" | "outreach.numbers">) => screenOf(p.fields["outreach.sender"]).editors.senders!(p),
  manage: (p: EditorProps<"outreach.labels">) => screenOf(p.fields["outreach.labels"]).editors.manage!(p),
  "accept-from": (p: EditorProps<"outreach.accept-from">) => screenOf(p.fields["outreach.accept-from"]).editors[ACCEPT_EDITOR]!(p),
};

/**
 * Settings → Outreach (tab id `outreach`, §app.settings-dialog/outreach): the numbers this host can send from,
 * the default picked with a radio, Off; Add a Number, each number's label, and, when the default is here, which
 * peers may send through it; all staged for the dialog's Save Changes. One number at a time is managed (the default
 * at first): its state, read again every few seconds while the page is open, its controls, Check Again, this host's
 * Pause all sending (at once), the protected paths, and the note that sent links stay in the operator's own chat
 * history. Drawn by the Settings kit from its page (src/lib/settings-pages/outreach.ts) over its two forms
 * (src/lib/outreach-draft.ts).
 */
export function OutreachSettingsSection() {
  const live = () => {
    if (document.hidden || outreachLinkRunning()) return;
    const id = managed() ?? undefined;
    void getOutreach(id).then(
      (next) => {
        noteOutreachInfo(next);
        setLastRead(new Date().toTimeString().slice(0, 8));
      },
      () => {},
    );
  };

  // The sender's status is read again every 5 s while the page is open and visible, so it is live.
  onMount(() => {
    void outreachForm.load();
    void outreachPausedForm.load();
    void loadOutreachSenders();
    const clock = setInterval(live, 5_000);
    onCleanup(() => clearInterval(clock));
  });
  // The saved file changed (a save landed): read the roster again.
  createEffect(on(() => JSON.stringify(outreachInfo()?.file ?? null), () => void loadOutreachSenders(), { defer: true }));
  // A link started elsewhere (another tab) is still shown here; a finished one is not.
  createEffect(
    on(
      () => outreachInfo()?.selected ?? null,
      (id) => {
        if (!id) return;
        void getLink(id).then(
          (v) => {
            if (v.phase === "starting" || v.phase === "waiting") setLinkView(v);
          },
          () => {},
        );
      },
    ),
  );

  // While a link runs, read its newest QR or pairing code every second; the link ends either way.
  createEffect(
    on(
      () => {
        const p = linkView()?.phase;
        return p === "starting" || p === "waiting";
      },
      (running) => {
        if (!running) return;
        const timer = setInterval(() => {
          const id = outreachInfo()?.selected ?? undefined;
          void getLink(id).then(
            (v) => {
              const p = linkView()?.phase;
              if (!(p === "starting" || p === "waiting")) return;
              setLinkView(v.phase === "idle" ? { phase: "ended", why: "Linking stopped." } : v);
              if (v.phase === "linked") announce(`Linked: number ending ${v.me ?? ""}.`);
              if (v.phase === "linked" || v.phase === "ended" || v.phase === "idle") {
                const current = outreachInfo()?.selected ?? undefined;
                void getOutreach(current).then(noteOutreachInfo, () => {});
              }
            },
            () => {},
          );
        }, 1_000);
        onCleanup(() => clearInterval(timer));
      },
    ),
  );

  return <PageView page={PAGE} forms={[outreachForm, outreachPausedForm]} words={OUTREACH_WORDS} views={OUTREACH_VIEWS} editors={OUTREACH_EDITORS} actions={OUTREACH_ACTIONS} />;
}

/** The link poll is the only timer that counts as busy for the live read: never while a link is being read every second. */
const outreachLinkRunning = (): boolean => {
  const p = linkView()?.phase;
  return p === "starting" || p === "waiting";
};

