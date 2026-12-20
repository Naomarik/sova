/**
 * Settings → Accounts' provider parts panel (§1 Providers, design J): the eight provider parts, in today's order, as
 * Kit 68 folded groups closed to a status line (twisty + name + status dot and spoken status), the browser's remembered
 * part (`accounts.tab`, through its kit choice field: the open member is the one the field holds, and opening another
 * picks its value, saving at once), and the hidden marks the parity inventory reads. The panel lives in the screen's
 * entry chunk so the closed parts draw on open without any provider's editor code; the caller supplies each part's
 * body — the app's shell (src/lib/accounts-shell.tsx) loads the opened provider's editor lazily, while the static
 * editor (src/lib/accounts-editor.tsx, R1's SSR render) supplies them synchronously. Kit's fold drawer mounts a body
 * when first opened and keeps it mounted hidden once seen (ACC-006: a sign-in in progress survives a switch until the
 * visit ends); the exclusive group keeps exactly one member open.
 */
import { For, Show, type Component, type JSX } from "solid-js";
import type { EditorProps, FieldBinding, FoldView, FormBinding, GroupDrawerProps } from "../../shared/settings-kit";
import { GROUP_DRAWER } from "../components/form/group";
import { ACCOUNT_PARTS, isPart, type AccountPart } from "./settings-forms/accounts";
import { ACCOUNT_TAB_LABELS, tabMark, type ChipTone } from "./provider-keys-view";
import { antigravityChip } from "./antigravity-chip";
import { sentence } from "./accounts-text";
import type { AccountsEditorCtx } from "./accounts-runtime";

const Dot = (props: { tone: ChipTone }) => <i class={`accounts-tab-dot${props.tone ? ` accounts-tab-dot-${props.tone}` : ""}`} aria-hidden="true" />;

/** One provider part's body renderer: the opened part's editor, given the editor props and the factory's context. */
export type AccountPartBody = (part: AccountPart, props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element;

const Drawer = GROUP_DRAWER as unknown as Component<GroupDrawerProps>;

/** The panel: the provider parts' folded groups and summaries, with each opened part's body drawn by `body`. */
export function AccountsParts(p: { props: EditorProps<any>; ctx: AccountsEditorCtx; body: AccountPartBody }): JSX.Element {
  const { props, ctx } = p;
  const { live } = ctx;
  const tabF = (): FieldBinding<string> => props.fields["accounts.tab"] as FieldBinding<string>;
  /** The part open now, as the factory holds it (null before the screen opens on a part: all folded closed). */
  const openNow = (): string | undefined => ctx.open() ?? undefined;
  // Kit 68's exclusive fold reads its choice field through the binding's value()/pick(). This adapter presents the
  // screen's own open part as that field's value and sends a fold summary's own pick through the factory's
  // setOpenPart (which remembers the part in accounts.tab, reads its endpoints and clears per-item state).
  const openField = (): FieldBinding<string> => {
    const real = tabF();
    return { ...real, value: openNow, pick: (v: string) => ctx.setOpenPart(isPart(v) ? v : null) };
  };
  // The kit's field binding carries its FormBinding at runtime (FieldBinding.form is typed only as FormStatus): the
  // fold's status view checks the real form's loaded/loadError state (Kit 176), so present the real form with only
  // its accounts.tab field replaced by the open-part adapter.
  const viewForm = (): FormBinding<any> => {
    const real = tabF().form as unknown as FormBinding<any>;
    return { ...real, field: () => openField() } as unknown as FormBinding<any>;
  };
  const tabAtOnce = () => {
    const at = tabF().atOnce();
    return at?.state === "failed" ? sentence(at.failure.message) : null;
  };
  /** D3 (ACC-001): Antigravity is listed only while Experimental's Antigravity switch is on (master's tabs filter);
   * while the switch is unread or off it draws no fold and no stale status mark. */
  const shownParts = (): readonly AccountPart[] => ACCOUNT_PARTS.filter((part) => part !== "antigravity" || live.anti.get()?.enabled === true);
  /** D2: Escape on an open kit confirm inside the panel closes ONLY that confirm and returns focus to the row button
   * that opened it (never the Settings dialog); the same stopPropagation/cancel shape as Merge Queue's turn-off
   * confirm (src/lib/merge-queue-keys.ts), applied at the panel that owns every Accounts confirm. Known limit until
   * Kit 187 owns Escape in ConfirmBox for every screen: this handler hears only keys inside the panel, so with focus
   * outside it (for example the footer's Close button) Escape still closes Settings; Accounts drops this handler then. */
  const escapeConfirm = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    const target = e.target as Element | null;
    const panel = e.currentTarget as HTMLElement | null;
    if (!panel || typeof panel.querySelector !== "function") return;
    const closest = (el: Element | null | undefined, sel: string): HTMLElement | null =>
      el && typeof (el as Element).closest === "function" ? ((el as Element).closest(sel) as HTMLElement | null) : null;
    const confirm = closest(target, ".confirm") ?? closest(target, "[data-row]")?.querySelector<HTMLElement>(".confirm") ?? panel.querySelector<HTMLElement>(".confirm");
    if (!confirm) return;
    e.preventDefault();
    e.stopPropagation();
    const row = closest(confirm, "[data-row]");
    const trigger = row?.querySelector<HTMLButtonElement>(".cluster > button") ?? null;
    const cancel = confirm.querySelector<HTMLButtonElement>('button[data-item$="#cancel"]') ?? confirm.querySelector<HTMLButtonElement>(".confirm-actions .button-ghost");
    cancel?.click();
    const back = (): void => trigger?.focus();
    if (typeof queueMicrotask === "function") queueMicrotask(back);
    else setTimeout(back, 0);
  };
  const tabRow = (part: AccountPart): { tone: ChipTone; words: string } => {
    if (part === "antigravity") {
      const c = antigravityChip(live.anti.get()?.status);
      return { tone: c.tone === "info" ? undefined : c.tone, words: c.text };
    }
    return tabMark(part, live.keys.get() ?? undefined);
  };
  const Mark = (sp: { part: AccountPart }): JSX.Element => {
    const m = () => tabRow(sp.part);
    return (
      <span class="accounts-part-mark" data-item="accounts.tab#marks" aria-label={m().words ? `${ACCOUNT_TAB_LABELS[sp.part]}: ${m().words}` : ACCOUNT_TAB_LABELS[sp.part]}>
        <Dot tone={m().tone} />
        <span>{m().words}</span>
      </span>
    );
  };
  // One status view per part's fold summary: the live dot and words (fold.status names one of these views).
  const views: NonNullable<FoldView["views"]> = Object.fromEntries(
    ACCOUNT_PARTS.map((part) => [`accounts-status-${part}`, () => <Mark part={part} />]),
  );
  const view: FoldView = { page: { screen: "accounts" }, forms: [viewForm()], views };

  return (
    <div
      class="accounts-panel"
      data-item="accounts.tab"
      data-testid="accounts-panel"
      aria-labelledby="accounts-tab-label"
      aria-busy={!tabF().form.loaded() && tabF().form.loadError() === null ? "true" : undefined}
      aria-describedby={tabF().dirty() ? "accounts-tab-changed" : undefined}
      onKeyDown={escapeConfirm}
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

        {/* D1: the folds are drawn immediately while the screen reads (Kit's statusRead withholds the live status
            views until the form has read successfully), so the provider parts are usable while loading like
            master's tabs and a cold link can find its fold to scroll to. D3: Antigravity only with its switch on. */}
        <For each={shownParts()}>
          {(part) => (
            <Drawer
              view={view}
              group={ACCOUNT_TAB_LABELS[part]}
              fold={{ summary: ACCOUNT_TAB_LABELS[part], status: `accounts-status-${part}`, exclusive: { field: "accounts.tab", value: part } }}
              items={[]}
              sectionId="providers"
              path={`providers-${part}`}
              renderItems={() => (
                <div class="accounts-part-body" data-part={part}>
                  {p.body(part, props, ctx)}
                </div>
              )}
            />
          )}
        </For>
      </div>
    </div>
  );
}
