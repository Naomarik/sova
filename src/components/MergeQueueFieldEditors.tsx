// Settings → Merge Queue's field editors (landing/scan override editor, the checks composite editor and the two
// model rows), loaded on demand: they are the screen's heaviest interactive parts and stay out of its first chunk.
import { For, Show, createEffect, type JSX } from "solid-js";
import type { EditorProps, RowCopy, FieldBinding, PartBinding } from "../../shared/settings-kit";
import type { LandHowSetting } from "../../shared/merge-queue-settings";
import type { LandHow } from "../../shared/merge-queue";
import { MERGE_LAND_HOWS } from "../../shared/project-contract";
import { scanInEffectWords, SCAN_HINT, SCAN_LABEL, SCAN_LEVELS } from "../lib/merge-queue-scan";
import { HOW_HINT, HOW_LABEL, inEffectWords, signInWords, suggestionWords } from "../lib/merge-queue-requests";
import { checkParts, checksCaptionOf, moreChecksLabel, shownChecks, type CheckRow, type ChecksValue } from "../lib/merge-queue-form";
import { projectLockNow } from "../lib/settings-forms/merge-queue";
import { modelWords } from "../lib/merge-queue-words";
import { rowBusy, ChangedMark, changedId } from "./form/rows";
import { CompositeChoice } from "./form/composite-choice";
import { NumberRow, SwitchRow } from "./form/rows";
import { ModelRow } from "./form/model-row";
import { MergeQueueChoice } from "./MergeQueueControls";
import * as S from "../lib/merge-queue-state";
import { mergeQueueLive } from "../lib/merge-queue-live";
import { chipOf, rd, sentence } from "./MergeQueueBits";

export function MergeQueueLandEditor(props: EditorProps<"merge-queue.land" | "merge-queue.land-here">): JSX.Element {
  return OverrideEditorInner("land", props);
}
export function MergeQueueScanEditor(props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">): JSX.Element {
  return OverrideEditorInner("scan", props);
}

function OverrideEditorInner(kind: "land" | "scan", props: EditorProps<"merge-queue.land" | "merge-queue.land-here"> | EditorProps<"merge-queue.scan" | "merge-queue.scan-here">): JSX.Element {
  const land = kind === "land";
  const ids = land ? { project: "merge-queue.land", computer: "merge-queue.land-here" } : { project: "merge-queue.scan", computer: "merge-queue.scan-here" };
  const fields = props.fields as Record<string, FieldBinding<any>>;
  const projectField = fields[ids.project]!;
  const thisField = fields[ids.computer]!;
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const how = (): LandHowSetting => settings()?.how ?? { effective: "local", from: "default" };
  const scan = () => settings()?.landing.scan ?? { effective: "names-and-secrets", from: "default" };
  const effective = (): string => (land ? how().effective : scan().effective);
  const from = (): string => (land ? how().from : scan().from);
  const picked = () => (land ? S.landPickedNow() : S.scanPickedNow());
  const where = () => (land ? S.landWhereNow() : S.scanWhereNow());
  const error = () => (land ? S.landErrorNow() : S.scanErrorNow());
  const status = () => (land ? S.landStatusNow() : S.scanStatusNow());
  const target = () => view()?.target ?? "";
  const labels: Record<string, string> = land ? HOW_LABEL : SCAN_LABEL;
  const hints: Record<string, string> = land ? HOW_HINT : SCAN_HINT;
  const choices: readonly string[] = land ? MERGE_LAND_HOWS : SCAN_LEVELS;
  const selected = (): string => picked() ?? effective();
  const suggestion = () => (land ? suggestionWords(how()) : null);
  const signIn = () => (land ? signInWords({ effective: selected() as LandHow, signIn: S.landPickedNow() ? undefined : how().signIn }) : null);
  const inEffect = () => (land ? inEffectWords(how()) : scanInEffectWords(scan()));
  const legend = land ? "How it lands" : "Scan for private names and secrets";
  const rdNow = () => rd(projectField);
  const disabled = () => projectField.disabled() !== null || thisField.disabled() !== null || S.busyNow();
  const failed = () => {
    const a = thisField.atOnce();
    return a?.state === "failed" ? a.failure.message : null;
  };
  const statusText = () => error() ?? status() ?? S.lastSaveNow()?.text ?? null;
  return (
    <Show
      when={view() !== null}
      fallback={
        <>
          <fieldset class="field row-choice" data-item={ids.project} aria-busy={rowBusy(projectField)}>
            <legend class="field-label">{legend}</legend>
          </fieldset>
          <Show when={failed()}>
            {(message) => (
              <span class="field-error mq-error" role="alert" data-item={`${ids.computer}#failed`}>
                {sentence(message())}
              </span>
            )}
          </Show>
        </>
      }
    >
      <div class={`mq-landhow${land ? "" : " mq-scan"}`} role="group" aria-labelledby={`mq-${kind}-label`}>
        <div class="spread mq-landhow-head">
          <span class="field-hint">{inEffect()}</span>
          {((from() === "computer" && !disabled()) ? <button type="button" data-local="clear-override" class="button button-sm button-ghost" data-item={`${ids.computer}#clear`} disabled={rdNow() !== undefined || S.busyNow()} aria-describedby={rdNow()} onClick={() => void (land ? mergeQueueLive.clearLandOverride() : mergeQueueLive.clearScanOverride())}>
              Clear Override
            </button> : null)}
          {((from() === "computer" && disabled()) ? <span class="chip mqs-tag" data-item={`${ids.computer}#clear`}>
              Clear Override
            </span> : null)}
        </div>
        <CompositeChoice
          field={projectField}
          legend={legend}
          options={choices.map((value) => ({
            key: value,
            label: labels[value]!,
            hint: hints[value]!,
            is: (v: string | undefined) => v === selected(),
            opensSetup: () => (land ? mergeQueueLive.pickLand(value as LandHow) : mergeQueueLive.pickScan(value as never)),
          }))}
        />
        {((suggestion()) ? <p class="text-caption text-muted mq-landhow-suggest" data-item="merge-queue.land#suggested">
              {(suggestion())!}
            </p> : null)}
        {((signIn()) ? <p class="text-caption mq-landhow-warn" role="note" data-item="merge-queue.land#sign-in">
              {(signIn())!}
            </p> : null)}
        {((picked()) ? <div class="mqs-confirm mq-landhow-save" role="group" aria-labelledby={`mq-keep-${kind}-name`} data-item={ids.computer}>
            <span id={`mq-keep-${kind}-name`} class="visually-hidden">
              This computer only
            </span>
            <p class="field-label">Keep it</p>
            <MergeQueueChoice
              cards
              label="Keep it"
              class="mq-landhow-where"
              source={{ value: where, change: (w) => (land ? mergeQueueLive.setLandWhere(w === "project" ? "project" : "computer") : mergeQueueLive.setScanWhere(w === "project" ? "project" : "computer")) }}
              options={[
                {
                  value: "computer",
                  label: "This computer only",
                  hint: `${land ? "Applies at once" : "Applies from the next run"} and wins over the project file. Nothing is committed.`,
                  mark: `${ids.computer}#this-computer`,
                },
                { value: "project", label: "Project file", hint: `Shared with everyone who runs Sova on this repo. Saved as one commit on ${target()}.`, mark: `${ids.project}#project-file` },
              ]}
              disabled={disabled() || rdNow() !== undefined}
            />
            {((where() === "project" ? projectLockNow() : null) ? <p class="text-caption mq-landhow-warn" role="note">
                  {(where() === "project" ? projectLockNow() : null)!}
                </p> : null)}
            <div class="button-row">
              {((where() === "computer") ? <button type="button" data-local="save-computer" class="button button-sm button-primary" data-item={`${ids.computer}#save`} disabled={disabled() || rdNow() !== undefined} aria-describedby={rdNow()} onClick={() => void (land ? mergeQueueLive.saveLandComputer() : mergeQueueLive.saveScanComputer())}>
                  Save on This Computer
                </button> : 
                  <button type="button" data-local="save-project" class="button button-sm button-primary" data-item={`${ids.project}#save`} disabled={disabled() || rdNow() !== undefined || projectLockNow() !== null} aria-describedby={rdNow()} onClick={() => void (land ? mergeQueueLive.saveLandProject() : mergeQueueLive.saveScanProject())}>
                    Save to Project File
                  </button>
                )}
              <button type="button" data-local="cancel-override" class="button button-sm button-ghost" data-item={`${ids.computer}#cancel`} disabled={disabled() || rdNow() !== undefined} aria-describedby={rdNow()} onClick={() => (land ? mergeQueueLive.cancelLand() : mergeQueueLive.cancelScan())}>
                Cancel
              </button>
            </div>
          </div> : null)}
        {((failed()) ? <span class="field-error mq-error" role="alert" data-item={`${ids.computer}#failed`}>
              {sentence((failed())!)}
            </span> : null)}
        {((statusText()) ? <p class="text-caption mq-error" role={error() ? "alert" : "status"} data-item={`${ids.computer}#status`}>
              {(statusText())!}
            </p> : null)}
      </div>
    </Show>
  );
}

const checkSpecCache = new WeakMap<object, Map<string, ReturnType<typeof checkParts>>>();
function partsFor(field: object, row: CheckRow): ReturnType<typeof checkParts> {
  let map = checkSpecCache.get(field);
  if (!map) checkSpecCache.set(field, (map = new Map()));
  let hit = map.get(row.id);
  if (!hit) map.set(row.id, (hit = checkParts(row)));
  return hit;
}
export const mergeQueueCheckParts = partsFor;

function ChecksEditorInner(props: EditorProps<"merge-queue.checks">): JSX.Element {
  const field = props.fields["merge-queue.checks"];
  const value = () => field.value() as ChecksValue | undefined;
  const rows = (): readonly CheckRow[] => (Array.isArray(value()) ? (value() as readonly CheckRow[]) : []);
  const showAll = () => S.showAllChecksNow();
  const visible = () => shownChecks(value() ?? null, showAll());
  const more = () => moreChecksLabel(value() ?? null, showAll());
  const rdNow = () => rd(field);
  const badCheck = (): CheckRow | null => rows().find((row) => props.part("merge-queue.checks", partsFor(field, row).minutes).problem() !== null) ?? null;
  return (
    <Show
      when={S.viewNow() !== null}
      fallback={
        <fieldset class="field row-group" data-item="merge-queue.checks" aria-busy={rowBusy(field)}>
          <legend class="field-label">Checks</legend>
        </fieldset>
      }
    >
      <fieldset class="field row-group mq-checks" data-item="merge-queue.checks" aria-busy={rowBusy(field)} aria-describedby={rdNow()}>
        <legend class="field-label">
          Checks
          <Show when={field.dirty()}>
            {" "}
            <ChangedMark fid="setting-merge-queue.checks" />
          </Show>
        </legend>
        <p class="text-caption text-muted" data-item="merge-queue.checks#caption">
          {checksCaptionOf(value() ?? null)}
        </p>
        <For each={visible()}>
          {(row) => {
            const parts = partsFor(field, row);
            const minutesPart = () => props.part("merge-queue.checks", parts.minutes);
            const rerunPart = () => props.part("merge-queue.checks", parts.rerun);
            const whenPart = () => props.part("merge-queue.checks", parts.when);
            const whenId = () => `setting-${whenPart().decl.id}`;
            const why = () => (whenPart().form.loaded() ? whenPart().disabled() : null);
            const described = () =>
              [rd(whenPart()), whenPart().problem() && `${whenId()}-error`, why() && `${whenId()}-why`, whenPart().dirty() && changedId(whenId())].filter(Boolean).join(" ") || undefined;
            return (
              <div class="mq-check-row" data-check={row.id}>
                <div class="mq-check-line">
                  <NumberRow field={minutesPart() as PartBinding<number>} copy={{ unit: "min" } as RowCopy<number>} />
                  <SwitchRow field={rerunPart()} />
                </div>
                {((badCheck()?.id === row.id) ? <div data-item="merge-queue.checks#time-limit-problem" hidden /> : null)}
                <fieldset class="field row-choice mq-when" data-item={whenPart().decl.id} aria-busy={rowBusy(whenPart())} aria-describedby={described()}>
                  <legend class="field-label">
                    {whenPart().decl.label}
                    <Show when={whenPart().dirty()}>
                      {" "}
                      <ChangedMark fid={whenId()} />
                    </Show>
                  </legend>
                  <MergeQueueChoice
                    label={whenPart().decl.label}
                    cards
                    source={{ value: () => (whenPart().value() as string | undefined) ?? "always", change: (v) => whenPart().pick(v) }}
                    options={[
                      { value: "always", label: "Every time", mark: "merge-queue.checks#every-time" },
                      { value: "picked", label: "Only when picked", mark: "merge-queue.checks#only-when-picked" },
                    ]}
                    disabled={whenPart().disabled() !== null}
                  />
                  {((whenPart().problem()) ? <span class="field-error" id={`${whenId()}-error`} data-item={`${whenPart().decl.id}#problems`}>
                        {(whenPart().problem())!}
                      </span> : null)}
                  {((why()) ? <span class="field-hint row-why" id={`${whenId()}-why`}>
                        {(why())!}
                      </span> : null)}
                  {((whenPart().atOnce()?.state === "failed") ? <span class="field-error" role="alert" data-item={`${whenPart().decl.id}#failed`}>
                      {(whenPart().atOnce() as { failure: { message: string } }).failure.message}
                    </span> : null)}
                </fieldset>
              </div>
            );
          }}
        </For>
        {((more()) ? <button type="button" data-local="show-more-checks" class="button button-sm button-ghost mqs-more" data-item="merge-queue.checks#show-more" disabled={rdNow() !== undefined} aria-describedby={rdNow()} aria-expanded={showAll()} onClick={() => mergeQueueLive.toggleShowAll()}>
              {(more())!}
            </button> : null)}
      </fieldset>
    </Show>
  );
}


function ModelEditorInner(which: "review" | "thread", props: EditorProps<"merge-queue.review-model"> | EditorProps<"merge-queue.thread-model">): JSX.Element {
  const id = `merge-queue.${which}-model`;
  const field = (props.fields as Record<string, FieldBinding<any>>)[id]!;
  const chooseMark = which === "review" ? "merge-queue.review-model#choose" : "merge-queue.thread-model#choose";
  const model = () => {
    const s = S.settingsNow();
    return s ? (which === "review" ? s.review.model : s.thread.model) : null;
  };
  const words = () => (model() ? modelWords(model()!) : { value: "Same as new chats" });
  const rdNow = () => rd(field);
  const failed = () => {
    const a = field.atOnce();
    if (a?.state === "failed") return a.failure.message;
    const me = S.modelErrorNow();
    return me && me.which === which ? me.message : null;
  };
  const value = () => field.value() as { model: string; thinking?: string } | null | undefined;
  const hasPick = () => value() !== null || !!model()?.picked;
  const choosing = () => S.modelChoosingNow() === which;
  createEffect(() => {
    if (choosing() && field.atOnce()?.state === "saved") S.setModelChoosing(null);
  });
  return (
    <fieldset class="field row-model mq-model-row" data-item={id} aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">{field.decl.label}</legend>
      <div class="item-head" data-item="merge-queue.review-model#shown">
        <span class="field-label">{field.decl.label}</span>{" "}
        <span class="fact-value">
          {words().value}
          {((words().today) ? <span class="text-muted"> ({(words().today)!} today)</span> : null)}
        </span>
        {((words().why) ? <span class="field-hint"> {(words().why)!}</span> : null)}
        {chipOf(id)}
      </div>
      <div class="button-row">
        <button type="button" data-local="change-model" class="button button-sm button-ghost" data-item={chooseMark} disabled={rdNow() !== undefined || field.disabled() !== null} aria-describedby={rdNow()} aria-expanded={choosing()} onClick={() => mergeQueueLive.toggleModelPicker(which)}>
          Change
        </button>
        {((hasPick() && !field.disabled()) ? <button type="button" data-local="use-new-chat-model" class="button button-sm button-ghost" data-item="merge-queue.review-model#use-new-chat-model" disabled={rdNow() !== undefined} aria-describedby={rdNow()} onClick={() => void mergeQueueLive.useNewChatModel(which)}>
            Use New-Chat Model
          </button> : null)}
      </div>
      {((choosing() && S.viewNow() !== null) ? <div class="mq-model-picker" data-item={chooseMark}>
          <ModelRow
            field={field as never}
            copy={{ picker: "pick", hint: which === "review" ? "Applies from the next review; one running keeps its model." : "Applies from the next fresh merge thread." } as unknown as RowCopy<unknown>}
          />
        </div> : null)}
      {((failed()) ? <p class="field-error" role="alert" data-item="merge-queue.review-model#save-error">
            Couldn't save it: {sentence((failed())!)}
          </p> : null)}
    </fieldset>
  );
}

export function MergeQueueChecksEditor(props: EditorProps<"merge-queue.checks">): JSX.Element {
  return ChecksEditorInner(props);
}

export function MergeQueueReviewModelEditor(props: EditorProps<"merge-queue.review-model">): JSX.Element {
  return ModelEditorInner("review", props);
}
export function MergeQueueThreadModelEditor(props: EditorProps<"merge-queue.thread-model">): JSX.Element {
  return ModelEditorInner("thread", props);
}
