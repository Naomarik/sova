/**
 * Settings → Accounts' lazy editor shell: the panel (src/lib/accounts-parts.tsx) with each provider part's editor
 * loaded when its part is opened. The opening part (ACC-002: the asked part, the remembered one, or Claude) is drawn
 * on mount; the other parts load only when the person opens them. The factory loads the opening part's slice through
 * the same module loader (loadPartSlice), so only the opening provider's editor and flows load on open.
 */
import { lazy, Suspense, type JSX } from "solid-js";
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
const keysLoader = () => import(/* on-open: one-of accounts-provider */ "./accounts-part-keys");
const loaders: Record<AccountPart, () => Promise<PartModule>> = {
  claude: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-claude"),
  openai: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-openai"),
  antigravity: () => import(/* on-open: one-of accounts-provider */ "./accounts-part-antigravity"),
  "ollama-cloud": keysLoader,
  deepseek: keysLoader,
  zai: keysLoader,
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

const bodies: Record<AccountPart, ReturnType<typeof loaded>> = {
  claude: loaded(loaders.claude, (m, p) => m.ClaudeBody!(p.props, p.ctx)),
  openai: loaded(loaders.openai, (m, p) => m.OpenAiBody!(p.props, p.ctx)),
  antigravity: loaded(loaders.antigravity, (m, p) => m.AntigravityBody!(p.props, p.ctx)),
  "ollama-cloud": loaded(loaders["ollama-cloud"], (m, p) => m.KeyBody!(p.props, p.ctx, "ollama-cloud")),
  deepseek: loaded(loaders.deepseek, (m, p) => m.KeyBody!(p.props, p.ctx, "deepseek")),
  zai: loaded(loaders.zai, (m, p) => m.KeyBody!(p.props, p.ctx, "zai")),
  fireworks: loaded(loaders.fireworks, (m, p) => m.FireworksBody!(p.props, p.ctx)),
  other: loaded(loaders.other, (m, p) => m.OtherBody!(p.props, p.ctx)),
};

const Loading = (p: { part: AccountPart }): JSX.Element => (
  <p class="accounts-part-loading" data-loading-part={p.part} role="status">
    Loading…
  </p>
);

/** The part's lazy editor in Suspense, with the brief "Loading…" body while its chunk arrives. */
function PartEditor(p: PartProps & { part: AccountPart }): JSX.Element {
  const View = bodies[p.part];
  return (
    <Suspense fallback={<Loading part={p.part} />}>
      <View props={p.props} ctx={p.ctx} />
    </Suspense>
  );
}

/** The app's editor draw: the panel with lazy per-provider part bodies. */
export function drawAccountsShell(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  return <AccountsParts props={props} ctx={ctx} body={(part, pr, cx) => <PartEditor part={part} props={pr} ctx={cx} />} />;
}
