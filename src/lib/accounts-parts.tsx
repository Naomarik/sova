/**
 * Settings → Accounts' provider parts panel (§1 Providers, design J): the eight provider parts, in today's order, as
 * disclosures closed to a status line (twisty + name + status dot and spoken status), the browser's remembered part
 * (`accounts.tab`, saved through its kit field when a part is opened) and the hidden marks the parity inventory reads.
 * The panel lives in the screen's entry chunk so the closed parts draw on open without any provider's editor code;
 * the caller supplies each part's body — the app's shell (src/lib/accounts-shell.tsx) loads the opened provider's
 * editor lazily, while the static editor (src/lib/accounts-editor.tsx, R1's SSR render) supplies them synchronously.
 * At most one part is open (and its body mounted) at a time: opening another closes the one before it.
 */
import { For, Show, type JSX } from "solid-js";
import type { EditorProps, FieldBinding } from "../../shared/settings-kit";
import { ACCOUNT_TAB_LABELS, tabMark, type ChipTone } from "./provider-keys-view";
import { antigravityChip } from "./antigravity-chip";
import type { AccountsEditorCtx } from "./accounts-runtime";
import type { AccountPart } from "./settings-forms/accounts";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
const Dot = (props: { tone: ChipTone }) => <i class={`accounts-tab-dot${props.tone ? ` accounts-tab-dot-${props.tone}` : ""}`} aria-hidden="true" />;

/** One provider part's body renderer: the opened part's editor, given the editor props and the factory's context. */
export type AccountPartBody = (part: AccountPart, props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element;

/** The panel: the provider parts' disclosures and summaries, with each opened part's body drawn by `body`. */
export function AccountsParts(p: { props: EditorProps<any>; ctx: AccountsEditorCtx; body: AccountPartBody }): JSX.Element {
  const { props, ctx } = p;
  const { live, open, setOpenPart } = ctx;
  const openSection = (part: AccountPart): boolean => open() === part;
  const tabF = (): FieldBinding<string> => props.fields["accounts.tab"] as FieldBinding<string>;
  const tabAtOnce = () => {
    const at = tabF().atOnce();
    return at?.state === "failed" ? sentence(at.failure.message) : null;
  };
  const tabRow = (part: AccountPart): { tone: ChipTone; words: string } => {
    if (part === "antigravity") {
      const c = antigravityChip(live.anti.get()?.status);
      return { tone: c.tone === "info" ? undefined : c.tone, words: c.text };
    }
    return tabMark(part, live.keys.get() ?? undefined);
  };
  const choose = (part: AccountPart) => setOpenPart(open() === part ? null : part);

  const Summary = (sp: { part: AccountPart }): JSX.Element => {
    const m = () => tabRow(sp.part);
    const isOpen = () => openSection(sp.part);
    return (
      <summary
        class="accounts-part-summary"
        onClick={(e) => {
          e.preventDefault();
          choose(sp.part);
        }}
      >
        <span class="accounts-part-twisty" aria-hidden="true">{isOpen() ? "▾" : "▸"}</span>
        <span class="accounts-part-name">{ACCOUNT_TAB_LABELS[sp.part]}</span>
        <span class="accounts-part-mark" data-item="accounts.tab#marks" aria-label={m().words ? `${ACCOUNT_TAB_LABELS[sp.part]}: ${m().words}` : ACCOUNT_TAB_LABELS[sp.part]}>
          <Dot tone={m().tone} />
          <span>{m().words}</span>
        </span>
      </summary>
    );
  };

  const Part = (sp: { part: AccountPart }): JSX.Element => (
    <details class="disc boxed accounts-part" data-part={sp.part} open={openSection(sp.part)}>
      <Summary part={sp.part} />
      <div class="disc-body" hidden={!openSection(sp.part)}>
        <Show when={openSection(sp.part)}>{p.body(sp.part, props, ctx)}</Show>
      </div>
    </details>
  );

  return (
    <div
      class="accounts-panel"
      data-item="accounts.tab"
      data-testid="accounts-panel"
      aria-labelledby="accounts-tab-label"
      aria-busy={!tabF().form.loaded() && tabF().form.loadError() === null ? "true" : undefined}
      aria-describedby={tabF().dirty() ? "accounts-tab-changed" : undefined}
    >
      <span class="visually-hidden" id="accounts-tab-label">
        Provider
      </span>
      <Show when={tabF().dirty()}>
        <span class="visually-hidden" id="accounts-tab-changed">
          Changed
        </span>
      </Show>
      <Show when={tabAtOnce()}>
        {(m) => (
          <span class="field-error row-failed" role="alert" data-item="accounts.tab#failed">
            {m()}
          </span>
        )}
      </Show>
      <div class="accounts-parts" data-item="accounts.tab#keys">
        <div data-item="accounts.tab#opens" class="visually-hidden">
          Opens on the part a link asked for, else the part last open in this browser, else Claude.
        </div>
        <div data-item="accounts.tab#phone" class="visually-hidden">
          The provider parts stack vertically at phone width.
        </div>
        <div data-item="accounts.tab#kept-alive" class="visually-hidden">
          A sign-in section stays alive once opened; a shown key hides when its part closes.
        </div>

        <Part part="claude" />
        <Part part="openai" />
        <Part part="antigravity" />
        <For each={["ollama-cloud", "deepseek", "zai", "fireworks"] as const}>{(part) => <Part part={part} />}</For>
        <Part part="other" />
      </div>
    </div>
  );
}
