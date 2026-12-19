import { createEffect, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { McpRowState, McpServerRow } from "../../shared/mcp";
import type { AddState } from "../lib/mcp-servers-screen";
import type { EditorProps, PartBinding, PartSpec } from "../../shared/settings-kit";
import { getMcpServers } from "../lib/api";
import {
  ADD_WAYS,
  checkFailedLine,
  errorLineText,
  MCP_LOAD_FAILED,
  MCP_NONE,
  nameTaken,
  NO_CHECK,
  NO_ERRORS,
  refusedLines,
  removeQuestion,
  replacedLine,
  rowStatusLine,
  SECRET_HINT,
  SECRET_SAVED,
  secretNeeded,
  SIGN_IN_BODY,
  stateTone,
  stateWord,
  UNPINNED,
  waitingLine,
  type AddWay,
} from "../lib/mcp";
import { clearWantedMcpRow, wantedMcpRow } from "../lib/mcp-link";
import {
  ADD_ADDRESS_PART,
  ADD_COMMAND_PART,
  ADD_NAME_PART,
  ADD_PASTE_PART,
  ADD_SECRET_NAME_PART,
  ADD_SECRET_PART,
  newChatsPart,
  secretPart,
  signInAddressPart,
  toolPart,
} from "../lib/mcp-servers-parts";
import { createMcpServersLive, type FormKeyEvent, type McpViewSource } from "../lib/mcp-servers-screen";
import { PAGE } from "../lib/settings-pages/mcp-servers";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { AtOnceLines, TextRow, SwitchRow, readingId, rowBusy } from "./form/rows";
import { PageView, type MultiFormWords } from "./form/page";
import { Chip, Icon } from "./ui";
import "./McpServersSettings.css";

/** The words MCP Servers' form failures are said in (MCP-006). */
export const MCP_WORDS: MultiFormWords = { readFailed: MCP_LOAD_FAILED, readFailedPage: MCP_LOAD_FAILED, readUnchanged: "Nothing was changed." };

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** Each row state's chip mark and words (MCP-026…MCP-031): the inventory's targets, today's words. */
const STATE_MARK: Record<McpRowState, string> = {
  waiting: "mcp-servers.approve#waiting",
  off: "mcp-servers.new-chats#off",
  "needs-sign-in": "mcp-servers.sign-ins#needed",
  failed: "mcp-servers.check#failed",
  connected: "mcp-servers.check#connected",
  "no-check": "mcp-servers.check#none-yet",
};

/** The card state's chip with its parity mark. */
function StateChip(props: { state: McpRowState }) {
  return (
    <span class="mcps-chip" data-item={STATE_MARK[props.state]}>
      <Chip tone={stateTone(props.state)}>{stateWord(props.state)}</Chip>
    </span>
  );
}

type RowIds = "mcp-servers.new-chats" | "mcp-servers.tools" | "mcp-servers.secrets" | "mcp-servers.sign-ins";

/** A card switch's part without its own failed line: the field's one `<id>#failed` line (in the cards area) says it once. */
const silentAtOnce = <P,>(p: PartBinding<P>): PartBinding<P> => ({ ...p, atOnce: () => null });

/** The sign-in dialog (a part of one server's card, MCP-064…MCP-070): rendered inside the card, never a section. */
function SignInDialog(props: { row: McpServerRow; source: McpViewSource; part: PartBinding<string> }) {
  const s = () => props.source.signIn();
  const url = () => {
    const f = s()?.flow;
    return f?.state === "waiting" ? f.url : null;
  };
  const starting = () => s()?.flow?.state === "starting";
  const sending = () => s()?.sending === true;
  const typed = () => props.part.text().trim();
  return (
    <>
      <div class="mcps-signin-scrim" onClick={() => props.source.closeSignIn()} />
      <div
        class="mcps-signin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`mcps-signin-title-${props.row.id}`}
        data-item="mcp-servers.sign-ins#keys"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.source.pressEscapeSignIn();
          }
        }}
      >
        <div class="mcps-signin" data-item="mcp-servers.sign-ins" aria-labelledby={`mcps-signin-label-${props.row.id}`}>
          <span class="field-label visually-hidden" id={`mcps-signin-label-${props.row.id}`}>
            Sign in to a server
          </span>
          <h3 class="mcps-signin-title" id={`mcps-signin-title-${props.row.id}`}>
            {props.source.signInTitle(props.row.name)}
          </h3>
          <p class="mcps-line" data-item="mcp-servers.sign-ins#about">
            {SIGN_IN_BODY}
          </p>
          <fieldset class="mcps-plain" disabled={!url() || sending() || undefined}>
            <TextRow field={props.part} />
          </fieldset>
          <Show when={s()?.error}>
            {(err) => (
              <p class="field-error" role="alert" data-item="mcp-servers.sign-ins#failed">
                {err()}
              </p>
            )}
          </Show>
          <div class="button-row mcps-signin-actions">
            <button type="button" class="button button-ghost" data-item="mcp-servers.sign-ins#cancel" onClick={() => props.source.closeSignIn()}>
              Cancel
            </button>
            <button
              type="button"
              class={url() ? "button" : "button button-primary"}
              data-item="mcp-servers.sign-ins#open-page"
              disabled={starting()}
              onClick={() => void props.source.pressOpenPage(props.row)}
            >
              Open Sign-in Page
            </button>
            <Show when={url()}>
              <button
                type="button"
                class="button button-primary"
                data-item="mcp-servers.sign-ins#finish"
                disabled={!typed() || sending()}
                onClick={() => void props.source.pressFinish(props.row)}
              >
                {sending() ? "Signing In…" : "Finish Sign-In"}
              </button>
            </Show>
          </div>
        </div>
      </div>
    </>
  );
}

/** One required secret's row (MCP-058…MCP-063): saved line with Replace/Remove, or a masked Value of {name} box. */
function SecretField(props: {
  row: McpServerRow;
  secret: { name: string; saved: boolean };
  source: McpViewSource;
  part: PartBinding<string>;
  busy: boolean;
  replacing: boolean;
}) {
  const s = () => props.secret;
  const typed = () => String(props.part.value() ?? props.part.text());
  return (
    <div class="mcps-secret">
      <span class="text-mono mcps-secret-name">{s().name}</span>
      <Show
        when={!s().saved || props.replacing}
        fallback={
          <>
            <span class="field-hint" data-item="mcp-servers.secrets#saved">
              {SECRET_SAVED}
            </span>
            <span class="button-row">
              <button
                type="button"
                class="button button-sm"
                data-item="mcp-servers.secrets#replace"
                disabled={props.busy}
                aria-label={`Replace ${s().name}`}
                onClick={() => props.source.pressReplaceSecret(props.row, s().name)}
              >
                Replace
              </button>
              <button
                type="button"
                class="button button-sm button-destructive"
                data-item="mcp-servers.remove-secret"
                disabled={props.busy}
                aria-label={`Remove ${s().name}`}
                onClick={() => void props.source.pressRemoveSecret(props.row, s().name)}
              >
                Remove
              </button>
            </span>
          </>
        }
      >
        <Show when={!s().saved}>
          <span class="field-hint">{secretNeeded(s().name)}</span>
        </Show>
        <div class="mcps-secret-form">
          <fieldset class="mcps-plain" disabled={props.busy || undefined}>
            <TextRow field={props.part} />
          </fieldset>
          <button
            type="button"
            class="button button-sm"
            data-item="mcp-servers.secrets#save"
            disabled={props.busy || !typed()}
            onClick={() => void props.source.pressSaveSecret(props.row, s().name)}
          >
            Save Secret
          </button>
          <Show when={props.replacing}>
            <button
              type="button"
              class="button button-sm button-ghost"
              data-item="mcp-servers.secrets#cancel"
              disabled={props.busy}
              onClick={() => props.source.pressCancelReplaceSecret(props.row, s().name)}
            >
              Cancel
            </button>
          </Show>
        </div>
      </Show>
    </div>
  );
}

/** One server card (gate G3): its head, state, switches, next action, details fold, secrets, errors and actions. */
function Card(props: { row: McpServerRow; source: McpViewSource; p: EditorProps<RowIds> }) {
  const r = () => props.row;
  const ui = () => props.source.rowUi(r().id);
  const opened = () => props.source.opened(r().id);
  const busy = () => ui().busy === true;
  const refused = () => r().refused;
  const waiting = () => r().state === "waiting";
  const checking = () => ui().checking === true || r().checking === true;
  const newChatsField = () => props.p.fields["mcp-servers.new-chats"];
  const toolsField = () => props.p.fields["mcp-servers.tools"];
  const secretsField = () => props.p.fields["mcp-servers.secrets"];
  const reading = () => rowBusy(newChatsField()) === "true";
  const readDesc = () => readingId(newChatsField()) || undefined;
  const replacing = (name: string) => (ui().replacing ?? []).includes(name);
  const signInPart = () => props.p.part("mcp-servers.sign-ins", signInAddressPart(r().id));
  const signInOpen = () => props.source.signIn()?.rowId === r().id;
  const refusedMark = () => {
    const why = refused()?.why;
    return why === "reserved" ? "mcp-servers.servers#reserved-name" : why === "unusable" ? "mcp-servers.servers#unusable" : "mcp-servers.secrets#refused";
  };

  /** What a closed card offers beside Details (addition J-136): the state's one next action, never one-click approval. */
  const ClosedAction = () => (
    <Show when={!opened() && !refused()}>
      <Show when={r().state === "connected" || r().state === "failed" || r().state === "no-check"}>
        <button
          type="button"
          class="button button-sm"
          data-item="mcp-servers.check"
          disabled={reading() || busy() || checking()}
          aria-describedby={readDesc()}
          onClick={() => void props.source.pressCheck(r())}
        >
          {checking() ? "Checking…" : "Check Again"}
        </button>
      </Show>
      <Show when={r().state === "needs-sign-in" && r().signsIn}>
        <button type="button" class="button button-sm" data-item="mcp-servers.sign-ins#sign-in" disabled={reading() || busy()} aria-describedby={readDesc()} onClick={() => props.source.openSignIn(r())}>
          Sign In
        </button>
      </Show>
      <Show when={waiting()}>
        <button type="button" class="button button-sm" data-item="mcp-servers.approve#open" disabled={reading() || busy()} aria-describedby={readDesc()} onClick={() => props.source.openRow(r().id)}>
          Review
        </button>
      </Show>
    </Show>
  );

  return (
    <article class="mcps-card" data-mcp-id={r().id} aria-label={r().name}>
      <div class="mcps-card-head">
        <button
          type="button"
          class="mcps-row-open"
          data-item="mcp-servers.servers#row"
          aria-expanded={opened()}
          disabled={reading()}
          aria-describedby={readDesc()}
          onClick={() => props.source.toggleRow(r())}
        >
          <Icon name="chevron-right" small class={opened() ? "icon-twist mcps-twist-open" : "icon-twist"} />
          <span class="mcps-card-title">
            <span class="mcps-card-name">{r().name}</span>
            <span class="mcps-card-facts">{rowStatusLine(r())}</span>
          </span>
        </button>
        <StateChip state={r().state} />
      </div>
      <div class="mcps-card-bar item-bar">
        <Show when={refused()?.why !== "reserved"}>
          <div class="mcps-card-switch" data-item="mcp-servers.new-chats" aria-busy={rowBusy(newChatsField()) ? "true" : undefined}>
            <fieldset class="mcps-plain" disabled={busy() || undefined}>
              <SwitchRow field={silentAtOnce(props.p.part("mcp-servers.new-chats", newChatsPart(r().id)))} />
            </fieldset>
          </div>
        </Show>
        <ClosedAction />
        <button
          type="button"
          class="button button-sm button-ghost mcps-details-toggle"
          aria-expanded={opened()}
          disabled={reading()}
          aria-describedby={readDesc()}
          onClick={() => props.source.toggleRow(r())}
        >
          <Icon name="chevron-right" small class={opened() ? "icon-twist mcps-twist-open" : "icon-twist"} />
          Details
        </button>
      </div>
      <For each={refusedLines(refused())}>
        {(l) => (
          <p class="field-error mcps-note" data-item={refusedMark()}>
            {l}
          </p>
        )}
      </For>
      <For each={r().replacedIn ?? []}>
        {(x) => (
          <p class="field-hint mcps-note" data-item="mcp-servers.servers#replaced-in-project">
            {replacedLine(x, x.name)}
          </p>
        )}
      </For>
      <Show when={ui().error}>
        {(err) => (
          <p class="field-error mcps-note" role="alert" data-item="mcp-servers.servers#action-failed">
            {sentence(err())}
          </p>
        )}
      </Show>
      <Show when={opened()}>
        <div class="mcps-body" data-item="mcp-servers.new-chats">
          <span class="field-label visually-hidden">New Chats</span>
          <Show when={waiting() && !refused()}>
            <div class="mcps-group mcps-waiting">
              <p class="mcps-line" data-item="mcp-servers.approve#confirm">
                {waitingLine(!!r().changed)}
              </p>
              <dl class="mcps-runs">
                <Show when={r().entry.runs}>
                  {(x) => (
                    <div data-item="mcp-servers.servers#runs">
                      <dt>Runs</dt>
                      <dd class="text-mono">{x()}</dd>
                    </div>
                  )}
                </Show>
                <Show when={r().entry.address}>
                  {(x) => (
                    <div data-item="mcp-servers.servers#address">
                      <dt>Address</dt>
                      <dd class="text-mono">{x()}</dd>
                    </div>
                  )}
                </Show>
                <Show when={r().entry.values.length}>
                  <div data-item="mcp-servers.servers#values">
                    <dt>Values</dt>
                    <dd class="text-mono">{r().entry.values.join(", ")}</dd>
                  </div>
                </Show>
                <Show when={r().entry.secrets.length}>
                  <div data-item="mcp-servers.secrets#names">
                    <dt>Secrets</dt>
                    <dd class="text-mono">{r().entry.secrets.join(", ")}</dd>
                  </div>
                </Show>
              </dl>
              <Show when={r().entry.unpinned}>
                <p class="mcps-line" data-item="mcp-servers.servers#unpinned">
                  {UNPINNED}
                </p>
              </Show>
              <div class="button-row">
                <button
                  type="button"
                  class="button button-sm button-primary"
                  data-item="mcp-servers.approve"
                  aria-label={`Approve ${r().name}`}
                  disabled={reading() || busy()}
                  aria-describedby={readDesc()}
                  onClick={() => void props.source.pressApprove(r())}
                >
                  Approve
                </button>
              </div>
            </div>
          </Show>
          <Show when={r().state === "no-check"}>
            <p class="mcps-line" data-item="mcp-servers.check#none-yet">
              {NO_CHECK}
            </p>
          </Show>
          <Show when={r().tools.length}>
            <div class="mcps-group mcps-tools" data-item="mcp-servers.tools" aria-busy={rowBusy(toolsField()) ? "true" : undefined}>
              <span class="field-label visually-hidden">Use tool</span>
              <h4 class="mcps-heading" data-item="mcp-servers.tools#list">
                Tools
              </h4>
              <ul class="mcps-tool-list">
                <For each={r().tools}>
                  {(t) => (
                    <li class="mcps-tool">
                      <span class="mcps-tool-text">
                        <span class="text-mono">{t.name}</span>
                        <Show when={t.description}>
                          <span class="field-hint">{t.description}</span>
                        </Show>
                      </span>
                      <fieldset class="mcps-plain" disabled={busy() || undefined}>
                        <SwitchRow field={silentAtOnce(props.p.part("mcp-servers.tools", toolPart(r().id, t.name)))} />
                      </fieldset>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          </Show>
          <Show when={r().secrets.length}>
            <div
              class="mcps-group mcps-secrets"
              data-item="mcp-servers.secrets"
              aria-labelledby={`mcps-secret-label-${r().id}`}
              aria-busy={rowBusy(secretsField()) ? "true" : undefined}
            >
              <span class="field-label visually-hidden" id={`mcps-secret-label-${r().id}`}>
                Secret
              </span>
              <h4 class="mcps-heading" data-item="mcp-servers.secrets#names">
                Secrets
              </h4>
              <For each={r().secrets}>
                {(s) => (
                  <SecretField
                    row={r()}
                    secret={s}
                    source={props.source}
                    part={props.p.part("mcp-servers.secrets", secretPart(r().id, s.name))}
                    busy={busy()}
                    replacing={replacing(s.name)}
                  />
                )}
              </For>
            </div>
          </Show>
          <Show when={!waiting() && !refused()}>
            <div class="mcps-group">
              <h4 class="mcps-heading" data-item="mcp-servers.check#errors">
                Last Error Lines
              </h4>
              <Show when={r().state === "failed"}>
                <p class="mcps-line">{checkFailedLine(r().name)}</p>
              </Show>
              <Show
                when={r().errors.length}
                fallback={
                  <p class="mcps-line" data-item="mcp-servers.check#no-errors">
                    {NO_ERRORS}
                  </p>
                }
              >
                <ul class="mcps-errors">
                  <For each={r().errors}>{(e) => <li class="text-mono">{errorLineText(e)}</li>}</For>
                </ul>
              </Show>
            </div>
          </Show>
          <div class="button-row mcps-actions">
            <Show when={!waiting() && !refused()}>
              <button
                type="button"
                class="button button-sm"
                data-item="mcp-servers.check"
                disabled={reading() || busy() || checking()}
                aria-describedby={readDesc()}
                onClick={() => void props.source.pressCheck(r())}
              >
                {checking() ? "Checking…" : "Check Again"}
              </button>
              <Show when={r().signsIn}>
                <button type="button" class="button button-sm" data-item="mcp-servers.sign-ins#sign-in" disabled={reading() || busy()} aria-describedby={readDesc()} onClick={() => props.source.openSignIn(r())}>
                  Sign In
                </button>
              </Show>
            </Show>
            <Show when={r().source === "computer"}>
              <Show when={refused()?.why !== "reserved"}>
                <button type="button" class="button button-sm" data-item="mcp-servers.servers#edit" disabled={reading() || busy()} aria-describedby={readDesc()} onClick={() => props.source.pressEdit(r())}>
                  Edit
                </button>
              </Show>
              <button
                type="button"
                class="button button-sm button-destructive"
                data-item="mcp-servers.remove-server"
                aria-expanded={ui().confirm === true}
                disabled={reading() || busy()}
                aria-describedby={readDesc()}
                onClick={() => void props.source.pressRemove(r())}
              >
                Remove
              </button>
            </Show>
          </div>
          <Show when={ui().confirm}>
            <div class="confirm mcps-confirm" role="group" aria-label={`Remove ${r().name}`}>
              <p class="mcps-line" data-item="mcp-servers.remove-server#confirm">
                {removeQuestion(r().name)}
              </p>
              <span class="button-row">
                <button
                  type="button"
                  class="button button-sm button-destructive"
                  data-item="mcp-servers.remove-server#confirm-button"
                  disabled={reading() || busy()}
                  onClick={() => props.source.replyConfirm(r(), true)}
                >
                  Remove
                </button>
                <button
                  type="button"
                  class="button button-sm button-ghost"
                  data-item="mcp-servers.remove-server#keep"
                  disabled={reading() || busy()}
                  onClick={() => props.source.replyConfirm(r(), false)}
                >
                  Keep
                </button>
              </span>
            </div>
          </Show>
        </div>
      </Show>
      <Show when={signInOpen()}>
        <SignInDialog row={r()} source={props.source} part={signInPart()} />
      </Show>
    </article>
  );
}

/** The inline Add/Edit form (gate G3, MCP-007…MCP-023, MCP-071): parts of the servers composite. */
function AddEditEditor(props: { source: McpViewSource; p: EditorProps<"mcp-servers.servers"> }) {
  const field = () => props.p.fields["mcp-servers.servers"];
  const reading = () => rowBusy(field()) === "true";
  const readDesc = () => readingId(field()) || undefined;
  const part = <P,>(spec: PartSpec<unknown[], P>): PartBinding<P> => props.p.part("mcp-servers.servers", spec);
  const add = () => props.source.add();
  const editing = () => {
    const st = add();
    return st.step === "form" && st.mode === "edit" ? st.editing : undefined;
  };
  const form = (): Extract<AddState, { step: "form" }> | undefined => {
    const st = add();
    return st.step === "form" ? st : undefined;
  };
  const ways = () => (editing() ? ADD_WAYS.filter((w) => w.id !== "paste") : ADD_WAYS);
  const taken = () => props.source.servers().map((r) => r.name);
  const nameText = () => part(ADD_NAME_PART).text().trim();
  const nameWarning = () => props.source.nameError() ?? (editing() ? null : nameTaken(nameText(), taken()));
  const busy = () => props.source.busyForm() !== null;

  // Paste from Another Tool fills Name when the pasted definition names exactly one server and Name is empty.
  createEffect(() => {
    part(ADD_PASTE_PART).text();
    props.source.applyPastedName();
  });

  /** Enter submits and Escape dismisses (MCP-008): captured before a kit box's own Enter commit. */
  const attachKeys = (el: HTMLDivElement) => {
    el.addEventListener("keydown", (e) => props.source.onFormKeyDown(e as unknown as FormKeyEvent), true);
  };

  return (
    <div class="mcps-add-edit" data-item="mcp-servers.servers" aria-busy={reading() ? "true" : undefined} aria-labelledby="mcps-add-edit-name">
      <span class="field-label visually-hidden" id="mcps-add-edit-name">
        Servers
      </span>
      <Show when={add().step === "closed"}>
        <div class="mcps-add-head">
          <button
            type="button"
            class="button button-primary"
            data-item="mcp-servers.servers#add"
            disabled={!field().form.loaded()}
            aria-describedby={readingId(field()) || undefined}
            onClick={() => props.source.pressAddServer()}
          >
            Add Server
          </button>
        </div>
      </Show>
      <Show when={form()}>
        {(st) => (
          <div class="mcps-form" data-item="mcp-servers.servers#form-keys" ref={attachKeys}>
            <h3 class="mcps-form-title" data-item="mcp-servers.servers#form">
              {editing() ? `Edit ${editing()!.name}` : "Add Server"}
            </h3>
            <span class="field-label" id="mcps-way-label">
              How to add it
            </span>
            <div class="mcps-tabs" role="tablist" aria-labelledby="mcps-way-label">
              <For each={ways()}>
                {(w) => (
                  <button
                    type="button"
                    role="tab"
                    class={st().way === w.id ? "mcps-tab mcps-tab-on" : "mcps-tab"}
                    aria-selected={st().way === w.id ? "true" : "false"}
                    data-item={`mcp-servers.servers#by-${w.id}`}
                    disabled={reading()}
                    aria-describedby={readDesc()}
                    onClick={() => props.source.setWay(w.id)}
                  >
                    {w.label}
                  </button>
                )}
              </For>
            </div>
            <Show when={!editing()}>
              <div class="mcps-field">
                <TextRow field={part(ADD_NAME_PART)} copy={{ placeholder: "docs" }} />
                <Show when={nameWarning()}>
                  {(w) => (
                    <p class="field-error" role="alert" data-item="mcp-servers.servers#name-taken">
                      {w()}
                    </p>
                  )}
                </Show>
              </div>
            </Show>
            <Show when={st().way === "address"}>
              <TextRow field={part(ADD_ADDRESS_PART)} copy={{ placeholder: "https://example.com/mcp" }} />
            </Show>
            <Show when={st().way === "command"}>
              <TextRow field={part(ADD_COMMAND_PART)} copy={{ placeholder: "npx -y some-mcp-server" }} />
            </Show>
            <Show when={st().way === "paste"}>
              <div data-item="mcp-servers.servers#paste-name">
                <TextRow field={part(ADD_PASTE_PART)} />
              </div>
            </Show>
            <Show when={st().way !== "paste"}>
              <Show when={st().way === "command"}>
                <TextRow field={part(ADD_SECRET_NAME_PART)} />
              </Show>
              <div class="mcps-secret-add" data-item="mcp-servers.secrets" aria-busy={rowBusy(part(ADD_SECRET_PART)) ? "true" : undefined}>
                <TextRow field={part(ADD_SECRET_PART)} copy={{ hint: SECRET_HINT }} />
              </div>
            </Show>
            <Show when={props.source.addError()}>
              {(err) => (
                <p class="field-error" role="alert" data-item="mcp-servers.servers#problems">
                  {sentence(err())}
                </p>
              )}
            </Show>
            <div class="button-row mcps-form-actions">
              <button
                type="button"
                class="button button-ghost"
                data-item="mcp-servers.servers#cancel"
                disabled={reading() || busy()}
                aria-describedby={readDesc()}
                onClick={() => props.source.pressCancelForm()}
              >
                Cancel
              </button>
              <Show
                when={editing()}
                fallback={
                  <button
                    type="button"
                    class="button button-primary"
                    data-item="mcp-servers.add-server"
                    disabled={reading() || !props.source.canSend() || busy()}
                    aria-describedby={readDesc()}
                    onClick={() => void props.source.pressAdd()}
                  >
                    Add and Check
                  </button>
                }
              >
                <button
                  type="button"
                  class="button button-primary"
                  data-item="mcp-servers.edit-server"
                  disabled={reading() || !props.source.canSend() || busy()}
                  aria-describedby={readDesc()}
                  onClick={() => void props.source.pressSaveEdit()}
                >
                  Save and Check
                </button>
              </Show>
            </div>
          </div>
        )}
      </Show>
      <Show when={add().step === "result" ? (add() as Extract<AddState, { step: "result" }>).row : undefined}>
        {(row) => (
          <div class="mcps-result" role="group" aria-label="Result">
            <div class="mcps-result-row">
              <span class="mcps-card-name">{row().name}</span>
              <StateChip state={row().state} />
            </div>
            <div class="button-row">
              <button type="button" class="button button-primary" data-item="mcp-servers.servers#close" onClick={() => props.source.pressCloseResult()}>
                Close
              </button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}

/** The cards (gate G3): every server as one card over the per-row parts of the cards form. */
function ServerDetailsEditor(props: { source: McpViewSource; p: EditorProps<RowIds> }) {
  const rows = () => props.source.servers();
  const field = () => props.p.fields["mcp-servers.new-chats"];
  return (
    <div
      class="mcps-cards"
      role="group"
      data-item="mcp-servers.new-chats"
      aria-busy={rowBusy(field()) ? "true" : undefined}
      aria-labelledby="mcps-cards-name"
    >
      <span class="field-label visually-hidden" id="mcps-cards-name">
        New Chats
      </span>
      <AtOnceLines field={props.p.fields["mcp-servers.new-chats"]} fid="setting-mcp-servers.new-chats" />
      <AtOnceLines field={props.p.fields["mcp-servers.tools"]} fid="setting-mcp-servers.tools" />
      <Show when={rows().length > 0}>
        <For each={rows()}>{(row) => <Card row={row} source={props.source} p={props.p} />}</For>
      </Show>
    </div>
  );
}

/** The empty state (MCP-005): only once the list has answered with none, and never while the form is open. */
function EmptyView(props: { source: McpViewSource }) {
  return (
    <Show when={props.source.answer() !== null && props.source.servers().length === 0 && props.source.add().step === "closed"}>
      <div class="empty mcps-empty" data-item="frame:mcp-servers#empty">
        <p class="empty-title">{MCP_NONE}</p>
      </div>
    </Show>
  );
}

/** MCP Servers' own parts that save nothing, by the page's view names. */
export function makeMcpViews(source: McpViewSource): Readonly<Record<string, () => JSX.Element>> {
  return { empty: () => <EmptyView source={source} /> };
}

/** MCP Servers' bespoke editors, by the page's editor names. */
export function makeMcpEditors(source: McpViewSource) {
  return {
    "add-edit": (p: EditorProps<"mcp-servers.servers">) => <AddEditEditor source={source} p={p} />,
    "server-details": (p: EditorProps<RowIds>) => <ServerDetailsEditor source={source} p={p} />,
  };
}

/**
 * Settings → MCP Servers (§app.mcp/settings-tab, §app.settings-dialog/mcp-servers): this computer's servers, drawn by
 * the Settings kit from its page (src/lib/settings-pages/mcp-servers.ts) over its two immediate forms. The live
 * wiring is the one DOM-free factory (createMcpServersLive); the component hands it Sova's transport, cells, list
 * read, timer and browser tab, reads on mount and refreshes the list while the panel is open.
 */
export function McpSettingsSection() {
  const live = createMcpServersLive({
    transport: pageTransport,
    cells: solidCells,
    fetchServers: getMcpServers,
    every: (ms, fn) => {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    },
    openBlank: () => {
      const tab = window.open("about:blank", "_blank");
      if (!tab) return null;
      return {
        navigate: (url) => {
          tab.opener = null;
          tab.location.href = url;
        },
        close: () => tab.close(),
      };
    },
  });
  onCleanup(() => live.dispose());
  onMount(() => void live.open());

  // A chat's note asked for this row ("Open Its Settings"): open it and bring it into view (MCP-001).
  createEffect(() => {
    const want = wantedMcpRow();
    if (!want) return;
    const row = live.source.servers().find((r) => r.id === want);
    if (!row) return;
    live.source.openRow(row.id);
    clearWantedMcpRow();
    queueMicrotask(() => {
      const el = document.querySelector(`[data-mcp-id="${CSS.escape(row.id)}"]`);
      el?.scrollIntoView({ block: "center" });
    });
  });

  return <PageView page={PAGE} forms={[live.formServers, live.formRows]} words={MCP_WORDS} views={makeMcpViews(live.source)} editors={makeMcpEditors(live.source)} />;
}
