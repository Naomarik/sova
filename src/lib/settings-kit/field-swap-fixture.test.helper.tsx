// Fixture for item 186 (src/lib/settings-kit-field-swap.test.ts): mounts each kit row and drawer over props passed with
// GETTERS, as a screen and PageView do, so the test can swap the field (or fields) under the mounted row through a
// signal and observe the drawing follow the new binding (value, ids, marks, problems, and picks going to it).
import type { JSX } from "solid-js";
import type { DynamicChoice, RowCopy } from "../../../shared/settings-kit";
import { ChoiceRow, NumberRow, SwitchRow, TextRow } from "../../components/form/rows";
import { ChoiceSelectRow } from "../../components/form/choice-select";
import { CHOICE_FROM_DRAWER } from "../../components/form/choice-from";
import { CHOICE_CARDS_DRAWER } from "../../components/form/choice-cards";
import { CHOICE_OUTSIDE_DRAWER } from "../../components/form/choice-outside";
import { CHOICE_OPTIONS_FROM_DRAWER } from "../../components/form/choice-options-from";
import { LIST_ROW_DRAWER } from "../../components/form/list-row";
import { NUMBER_ROW_DRAWER } from "../../components/form/number-row";
import { MODEL_REF_ROW_DRAWER } from "../../components/form/model-ref";
import { MODEL_PICK_ROW_DRAWER } from "../../components/form/model-pick";
import { MODEL_WORKER_ROW_DRAWER } from "../../components/form/model-worker";
import { MODEL_WORKER_BACKGROUND_DRAWER } from "../../components/form/model-worker-background";
import { MODEL_WORKER_OVERSEER_DRAWER } from "../../components/form/model-worker-overseer";
import { MODEL_THINKING_DRAWER } from "../../components/form/model-thinking";
import { KeyRecorderRow } from "../../components/form/key-recorder";
import { PartPickButton } from "../../components/form/part-pick";
import { PartSaveButton } from "../../components/form/part-save";
import { ReorderButtons } from "../../components/form/reorder";
import { CompositeChoice } from "../../components/form/composite-choice";
import { CompositeGrid } from "../../components/form/composite-grid";
import { CompositeEditButton } from "../../components/form/composite-edit";
import { ResetButton } from "../../components/form/reset-button";

function drawerProps(props: { field?: unknown; copy?: unknown; values?: unknown; page?: unknown; offer?: unknown }) {
  return {
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return props.values;
    },
    get page() {
      return props.page;
    },
    get offer() {
      return props.offer;
    },
  };
}

export function TextMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return TextRow({ get field() { return props.field; }, get copy() { return props.copy; } } as never) as JSX.Element;
}
export function NumberMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return NumberRow({ get field() { return props.field; }, get copy() { return props.copy; } } as never) as JSX.Element;
}
export function SwitchMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return SwitchRow({ get field() { return props.field; }, get copy() { return props.copy; } } as never) as JSX.Element;
}
export function ChoiceMount(props: { field: unknown; copy?: RowCopy<any>; choices?: readonly unknown[] }) {
  return ChoiceRow({ get field() { return props.field; }, get copy() { return props.copy; }, get choices() { return props.choices; } } as never) as JSX.Element;
}
export function ChoiceSelectMount(props: { field: unknown; copy?: RowCopy<any>; values?: unknown }) {
  return ChoiceSelectRow({ get field() { return props.field; }, get copy() { return props.copy; }, get values() { return props.values; } } as never) as JSX.Element;
}
export function ChoiceFromMount(props: { field: unknown; copy?: RowCopy<any>; page?: unknown }) {
  return CHOICE_FROM_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ChoiceCardsMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return CHOICE_CARDS_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ChoiceOutsideMount(props: { field: unknown; copy?: RowCopy<any>; values?: unknown }) {
  return CHOICE_OUTSIDE_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ChoiceOptionsFromMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return CHOICE_OPTIONS_FROM_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ListMount(props: { field: unknown; copy?: RowCopy<any> }) {
  return LIST_ROW_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function NumberDrawerMount(props: { field: unknown; copy?: RowCopy<any>; values?: unknown; page?: unknown }) {
  return NUMBER_ROW_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelRefMount(props: { field: unknown; copy?: RowCopy<any>; offer?: unknown }) {
  return MODEL_REF_ROW_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelPickMount(props: { field: unknown; copy?: RowCopy<any>; offer?: unknown }) {
  return MODEL_PICK_ROW_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelWorkerMount(props: { field: unknown; copy?: RowCopy<any>; offer?: unknown }) {
  return MODEL_WORKER_ROW_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelWorkerBackgroundMount(props: { field: unknown; copy?: RowCopy<any>; offer?: unknown }) {
  return MODEL_WORKER_BACKGROUND_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelWorkerOverseerMount(props: { field: unknown; copy?: RowCopy<any>; offer?: unknown }) {
  return MODEL_WORKER_OVERSEER_DRAWER(drawerProps(props) as never) as JSX.Element;
}
export function ModelThinkingMount(props: { model: unknown; thinking: unknown; copy?: unknown }) {
  return MODEL_THINKING_DRAWER({
    get model() {
      return props.model;
    },
    get thinking() {
      return props.thinking;
    },
    get copy() {
      return props.copy;
    },
  } as never) as JSX.Element;
}
export function KeyRecorderMount(props: { field: unknown; copy?: unknown; buttonMark?: string }) {
  return KeyRecorderRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get buttonMark() {
      return props.buttonMark;
    },
  } as never) as JSX.Element;
}
export function PartPickMount(props: { field: unknown; part: string; value: unknown; label: string; name?: string }) {
  return PartPickButton({
    get field() {
      return props.field;
    },
    part: props.part,
    value: props.value,
    label: props.label,
    ...(props.name !== undefined ? { name: props.name } : {}),
  } as never) as JSX.Element;
}
export function PartSaveMount(props: { field: unknown; label?: string; onSaved?: () => void }) {
  return PartSaveButton({
    get field() {
      return props.field;
    },
    label: props.label ?? "Save",
    ...(props.onSaved !== undefined ? { onSaved: props.onSaved } : {}),
  } as never) as JSX.Element;
}
export function ReorderMount(props: { field: unknown; index: number; count: number; item: string; copy: unknown; part?: string }) {
  return ReorderButtons({
    get field() {
      return props.field;
    },
    index: props.index,
    count: props.count,
    item: props.item,
    copy: props.copy,
    ...(props.part !== undefined ? { part: props.part } : {}),
  } as never) as JSX.Element;
}
export function CompositeChoiceMount(props: { field: unknown; options: unknown; legend?: string; labelledBy?: string }) {
  return CompositeChoice({
    get field() {
      return props.field;
    },
    get options() {
      return props.options;
    },
    ...(props.legend !== undefined ? { legend: props.legend } : {}),
    ...(props.labelledBy !== undefined ? { labelledBy: props.labelledBy } : {}),
  } as never) as JSX.Element;
}
export function CompositeGridMount(props: { field: unknown; options: unknown; label: string; copy?: unknown }) {
  return CompositeGrid({
    get field() {
      return props.field;
    },
    options: props.options,
    label: props.label,
    ...(props.copy !== undefined ? { copy: props.copy } : {}),
  } as never) as JSX.Element;
}
export function CompositeEditMount(props: { field: unknown; part: string; stage: (whole: Readonly<Record<string, unknown>>, values: Readonly<Record<string, string>>) => Readonly<Record<string, unknown>>; values?: unknown }) {
  return CompositeEditButton({
    get field() {
      return props.field;
    },
    get part() {
      return props.part;
    },
    stage: props.stage,
    ...(props.values !== undefined ? { values: props.values } : {}),
  } as never) as JSX.Element;
}
export function ResetMount(props: { fields: unknown; label: string; part?: string; screen: string }) {
  return ResetButton({
    get fields() {
      return props.fields;
    },
    label: props.label,
    ...(props.part !== undefined ? { part: props.part } : {}),
    screen: props.screen,
  } as never) as JSX.Element;
}

export type { DynamicChoice };
