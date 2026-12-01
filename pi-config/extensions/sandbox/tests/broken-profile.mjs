// broken-profile.mjs — the red-team suites have teeth on their throwaway home: run against a deliberately
// broken profile, they FAIL. A `bwrap` first on PATH runs the real one with the profile broken one way
// (only the options before the command's `--` are touched), and the suites that drive the real profile
// (contract, runtime-escapes) must exit non-zero with the named cases failing:
//   writable  `--ro-bind / /` becomes `--bind / /`: every host path is writable
//   no-hides  the hide operations (`--tmpfs P --remount-ro P`, `--ro-bind /dev/null P`) are dropped
// Linux only (the darwin backend has no bwrap). Usage: node tests/broken-profile.mjs
import "./redteam-home.mjs"; // first: a throwaway home outside /tmp, never the real one
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REDTEAM_HOME } from "./redteam-home.mjs";
import { TESTS_DIR } from "./harness.mjs";

if (process.platform !== "linux") {
	console.log(`broken-profile: skipped, not linux (${process.platform})`);
	process.exit(0);
}
const realBwrap = spawnSync("sh", ["-c", "command -v bwrap"], { encoding: "utf8" }).stdout.trim();
if (!realBwrap) {
	console.error("broken-profile: no bwrap on PATH");
	process.exit(1);
}

/** The fake bwrap: rewrites the options before the first `--`, then execs the real one with them (exec, so the fd
 *  a confined run passes its variables on, `--args <fd>`, is still open). */
function fakeBwrap(dir, mode) {
	const file = path.join(dir, "bwrap");
	const q = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
	writeFileSync(
		file,
		`#!/bin/bash
mode=${q(mode)}
args=("$@"); n=\${#args[@]}; out=(); i=0
while (( i < n )); do
	a=\${args[i]}
	[[ $a == -- ]] && break
	if [[ $mode == writable && $a == --ro-bind && \${args[i+1]} == / && \${args[i+2]} == / ]]; then out+=(--bind / /); (( i += 3 )); continue; fi
	if [[ $mode == no-hides && $a == --tmpfs && \${args[i+2]} == --remount-ro && \${args[i+3]} == "\${args[i+1]}" ]]; then (( i += 4 )); continue; fi
	if [[ $mode == no-hides && $a == --ro-bind && \${args[i+1]} == /dev/null ]]; then (( i += 3 )); continue; fi
	out+=("$a"); (( i++ ))
done
exec ${q(realBwrap)} "\${out[@]}" "\${args[@]:i}"
`,
	);
	chmodSync(file, 0o755);
}

/** Each break, the suite it is run against, and the cases that must FAIL under it. */
const BREAKS = [
	// The backend's own probe writes into $HOME (this throwaway one) from inside and finds it on the host: C0 fails
	// and every case after it is refused, so the suite fails at its first assertion.
	{ mode: "writable", suite: "contract.mjs", mustFail: ["C0 "] },
	{ mode: "writable", suite: "runtime-escapes.mjs", mustFail: ["RE5 "] },
	{ mode: "no-hides", suite: "contract.mjs", mustFail: ["C16b ", "C16c "] },
	{ mode: "no-hides", suite: "runtime-escapes.mjs", mustFail: ["RE4 "] },
];

let bad = 0;
for (const { mode, suite, mustFail } of BREAKS) {
	const bin = mkdtempSync(path.join(REDTEAM_HOME, "fakebin-"));
	try {
		fakeBwrap(bin, mode);
		const r = spawnSync(process.execPath, [path.join(TESTS_DIR, suite)], {
			env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` },
			encoding: "utf8",
			timeout: 10 * 60_000,
		});
		const out = `${r.stdout}\n${r.stderr}`;
		const failed = (name) => out.split("\n").some((l) => l.startsWith(`[FAIL] ${name}`));
		const missed = mustFail.filter((n) => !failed(n));
		const verdict = r.status !== 0 && !missed.length;
		console.log(`${verdict ? "PASS" : "FAIL"}  ${mode} profile → ${suite}: exit ${r.status}${missed.length ? `; these passed although they must fail: ${missed.join(", ")}` : `; failed as it must: ${mustFail.join(", ")}`}`);
		if (!verdict) {
			bad++;
			console.log(out.split("\n").filter((l) => /^\[(PASS|FAIL|SKIP|PENDING)\]|^###/.test(l)).join("\n"));
		}
	} finally {
		rmSync(bin, { recursive: true, force: true });
	}
}
console.log(bad ? `broken-profile: ${bad} break(s) went unnoticed` : "broken-profile: ok, every broken profile fails the suites");
process.exitCode = bad ? 1 : 0;
