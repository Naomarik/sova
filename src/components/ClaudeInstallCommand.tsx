import { CLAUDE_INSTALL_COMMAND } from "../../shared/account-setup";
import { copyText } from "../lib/ui-state";
import { CopyButton } from "./ui";

/** The line that installs Claude Code, to read and to copy. */
export function ClaudeInstallCommand() {
  return (
    <div class="connect-account-command">
      <code>{CLAUDE_INSTALL_COMMAND}</code>
      <CopyButton label="Copy Command" text={() => CLAUDE_INSTALL_COMMAND} onCopy={(t) => copyText(t, "Command copied.")} />
    </div>
  );
}
