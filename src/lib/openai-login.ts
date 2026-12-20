/**
 * Settings → Accounts' OpenAI sign-in words the screen's entry keeps: the Sign Out confirm question (declared
 * confirmBy builder of accounts.openai-sign-out) and whether a flow is still running. The rest of the sign-in's
 * words live in openai-login-view.ts, loaded with the OpenAI part.
 */
import type { OpenAiAccountInfo, OpenAiLoginFlow } from "../../shared/protocol";

export type { OpenAiAccountInfo, OpenAiLoginFlow };

/** The flow is still running: the panel stays open, polls, and closing Settings cancels it. */
export const flowOpen = (f: OpenAiLoginFlow | null | undefined): boolean =>
  !!f && (f.state === "starting" || f.state === "code" || f.state === "browser" || f.state === "finishing");

/** What Sign Out's question says goes away, then what stays. */
export function signOutText(info: OpenAiAccountInfo): string {
  const who = info.email ?? "OpenAI";
  const where = info.meshSharesLogins
    ? `Sova signs ${who} out here and on the other devices that share sign-ins.`
    : `Sova signs ${who} out on this device.`;
  return `${where} Chats on ChatGPT models stop until you sign in again. The Codex app's sign-in and other providers' stay.`;
}
