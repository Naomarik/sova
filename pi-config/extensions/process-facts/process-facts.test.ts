// Run: pnpm test pi-config/extensions/process-facts/process-facts.test.ts. The process-facts module's readings (pure,
// over stand-in `ps`/`lsof` output) and which reader a host gets.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	chooseProcessFacts,
	inProcessFacts,
	parseEtime,
	parseLsofNames,
	parsePsEnv,
	parsePsEnvironments,
	parsePsPrograms,
	parsePsRss,
	psFacts,
	type AsyncExec,
	type SyncExec,
} from "./process-facts.ts";

test("ps readings: etime, rss, the program table (a name may hold spaces)", () => {
	assert.equal(parseEtime("01:02"), 62);
	assert.equal(parseEtime("2-03:04:05"), ((2 * 24 + 3) * 60 + 4) * 60 + 5);
	assert.equal(parseEtime("x"), null);
	assert.equal(parsePsRss(" 100\n  20\n"), 120 * 1024);
	assert.equal(parsePsRss(""), null);
	assert.equal(parsePsRss("12\nnope\n"), null, "a line that isn't a number: nothing is trusted");
	assert.deepEqual(parsePsPrograms("  1     0 /sbin/launchd\n 42   501 /Applications/Some App.app/Contents/MacOS/Some App\nbad\n"), [
		{ pid: 1, uid: 0, comm: "/sbin/launchd" },
		{ pid: 42, uid: 501, comm: "/Applications/Some App.app/Contents/MacOS/Some App" },
	]);
	assert.deepEqual([...parseLsofNames("p10\nfcwd\nn/a\np11\nfcwd\nn/b c\nn/ignored\n")], [[10, "/a"], [11, "/b c"]]);
});

test("ps -E: the environment is what follows the plain command line; a mismatch reads nothing", () => {
	// As macOS prints it: the command line, then each NAME=value, space-separated, nothing marking where one ends.
	assert.deepEqual(parsePsEnv("git cat-file --batch\n", "git cat-file --batch GIT_DIR=/r/.git HOME=/Users/a b PATH=/bin\n"), { GIT_DIR: "/r/.git", HOME: "/Users/a b", PATH: "/bin" });
	assert.deepEqual(parsePsEnv("git x=1\n", "git x=1 HOME=/h\n"), { HOME: "/h" }, "an argument shaped like NAME=value is the command's, not the environment's");
	assert.equal(parsePsEnv("/bin/sh -c x\n", "/bin/sh -c x\n"), null, "none shown (a program macOS protects): unreadable, never an empty environment");
	assert.equal(parsePsEnv("git status\n", "zsh HOME=/h\n"), null);
	assert.equal(parsePsEnv("", "x"), null);
	const plain = "  10 git cat-file --batch\n  11 /bin/zsh -l\n  12 (other)\n";
	const withEnv = "  10 git cat-file --batch GIT_DIR=/r/.git\n  11 /bin/zsh -l PI_CODING_AGENT_DIR=/a SOVA_CHAT_ID=c\n  12 (other)\n  13 new HOME=/h\n";
	assert.deepEqual([...parsePsEnvironments(plain, withEnv)], [
		[10, { GIT_DIR: "/r/.git" }],
		[11, { PI_CODING_AGENT_DIR: "/a", SOVA_CHAT_ID: "c" }],
	], "another user's process (or one macOS protects) shows no environment, and one that started between the two readings is left out");
});

test("the ps reader asks ps and lsof scoped to the pids it needs, and keeps this process's own start time", () => {
	const calls: string[] = [];
	const exec: SyncExec = (file, args) => {
		calls.push([file, ...args].join(" "));
		if (args.includes("lstart=")) return { code: 0, stdout: "Mon Oct 13 02:00:01 2026\n" };
		if (file === "lsof") return { code: 1, stdout: "p10\nfcwd\nn/w\n" };
		if (args.includes("rss=")) return { code: 0, stdout: "10\n" };
		return { code: 1, stdout: "" };
	};
	const f = psFacts(exec, 4242);
	assert.equal(f.table.startOf(4242), "Mon Oct 13 02:00:01 2026");
	assert.equal(f.table.startOf(4242), "Mon Oct 13 02:00:01 2026");
	assert.equal(calls.filter((c) => c.includes("lstart=")).length, 1, "its own start, asked once");
	f.table.startOf(7);
	assert.equal(calls.filter((c) => c.includes("lstart=")).length, 2, "another's, every time");
	assert.equal(f.rssOf([1, 2]), 10 * 1024);
	assert.ok(calls.includes("ps -o rss= -p 1,2"));
	assert.deepEqual([...f.cwdOf([10, 11])!], [[10, "/w"]], "lsof exits 1 when one pid is gone: what it listed stands");
	assert.ok(calls.includes("lsof -nP -w -a -p 10,11 -d cwd -Fpn"));
	assert.deepEqual([...f.cwdOf([])!], [], "no pids: nothing asked");
});

test("the ps reader's environments, blocking or not, are the same two whole-table readings", async () => {
	const plain = "  10 git status\n  11 /bin/sh -c x\n";
	const withEnv = "  10 git status PI_CODING_AGENT_DIR=/a\n  11 /bin/sh -c x\n";
	const answer = (args: string[]) => ({ code: 0, stdout: args.includes("-E") ? withEnv : plain });
	const asked: string[] = [];
	const exec: SyncExec = (file, args) => (asked.push(`sync ${file} ${args.join(" ")}`), answer(args));
	const execAsync: AsyncExec = async (file, args) => (asked.push(`async ${file} ${args.join(" ")}`), answer(args));
	const f = psFacts(exec, 4242, execAsync);
	const want = [[10, { PI_CODING_AGENT_DIR: "/a" }]];
	assert.deepEqual([...f.environments()!], want);
	assert.deepEqual([...(await f.environmentsAsync())!], want);
	const ps = ["ps -A -ww -o pid=,command=", "ps -A -E -ww -o pid=,command="];
	assert.deepEqual(asked, [...ps.map((c) => `sync ${c}`), ...ps.map((c) => `async ${c}`)], "the same commands; the async one runs nothing synchronously");
	const failing = psFacts(exec, 4242, async () => ({ code: 1, stdout: "" }));
	assert.equal(await failing.environmentsAsync(), null, "ps can't run: unknown, never an empty table");
});

test("the in-process reader: this process from itself, every other one unknown, nothing started", async () => {
	const f = inProcessFacts(process.pid);
	assert.equal(f.kind, "in-process");
	assert.deepEqual(f.table.list().map((e) => e.pid), [process.pid]);
	assert.equal(f.table.get(1), null);
	const start = f.table.startOf(process.pid);
	assert.ok(start && start === f.table.startOf(process.pid), "a start token fixed for the process's life");
	assert.equal(f.table.startOf(1), null);
	assert.ok((f.rssOf([process.pid]) ?? 0) > 0);
	assert.equal(f.rssOf([1]), null);
	assert.equal(f.program(1), null);
	assert.equal(f.portOwner(80), "unknown");
	assert.equal(f.programs(), null);
	assert.equal(f.environments(), null);
	assert.equal(await f.environmentsAsync(), null);
	assert.equal(f.envOf(process.pid)?.PATH, process.env.PATH);
});

test("which reader: /proc on Linux where it reads; else in-process when switched on; else ps", () => {
	const never: SyncExec = () => assert.fail("nothing is run to choose");
	assert.equal(chooseProcessFacts("linux", {}, never, () => true).kind, "procfs");
	assert.equal(chooseProcessFacts("linux", { SOVA_PROCESS_FACTS: "in-process" }, never, () => true).kind, "procfs", "the unit tier on Linux keeps /proc");
	assert.equal(chooseProcessFacts("linux", {}, never, () => false).kind, "ps");
	assert.equal(chooseProcessFacts("darwin", { SOVA_PROCESS_FACTS: "in-process" }, never).kind, "in-process");
	assert.equal(chooseProcessFacts("darwin", {}, never).kind, "ps");
});
