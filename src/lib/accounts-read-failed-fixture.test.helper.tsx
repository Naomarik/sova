/**
 * Fixture for D6's failed-read test (src/lib/accounts-read-failed.test.ts): the real Accounts form, live state,
 * factory and provider-parts panel drawn through the kit's PageView over a transport the test supplies, mounted in
 * the universal DOM shim (src/lib/test-dom-shim.test.helper.ts). Provider bodies are plain markers: the reads,
 * banner, Try Again, fold summaries and status marks are the screen's real ones.
 */
import { createComponent, createSignal, untrack, type Component, type JSX } from "solid-js";
import type { EditorProps, FormBinding, Transport } from "../../shared/settings-kit";
import { PageView } from "../components/form/page";
import { FOLD_DRAWER } from "../components/form/fold";
import { GROUP_DRAWER } from "../components/form/group";
import { PAGE } from "./settings-pages/accounts";
import { AccountsParts } from "./accounts-parts";
import { createAccountsScreen, type AccountsEditorCtx, type AccountsOverrides, type AccountsScreen } from "./accounts-screen";
import { ACCOUNTS_WORDS, createAccountsLive, makeAccountsForm, type AccountPart, type AccountsLive } from "./settings-forms/accounts";
import type { Cell, Cells } from "./settings-kit/cells";

export const ACCOUNTS_PAGE_DRAWERS = { fold: FOLD_DRAWER, group: GROUP_DRAWER };

/** Solid client signals as the screen's cells (this module runs under the universal compiler's client Solid), so
 * PageView redraws when the form's read lands or fails. */
function reactiveCells(): Cells {
  return {
    cell<T>(initial: T): Cell<T> {
      const [get, set] = createSignal<T>(initial);
      return { get, set: (v: T) => void untrack(() => set(() => v)) };
    },
    untracked: (fn) => untrack(fn),
  };
}

export interface AccountsPageApp {
  live: AccountsLive;
  form: FormBinding<any>;
  screen: AccountsScreen;
}

/** Build the real form, factory and panel editor over `t`; `o` overrides timing/slices as the other tests do. */
export function buildAccountsPage(t: Transport, o: AccountsOverrides = {}): AccountsPageApp {
  const cells = reactiveCells();
  const live = createAccountsLive(cells);
  const form = makeAccountsForm(t, cells, live);
  let draw: ((props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element) | null = null;
  const screen = createAccountsScreen([form], t, cells, live, {
    ...o,
    editor: (props, ctx) => (draw ? draw(props, ctx) : null!),
    loadSlice: async () => ({ openaiSignIn: () => ({}) as never, openaiSignOut: () => ({}) as never, antiCheck: () => ({}) as never }),
    reloadModels: async () => undefined,
  });
  draw = (props, ctx) => createComponent(AccountsParts, { props, ctx, body: (part: AccountPart) => `[body:${part}]` as unknown as JSX.Element });
  return { live, form, screen };
}

/** The screen's PageView over the built app. */
export function AccountsPage(props: { app: AccountsPageApp }): JSX.Element {
  const { form, screen } = props.app;
  return createComponent(PageView as unknown as Component<Record<string, unknown>>, {
    page: PAGE,
    forms: [form],
    words: ACCOUNTS_WORDS,
    editors: screen.editors,
    actions: screen.actions,
    facts: screen.facts,
    rowDrawers: ACCOUNTS_PAGE_DRAWERS,
  }) as unknown as JSX.Element;
}
