/**
 * Settings → Accounts' static editor: the panel (src/lib/accounts-parts.tsx) with every provider part's body imported
 * synchronously. Test-side (R1's SSR render and the kit tests compile this module); the app's screen (AccountsSettings)
 * uses the lazy shell (src/lib/accounts-shell.tsx), so a provider's editor loads only when its part opens.
 */
import type { JSX } from "solid-js";
import type { EditorProps } from "../../shared/settings-kit";
import { AccountsParts } from "./accounts-parts";
import { ClaudeBody } from "./accounts-part-claude";
import { ClaudeFlowPanel } from "./accounts-claude-flow";
import { RenameBox } from "./accounts-rename-box";
import { OpenAiBody } from "./accounts-part-openai";
import { AntigravityBody } from "./accounts-part-antigravity";
import { KeyBody } from "./accounts-part-keys";
import { FireworksBody } from "./accounts-part-fireworks";
import { OtherBody } from "./accounts-part-other";
import type { AccountsEditorCtx } from "./accounts-runtime";
import type { AccountPart } from "./settings-forms/accounts";

function body(part: AccountPart, props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  switch (part) {
    case "claude":
      return ClaudeBody(props, ctx, { flow: ClaudeFlowPanel, rename: RenameBox });
    case "openai":
      return OpenAiBody(props, ctx);
    case "antigravity":
      return AntigravityBody(props, ctx);
    case "ollama-cloud":
    case "deepseek":
    case "zai":
      return KeyBody(props, ctx, part);
    case "fireworks":
      return FireworksBody(props, ctx);
    case "other":
      return OtherBody(props, ctx);
  }
}

/** Draw one Accounts editor render over its factory's context (all parts synchronously). */
export function drawAccountsEditor(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  return <AccountsParts props={props} ctx={ctx} body={body} />;
}
