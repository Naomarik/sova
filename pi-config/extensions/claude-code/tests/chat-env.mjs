// A chat process's own variables: a test run by hand from a Sova chat or team member carries that chat's
// identity (its socket, session file, team membership, wake and job dirs), and code under test would act as
// that chat. The list scripts/test-env.mjs CHAT_ENV holds (a copy: pi-config imports nothing of Sova's;
// scripts/merge-checks/ext-suites-home.integration.test.ts holds them equal). No side effects: hermetic-env.mjs
// and sandbox/tests/redteam-home.mjs import it.
export const CHAT_ENV = [
	"SOVA_CHAT_SOCK", "SOVA_CHAT_PATH", "SOVA_CHAT_ID", "SOVA_CHAT_UNIT", "SOVA_CHAT_BUILD", "SOVA_CHAT_STATE_ROOT",
	"SOVA_CHAT_HOMES_ROOT", "SOVA_CHAT_HOME", "SOVA_CHAT_LIVE_ROOT", "SOVA_CHAT_COPIES_ROOT", "SOVA_CALLER_KEY", "SOVA_URL",
	"SOVA_CLAUDE_LOGIN_CONTEXT", "SOVA_SPEC_LANDED_FILE", "SOVA_SPEC_AGREED_FILE", "SOVA_SHARED_DIR", "SOVA_WAKE_DIR", "SOVA_WAKE_WORKER", "SOVA_JOBS_DIR",
	"SOVA_JOBS_UNIT_PREFIX", "SOVA_JOB_CARDS", "SOVA_JOB_CALL", "SOVA_SPEC_CORE", "SOVA_CPU_NOTES",
	"PI_SESSION_ID", "PI_SESSION_FILE", "PI_SUBAGENTS_TEAM_MEMBER", "PI_SUBAGENT_BUILTIN_TOOLS",
];
