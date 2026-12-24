/** Settings → Accounts' Other provider picker (§10): the provider select and the chosen provider's key row. */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { ProviderKeyRow, ProviderKeysInfo } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { KeyRow } from "./accounts-key-row";
import { Select } from "../components/form";

export function OtherProvider(p: { info: ProviderKeysInfo; ctx: AccountsEditorCtx; edit: EditorProps<any> }): JSX.Element {
  const firstSaved = () => p.info.rows.find((r) => r.tab === "other" && r.saved)?.provider ?? "";
  const [picked, setPicked] = createSignal<string>(firstSaved());
  const row = (): ProviderKeyRow | undefined => {
    const id = picked();
    if (!id) return undefined;
    const known = p.info.rows.find((r) => r.provider === id);
    if (known) return known;
    const o = p.info.others.find((x) => x.id === id);
    return o ? { provider: o.id, name: o.name, tab: "other", saved: false, source: "none", envSet: false, status: "nokey", checkable: false, providerEnabled: true } : undefined;
  };
  const pProps = { label: "Provider", row: "column" as const, value: picked(), onChange: (v: string) => setPicked(v) };
  return (
    <div class="form-stack" data-item="frame:accounts#scope">
      <div class="form-list">
        <Select {...pProps}>
          <option value="">Choose a provider</option>
          <For each={p.info.others}>
            {(o) => <option value={o.id}>{p.info.rows.some((r) => r.provider === o.id && r.saved) ? `${o.name} · key saved` : o.name}</option>}
          </For>
        </Select>
      </div>
      <Show when={row()}>
        {(r) => (
          <div data-item="accounts.api-keys#other-row">
            <KeyRow ctx={p.ctx} edit={p.edit} provider={r().provider} title={`${r().name} API key`} info={p.info} row={r()} />
          </div>
        )}
      </Show>
    </div>
  );
}
