// Settings → Merge Queue's click-only parts: the landing/scan Keep it panel, the queue switch's confirm and
// outcome, the unsaved-switch confirm, and the inline model picker. Each appears only after a click (a choice picked,
// the queue switch pressed, another project picked, Change pressed), so the screen loads this one user-action chunk
// on demand instead of carrying them on open.
import { For, Show, type JSX } from "solid-js";
import { confirmKeyDown } from "../lib/merge-queue-keys";
import type { FieldBinding, FormBinding, RowCopy } from "../../shared/settings-kit";
import { projectLockNow } from "../lib/settings-forms/merge-queue";
import { turnOffWords } from "../lib/queue-switch";
import { readLineId } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { createActionPart } from "../lib/settings-kit/action-part";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { ModelPickRow as ModelRow } from "./form/model-pick";
import { MergeQueueKeepItChoice } from "./MergeQueueKeepItChoice";
import * as S from "../lib/merge-queue-state";
import { switchBusyNow } from "../lib/merge-queue-state-lazy";
import { mergeQueueLive } from "../lib/merge-queue-live";
import { withCachedPreRead } from "../lib/settings-forms/merge-queue";

export interface MergeQueueOverrideSaveProps {
  kind: "land" | "scan";
  ids: { project: string; computer: string };
  target: () => string;
  where: () => "computer" | "project";
  disabled: () => boolean;
  /** Why the save is off now (a field lock, reading, or a busy screen), or null. */
  off: () => string | null;
  rdNow: () => string | undefined;
}

export function MergeQueueOverrideSave(p: MergeQueueOverrideSaveProps): JSX.Element {
  const land = p.kind === "land";
  const savePart = createActionPart(
    land ? MERGE_QUEUE["merge-queue.land-here"] : MERGE_QUEUE["merge-queue.scan-here"],
    "save",
    async () => {
      if (land) await mergeQueueLive.saveLandComputer();
      else await mergeQueueLive.saveScanComputer();
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: () => p.off() },
  );
  return (
    <div class="confirm mq-keep" role="group" aria-labelledby={`mq-keep-${p.kind}-name`} data-item={p.ids.computer}>
      <span id={`mq-keep-${p.kind}-name`} class="visually-hidden">
        This computer only
      </span>
      <MergeQueueKeepItChoice
        fieldId={p.ids.computer === "merge-queue.land-here" ? "merge-queue.land-here" : "merge-queue.scan-here"}
        label="Keep it"
        source={{
          value: p.where,
          change: (w) => (land ? mergeQueueLive.setLandWhere(w === "project" ? "project" : "computer") : mergeQueueLive.setScanWhere(w === "project" ? "project" : "computer")),
        }}
        options={[
          {
            value: "computer",
            label: "This computer only",
            hint: `${land ? "Applies at once" : "Applies from the next run"} and wins over the project file. Nothing is committed.`,
          },
          { value: "project", label: "Project file", hint: `Shared with everyone who runs Sova on this repo. Saved as one commit on ${p.target()}.` },
        ]}
        disabled={p.disabled() || p.rdNow() !== undefined}
      />
      {((p.where() === "project" ? projectLockNow() : null) ? <p class="text-caption mq-warn" role="note">
            {(p.where() === "project" ? projectLockNow() : null)!}
          </p> : null)}
      <div class="confirm-actions">
        {((p.where() === "computer") ? <ButtonRow action={savePart} size="sm" look="primary" /> : 
            <button type="button" data-local="save-project" class="button button-sm button-primary" data-item={`${p.ids.project}#save`} disabled={p.disabled() || p.rdNow() !== undefined || projectLockNow() !== null} aria-describedby={p.rdNow()} onClick={() => void (land ? mergeQueueLive.saveLandProject() : mergeQueueLive.saveScanProject())}>
              Save to Project File
            </button>
          )}
        <button type="button" data-local="cancel-override" class="button button-sm button-ghost" data-item={`${p.ids.computer}#cancel`} disabled={p.disabled() || p.rdNow() !== undefined} aria-describedby={p.rdNow()} onClick={() => (land ? mergeQueueLive.cancelLand() : mergeQueueLive.cancelScan())}>
          Cancel
        </button>
      </div>
    </div>
  );
}


export function MergeQueueQueueNote(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const ask = () => S.askingNow();
  const readLine = readLineId("merge-queue");
  const rowSaysIt = () => ctx.forms.find((f) => (f.spec.settings as readonly string[]).includes("merge-queue.on"))?.field("merge-queue.on" as never).atOnce()?.state === "failed";
  const turnOffInner = createActionPart(
    MERGE_QUEUE["merge-queue.on"],
    "turn-off",
    async () => {
      await mergeQueueLive.confirmSwitchOff();
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: () => (ctx.reading() ? "Not read yet." : null) },
  );
  // While the switch is busy (the 409 confirm's press or R1's turning-off state), the part is busy: aria-busy and its
  // busy words, so keyboard focus stays and R1 reads it as the busy part it is.
  const turnOff = { ...turnOffInner, running: () => turnOffInner.running() || switchBusyNow() };
  return (
    <>
      <Show when={ask()}>
        {(n) => {
          const w = () => turnOffWords(n());
          return (
            <div
              class="confirm"
              role="group"
              aria-label="Confirm turning off the merge queue"
              data-item="merge-queue.on#confirm"
              on:keydown={(e: KeyboardEvent) => confirmKeyDown(e, () => mergeQueueLive.cancelSwitchOff())}
            >
              <p class="text-body">{w().title}</p>
              <p class="text-caption">{w().line}</p>
              <Show when={w().requests}>{(r) => <p class="text-caption">{r()}</p>}</Show>
              <Show when={w().branches.length}>
                <ul class="confirm-list">
                  <For each={w().branches}>{(b) => <li class="text-mono">{b}</li>}</For>
                </ul>
              </Show>
              <div class="confirm-actions">
                <button type="button" data-local="cancel-turn-off" class="button button-sm button-ghost" data-item="merge-queue.on#cancel-off" ref={(el) => queueMicrotask(() => el.isConnected && el.focus())} disabled={ctx.reading() || switchBusyNow()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => mergeQueueLive.cancelSwitchOff()}>
                  Cancel
                </button>
                <ButtonRow action={turnOff} label={switchBusyNow() || turnOffInner.running() ? "Turning Off…" : undefined} size="sm" look="destructive" />
              </div>
            </div>
          );
        }}
      </Show>
      {((S.switchOutcomeNow()) ? <p class="text-caption" role="status" data-item="merge-queue.on#outcome">
            {(S.switchOutcomeNow())!}
          </p> : null)}
      {/* The switch's own row says why its write failed; the note speaks only when the row doesn't. */}
      {((S.switchRefusedNow() && !rowSaysIt()) ? <p class="field-error" role="alert" data-item="merge-queue.on#refused">
            {(S.switchRefusedNow())!}
          </p> : null)}
    </>
  );
}


export interface MergeQueueUnsavedConfirmProps {
  reading: () => boolean;
  ask: () => string | null;
  switchName: () => string;
  currentName: () => string;
  desc: () => string | undefined;
  ctxReading: boolean;
}

export function MergeQueueUnsavedConfirm(p: MergeQueueUnsavedConfirmProps): JSX.Element {
  return (
    <div class="confirm" role="group" aria-label="Unsaved changes" data-item="merge-queue.save-project#unsaved-switch">
      <p class="text-body">Your changes to {p.currentName()}'s queue settings aren't saved.</p>
      <p class="text-caption">Save them first, or discard them and switch to {p.switchName()}.</p>
      <div class="confirm-actions">
        <button type="button" data-local="keep-editing" class="button button-sm button-ghost" data-item="merge-queue.save-project#keep-editing" disabled={p.ctxReading} aria-describedby={p.desc()} onClick={() => mergeQueueLive.keepEditing()}>
          Keep Editing
        </button>
        <button type="button" data-local="discard-and-switch" class="button button-sm" data-item="merge-queue.save-project#discard-and-switch" disabled={p.ctxReading} aria-describedby={p.desc()} onClick={() => void mergeQueueLive.discardAndSwitch()}>
          Discard and Switch
        </button>
      </div>
    </div>
  );
}

export interface MergeQueueModelPickerProps {
  field: FieldBinding<unknown>;
  which: "review" | "thread";
}

export function MergeQueueModelPicker(p: MergeQueueModelPickerProps): JSX.Element {
  const field = { ...p.field, pick: (v: unknown) => withCachedPreRead(() => p.field.pick(v as never)) };
  return (
    <ModelRow
      field={field as never}
      copy={
        {
          picker: "pick",
          hint: p.which === "review" ? "Applies from the next review; one running keeps its model." : "Applies from the next fresh merge thread.",
        } as unknown as RowCopy<unknown>
      }
    />
  );
}
