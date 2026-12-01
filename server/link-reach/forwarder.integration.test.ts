// A trusted network's forwarder on real sockets: a stand-in copy on 127.0.0.1:<port>, the forwarder at
// 127.0.0.2:<same port> standing for this computer's address on the network. It asks for the main Sova's sign-in
// (its cookie, or a one-time ticket spent for the forwarder's own cookie), shows the copy a browser on this
// computer, passes a websocket, admits only sources inside the network's ranges, and closes everything at the end.
import assert from "node:assert/strict";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import { connect } from "node:net";
import { after, before, test } from "node:test";
import { reachCookie, startForwarder, TICKET_PATH, type Forwarder } from "./forwarder";

const MAIN = "sova_token_test1234";
const SIGNED = "fake-pw-01";
let copy: Server;
let port = 0;
let fwd: Forwarder | null = null;
let seen: IncomingHttpHeaders[] = [];
let skip: string | false = false;

before(async () => {
  copy = createServer((req, res) => {
    seen.push(req.headers);
    if (req.url === "/go") {
      res.writeHead(302, { Location: `http://localhost:${port}/there`, "Set-Cookie": "sid=1; Domain=localhost; Path=/" });
      return void res.end();
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(`copy ${req.url}`);
  });
  copy.on("upgrade", (req, socket) => {
    seen.push(req.headers);
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    socket.on("data", (d) => socket.write(d));
  });
  await new Promise<void>((r) => copy.listen(0, "127.0.0.1", r));
  port = (copy.address() as { port: number }).port;
  try {
    fwd = await startForwarder({ address: "127.0.0.2", port, ranges: ["127.0.0.0/8"], sovaPort: 4800, signedIn: (c) => (c ?? "").includes(`${MAIN}=${SIGNED}`), mainCookie: MAIN, hosts: ["127.0.0.1"] });
  } catch (err) {
    // 127.0.0.2 is a loopback address on Linux only; elsewhere this file says so and skips.
    skip = `can't bind 127.0.0.2: ${(err as Error).message}`;
  }
});
after(() => {
  fwd?.close();
  copy.close();
});

function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.2", port, path, headers: { Host: `127.0.0.2:${port}`, ...headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d: string) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("no sign-in: a page load goes to the main Sova on that address to sign in, anything else is a 401; the copy sees nothing", async (t) => {
  if (skip) return t.skip(skip);
  seen = [];
  const nav = await get("/app?x=1", { "Sec-Fetch-Mode": "navigate" });
  assert.equal(nav.status, 303);
  assert.equal(nav.headers.location, `http://127.0.0.2:4800/api/links/reach/ticket?port=${port}&to=%2Fapp%3Fx%3D1`);
  assert.equal((await get("/api/data")).status, 401);
  assert.equal((await get("/", { Cookie: `${MAIN}=wrong; ${reachCookie(port)}=forged` })).status, 401);
  assert.deepEqual(seen, []);
});

test("signed in to the main Sova: the copy sees a browser on this computer, without Sova's cookies", async (t) => {
  if (skip) return t.skip(skip);
  seen = [];
  const r = await get("/x", { Cookie: `${MAIN}=${SIGNED}; app=1`, Origin: `http://127.0.0.2:${port}`, "X-Forwarded-For": "1.2.3.4" });
  assert.deepEqual([r.status, r.body], [200, "copy /x"]);
  assert.equal(seen[0]!.host, `localhost:${port}`);
  assert.equal(seen[0]!.origin, `http://localhost:${port}`);
  assert.equal(seen[0]!.cookie, "app=1");
  assert.equal(seen[0]!["x-forwarded-for"], undefined);
  const go = await get("/go", { Cookie: `${MAIN}=${SIGNED}` });
  assert.equal(go.headers.location, `http://127.0.0.2:${port}/there`, "a localhost redirect stays on the forwarder");
  assert.deepEqual(go.headers["set-cookie"], ["sid=1; Path=/"], "the copy's cookie kept on the forwarder's host");
});

test("the ticket hop: spent once for the forwarder's own cookie, which then opens the copy", async (t) => {
  if (skip) return t.skip(skip);
  const ticket = fwd!.mintTicket();
  const spend = await get(`${TICKET_PATH}?t=${ticket}&to=${encodeURIComponent("/app?x=1#top")}`);
  assert.equal(spend.status, 303);
  assert.equal(spend.headers.location, "/app?x=1#top");
  const cookie = String(spend.headers["set-cookie"]?.[0] ?? "").split(";")[0]!;
  assert.match(cookie, new RegExp(`^${reachCookie(port)}=.{20,}`));
  assert.equal((await get(`${TICKET_PATH}?t=${ticket}`)).status, 403, "one use");
  seen = [];
  const r = await get("/app", { Cookie: cookie });
  assert.deepEqual([r.status, r.body], [200, "copy /app"]);
  assert.equal(seen[0]!.cookie, undefined, "the forwarder's cookie never reaches the copy");
  const odd = await get(`${TICKET_PATH}?t=${fwd!.mintTicket()}&to=${encodeURIComponent("//evil.example/")}`);
  assert.equal(odd.headers.location, "/");
});

test("a websocket passes once signed in", async (t) => {
  if (skip) return t.skip(skip);
  const s = connect({ host: "127.0.0.2", port });
  await new Promise((r) => s.once("connect", r));
  s.write(`GET /hmr HTTP/1.1\r\nHost: 127.0.0.2:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nCookie: ${MAIN}=${SIGNED}\r\n\r\n`);
  let got = "";
  await new Promise<void>((resolve) => {
    s.on("data", (d) => {
      got += d.toString("latin1");
      if (got.includes("\r\n\r\n") && !got.includes("ping")) s.write("ping");
      if (got.endsWith("ping")) resolve();
    });
  });
  assert.match(got, /^HTTP\/1\.1 101/);
  s.destroy();
});

test("a source outside the network's ranges gets nothing, an open connection included; close ends it all", async (t) => {
  if (skip) return t.skip(skip);
  const open = connect({ host: "127.0.0.2", port });
  await new Promise((r) => open.once("connect", r));
  const closed = new Promise((r) => open.once("close", r));
  fwd!.setRanges(["10.0.0.0/8"]);
  await closed;
  await assert.rejects(get("/", { Cookie: `${MAIN}=${SIGNED}` }));
  fwd!.setRanges(["127.0.0.0/8"]);
  assert.equal((await get("/", { Cookie: `${MAIN}=${SIGNED}` })).status, 200);
  fwd!.close();
  await assert.rejects(get("/", { Cookie: `${MAIN}=${SIGNED}` }));
});
