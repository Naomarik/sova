// Run: pnpm test -- server/extension-asker.test.ts
// Who is asking an extension's program (§app.extensions/asker), where a live request can't show it: the Overseer in
// office, a linked computer, an in-process card press, and an Overseer secret or card secret that isn't the real one.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Context } from "hono";

const { askerOf } = await import("./extension-asker");
const { OVERSEER_PROXY_HEADERS, CARD_PROXY_HEADERS } = await import("./extensions");
const { AUTH_COOKIE, sovaToken } = await import("./auth");
const { OVERSEER_CARD_HEADER, OVERSEER_SENDER_HEADER, senderSecret } = await import("./overseer-sender");
const { CARD_RUN_HEADER, CARD_SENDER_HEADER, cardRunHeaders, cardSenderHeaders } = await import("./extension-sender");
const { readOverseerState, writeOverseerState } = await import("./overseer-store");

const ctx = (headers: Record<string, string>, env: object = {}): Context => {
  const h = new Headers(headers);
  return { req: { url: "http://127.0.0.1:4999/ext/stub/api/rows", header: (n: string) => h.get(n) ?? undefined }, env } as unknown as Context;
};
const page = { cookie: `${AUTH_COOKIE}=${sovaToken()}` };
const socket = { incoming: {} };
const asks = (headers: Record<string, string>, env?: object) => askerOf(ctx(headers, env), "stub");

test("the Overseer is its chat; with none in office, a call with its secret is Sova's own", () => {
  const secret = { [OVERSEER_SENDER_HEADER]: senderSecret() };
  assert.equal(asks(secret), "sova");
  writeOverseerState({ ...(readOverseerState() ?? {}), current: "ov-1" } as never);
  assert.equal(asks(secret), "chat:ov-1");
  assert.equal(asks({ ...secret, ...page }, socket), "chat:ov-1", "the page's cookie beside it changes nothing");
  assert.equal(asks({ [OVERSEER_SENDER_HEADER]: "guess" }), "script", "a guess at the secret names no Overseer");
});

test("a linked computer is never the user here, whatever it sends", () => {
  assert.equal(asks(page, { ...socket, meshPeer: { nodeId: "nB", label: "B" } }), "script");
});

test("only a request that shows the page is you", () => {
  assert.equal(asks(page, socket), "you");
  assert.equal(asks({}, socket), "script", "no cookie");
  assert.equal(asks({ cookie: `${AUTH_COOKIE}=wrong` }, socket), "script");
  assert.equal(asks({}), "script", "an in-process call with no mark");
});

test("an in-process card press is its extension's act; a project's card, or a made-up mark, is a script", () => {
  assert.equal(asks({ ...cardRunHeaders(), ...cardSenderHeaders({ ext: "other" }) }), "ext:other");
  assert.equal(asks({ ...cardRunHeaders(), ...cardSenderHeaders({ sessionId: "card:x", title: "X" }) }), "script");
  assert.equal(asks(cardRunHeaders()), "script");
  assert.equal(asks({ [CARD_RUN_HEADER]: "guess", [CARD_SENDER_HEADER]: `guess:${encodeURIComponent('{"ext":"other"}')}` }), "script");
});

test("the names the proxy drops are the ones Sova's in-process calls carry", () => {
  assert.deepEqual([...OVERSEER_PROXY_HEADERS], [OVERSEER_SENDER_HEADER, OVERSEER_CARD_HEADER]);
  assert.deepEqual([...CARD_PROXY_HEADERS], [CARD_SENDER_HEADER, CARD_RUN_HEADER]);
});
