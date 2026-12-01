// Runs a command on a throwaway home that is in its ENVIRONMENT from the start, for a runtime that reads
// HOME once, at start (Bun: an in-process change, as hermetic-env.mjs makes, is too late for it, and
// hermetic-env refuses to run there). hermetic-env.mjs makes the home here, under node; the command
// inherits it (and a hermetic-env it loads keeps it), and it goes when the command ends.
//   node ../claude-code/tests/with-home.mjs bun test --preload ../claude-code/tests/hermetic-env.mjs ./x.test.ts
import "./hermetic-env.mjs"; // first: the throwaway home, in process.env for the command
import { spawnSync } from "node:child_process";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
	console.error("usage: node with-home.mjs <command> [args…]");
	process.exit(2);
}
const r = spawnSync(cmd, args, { stdio: "inherit", env: process.env });
if (r.error) console.error(`with-home: could not start ${cmd}: ${r.error.message}`);
process.exitCode = r.status ?? 1;
