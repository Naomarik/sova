/**
 * Settings → Accounts' lazy editor shell: the panel (src/lib/accounts-parts.tsx) with each provider part's editor
 * loaded when its part is opened. The opening part (ACC-002: the asked part, the remembered one, or Claude) is drawn
 * on mount; the other parts load only when the person opens them. While a part's editor loads, the part shows the
 * brief "Loading…" in its body (the body stays inside the open disclosure, no flash or layout jump).
 */
import { lazy, Show, Suspense, type JSX } from "solid-js";
import type { EditorProps } from "../../shared/settings-kit";
import { AccountsParts } from "./accounts-parts";
import type { AccountsEditorCtx } from "./accounts-screen";
import type { AccountPart } from "./settings-forms/accounts";

interface PartProps {
  props: EditorProps<any>;
  ctx: AccountsEditorCtx;
}
interface KeyProps extends PartProps {
  part: "ollama-cloud" | "deepseek" | "zai";
}

/** One provider part's editor, loaded on first render (its part open). */
const loaded = <M,>(load: () => Promise<M>, draw: (m: M, p: PartProps) => JSX.Element) =>
  lazy(async () => {
    const m = await load();
    return { default: (p: PartProps) => draw(m, p) };
  });

const Claude = loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-claude"), (m, p) => m.ClaudeBody(p.props, p.ctx));
const OpenAI = loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-openai"), (m, p) => m.OpenAiBody(p.props, p.ctx));
const Antigravity = loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-antigravity"), (m, p) => m.AntigravityBody(p.props, p.ctx));
const keyEditor = (part: KeyProps["part"]) => loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-keys"), (m, p) => m.KeyBody(p.props, p.ctx, part));
const Ollama = keyEditor("ollama-cloud");
const DeepSeek = keyEditor("deepseek");
const Zai = keyEditor("zai");
const Fireworks = loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-fireworks"), (m, p) => m.FireworksBody(p.props, p.ctx));
const Other = loaded(() => import(/* on-open: one-of accounts-provider */ "./accounts-part-other"), (m, p) => m.OtherBody(p.props, p.ctx));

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
