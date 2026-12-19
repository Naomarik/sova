import { createEffect, createMemo, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import { problemOf } from "../../shared/form-rules";
import { routeEntryId, type LocalNumber, type OutreachInfo, type SenderEntry, type SenderLinkView, type SenderRoute } from "../../shared/outreach";
import { NUMBER_NAME_RULE, SOCKET_RULE } from "../../shared/outreach-limits";
import type { ActionBinding, EditorProps, FormBinding, PartBinding, PartSpec, Transport } from "../../shared/settings-kit";
import { encodeQr } from "../lib/qr";
import { stampTime } from "../lib/format";
import { outreachInfo } from "../lib/outreach";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { outreachForm, outreachPausedForm } from "../lib/outreach-draft";
import {
  BLOCKED_RECONNECT_QUESTION,
  UNLINK_QUESTION,
  UNLINK_WORD,
  adding,
  baseLabel,
  codeEntry,
  confirmBlocked,
  lastRead,
  linkError,
  linkView,
  newNumberProblem,
  numberWords,
  outreachSenders,
  phoneError,
  senderActions,
  senderFactLines,
  senderStatePart,
  senderUse,
  senderWords,
  unlinked,
  unlinkConfirming,
} from "../lib/outreach";
import { ACCEPT_MODE, labelPart, NEW_NAME, NEW_SOCKET, SENDER_PHONE, SENDER_SOCKET, SENDER_UNLINK_CONFIRM, peerPart } from "../lib/outreach-parts";
import { createOutreachLive, createOutreachScreen, offWhen, type OutreachScreen } from "../lib/outreach-screen";
import { PAGE } from "../lib/settings-pages/outreach";
import { PageView, type FormWords } from "./form/page";
import { CompositeChoice, type CompositeOption } from "./form/composite-choice";
import { ButtonRow, ChoiceRow, SwitchRow, TextRow } from "./form/rows";
import { Banner, Chip } from "./ui";

/** The words Outreach's form failures are said in: today's two sentences; one banner for the page names the same line. */
export const OUTREACH_WORDS: FormWords & { readFailedPage: string } = {
  readFailed: "Outreach settings can't be read.",
  readFailedPage: "Outreach settings can't be read.",
  saveFailed: "Outreach wasn't saved:",
  readUnchanged: "Nothing was changed.",
  saveUnchanged: "Nothing was changed.",
};

/** One number's heading: its label and, when known, its number. */
const headingOf = (label: string, me?: string): string => numberWords({ label, me });
const isLocalRoute = (s: SenderRoute): boolean => !!s && typeof s === "object" && "local" in s;

/** The screen's own parts over its forms: views, editors and the button bindings, over the shared factory. */
export function screenOver(forms: readonly FormBinding<any>[], t: Transport = pageTransport) {
  const sc: OutreachScreen = createOutreachScreen(forms, t, solidCells);
  const staged = sc.staged;
  const partOf = <P,>(id: string, spec: PartSpec<any, P>): PartBinding<P> => staged.part(id as never, spec as never) as unknown as PartBinding<P>;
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

  const linkBlock = (): JSX.Element => (
    <Show when={sc.info()}>
      {(i) => {
        const acts = () => senderActions(i());
        const v = () => linkView();
        const running = () => {
          const p = v()?.phase;
          return p === "starting" || p === "waiting";
        };
        const show = () => {
          const id = sc.selected() ?? "";
          if (!(id === "local" || id.startsWith("local:"))) return false;
          return acts().link || acts().unlink || running() || v()?.phase === "linked" || v()?.phase === "ended" || codeEntry() || unlinkConfirming() || unlinked() !== null || linkError() !== null || sc.linkActionErrors();
        };
        return (
          <Show when={show()}>
            <div data-item={sc.linkActionErrors() || linkError() ? "outreach.link-phone#failed" : undefined}>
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
                      <ButtonRow action={sc.actions["outreach.link-phone#cancel"]!} look="quiet" />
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
              <Show when={acts().link && !running()}>
                <Show
                  when={codeEntry()}
                  fallback={
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.link-phone"]!} />
                      <ButtonRow action={sc.actions["outreach.link-phone#pairing-code"]!} look="quiet" />
                      <span class="field-hint">Shows a QR code to scan from WhatsApp on the phone.</span>
                    </div>
                  }
                >
                  <form
                    class="stack stack-2 sender-link-phone"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sc.actions["outreach.link-phone#get-code"]!.press(() => Promise.resolve(true));
                    }}
                  >
                    <div data-item="outreach.link-phone#input">
                      <TextRow field={partOf("outreach.sender", SENDER_PHONE)} copy={{ placeholder: "15550001234", hint: "Country code first, digits only: 7 to 15." }} />
                    </div>
                    <Show when={phoneError()}>{(err) => <span class="field-error" role="alert" data-item="outreach.link-phone#problems">{err()}</span>}</Show>
                    <div class="outreach-actions">
                      <ButtonRow action={sc.actions["outreach.link-phone#get-code"]!} />
                      <ButtonRow action={sc.actions["outreach.link-phone#cancel-code"]!} look="quiet" />
                    </div>
                  </form>
                </Show>
              </Show>
              <Show when={acts().unlink}>
                <Show
                  when={unlinkConfirming()}
                  fallback={
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.unlink#open"]!} look="destructive" />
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
                            <TextRow field={partOf("outreach.sender", SENDER_UNLINK_CONFIRM)} />
                          </div>
                        </span>
                      }
                      action={
                        <span class="outreach-actions">
                          <ButtonRow action={sc.actions["outreach.unlink"]!} look="destructive" />
                          <ButtonRow action={sc.actions["outreach.unlink#cancel"]!} look="quiet" />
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
      <Show when={sc.info()}>
        {(i) => (
          <>
            <Show when={sc.defaultRemoved()}>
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
    senders: (p: EditorProps<"outreach.sender" | "outreach.numbers">) => (
      <Show when={sc.info()}>
        {(i) => {
          type Row = SenderEntry & { unsaved?: true };
          const entriesNow = () => sc.entries() as Row[];
          const picked = (e: Row) => routeEntryId(sc.draftSender()) === e.id;
          const choiceMark = (e: Row) => (e.where === "peer" ? "outreach.sender#peer" : e.id === "local" ? "outreach.sender#this-host" : "outreach.sender#number");
          const rowWords = (e: Row) => {
            const s = (e.id === sc.selected() && i().sender) || e.status;
            return senderWords(s, now(), e.where === "local");
          };
          const missing = (e: Row) => e.where === "local" && ((e.id === sc.selected() && i().sender) || e.status).state === "unreachable" && e.id !== sc.selected();
          const factText = (e: Row) => {
            const s = (e.id === sc.selected() && i().sender) || e.status;
            return e.unsaved ? "Added when you save." : missing(e) ? "No sender answers on this host." : s.state === "unreachable" ? (s.why ?? "Not reachable.") : (senderUse(s) ?? "");
          };
          const factMark = (e: Row) => {
            const s = (e.id === sc.selected() && i().sender) || e.status;
            return e.unsaved ? "outreach.numbers#pending" : missing(e) || s.state === "unreachable" ? "outreach.sender#not-answering" : undefined;
          };
          const senderField = p.fields["outreach.sender"];
          type Opt = CompositeOption<SenderRoute>;
          const valueOf = (e: Row): SenderRoute =>
            e.id === "local" ? (isLocalRoute(sc.draftSender()) ? sc.draftSender() : { local: {} }) : e.id.startsWith("local:") ? { number: { id: e.id.slice("local:".length) } } : { via: { nodeId: e.id.slice("peer:".length) } };
          const optionsNow = (): Opt[] => {
            const rows = entriesNow().map((e): Opt => ({
              key: e.id === "local" ? "this-host" : e.where === "peer" ? `peer-${e.id.slice("peer:".length)}` : `number-${e.id.slice("local:".length)}`,
              label: sc.labelFor(e.id),
              ...(picked(e) ? { badge: "Default" } : {}),
              is: (v) => v !== undefined && routeEntryId(v) === e.id,
              value: valueOf(e),
            }));
            rows.push({
              key: "off",
              label: "Off",
              ...(sc.draftSender() === "off" ? { badge: "Default" } : {}),
              is: (v) => v === "off",
              value: "off",
            });
            return rows;
          };
          const nameIssue = () => (partOf("outreach.numbers", NEW_NAME).text() ? problemOf(NUMBER_NAME_RULE, partOf("outreach.numbers", NEW_NAME).text()) : null);
          const socketIssue = () => problemOf(SOCKET_RULE, partOf("outreach.numbers", NEW_SOCKET).text());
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
              <CompositeChoice field={senderField} options={optionsNow()} legend="Default sender" />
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
                                <span class="public-links-choice-name">{sc.labelFor(e.id)}</span>
                                <Show when={((e.id === sc.selected() && i().sender) || e.status).me}>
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
                        <Show when={!e.unsaved && e.id !== sc.selected()}>
                          <span class="sender-row-manage" data-item="outreach.sender#manage">
                            <button
                              type="button"
                              class="button button-ghost"
                              data-local="Manage"
                              aria-label={`Manage ${sc.labelFor(e.id)}`}
                              disabled={sc.manageButton(e.id).disabled() !== null && !sc.manageButton(e.id).saving()}
                              aria-disabled={sc.manageButton(e.id).disabled() !== null && sc.manageButton(e.id).saving() ? "true" : undefined}
                              onClick={() => {
                                if (sc.manageButton(e.id).disabled() !== null) return;
                                void sc.manageButton(e.id).press();
                              }}
                            >
                              Manage
                            </button>
                          </span>
                        </Show>
                        <Show when={e.unsaved}>
                          <span class="sender-row-manage" data-item="outreach.numbers#remove-unsaved">
                            <button
                              type="button"
                              class="button button-ghost"
                              data-local="Remove Unsaved Number"
                              disabled={sc.removeUnsavedButton(e.id).disabled() !== null && !sc.removeUnsavedButton(e.id).saving()}
                              aria-disabled={sc.removeUnsavedButton(e.id).disabled() !== null && sc.removeUnsavedButton(e.id).saving() ? "true" : undefined}
                              onClick={() => {
                                if (sc.removeUnsavedButton(e.id).disabled() !== null) return;
                                void sc.removeUnsavedButton(e.id).press();
                              }}
                            >
                              Remove Number
                            </button>
                          </span>
                        </Show>
                        <Show when={e.id === "local" && isLocalRoute(sc.draftSender())}>
                          <TextRow field={partOf("outreach.sender", SENDER_SOCKET)} copy={{ placeholder: "Default: the sender's own (sova/whatsapp/sender.sock)" }} />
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
              </ul>
              <Show when={outreachSenders().error}>
                <span class="field-error" data-item="outreach.sender#list-unreadable">
                  The list of senders can't be read. Check Again to retry.
                </span>
              </Show>
              <Show when={sc.problemText()}>{(p) => <span class="field-error" data-item={sc.problemMark()}>{p()}</span>}</Show>
              <Show
                when={adding()}
                fallback={
                  <div class="button-row">
                    <span data-item="outreach.numbers#add">
                      <button
                        type="button"
                        class="button"
                        data-local="Add a Number"
                        disabled={sc.addOpenButton.disabled() !== null && !sc.addOpenButton.saving()}
                        aria-disabled={sc.addOpenButton.disabled() !== null && sc.addOpenButton.saving() ? "true" : undefined}
                        onClick={() => {
                          if (sc.addOpenButton.disabled() !== null) return;
                          void sc.addOpenButton.press();
                        }}
                      >
                        Add a Number
                      </button>
                    </span>
                  </div>
                }
              >
                <div class="sender-add stack-2" data-item="outreach.numbers">
                  <span class="field-label">Add a Number</span>
                  <p class="field-hint" data-item="outreach.numbers#about">
                    Another sender on this host, one number each: its own SOVA_WA_HOME and socket. The guide to running a second number: <code>docs/outreach/whatsapp.md</code>.
                  </p>
                  <TextRow field={partOf("outreach.numbers", NEW_NAME)} copy={{ placeholder: "sales" }} />
                  <Show when={nameIssue()}>{(why) => <span class="field-error">{why()}</span>}</Show>
                  <TextRow field={partOf("outreach.numbers", NEW_SOCKET)} copy={{ placeholder: "Absolute, like …/sova/whatsapp-sales/sender.sock" }} />
                  <Show when={socketIssue()}>{(why) => <span class="field-error">{why()}</span>}</Show>
                  <div class="button-row">
                    <span data-item="outreach.numbers#stage">
                      <button
                        type="button"
                        class="button"
                        data-local="Add Number"
                        disabled={sc.stageAddButton.disabled() !== null && !sc.stageAddButton.saving()}
                        aria-disabled={sc.stageAddButton.disabled() !== null && sc.stageAddButton.saving() ? "true" : undefined}
                        onClick={() => {
                          if (sc.stageAddButton.disabled() !== null) return;
                          void sc.stageAddButton.press();
                        }}
                      >
                        Add Number
                      </button>
                    </span>
                    <span data-item="outreach.numbers#cancel">
                      <button
                        type="button"
                        class="button button-ghost"
                        data-local="Cancel"
                        disabled={sc.cancelAddButton.disabled() !== null && !sc.cancelAddButton.saving()}
                        aria-disabled={sc.cancelAddButton.disabled() !== null && sc.cancelAddButton.saving() ? "true" : undefined}
                        onClick={() => {
                          if (sc.cancelAddButton.disabled() !== null) return;
                          void sc.cancelAddButton.press();
                        }}
                      >
                        Cancel
                      </button>
                    </span>
                  </div>
                </div>
              </Show>
              <p class="note">{`Refreshes every 5 seconds. Last: ${lastRead() ? stampTime(lastRead(), now()) : "…"}.`}</p>
            </fieldset>
          );
        }}
      </Show>
    ),

    manage: () => (
      <Show when={sc.info()}>
        {(i) => {
          const w = () => senderWords(i().sender, now(), sc.here());
          const acts = () => senderActions(i());
          const facts = () => senderFactLines(i().sender, now());
          return (
            <div class="outreach-sender">
              <Show when={sc.selected()} keyed>
                {(id) => (
                  <div class="sender-manage" data-item="outreach.labels">
                    <h4 class="sender-manage-head">{headingOf(sc.labelFor(id), i().sender.me)}</h4>
                    <TextRow
                      field={partOf("outreach.labels", labelPart(id))}
                      copy={{
                        hint: "A short name for this number, like Office. Never the number itself.",
                        placeholder: baseLabel(id, i().peers),
                      }}
                    />
                    <Show when={id.startsWith("local:")}>
                      <div class="outreach-control">
                        <button
                          type="button"
                          class="button button-destructive"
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
              <div data-item={sc.senderActionErrors() ? "outreach.sender#control-failed" : undefined}>
                <Show when={confirmBlocked()}>
                  <div data-item="outreach.reconnect#confirm">
                    <Banner
                      tone="warn"
                      title={BLOCKED_RECONNECT_QUESTION.title}
                      body={BLOCKED_RECONNECT_QUESTION.body}
                      action={
                        <span class="outreach-actions">
                          <ButtonRow action={sc.actions["outreach.reconnect#anyway"]!} look="destructive" />
                          <ButtonRow action={sc.actions["outreach.reconnect#cancel"]!} look="quiet" />
                        </span>
                      }
                    />
                  </div>
                </Show>
                <div class="outreach-controls">
                  <Show when={acts().reconnect && !confirmBlocked()}>
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.reconnect"]!} />
                      <span class="field-hint">Tries to connect once now; doesn't count against the automatic limit.</span>
                    </div>
                  </Show>
                  <Show when={acts().pause === "pause"}>
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.pause-sender"]!} />
                      <span class="field-hint">Refuses every send through this sender, from every host, until you resume it. The connection stays up.</span>
                    </div>
                  </Show>
                  <Show when={acts().pause === "resume"}>
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.pause-sender#resume"]!} />
                      <span class="field-hint">Sends through this sender go again, from every host it accepts.</span>
                    </div>
                  </Show>
                  <Show when={acts().start}>
                    <div class="outreach-control">
                      <ButtonRow action={sc.actions["outreach.start-sender"]!} />
                      <span class="field-hint">
                        Runs <code>systemctl --user start {i().unit?.name}</code> once. Sova never restarts or stops it.
                      </span>
                    </div>
                  </Show>
                  <div class="outreach-control">
                    <ButtonRow action={sc.actions["outreach.check"]!} look="quiet" />
                  </div>
                </div>
              </div>
              {linkBlock()}
            </div>
          );
        }}
      </Show>
    ),

    "accept-from": (p: EditorProps<"outreach.accept-from">) => (
      <Show when={sc.info()}>
        {(i) => {
          const modePart = p.part("outreach.accept-from", ACCEPT_MODE);
          const localDefault = () => {
            const s = sc.draftSender();
            return !!s && typeof s === "object" && ("local" in s || "number" in s);
          };
          return (
            <Show when={localDefault()}>
              <div class="stack-2" data-item="outreach.accept-from">
                <ChoiceRow field={modePart} copy={{ choices: { none: { label: "No other host" }, all: { label: "All peers" } } } as never} />
                <ul class="public-links-accept-list" data-item="outreach.accept-from#peer">
                  <For each={i().peers}>
                    {(peer) => (
                      <li>
                        <SwitchRow field={offWhen(p.part("outreach.accept-from", peerPart(peer.nodeId, peer.label)), () => modePart.value() === "all")} />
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

  const screen = { views, editors, actions: sc.actions, source: sc };
  SCREENS.set(staged, screen);
  return screen;
}

/** Each form's screen parts, by its form: an editor finds its form's parts here. */
const SCREENS = new WeakMap<object, ReturnType<typeof screenOver>>();
const screenOf = (f: { form: unknown }) => {
  const form = f.form as FormBinding<any>;
  return SCREENS.get(form) ?? screenOver([form]);
};

const ACCEPT_EDITOR = "accept-from";
const SCREEN = screenOver([outreachForm, outreachPausedForm]);
/** The screen's declared actions: PageView gets them so a visit's end clears an open confirm or error (Kit 92/110). */
export const OUTREACH_ACTIONS: Readonly<Record<string, ActionBinding>> = SCREEN.source.actions;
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
  // The screen's own wiring: open clears the last visit's state and reads the forms (one shared read), the roster and
  // the link once; every 5 s the sender's state is read again (a link running or not); the roster only when the saved
  // file really changed and the link only when the managed number really changed.
  const live = createOutreachLive(SCREEN.source);
  const savedFile = createMemo(() => JSON.stringify(outreachInfo()?.file ?? null));
  const selectedId = createMemo(() => outreachInfo()?.selected ?? null);
  const linkPhase = createMemo(() => linkView()?.phase ?? null);
  createEffect(on(savedFile, (text) => live.watchFile(text)));
  createEffect(on(selectedId, (id) => void live.watchSelected(id)));
  createEffect(on(linkPhase, (phase) => live.scheduleLinkPoll(phase)));
  onMount(() => {
    void live.open();
    const timer = setInterval(live.live, 5_000);
    onCleanup(() => clearInterval(timer));
  });
  onCleanup(() => live.close());
  return <PageView page={PAGE} forms={[outreachForm, outreachPausedForm]} words={OUTREACH_WORDS} views={OUTREACH_VIEWS} editors={OUTREACH_EDITORS} actions={OUTREACH_ACTIONS} />;
}
