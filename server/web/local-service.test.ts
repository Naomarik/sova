// The local search service's lifecycle (§app.web-search/local-service), in process: a stand-in
// container engine (a function answering the commands Sova runs) and a stand-in JSON-RPC transport.
// The same lifecycle against a real stand-in engine program and an HTTP stub is
// local-service.integration.test.ts.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { EngineRunner, RunResult } from "./local-engine";
import { CONTAINER_NAME, FETCH_MAX, LocalService, parseFetchPart, parseSearchSettingsBody, parseSearchText, readSearchSettings, type Rpc } from "./local-service";

after(dropScratchAgentDir);

let fileNo = 0;
const freshFile = () => join(scratchAgentDir, "sova", `search-settings-${++fileNo}.json`);

type Probe = "works" | "missing" | "no-access";
interface Fake {
  docker: Probe;
  podman: Probe;
  image: boolean;
  container: { running: boolean; label: string } | null;
  port: string;
  buildFails?: string;
  /** Held builds wait for this before ending. */
  buildGate?: Promise<void>;
  calls: string[];
  buildSignals: AbortSignal[];
}

function fakeEngine(over: Partial<Fake> = {}): Fake & { runner: EngineRunner } {
  const f: Fake = { docker: "works", podman: "missing", image: false, container: null, port: "127.0.0.1:41000", calls: [], buildSignals: [], ...over };
  const ok = (stdout = ""): RunResult => ({ code: 0, stdout, stderr: "" });
  const fail = (stderr: string): RunResult => ({ code: 1, stdout: "", stderr });
  const runner: EngineRunner = async (bin, args, opts) => {
    const kind = bin as "docker" | "podman";
    const cmd = args.join(" ");
    f.calls.push(`${kind} ${cmd}`);
    const probe = (p: Probe, version: string) => (p === "works" ? ok(`${version}\n`) : p === "missing" ? { code: null, stdout: "", stderr: "", missing: true as const } : fail("permission denied while trying to connect to the docker API"));
    if (args[0] === "version") return probe(f.docker, "27.1.0");
    if (args[0] === "info") return probe(f.podman, "6.1.4");
    if (args[0] === "container" && args[1] === "inspect") return f.container ? ok(`${f.container.running}|${f.container.label}\n`) : fail("Error: no such container");
    if (args[0] === "rm") {
      f.container = null;
      return ok();
    }
    if (args[0] === "image") return f.image ? ok("sha256:abc\n") : fail("Error: No such image");
    if (args[0] === "build") {
      f.buildSignals.push(opts.signal!);
      if (f.buildGate) {
        const stopped = await Promise.race([f.buildGate.then(() => false), new Promise<boolean>((r) => opts.signal?.addEventListener("abort", () => r(true), { once: true }))]);
        if (stopped) return { code: null, stdout: "", stderr: "", stopped: "aborted" };
      }
      if (f.buildFails) return fail(`STEP 3/9: RUN deno install\n${f.buildFails}\n`);
      f.image = true;
      return ok();
    }
    if (args[0] === "run") {
      const label = args[args.indexOf("--label") + 1]!.split("=")[1]!;
      f.container = { running: true, label };
      return ok("c0ffee\n");
    }
    if (args[0] === "port") return f.container ? ok(`${f.port}\n`) : fail("no such container");
    if (args[0] === "logs") return ok();
    return fail(`unknown command ${cmd}`);
  };
  return Object.assign(f, { runner });
}

interface FakeRpc {
  rpc: Rpc;
  calls: { endpoint: string; method: string; params: Record<string, unknown> }[];
  /** Throws this once on the next tools/call. */
  failNext?: Error;
  answer: (params: Record<string, unknown>) => unknown;
}

function fakeRpc(answer?: FakeRpc["answer"]): FakeRpc {
  const r: FakeRpc = {
    calls: [],
    answer: answer ?? (() => ({ content: [{ type: "text", text: "1. Bun\n   https://bun.sh/\n   A fast runtime" }] })),
    rpc: async (endpoint, method, params) => {
      r.calls.push({ endpoint, method, params });
      if (method === "ping") return {};
      if (r.failNext) {
        const e = r.failNext;
        r.failNext = undefined;
        throw e;
      }
      return r.answer(params);
    },
  };
  return r;
}

const ENGINES = [
  { kind: "docker" as const, bin: "docker" },
  { kind: "podman" as const, bin: "podman" },
];

function service(engine: ReturnType<typeof fakeEngine>, rpc = fakeRpc(), extra: { now?: () => number; file?: string } = {}) {
  const file = extra.file ?? freshFile();
  const svc = new LocalService({ engines: ENGINES, runner: engine.runner, rpc: rpc.rpc, settingsFile: () => file, healthWaitMs: 0, now: extra.now });
  return { svc, file, rpc };
}

/** Wait until the service's background job has settled (a build kicked by the switch). */
async function settle(svc: LocalService): Promise<void> {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setImmediate(r));
    const p = svc.stateNow().phase;
    if (!svc.stateNow().busy) {
      await new Promise((r) => setImmediate(r));
      if (svc.stateNow().phase === p) return;
    }
  }
}

const signal = () => new AbortController().signal;

// ── Settings ─────────────────────────────────────────────────────────────────

test("settings: off when missing, damaged or from a newer Sova; the PUT body is strict", () => {
  const file = freshFile();
  assert.deepEqual(readSearchSettings(file), { version: 1, localService: false });
  writeFileSync(file, JSON.stringify({ version: 1, localService: true }));
  assert.deepEqual(readSearchSettings(file), { version: 1, localService: true });
  writeFileSync(file, JSON.stringify({ version: 2, localService: true }));
  assert.equal(readSearchSettings(file).localService, false);
  assert.deepEqual(parseSearchSettingsBody({ localService: true }), { localService: true });
  assert.deepEqual(parseSearchSettingsBody({ version: 1, localService: false }), { localService: false });
  assert.match((parseSearchSettingsBody({ localService: "yes" }) as { error: string }).error, /true or false/);
  assert.match((parseSearchSettingsBody({ localService: true, port: 1 }) as { error: string }).error, /Unknown field "port"/);
  assert.match((parseSearchSettingsBody(null) as { error: string }).error, /Expected/);
});

// ── Off ──────────────────────────────────────────────────────────────────────

test("off: a call fails at once saying so, and no engine command runs", async () => {
  const engine = fakeEngine();
  const { svc } = service(engine);
  assert.equal(svc.on(), false);
  await assert.rejects(svc.search("bun", 5, signal()), /local search service is off \(Settings → Search\)/);
  assert.deepEqual(engine.calls, []);
  assert.equal(svc.stateNow().phase, "off");
});

// ── On: build, then start on first use ──────────────────────────────────────

test("turning it on saves it and builds the missing image, labelled, from the vendored source; nothing starts yet", async () => {
  const engine = fakeEngine();
  const { svc, file } = service(engine);
  await svc.setOn(true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { version: 1, localService: true });
  await settle(svc);
  assert.equal(svc.stateNow().phase, "ready");
  const build = engine.calls.find((c) => c.startsWith("docker build "))!;
  assert.match(build, /^docker build --label sova\.search\.build=(sova-sharp-search:61e50a9-[0-9a-f]{12}) -t \1 .*services\/sharp-search\/$/);
  assert.ok(!engine.calls.some((c) => / run /.test(` ${c} `)), "no container started by the switch");
  assert.ok(!engine.calls.some((c) => /pull/.test(c.replace("--pull=never", ""))), "nothing pulled");
});

test("the first search starts the hardened container on 127.0.0.1 and waits for it; later calls reuse it", async () => {
  const engine = fakeEngine({ image: true });
  const { svc, rpc } = service(engine);
  await svc.setOn(true);
  await settle(svc);
  const hits = await svc.search("bun", 5, signal());
  assert.deepEqual(hits, [{ title: "Bun", url: "https://bun.sh/", snippet: "A fast runtime" }]);
  const run = engine.calls.find((c) => c.startsWith("docker run "))!.split(" ");
  const tag = run.at(-2)!;
  assert.deepEqual(run, [
    "docker", "run", "-d", "--name", CONTAINER_NAME, "--label", `sova.search.build=${tag}`, "--pull=never",
    "--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m",
    "-p", "127.0.0.1::8080", tag, "--http",
  ]);
  assert.equal(svc.stateNow().phase, "running");
  assert.deepEqual(rpc.calls.map((c) => c.method), ["ping", "tools/call"]);
  assert.equal(rpc.calls[1]!.endpoint, "http://127.0.0.1:41000/mcp");
  assert.deepEqual(rpc.calls[1]!.params, { name: "search", arguments: { query: "bun", limit: 5 } });
  await svc.search("deno", 5, signal());
  assert.equal(engine.calls.filter((c) => c.startsWith("docker run ")).length, 1);
});

test("a running container of this build is adopted; one of another build, or stopped, is replaced", async () => {
  const probeSvc = service(fakeEngine({ image: true }));
  await probeSvc.svc.setOn(true);
  await probeSvc.svc.search("x", 1, signal());
  const tag = probeSvc.svc["imageTag"]();

  const same = fakeEngine({ image: true, container: { running: true, label: tag } });
  const a = service(same);
  writeFileSync(a.file, JSON.stringify({ version: 1, localService: true }));
  await a.svc.search("bun", 5, signal());
  assert.ok(!same.calls.some((c) => c.startsWith("docker run ") || c.startsWith("docker rm ") || c.startsWith("docker build ")), same.calls.join("\n"));
  assert.equal(a.svc.stateNow().phase, "running");

  for (const container of [{ running: true, label: "sova-sharp-search:old" }, { running: false, label: tag }]) {
    const other = fakeEngine({ image: true, container });
    const b = service(other);
    writeFileSync(b.file, JSON.stringify({ version: 1, localService: true }));
    await b.svc.search("bun", 5, signal());
    const rm = other.calls.indexOf(`docker rm -f ${CONTAINER_NAME}`);
    const run = other.calls.findIndex((c) => c.startsWith("docker run "));
    assert.ok(rm >= 0 && run > rm, other.calls.join("\n"));
  }
});

test("a container whose port isn't on 127.0.0.1 only is never used", async () => {
  const engine = fakeEngine({ image: true, port: "0.0.0.0:41000" });
  const { svc } = service(engine);
  await svc.setOn(true);
  await settle(svc);
  await assert.rejects(svc.search("bun", 5, signal()), /can't start: the container started without a port on 127\.0\.0\.1/);
  assert.equal(svc.stateNow().phase, "cant-start");
});

// ── Engines ──────────────────────────────────────────────────────────────────

test("Docker's daemon out of reach: podman runs it", async () => {
  const engine = fakeEngine({ docker: "no-access", podman: "works", image: true });
  const { svc } = service(engine);
  await svc.setOn(true);
  await svc.search("bun", 5, signal());
  assert.ok(engine.calls.some((c) => c.startsWith("podman run ")));
  const st = await svc.state();
  assert.deepEqual(st.engine, { kind: "podman", version: "6.1.4" });
  assert.equal(st.engines![0]!.state, "no-access");
  assert.match(st.engines![0]!.why!, /permission denied/);
});

test("no engine: Can't start with both reasons; calls fail at once for a minute, then try again; Start tries at once", async () => {
  let now = 1_000_000;
  const engine = fakeEngine({ docker: "no-access", podman: "missing" });
  const { svc } = service(engine, fakeRpc(), { now: () => now });
  await svc.setOn(true);
  await settle(svc);
  const st = svc.stateNow();
  assert.equal(st.phase, "cant-start");
  assert.match(st.why!, /^no container engine Sova can use: docker can't be used by Sova \(permission denied.*\); podman isn't installed$/);
  const before = engine.calls.length;
  await assert.rejects(svc.search("bun", 5, signal()), /the local search service can't start: no container engine/);
  assert.equal(engine.calls.length, before, "no probe inside the minute");
  now += 61_000;
  await assert.rejects(svc.search("bun", 5, signal()), /can't start/);
  assert.ok(engine.calls.length > before, "probed again after the minute");
  const after = engine.calls.length;
  engine.podman = "works";
  engine.image = true;
  await svc.startNow();
  assert.ok(engine.calls.length > after);
  assert.equal(svc.stateNow().phase, "running");
});

test("all missing reads as 'install Docker or podman'", async () => {
  const { svc } = service(fakeEngine({ docker: "missing", podman: "missing" }));
  await svc.setOn(true);
  await settle(svc);
  assert.equal(svc.stateNow().why, "no container engine found: install Docker or podman");
});

test("a failed build is Can't start with the build's last line", async () => {
  const { svc } = service(fakeEngine({ buildFails: "error: npm package happy-dom not found" }));
  await svc.setOn(true);
  await settle(svc);
  assert.equal(svc.stateNow().phase, "cant-start");
  assert.equal(svc.stateNow().why, "building the image failed: error: npm package happy-dom not found");
});

// ── Deadlines and the switch ────────────────────────────────────────────────

test("a caller's deadline ends its wait at once; the build goes on and the next call finds it done", async () => {
  let open!: () => void;
  const engine = fakeEngine({ buildGate: new Promise<void>((r) => (open = r)) });
  const { svc } = service(engine);
  await svc.setOn(true);
  await settle(svc);
  assert.equal(svc.stateNow().phase, "building");
  const ac = new AbortController();
  const call = svc.search("bun", 5, ac.signal);
  ac.abort(new Error("Search took longer than 20 seconds"));
  await assert.rejects(call, /longer than 20 seconds/);
  assert.equal(svc.stateNow().phase, "building");
  assert.equal(engine.buildSignals[0]!.aborted, false, "the build was not killed by the caller");
  open();
  await settle(svc);
  assert.equal(svc.stateNow().phase, "ready");
  await svc.search("bun", 5, signal());
  assert.equal(svc.stateNow().phase, "running");
});

test("turning it off stops a build, removes the container and fails waiting calls", async () => {
  const engine = fakeEngine({ buildGate: new Promise<void>(() => {}) });
  const { svc, file } = service(engine);
  await svc.setOn(true);
  await settle(svc);
  const waiting = svc.search("bun", 5, signal());
  await svc.setOn(false);
  assert.equal(engine.buildSignals[0]!.aborted, true, "the build was killed");
  assert.ok(engine.calls.includes(`docker rm -f ${CONTAINER_NAME}`));
  await assert.rejects(waiting, /turned off|is off/);
  assert.equal(svc.stateNow().phase, "off");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { version: 1, localService: false });
});

test("turning it off after it ran removes the running container", async () => {
  const engine = fakeEngine({ image: true });
  const { svc } = service(engine);
  await svc.setOn(true);
  await svc.search("bun", 5, signal());
  assert.ok(engine.container);
  await svc.setOn(false);
  assert.equal(engine.container, null);
  await assert.rejects(svc.search("bun", 5, signal()), /is off/);
});

test("a container that went away is started again, once, inside the same call", async () => {
  const engine = fakeEngine({ image: true });
  const rpc = fakeRpc();
  const { svc } = service(engine, rpc);
  await svc.setOn(true);
  await svc.search("bun", 5, signal());
  rpc.failNext = Object.assign(new Error("Unable to connect. Is the computer able to access the url?"), { code: "ConnectionRefused" });
  engine.container = null;
  await svc.search("bun", 5, signal());
  assert.equal(engine.calls.filter((c) => c.startsWith("docker run ")).length, 2);
});

test("the service's own refusal comes back as the error, word for word", async () => {
  const engine = fakeEngine({ image: true });
  const { svc } = service(engine, fakeRpc(() => ({ content: [{ type: "text", text: "not a text page: application/pdf" }], isError: true })));
  await svc.setOn(true);
  await assert.rejects(svc.fetchPage("https://example.com/a.pdf", signal()), { message: "not a text page: application/pdf" });
});

// ── Reading sharp-search's text ─────────────────────────────────────────────

test("search text: numbered results only; answers and infoboxes before them are skipped; no results is empty", () => {
  const text = [
    "42",
    "Bun: A JavaScript runtime",
    "1. Bun — fast all-in-one\n   https://bun.sh/\n   Bun is a fast   runtime",
    "2. https://example.com/x\n   https://example.com/x",
  ].join("\n\n");
  assert.deepEqual(parseSearchText(text), [
    { title: "Bun — fast all-in-one", url: "https://bun.sh/", snippet: "Bun is a fast runtime" },
    { title: "https://example.com/x", url: "https://example.com/x", snippet: "" },
  ]);
  assert.deepEqual(parseSearchText("No results found"), []);
});

test("fetch parts: the header gives the title and final URL; only a footer that fits the part continues", () => {
  const first = parseFetchPart("# Bun docs\nhttps://bun.sh/docs\n\nHello\n\n[Characters 0-5 of 9. Use offset=5 to continue]", 0);
  assert.deepEqual(first, { text: "Hello", next: 5, title: "Bun docs", url: "https://bun.sh/docs" });
  assert.deepEqual(parseFetchPart("https://a.example/\n\nbody", 0), { text: "body", next: null, url: "https://a.example/" });
  assert.deepEqual(parseFetchPart(" more", 5), { text: " more", next: null });
  // A page's own text that ends like a footer but doesn't fit this part is page text.
  const forged = "x\n\n[Characters 0-99 of 500. Use offset=99 to continue]";
  assert.deepEqual(parseFetchPart(forged, 7), { text: forged, next: null });
  assert.equal(parseFetchPart("https://a.example/\n\n(the page has no text)", 0).text, "");
});

test("fetchPage joins every part, and cuts a page past FETCH_MAX", async () => {
  const engine = fakeEngine({ image: true });
  const part = 40_000;
  const total = (n: number) => (params: Record<string, unknown>) => {
    const offset = (params.arguments as { offset: number }).offset;
    const end = Math.min(n, offset + part);
    let text = "a".repeat(end - offset);
    if (offset === 0) text = `# T\nhttps://x.example/\n\n${text}`;
    if (end < n) text += `\n\n[Characters ${offset}-${end} of ${n}. Use offset=${end} to continue]`;
    return { content: [{ type: "text", text }] };
  };
  const small = service(engine, fakeRpc(total(90_000)));
  await small.svc.setOn(true);
  const page = await small.svc.fetchPage("https://x.example/", signal());
  assert.equal(page.markdown.length, 90_000);
  assert.equal(page.title, "T");
  assert.equal(page.url, "https://x.example/");
  assert.equal(page.truncated, undefined);
  const big = service(fakeEngine({ image: true }), fakeRpc(total(FETCH_MAX + 100_000)));
  await big.svc.setOn(true);
  const cut = await big.svc.fetchPage("https://x.example/", signal());
  assert.equal(cut.markdown.length, FETCH_MAX);
  assert.equal(cut.truncated, true);
});

test("usable: off, building and Can't start are not; a failed start's minute over, it tries again in the background", async () => {
  let now = 5_000_000;
  let open!: () => void;
  const engine = fakeEngine({ buildGate: new Promise<void>((r) => (open = r)) });
  const { svc } = service(engine, fakeRpc(), { now: () => now });
  assert.equal(svc.usable(), false, "off");
  await svc.setOn(true);
  await settle(svc);
  assert.equal(svc.stateNow().phase, "building");
  assert.equal(svc.usable(), false, "building");
  open();
  await settle(svc);
  assert.equal(svc.stateNow().phase, "ready");
  assert.equal(svc.usable(), true, "built, starts at the call");

  const broken = fakeEngine({ docker: "missing", podman: "missing" });
  const b = service(broken, fakeRpc(), { now: () => now });
  await b.svc.setOn(true);
  await settle(b.svc);
  assert.equal(b.svc.stateNow().phase, "cant-start");
  const calls = broken.calls.length;
  assert.equal(b.svc.usable(), false);
  assert.equal(broken.calls.length, calls, "no new try inside the minute");
  now += 61_000;
  broken.docker = "works";
  broken.image = true;
  assert.equal(b.svc.usable(), false, "this call goes the other way");
  await settle(b.svc);
  assert.ok(broken.calls.length > calls, "a try started in the background");
  assert.equal(b.svc.stateNow().phase, "running");
  assert.equal(b.svc.usable(), true);
});
