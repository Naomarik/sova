// Settings → Search's routes (§app.web-search/settings), in process: a Hono app with the routes, a
// local service on a stand-in engine (a function) and stand-in helper findings. No program runs.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { SearchSettingsInfo } from "../../shared/protocol";
import type { EngineRunner } from "./local-engine";
import { LocalService } from "./local-service";
import { registerSearchSettingsRoutes, type WebFound } from "./search-settings-routes";

after(dropScratchAgentDir);

let n = 0;
function setup(opts: { engine?: "works" | "none"; found?: Partial<WebFound> | "throws" } = {}) {
  const file = join(scratchAgentDir, "sova", `search-settings-r${++n}.json`);
  const calls: string[] = [];
  let image = false;
  let running = false;
  const runner: EngineRunner = async (path, args) => {
    const bin = path.split("/").pop()!;
    calls.push(`${bin} ${args.join(" ")}`);
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    if (opts.engine === "none") return { code: null, stdout: "", stderr: "", missing: true as const };
    if (args[0] === "version") return ok("27.1.0\n");
    if (args[0] === "image") return image ? ok("x") : { code: 1, stdout: "", stderr: "no such image" };
    if (args[0] === "build") return (image = true), ok();
    if (args[0] === "container") return { code: 1, stdout: "", stderr: "no such container" };
    if (args[0] === "run") return (running = true), ok("id");
    if (args[0] === "port") return running ? ok("127.0.0.1:40100\n") : { code: 1, stdout: "", stderr: "" };
    if (args[0] === "rm") return (running = false), ok();
    return ok();
  };
  // Docker is a file on disk (never run: the runner stands in); podman isn't there.
  const docker = join(scratchAgentDir, `r${n}`, "docker");
  mkdirSync(join(scratchAgentDir, `r${n}`), { recursive: true });
  writeFileSync(docker, "#!/bin/sh\nexit 1\n");
  chmodSync(docker, 0o755);
  const service = new LocalService({ engines: [{ kind: "docker", bin: opts.engine === "none" ? "/nonexistent/docker" : docker }, { kind: "podman", bin: "/nonexistent/podman" }], runner, rpc: async () => ({}), settingsFile: () => file, healthWaitMs: 0 });
  const found: WebFound = { pdftotext: true, "yt-dlp": false, gh: true, claude: true, openai: false, ...(opts.found === "throws" ? {} : opts.found) };
  const app = new Hono();
  registerSearchSettingsRoutes(app, { service: () => service, found: async () => (opts.found === "throws" ? Promise.reject(new Error("boom")) : found), file: () => file });
  const req = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
    return { status: res.status, body: (await res.json()) as SearchSettingsInfo & { error?: string }, cache: res.headers.get("cache-control") };
  };
  return { req, calls, file, service };
}

test("GET while off: no engine runs, each is only looked up; every source and helper with why not", async () => {
  const { req, calls } = setup();
  const r = await req("GET", "/api/settings/search");
  assert.equal(r.status, 200);
  assert.equal(r.cache, "no-store");
  assert.deepEqual(r.body.settings, { version: 1, localService: false });
  assert.equal(r.body.local.phase, "off");
  assert.equal(r.body.local.container, "sova-sharp-search");
  assert.deepEqual(calls, [], "no engine command while off");
  assert.equal(r.body.local.engine, null);
  assert.deepEqual(r.body.local.engines, [{ kind: "docker", state: "found" }, { kind: "podman", state: "missing" }]);
  // Turning it off again while off asks no engine either.
  await req("PUT", "/api/settings/search", { localService: false });
  assert.deepEqual(calls, []);
  assert.deepEqual(
    r.body.sources.map((s) => [s.id, s.available, s.why ?? null]),
    [
      ["exa", true, null],
      ["local", false, "turned off"],
      ["claude", true, null],
      ["openai", false, "not signed in on this computer"],
    ],
  );
  assert.deepEqual(
    r.body.helpers.map((h) => [h.name, h.found, h.reads]),
    [
      ["pdftotext", true, "PDFs"],
      ["yt-dlp", false, "YouTube transcripts"],
      ["gh", true, "GitHub issues and pull requests"],
    ],
  );
});

test("GET: a helper check that fails reads as nothing found, never an error", async () => {
  const { req } = setup({ found: "throws" });
  const r = await req("GET", "/api/settings/search");
  assert.equal(r.status, 200);
  assert.ok(r.body.helpers.every((h) => !h.found));
  assert.equal(r.body.sources.find((s) => s.id === "claude")!.why, "couldn't be checked");
});

test("PUT: strict body; on saves, builds, and reads on; off removes the container", async () => {
  const { req, calls, file } = setup();
  for (const bad of [{}, { localService: 1 }, { localService: true, extra: 1 }, "not json"]) {
    const r = await req("PUT", "/api/settings/search", bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
  const on = await req("PUT", "/api/settings/search", { localService: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.settings.localService, true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { version: 1, localService: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(calls.some((c) => c.startsWith("docker build ")));
  const got = await req("GET", "/api/settings/search");
  assert.equal(got.body.local.phase, "ready");
  assert.deepEqual(got.body.local.engine, { kind: "docker", version: "27.1.0" });
  assert.equal(got.body.sources.find((s) => s.id === "local")!.available, true);
  const off = await req("PUT", "/api/settings/search", { localService: false });
  assert.equal(off.body.local.phase, "off");
  assert.ok(calls.includes("docker rm -f sova-sharp-search"));
});

test("Start: refused while off; on, it starts the container and answers running", async () => {
  const { req, calls } = setup();
  const refused = await req("POST", "/api/settings/search/local/start");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error!, /off: turn it on first/);
  assert.ok(!calls.some((c) => c.includes(" run ")));
  await req("PUT", "/api/settings/search", { localService: true });
  const r = await req("POST", "/api/settings/search/local/start");
  assert.equal(r.status, 200);
  assert.equal(r.body.local.phase, "running");
  assert.ok(calls.some((c) => c.startsWith("docker run ")));
});

test("no engine: on reads Can't start with the reason, and the local source says it", async () => {
  const { req } = setup({ engine: "none" });
  await req("PUT", "/api/settings/search", { localService: true });
  await new Promise((r) => setTimeout(r, 10));
  const r = await req("GET", "/api/settings/search");
  assert.equal(r.body.local.phase, "cant-start");
  assert.equal(r.body.local.why, "no container engine found: install Docker or podman");
  assert.equal(r.body.local.engine, null);
  assert.deepEqual(r.body.local.engines!.map((e) => e.state), ["missing", "missing"]);
  assert.equal(r.body.sources.find((s) => s.id === "local")!.why, "can't start (the reason is above)");
});
