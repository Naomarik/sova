// The public-address guard: which addresses are public, which links may be tried, and the lookup that
// refuses a connection to any name with a non-public address (no socket: a stand-in resolver).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BlockedAddressError, checkLink, guardedLookup, isNonPublicAddress, type LookupAddress } from "./guard";

test("non-public addresses, IPv4 and IPv6 and IPv4 inside IPv6, are refused; public ones pass", () => {
  const blocked = [
    "0.0.0.0", "10.1.2.3", "127.0.0.1", "127.9.9.9", "100.64.0.1", "100.127.255.255", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.168.1.1", "192.0.0.8", "192.0.2.1", "198.18.0.1", "198.19.255.1", "198.51.100.7", "203.0.113.9", "224.0.0.1", "239.1.1.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "fec0::1", "ff02::1", "2001:db8::1",
    "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::127.0.0.1", "64:ff9b::a00:1", "2002:c0a8:0101::1", "[::1]",
    "not-an-ip", "1.2.3", "300.1.1.1",
  ];
  const open = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1", "192.169.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:0808:0808::1"];
  for (const a of blocked) assert.equal(isNonPublicAddress(a), true, a);
  for (const a of open) assert.equal(isNonPublicAddress(a), false, a);
});

test("only http(s) links to public hosts, without credentials, may be tried", () => {
  for (const ok of ["https://example.com/a?b=1", "http://93.184.216.34/", "https://[2606:4700:4700::1111]/"]) assert.equal(checkLink(ok).href.length > 0, true, ok);
  const refused = [
    "file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)", "data:text/html,hi", "not a link",
    "http://localhost:8080/", "http://app.localhost/", "http://printer.local/", "http://metadata.google.internal/", "http://intranet/",
    "http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "http://0x7f000001/", "http://2130706433/",
    "https://user:pw@example.com/",
  ];
  for (const bad of refused) assert.throws(() => checkLink(bad), BlockedAddressError, bad);
  // A test's own loopback fixture, and only it, can be let through.
  assert.equal(checkLink("http://127.0.0.1:9/", (a) => a === "127.0.0.1").port, "9");
});

const lookupOf = (answers: Record<string, string[]>, allow?: (a: string) => boolean) =>
  guardedLookup(async (host) => (answers[host] ?? []).map((address): LookupAddress => ({ address, family: address.includes(":") ? 6 : 4 })), allow);

const ask = (lookup: ReturnType<typeof lookupOf>, host: string, all: boolean) =>
  new Promise<{ err: Error | null; address: unknown }>((resolve) => lookup(host, { all }, (err, address) => resolve({ err, address })));

test("the connection's lookup refuses a name if any of its addresses is non-public, and dials only checked addresses", async () => {
  const lookup = lookupOf({ "good.example": ["93.184.216.34", "2606:4700::1"], "rebind.example": ["93.184.216.34", "10.0.0.5"], "inside.example": ["192.168.0.10"], "none.example": [] });
  const good = await ask(lookup, "good.example", true);
  assert.equal(good.err, null);
  assert.deepEqual((good.address as LookupAddress[]).map((a) => a.address), ["93.184.216.34", "2606:4700::1"]);
  assert.equal((await ask(lookup, "good.example", false)).address, "93.184.216.34");
  for (const host of ["rebind.example", "inside.example", "none.example"]) {
    const r = await ask(lookup, host, true);
    assert.ok(r.err instanceof Error, host);
    assert.match(r.err!.message, /not a public internet address|has no address/, host);
  }
  // A name that doesn't resolve fails with its code kept.
  const unknown = await ask(guardedLookup(async () => Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND gone.example"), { code: "ENOTFOUND" }))), "gone.example", true);
  assert.equal((unknown.err as NodeJS.ErrnoException).code, "ENOTFOUND");
  // An IP literal is judged as itself, with no resolving.
  assert.ok((await ask(lookup, "10.0.0.1", false)).err instanceof BlockedAddressError);
});
