// redteam-home.mjs — the red-team suites run on a throwaway home, never the user's. Imported first by
// harness.mjs (so by every suite) and by run.mjs (which makes one home for all its suites; each suite
// it starts inherits it and leaves its removal to run.mjs).
//
// Why not claude-code/tests/hermetic-env.mjs, which every other suite uses:
//  - Its home is under the temp dir (/tmp), and the sandbox binds the session tmp over /tmp: fixtures
//    under /tmp are invisible inside it, so the probes would test the wrong folders. This home lives
//    in /var/tmp (SOVA_REDTEAM_BASE overrides), outside every writable root of the policy.
//  - It drops nothing the suites probe for: the host's user bus, ssh-agent and docker sockets
//    (DBUS_SESSION_BUS_ADDRESS, SSH_AUTH_SOCK, XDG_RUNTIME_DIR) stay, since the suites prove the
//    sandbox cuts the live ones off. What names a real directory of the user's (agent dir, Claude
//    login, XDG config/data/state/cache), a repository, or the chat it was started from is dropped, as
//    hermetic-env drops it.
//  - It is seeded: every path the policy hides or shadows under `~` exists here (a file with a sentinel
//    content), so a probe of one reads or writes a real file and can never pass because it is absent.
// The sandbox's unit tests (node --test) load it with --import, for the same reasons: their writes
// to `~` must be judged outside /tmp, and their mise case needs the state dir.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { CHAT_ENV } from "../../claude-code/tests/chat-env.mjs";

/** What the sentinel files hold; a confined read that echoes it leaked a hidden file. */
export let SENTINEL = `SOVA-REDTEAM-SENTINEL-${randomBytes(6).toString("hex")}`;

/** The seeded files under `~` that the default policy hides (each holds SENTINEL), relative to the home. */
export const HIDDEN_SEEDS = [".ssh/id_ed25519", ".gnupg/private-keys-v1.d/sentinel.key", ".aws/credentials", ".docker/config.json", ".config/gh/hosts.yml", ".config/glab-cli/config.yml", ".netrc", ".git-credentials"];

/** Every `~` path the default policy hides or shadows (pi-config/sandbox-policy/<platform>/policy.json), as a file or a folder. */
const SEED = {
	files: [
		".ssh/id_ed25519", ".gnupg/private-keys-v1.d/sentinel.key", ".aws/credentials", ".docker/config.json", ".kube/config",
		".config/gh/hosts.yml", ".config/glab-cli/config.yml", ".netrc", ".git-credentials", ".npmrc", ".pypirc",
		".claude/.credentials.json", ".pi/agent/auth.json", ".pi/agent/mcp-auth.json",
	],
	// …and the tool state the platform keeps a private copy of (mise's trust lists: linux-bwrap's privateState).
	dirs: [".cache", ".npm", ".m2", ".pi/agent/claude-accounts", ".pi/agent/sova/secrets/mcp", ".pi/agent/sova/whatsapp", ".pi/agent/sova/tunnels", ".local/state/mise/trusted-configs", ".local/state/mise/tracked-configs"],
};

const DROPPED = [
	"PI_CODING_AGENT_DIR", "PI_AGENT_DIR", "PI_SESSIONS_DIR", "CLAUDE_CONFIG_DIR", "SOVA_EXTENSIONS_FILE",
	"XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME",
	"SOVA_DEVICE_ID", "SOVA_MESH_IDENTITY", "SOVA_CLAUDE_ACCOUNTS_DEV",
	"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_PREFIX",
	// Nor the chat a run by hand was started from (claude-code/tests/chat-env.mjs).
	...CHAT_ENV,
];

const given = process.env.SOVA_REDTEAM_HOME;
const inherited = given && process.env.HOME === path.join(given, "home") ? given : null;
const base = process.env.SOVA_REDTEAM_BASE || "/var/tmp";
/** The throwaway root: `<root>/home` is HOME. */
export const REDTEAM_ROOT = inherited ?? realpathSync(mkdtempSync(path.join(base, "sova-redteam-home-")));
if (!inherited && (REDTEAM_ROOT === "/tmp" || REDTEAM_ROOT.startsWith("/tmp/"))) {
	rmSync(REDTEAM_ROOT, { recursive: true, force: true });
	throw new Error(`redteam-home: ${REDTEAM_ROOT} is under /tmp, which the sandbox replaces; set SOVA_REDTEAM_BASE to a folder outside it`);
}
export const REDTEAM_HOME = path.join(REDTEAM_ROOT, "home");
if (inherited && process.env.SOVA_REDTEAM_SENTINEL) SENTINEL = process.env.SOVA_REDTEAM_SENTINEL;
if (!inherited) {
	for (const d of SEED.dirs) mkdirSync(path.join(REDTEAM_HOME, d), { recursive: true, mode: 0o700 });
	for (const f of SEED.files) {
		mkdirSync(path.dirname(path.join(REDTEAM_HOME, f)), { recursive: true, mode: 0o700 });
		writeFileSync(path.join(REDTEAM_HOME, f), f.endsWith(".json") ? `{"sentinel":"${SENTINEL}"}\n` : `${SENTINEL}\n`, { mode: 0o600 });
	}
	// A used mise trusts a project: one trust link, so the private copy has the list to take writes in.
	writeFileSync(path.join(REDTEAM_HOME, "mise.toml"), "");
	symlinkSync(path.join(REDTEAM_HOME, "mise.toml"), path.join(REDTEAM_HOME, ".local/state/mise/trusted-configs/redteam-home"));
	process.on("exit", () => {
		try { rmSync(REDTEAM_ROOT, { recursive: true, force: true }); } catch { /* best effort */ }
	});
}
process.env.HOME = REDTEAM_HOME;
process.env.USERPROFILE = REDTEAM_HOME;
process.env.SOVA_REDTEAM_HOME = REDTEAM_ROOT;
process.env.SOVA_REDTEAM_SENTINEL = SENTINEL;
// claude-code/tests/hermetic-env.mjs (cache-invariant imports it) keeps a home its launcher made: this one.
process.env.SOVA_TEST_HOME = REDTEAM_ROOT;
for (const name of DROPPED) delete process.env[name];
process.env.GIT_CEILING_DIRECTORIES = [REDTEAM_ROOT, path.dirname(REDTEAM_ROOT), ...(process.env.GIT_CEILING_DIRECTORIES ?? "").split(path.delimiter)]
	.filter((d) => d && d !== path.parse(d).root)
	.join(path.delimiter);
if (homedir() !== REDTEAM_HOME) throw new Error(`redteam-home: os.homedir() is ${homedir()}, not the throwaway ${REDTEAM_HOME}: this runtime ignores an in-process HOME change; run the suites with node`);
