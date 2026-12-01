// Stop Trusting (or the network going down) closes a copy's forwarder on that network in the same moment as Sova's
// own trusted listener there, never at the next 30 s pass: real sockets, the real trusted listener (a test plan stands
// for the store, 127.0.0.2 for this computer's address on the network) and the real forwarder before a stand-in copy.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";

for (const name of ["SOVA_TOKEN", "SOVA_AUTH", "HOST", "SOVA_ALLOWED_HOSTS", "SOVA_ALLOWED_ORIGINS", "SOVA_CALLER_KEY"]) delete process.env[name];
const { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } = await import("../auth");
const { refreshTrustedListeners, setTrustedPlanForTest, startTrustedListeners, stopTrustedListeners } = await import("../networks/listeners");
const { openTrusted } = await import("../networks/live");
const { registryFile } = await import("../project-services/store");
const { carryPort, readReachRecord } = await import("./carry");

let copy: Server;
let copyPort = 0;
let mainPort = 0;
let skip: string | false = false;
let cookie = "";

const free = (): Promise<number> =>
  new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

before(async () => {
  initAuthToken();
  cookie = `${AUTH_COOKIE}=${sovaToken()}`;
  copy = createServer((_req, res) => res.end("copy"));
  await new Promise<void>((r) => copy.listen(0, "127.0.0.1", r));
  copyPort = (copy.address() as { port: number }).port;
  mainPort = await free();
  setAuthPort(mainPort);
  mkdirSync(join(registryFile(), ".."), { recursive: true });
  writeFileSync(
    registryFile(),
    JSON.stringify({
      version: 1,
      instances: [{ id: "feat", project: "/p/app", checkout: "/p/app", branch: "feat/x", slot: 1, generation: 1, createdBy: "operator", createdAt: "", cutWorktree: false, desired: { web: "running" }, prints: {}, data: {}, ports: { web: { http: copyPort } } }],
      shared: [],
    }),
  );
  setTrustedPlanForTest([{ address: "127.0.0.2", ranges: ["127.0.0.0/8"], label: "Wired · test" }]);
  startTrustedListeners({ fetch: () => new Response("sova"), upgrade: (_r, s) => s.destroy(), port: () => mainPort, host: () => "127.0.0.1" });
  await refreshTrustedListeners();
  // 127.0.0.2 is a loopback address on Linux only; elsewhere this file says so and skips.
  if (!openTrusted().some((t) => t.address === "127.0.0.2")) skip = "can't listen at 127.0.0.2 here";
});
after(() => {
  stopTrustedListeners();
  setTrustedPlanForTest(null);
  copy.close();
  dropScratchAgentDir();
});

function get(): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.2", port: copyPort, path: "/", agent: false, headers: { Host: `127.0.0.2:${copyPort}`, Cookie: cookie } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.end();
  });
}

test("stop trusting the network: the copy's forwarder there closes with Sova's own listener, and leaves the record", async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual(await carryPort("trusted 127.0.0.2", copyPort), { ok: true, url: `http://127.0.0.2:${copyPort}` });
  assert.equal(await get(), 200);
  assert.equal(readReachRecord().length, 1);
  // Stop Trusting: the store loses the range, and the listeners are brought in line (what the route does).
  setTrustedPlanForTest([]);
  await refreshTrustedListeners();
  // Nothing else here would close it (no 30 s pass runs in this file): without the hook it still answers 200.
  // A fresh connection: refused, or cut before an answer (never the copy's 200).
  await assert.rejects(get(), (err: NodeJS.ErrnoException) => err.code === "ECONNREFUSED" || err.code === "ECONNRESET", "can't connect at once");
  assert.deepEqual(readReachRecord(), []);
});
