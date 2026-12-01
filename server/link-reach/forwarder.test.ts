// A trusted network's forwarder's header rules, in process: the copy never sees Sova's own cookies, a redirect
// target stays on the forwarder's origin, and the copy's localhost answers point at that origin.
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyCookies, deviceResponseHeaders, safeTo } from "./forwarder";

test("the copy's cookies: Sova's sign-in and every forwarder's own are taken out, the copy's own kept", () => {
  const main = "sova_token_abcd1234";
  assert.equal(copyCookies(`${main}=t; sova_reach_5173=s; sova_reach_80=x; app=1; sova_token_other=k`, main), "app=1; sova_token_other=k");
  assert.equal(copyCookies(`${main}=t; sova_reach_5173=s`, main), undefined);
  assert.equal(copyCookies(undefined, main), undefined);
});

test("a `to` stays on this origin", () => {
  for (const [to, want] of [
    ["/a/b?x=1#h", "/a/b?x=1#h"],
    ["/", "/"],
    ["//evil.example/x", "/"],
    ["/\\evil.example", "/"],
    ["https://evil.example/", "/"],
    ["", "/"],
    [null, "/"],
  ] as const)
    assert.equal(safeTo(to), want, String(to));
});

test("the copy's answer: localhost turned into the forwarder's origin, cookies kept on its host, hop-by-hop dropped", () => {
  const origin = "http://10.8.0.2:5173";
  const out = deviceResponseHeaders(
    [
      "Location", "http://localhost:5173/login?x=1",
      "Access-Control-Allow-Origin", "http://127.0.0.1:5173",
      "Content-Location", "http://[::1]:5173/",
      "Set-Cookie", "sid=1; Domain=localhost; Path=/; HttpOnly",
      "Set-Cookie", "sova_reach_5173=forged; Path=/",
      "Connection", "keep-alive",
      "Transfer-Encoding", "chunked",
      "X-Sova-Server", "sova",
      "Link", "<http://localhost:5174/x>",
    ],
    5173,
    origin,
  );
  assert.deepEqual(out, [
    "Location", `${origin}/login?x=1`,
    "Access-Control-Allow-Origin", origin,
    "Content-Location", `${origin}/`,
    "Set-Cookie", "sid=1; Path=/; HttpOnly",
    "X-Sova-Server", "sova",
    "Link", "<http://localhost:5174/x>",
  ]);
  assert.deepEqual(deviceResponseHeaders(["Location", "http://localhost:51730/"], 5173, origin), ["Location", "http://localhost:51730/"], "another port is another app");
});
