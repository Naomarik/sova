/** Settings → Accounts: the key provider parts (Ollama Cloud, DeepSeek, Z.ai): the shared key row only. */
import { Show, type JSX } from "solid-js";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import * as keysSlice from "./accounts-slice-keys";
import { KeyRow } from "./accounts-key-row";

export const slice: PartSlice = { ...keysSlice };

export function KeyBody(props: EditorProps<any>, ctx: AccountsEditorCtx, p: "ollama-cloud" | "deepseek" | "zai"): JSX.Element {
  const info = () => ctx.live.keys.get();
  return (
    <Show when={info()?.rows.find((r) => r.provider === p || r.tab === p)}>
      {(row) => <KeyRow ctx={ctx} edit={props} provider={row().provider} title={`${row().name} API key`} info={info()!} row={row()} />}
    </Show>
  );
}
