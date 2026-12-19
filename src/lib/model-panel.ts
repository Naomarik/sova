import type { ModelControl } from "../components/ModelMenu";
import type { ThinkingControl } from "../components/ComposerMenu";
import type { ComposerReason } from "../components/Composer";
import type { SendBlock } from "../../shared/account-setup";
import type { IconName } from "../components/ui";
import { modelLabel, modelProvider } from "./format";
import { providerLabel } from "./model-picker";
import { modelNameFor } from "./models";

/** One row of a flyout panel (the composer's, and this picker's model panel). */
export interface FlyoutRow {
  id: string;
  role: "menuitem" | "menuitemradio" | "menuitemcheckbox";
  icon?: IconName;
  label: string;
  /** The model row's current id, in mono, after the label. */
  value?: string;
  /** The model row's provider, muted, after the value. */
  meta?: string;
  /** A submenu row (the model panel): its "›". */
  chevron?: boolean;
  /** It opens a list (aria-haspopup). The locked Model row doesn't: it opens only its reason. */
  popup?: boolean;
  /** Why the row can't do what it usually does, said to assistive technology on the row itself (aria-describedby). */
  reason?: string;
  /** Why it can't act, shown under its label (a `.popover-item-detail` row) and named as its description. */
  desc?: string;
  /** The "+" menu: a separator goes before this row. */
  sepBefore?: boolean;
  checked?: boolean;
  busy?: boolean;
  disabled: boolean;
  title?: string;
  /** Shares the composer's reason line, so a disabled row reads out why. */
  describe?: boolean;
  /** The login panel's account group the row sits in. */
  group?: string;
  /** A Thinking ladder row's level: its effort ring beside the name. */
  ring?: string;
  run(): void;
}

/** A chat's reason Send is held, and, where another model is a way past it, which: Antigravity switched off here, or no
 *  account for this model (lib/account-setup). */
export type SendHold = ComposerReason & { kind?: "antigravity-off" | SendBlock };

/** What the model picker says while Send is held for `reason`: its words, or nothing while a switch is pending or
 *  another model is a way past it, so the picker stays open for it. */
export const modelPickBlock = (reason: SendHold | null, pending: boolean): { title: string } | null =>
  reason && !pending && !reason.kind ? { title: reason.text } : null;

/**
 * The model panel's rows (§chat.composer/composer-flyout): the Model row, which opens the picker, then
 * one radio per level of the model's thinking ladder when it has more than one. The composer's flyout
 * and the Project Assistant's model control (below) build them here, so both panels are the same.
 */
export function modelPanelRows(o: { model: ModelControl; thinking: ThinkingControl | null | undefined; levels: string[]; openPicker(): void }): FlyoutRow[] {
  const out: FlyoutRow[] = [];
  const model = o.model;
  const pending = model.pending();
  const ref = pending ?? model.model();
  const locked = model.locked?.() === true;
  out.push({
    id: "model",
    role: "menuitem",
    icon: "worker",
    label: "Model",
    value: modelLabel(ref) ?? modelNameFor(ref) ?? "Choose model",
    meta: ref ? providerLabel(modelProvider(ref)) || undefined : undefined,
    // A locked model (an Antigravity chat with messages) opens only its reason: no "›" and no popup promising a list,
    // and the reason on the row itself.
    chevron: !locked,
    popup: !locked,
    ...(locked ? { reason: model.blocked()?.title ?? undefined } : {}),
    busy: !!pending,
    disabled: !!pending,
    title: pending ?? model.model() ?? "Choose model",
    run: () => o.openPicker(),
  });
  const thinking = o.thinking;
  if (thinking && o.levels.length > 1) {
    const why = thinking.blocked();
    const pendingLevel = thinking.pending();
    for (const level of o.levels)
      out.push({
        id: `thinking-${level}`,
        role: "menuitemradio",
        label: level,
        ring: level,
        checked: level === (thinking.level() ?? ""),
        busy: level === pendingLevel,
        disabled: !!why || !!pendingLevel,
        title: why ?? undefined,
        run: () => {
          if (why || pendingLevel || level === thinking.level()) return;
          thinking.choose(level); // the radio follows the server's echo, which may clamp it
        },
      });
  }
  return out;
}
