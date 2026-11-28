// The built-in hidden list's Sova entries name the files Sova really writes. A wrong name hides
// nothing and fails silently (the list once hid `sova/api-token`, a file that never existed, while
// the real token stayed readable), so each name is pinned here by hand. pi-config imports nothing
// from Sova: each name below carries a pointer to the Sova code that writes it instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join, relative, sep } from "node:path";
import type { PlatformDefaults } from "../../backend.ts";
import { DarwinSeatbeltBackend } from "../../backends/darwin-seatbelt.ts";
import { LinuxBwrapBackend } from "../../backends/linux-bwrap.ts";

/** What Sova keeps under `<agent dir>/sova/` that a sandboxed chat must not read. */
const SOVA_WRITES = new Map<string, string>([
	// The install token: whoever reads it passes as the user's page. Sova: server/auth.ts tokenFile().
	["auth-token", "file"],
	// Saved MCP secret values. Sova: server/mcp/saved-values.ts mcpSecretsDir().
	["secrets/mcp", "dir"],
	// The topic store: other sessions' return addresses. Sova: server/topic-store.ts (stateRoot()/topics).
	["topics", "dir"],
	// The tunnels' tokens and unit environments. Sova: server/share/tunnel/account-token.ts.
	["tunnels", "dir"],
]);

const home = "/h";
const agentDir = "/agent";
const backends: Array<[string, () => PlatformDefaults]> = [
	["linux-bwrap", () => new LinuxBwrapBackend().platformDefaults({ home, agentDir })],
	["darwin-seatbelt", () => new DarwinSeatbeltBackend().platformDefaults({ home, agentDir })],
];
const sovaDirs = [join(agentDir, "sova"), join(home, ".pi", "agent", "sova")];

/** The hidden entries under one Sova state dir, as paths relative to it. */
function sovaEntries(hidden: string[], dir: string): string[] {
	return hidden.filter((p) => p.startsWith(dir + sep)).map((p) => relative(dir, p).split(sep).join("/"));
}

for (const [name, defaults] of backends) {
	test(`${name}: the install token \`sova/auth-token\` is hidden, in the runtime's agent dir and pi's default one`, () => {
		const { hidden } = defaults();
		for (const dir of sovaDirs) assert.ok(hidden.includes(join(dir, "auth-token")), `${join(dir, "auth-token")} is hidden`);
	});

	test(`${name}: every hidden sova/* entry names something Sova writes, and each one is hidden`, () => {
		const { hidden } = defaults();
		for (const dir of sovaDirs) {
			const entries = sovaEntries(hidden, dir);
			for (const e of entries) assert.ok(SOVA_WRITES.has(e), `${dir}/${e} is on the hidden list but Sova never writes it`);
			assert.deepEqual([...new Set(entries)].sort(), [...SOVA_WRITES.keys()].sort(), `${dir}: exactly Sova's files`);
		}
	});
}
