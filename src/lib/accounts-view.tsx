/** Settings → Accounts' shared login-row drawing: a login's facts, its name facts and its standing chip. */
import { Show, type JSX } from "solid-js";
import type { ClaudeLoginRow } from "../../shared/protocol";
import type { LoginFacts } from "./claude-login-groups";
import type { ChipTone } from "./provider-keys-view";
import { Chip } from "../components/ui";

/** A login row's facts for ordering/grouping (src/lib/claude-login-groups.ts). */
export const loginFacts = (l: { id: string; label?: string; addedAt?: number; identity: ClaudeLoginRow["identity"] }): LoginFacts => ({
  id: l.id,
  ...(l.label ? { label: l.label } : {}),
  ...(l.addedAt !== undefined ? { addedAt: l.addedAt } : {}),
  ...(l.identity?.accountUuid ? { account: l.identity.accountUuid } : {}),
});

export const factsOf = (l: ClaudeLoginRow): string => {
  const parts = [l.label && l.identity?.email, l.identity?.orgName, l.identity?.planLabel].filter(Boolean) as string[];
  if (l.id === "default") parts.push("Claude Code's own directory");
  return parts.join(" · ");
};

const WINDOWS: Record<string, string> = { five_hour: "5h limit", seven_day: "Weekly limit", seven_day_opus: "Weekly Opus limit", seven_day_sonnet: "Weekly Sonnet limit" };

/** The standing chip today shows for a login (ACC-029). */
export function Standing(props: { login: { id: string; standing: ClaudeLoginRow["standing"]; enabled: boolean; signedIn?: boolean }; ownOut?: boolean }): JSX.Element {
  const s = () => props.login.standing;
  return (
    <Show when={props.login.id === "default" ? !props.ownOut : props.login.signedIn !== false} fallback={<Chip tone={props.login.id === "default" ? undefined : "error"}>Not signed in</Chip>}>
      <Show when={s().state === "limited"}>
        <Chip tone="warn" title={WINDOWS[(s() as { window?: string }).window ?? ""] ?? "Usage limit"}>Limited until {new Date((s() as { until: number }).until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Chip>
      </Show>
      <Show when={s().state === "auth"}>
        <Chip tone="error" title={(s() as { message?: string }).message}>Sign in again</Chip>
      </Show>
      <Show when={s().state === "ready"}>{props.login.enabled ? <Chip tone="success">Ready</Chip> : <Chip>Off</Chip>}</Show>
    </Show>
  );
}

/** The coloured dot on a part's status line. */
export const Dot = (props: { tone: ChipTone }): JSX.Element => <i class={`accounts-tab-dot${props.tone ? ` accounts-tab-dot-${props.tone}` : ""}`} aria-hidden="true" />;

/** An address that breaks after its "@" before anywhere else, where it has to break. Read aloud and copied, it is the same. */
export function Address(props: { text: string }): JSX.Element {
  const at = () => props.text.indexOf("@") + 1;
  return (
    <Show when={at() > 0} fallback={props.text}>
      {props.text.slice(0, at())}
      <wbr />
      {props.text.slice(at())}
    </Show>
  );
}
