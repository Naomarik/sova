import { createResource } from "solid-js";
import { getClaudeCliStatus } from "../../lib/api";
import { accountSetup } from "../../lib/account-setup";
import { AccountsPanel } from "../ProviderKeys";

/** The Accounts screen: its sign-ins, with Claude's CLI line under them. Mounted only while its tab is open: the
    logins and their standing are read when it opens, and closing Settings cancels a sign-in still waiting for its code. */
export function AccountsScreen() {
  return <AccountsPanel claudeCli={() => <ClaudeCliStatusLine />} />;
}

/**
 * Accounts → Claude's line under its sign-ins (§app.claude-logins/cli-status): whether the Claude Code CLI was
 * found, and how many of its models the picker has. A line, not a control — the provider is always
 * on. Read when the tab opens (the panel is mounted only while its tab is): the probe spawns
 * `claude --version` on the server.
 */
function ClaudeCliStatusLine() {
  // Asked again when the program comes or goes, so the line never says missing beside an Add Login that works.
  const [cliStatus] = createResource(() => `program ${accountSetup()?.claude.program}`, () => getClaudeCliStatus());
  const statusLine = () => {
    if (cliStatus.loading) return "Checking for the Claude Code CLI…";
    const status = cliStatus.error ? undefined : cliStatus();
    if (!status) return "";
    if (status.error) return `Claude Code CLI: ${status.error}`;
    const count = status.models ?? 0;
    return count > 0
      ? `Claude Code CLI ${status.version} · ${count} ${count === 1 ? "model" : "models"} in the picker.`
      : `Claude Code CLI ${status.version} found, but no models are registered yet — start a session, or restart the server.`;
  };
  return <p class="settings-intro">{statusLine()}</p>;
}
