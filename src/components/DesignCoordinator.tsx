import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { DesignAsk, DesignChatView } from "../../shared/design";
import { DESIGN_ASSET_LIMITS } from "../../shared/design-assets";
import { createAutoGrow } from "../lib/auto-grow";
import type { Outbox, OutboxApi } from "../lib/design-outbox";
import { notePress, refocusAfterSend, type SendPress } from "../lib/input-mode";
import { fitPlaceholderNow, type FittedPlaceholder } from "../lib/placeholder-fit";
import { announce } from "../lib/ui-state";
import { AttachmentDrop, AttachmentStrip, createAttachments } from "./ComposerAttachments";
import { ComposerTools } from "./ComposerTools";
import { createVoiceInput, VoiceStrip } from "./VoiceInput";
import type { DesignStore } from "../lib/design-store";
import type { DesignCoordinatorInfo } from "../lib/design-ui";
import { Markdown } from "./Markdown";
import { TextArea, TextField } from "./form";
import { Chip, Icon } from "./ui";

const STATUS_WORD = { starting: "Starting", running: "Working", idle: "Idle", ended: "Stopped" } as const;

/**
 * An open Lookbook chat's message box: the main composer's mic, plus, attachments and recording strip over its own
 * plain box, one line tall and growing with its text as the main composer's does. Send empties it at once; the message shows in the chat, and comes back here when it can't be delivered.
 */
export function DesignMessageBox(props: { placeholder: string; label: string; box: Outbox; api: OutboxApi; path: string }) {
  let field!: HTMLTextAreaElement;
  let press: SendPress | null = null;
  const box = props.box;
  createAutoGrow(() => field, box.text);
  // Empty, the box is one line, so a placeholder too wide for it is fitted, as in the main composer.
  const [fitted, setFitted] = createSignal<FittedPlaceholder | null>(null);
  onMount(() => {
    const fit = () => setFitted(fitPlaceholderNow(field, [props.placeholder]));
    const observer = new ResizeObserver(fit);
    observer.observe(field);
    void document.fonts.ready.then(fit);
    onCleanup(() => observer.disconnect());
  });
  const voice = createVoiceInput({ input: () => field, announce });
  const attach = createAttachments({ path: () => props.path, list: box.images, setList: (_path, list) => box.setImages(list), maxBytes: DESIGN_ASSET_LIMITS.eachBytes, off: () => false, input: () => field, announce });
  const canSend = () => attach.uploading() === 0 && (box.text().trim() !== "" || box.images().length > 0);
  const submit = (from: SendPress | null) => {
    if (!canSend() || !box.send(props.api)) return;
    attach.sent();
    if (refocusAfterSend(from)) field.focus();
  };
  return (
    <div class="composer design-open-composer" data-drop={attach.drop() ?? undefined} onDragOver={attach.onDragOver} onDragLeave={attach.onDragLeave} onDrop={attach.onDrop}>
      <AttachmentDrop attach={attach} />
      <form
        class="composer-inner design-message-box"
        onSubmit={(e) => {
          e.preventDefault();
          submit(press);
          press = null;
        }}
      >
        <VoiceStrip voice={voice} />
        <AttachmentStrip attach={attach} />
        <div class="design-box-status">
          <Show when={box.error()} fallback={<Show when={attach.uploading() > 0}><p class="text-caption text-muted">Uploading…</p></Show>}>
            <p class="field-error" role="alert">
              {box.error()}
            </p>
          </Show>
        </div>
        <div class="composer-row">
          <ComposerTools voice={voice} attach={attach} path={props.path} onRefocus={() => field.focus()} />
          <TextArea
            class="design-message-field"
            inputClass="composer-input"
            label={props.label}
            hideLabel
            rows="1"
            placeholder={fitted()?.text ?? props.placeholder}
            data-ph-size={fitted()?.size === "caption" ? "caption" : undefined}
            value={box.text()}
            ref={field}
            onInput={box.setText}
            onPaste={(e) => {
              // A paste with text keeps its text; the files are ours either way.
              const files = [...(e.clipboardData?.files ?? [])];
              if (!files.length) return;
              if (!e.clipboardData?.getData("text/plain")) e.preventDefault();
              attach.add(files, true);
            }}
            onKeyDown={(e) => {
              press = null;
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                submit(null);
              }
            }}
          />
          <div class="composer-actions">
            <button type="submit" class="button button-primary" aria-disabled={canSend() ? undefined : "true"} onPointerDown={(e) => (press = notePress(e, field))}>
              <Icon name="arrow-right" small />
              <span class="button-label">Send</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function DesignAskPanel(props: { ask: DesignAsk; store: DesignStore }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [fields, setFields] = createSignal<Record<string, string>>({});
  const answer = async (value: unknown) => {
    setBusy(true);
    setError("");
    try {
      await props.store.api.coordinatorAnswer(props.ask.id, value);
      setFields({});
      props.store.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const words: Record<string, [string, string]> = { site: ["Allow Site", "Don't Allow"], "capture-signed-in": ["Capture Its Images", "Don't Capture"], "start-project": ["Start Copy", "Don't Start"], "stop-project": ["Stop Copy", "Keep Running"], spend: ["Start Designs", "Don't Start"] };
  const secret = (f: string) => f === "password";
  const formFields = () => (props.ask.kind === "sign-in" ? props.ask.fields : props.ask.kind === "test-account" ? ["username", "password"] : null);
  const ready = () => (formFields() ?? []).every((f) => (fields()[f] ?? "").trim() !== "");
  return (
    <div class="design-ask" role="group" aria-label="The Creative Director needs your say">
      <p>{props.ask.text}</p>
      <Show when={props.ask.kind === "site" && props.ask.origin}>{(o) => <code>{o()}</code>}</Show>
      <Show
        when={formFields()}
        fallback={
          <div class="button-row">
            <button type="button" class="button button-sm button-ghost" disabled={busy()} onClick={() => void answer("no")}>
              {words[props.ask.kind]?.[1] ?? "No"}
            </button>
            <button type="button" class="button button-sm button-primary" disabled={busy()} onClick={() => void answer("yes")}>
              {words[props.ask.kind]?.[0] ?? "Yes"}
            </button>
          </div>
        }
      >
        {(sign) => (
          <form
            class="stack-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready()) void answer(fields());
            }}
          >
            <For each={sign()}>
              {(f) => (
                <TextField
                  label={f === "code" ? "One-Time Code" : `${f[0]!.toUpperCase()}${f.slice(1)}`}
                  autocomplete="off"
                  type={secret(f) ? "password" : "text"}
                  value={fields()[f] ?? ""}
                  onInput={(raw) => setFields({ ...fields(), [f]: raw })}
                />
              )}
            </For>
            <p class="field-hint">These go straight to the browser, never to a model or a transcript.</p>
            <button type="submit" class="button button-primary" disabled={busy() || !ready()}>
              Sign In
            </button>
          </form>
        )}
      </Show>
      <Show when={error()}>
        <p class="field-error" role="alert">
          {error()}
        </p>
      </Show>
    </div>
  );
}

export const COORDINATOR_STATUS_WORD = STATUS_WORD;

/** The Creative Director's status on one chip: how many designs it tracks, else what it is doing. */
export function coordinatorChip(coordinator: DesignCoordinatorInfo, view: DesignChatView | null): { text: string; live: boolean; tone?: "accent" } {
  const tracking = (view?.designs ?? []).filter((d) => !d.removed).length;
  return {
    text: tracking > 0 ? `Tracking ${tracking} design${tracking === 1 ? "" : "s"}` : STATUS_WORD[coordinator.status],
    live: coordinator.status === "running" || coordinator.status === "starting",
    tone: coordinator.status === "running" ? "accent" : undefined,
  };
}

/** What the Creative Director has concluded and made so far: its status, any yes-or-no it waits on, and its notes at full length.
    You talk to it in its own chat, so there is no box here. */
export function DesignCoordinatorPanel(props: { coordinator: DesignCoordinatorInfo; view: DesignChatView | null; store: DesignStore; onOpen?(): void; bare?: boolean }) {
  const chip = () => coordinatorChip(props.coordinator, props.view);
  return (
    <div class="design-coordinator" classList={{ "design-coordinator-bare": props.bare }}>
      <div class="design-coordinator-head">
        <strong class="design-coordinator-title" classList={{ "visually-hidden": props.bare }}>
          Creative Director
        </strong>
        <Chip live={chip().live} tone={chip().tone}>
          {chip().text}
        </Chip>
        <Show when={props.onOpen}>
          <button type="button" class="button button-sm" onClick={() => props.onOpen!()}>
            Chat with the Creative Director
          </button>
        </Show>
      </div>
      <div class="design-coordinator-card" classList={{ "design-coordinator-card-bare": props.bare }}>
        <Show when={props.coordinator.ask}>{(a) => <DesignAskPanel ask={a()} store={props.store} />}</Show>
        <Show when={props.coordinator.card} fallback={<p class="text-muted">Nothing on its card yet. It writes here as it goes.</p>}>
          <Markdown text={props.coordinator.card} />
        </Show>
      </div>
    </div>
  );
}
