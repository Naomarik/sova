/** Settings → Accounts' inline rename box for a Claude login (opened on a click, user action). */
import { onCleanup, onMount, type JSX } from "solid-js";
import type { ClaudeLoginRow } from "../../shared/protocol";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import type { RenameProps } from "./accounts-claude-rows";
import { partOf } from "./accounts-part-utils";
import { TextRow } from "../components/form/rows";
import { PartSaveButton, pressPartSave } from "../components/form/part-save";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-rename-box");

export function RenameBox(props: RenameProps): JSX.Element {
  const edit = props.edit;
  let box: HTMLDivElement | undefined;
  // The rename box edits a per-login label part: Save Name saves the form, Escape or Cancel discards what was typed.
  const part = () =>
    partOf(edit, "accounts.claude-logins", `label:${props.l.id}`, {
      label: `Name of ${props.called}`,
      kind: "text",
      rule: LOGIN_NAME_RULE,
      read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === props.l.id)?.label ?? "",
      toValue: (whole: ClaudeLoginRow[] | undefined, v: string) => (whole ?? []).map((r) => (r.id === props.l.id ? { ...r, label: v.trim() || undefined } : r)),
    });
  const cancel = () => {
    const p = part();
    const saved = p.saved() ?? "";
    if (p.dirty() || p.text() !== saved) p.pick(saved);
    props.onDone();
  };
  const submit = () => {
    const p = part();
    if (!p.dirty()) {
      if (p.problem() === null && p.disabled() === null) cancel();
      return;
    }
    void pressPartSave(p, () => props.onDone());
  };
  onMount(() => {
    const input = box?.querySelector("input");
    input?.focus();
    input?.select();
  });
  onCleanup(() => {
    const p = part();
    if (p.dirty() || p.text() !== (p.saved() ?? "")) p.pick(p.saved() ?? "");
  });
  return (
    <div
      class="accounts-rename"
      data-item="accounts.claude-logins#rename"
      ref={box}
      onKeyDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          cancel();
        } else if (e.key === "Enter") {
          e.preventDefault();
          submit();
        }
      }}
    >
      <div data-item="accounts.claude-logins#rename-keys">
        <TextRow field={part()} copy={{ placeholder: props.name }} />
      </div>
      <span class="button-row">
        <PartSaveButton field={part()} label="Save Name" onSaved={() => props.onDone()} />
        <button type="button" class="button button-ghost button-sm" data-local="Cancel Rename" onClick={cancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}
