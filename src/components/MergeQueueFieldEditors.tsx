// Settings → Merge Queue's field editors (landing/scan override editor, the checks composite editor and the two
// model rows), loaded on demand: they are the screen's heaviest interactive parts and stay out of its first chunk.
import { For, Show, createEffect, createMemo, lazy, type JSX } from "solid-js";
import type { EditorProps, RowCopy, FieldBinding, PartBinding } from "../../shared/settings-kit";
import type { LandHowSetting } from "../../shared/merge-queue-settings";
import type { LandHow } from "../../shared/merge-queue";
import { MERGE_LAND_HOWS } from "../../shared/project-contract";
import { scanInEffectWords, SCAN_HINT, SCAN_LABEL, SCAN_LEVELS } from "../lib/merge-queue-scan";
import { HOW_HINT, HOW_LABEL, inEffectWords, signInWords, suggestionWords } from "../lib/merge-queue-requests";
import { checkParts, checksCaptionOf, moreChecksLabel, shownChecks, type CheckRow, type ChecksValue } from "../lib/merge-queue-form";
import { modelWords } from "../lib/merge-queue-words";
import { ChoiceRow, rowBusy, ChangedMark } from "./form/rows";
import { ChoiceSelectRow } from "./form/choice-select";
import { ButtonRow } from "./form/button-row";
import { NumberRow, SwitchRow } from "./form/rows";
import { createActionPart } from "../lib/settings-kit/action-part";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { chipOf, rd, sentence } from "./MergeQueueBits";
import * as S from "../lib/merge-queue-state";
import { mergeQueueLive } from "../lib/merge-queue-live";
import type { MergeQueueOverrideSaveProps } from "./MergeQueueClickParts";

type OverrideSaveComponent = (props: MergeQueueOverrideSaveProps) => JSX.Element;

function OverrideEditorInner(Save: OverrideSaveComponent, kind: "land" | "scan", props: EditorProps<"merge-queue.land" | "merge-queue.land-here"> | EditorProps<"merge-queue.scan" | "merge-queue.scan-here">): JSX.Element {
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
  const offReason = (): string | null => projectField.disabled() ?? thisField.disabled() ?? (S.busyNow() ? "The merge queue is busy right now." : null);
  const disabled = () => offReason() !== null;
  const clearPart = createActionPart(
    land ? MERGE_QUEUE["merge-queue.land-here"] : MERGE_QUEUE["merge-queue.scan-here"],
    "clear",
    async () => {
      if (land) await mergeQueueLive.clearLandOverride();
      else await mergeQueueLive.clearScanOverride();
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: offReason },
  );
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
      <div class="form-stack mq-landhow" role="group" aria-label={legend}>
        <div class="form-list">
          <div class="form-row form-row-fact">
            <span class="form-row-text">
              <span class="form-row-label">
                In effect
              </span>
            </span>
            <span class="form-row-control">
              <span class="form-row-value">{inEffect()}</span>
            </span>
            {((from() === "computer") ? <span class="form-row-end"><ButtonRow action={clearPart} size="sm" /></span> : null)}
          </div>
        </div>
        <ChoiceRow
          field={
            {
              ...projectField,
              value: () => selected(),
              pick: (v: string) => {
                if (land) mergeQueueLive.pickLand(v as LandHow);
                else mergeQueueLive.pickScan(v as never);
              },
            } as never
          }
          copy={
            {
              choices: Object.fromEntries(choices.map((value) => [value, { label: labels[value]!, hint: hints[value]! }])),
            } as RowCopy<unknown>
          }
        />
        {((suggestion()) ? <p class="field-hint" data-item="merge-queue.land#suggested">
              {(suggestion())!}
            </p> : null)}
        {((signIn()) ? <p class="text-caption mq-warn" role="note" data-item="merge-queue.land#sign-in">
              {(signIn())!}
            </p> : null)}
        {((picked()) ? <Save kind={kind} ids={ids} target={target} where={where} disabled={disabled} off={offReason} rdNow={rdNow} /> : null)}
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

/** What each column of the checks is, over the list and, in a narrow one, over each control. */
const CHECK_COLUMNS = { limit: "Time limit", rerun: "Reruns failed files", when: "When it runs" } as const;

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
  // Keep each check row's identity by its id across an edit: a pick replaces the checks array with fresh row objects,
  // and <For> keys by reference, so unkeyed rows would be recreated (dropping focus from the chosen radio and with
  // it Escape's way to the dialog). Rows are read reactively from the field, so reusing the old object loses nothing.
  const stableVisible = createMemo<readonly CheckRow[]>((prev) => {
    const next = visible();
    if (!prev) return next;
    const byId = new Map(prev.map((row) => [row.id, row]));
    const out = next.map((row) => byId.get(row.id) ?? row);
    return out.length === prev.length && out.every((row, i) => row === prev[i]) ? prev : out;
  });
  const more = () => moreChecksLabel(value() ?? null, showAll());
  const rdNow = () => rd(field);
  const badCheck = (): CheckRow | null => rows().find((row) => props.part("merge-queue.checks", partsFor(field, row).minutes).problem() !== null) ?? null;
  return (
    <Show
      when={S.viewNow() !== null}
      fallback={
        <fieldset class="field row-group" data-item="merge-queue.checks" aria-busy={rowBusy(field)}>
          <legend class="visually-hidden">Checks</legend>
        </fieldset>
      }
    >
      <fieldset class="mq-checks" data-item="merge-queue.checks" aria-busy={rowBusy(field)} aria-describedby={rdNow()}>
        <legend class="visually-hidden">Checks</legend>
        <div class="cluster mq-checks-lead">
          <p class="form-lead" data-item="merge-queue.checks#caption">
            {checksCaptionOf(value() ?? null)}
          </p>
          <Show when={field.dirty()}>
            <ChangedMark fid="setting-merge-queue.checks" />
          </Show>
        </div>
        <Show when={rows().length > 0}>
        {/* A form of its own: beside Proposed changes it is narrower than the page. */}
        <div class="form">
        <div class="form-table mq-check-table">
        <div class="form-table-names" aria-hidden="true">
          <span>Check</span>
          <span>{CHECK_COLUMNS.limit}</span>
          <span>{CHECK_COLUMNS.rerun}</span>
          <span>{CHECK_COLUMNS.when}</span>
        </div>
        <div class="form-list">
        <For each={stableVisible()}>
          {(row) => {
            const parts = partsFor(field, row);
            const minutesPart = () => props.part("merge-queue.checks", parts.minutes);
            const rerunPart = () => props.part("merge-queue.checks", parts.rerun);
            const whenPart = () => props.part("merge-queue.checks", parts.when);
            return (
              <div class="form-table-row mq-check" role="group" aria-label={row.label} data-check={row.id}>
                <span class="form-row-label cluster">
                  <span>{row.label}</span>
                  <Show when={minutesPart().dirty() || rerunPart().dirty() || whenPart().dirty()}>
                    <ChangedMark fid={`setting-merge-queue.checks-${row.id}`} />
                  </Show>
                </span>
                {/* Each control's own name says which check too; its column's name is the same fact for the eye. */}
                <div class="field mq-check-limit">
                  <span class="field-label" aria-hidden="true">{CHECK_COLUMNS.limit}</span>
                  <NumberRow field={minutesPart() as PartBinding<number>} copy={{ unit: "min", hideLabel: true } as RowCopy<number>} />
                </div>
                <div class="field">
                  <span class="field-label" aria-hidden="true">{CHECK_COLUMNS.rerun}</span>
                  <SwitchRow field={rerunPart()} />
                </div>
                <div class="field">
                  <span class="field-label" aria-hidden="true">{CHECK_COLUMNS.when}</span>
                  <ChoiceSelectRow
                    field={whenPart()}
                    copy={
                      {
                        as: "select",
                        hideLabel: true,
                        choices: {
                          always: { label: "Every time", part: "every-time" },
                          picked: { label: "Only when picked", part: "only-when-picked" },
                        },
                      } as never
                    }
                  />
                </div>
                {((badCheck()?.id === row.id) ? <div data-item="merge-queue.checks#time-limit-problem" hidden /> : null)}
              </div>
            );
          }}
        </For>
        </div>
        </div>
        </div>
        </Show>
        {((more()) ? <button type="button" data-local="show-more-checks" class="button" data-item="merge-queue.checks#show-more" disabled={rdNow() !== undefined} aria-describedby={rdNow()} aria-expanded={showAll()} onClick={() => mergeQueueLive.toggleShowAll()}>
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
  const useNewChat = createActionPart(
    which === "review" ? MERGE_QUEUE["merge-queue.review-model"] : MERGE_QUEUE["merge-queue.thread-model"],
    "use-new-chat-model",
    async () => {
      await mergeQueueLive.useNewChatModel(which);
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: () => (rdNow() !== undefined ? "Not read yet." : null), hidden: () => !(hasPick() && !field.disabled()) },
  );
  createEffect(() => {
    if (choosing() && field.atOnce()?.state === "saved") S.setModelChoosing(null);
  });
  createEffect(() => {
    const a = field.atOnce();
    const me = S.modelErrorNow();
    if ((a?.state === "saving" || a?.state === "saved") && me?.which === which) S.setModelError(null);
  });
  return (
    <fieldset class="mq-model-row" data-item={id} aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">{field.decl.label}</legend>
      <div class="form-row form-row-fact" data-item="merge-queue.review-model#shown">
        <div class="form-row-text">
          <span class="form-row-label">{field.decl.label}</span>
        </div>
        <div class="form-row-control">
          <span class="form-row-value">
            {words().value}
            {((words().today) ? <span class="text-muted"> ({(words().today)!} today)</span> : null)}
          </span>
          {((words().why) ? <span class="form-row-hint">{(words().why)!}</span> : null)}
        </div>
        <div class="form-row-end">
          {((hasPick() && !field.disabled()) ? <ButtonRow action={useNewChat} size="sm" /> : null)}
          <button type="button" data-local="change-model" class="button button-sm" data-item={chooseMark} disabled={rdNow() !== undefined || field.disabled() !== null} aria-describedby={rdNow()} aria-expanded={choosing()} onClick={() => mergeQueueLive.toggleModelPicker(which)}>
            Change
          </button>
          {chipOf(id)}
        </div>
      </div>
      {((choosing() && S.viewNow() !== null) ? <div class="mq-model-picker" data-item={chooseMark}>
          <LazyModelPicker field={field as never} which={which} />
        </div> : null)}
      {((failed()) ? <p class="field-error" role="alert" data-item="merge-queue.review-model#save-error">
            Couldn't save it: {sentence((failed())!)}
          </p> : null)}
    </fieldset>
  );
}

const lazyClickParts = () => import(/* user-action */ "./MergeQueueClickParts");
const LazyOverrideSave = lazy(() => lazyClickParts().then((m) => ({ default: m.MergeQueueOverrideSave })));
const LazyModelPicker = lazy(() => lazyClickParts().then((m) => ({ default: m.MergeQueueModelPicker })));

/** The screen's editors over the given landing/scan save panel; the app hands the lazily loaded one, R1 an eager one. */
export function makeFieldEditors(Save: OverrideSaveComponent) {
  return {
    MergeQueueLandEditor: (props: EditorProps<"merge-queue.land" | "merge-queue.land-here">): JSX.Element => OverrideEditorInner(Save, "land", props),
    MergeQueueScanEditor: (props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">): JSX.Element => OverrideEditorInner(Save, "scan", props),
    MergeQueueChecksEditor: (props: EditorProps<"merge-queue.checks">): JSX.Element => ChecksEditorInner(props),
    MergeQueueReviewModelEditor: (props: EditorProps<"merge-queue.review-model">): JSX.Element => ModelEditorInner("review", props),
    MergeQueueThreadModelEditor: (props: EditorProps<"merge-queue.thread-model">): JSX.Element => ModelEditorInner("thread", props),
  };
}

const defaultEditors = makeFieldEditors((p) => <LazyOverrideSave {...p} />);
export const MergeQueueLandEditor = defaultEditors.MergeQueueLandEditor;
export const MergeQueueScanEditor = defaultEditors.MergeQueueScanEditor;
export const MergeQueueChecksEditor = defaultEditors.MergeQueueChecksEditor;
export const MergeQueueReviewModelEditor = defaultEditors.MergeQueueReviewModelEditor;
export const MergeQueueThreadModelEditor = defaultEditors.MergeQueueThreadModelEditor;
