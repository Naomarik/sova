// The act over real sockets, from a phone through `tailscale serve`: the main listener's gate and the route on a
// real port, the request as tailscale serve hands it over (loopback, Tailscale-User-Login, the ts.net Host), and
// Sova's real LocalAPI writer against a stand-in tailscaled on a unix socket (SOVA_TAILSCALE_SOCKET): nothing
// reaches a real tailscaled. The user's page passes and Tailscale's serve config gains exactly the copy's entry;
// without the page's cookie nothing is written. A copy stopped takes its entry away again.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";

for (const name of ["SOVA_TOKEN", "SOVA_AUTH", "HOST", "SOVA_ALLOWED_HOSTS", "SOVA_ALLOWED_ORIGINS", "SOVA_CALLER_KEY"]) delete process.env[name];
const SOCKET = join(scratchAgentDir, "ts.sock");
process.env.SOVA_TAILSCALE_SOCKET = SOCKET;

const { serve } = await import("@hono/node-server");
const { Hono } = await import("hono");
const { AUTH_COOKIE, authGate, initAuthToken, setAuthPort, sovaToken } = await import("../auth");
const { registryFile } = await import("../project-services/store");
const { reconcileReach, readReachRecord, setHostProbeForTest } = await import("./carry");
const { registerLinkReachRoutes } = await import("./routes");

const NAME = "box.tail1234.ts.net";
const COPY = 5173;
let config: Record<string, unknown> = { TCP: { "443": { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:4800" } } } } };
let etag = 1;
const writes: string[] = [];

/** tailscaled as Sova reaches it: status, and the serve config with its ETag. */
const tailscaled: Server = createServer((req, res) => {
  const send = (status: number, body: string, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body);
  };
  if (req.headers.host !== "local-tailscaled.sock") return send(400, "bad Host");
  if (req.url?.startsWith("/localapi/v0/status")) return send(200, JSON.stringify({ BackendState: "Running", Self: { DNSName: `${NAME}.`, TailscaleIPs: ["100.101.1.2"] }, CertDomains: [NAME] }));
  if (req.url === "/localapi/v0/serve-config" && req.method === "GET") return send(200, JSON.stringify(config), { Etag: `"${etag}"` });
  if (req.url === "/localapi/v0/serve-config" && req.method === "POST") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      if (req.headers["if-match"] !== `"${etag}"`) return send(412, "etag mismatch");
      config = JSON.parse(body) as Record<string, unknown>;
      etag++;
      writes.push(body);
      send(200, "");
    });
    return;
  }
  send(404, "not found");
});

let sova: ReturnType<typeof serve>;
let port = 0;
let token = "";

function writeRegistry(desired: "running" | "stopped"): void {
  mkdirSync(join(registryFile(), ".."), { recursive: true });
  writeFileSync(
    registryFile(),
    JSON.stringify({
      version: 1,
      instances: [{ id: "feat", project: scratchAgentDir, checkout: scratchAgentDir, branch: "feat/x", slot: 1, generation: 1, createdBy: "operator", createdAt: "", cutWorktree: false, desired: { web: desired }, prints: {}, data: {}, ports: { web: { http: COPY } } }],
      shared: [],
    }),
  );
}

before(async () => {
  await new Promise<void>((r) => tailscaled.listen(SOCKET, r));
  initAuthToken();
  token = sovaToken();
  writeRegistry("running");
  setHostProbeForTest(async () => false);
  const app = new Hono();
  app.use("*", async (c, next) => authGate(c) ?? next());
  registerLinkReachRoutes(app);
  await new Promise<void>((r) => {
    sova = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => {
      port = info.port;
      setAuthPort(info.port);
      r();
    });
  });
});
after(() => {
  sova.close();
  tailscaled.close();
  dropScratchAgentDir();
});

/** A POST as tailscale serve hands a phone's request to the main listener: loopback, its own headers, the ts.net Host. */
function fromPhone(headers: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = JSON.stringify({ network: "tailscale", port: COPY });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/api/links/reach",
        headers: {
          Host: NAME,
          "Tailscale-User-Login": "me@example.com",
          "X-Forwarded-For": "100.101.9.9",
          Origin: `https://${NAME}`,
          "Sec-Fetch-Site": "same-origin",
          "Content-Type": "application/json",
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (d) => (text += d));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(text || "{}") as Record<string, unknown> }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

test("without the page's cookie nothing is written: no sign-in is a 401, the token alone (a script) a 403", async () => {
  assert.equal((await fromPhone({})).status, 401);
  assert.equal((await fromPhone({ "X-Sova-Token": token })).status, 403);
  assert.deepEqual(writes, []);
});

test("the user's page on the phone: 200, and Tailscale serves the copy at the secure name beside what it served already", async () => {
  const r = await fromPhone({ Cookie: `${AUTH_COOKIE}=${token}` });
  assert.deepEqual(r, { status: 200, body: { ok: true, url: `https://${NAME}:${COPY}` } });
  assert.equal(writes.length, 1);
  assert.deepEqual((config.TCP as Record<string, unknown>)[String(COPY)], { HTTPS: true });
  assert.deepEqual((config.Web as Record<string, unknown>)[`${NAME}:${COPY}`], { Handlers: { "/": { Proxy: `http://127.0.0.1:${COPY}` } } });
  assert.deepEqual((config.TCP as Record<string, unknown>)["443"], { HTTPS: true }, "the existing entry kept");
  assert.deepEqual(readReachRecord().map((e) => e.port), [COPY]);
});

test("the copy stopped: its entry is taken out of Tailscale's config, the rest left as it was", async () => {
  writeRegistry("stopped");
  await reconcileReach();
  assert.deepEqual(Object.keys(config.TCP as object), ["443"]);
  assert.deepEqual(Object.keys(config.Web as object), [`${NAME}:443`]);
  assert.deepEqual(readReachRecord(), []);
});
