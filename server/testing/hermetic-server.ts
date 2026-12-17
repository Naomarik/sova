// Test-only: one throwaway Sova server, as a child process, for a scenario (scripts/sova-scenario.mjs)
// or an integration test. Never imported by product code.
//
// What it starts, all under one scratch root in the OS temp dir or the caller's `root` (never in a repository,
// never in ~/.pi):
// - the scripted stand-in model (scripts/harness-wire-e2e-mock-llm.mjs) on a free loopback port;
// - the server (scripts/start-server.sh: Bun, as the service runs it) on PORT=0, with
//   - PI_CODING_AGENT_DIR a fresh agent dir whose models.json names only the stand-in and whose
//     settings make it the default model, so no turn can reach a real provider;
//   - HOME a sentinel home whose every file is recorded at the start and compared at the stop;
//   - a pinned random token (SOVA_TOKEN), a stand-in `claude` and `vulkaninfo` first on PATH, and none of the caller's
//     SOVA_*, PI_*, CLAUDE* or *_API_KEY / *_AUTH_TOKEN variables;
//   - the price fetch, usage poll and update check off, chats on the detached driver from this tree.
// stop() stops the server, every chat process it left (scripts/stop-chats.ts, then any process that
// still names this agent dir), and the stand-in, then reports what changed in the sentinel home. It never
// blocks this process (stop-chats runs asynchronously, the process listing reads asynchronously): a
// test may await other servers' boots beside it, and those boots are timed.
//
// Node builtins only and erasable TypeScript only: scripts/sova-scenario.mjs loads it through Node's
// type stripping, the integration tier through Bun.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { processFacts } from "../../pi-config/extensions/process-facts/process-facts.ts";
import { builtinHelpers } from "../../pi-config/extensions/subagents/builtin-profiles.ts";

const ROOT = resolve(import.meta.dirname, "..", "..");

export interface HermeticServerOptions {
  /** How long the server may take to answer /api/health (default 30 s). */
  bootTimeoutMs?: number;
  /** Keep the scratch root after stop() (default: removed, unless the home changed). */
  keep?: boolean;
  /** Extra variables for the server (a test's time knobs, e.g. SOVA_RELEASE_QUIET_MS), set over the hermetic ones. */
  env?: Record<string, string>;
  /** pi-config extensions the chats load, by directory name (default none). `sandbox` also gets this tree's
      sandbox policy for the platform, so a chat can turn its sandbox On. */
  extensions?: string[];
  /** The folder the scratch root is made in (default the OS temp dir); made if missing, and git's repository search
      stops there, so a folder inside a checkout (its gitignored .cache) never makes the root a repository. A
      sandboxed command on Linux needs one off /tmp: bwrap gives it a private /tmp, hiding a root there. */
  root?: string;
  /** Called once the agent dir is written and before the server first boots: seed it (the idle fixture,
      scripts/idle-fixture.mjs). `chatHomes` is the server's SOVA_CHAT_HOMES (not made yet). */
  prepare?: (dirs: { scratch: string; agentDir: string; chatHomes: string; work: string; home: string }) => unknown;
}

export interface HermeticServer {
  /** http://127.0.0.1:<port> */
  base: string;
  token: string;
  /** The scratch root everything lives under. */
  scratch: string;
  agentDir: string;
  /** The sentinel HOME the server ran with. */
  home: string;
  /** A plain folder (with a package.json the stand-in model reads) for sessions to work in. */
  work: string;
  mockPort: number;
  /** The stand-in model's pid. */
  mockPid: number;
  /** The server's pid (start-server.sh execs it, so it is the script's). */
  pid: number;
  /** Spawn to first healthy answer, in ms. */
  bootMs: number;
  /** The server's output so far. */
  log(): string;
  /** What differs in the sentinel home from its first record: "added|removed|changed <path>". */
  homeChanges(): string[];
  /** Stops everything; resolves to homeChanges() at the stop. Idempotent. */
  stop(): Promise<string[]>;
  /** The server alone stops (SIGTERM, as a service restart does) and boots again on the same state
      root and port; the stand-in and the chats it runs keep running. `pid` and `bootMs` follow it. */
  restart(): Promise<void>;
}

/** The model the agent dir defaults to. */
export const STAND_IN_MODEL = "mock/m1";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A bound on a wait for something else: it never keeps the process alive by itself. */
const cap = (ms: number) => new Promise((r) => setTimeout(r, ms).unref());

/** Refuses any path in the real ~/.pi (the HOME this process started with). */
function notRealPi(path: string): void {
  const homePi = join(homedir(), ".pi");
  const p = resolve(path);
  if (p === homePi || p.startsWith(homePi + "/")) throw new Error(`hermetic-server: refusing a path inside ~/.pi: ${p}`);
}

/** Every entry under `dir`, by path relative to it: kind, mode and a content hash. */
export function recordTree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const file = join(d, name);
      const st = lstatSync(file);
      const rel = relative(dir, file);
      if (st.isSymbolicLink()) out.set(rel, `link ${readlinkSync(file)}`);
      else if (st.isDirectory()) {
        out.set(rel, `dir ${(st.mode & 0o777).toString(8)}`);
        walk(file);
      } else out.set(rel, `file ${(st.mode & 0o777).toString(8)} ${createHash("sha256").update(readFileSync(file)).digest("hex")}`);
    }
  };
  walk(dir);
  return out;
}

/** "added|removed|changed <path>" for each difference between two records. */
export function treeChanges(before: Map<string, string>, after: Map<string, string>): string[] {
  const out: string[] = [];
  for (const [k, v] of after) if (!before.has(k)) out.push(`added ${k}`);
  else if (before.get(k) !== v) out.push(`changed ${k}`);
  for (const k of before.keys()) if (!after.has(k)) out.push(`removed ${k}`);
  return out.sort();
}

/** A sentinel home shaped like a real one: a pi agent dir and a Claude login, all synthetic. */
function writeSentinelHome(home: string): void {
  const put = (file: string, value: unknown) => {
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2), { mode: 0o600 });
  };
  put(join(home, ".pi", "agent", "settings.json"), { defaultProvider: "sentinel", defaultModel: "never" });
  put(join(home, ".pi", "agent", "auth.json"), {});
  mkdirSync(join(home, ".pi", "agent", "sessions", "live"), { recursive: true });
  put(join(home, ".pi", "agent", "sova", "auth-token"), "sentinel-token-never-used\n");
  put(join(home, ".claude", ".credentials.json"), { claudeAiOauth: { accessToken: "sentinel", refreshToken: "sentinel", expiresAt: 4102444800000 } });
  put(join(home, ".claude.json"), { oauthAccount: { emailAddress: "sentinel@example.invalid" } });
}

/** The agent dir: the stand-in as the only provider and the default model, nothing else of a user's. */
function writeAgentDir(agent: string, mockPort: number): void {
  mkdirSync(join(agent, "sessions", "live"), { recursive: true });
  mkdirSync(join(agent, "sova"), { recursive: true });
  const [provider, model] = STAND_IN_MODEL.split("/") as [string, string];
  writeFileSync(
    join(agent, "models.json"),
    JSON.stringify({ providers: { [provider]: { baseUrl: `http://127.0.0.1:${mockPort}/v1`, api: "openai-completions", apiKey: "mock", models: [{ id: model, contextWindow: 100000, maxTokens: 4000 }] } } }, null, 2),
  );
  writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: provider, defaultModel: model }, null, 2));
  // A default chosen, so new chats open on the stand-in: the built-in Claude profile's helpers (the sentinel home is
  // signed in to Claude) under an id of their own, with no model of their own. With none chosen, the default is that
  // built-in profile whole, and a new chat would open on Claude Code (§chat.profiles/default). A test of the derived
  // default writes its own files or runs in its own agent dir.
  writeFileSync(join(agent, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...builtinHelpers("claude"), id: "stand-in", name: "Stand-in" }] }, null, 2));
  writeFileSync(join(agent, "subagent-profiles-default.json"), JSON.stringify({ version: 1, default: "stand-in" }, null, 2));
  // The Overseer on the stand-in too, its memory off: nothing the server starts on its own reaches a real model.
  writeFileSync(join(agent, "sova", "overseer.json"), JSON.stringify({ version: 1, model: STAND_IN_MODEL, explorer: { backend: "pi", model: STAND_IN_MODEL, effort: "medium" }, memory: { on: false, type: "uniichat", size: 128 } }, null, 2));
}

/** Only the named pi-config extensions, each a link to this tree's own; the sandbox's policy beside it. */
function linkExtensions(agent: string, names: readonly string[]): void {
  if (!names.length) return;
  mkdirSync(join(agent, "extensions"), { recursive: true });
  for (const name of names) symlinkSync(join(ROOT, "pi-config", "extensions", name), join(agent, "extensions", name));
  if (names.includes("sandbox")) {
    mkdirSync(join(agent, "sandbox-policy", process.platform), { recursive: true });
    copyFileSync(join(ROOT, "pi-config", "sandbox-policy", process.platform, "policy.json"), join(agent, "sandbox-policy", process.platform, "policy.json"));
  }
}

/** The caller's environment minus anything that names a real login, key, agent dir or Sova knob. */
function cleanEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(SOVA_|PI_|CLAUDE|ANTHROPIC|OPENAI|GIT_|XDG_)/.test(k) || /_API_KEY$|_AUTH_TOKEN$|_TOKEN$/.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/** Resolves with the first line of `child`'s stdout matching `re`, or rejects on exit or timeout. */
function lineFrom(child: ChildProcess, re: RegExp, ms: number, what: string): Promise<RegExpExecArray> {
  return new Promise((ok, fail) => {
    let buf = "";
    const timer = setTimeout(() => fail(new Error(`hermetic-server: no ${what} within ${ms} ms`)), ms).unref();
    const onData = (d: Buffer) => {
      buf += String(d);
      const m = re.exec(buf);
      if (m) {
        clearTimeout(timer);
        child.stdout?.off("data", onData);
        ok(m);
      }
    };
    child.stdout?.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(new Error(`hermetic-server: ${what}: the process exited ${code} first`));
    });
  });
}

async function killAndWait(child: ChildProcess, ms: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  await Promise.race([exited, cap(ms)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await Promise.race([exited, cap(2000)]);
  }
}

/** Pids whose environment names this agent dir (chats that outlived stop-chats, a git the server started), from one
    look at this user's processes' environments (process-facts.ts: /proc on Linux, `ps -E` on macOS). */
const naming = (envs: Map<number, Record<string, string>> | null, agent: string): number[] => {
  const out: number[] = [];
  for (const [pid, env] of envs ?? []) if (pid !== process.pid && env.PI_CODING_AGENT_DIR === agent) out.push(pid);
  return out;
};
/** The same, read synchronously: for this process's exit, which can't wait. */
const pidsNaming = (agent: string): number[] => naming(processFacts().environments(), agent);
/** The same, without blocking: stop() runs while other servers in this process boot, and their boot time is measured. */
const pidsNamingAsync = async (agent: string): Promise<number[]> => naming(await processFacts().environmentsAsync(), agent);

/** Run `bun scripts/stop-chats.ts` for `agent` without blocking this process: done when it exits, or at `ms` with a
    SIGTERM to it (its environment names the agent dir, so the listing after it ends it if that didn't). */
function stopChats(agent: string, env: Record<string, string>, ms: number): Promise<void> {
  return new Promise((done) => {
    const c = spawn("bun", [join(ROOT, "scripts", "stop-chats.ts"), "--agent-dir", agent], { cwd: ROOT, env, stdio: "ignore" });
    const timer = setTimeout(() => {
      c.kill("SIGTERM");
      end();
    }, ms);
    const end = () => {
      clearTimeout(timer);
      done();
    };
    c.once("exit", end);
    c.once("error", end);
  });
}

const signalPid = (pid: number, sig: NodeJS.Signals): void => {
  try {
    process.kill(pid, sig);
  } catch {
    // already gone
  }
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** How long what a hermetic server leaves gets after SIGTERM before SIGKILL: a git it started removes its
    index.lock on SIGTERM, never on SIGKILL (a SIGKILLed `git status` once left one in the merge copy). Short
    enough that a test runner stopping this process (scripts/run-tests.mjs: 3 s) never SIGKILLs it first. */
export const TERM_GRACE_MS = 2000;

/** SIGTERM to each pid, up to `ms` for them to go, then SIGKILL to what is left. */
export async function terminatePids(pids: number[], ms = TERM_GRACE_MS): Promise<void> {
  for (const pid of pids) signalPid(pid, "SIGTERM");
  const end = Date.now() + ms;
  while (pids.some(alive) && Date.now() < end) await sleep(50);
  for (const pid of pids) if (alive(pid)) signalPid(pid, "SIGKILL");
}

/** Every process a live hermetic server started here, by agent dir: killed if this process ends first. */
const live = new Map<string, ChildProcess[]>();
let hooked = false;

/** This process ending without stop() (an exit, Ctrl-C, a SIGTERM): stop what it started. A signal can wait,
    so it gets SIGTERM first (TERM_GRACE_MS); the process's 'exit' can't, so there it is SIGKILL at once. */
function hookExit(): void {
  if (hooked) return;
  hooked = true;
  const targets = (): number[] => {
    const pids: number[] = [];
    for (const [agent, children] of live) {
      for (const c of children) if (c.exitCode === null && c.signalCode === null && c.pid) pids.push(c.pid);
      pids.push(...pidsNaming(agent));
    }
    return [...new Set(pids)];
  };
  const killAll = () => {
    for (const pid of targets()) signalPid(pid, "SIGKILL");
    live.clear();
  };
  process.once("exit", killAll);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(sig, () => {
      void terminatePids(targets()).finally(() => {
        killAll();
        // The default action, now that the handler is gone.
        process.kill(process.pid, sig);
      });
    });
}

// A watchdog for a parent killed outright (SIGKILL: no handler runs, and a test runner kills the file's
// whole process group, which the server and stand-in are in but detached chats are not). It runs in a
// session of its own, polls the parent, and when the parent is gone kills the pids it was given and,
// on Linux, every process whose environment names the agent dir. stop() kills it first.
const WATCHDOG = `
const [parent, agent, ...pids] = process.argv.slice(1);
const fs = require("node:fs");
const send = (sig) => (p) => { try { process.kill(Number(p), sig); } catch {} };
const targets = () => {
  const out = [...pids];
  if (process.platform === "linux") for (const d of fs.readdirSync("/proc")) {
    if (!/^\\d+$/.test(d) || Number(d) === process.pid) continue;
    try { if (fs.readFileSync("/proc/" + d + "/environ", "utf8").split("\\0").includes("PI_CODING_AGENT_DIR=" + agent)) out.push(d); } catch {}
  }
  return out;
};
const poll = setInterval(() => {
  try { process.kill(Number(parent), 0); return; } catch {}
  clearInterval(poll);
  // SIGTERM first (a git removes its index.lock on SIGTERM, never on SIGKILL), SIGKILL ${TERM_GRACE_MS} ms later.
  targets().forEach(send("SIGTERM"));
  setTimeout(() => { targets().forEach(send("SIGKILL")); process.exit(0); }, ${TERM_GRACE_MS});
}, 500);
`;

function startWatchdog(agent: string, pids: number[]): ChildProcess {
  const w = spawn("node", ["-e", WATCHDOG, String(process.pid), agent, ...pids.map(String)], { detached: true, stdio: "ignore", env: { PATH: process.env.PATH ?? "" } });
  w.unref();
  return w;
}

export async function startHermeticServer(opts: HermeticServerOptions = {}): Promise<HermeticServer> {
  if (opts.root) mkdirSync(opts.root, { recursive: true });
  const base = realpathSync(opts.root ?? tmpdir());
  const scratch = realpathSync(mkdtempSync(join(base, "sova-scenario-")));
  notRealPi(scratch);
  const home = join(scratch, "home");
  const agent = join(scratch, "agent");
  const work = join(scratch, "work");
  const bin = join(scratch, "bin");
  mkdirSync(work, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(work, "package.json"), `${JSON.stringify({ name: "scenario-work", private: true }, null, 2)}\n`);
  writeSentinelHome(home);
  const homeBefore = recordTree(home);
  // A `claude` that is never the installed one: the stand-in CLI, whatever PATH held.
  writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec node ${JSON.stringify(join(ROOT, "scripts", "fake-claude.mjs"))} "$@"\n`, { mode: 0o755 });
  // And no `vulkaninfo`: Voice's status runs it to name the GPU (server/voice/platform.ts), and on a machine
  // with one Mesa and RADV write their caches under HOME, the sentinel. A real write to it still fails a test.
  writeFileSync(join(bin, "vulkaninfo"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

  const mock = spawn(process.execPath.includes("bun") ? "node" : process.execPath, [join(ROOT, "scripts", "harness-wire-e2e-mock-llm.mjs"), "0"], { stdio: ["ignore", "pipe", "inherit"] });
  let server: ChildProcess | null = null;
  let watchdog: ChildProcess | null = null;
  hookExit();
  live.set(agent, [mock]);
  let out = "";
  let stopped: Promise<string[]> | null = null;
  /** The server's environment, and stop-chats' (set once the stand-in's port is known). */
  let env: Record<string, string> = { ...cleanEnv(), HOME: home };
  const homeChanges = () => (existsSync(home) ? treeChanges(homeBefore, recordTree(home)) : ["removed ."]);

  const stop = (): Promise<string[]> =>
    (stopped ??= (async () => {
      watchdog?.kill("SIGKILL");
      if (server) await killAndWait(server, 30_000);
      // Nothing here blocks this process: a test awaits other servers' boots beside this stop, and times them.
      if (existsSync(join(agent, "sova"))) await stopChats(agent, env, 60_000);
      // What outlived stop-chats (a chat, a git the server started): SIGTERM, then SIGKILL after TERM_GRACE_MS.
      await terminatePids(await pidsNamingAsync(agent));
      await killAndWait(mock, 5000);
      live.delete(agent);
      const changes = homeChanges();
      if (!opts.keep && changes.length === 0) await rm(scratch, { recursive: true, force: true });
      return changes;
    })());

  try {
    const mockPort = Number((await lineFrom(mock, /^listening (\d+)$/m, 10_000, "stand-in model port"))[1]);
    writeAgentDir(agent, mockPort);
    linkExtensions(agent, opts.extensions ?? []);
    const token = randomBytes(24).toString("hex");
    env = {
      ...env,
      HOME: home,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      // Named, so what a scenario writes there counts as approved as it appears: what a test copy does, never a person's server.
      SOVA_EXTENSIONS_FILE: join(agent, "sova", "extensions.json"),
      PORT: "0",
      PI_CODING_AGENT_DIR: agent,
      SOVA_TOKEN: token,
      SOVA_PRICES_FETCH: "off",
      SOVA_USAGE_POLL: "off",
      SOVA_UPDATES_CHECK: "off",
      SOVA_GIT_MAINTENANCE: "off",
      SOVA_AGENT_CPU: "off",
      // Its agent dir is always a fresh one: new chats start in normal, not in a new user's modes. A test of those
      // passes "on" in `env` and removes the two subagent profile files writeAgentDir seeds in `prepare`, which mark
      // an existing user (server/first-start.ts).
      SOVA_NEW_USER_MODES: "off",
      // Its own test data (server/worktree-retire-gate.ts): what `sova_archive` may remove worktrees from.
      SOVA_TEST_DATA: scratch,
      // Its chats' shared folders (pi-config/extensions/sandbox/shared-folder.ts): in the scratch root, never the
      // sentinel home, whose `.local/state` they would otherwise create.
      SOVA_SHARED_BASE: join(scratch, "shared"),
      // Its chat homes (server/chat-homes/root.ts): in the scratch root too.
      SOVA_CHAT_HOMES: join(scratch, "chat-homes"),
      SOVA_CHAT_DRIVER: "detached",
      SOVA_CHAT_CODE: "live",
      GIT_CEILING_DIRECTORIES: opts.root ? `${tmpdir()}:${base}` : tmpdir(),
      // Bun's transpiler cache stays the caller's (warm, and outside the sentinel home): Bun keeps it
      // in $HOME/.bun/install/cache/@t@ by default.
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH || join(homedir(), ".bun", "install", "cache", "@t@"),
      // The runner's SOVA_QUICK_TUNNEL=off (dropped with every SOVA_* above): a missing setting stays off unless
      // the test passes SOVA_QUICK_TUNNEL in opts.env; `pnpm run dev:hermetic` leaves it unset, so Free is on there.
      ...(process.env.SOVA_QUICK_TUNNEL ? { SOVA_QUICK_TUNNEL: process.env.SOVA_QUICK_TUNNEL } : {}),
      // And its SOVA_CLOUDFLARED=off: the server never finds an installed cloudflared; a tunnel test passes its fake.
      ...(process.env.SOVA_CLOUDFLARED ? { SOVA_CLOUDFLARED: process.env.SOVA_CLOUDFLARED } : {}),
      // No container engine, ever (server/web/local-engine.ts): the runner's SOVA_SEARCH_ENGINES="" is dropped with every
      // SOVA_* above, and a test server must never run the machine's docker or podman (podman writes ~/.local/share/containers
      // into the sentinel home); a test that drives the local search service passes its stand-in engine in opts.env.
      SOVA_SEARCH_ENGINES: process.env.SOVA_SEARCH_ENGINES ?? "",
      ...(opts.env ?? {}),
    };
    await opts.prepare?.({ scratch, agentDir: agent, chatHomes: join(scratch, "chat-homes"), work, home });
    const bootTimeout = opts.bootTimeoutMs ?? 30_000;
    /** Spawn the server on `port` (0: a free one) and wait for its first healthy answer. */
    const boot = async (port: number): Promise<{ base: string; bootMs: number }> => {
      const t0 = performance.now();
      const s = spawn(join(ROOT, "scripts", "start-server.sh"), [], { cwd: ROOT, env: { ...env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
      server = s;
      live.set(agent, [mock, s]);
      watchdog?.kill("SIGKILL");
      watchdog = startWatchdog(agent, [mock.pid ?? 0, s.pid ?? 0].filter(Boolean));
      s.stdout?.on("data", (d) => (out += String(d)));
      s.stderr?.on("data", (d) => (out += String(d)));
      const bound = Number((await lineFrom(s, /sova server on http:\/\/[^:]+:(\d+)/, bootTimeout, "server port")).at(1));
      const base = `http://127.0.0.1:${bound}`;
      const end = Date.now() + bootTimeout;
      for (;;) {
        try {
          if ((await fetch(`${base}/api/health`, { headers: { "x-sova-token": token } })).ok) break;
        } catch {
          // not answering yet
        }
        if (Date.now() > end) throw new Error(`hermetic-server: ${base} gave no health answer within ${bootTimeout} ms\n${out}`);
        await sleep(50);
      }
      return { base, bootMs: Math.round(performance.now() - t0) };
    };
    const first = await boot(0);
    const hs: HermeticServer = {
      base: first.base,
      token,
      scratch,
      agentDir: agent,
      home,
      work,
      mockPort,
      mockPid: mock.pid ?? 0,
      pid: server!.pid ?? 0,
      bootMs: first.bootMs,
      log: () => out,
      homeChanges,
      stop,
      restart: async () => {
        if (stopped) throw new Error("hermetic-server: restart after stop");
        if (server) await killAndWait(server, 30_000);
        const again = await boot(Number(new URL(hs.base).port));
        hs.pid = server!.pid ?? 0;
        hs.bootMs = again.bootMs;
      },
    };
    return hs;
  } catch (err) {
    await stop();
    throw err;
  }
}
