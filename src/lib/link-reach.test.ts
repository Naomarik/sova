// Where a link to this computer opens from the device the page is on (src/lib/link-reach.ts): the rule over its
// edges. Link hosts (localhost, 127.x, 0.0.0.0, [::1], [::]) x page places (here, the Tailscale name, its 100.x,
// a trusted LAN, a public address) x what the port is (a running copy reachable there or not, a stopped or
// refused one, main Sova, anything else), plus a peer's chat.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LinkNetwork, LinkNetworksView } from "../../shared/link-reach";
import { isLoopbackHost } from "../../shared/loopback-host";
import { COPY_STOPPED, isThisComputerHost, NOT_A_COPY, pageAt, reachWaitUrl, resolveLink, unreachableFromPage } from "./link-reach";

const net = (n: Partial<LinkNetwork> & Pick<LinkNetwork, "id" | "label" | "host">): LinkNetwork => ({
  kind: n.id === "tailscale" ? "tailscale" : "trusted",
  scheme: n.id === "tailscale" ? "https" : "http",
  aliases: [],
  carried: [],
  ...n,
});
const TS = net({ id: "tailscale", label: "Tailscale", host: "box.tail0.ts.net", aliases: ["100.64.0.5", "fd7a:115c:a1e0::5", "box"], carried: [5173] });
const TS_ADDR = net({ id: "tailscale0", label: "Tailscale · tailscale0", host: "100.64.0.5", tailscaleAddress: true });
const WG = net({ id: "wg0", label: "WireGuard · wg0", host: "10.8.0.2" });
const LAN = net({ id: "wlan0", label: "Wi-Fi · wlan0", host: "192.168.1.20", carried: [5173] });
const V6 = net({ id: "eth0", label: "Wired · eth0", host: "fd00::20" });

const REFUSED = "Derived from production: copies are never made reachable.";
type View = LinkNetworksView;
const VIEW: View = {
  sovaPort: 4800,
  here: null,
  networks: [TS, TS_ADDR, WG, LAN],
  copies: [
    { port: 5173, state: "running", name: "feat/x · web" },
    { port: 5174, state: "running" },
    { port: 5175, state: "stopped" },
    { port: 5176, state: "running", refused: REFUSED },
  ],
};

interface Page {
  hostname: string;
  origin: string;
}
const HERE: Page = { hostname: "localhost", origin: "http://localhost:4800" };
const ON_TS: Page = { hostname: "box.tail0.ts.net", origin: "https://box.tail0.ts.net" };
const ON_TS_ADDR: Page = { hostname: "100.64.0.5", origin: "http://100.64.0.5:4800" };
const ON_LAN: Page = { hostname: "192.168.1.20", origin: "http://192.168.1.20:4800" };
const PUBLIC: Page = { hostname: "sova.example.com", origin: "https://sova.example.com" };
const PLACES = [HERE, ON_TS, ON_TS_ADDR, ON_LAN, PUBLIC];

const resolve = (href: string, p: Page, view: View | null = VIEW, peer = false) => resolveLink(href, p, view, { peer });

test("this computer's link hosts, wider than the Origin check's loopback: 0.0.0.0 and [::] pass here, never there", () => {
  for (const [h, want] of [
    ["localhost", true],
    ["127.0.0.1", true],
    ["127.1.2.3", true],
    ["0.0.0.0", true],
    ["[::1]", true],
    ["[::]", true],
    ["::1", false],
    ["localhost.example.com", false],
    ["128.0.0.1", false],
    ["10.0.0.1", false],
    ["box.tail0.ts.net", false],
  ] as const) assert.equal(isThisComputerHost(h), want, h);
  assert.equal(isLoopbackHost("0.0.0.0"), false, "the Origin check stays narrow");
  assert.equal(isLoopbackHost("[::]"), false);
  // Every way a URL writes them is one of these.
  for (const raw of ["http://localhost:1/", "http://127.0.0.1:1/", "http://0.0.0.0:1/", "http://[::1]:1/", "http://[::]:1/", "http://[0:0:0:0:0:0:0:1]:1/", "http://LOCALHOST:1/"])
    assert.ok(isThisComputerHost(new URL(raw).hostname), raw);
});

test("the page's place: loopback is here; else the server's reading, else a network by name or alias (Tailscale first; case, trailing dot, brackets aside); else public", () => {
  assert.deepEqual(pageAt("localhost", { ...VIEW, here: "tailscale" }), { at: "here" }, "loopback wins over a stale reading");
  assert.deepEqual(pageAt("[::1]", VIEW), { at: "here" });
  const on = (h: string, here: string | null = null) => {
    const at = pageAt(h, { ...VIEW, networks: [...VIEW.networks, V6], here });
    return at.at === "network" ? at.network.id : at.at;
  };
  for (const h of ["box.tail0.ts.net", "BOX.tail0.ts.net.", "box", "100.64.0.5", "[fd7a:115c:a1e0::5]"]) assert.equal(on(h), "tailscale", `${h}: Tailscale, before a trusted 100.x range`);
  assert.equal(on("192.168.1.20"), "wlan0");
  assert.equal(on("[fd00::20]"), "eth0");
  assert.equal(on("some-name", "wg0"), "wg0", "the server's reading of the Host");
  assert.equal(on("sova.example.com"), "public");
  assert.equal(on("192.168.1.99"), "public", "an address that isn't this computer's");
});

test("nothing changes for a link that isn't to this computer, a peer's chat, or while the networks are unknown", () => {
  for (const href of ["https://example.com/x", "http://10.0.0.1:5173/", "mailto:a@b.c", "not a url", "ftp://localhost/x"])
    for (const p of PLACES) {
      const r = resolve(href, p);
      assert.deepEqual([r.kind, r.open, r.rows], ["outside", href, []], `${href} at ${p.hostname}`);
    }
  for (const p of PLACES) {
    const r = resolve("http://localhost:5173/a?b=1#c", p, VIEW, true);
    assert.deepEqual([r.kind, r.open, r.rows], ["peer", "http://localhost:5173/a?b=1#c", []], `peer at ${p.hostname}`);
    const u = resolve("http://localhost:5173/a", p, null);
    assert.deepEqual([u.open, u.rows], ["http://localhost:5173/a", []], `unknown at ${p.hostname}`);
  }
});

test("a link to main Sova opens in the Sova the page is in, from every place, path, query and hash kept", () => {
  for (const host of ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"])
    for (const p of PLACES) {
      const r = resolve(`http://${host}:4800/#/s/abc?x=1`, p);
      assert.deepEqual([r.kind, r.open, r.rows], ["sova", `${p.origin}/#/s/abc?x=1`, []], `${host} at ${p.hostname}`);
    }
});

const HOSTS = ["localhost", "127.0.0.1", "127.0.0.5", "0.0.0.0", "[::1]", "[::]"];

test("Open Link and a tap: at the computer and at a public address, as written; on a network, where it answers from there", () => {
  for (const host of HOSTS) {
    const link = (port: number) => `http://${host}:${port}/p/q?r=1#s`;
    for (const port of [5173, 5174, 5175, 5176, 3000]) {
      assert.equal(resolve(link(port), HERE).open, link(port), `here ${host}:${port}`);
      assert.equal(resolve(link(port), PUBLIC).open, link(port), `public ${host}:${port}`);
    }
    // A running copy reachable on the page's network: there, https only on the ts.net name.
    assert.equal(resolve(link(5173), ON_TS).open, "https://box.tail0.ts.net:5173/p/q?r=1#s", `ts ${host}`);
    assert.equal(resolve(link(5173), ON_TS_ADDR).open, "https://box.tail0.ts.net:5173/p/q?r=1#s", `100.x ${host}: through the secure name`);
    assert.equal(resolve(link(5173), ON_LAN).open, "http://192.168.1.20:5173/p/q?r=1#s", `lan ${host}`);
    // A copy not reachable there yet, a stopped one, one never made reachable: as written until a row makes it so.
    for (const p of [ON_TS, ON_TS_ADDR, ON_LAN]) for (const port of [5174, 5175, 5176]) assert.equal(resolve(link(port), p).open, link(port), `${p.hostname} ${host}:${port}`);
    // Anything else: the page's host stands in for this computer, the link's scheme kept.
    assert.equal(resolve(link(3000), ON_TS).open, "http://box.tail0.ts.net:3000/p/q?r=1#s", `other ts ${host}`);
    assert.equal(resolve(link(3000), ON_TS_ADDR).open, "http://100.64.0.5:3000/p/q?r=1#s", `other 100.x ${host}`);
    assert.equal(resolve(link(3000), ON_LAN).open, "http://192.168.1.20:3000/p/q?r=1#s", `other lan ${host}`);
  }
  assert.equal(resolve("https://localhost:3000/", ON_LAN).open, "https://192.168.1.20:3000/", "an https link stays https");
  assert.equal(resolve("http://localhost/x", ON_LAN).open, "http://192.168.1.20/x", "the default port stays implied");
  assert.equal(resolve("http://localhost:443/x", ON_TS).open, "http://box.tail0.ts.net:443/x", "443 is no default for http");
  const v6: Page = { hostname: "[fd00::20]", origin: "http://[fd00::20]:4800" };
  assert.equal(resolve("http://localhost:3000/x", v6, { ...VIEW, networks: [V6] }).open, "http://[fd00::20]:3000/x", "an IPv6 page host in brackets");
  assert.equal(resolve("http://localhost:5174/x", HERE, { ...VIEW, networks: [{ ...V6, carried: [5174] }] }).rows[0]!.href, "http://[fd00::20]:5174/x", "an IPv6 network host in brackets");
});

const rowsOf = (href: string, p: Page) => resolve(href, p).rows.map((r) => [r.network, r.href, r.reach, r.disabled ?? null]);

test("the Open on rows: one per network up, not the page's own where Open Link already opens there, no 100.x row for a copy, https only on ts.net", () => {
  // A running copy, from the computer: every network but Tailscale's 100.x.
  assert.deepEqual(rowsOf("http://localhost:5173/a#h", HERE), [
    ["tailscale", "https://box.tail0.ts.net:5173/a#h", false, null],
    ["wg0", "http://10.8.0.2:5173/a#h", true, null],
    ["wlan0", "http://192.168.1.20:5173/a#h", false, null],
  ]);
  assert.deepEqual(rowsOf("http://localhost:5173/a", ON_TS), [
    ["wg0", "http://10.8.0.2:5173/a", true, null],
    ["wlan0", "http://192.168.1.20:5173/a", false, null],
  ]);
  assert.deepEqual(rowsOf("http://localhost:5173/a", ON_TS_ADDR), rowsOf("http://localhost:5173/a", ON_TS), "the 100.x page is on Tailscale");
  // A copy not reachable yet on the page's own network keeps that row: from this device it is the one way to make it so.
  assert.deepEqual(rowsOf("http://localhost:5174/a", ON_LAN), [
    ["tailscale", "https://box.tail0.ts.net:5174/a", true, null],
    ["wg0", "http://10.8.0.2:5174/a", true, null],
    ["wlan0", "http://192.168.1.20:5174/a", true, null],
  ]);
  for (const p of [ON_TS, ON_TS_ADDR])
    assert.deepEqual(rowsOf("http://localhost:5174/a?q=1#h", p), [
      ["tailscale", "https://box.tail0.ts.net:5174/a?q=1#h", true, null],
      ["wg0", "http://10.8.0.2:5174/a?q=1#h", true, null],
      ["wlan0", "http://192.168.1.20:5174/a?q=1#h", true, null],
    ], `${p.hostname}: Open on Tailscale is offered while Tailscale doesn't carry it`);
  // A phone on Tailscale with Tailscale the only network: one row, the way to carry it.
  const tsOnly = { ...VIEW, networks: [{ ...TS, carried: [] }] };
  const only = resolve("http://localhost:5173/app", ON_TS, tsOnly);
  assert.equal(only.open, "http://localhost:5173/app", "until then, as written");
  assert.deepEqual(only.rows.map((r) => [r.label, r.href, r.reach]), [["Open on Tailscale", "https://box.tail0.ts.net:5173/app", true]]);
  // A stopped copy keeps its own network's row too, saying why.
  assert.deepEqual(rowsOf("http://localhost:5175/", ON_LAN).map((r) => [r[0], r[3]]), [["tailscale", COPY_STOPPED], ["wg0", COPY_STOPPED], ["wlan0", COPY_STOPPED]]);
  // A public page swaps nothing but still offers every network.
  assert.deepEqual(rowsOf("http://localhost:5174/", PUBLIC).map((r) => r[0]), ["tailscale", "wg0", "wlan0"]);
  // A peer's chat offers none.
  assert.deepEqual(resolve("http://localhost:5174/", HERE, VIEW, true).rows, []);
  // Anything else: every network, the 100.x one too, host swapped, scheme kept, with why it may not open.
  const other = resolve("http://localhost:3000/a", HERE).rows;
  assert.deepEqual(other.map((r) => [r.network, r.href, r.reach]), [
    ["tailscale", "http://box.tail0.ts.net:3000/a", false],
    ["tailscale0", "http://100.64.0.5:3000/a", false],
    ["wg0", "http://10.8.0.2:3000/a", false],
    ["wlan0", "http://192.168.1.20:3000/a", false],
  ]);
  assert.ok(other.every((r) => r.description === NOT_A_COPY && !r.disabled));
  assert.deepEqual(rowsOf("http://localhost:3000/a", ON_TS_ADDR).map((r) => r[0]), ["wg0", "wlan0"], "the page's own network, by name or address, isn't repeated");
  // Labels are the Access page's; a copy's row names it.
  const copy = resolve("http://localhost:5173/", HERE).rows;
  assert.deepEqual(copy.map((r) => r.label), ["Open on Tailscale", "Open on WireGuard · wg0", "Open on Wi-Fi · wlan0"]);
  assert.equal(copy[0]!.description, "feat/x · web");
});

test("a row that can't carry says why: a stopped or refused copy everywhere, a network that refuses only where it isn't reachable yet", () => {
  assert.ok(resolve("http://localhost:5175/", HERE).rows.every((r) => r.disabled === COPY_STOPPED));
  assert.ok(resolve("http://localhost:5176/", HERE).rows.every((r) => r.disabled === REFUSED));
  const off = { ...VIEW, networks: [{ ...TS, refused: "Tailscale is off." }, LAN] };
  assert.deepEqual(resolve("http://localhost:5174/", HERE, off).rows.map((r) => r.disabled ?? null), ["Tailscale is off.", null]);
  assert.deepEqual(resolve("http://localhost:5173/", HERE, off).rows.map((r) => r.disabled ?? null), [null, null], "already reachable: it opens");
});

test("the holding page carries the row's network, the port, and the rest of the link (path, query, hash) in its query", () => {
  const row = resolve("http://localhost:5174/a/b?c=1&d=2#/route?x", HERE).rows[1]!;
  const u = new URL(reachWaitUrl("https://box.tail0.ts.net", row, 5174));
  assert.equal(u.origin + u.pathname, "https://box.tail0.ts.net/api/links/reach/wait");
  assert.equal(u.hash, "", "the hash rides in the query, not on the holding page");
  assert.deepEqual([u.searchParams.get("network"), u.searchParams.get("port"), u.searchParams.get("to")], ["wg0", "5174", "/a/b?c=1&d=2#/route?x"]);
});

test("Sova's own Open opens nothing from a device where the working address still names this computer", () => {
  for (const p of PLACES)
    for (const port of [5173, 5174, 5175, 3000]) {
      const open = resolve(`http://localhost:${port}/app`, p).open;
      // At the computer everything opens; elsewhere only what moved off this computer's names.
      assert.equal(unreachableFromPage(open, p.hostname), p !== HERE && isThisComputerHost(new URL(open).hostname), `${p.hostname} :${port} -> ${open}`);
    }
  assert.equal(unreachableFromPage("http://localhost:5173/", ON_TS.hostname), true);
  assert.equal(unreachableFromPage("https://box.tail0.ts.net:5173/", ON_TS.hostname), false);
  assert.equal(unreachableFromPage("http://localhost:5174/", PUBLIC.hostname), true, "a public page reaches no copy as written");
  assert.equal(unreachableFromPage("http://0.0.0.0:5174/", ON_LAN.hostname), true);
  assert.equal(unreachableFromPage("http://localhost:5174/", "127.0.0.1"), false);
  assert.equal(unreachableFromPage("not a url", ON_TS.hostname), false);
  // Before the networks are read, a phone can't open a copy as written either.
  assert.equal(unreachableFromPage(resolve("http://localhost:5173/", ON_TS, null).open, ON_TS.hostname), true);
});
