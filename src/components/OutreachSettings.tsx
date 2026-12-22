import { createMemo, For, Index, Show, type JSX } from "solid-js";
import { problemOf } from "../../shared/form-rules";
import { routeEntryId, type OutreachInfo, type SenderEntry, type SenderRoute } from "../../shared/outreach";
import { NUMBER_NAME_RULE, SOCKET_RULE } from "../../shared/outreach-limits";
import type { ButtonBinding, EditorProps, FieldBinding, FormStatus, PartBinding, RowCopy, Transport } from "../../shared/settings-kit";
import { encodeQr } from "../lib/qr";
import { stampTime } from "../lib/format";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { outreachForm, outreachPausedForm } from "../lib/outreach-draft";
import {
  adding,
  baseLabel,
  codeEntry,
  foldedSender,
  lastRead,
  linkError,
  linkView,
  outreachSenders,
  phoneError,
  senderActions,
  senderFactLines,
  senderStatePart,
  senderUse,
  senderWords,
  unlinked,
  unreadSender,
} from "../lib/outreach";
import { ACCEPT_MODE, labelPart, NEW_NAME, NEW_SOCKET, SENDER_PHONE, SENDER_SOCKET, peerPart, type AcceptMode } from "../lib/outreach-parts";
import { acceptIsHeld, acceptModeOf, acceptPeerOf, createOutreachScreen, useOutreachScreen, type OutreachActionKey, type OutreachScreen } from "../lib/outreach-screen";
import { PAGE } from "../lib/settings-pages/outreach";
import { PageView, type FormWords } from "./form/page";
import { ChoiceSelectRow, ChoiceSelectSurface, type ChoiceSelectOption } from "./form/choice-select";
import { OpenRow } from "./form/open-row";
import { SwitchRow, TextRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { Banner, Chip } from "./ui";
import "./OutreachSettings.css";

/** The words Outreach's form failures are said in: today's two sentences; one banner for the page names the same line. */
export const OUTREACH_WORDS: FormWords & { readFailedPage: string } = {
  readFailed: "Outreach settings can't be read.",
  readFailedPage: "Outreach settings can't be read.",
  saveFailed: "Outreach wasn't saved:",
  readUnchanged: "Nothing was changed.",
  saveUnchanged: "Nothing was changed.",
};

const isLocalRoute = (s: SenderRoute): boolean => !!s && typeof s === "object" && "local" in s;

/**
 * A local field's kit row over its binding: the binding's own words and value, with the screen's sentence as its problem, so
 * the kit row draws the sentence as the field's problem line and its box is aria-invalid and described by it (W1).
 * The original binding stays problem-free, so a local box never dirties or blocks the staged form.
 */
const withProblem = <P,>(p: PartBinding<P>, problem: () => string | null): PartBinding<P> => ({ ...p, problem });

/** One thing the sender says about itself: a row to read. */
const Fact = (p: { label: string; mark?: string; mono?: boolean; children: JSX.Element }): JSX.Element => (
  <div class="form-row" data-item={p.mark}>
    <div class="form-row-text">
      <span class="form-row-label">{p.label}</span>
    </div>
    <div class="form-row-control">
      <span class="form-row-value" classList={{ "input-mono": p.mono === true }}>
        {p.children}
      </span>
    </div>
  </div>
);

/** The screen's bespoke editors, by the page's editor names: each over the form its fields come from. */
export type OutreachEditors = {
  senders: (p: EditorProps<"outreach.sender" | "outreach.numbers" | "outreach.labels">) => JSX.Element;
  "accept-from": (p: EditorProps<"outreach.accept-from">) => JSX.Element;
};

/** The screen's own parts over its forms: views, editors and the button bindings, over the shared factory. */
export function screenOver(forms: readonly FormStatus[], t: Transport = pageTransport) {
  const sc: OutreachScreen = createOutreachScreen(forms, t, solidCells);
  const staged = sc.staged;
  const now = () => Date.now();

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

  const running = () => {
    const p = linkView()?.phase;
    return p === "starting" || p === "waiting";
  };

  /** Under the open sender's buttons: linking a phone (QR, pairing code), how it ended, what an unlink said. */
  const linkPanel = (i: () => OutreachInfo): JSX.Element => {
    const acts = () => senderActions(i());
    const v = () => linkView();
    const shown = () => sc.here() && (running() || v()?.phase === "linked" || v()?.phase === "ended" || unlinked() !== null);
    return (
      <Show when={shown()}>
        <div class="form-stack outreach-link">
          <Show when={running() && v()}>
            {(view) => (
              <div class="form-stack" role="group" aria-label="Linking a phone">
                <Show
                  when={view().mode === "code"}
                  fallback={
                    <div data-item="outreach.link-phone#qr">
                      <Show when={qr()} fallback={<p class="field-hint">Waiting for the sender's QR code…</p>}>
                        {(q) => (
                          <svg class="outreach-link-qr" role="img" aria-label="QR code to link this number's WhatsApp to the sender" viewBox={`0 0 ${q().size} ${q().size}`} shape-rendering="crispEdges">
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
                        <p class="outreach-link-code" aria-label={`Pairing code ${code().split("").join(" ")}`}>
                          {code().length === 8 ? `${code().slice(0, 4)}-${code().slice(4)}` : code()}
                        </p>
                      )}
                    </Show>
                  </div>
                </Show>
                <div>
                  <p class="outreach-link-steps" data-item="outreach.link-phone#how">
                    {view().mode === "code"
                      ? `On the phone with the number ending ${view().phoneTail ?? ""}, open WhatsApp → Settings → Linked devices → Link a Device → Link with phone number instead, and type this code.`
                      : "On the phone, open WhatsApp → Settings → Linked devices → Link a Device, and scan this code."}
                  </p>
                  <p class="field-hint" data-item="outreach.link-phone#private">
                    {view().mode === "code" ? "Keep this code private: it links your number." : "A new code replaces this one now and then, until it expires. Keep it private: it links your number."}
                  </p>
                </div>
                <div class="form-actions">
                  <ButtonRow action={sc.actions["outreach.link-phone#cancel"]!} />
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
                  action={<Show when={acts().link}><ButtonRow action={sc.actions["outreach.link-phone#try-again"]!} /></Show>}
                />
              </div>
            )}
          </Show>
          <Show when={unlinked()}>{(said) => <div data-item="outreach.unlink#unlinked"><Banner tone="info" title={said()} /></div>}</Show>
        </div>
      </Show>
    );
  };

  /** The phone's number a pairing code is for. */
  const pairForm = (i: () => OutreachInfo): JSX.Element => {
    const acts = () => senderActions(i());
    return (
      <Show when={acts().link && !running() && codeEntry()}>
        <form
          class="outreach-pair"
          onSubmit={(e) => {
            e.preventDefault();
            void sc.actions["outreach.link-phone#get-code"]!.press(() => Promise.resolve(true));
          }}
        >
          <div data-item="outreach.link-phone#input">
            <TextRow field={withProblem(staged.part("outreach.sender", SENDER_PHONE), phoneError)} copy={{
                placeholder: "15550001234",
                // The problem says the same: one of the two shows.
                get hint() {
                  return phoneError() ? undefined : "Country code first, digits only: 7 to 15.";
                },
              }} />
          </div>
          <div class="form-actions">
            <ButtonRow action={sc.actions["outreach.link-phone#get-code"]!} />
            <button
              type="button"
              class="button button-ghost"
              data-local="Cancel"
              data-item="outreach.link-phone#cancel-code"
              disabled={sc.cancelCodeButton.disabled() !== null && !sc.cancelCodeButton.saving()}
              aria-disabled={sc.cancelCodeButton.disabled() !== null && sc.cancelCodeButton.saving() ? "true" : undefined}
              onClick={() => {
                if (sc.cancelCodeButton.disabled() !== null) return;
                void sc.cancelCodeButton.press();
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      </Show>
    );
  };

  /** One sender's insides, the open row's: its state in a sentence, its label, its facts, its buttons, the linking. */
  const senderBody = (id: string, i: () => OutreachInfo): JSX.Element => {
    const acts = () => senderActions(i());
    const facts = () => senderFactLines(i().sender, now());
    const socketOf = () => sc.entries().find((e) => e.id === id)?.socket;
    const controlFailed = () => (["outreach.reconnect", "outreach.pause-sender", "outreach.pause-sender#resume", "outreach.start-sender"] as const).some((a) => sc.actions[a].error() !== null);
    return (
      <>
        <div data-item={i().sender.state === "unreachable" ? "outreach.sender#not-answering" : undefined}>
          <p class="outreach-state" role="status">
            {senderWords(i().sender, now(), sc.here()).text}
          </p>
        </div>
        <div data-item="outreach.labels">
          <TextRow
            field={staged.part("outreach.labels", labelPart(id))}
            copy={{ hint: "A short name for this number, like Office. Never the number itself.", placeholder: baseLabel(id, i().peers) }}
          />
        </div>
        <Show when={id === "local" && isLocalRoute(sc.draftSender())}>
          <div data-item="outreach.sender">
            <TextRow field={staged.part("outreach.sender", SENDER_SOCKET)} copy={{ hint: "Default: the sender's own (sova/whatsapp/sender.sock)" }} />
          </div>
        </Show>
        <Show when={socketOf()}>
          {(socket) => <Fact label="Socket" mono>{socket()}</Fact>}
        </Show>
        <Index each={facts()}>
          {(f) => <Fact label={f().label} mark={`outreach.sender#${f().part}`}>{f().value}</Fact>}
        </Index>
        <Show when={sc.here() || acts().reconnect}>
          <div class="form-actions outreach-sender-actions" data-item={controlFailed() ? "outreach.sender#control-failed" : undefined}>
            <Show when={acts().reconnect}>
              <ButtonRow
                action={sc.actions["outreach.reconnect"]!}
                hint="Reconnect tries to connect once now; it doesn't count against the automatic limit."
                confirmCopy={{ confirm: "Reconnect Anyway", cancel: "Cancel", parts: { yes: "anyway", cancel: "cancel", question: "confirm" } }}
              />
            </Show>
            <Show when={acts().start}>
              <ButtonRow action={sc.actions["outreach.start-sender"]!} />
              <span class="field-hint">
                Start runs <code>systemctl --user start {i().unit?.name}</code> once. Sova never restarts or stops it.
              </span>
            </Show>
            <div class="outreach-link-actions" data-item={sc.linkActionErrors() || linkError() ? "outreach.link-phone#failed" : undefined}>
              <Show when={sc.here() && acts().link && !running() && !codeEntry()}>
                <ButtonRow action={sc.actions["outreach.link-phone"]!} hint="Link a Phone shows a QR code to scan from WhatsApp on the phone." />
                <ButtonRow action={sc.actions["outreach.link-phone#pairing-code"]!} />
              </Show>
              <Show when={acts().pause === "pause"}>
                <ButtonRow action={sc.actions["outreach.pause-sender"]!} hint="Pause refuses every send through this sender, from every host, until you resume it. The connection stays up." />
              </Show>
              <Show when={acts().pause === "resume"}>
                <ButtonRow action={sc.actions["outreach.pause-sender#resume"]!} hint="Resume lets sends through this sender go again, from every host it accepts." />
              </Show>
              <Show when={acts().unlink}>
                <ButtonRow
                  action={sc.actions["outreach.unlink"]!}
                  part="open"
                  label="Unlink This Number"
                  look="destructive"
                    confirmCopy={{ confirm: "Unlink Number", cancel: "Cancel" }}
                />
              </Show>
              <Show when={linkError()}>{(err) => <span class="field-error" role="alert">{err()}</span>}</Show>
            </div>
            <Show when={id.startsWith("local:")}>
              <button
                type="button"
                class="button"
                data-local="Remove Number"
                data-item="outreach.numbers#remove"
                disabled={sc.removeStagedButton(id).disabled() !== null && !sc.removeStagedButton(id).saving()}
                aria-disabled={sc.removeStagedButton(id).disabled() !== null && sc.removeStagedButton(id).saving() ? "true" : undefined}
                onClick={() => {
                  if (sc.removeStagedButton(id).disabled() !== null) return;
                  void sc.removeStagedButton(id).press();
                }}
              >
                Remove Number
              </button>
              <Show
                when={routeEntryId(sc.draftSender()) === id}
                fallback={<span class="field-hint">Remove takes it off this list when you save. Its sender and its linked phone stay as they are.</span>}
              >
                <span class="field-hint" data-item="outreach.numbers#remove-default">
                  It is the default: make another number the default first.
                </span>
              </Show>
            </Show>
          </div>
        </Show>
        {pairForm(i)}
        {linkPanel(i)}
      </>
    );
  };

  // ---- views ----

  const views: Record<string, () => JSX.Element> = {
    "defaults-extra": () => (
      <Show when={sc.info()}>
        {(i) => (
          <div class="form-stack">
            <Show when={i().sandboxWarning}>
              {(w) => (
                <div data-item="outreach.sender#sandbox">
                  <Banner tone="warn" title={w()} />
                </div>
              )}
            </Show>
            <Show when={(i().protected ?? []).length > 0}>
              <div class="form-list">
                <div class="form-row form-row-wide" data-item="outreach.sender#protected-paths">
                  <div class="form-row-text">
                    <span class="form-row-label">Protected paths</span>
                    <span class="form-row-hint">Hidden from the Overseer's file tools:</span>
                  </div>
                  <ul class="outreach-protected">
                    <For each={i().protected}>{(p) => <li class="input-mono">{p}</li>}</For>
                  </ul>
                </div>
              </div>
            </Show>
            <p class="form-lead" data-item="outreach.sender#history-warning">
              Links you send stay in your own WhatsApp chat history:{" "}
              anyone with your phone can open them. Installing a sender: <span class="text-mono">docs/outreach/whatsapp.md</span>.
            </p>
          </div>
        )}
      </Show>
    ),
  };

  // ---- editors ----

  type Row = ReturnType<OutreachScreen["entries"]>[number];
  /** The senders drawn: the list's, and the open one when the list lacks it (it couldn't be read, or is still asked for). */
  const rowsNow = (): Row[] => {
    const senders = sc.entries();
    const id = sc.selected();
    const i = sc.info();
    if (!id || !i || senders.some((e) => e.id === id)) return senders;
    // Taken off in the draft: it goes at once, before the next one's state is read.
    if (id.startsWith("local:") && (i.file.numbers ?? []).some((n) => `local:${n.id}` === id)) return senders;
    const open: Row = { id, where: id.startsWith("peer:") ? "peer" : "local", label: baseLabel(id, i.peers), status: i.sender, chosen: false };
    // Where the list will have it, this host first: a row that moves when the list arrives loses the focus in it.
    return id === "local" ? [open, ...senders] : [...senders, open];
  };
  /** Each row by a key that stays while the list is read again, so an open row keeps its boxes and its focus. */
  const keysNow = (): string[] => rowsNow().map((e, n, all) => (all.findIndex((x) => x.id === e.id) === n ? e.id : `${e.id} ${n}`));
  const rowOf = (key: string): Row | undefined => rowsNow()[keysNow().indexOf(key)];
  const isOpen = (key: string) => key === sc.selected() && foldedSender() !== key && rowOf(key)?.unsaved !== true;

  const senderRow = (key: string, i: () => OutreachInfo): JSX.Element => {
    const found = createMemo(() => rowOf(key));
    return (
      <Show when={found()}>
        {(e) => {
          // By value: the row is a new object with each list, and the open one's insides are built again only for another sender.
          const id = createMemo(() => e().id);
          const status = () => (e().id === sc.selected() && i().sender) || e().status;
          const words = () => senderWords(status(), now(), e().where === "local");
          const picked = () => routeEntryId(sc.draftSender()) === e().id;
          // Its state isn't known while the list isn't read: nothing is said about it.
          const missing = () => !e().unread && e().where === "local" && status().state === "unreachable" && e().id !== sc.selected();
          // Folded: what it is, or why it isn't usable. Open, its own sentence and facts say so.
          const quiet = () => (e().unread ? "" : missing() ? "No sender answers on this host." : status().state === "unreachable" ? (status().why ?? "Not reachable.") : [status().me, senderUse(status())].filter(Boolean).join(" · "));
          const mark = () => (quiet() && (missing() || status().state === "unreachable") ? "outreach.sender#not-answering" : undefined);
          const changed = () => staged.part("outreach.labels", labelPart(e().id)).dirty() || (e().id === "local" && isLocalRoute(sc.draftSender()) && staged.part("outreach.sender", SENDER_SOCKET).dirty());
          const row = `outreach-sender-${key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          const chips = () => (
            <>
              <Show when={picked()}>
                <span class="chip">Default</span>
              </Show>
              <Show when={!missing() && !e().unsaved && !e().unread}>
                <Chip tone={words().tone}>{words().chip}</Chip>
              </Show>
            </>
          );
          return (
            <div data-item="outreach.sender#row">
              <Show
                when={e().unsaved}
                fallback={
                  <div data-item={isOpen(key) ? `outreach.sender#${senderStatePart(i().sender)}` : "outreach.sender#manage"}>
                    <OpenRow
                      id={row}
                      label={sc.labelFor(e().id)}
                      tag={chips()}
                      hint={
                        unreadSender() === e().id ? (
                          <span class="field-error" role="alert" data-item="outreach.sender#unreadable">
                            This sender can't be read. Press it again to retry.
                          </span>
                        ) : !isOpen(key) && quiet() ? (
                          <span data-item={mark()}>{quiet()}</span>
                        ) : undefined
                      }
                      changed={changed()}
                      open={isOpen(key)}
                      busy={sc.manageButton(e().id).disabled() !== null}
                      onToggle={() => sc.toggleSender(key)}
                    >
                      {senderBody(id(), i)}
                    </OpenRow>
                  </div>
                }
              >
                <OpenRow
                  id={row}
                  label={sc.labelFor(e().id)}
                  tag={chips()}
                  hint={
                    <span data-item="outreach.numbers#pending">
                      Added when you save. <span class="text-mono">{e().socket}</span>
                    </span>
                  }
                  end={
                    <button
                      type="button"
                      class="button button-sm"
                      data-local="Remove Unsaved Number"
                      data-item="outreach.numbers#remove-unsaved"
                      disabled={sc.removeUnsavedButton(e().id).disabled() !== null && !sc.removeUnsavedButton(e().id).saving()}
                      aria-disabled={sc.removeUnsavedButton(e().id).disabled() !== null && sc.removeUnsavedButton(e().id).saving() ? "true" : undefined}
                      onClick={() => {
                        if (sc.removeUnsavedButton(e().id).disabled() !== null) return;
                        void sc.removeUnsavedButton(e().id).press();
                      }}
                    >
                      Remove Number
                    </button>
                  }
                />
              </Show>
            </div>
          );
        }}
      </Show>
    );
  };

  /** The default sender as one select: each sender, Off, and the draft's own choice when the list doesn't hold it. */
  const defaultRow = (senderField: FieldBinding<SenderRoute>): JSX.Element => {
    const valueOf = (id: string): SenderRoute => {
      const now = sc.draftSender();
      return id === "off" ? "off" : id === "local" ? (isLocalRoute(now) ? now : { local: {} }) : id.startsWith("local:") ? { number: { id: id.slice("local:".length) } } : { via: { nodeId: id.slice("peer:".length) } };
    };
    const markOf = (id: string) => `outreach.sender#${id === "off" ? "off" : id === "local" ? "this-host" : id.startsWith("peer:") ? "peer" : "number"}`;
    const options = createMemo(
      () => {
        const now = sc.draftSender();
        const chosen = now === "off" ? "off" : (routeEntryId(now) ?? "off");
        const ids = [...new Set([...rowsNow().map((e) => e.id), ...(chosen === "off" ? [] : [chosen]), "off"])];
        return ids.map((id): ChoiceSelectOption => ({ key: id, mark: markOf(id), label: id === "off" ? "Off" : sc.labelFor(id), selected: id === chosen }));
      },
      undefined,
      { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
    );
    const field: FieldBinding<SenderRoute> = {
      ...senderField,
      problem: () => (sc.defaultRemoved() ? sc.problemText() : null),
    };
    return (
      <div class="form-list" data-item={sc.defaultRemoved() ? "outreach.sender#default-removed" : sc.draftSender() === "off" ? "outreach.sender#state-off" : undefined}>
        <ChoiceSelectSurface
          field={field}
          options={options}
          onPick={(id) => senderField.pick(valueOf(id))}
          hint={() =>
            sc.draftSender() === "off"
              ? "Nothing is sent from this host."
              : "The default sends for every organization that doesn't pick its own number in its settings. A message never moves to another number."
          }
        />
      </div>
    );
  };

  const editors: OutreachEditors = {
    senders: (p: EditorProps<"outreach.sender" | "outreach.numbers" | "outreach.labels">) => (
      <Show when={sc.info()}>
        {(i) => {
          const nameIssue = () => (staged.part("outreach.numbers", NEW_NAME).text() ? problemOf(NUMBER_NAME_RULE, staged.part("outreach.numbers", NEW_NAME).text()) : null);
          const socketIssue = () => problemOf(SOCKET_RULE, staged.part("outreach.numbers", NEW_SOCKET).text());
          /** The form's problem, unless the default's row or the open sender's own box already says it. */
          const listProblem = () => {
            const said = sc.problemText();
            const id = sc.selected();
            if (!said || sc.defaultRemoved()) return null;
            if (id && isOpen(id) && (staged.part("outreach.labels", labelPart(id)).problem() || (id === "local" && staged.part("outreach.sender", SENDER_SOCKET).problem()))) return null;
            return said;
          };
          return (
            <div class="form-stack" role="group" aria-label="Sender">
              <Show when={i().problem}>
                {(p) => (
                  <div data-item="outreach.sender#file-ignored">
                    <Banner tone="warn" title={`outreach.json is ignored until it is fixed: ${p()}`} />
                  </div>
                )}
              </Show>
              {defaultRow(p.fields["outreach.sender"] as FieldBinding<SenderRoute>)}
              <Show when={keysNow().length > 0}>
                <div class="form-list" role="group" aria-label="Senders">
                  <For each={keysNow()}>{(key) => senderRow(key, i)}</For>
                </div>
              </Show>
              <Show when={outreachSenders().loading && rowsNow().length === 0}>
                <p class="form-empty" data-item="frame:outreach#loading">
                  Asking this host and its peers for their senders…
                </p>
              </Show>
              <Show when={outreachSenders().error}>
                <p class="field-error" data-item="outreach.sender#list-unreadable">
                  The list of senders can't be read. Check Again to retry.
                </p>
              </Show>
              <Show when={listProblem()}>{(said) => <p class="field-error" data-item={sc.problemMark()}>{said()}</p>}</Show>
              <div class="form-actions" data-item={sc.actions["outreach.check"].error() ? "outreach.sender#control-failed" : undefined}>
                <Show when={!adding()}>
                  <button
                    type="button"
                    class="button"
                    data-local="Add a Number"
                    data-item="outreach.numbers#add"
                    disabled={sc.addOpenButton.disabled() !== null && !sc.addOpenButton.saving()}
                    aria-disabled={sc.addOpenButton.disabled() !== null && sc.addOpenButton.saving() ? "true" : undefined}
                    onClick={() => {
                      if (sc.addOpenButton.disabled() !== null) return;
                      void sc.addOpenButton.press();
                    }}
                  >
                    Add a Number
                  </button>
                </Show>
                {/* Quiet beside Add a Number; alone on its line, a plain button. */}
                <ButtonRow action={sc.actions["outreach.check"]!} look={adding() ? undefined : "quiet"} />
                <span class="field-hint">{`Refreshes every 5 seconds. Last: ${lastRead() ? stampTime(lastRead(), now()) : "…"}.`}</span>
              </div>
              <Show when={adding()}>
                <div class="form-group" role="group" aria-labelledby="outreach-add-title" data-item="outreach.numbers">
                  <span class="form-legend" id="outreach-add-title">Add a Number</span>
                  <p class="field-hint" data-item="outreach.numbers#about">
                    Another sender on this host, one number each: its own SOVA_WA_HOME and socket. The guide to running a second number: <span class="text-mono">docs/outreach/whatsapp.md</span>.
                  </p>
                  <div class="form-stack">
                    <div class="form-list">
                      <TextRow field={withProblem(staged.part("outreach.numbers", NEW_NAME), nameIssue)} copy={{ placeholder: "sales" }} />
                      <TextRow field={withProblem(staged.part("outreach.numbers", NEW_SOCKET), socketIssue)} copy={{ hint: "Absolute, like …/sova/whatsapp-sales/sender.sock" }} />
                    </div>
                    <div class="form-actions">
                      <button
                        type="button"
                        class="button"
                        data-local="Add Number"
                        data-item="outreach.numbers#stage"
                        disabled={sc.stageAddButton.disabled() !== null && !sc.stageAddButton.saving()}
                        aria-disabled={sc.stageAddButton.disabled() !== null && sc.stageAddButton.saving() ? "true" : undefined}
                        onClick={() => {
                          if (sc.stageAddButton.disabled() !== null) return;
                          void sc.stageAddButton.press();
                        }}
                      >
                        Add Number
                      </button>
                      <button
                        type="button"
                        class="button button-ghost"
                        data-local="Cancel"
                        data-item="outreach.numbers#cancel"
                        disabled={sc.cancelAddButton.disabled() !== null && !sc.cancelAddButton.saving()}
                        aria-disabled={sc.cancelAddButton.disabled() !== null && sc.cancelAddButton.saving() ? "true" : undefined}
                        onClick={() => {
                          if (sc.cancelAddButton.disabled() !== null) return;
                          void sc.cancelAddButton.press();
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </Show>
            </div>
          );
        }}
      </Show>
    ),

    "accept-from": (p: EditorProps<"outreach.accept-from">) => (
      <Show when={sc.info()}>
        {(i) => {
          const field = p.fields["outreach.accept-from"] as FieldBinding<unknown>;
          const list = () => field.value();
          const mode = acceptModeOf(p.part("outreach.accept-from", ACCEPT_MODE), field);
          const held = () => acceptIsHeld(field);
          /** Every peer, and any the saved list names that this host no longer sees. */
          const peers = createMemo(() => [...new Set([...i().peers.map((x) => x.nodeId), ...(Array.isArray(list()) ? (list() as string[]) : [])])], undefined, { equals: (a, b) => a.join("\n") === b.join("\n") });
          const peerField = (id: string) => acceptPeerOf(p.part("outreach.accept-from", peerPart(id, i().peers.find((x) => x.nodeId === id)?.label ?? id)), field);
          const localDefault = () => {
            const s = sc.draftSender();
            return !!s && typeof s === "object" && ("local" in s || "number" in s);
          };
          return (
            <Show when={localDefault()}>
              <div class="form-list" data-item="outreach.accept-from">
                <ChoiceSelectRow
                  field={mode}
                  copy={{ as: "select", choices: { none: { label: "No other host" }, some: { label: "These peers" }, all: { label: "All peers" } } } as RowCopy<AcceptMode>}
                />
                <Show when={mode.value() === "some"}>
                  <div class="outreach-accept" data-item="outreach.accept-from#peer">
                    <For each={peers()}>{(id) => <SwitchRow field={peerField(id)} />}</For>
                    <Show when={held()}>
                      <p class="outreach-accept-none" role="status">
                        {peers().length === 0 ? "This host has no peers yet." : "Turn on a peer."} Until then it stays on {list() === "all" ? "All peers" : "No other host"}.
                      </p>
                    </Show>
                  </div>
                </Show>
              </div>
            </Show>
          );
        }}
      </Show>
    ),
  };

  const screen = { views, editors, actions: sc.actions, source: sc };
  SCREENS.set(staged, screen);
  return screen;
}

/** Each form's screen parts, by its form: an editor finds its form's parts here. */
const SCREENS = new WeakMap<FormStatus, ReturnType<typeof screenOver>>();
const screenOf = (f: { form: FormStatus }): ReturnType<typeof screenOver> => {
  const form = f.form;
  return SCREENS.get(form) ?? screenOver([form]);
};

const ACCEPT_EDITOR = "accept-from";
const SCREEN = screenOver([outreachForm, outreachPausedForm]);
/** The screen's declared actions: PageView gets them so a visit's end clears an open confirm or error (Kit 92/110). */
export const OUTREACH_ACTIONS: Readonly<Record<OutreachActionKey, ButtonBinding>> = SCREEN.source.actions;
/** Outreach's own parts that save nothing, by the page's view names. */
export const OUTREACH_VIEWS = SCREEN.views;
/** Outreach's bespoke editors, by the page's editor names: each over the form its fields come from. */
export const OUTREACH_EDITORS: OutreachEditors = {
  senders: (p) => screenOf(p.fields["outreach.sender"]).editors.senders(p),
  "accept-from": (p) => screenOf(p.fields["outreach.accept-from"]).editors[ACCEPT_EDITOR](p),
};

/**
 * Settings → Outreach (tab id `outreach`, §app.settings-dialog/outreach): the numbers this host can send from,
 * the default picked in one select, Off with them; Add a Number, each number's label, and, when the default is here,
 * which peers may send through it; all staged for the dialog's Save Changes. Each number is a row that opens in place,
 * one at a time (the default at first): its state, read again every few seconds while the page is open, its controls, Check Again, this host's
 * Pause all sending (at once), the protected paths, and the note that sent links stay in the operator's own chat
 * history. Drawn by the Settings kit from its page (src/lib/settings-pages/outreach.ts) over its two forms
 * (src/lib/outreach-draft.ts).
 */
export function OutreachSettingsSection() {
  // The screen's own wiring (open/close, the deferred follows, the 5 s read) runs through the shared hook.
  useOutreachScreen(SCREEN.source);
  return <PageView page={PAGE} forms={[outreachForm, outreachPausedForm]} words={OUTREACH_WORDS} views={OUTREACH_VIEWS} editors={OUTREACH_EDITORS} actions={OUTREACH_ACTIONS} />;
}
