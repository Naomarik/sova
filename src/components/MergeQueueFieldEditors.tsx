// Settings → Merge Queue's field editors (landing/scan override editor, the checks composite editor and the two
// model rows), loaded on demand: they are the screen's heaviest interactive parts and stay out of its first chunk.
import { For, Show, createEffect, lazy, type JSX } from "solid-js";
import type { EditorProps, RowCopy, FieldBinding, PartBinding } from "../../shared/settings-kit";
import type { LandHowSetting } from "../../shared/merge-queue-settings";
import type { LandHow } from "../../shared/merge-queue";
import { MERGE_LAND_HOWS } from "../../shared/project-contract";
import { scanInEffectWords, SCAN_HINT, SCAN_LABEL, SCAN_LEVELS } from "../lib/merge-queue-scan";
import { HOW_HINT, HOW_LABEL, inEffectWords, signInWords, suggestionWords } from "../lib/merge-queue-requests";
import { checkParts, checksCaptionOf, moreChecksLabel, shownChecks, type CheckRow, type ChecksValue } from "../lib/merge-queue-form";
import { modelWords } from "../lib/merge-queue-words";
import { ButtonRow, ChoiceRow, rowBusy, ChangedMark, changedId } from "./form/rows";
import { NumberRow, SwitchRow } from "./form/rows";
import { createActionPart } from "../lib/settings-kit/actions";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { MergeQueueChoice } from "./MergeQueueControls";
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
      <div class={`mq-landhow${land ? "" : " mq-scan"}`} role="group" aria-labelledby={`mq-${kind}-label`}>
        <div class="spread mq-landhow-head">
          <span class="field-hint">{inEffect()}</span>
          {((from() === "computer") ? <ButtonRow action={clearPart} size="sm" look="quiet" /> : null)}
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
        {((suggestion()) ? <p class="text-caption text-muted mq-landhow-suggest" data-item="merge-queue.land#suggested">
              {(suggestion())!}
            </p> : null)}
        {((signIn()) ? <p class="text-caption mq-landhow-warn" role="note" data-item="merge-queue.land#sign-in">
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
        <legend class="field-label">Checks</legend>
        <Show when={field.dirty()}>
          <ChangedMark fid="setting-merge-queue.checks" />
        </Show>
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
                  <legend class="field-label">{whenPart().decl.label}</legend>
                  <Show when={whenPart().dirty()}>
                    <ChangedMark fid={whenId()} />
                  </Show>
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
        {((hasPick() && !field.disabled()) ? <ButtonRow action={useNewChat} size="sm" look="quiet" /> : null)}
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
