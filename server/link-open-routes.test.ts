// POST /api/links/open starts a program, so only the user's own click in Sova's page on this computer
// passes: a bare Hono app with the route and a stand-in opener, each request handed over as the main
// listener does (env.incoming, as server/updates/restart-route.test.ts). Each refusal is one thing
// missing from the click that passes, and none of them reaches the opener.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Hono } from "hono";

for (const name of ["SOVA_TOKEN", "SOVA_AUTH", "HOST", "SOVA_ALLOWED_HOSTS", "SOVA_ALLOWED_ORIGINS", "SOVA_CALLER_KEY"]) delete process.env[name];
const { AUTH_COOKIE, initAuthToken, sovaToken } = await import("./auth");
const { registerLinkOpenRoutes } = await import("./link-open-routes");
after(dropScratchAgentDir);

initAuthToken();
const token = sovaToken();
const opened: string[] = [];
const app = new Hono();
registerLinkOpenRoutes(app, async (url) => (opened.push(url), { ok: true }));

const SELF = "127.0.0.1:4800";
const PAGE: Record<string, string> = { cookie: `${AUTH_COOKIE}=${token}`, origin: `http://${SELF}`, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const URL_ = "https://example.com/docs?q=1#top";

interface Click {
  headers?: Record<string, string | undefined>;
  /** The socket's peer; null: no socket at all (an in-process dispatch). */
  remote?: string | null;
  body?: string;
}

async function click({ headers = {}, remote = "127.0.0.1", body = JSON.stringify({ url: URL_ }) }: Click = {}) {
  const sent = Object.fromEntries(Object.entries({ host: SELF, ...PAGE, ...headers }).filter((e): e is [string, string] => e[1] !== undefined));
  const incoming = remote === null ? undefined : { headers: sent, socket: { remoteAddress: remote } };
  opened.length = 0;
  const res = await app.request("/api/links/open", { method: "POST", headers: sent, body }, incoming ? { incoming } : {});
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, opened: [...opened] };
}

test("the user's click in their page here opens exactly that link, from any page the page itself calls loopback", async () => {
  for (const origin of [`http://${SELF}`, "http://localhost:4800", "http://[::1]:4800", "https://127.0.0.2"]) {
    const r = await click({ headers: { origin } });
    assert.deepEqual(r, { status: 200, body: { ok: true }, opened: [URL_] }, origin);
  }
});

test("refused, opening nothing: whatever isn't the user's own click in their page on this computer", async () => {
  const refusals: Array<[string, Click]> = [
    ["no cookie", { headers: { cookie: undefined } }],
    ["a wrong cookie", { headers: { cookie: `${AUTH_COOKIE}=not-the-token` } }],
    ["a script with the token", { headers: { cookie: undefined, "x-sova-token": token } }],
    ["a chat's mark beside the cookie", { headers: { "x-sova-caller": "k" } }],
    ["an extension's page", { headers: { referer: `http://${SELF}/ext/some-ext/index.html` } }],
    ["a frame", { headers: { "sec-fetch-dest": "iframe" } }],
    ["no socket (in-process)", { remote: null }],
    ["a socket from another computer", { remote: "100.64.0.7" }],
    ["loopback through a proxy (x-forwarded-for)", { headers: { "x-forwarded-for": "100.64.0.7" } }],
    ["loopback through tailscale serve", { headers: { "tailscale-user-login": "someone" } }],
    ["no Origin", { headers: { origin: undefined } }],
    ["another site's Origin", { headers: { origin: "https://evil.example" } }],
    ["a non-http Origin", { headers: { origin: "file://" } }],
    ["an Origin not loopback by the page's own rule", { headers: { origin: "http://[::2]:4800" } }],
    ["a cross-site fetch", { headers: { "sec-fetch-site": "cross-site" } }],
    ["a same-site fetch", { headers: { "sec-fetch-site": "same-site" } }],
    ["no sec-fetch-site", { headers: { "sec-fetch-site": undefined } }],
  ];
  for (const [why, c] of refusals) {
    const r = await click(c);
    assert.equal(r.status, 403, why);
    assert.equal(r.body.yourClick, true, why);
    assert.deepEqual(r.opened, [], why);
  }
});

test("the user's click with no http(s) address is a 400, opening nothing", async () => {
  for (const [why, body] of [
    ["not JSON", "url=https://example.com"],
    ["no url", "{}"],
    ["a url that isn't a string", JSON.stringify({ url: 7 })],
    ["a file: url", JSON.stringify({ url: "file:///etc/passwd" })],
    ["a javascript: url", JSON.stringify({ url: "javascript:alert(1)" })],
    ["no address at all", JSON.stringify({ url: "not a url" })],
  ] as const) {
    const r = await click({ body });
    assert.equal(r.status, 400, why);
    assert.equal(r.body.ok, false, why);
    assert.deepEqual(r.opened, [], why);
  }
});
