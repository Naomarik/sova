/**
 * Settings → Accounts' lazy editor shell: the panel (src/lib/accounts-parts.tsx) with each provider part's editor
 * loaded when its part is opened. The opening part (ACC-002: the asked part, the remembered one, or Claude) is drawn
 * on mount; the other parts load only when the person opens them. The factory loads the opening part's slice through
 * the same module loader (loadPartSlice), so only the opening provider's editor and flows load on open.
 */
import { lazy, Show, Suspense, type JSX } from "solid-js";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import type { AccountPart } from "./settings-forms/accounts";
import { AccountsParts } from "./accounts-parts";

interface PartProps {
  props: EditorProps<any>;
  ctx: AccountsEditorCtx;
}
type Body = (props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element;
type Keypart = "ollama-cloud" | "deepseek" | "zai";
type KeyBody = (props: EditorProps<any>, ctx: AccountsEditorCtx, part: Keypart) => JSX.Element;
interface PartModule {
  slice: PartSlice;
  ClaudeBody?: Body;
  OpenAiBody?: Body;
  AntigravityBody?: Body;
  KeyBody?: KeyBody;
  FireworksBody?: Body;
  OtherBody?: Body;
}

/** One loader per provider part: the only place a provider part's module is imported (on open, one-of). */
const loaders: Record<AccountPart, () => Promise<PartModule>> = {
  claude: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-claude"),
  openai: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-openai"),
  antigravity: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-antigravity"),
  "ollama-cloud": () => import(/* on-open: one-of accounts-provider */ "./accounts-part-keys"),
  deepseek: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-keys"),
  zai: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-keys"),
  fireworks: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-fireworks"),
  other: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-other"),
};

/** The provider slice for a part, loaded with its part module. */
export const loadPartSlice = async (part: AccountPart): Promise<PartSlice> => (await loaders[part]()).slice;

/** One provider part's editor, loaded on first render (its part open). */
const loaded = <M extends PartModule>(load: () => Promise<M>, draw: (m: M, p: PartProps) => JSX.Element) =>
  lazy(async () => {
    const m = await load();
    return { default: (p: PartProps) => draw(m, p) };
  });

const Claude = loaded(loaders.claude, (m, p) => m.ClaudeBody!(p.props, p.ctx));
const OpenAI = loaded(loaders.openai, (m, p) => m.OpenAiBody!(p.props, p.ctx));
const Antigravity = loaded(loaders.antigravity, (m, p) => m.AntigravityBody!(p.props, p.ctx));
const keyEditor = (part: Keypart) => loaded(loaders[part], (m, p) => m.KeyBody!(p.props, p.ctx, part));
const Ollama = keyEditor("ollama-cloud");
const DeepSeek = keyEditor("deepseek");
const Zai = keyEditor("zai");
const Fireworks = loaded(loaders.fireworks, (m, p) => m.FireworksBody!(p.props, p.ctx));
const Other = loaded(loaders.other, (m, p) => m.OtherBody!(p.props, p.ctx));

const Loading = (p: { part: AccountPart }): JSX.Element => (
  <p class="accounts-part-loading" data-loading-part={p.part} role="status">
    Loading…
  </p>
);

/** The part's lazy editor in Suspense, with the brief "Loading…" body while its chunk arrives. */
function PartEditor(p: PartProps & { part: AccountPart }): JSX.Element {
  return (
    <Suspense fallback={<Loading part={p.part} />}>
      <Show when={p.part === "claude"}>
        <Claude props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "openai"}>
        <OpenAI props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "antigravity"}>
        <Antigravity props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "ollama-cloud"}>
        <Ollama props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "deepseek"}>
        <DeepSeek props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "zai"}>
        <Zai props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "fireworks"}>
        <Fireworks props={p.props} ctx={p.ctx} />
      </Show>
      <Show when={p.part === "other"}>
        <Other props={p.props} ctx={p.ctx} />
      </Show>
    </Suspense>
  );
}

/** The app's editor draw: the panel with lazy per-provider part bodies. */
export function drawAccountsShell(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  return <AccountsParts props={props} ctx={ctx} body={(part, pr, cx) => <PartEditor part={part} props={pr} ctx={cx} />} />;
}
