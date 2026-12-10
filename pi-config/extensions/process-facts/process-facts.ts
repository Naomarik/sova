// What Sova reads about running processes, in one place (node built-ins only). Not a pi extension: no
// index.ts, never linked into the agent dir; the server imports it, and so do extensions it shares code
// with (claude-code/accounts.ts), as a sibling (`../process-facts/process-facts.ts`).
//
// The facts: the process table (pid, parent, group, session, zombie), a process's start time (with the
// pid, it tells a process from a later one that reused its pid), its resident memory, its program name
// and age, and which process listens on a TCP port (with its cwd).
//
// Three readers answer them, one chosen per process (processFacts()):
// - procfs, on Linux: /proc, read directly; nothing is spawned.
// - ps, elsewhere (macOS, the BSDs): `ps` and `lsof`. This process's own start time is read once and
//   kept: it can't change, and a chat's writer lock asks for it at every take.
// - in-process, only where SOVA_PROCESS_FACTS=in-process and /proc can't be read: the unit test tier on
//   macOS (scripts/test-tier-guard.mjs sets it for unit files, as it sets SOVA_PROJECT_NO_SYSTEMD), where
//   no program may be started. It answers for this process from the process itself (its memory, a start
//   token fixed for its life, a one-entry table) and "unknown" for every other process, which is what
//   the ps reader answers when `ps` can't run.
import { execFileSync, execFile } from "node:child_process";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

export interface ProcEntry {
	pid: number;
	ppid: number;
	pgid: number;
	/** The session id, when this table can read it (`null`: it can't). */
	sid: number | null;
	zombie: boolean;
}

export interface ProcTable {
	/** Which clock `startOf` reads: /proc's clock ticks, or `ps`'s lstart (the in-process reader stands in for ps). */
	readonly kind: "procfs" | "ps";
	/** Whether `sid` is a real session id (else a unit is its leader's process tree and groups). */
	readonly sessions: boolean;
	list(): ProcEntry[];
	get(pid: number): ProcEntry | null;
	/** An opaque start time: with the pid, it tells a process from a later one that reused its pid. */
	startOf(pid: number): string | null;
	/**
	 * One look at the processes without blocking (`ps` run asynchronously), as a table whose every read answers from
	 * that look: one moment's entries and start times. `pids`: only those (one scoped `ps`); none: the whole table.
	 * Each look runs `ps` of its own, begun after it was asked for, so it never answers from before the caller's last
	 * action. Only a table whose reads run a program has it (ps); /proc's reads
	 * are file reads, and its callers read the table itself. It rejects when `ps` could not be read (it failed, or
	 * refused its arguments): a failed read is never an empty table, which would say every process is gone.
	 */
	look?(pids?: number[]): Promise<ProcTable>;
}

/** The process listening on a port and its cwd; "none" when nothing listens there; "unknown" when it can't be told. */
export type PortOwner = { pid: number; cwd: string } | "none" | "unknown";

/** A process's program name (as the system reports it: a path on macOS) and its age in whole seconds. */
export interface ProgramFacts {
	comm: string;
	ageSec: number;
}

/** Every fact, from one reader. */
export interface ProcessFacts {
	readonly kind: "procfs" | "ps" | "in-process";
	readonly table: ProcTable;
	/** The resident memory of `pids` now, in bytes; null when none could be read. */
	rssOf(pids: number[]): number | null;
	/** The same, without blocking: one bounded batch (the tour runner samples a browser's tree with it). */
	rssOfAsync(pids: number[]): Promise<number | null>;
	/** `pid`'s program name and age; null: no such process, or it can't be read. */
	program(pid: number): ProgramFacts | null;
	/** Who listens on `port` (loopback or any address), with its cwd. */
	portOwner(port: number): PortOwner;
	/** Every process this host shows, with its program name and owner; null when the whole table can't be read. */
	programs(): ProgramRow[] | null;
	/** The cwd of each of `pids` that could be read (one scoped query for all of them); null when none could be asked. */
	cwdOf(pids: number[]): Map<number, string> | null;
	/** `pid`'s environment; null when it can't be read (another user's process, gone, or no way to read it). */
	envOf(pid: number): Record<string, string> | null;
	/** The environment of every process whose environment can be read (this user's; on macOS not a program the
	    system protects, such as /bin/sh), in one look; null when the table can't be read. */
	environments(): Map<number, Record<string, string>> | null;
	/** The same, without blocking: async reads of /proc, or `ps` run asynchronously (a test helper that must not
	    hold up the boots it awaits beside it, server/testing/hermetic-server.ts, reads with it). */
	environmentsAsync(): Promise<Map<number, Record<string, string>> | null>;
}

/** One process of the whole table: its pid, owner (uid) and program name (a path on macOS). */
export interface ProgramRow {
	pid: number;
	uid: number;
	comm: string;
}

/** Run a program to completion by argv, synchronously (tests fake it). */
export type SyncExec = (file: string, args: string[]) => { code: number; stdout: string };

/** The environment process-table reads run in: the C locale and UTC (`ps`'s lstart is local time, and
    processes that compare it, a chat process and its server, may run under different time zones or
    across a DST change). */
export const procReadEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({ ...env, LC_ALL: "C", TZ: "UTC" });

/** Run a program to completion by argv, asynchronously (tests fake it); `stderr` where it was kept. */
export type AsyncExec = (file: string, args: string[]) => Promise<{ code: number; stdout: string; stderr?: string }>;

export const realAsyncExec: AsyncExec = (file, args) =>
	new Promise((done) =>
		execFile(file, args, { encoding: "utf8", timeout: 5_000, maxBuffer: 64 * 1024 * 1024, env: procReadEnv() }, (err, stdout, stderr) => {
			const code = !err ? 0 : typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : 127;
			done({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
		}),
	);

export const realSyncExec: SyncExec = (file, args) => {
	try {
		const stdout = execFileSync(file, args, { encoding: "utf8", timeout: 5_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"], env: procReadEnv() });
		return { code: 0, stdout };
	} catch (err) {
		const e = err as { status?: number | null; stdout?: string };
		return { code: typeof e.status === "number" ? e.status : 127, stdout: typeof e.stdout === "string" ? e.stdout : "" };
	}
};

/** `ps -o etime=` (`[[dd-]hh:]mm:ss`) in seconds, or null (pure, for tests). */
export function parseEtime(v: string): number | null {
	const m = /^\s*(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)\s*$/.exec(v);
	return m ? ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 60 + Number(m[4]) : null;
}

// ---- /proc --------------------------------------------------------------------------------------

/** `/proc/<pid>/stat` fields after the command name: [state, ppid, pgrp, session, …]; index 19 is starttime. */
function statFields(pid: number): string[] | null {
	try {
		const s = readFileSync(`/proc/${pid}/stat`, "utf8");
		return s.slice(s.lastIndexOf(")") + 2).split(" ");
	} catch {
		return null;
	}
}
const entryOfStat = (pid: number, f: string[]): ProcEntry => ({ pid, ppid: Number(f[1]), pgid: Number(f[2]), sid: Number(f[3]), zombie: f[0] === "Z" });

export const procfsTable: ProcTable = {
	kind: "procfs",
	sessions: true,
	list() {
		let dirs: string[] = [];
		try {
			dirs = readdirSync("/proc").filter((d) => /^\d+$/.test(d));
		} catch {
			return [];
		}
		const out: ProcEntry[] = [];
		for (const d of dirs) {
			const f = statFields(Number(d));
			if (f) out.push(entryOfStat(Number(d), f));
		}
		return out;
	},
	get(pid) {
		const f = statFields(pid);
		return f ? entryOfStat(pid, f) : null;
	},
	startOf: (pid) => statFields(pid)?.[19] ?? null,
};

/** The resident memory of `pids` from /proc/<pid>/status's VmRSS, in bytes; null when none could be read. */
export function procfsRss(pids: number[]): number | null {
	let total = 0;
	let read = false;
	for (const pid of pids) {
		try {
			const m = /VmRSS:\s*(\d+)\s*kB/.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
			if (m) {
				total += Number(m[1]) * 1024;
				read = true;
			}
		} catch {
			// gone
		}
	}
	return read ? total : null;
}

/** The kernel's clock ticks per second as /proc counts start times: USER_HZ, 100 on every Linux architecture Sova runs on. */
const USER_HZ = 100;

function procfsProgram(pid: number): ProgramFacts | null {
	try {
		const comm = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
		const start = Number(statFields(pid)?.[19]);
		const up = Number(readFileSync("/proc/uptime", "utf8").split(" ")[0]);
		if (!comm || !Number.isFinite(start) || !Number.isFinite(up)) return null;
		return { comm, ageSec: Math.max(0, Math.floor(up - start / USER_HZ)) };
	} catch {
		return null;
	}
}

function procfsPrograms(): ProgramRow[] | null {
	let dirs: string[];
	try {
		dirs = readdirSync("/proc").filter((d) => /^\d+$/.test(d));
	} catch {
		return null;
	}
	const out: ProgramRow[] = [];
	for (const d of dirs) {
		try {
			const comm = readFileSync(`/proc/${d}/comm`, "utf8").trim();
			const uid = Number(/^Uid:\s*(\d+)/m.exec(readFileSync(`/proc/${d}/status`, "utf8"))?.[1]);
			if (Number.isInteger(uid)) out.push({ pid: Number(d), uid, comm });
		} catch {
			// gone
		}
	}
	return out;
}

function procfsCwds(pids: number[]): Map<number, string> {
	const out = new Map<number, string>();
	for (const pid of pids) {
		try {
			out.set(pid, readlinkSync(`/proc/${pid}/cwd`));
		} catch {
			// gone, or another user's
		}
	}
	return out;
}

/** `KEY=value` entries (NUL-separated, as /proc writes them) → an object. */
const envOfPairs = (pairs: string[]): Record<string, string> => {
	const env: Record<string, string> = {};
	for (const p of pairs) {
		const i = p.indexOf("=");
		if (i > 0) env[p.slice(0, i)] = p.slice(i + 1);
	}
	return env;
};

function procfsEnv(pid: number): Record<string, string> | null {
	try {
		return envOfPairs(readFileSync(`/proc/${pid}/environ`, "utf8").split("\0"));
	} catch {
		return null;
	}
}

function procfsEnvironments(): Map<number, Record<string, string>> | null {
	let dirs: string[];
	try {
		dirs = readdirSync("/proc").filter((d) => /^\d+$/.test(d));
	} catch {
		return null;
	}
	const out = new Map<number, Record<string, string>>();
	for (const d of dirs) {
		const env = procfsEnv(Number(d));
		if (env) out.set(Number(d), env);
	}
	return out;
}

async function procfsEnvironmentsAsync(): Promise<Map<number, Record<string, string>> | null> {
	let dirs: string[];
	try {
		dirs = (await readdir("/proc")).filter((d) => /^\d+$/.test(d));
	} catch {
		return null;
	}
	const out = new Map<number, Record<string, string>>();
	await Promise.all(
		dirs.map(async (d) => {
			try {
				out.set(Number(d), envOfPairs((await readFile(`/proc/${d}/environ`, "utf8")).split("\0")));
			} catch {
				// gone, or another user's
			}
		}),
	);
	return out;
}

// ---- who listens on a port, from /proc ----------------------------------------------------------

const LISTEN = "0A";
/** A local address that accepts loopback connections: 127.0.0.0/8, ::1, or any address (IPv4-mapped ones too, below). */
const LOOPBACK_OR_ANY = new Set(["00000000", "00000000000000000000000000000000", "00000000000000000000000001000000"]);
/** The first 96 bits of an IPv4-mapped IPv6 address (::ffff:a.b.c.d) as /proc writes them. */
const V4_MAPPED = "0000000000000000FFFF0000";

/** Each listening socket whose address the preview can reach (loopback or any), from /proc/net/tcp{,6} text. */
function* reachableListeners(tables: string[]): Generator<{ hexPort: string; inode: string }> {
	for (const table of tables)
		for (const line of table.split("\n").slice(1)) {
			const f = line.trim().split(/\s+/);
			if (f.length < 10) continue;
			const [addr, p] = (f[1] ?? "").split(":");
			if (!p || f[3] !== LISTEN || !addr) continue;
			// 127.x.x.x is little-endian in /proc: its last byte pair is 7F. A dual-stack socket (a JVM's, bound to
			// "localhost") shows it IPv4-mapped in tcp6: ::ffff:127.x.x.x, or ::ffff:0.0.0.0 for any.
			const v4 = addr.length === 32 && addr.startsWith(V4_MAPPED) ? addr.slice(24) : addr;
			if (LOOPBACK_OR_ANY.has(v4) || (v4.length === 8 && v4.endsWith("7F"))) yield { hexPort: p, inode: f[9]! };
		}
}

/** The socket inodes listening on `port` whose address the preview can reach (loopback or any), from /proc/net/tcp{,6} text. Pure. */
export function listeningInodes(tables: string[], port: number): Set<string> {
	const out = new Set<string>();
	const hexPort = port.toString(16).toUpperCase().padStart(4, "0");
	for (const l of reachableListeners(tables)) if (l.hexPort === hexPort) out.add(l.inode);
	return out;
}

export interface ProcFs {
	read(path: string): string | null;
	list(path: string): string[];
	link(path: string): string | null;
}

export const realProcFs: ProcFs = {
	read: (p) => {
		try {
			return readFileSync(p, "utf8");
		} catch {
			return null;
		}
	},
	list: (p) => {
		try {
			return readdirSync(p);
		} catch {
			return [];
		}
	},
	link: (p) => {
		try {
			return readlinkSync(p);
		} catch {
			return null;
		}
	},
};

/** The listener on `port` and its cwd, from /proc (Linux; this user's own processes: another user's fds can't be
    read, so such a listener reads as unknown). Off Linux every answer is `unknown`. */
export function procPortOwner(port: number, fs: ProcFs = realProcFs, platform: NodeJS.Platform = process.platform): PortOwner {
	if (platform !== "linux") return "unknown";
	const tables = ["/proc/net/tcp", "/proc/net/tcp6"].map((p) => fs.read(p)).filter((t): t is string => t !== null);
	if (!tables.length) return "unknown";
	const inodes = listeningInodes(tables, port);
	if (!inodes.size) return "none";
	const wanted = new Set([...inodes].map((i) => `socket:[${i}]`));
	for (const pid of fs.list("/proc")) {
		if (!/^\d+$/.test(pid)) continue;
		const dir = join("/proc", pid, "fd");
		for (const fd of fs.list(dir)) {
			const target = fs.link(join(dir, fd));
			if (target && wanted.has(target)) {
				const cwd = fs.link(join("/proc", pid, "cwd"));
				return cwd ? { pid: Number(pid), cwd } : "unknown";
			}
		}
	}
	// Someone listens, but not a process this user may read.
	return "unknown";
}

/**
 * Every port with a listener `procPortOwner` would see, from one look at the kernel's tables; null when the host has
 * none (not Linux, or no /proc): nothing is spawned for it, the caller reports other programs as not checked.
 */
export function listeningPortTable(fs: Pick<ProcFs, "read"> = realProcFs, platform: NodeJS.Platform = process.platform): Set<number> | null {
	if (platform !== "linux") return null;
	const tables = ["/proc/net/tcp", "/proc/net/tcp6"].map((p) => fs.read(p)).filter((t): t is string => t !== null);
	if (!tables.length) return null;
	const out = new Set<number>();
	for (const l of reachableListeners(tables)) out.add(Number.parseInt(l.hexPort, 16));
	return out;
}

// ---- ps and lsof --------------------------------------------------------------------------------

/** `ps -o pid=,ppid=,pgid=,stat=[,sid=],lstart=` lines → each entry with its start time, spaces folded as `startOf`
    folds them, so a look and a single read give the same start (pure, for tests). */
export function parsePsLook(text: string, withSid: boolean): { entry: ProcEntry; start: string | null }[] {
	const out: { entry: ProcEntry; start: string | null }[] = [];
	const line = withSid ? /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*?)\s*$/ : /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*?)\s*$/;
	for (const l of text.split("\n")) {
		const m = line.exec(l);
		if (!m) continue;
		const start = (withSid ? m[6] : m[5])!.replace(/\s+/g, " ");
		out.push({
			entry: { pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), sid: withSid ? Number(m[5]) : null, zombie: m[4]!.startsWith("Z") },
			start: start || null,
		});
	}
	return out;
}

/** `ps -o pid=,ppid=,pgid=,stat=[,sid=]` lines → entries (pure, for tests). */
export function parsePs(text: string, withSid: boolean): ProcEntry[] {
	const out: ProcEntry[] = [];
	for (const line of text.split("\n")) {
		const f = line.trim().split(/\s+/);
		if (f.length < (withSid ? 5 : 4)) continue;
		const [pid, ppid, pgid] = f.slice(0, 3).map(Number);
		if (!Number.isInteger(pid) || !Number.isInteger(ppid) || !Number.isInteger(pgid)) continue;
		out.push({ pid: pid!, ppid: ppid!, pgid: pgid!, sid: withSid ? Number(f[4]) : null, zombie: (f[3] ?? "").startsWith("Z") });
	}
	return out;
}

/**
 * The table from `ps` (POSIX columns, plus `sid` where the platform's ps has it: Linux and FreeBSD
 * do, macOS does not). Every call runs `ps`; what is kept is whether `sid` exists and this process's
 * own start time (it can't change). `look` runs it without blocking (execAsync).
 */
export function psTable(exec: SyncExec = realSyncExec, self: number = process.pid, execAsync: AsyncExec = realAsyncExec): ProcTable {
	let withSid: boolean | null = null;
	let ownStart: string | null = null;
	const sidArgs = ["-o", "sid=", "-p", String(self)];
	const sidOf = (r: { code: number; stdout: string }) => r.code === 0 && /^\s*\d+\s*$/.test(r.stdout);
	const sid = () => (withSid ??= sidOf(exec("ps", sidArgs)));
	let sidProbe: Promise<boolean> | null = null;
	const sidAsync = async (): Promise<boolean> => {
		if (withSid !== null) return withSid;
		sidProbe ??= execAsync("ps", sidArgs).then((r) => (withSid ??= sidOf(r)));
		return sidProbe;
	};
	const lookOnce = async (pids: number[] | undefined): Promise<ProcTable> => {
		const sessions = await sidAsync();
		const cols = `pid=,ppid=,pgid=,stat=${sessions ? ",sid=" : ""},lstart=`;
		// -ww: the start time is the last column, never cut to a width.
		const r = await execAsync("ps", pids ? ["-ww", "-o", cols, "-p", pids.join(",")] : ["-A", "-ww", "-o", cols]);
		// Linux (procps) exits 1 from a scoped ps when one of its pids is gone, silently: what it listed still stands.
		// macOS exits 0 then; it exits 1 with an error and no rows when it refuses an argument ("process id too large"),
		// as any ps does for a bad option. An exit 1 that says why and lists nothing is a failed read, not "all gone".
		const rows = r.code === 0 || r.code === 1 ? parsePsLook(r.stdout, sessions) : [];
		const read = r.code === 0 || (pids !== undefined && r.code === 1 && (rows.length > 0 || !(r.stderr ?? "").trim()));
		if (!read) throw new Error(`ps could not be read (exit ${r.code}${r.stderr?.trim() ? `: ${r.stderr.trim().split("\n")[0]}` : ""})`);
		const byPid = new Map(rows.map((row) => [row.entry.pid, row]));
		return {
			kind: "ps",
			sessions,
			list: () => rows.map((row) => row.entry),
			get: (pid) => byPid.get(pid)?.entry ?? null,
			startOf: (pid) => byPid.get(pid)?.start ?? null,
		};
	};
	const cols = () => `pid=,ppid=,pgid=,stat=${sid() ? ",sid=" : ""}`;
	const lstart = (pid: number): string | null => {
		const r = exec("ps", ["-o", "lstart=", "-p", String(pid)]);
		const t = r.stdout.trim().replace(/\s+/g, " ");
		return r.code === 0 && t ? t : null;
	};
	return {
		kind: "ps",
		get sessions() {
			return sid();
		},
		list() {
			const r = exec("ps", ["-A", "-o", cols()]);
			return r.code === 0 ? parsePs(r.stdout, sid()) : [];
		},
		get(pid) {
			const r = exec("ps", ["-o", cols(), "-p", String(pid)]);
			return r.code === 0 ? (parsePs(r.stdout, sid()).find((e) => e.pid === pid) ?? null) : null;
		},
		startOf(pid) {
			if (pid !== self) return lstart(pid);
			return (ownStart ??= lstart(pid));
		},
		look(pids) {
			if (pids && !pids.length) return Promise.resolve({ kind: "ps", sessions: withSid ?? false, list: () => [], get: () => null, startOf: () => null });
			return lookOnce(pids);
		},
	};
}

/** `ps -o rss=` lines (kB) → bytes; null when no line reads (pure, for tests). */
export function parsePsRss(text: string): number | null {
	let total = 0;
	let read = false;
	for (const line of text.split("\n")) {
		const v = line.trim();
		if (!v) continue;
		const n = Number(v);
		if (!Number.isFinite(n) || n < 0) return null;
		total += n * 1024;
		read = true;
	}
	return read ? total : null;
}

/** `lsof -F pn` output → the first listener on loopback or any address (pure, for tests). */
export function parseLsofListen(text: string): number | null {
	let pid: number | null = null;
	for (const line of text.split("\n")) {
		if (line.startsWith("p")) pid = Number(line.slice(1));
		else if (line.startsWith("n") && pid) {
			const host = line.slice(1).replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
			if (host === "*" || host === "::" || host === "0.0.0.0" || host === "::1" || host.startsWith("127.") || host === "localhost") return pid;
		}
	}
	return null;
}

/**
 * The listener on `port` and its cwd, from `lsof` (macOS and the BSDs ship it), each query scoped (that
 * port's listeners; then that one pid's cwd). Like /proc it sees only this user's processes; with no
 * `lsof` the answer is `unknown`.
 */
export function lsofPortOwner(port: number, exec: SyncExec = realSyncExec): PortOwner {
	const r = exec("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpn"]);
	if (r.code !== 0 && r.code !== 1) return "unknown";
	const pid = parseLsofListen(r.stdout);
	// Nothing listens, or only on an address a loopback start doesn't collide with (as /proc's reading).
	if (pid === null) return "none";
	const c = exec("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
	const cwd = c.stdout.split("\n").find((l) => l.startsWith("n"))?.slice(1);
	return cwd ? { pid, cwd } : "unknown";
}

/** The ps reader's program facts: `ps -o etime=,comm=` (pure over `exec`). */
export function psProgram(pid: number, exec: SyncExec = realSyncExec): ProgramFacts | null {
	const r = exec("ps", ["-o", "etime=,comm=", "-p", String(pid)]);
	const m = r.code === 0 ? /^\s*(\S+)\s+(.+?)\s*$/m.exec(r.stdout) : null;
	const age = m ? parseEtime(m[1]!) : null;
	return m && age !== null ? { ageSec: age, comm: m[2]! } : null;
}

/** `ps -Ao pid=,uid=,comm=` lines → rows (pure, for tests); the name is the rest of the line (it may hold spaces). */
export function parsePsPrograms(text: string): ProgramRow[] {
	const out: ProgramRow[] = [];
	for (const line of text.split("\n")) {
		const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
		if (m) out.push({ pid: Number(m[1]), uid: Number(m[2]), comm: m[3]! });
	}
	return out;
}

/** `lsof -Fpn` output (`p<pid>` then `n<name>` lines) → each pid's first name (pure, for tests). */
export function parseLsofNames(text: string): Map<number, string> {
	const out = new Map<number, string>();
	let pid: number | null = null;
	for (const line of text.split("\n")) {
		if (line.startsWith("p")) pid = Number(line.slice(1));
		else if (line.startsWith("n") && pid !== null && !out.has(pid)) out.set(pid, line.slice(1));
	}
	return out;
}

/**
 * The environment `ps -E` prints after a process's command line (macOS and the BSDs, for this user's own
 * processes): the command line alone (`plain`) is cut off the front, and what is left is split before each
 * `NAME=` (pure, for tests). Null when `withEnv` doesn't start with `plain` (not one process's two readings), or
 * when it shows nothing more: macOS prints no environment for a program it protects (Apple's own, /bin/sh and
 * /usr/bin/git among them), and no running process has an empty one, so nothing shown is unreadable.
 */
export function parsePsEnv(plain: string, withEnv: string): Record<string, string> | null {
	const cmd = plain.replace(/\n+$/, "");
	const all = withEnv.replace(/\n+$/, "");
	if (!cmd || !all.startsWith(cmd)) return null;
	const rest = all.slice(cmd.length).trim();
	return rest ? envOfPairs(rest.split(/ (?=[A-Za-z_][A-Za-z0-9_]*=)/)) : null;
}

/** `ps -o pid=,command=` lines → each pid's line after its pid (pure, for tests). */
function commandsByPid(text: string): Map<number, string> {
	const out = new Map<number, string>();
	for (const line of text.split("\n")) {
		const m = /^\s*(\d+) (.*)$/.exec(line);
		if (m) out.set(Number(m[1]), m[2]!);
	}
	return out;
}

/** Every process's environment from two whole-table readings, `ps -A -o pid=,command=` without and with `-E`
    (pure, for tests): a process whose two lines don't match (it changed between them) or that shows none (one macOS
    protects) is left out. */
export function parsePsEnvironments(plain: string, withEnv: string): Map<number, Record<string, string>> {
	const before = commandsByPid(plain);
	const out = new Map<number, Record<string, string>>();
	for (const [pid, line] of commandsByPid(withEnv)) {
		const cmd = before.get(pid);
		if (cmd === undefined || line === cmd) continue;
		const env = parsePsEnv(cmd, line);
		if (env) out.set(pid, env);
	}
	return out;
}

/** The ps reader's environment of `pid`: `ps -E` against plain `ps`, both scoped to that pid. */
export function psEnv(pid: number, exec: SyncExec = realSyncExec): Record<string, string> | null {
	const plain = exec("ps", ["-ww", "-o", "command=", "-p", String(pid)]);
	if (plain.code !== 0) return null;
	const withEnv = exec("ps", ["-E", "-ww", "-o", "command=", "-p", String(pid)]);
	return withEnv.code === 0 ? parsePsEnv(plain.stdout, withEnv.stdout) : null;
}

// ---- the readers --------------------------------------------------------------------------------

export const procfsFacts = (): ProcessFacts => ({
	kind: "procfs",
	table: procfsTable,
	rssOf: (pids) => (pids.length ? procfsRss(pids) : null),
	rssOfAsync: async (pids) => (pids.length ? procfsRss(pids) : null),
	program: procfsProgram,
	portOwner: (port) => procPortOwner(port),
	programs: procfsPrograms,
	cwdOf: (pids) => procfsCwds(pids),
	envOf: procfsEnv,
	environments: procfsEnvironments,
	environmentsAsync: procfsEnvironmentsAsync,
});

export function psFacts(exec: SyncExec = realSyncExec, self: number = process.pid, execAsync: AsyncExec = realAsyncExec): ProcessFacts {
	const table = psTable(exec, self, execAsync);
	return {
		kind: "ps",
		table,
		rssOf(pids) {
			if (!pids.length) return null;
			const r = exec("ps", ["-o", "rss=", "-p", pids.join(",")]);
			return r.code === 0 ? parsePsRss(r.stdout) : null;
		},
		rssOfAsync: (pids) =>
			pids.length
				? new Promise((done) =>
						execFile("ps", ["-o", "rss=", "-p", pids.join(",")], { encoding: "utf8", timeout: 2_000, maxBuffer: 1_048_576, env: procReadEnv() }, (err, stdout) => done(err ? null : parsePsRss(String(stdout ?? "")))),
					)
				: Promise.resolve(null),
		program: (pid) => psProgram(pid, exec),
		portOwner: (port) => lsofPortOwner(port, exec),
		programs() {
			const r = exec("ps", ["-Ao", "pid=,uid=,comm="]);
			return r.code === 0 ? parsePsPrograms(r.stdout) : null;
		},
		cwdOf(pids) {
			if (!pids.length) return new Map();
			// lsof exits 1 when one of the pids is gone; what it listed still stands.
			const r = exec("lsof", ["-nP", "-w", "-a", "-p", pids.join(","), "-d", "cwd", "-Fpn"]);
			return r.code === 0 || r.code === 1 ? parseLsofNames(r.stdout) : null;
		},
		envOf: (pid) => psEnv(pid, exec),
		environments() {
			const plain = exec("ps", ["-A", "-ww", "-o", "pid=,command="]);
			if (plain.code !== 0) return null;
			const withEnv = exec("ps", ["-A", "-E", "-ww", "-o", "pid=,command="]);
			return withEnv.code === 0 ? parsePsEnvironments(plain.stdout, withEnv.stdout) : null;
		},
		async environmentsAsync() {
			const plain = await execAsync("ps", ["-A", "-ww", "-o", "pid=,command="]);
			if (plain.code !== 0) return null;
			const withEnv = await execAsync("ps", ["-A", "-E", "-ww", "-o", "pid=,command="]);
			return withEnv.code === 0 ? parsePsEnvironments(plain.stdout, withEnv.stdout) : null;
		},
	};
}

/**
 * The unit test tier's reader where /proc can't be read (macOS): this process answers for itself, from
 * itself; every other process is unknown. Its table stands in for `ps`'s (kind "ps", no session ids).
 */
export function inProcessFacts(self: number = process.pid): ProcessFacts {
	const token = `in-process ${self} ${Math.round(performance.timeOrigin)}`;
	const own = (): ProcEntry => ({ pid: self, ppid: process.ppid, pgid: self, sid: null, zombie: false });
	const table: ProcTable = {
		kind: "ps",
		sessions: false,
		list: () => [own()],
		get: (pid) => (pid === self ? own() : null),
		startOf: (pid) => (pid === self ? token : null),
	};
	const rssOf = (pids: number[]): number | null => (pids.includes(self) ? process.memoryUsage().rss : null);
	return {
		kind: "in-process",
		table,
		rssOf,
		rssOfAsync: async (pids) => rssOf(pids),
		program: (pid) => (pid === self ? { comm: basename(process.execPath), ageSec: Math.floor(process.uptime()) } : null),
		portOwner: () => "unknown",
		// The whole table, other processes' cwds and environments: unknown here.
		programs: () => null,
		cwdOf: (pids) => (pids.includes(self) ? new Map([[self, process.cwd()]]) : null),
		envOf: (pid) => (pid === self ? { ...(process.env as Record<string, string>) } : null),
		environments: () => null,
		environmentsAsync: async () => null,
	};
}

/** The switch that picks the in-process reader where /proc can't be read (scripts/test-tier-guard.mjs, unit files). */
export const IN_PROCESS_SWITCH = "SOVA_PROCESS_FACTS";

/** The reader for a host: /proc on Linux where it reads; else the in-process one when the switch asks; else ps. */
export function chooseProcessFacts(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, exec: SyncExec = realSyncExec, procfsReads: () => boolean = () => procfsTable.get(process.pid) !== null): ProcessFacts {
	if (platform === "linux" && procfsReads()) return procfsFacts();
	if (env[IN_PROCESS_SWITCH] === "in-process") return inProcessFacts();
	return psFacts(exec);
}

let host: ProcessFacts | null = null;
let forTest: ProcessFacts | null = null;
/** This host's reader, chosen once. */
export function processFacts(): ProcessFacts {
	return forTest ?? (host ??= chooseProcessFacts());
}
/** Tests: the reader to use instead (null: this host's own again). */
export function setProcessFactsForTest(f: ProcessFacts | null): void {
	forTest = f;
}
