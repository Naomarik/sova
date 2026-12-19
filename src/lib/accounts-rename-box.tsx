/** Settings → Accounts' inline rename box for a Claude login (opened on a click, user action). */
import { type JSX } from "solid-js";
import type { ClaudeLoginRow } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { partOf } from "./accounts-part-utils";
import { TextRow } from "../components/form/rows";
import { PartSaveButton, pressPartSave, saveOff } from "../components/form/part-save";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-rename-box");

  export function RenameBox(props: { ctx: AccountsEditorCtx; edit: EditorProps<any>; l: ClaudeLoginRow; called: string; onDone: () => void }): JSX.Element {
  const edit = props.edit;
    // The rename box edits a per-login label part: Save Name saves the form, Escape or Cancel closes it.
    const part = () =>
      partOf(props.edit, "accounts.claude-logins", `label:${props.l.id}`, {
        label: `Name of ${props.called}`,
        kind: "text",
        rule: LOGIN_NAME_RULE,
        read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === props.l.id)?.label ?? "",
        toValue: (whole: ClaudeLoginRow[] | undefined, v: string) => (whole ?? []).map((r) => (r.id === props.l.id ? { ...r, label: v.trim() || undefined } : r)),
      });
    const submit = () => {
      if (saveOff(part()).ignore) return;
      void pressPartSave(part(), () => props.onDone());
    };
    return (
      <div
        class="accounts-rename"
        data-item="accounts.claude-logins#rename"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.onDone();
          } else if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div data-item="accounts.claude-logins#rename-keys">
          <TextRow field={part()} copy={{ placeholder: props.called }} />
        </div>
        <span class="button-row">
          <PartSaveButton field={part()} label="Save Name" onSaved={() => props.onDone()} />
          <button type="button" class="button button-ghost button-sm" data-local="Cancel Rename" onClick={props.onDone}>
            Cancel
          </button>
        </span>
      </div>
    );
  }
