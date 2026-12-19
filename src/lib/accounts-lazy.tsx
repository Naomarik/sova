/** Settings → Accounts' lazy click panels: the Claude flow panel and the login rename box load on their clicks. */
export const loadClaudeFlow = async () => (await import(/* user-action */ "./accounts-claude-flow")).ClaudeFlowPanel;
export const loadClaudeRename = async () => (await import(/* user-action */ "./accounts-rename-box")).RenameBox;
