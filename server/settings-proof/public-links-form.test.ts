// Settings → Public links' own form (src/lib/settings-forms/public-links.ts PUBLIC_LINKS_FORM) against the real routes,
// in process (testApp, the page's headers, no socket): the bodies the rebuilt form sends are the ones the routes take.
// Cloudflare Account (a pasted token, then the route and its address), this host as the gateway, and a token that
// isn't one, refused on the token in the route's own words with nothing written. The kit test
// (src/lib/settings-kit-public-links.test.ts) holds the same saves over a fake server; this one holds the routes.
// R6: over 2 s fresh: importing server/app.ts for the in-process app, as the R2 suites.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Transport } from "../../shared/settings-kit";
import { PUBLIC_LINKS_FORM } from "../../src/lib/settings-forms/public-links";
import { plainCells } from "../../src/lib/settings-kit/cells";
import { createForm } from "../../src/lib/settings-kit/form";
import { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } from "../auth";
import { testApp } from "../mesh/app-test-fixtures";
import { readPublicLinks } from "../public-links";
import { readAccountToken } from "../share/tunnel/account-token";

const app = await testApp();
const port = 47_917;
initAuthToken();
setAuthPort(port);
const self = `127.0.0.1:${port}`;
/** The page's transport, as R2's world makes it: the page's own headers on a request handed to the app. */
const t: Transport = async (path, init) => {
  const headers = new Headers(init?.headers);
  for (const [k, v] of Object.entries({ Host: self, Origin: `http://${self}`, "Sec-Fetch-Site": "same-origin", Cookie: `${AUTH_COOKIE}=${sovaToken()}` })) headers.set(k, v);
  if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  const lower: Record<string, string> = {};
  headers.forEach((v, k) => (lower[k] = v));
  return app.fetch(new Request(`http://${self}${path}`, { ...init, headers }), { incoming: { headers: lower, socket: { remoteAddress: "127.0.0.1" }, url: path, method: init?.method ?? "GET" } });
};
/** A connector token of Cloudflare's shape (base64 JSON with a, t and s), as the proof's bindings make one. */
const TOKEN = Buffer.from(JSON.stringify({ a: "form-account", t: "form-tunnel", s: "secret-of-form-tunnel-0123456789" })).toString("base64");

const loaded = async () => {
  const form = createForm(PUBLIC_LINKS_FORM, t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return form;
};

test("a token that isn't one is refused on the token, in the route's words, and nothing is written", async () => {
  const form = await loaded();
  form.field("public-links.route").pick("account" as never);
  form.field("public-links.account").pick({ publicUrl: "https://share.example.com" } as never);
  form.field("public-links.account-token").input("eyJhIjoiYiJ9");
  const out = await form.save();
  assert.equal(out.status, "refused");
  assert.deepEqual(form.error(), { message: "That isn't a Cloudflare tunnel token.", partial: false, setting: "public-links.account-token" });
  assert.notEqual(readPublicLinks().route, "account");
  assert.equal(readAccountToken(), null);
});

test("Cloudflare Account through the form: the pasted token, then the route with its address", async () => {
  const form = await loaded();
  form.field("public-links.route").pick("account" as never);
  form.field("public-links.account").pick({ publicUrl: "https://share.example.com/" } as never);
  form.field("public-links.account-token").input(TOKEN);
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const file = readPublicLinks();
  assert.equal(file.route, "account");
  assert.deepEqual(file.account, { publicUrl: "https://share.example.com" });
  assert.ok(readAccountToken(), "the token is saved");
  assert.equal(form.field("public-links.account-token").value(), "", "never read back");
});

test("this host as the gateway through the form: the whole gateway, as stored", async () => {
  const form = await loaded();
  form.field("public-links.route").pick("self" as never);
  form.field("public-links.gateway").pick({ publicUrl: "https://links.example.com/", front: "caddy", sharePort: 4803, acceptFrom: "all", previewUrl: "https://*.Links.example.com" } as never);
  const out = await form.save();
  assert.equal(out.status, "saved", JSON.stringify(out));
  // Saved outright or waiting for its Verify (a candidate) while the Account route works: either way the route took it.
  const info = await (await t("/api/public-links")).json();
  const saved = info.candidate ? { publicUrl: info.candidate.publicUrl } : info.file.gateway;
  assert.equal(saved.publicUrl, "https://links.example.com");
});
