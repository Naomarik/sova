// The one loopback-host rule the page (is this Sova's app window here?) and the link route (is this
// Origin a page here?) both read, over a URL's hostname as WHATWG URL gives it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isLoopbackHost } from "./loopback-host";

test("a URL's host is loopback exactly when it is localhost, 127.0.0.0/8 or the IPv6 loopback", () => {
  for (const [url, want] of [
    ["http://localhost:4800/", true],
    ["http://LOCALHOST/", true],
    ["http://127.0.0.1:4800/", true],
    ["https://127.255.3.9/", true],
    ["http://127.1/", true],
    ["http://[::1]:4800/", true],
    ["http://[0:0:0:0:0:0:0:1]/", true],
    ["http://localhost.example.com/", false],
    ["http://sova.localhost/", false],
    ["http://128.0.0.1/", false],
    ["http://10.0.0.5/", false],
    ["http://[::2]/", false],
    ["http://[::ffff:127.0.0.1]/", false],
    ["http://example.com/", false],
  ] as const) assert.equal(isLoopbackHost(new URL(url).hostname), want, url);
});

test("a bare ::1 is no URL's hostname, so it isn't loopback", () => {
  // Both sides read `hostname`, which brackets an IPv6 address; a rule that took `::1` would match nothing real.
  assert.equal(new URL("http://[::1]/").hostname, "[::1]");
  assert.equal(isLoopbackHost("::1"), false);
});
