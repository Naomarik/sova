/**
 * The stand-in pi context a Claude Code launch's hand-off record hands the provider extension's session_start and
 * session_shutdown (server/settings-proof/handoff-claude-code.test.helper.ts): the session's folder, a stand-in
 * session manager (its id, an empty branch) and a silent UI. A stand-in pi piece, kept in a `tests/` folder so the
 * harness boundary ratchet counts it as test code, as it counts the receiver tests' own stand-ins. Test code only.
 */
export const claudeLaunchCtx = (cwd: string) => ({ cwd, sessionManager: { getSessionId: () => "pi-session-1", getBranch: () => [] }, ui: { notify() {} } });
