// Tailscale's serve config as Sova edits it for a copy's port: it adds exactly
// `serve --https=<port> http://127.0.0.1:<port>`, never touches an entry it would not have made, and keeps
// everything else in the config as read. A stand-in writer stands for tailscaled: no LocalAPI, no CLI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addServeEntry, entryState, parseServeSelf, removeServeEntry, ServeWriteError, serveRefusalWords, withEntry, withoutEntry, type ServeConfig, type ServeWriter } from "./serve";

const NAME = "box.tail1234.ts.net";
const OTHER = { TCP: { "443": { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:4800" } } } }, AllowFunnel: {}, Extra: { kept: 1 } } satisfies ServeConfig;

/** What else may sit at the port: each makes it foreign, so Sova neither adds over it nor removes it. */
const FOREIGN: Array<[string, ServeConfig]> = [
  ["another target", { TCP: { "5173": { HTTPS: true } }, Web: { [`${NAME}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } } } }],
  ["a second handler", { TCP: { "5173": { HTTPS: true } }, Web: { [`${NAME}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" }, "/api": { Proxy: "http://127.0.0.1:1" } } } } }],
  ["a plain TCP forward", { TCP: { "5173": { TCPForward: "127.0.0.1:5173" } } }],
  ["plain http", { TCP: { "5173": { HTTP: true } }, Web: { [`${NAME}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } } } }],
  ["a Funnel", { TCP: { "5173": { HTTPS: true } }, Web: { [`${NAME}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } } }, AllowFunnel: { [`${NAME}:5173`]: true } }],
  ["a web entry with no TCP", { Web: { [`${NAME}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } } } }],
];

test("Sova's entry round-trips: added it is Sova's own, removed the config is as it was; anything else at the port is foreign and stays", () => {
  for (const base of [{}, OTHER] as ServeConfig[]) {
    assert.equal(entryState(base, NAME, 5173), "absent");
    const added = withEntry(base, NAME, 5173);
    assert.equal(entryState(added, NAME, 5173), "same");
    assert.deepEqual(added.TCP!["5173"], { HTTPS: true });
    assert.deepEqual(added.Web![`${NAME}:5173`], { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } });
    assert.deepEqual(withoutEntry(added, NAME, 5173), base, "removed: the rest of the config exactly as read");
  }
  for (const [why, cfg] of FOREIGN) {
    const all = { ...OTHER, ...cfg, TCP: { ...OTHER.TCP, ...cfg.TCP }, Web: { ...OTHER.Web, ...cfg.Web } };
    assert.equal(entryState(all, NAME, 5173), "foreign", why);
    assert.equal(withoutEntry(all, NAME, 5173), null, `${why}: never removed`);
  }
});

/** A stand-in tailscaled: a config with an ETag that moves on each write, and a write that can be refused. */
function fakeTailscaled(config: ServeConfig, opts: { changeOnce?: ServeConfig; refuse?: ServeWriteError } = {}) {
  let etag = 1;
  let pending = opts.changeOnce;
  const writes: ServeConfig[] = [];
  const w: ServeWriter = {
    self: async () => ({ running: true, name: NAME, https: true, addresses: [] }),
    read: async () => ({ config: structuredClone(config), etag: `"${etag}"` }),
    write: async (next, at) => {
      if (opts.refuse) throw opts.refuse;
      // Someone else's edit lands between Sova's read and write: the If-Match fails, as tailscaled's does.
      if (pending) {
        config = pending;
        pending = undefined;
        etag++;
      }
      if (at !== `"${etag}"`) throw new ServeWriteError("etag mismatch", 412);
      config = structuredClone(next);
      writes.push(config);
      etag++;
    },
  };
  return { w, writes, now: () => config };
}

test("adding: written once when absent, nothing when already there, refused when the port is taken; an edit made meanwhile is kept", async () => {
  const empty = fakeTailscaled({});
  assert.deepEqual(await addServeEntry(empty.w, NAME, 5173), { added: true });
  assert.deepEqual(await addServeEntry(empty.w, NAME, 5173), { added: false });
  assert.equal(empty.writes.length, 1);

  for (const [why, cfg] of FOREIGN) {
    const t = fakeTailscaled(cfg);
    assert.deepEqual(await addServeEntry(t.w, NAME, 5173), { taken: true }, why);
    assert.equal(t.writes.length, 0, why);
  }

  const raced = fakeTailscaled({}, { changeOnce: OTHER });
  assert.deepEqual(await addServeEntry(raced.w, NAME, 5173), { added: true });
  assert.equal(entryState(raced.now(), NAME, 5173), "same");
  assert.deepEqual(raced.now().TCP!["443"], OTHER.TCP["443"], "the other edit survives the retry");
});

test("removing: only Sova's entry exactly as made; an entry changed by hand stays", async () => {
  const t = fakeTailscaled(withEntry(OTHER, NAME, 5173));
  assert.equal(await removeServeEntry(t.w, NAME, 5173), true);
  assert.deepEqual(t.now(), OTHER);
  assert.equal(await removeServeEntry(t.w, NAME, 5173), false, "gone already");
  for (const [why, cfg] of FOREIGN) {
    const f = fakeTailscaled(cfg);
    assert.equal(await removeServeEntry(f.w, NAME, 5173), false, why);
    assert.equal(f.writes.length, 0, why);
  }
});

test("tailscaled's status: name, running, HTTPS only when the certificate domains hold the name", () => {
  const s = parseServeSelf({ BackendState: "Running", Self: { DNSName: "Box.tail1234.ts.net.", TailscaleIPs: ["100.101.1.2", "fd7a:115c:a1e0::1"] }, CertDomains: ["box.tail1234.ts.net"] });
  assert.deepEqual(s, { running: true, name: NAME, https: true, addresses: ["100.101.1.2", "fd7a:115c:a1e0::1"] });
  assert.equal(parseServeSelf({ BackendState: "Running", Self: { DNSName: `${NAME}.` } }).https, false);
  assert.equal(parseServeSelf({ BackendState: "Stopped", Self: { DNSName: `${NAME}.` } }).running, false);
  assert.deepEqual(parseServeSelf(null), { running: false, name: "", https: false, addresses: [] });
});

test("a refused write says what to allow", () => {
  assert.match(serveRefusalWords(new ServeWriteError("Access denied: serve config denied", 403)), /tailscale set --operator=\$USER/);
  assert.match(serveRefusalWords(new ServeWriteError("boom", 500)), /^Tailscale refused to serve it: boom/);
});
