import assert from "node:assert/strict";
import { test } from "node:test";
import {
  closureOf,
  DEFINITION_KEYS,
  DefinitionError,
  ERROR_CODES,
  exitOf,
  httpStatusOf,
  ISOLATION_METHODS,
  isVerbResult,
  ordered,
  parseDefinition,
  portsFor,
  render,
  serviceOrder,
  type VerbResult,
} from "./project-contract";

const parse = (o: unknown) => parseDefinition(JSON.stringify(o));
/** The JSON path a bad definition is refused at. */
const refusedAt = (o: unknown): string => {
  try {
    parse(o);
  } catch (err) {
    assert.ok(err instanceof DefinitionError, String(err));
    return err.path;
  }
  assert.fail("expected the definition to be refused");
};

test("a static site is one service with one port", () => {
  const def = parse({ version: 1, services: { site: { static: ".", ports: { http: { base: 8731 } } } } });
  assert.equal(def.services.length, 1);
  assert.equal(def.services[0]!.static, ".");
  assert.equal(def.services[0]!.reload, "none");
  assert.deepEqual(portsFor(def, 0), { site: { http: 8731 } });
  assert.deepEqual(portsFor(def, 3), { site: { http: 8734 } });
  assert.deepEqual(def.slots, { cap: 4 });
});

test("a full definition parses with defaults filled in", () => {
  const def = parse({
    version: 1,
    slots: { cap: 2 },
    host: ["DATOMIC_HOME"],
    setup: [{ id: "deps", run: ["pnpm", "install"], inputs: ["pnpm-lock.yaml"] }],
    data: { agent: { kind: "dir", path: ".agent" }, seed: { kind: "dir", from: "${main}/seed" }, db: { kind: "hook", provision: ["./p"], deprovision: ["./d"] } },
    services: {
      redis: { cmd: ["redis-server", "--port", "${ports.redis.main}"], scope: "shared", ports: { main: { fixed: 6390 } } },
      server: {
        cmd: ["node", "server.js"],
        env: { PORT: "${ports.server.http}", AGENT: "${data.agent}", COST: "$$5" },
        ports: { http: { base: 4810, stride: 10 } },
        requires: ["redis"],
        ready: { http: "http", path: "/api/health", timeout: 90 },
        reload: { signal: "HUP" },
        build: { run: ["make"], inputs: ["Makefile"] },
      },
      db: { cmd: ["docker", "run", "--rm", "--name", "sova-${instance}-db", "-p", "${ports.db.pg}:5432", "postgres"], container: { name: "sova-${instance}-db" }, ports: { pg: { base: 5500 } } },
    },
    hooks: { probe: { run: ["./probe"] } },
    share: { allow: false },
  });
  assert.deepEqual(def.share, { endpoints: [], allow: false });
  assert.equal(def.deploy, undefined);
  assert.deepEqual(def.slots, { cap: 2 });
  assert.equal(def.setup[0]!.timeout, 120);
  const server = def.services.find((s) => s.name === "server")!;
  assert.deepEqual(server.ready, { http: "http", path: "/api/health", timeout: 90 });
  assert.equal(server.scope, "checkout");
  assert.equal(def.services.find((s) => s.name === "db")!.container!.engine, "docker");
  assert.deepEqual(portsFor(def, 2).server, { http: 4830 });
  assert.deepEqual(portsFor(def, 2).redis, { main: 6390 });
  assert.deepEqual(def.data.map((d) => d.name), ["agent", "seed", "db"]);
  assert.deepEqual(serviceOrder(def).map((s) => s.name), ["redis", "server", "db"]);
  assert.deepEqual(closureOf(def, ["server"]).map((s) => s.name), ["redis", "server"]);
});

test("refusals name the JSON path of the first problem", () => {
  const svc = { static: ".", ports: { http: { base: 8000 } } };
  assert.equal(refusedAt({ version: 1, services: { site: svc }, extra: 1 }), "$.extra");
  assert.equal(refusedAt({ version: 2, services: { site: svc } }), "$.version");
  assert.equal(refusedAt({ version: 1, services: [] }), "$.services");
  assert.equal(refusedAt({ version: 1, services: { Site: svc } }), "$.services.Site");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: "npm start" } } }), "$.services.web.cmd");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["npm", ""] } } }), "$.services.web.cmd[1]");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x"], static: "." } } }), "$.services.web");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x"], env: { SOVA_SLOT: "1" } } } }), "$.services.web.env.SOVA_SLOT");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x"], env: { SOVA_PORT_WEB_HTTP: "1" } } } }), "$.services.web.env.SOVA_PORT_WEB_HTTP");
  // Sova's own configuration (Sova as a project) is an app's env like any other.
  assert.doesNotThrow(() => parse({ version: 1, services: { web: { cmd: ["x"], env: { SOVA_PRICES_FETCH: "off" } } } }));
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x", "${nope}"] } } }), "$.services.web.cmd[1]");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x", "$HOME"] } } }), "$.services.web.cmd[1]");
  assert.equal(refusedAt({ version: 1, services: { web: { cmd: ["x"], cwd: "../up" } } }), "$.services.web.cwd");
  assert.equal(refusedAt({ version: 1, services: { site: { static: ".git", ports: { http: { base: 8000 } } } } }), "$.services.site.static");
  assert.equal(refusedAt({ version: 1, services: { site: { ...svc, env: { A: "b" } } } }), "$.services.site.env");
  assert.equal(refusedAt({ version: 1, services: { a: { cmd: ["x"], requires: ["b"] }, b: { cmd: ["y"], requires: ["a"] } } }), "$.services.a.requires");
  assert.equal(refusedAt({ version: 1, services: { a: { cmd: ["x"], requires: ["zzz"] } } }), "$.services.a.requires");
  assert.equal(refusedAt({ version: 1, services: { r: { cmd: ["x"], scope: "shared", ports: { p: { base: 7000 } } } } }), "$.services.r.ports.p");
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"], ports: { p: { base: 65530 } } } } }), "$.services.w.ports.p");
  // The same port in one slot, and ranges that meet across slots (a's slot 1 is b's slot 0).
  assert.equal(refusedAt({ version: 1, services: { a: { cmd: ["x"], ports: { p: { fixed: 9000 } } }, b: { cmd: ["y"], ports: { p: { base: 9000 } } } } }), "$.services.b.ports.p");
  assert.equal(refusedAt({ version: 1, services: { a: { cmd: ["x"], ports: { p: { base: 9000 } } }, b: { cmd: ["y"], ports: { p: { base: 9001 } } } } }), "$.services.a.ports.p");
  assert.doesNotThrow(() => parse({ version: 1, services: { a: { cmd: ["x"], ports: { p: { base: 9000, stride: 10 } } }, b: { cmd: ["y"], ports: { p: { base: 9001, stride: 10 } } } } }));
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"], ports: { p: { base: 9000 } }, ready: { tcp: "q" } } } }), "$.services.w.ready.tcp");
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"], reload: { signal: "KILL" } } } }), "$.services.w.reload.signal");
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"] } }, data: { d: { kind: "redis" } } }), "$.data.d.kind");
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"] } }, setup: [{ id: "a", run: ["x"] }, { id: "a", run: ["y"] }] }), "$.setup");
  assert.equal(refusedAt({ version: 1, services: { w: { cmd: ["x"] } }, hooks: { teardown: { run: ["x"] } } }), "$.hooks.teardown");
  assert.throws(() => parseDefinition("{not json"), (e) => e instanceof DefinitionError && e.path === "$");
});

/** Motorsaif's shape: web's nrepl (7850, stride 20) meets cljs's test-http (8020, stride 11) only in slots 14 and 10. */
const MOTORSAIF_SHAPE = {
  version: 1,
  services: {
    db: { cmd: ["x"], ports: { port: { base: 4334, stride: 20 }, h2: { base: 4335, stride: 20 } } },
    redis: { cmd: ["x"], ports: { port: { base: 6375, stride: 20 } } },
    cljs: { cmd: ["x"], ports: { nrepl: { base: 9100, stride: 20 }, http: { base: 9830, stride: 20 }, "test-http": { base: 8020, stride: 11 } } },
    web: { cmd: ["x"], ports: { http: { base: 4100, stride: 20 }, nrepl: { base: 7850, stride: 20 } } },
    "test-repl": { cmd: ["x"], ports: { nrepl: { base: 7852, stride: 20 } } },
  },
};

test("ports are checked over slots 0 to cap + 2 only: a meeting further up never makes a file invalid", () => {
  // Valid before the copies' fixed range existed, valid now: the meetings are past cap + 2.
  assert.doesNotThrow(() => parse(MOTORSAIF_SHAPE), "Motorsaif's definition (slot 14 meets slot 10)");
  assert.doesNotThrow(() => parse({ version: 1, slots: { cap: 4 }, services: { web: { cmd: ["x"], ports: { http: { base: 3000 } } }, api: { cmd: ["y"], ports: { http: { base: 3010 } } } } }), "3000/3010 meet in slot 10, past cap + 2 of 4");
  assert.doesNotThrow(() => parse({ version: 1, slots: { cap: 2 }, services: { w: { cmd: ["x"], ports: { p: { base: 65_520 } } } } }), "slot 18 would pass 65535, but cap + 2 is 4");
  // Within cap + 2 the old rule holds.
  assert.throws(
    () => parse({ version: 1, slots: { cap: 4 }, services: { web: { cmd: ["x"], ports: { http: { base: 3040 } } }, api: { cmd: ["y"], ports: { http: { base: 3044 } } } } }),
    (e) => e instanceof DefinitionError && e.path === "$.services.web.ports.http" && /slot 4 gives it port 3044, which api\.http has in slot 0/.test(e.message),
  );
  assert.throws(
    () => parse({ version: 1, slots: { cap: 2 }, services: { w: { cmd: ["x"], ports: { p: { base: 65_532 } } } } }),
    (e) => e instanceof DefinitionError && /slot 4 would need port 65536/.test(e.message),
  );
});

test("templates render every known variable and $$ as a literal $", () => {
  assert.equal(render("${ports.web.http}/x $$HOME", { "ports.web.http": "4010" }), "4010/x $HOME");
  assert.throws(() => render("${slot}", {}), /no value/);
});

test("every error code has one exit class and one status", () => {
  const want: Record<number, string[]> = {
    1: ["not-ready", "start-failed", "hook-failed", "tests-failed", "deploy-failed", "verify-failed"],
    2: ["not-conformant", "cap-reached", "slots-blocked", "port-held", "dirty-worktree", "unsupported", "refused-slot0", "share-denied", "forbidden", "needs-confirm", "deploy-refused", "release-refused", "refused-archived", "needs-override"],
    3: ["invalid-request", "invalid-definition", "not-found"],
    4: ["busy"],
  };
  const seen = Object.values(want).flat();
  assert.deepEqual([...seen].sort(), [...ERROR_CODES].sort(), "the classes cover the closed list exactly");
  for (const [cls, codes] of Object.entries(want))
    for (const code of codes) {
      assert.equal(exitOf({ error: { code } as never }), Number(cls), code);
      const status = httpStatusOf({ error: { code } as never });
      assert.equal(status, code === "not-found" ? 404 : { 1: 502, 2: 409, 3: 400, 4: 423 }[Number(cls)], code);
    }
  assert.equal(exitOf({}), 0);
  assert.equal(httpStatusOf({}), 200);
});

test("ordered results keep one key order and isVerbResult checks it", () => {
  const base: VerbResult = {
    at: "t",
    defHash: null,
    links: [],
    data: [],
    services: [],
    steps: [],
    state: "absent",
    changed: false,
    ok: true,
    branch: null,
    checkout: null,
    generation: null,
    slot: null,
    instance: null,
    project: null,
    verb: "status",
    v: 1,
  };
  const r = ordered(base);
  assert.deepEqual(Object.keys(r).slice(0, 3), ["v", "verb", "project"]);
  assert.deepEqual(Object.keys(r).slice(-2), ["defHash", "at"]);
  assert.ok(isVerbResult(r));
  assert.ok(!isVerbResult(base as unknown), "the unordered object is not the shape");
  const failed = ordered({ ...base, ok: false, error: { code: "busy", message: "x" }, checks: [] });
  assert.deepEqual(Object.keys(failed).slice(-4), ["checks", "error", "defHash", "at"]);
  assert.ok(isVerbResult(failed));
  assert.ok(!isVerbResult({ ...failed, ok: true }), "an error with ok true is not the shape");
  assert.ok(!isVerbResult(ordered({ ...base, error: { code: "nope" as never, message: "x" }, ok: false })), "codes are a closed list");
});

test("test, start and about: parsed strictly, selectors can never read as flags", () => {
  const svc = { cmd: ["node", "s.js"], ports: { nrepl: { base: 7852, stride: 10 } } };
  const def = parse({
    version: 1,
    services: { app: { cmd: ["node", "a.js"] }, repl: { ...svc, start: "on-demand", about: "Test nREPL: clj-nrepl-eval -p ${ports.repl.nrepl}" } },
    test: { run: [".sova/bin/test", "${ports.repl.nrepl}"], requires: ["repl"], smoke: ["motorsaif.core-test", "src/a.test.ts", "ns/*:fast"] },
  });
  assert.equal(def.services.find((s) => s.name === "app")!.start, "up", "start defaults to up");
  assert.equal(def.services.find((s) => s.name === "repl")!.start, "on-demand");
  assert.deepEqual(def.test, { run: [".sova/bin/test", "${ports.repl.nrepl}"], requires: ["repl"], timeout: 600, smoke: ["motorsaif.core-test", "src/a.test.ts", "ns/*:fast"] });
  assert.equal(parse({ version: 1, services: { app: svc }, test: { run: ["t"], smoke: ["a"], timeout: 1800 } }).test!.timeout, 1800);
  assert.equal(parse({ version: 1, services: { app: svc } }).test, undefined);
  const base = { version: 1, services: { app: svc } };
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: ["a"], timeout: 1801 } }), "$.test.timeout");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: [] } }), "$.test.smoke");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: ["-x"] } }), "$.test.smoke", "a flag is no selector");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: ["a b"] } }), "$.test.smoke");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: Array.from({ length: 51 }, (_, i) => `t${i}`) } }), "$.test.smoke");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: ["a"], requires: ["nope"] } }), "$.test.requires");
  assert.equal(refusedAt({ ...base, test: { run: "make test", smoke: ["a"] } }), "$.test.run", "never a shell string");
  assert.equal(refusedAt({ ...base, test: { run: ["t", "${ports.nope.x}"], smoke: ["a"] } }), "$.test.run[1]");
  assert.equal(refusedAt({ ...base, test: { run: ["t"], smoke: ["a"], extra: 1 } }), "$.test.extra");
  assert.equal(refusedAt({ version: 1, services: { app: { ...svc, start: "later" } } }), "$.services.app.start");
  assert.equal(refusedAt({ version: 1, services: { app: { ...svc, scope: "shared", ports: { p: { fixed: 7000 } }, start: "on-demand" } } }), "$.services.app.start");
  assert.equal(refusedAt({ version: 1, host: ["TOKEN"], services: { app: { ...svc, about: "token ${host.TOKEN}" } } }), "$.services.app.about", "the note is shown to sessions");
  assert.equal(refusedAt({ version: 1, services: { app: { ...svc, about: "x".repeat(201) } } }), "$.services.app.about");
  assert.equal(refusedAt({ version: 1, services: { app: { ...svc, about: "port ${ports.app.nope}" } } }), "$.services.app.about");
});

test("a tests block goes between conform and error", () => {
  const tests = { select: ["a"], pass: false, passed: 1, failed: 1, errors: 0, skipped: 0, failures: [{ name: "a" }], exit: 1, timedOut: false, ms: 5, peakBytes: null };
  const r = ordered({ v: 1, verb: "test", project: null, instance: null, slot: null, generation: null, checkout: null, branch: null, ok: false, changed: false, state: "running", steps: [], services: [], data: [], links: [], error: { code: "tests-failed", message: "1 of 2 failed" }, tests, lines: [], defHash: null, at: "t" });
  assert.deepEqual(Object.keys(r).slice(-5), ["lines", "tests", "error", "defHash", "at"]);
  assert.ok(isVerbResult(r));
  const { tests: _t, error, defHash, at, ...head } = r;
  const swapped = { ...head, error, tests, defHash, at };
  assert.deepEqual(Object.keys(swapped).slice(-4), ["error", "tests", "defHash", "at"]);
  assert.ok(!isVerbResult(swapped), "tests after error is not the shape");
});

test("sources and isolation: parsed strictly, kept as written, and the key lists name every accepted key", () => {
  const def = parse({
    version: 1,
    sources: ["bb.edn", ".mise.toml", "infra/compose.yml"],
    services: { web: { cmd: ["bb", "clj"], ports: { http: { base: 4000, stride: 10 } }, isolation: { method: "ports", why: "Its own port per slot; its data is cloned from main." } } },
  });
  assert.deepEqual(def.sources, ["bb.edn", ".mise.toml", "infra/compose.yml"], "dot-files allowed");
  assert.deepEqual(def.services[0]!.isolation, { method: "ports", why: "Its own port per slot; its data is cloned from main." });
  assert.equal(parse({ version: 1, services: { a: { cmd: ["x"] } } }).sources, undefined);
  const svc = { cmd: ["x"] };
  assert.equal(refusedAt({ version: 1, sources: ["../up"], services: { a: svc } }), "$.sources[0]");
  assert.equal(refusedAt({ version: 1, sources: ["/etc/passwd"], services: { a: svc } }), "$.sources[0]");
  assert.equal(refusedAt({ version: 1, sources: ["a", "a"], services: { a: svc } }), "$.sources");
  assert.equal(refusedAt({ version: 1, sources: Array.from({ length: 51 }, (_, i) => `f${i}`), services: { a: svc } }), "$.sources");
  assert.equal(refusedAt({ version: 1, sources: "bb.edn", services: { a: svc } }), "$.sources");
  assert.equal(refusedAt({ version: 1, services: { a: { ...svc, isolation: { method: "vm", why: "x" } } } }), "$.services.a.isolation.method");
  assert.equal(refusedAt({ version: 1, services: { a: { ...svc, isolation: { method: "ports" } } } }), "$.services.a.isolation.why");
  assert.equal(refusedAt({ version: 1, services: { a: { ...svc, isolation: { method: "ports", why: "x".repeat(201) } } } }), "$.services.a.isolation.why");
  assert.equal(refusedAt({ version: 1, services: { a: { ...svc, isolation: { method: "ports", why: "x", how: 1 } } } }), "$.services.a.isolation.how");
  for (const m of ISOLATION_METHODS) assert.equal(parse({ version: 1, services: { a: { ...svc, isolation: { method: m, why: "x" } } } }).services[0]!.isolation!.method, m);
  // The lists the playbook's reference is pinned to are the ones the parse enforces.
  assert.ok(DEFINITION_KEYS.top.includes("sources") && DEFINITION_KEYS.service.includes("isolation"));
  const known = (o: object) => {
    try {
      parse(o);
    } catch (err) {
      assert.doesNotMatch(String(err), /unknown key/, JSON.stringify(o));
    }
  };
  for (const k of DEFINITION_KEYS.top) known({ version: 1, services: { a: svc }, [k]: 12 });
  for (const k of DEFINITION_KEYS.service) known({ version: 1, services: { a: { ...svc, [k]: 12 } } });
  assert.equal(refusedAt({ version: 1, services: { a: svc }, nope: 1 }), "$.nope");
});

test("a data resource may be sensitive: true or false, kept only when true", () => {
  const svc = { cmd: ["x"] };
  const def = parse({ version: 1, services: { a: svc }, data: { db: { kind: "dir", from: "${main}/db", sensitive: true }, cache: { kind: "dir", sensitive: false }, prod: { kind: "hook", provision: ["p"], deprovision: ["d"], sensitive: true } } });
  assert.deepEqual(def.data.map((d) => [d.name, d.sensitive]), [["db", true], ["cache", undefined], ["prod", true]]);
  assert.equal(refusedAt({ version: 1, services: { a: svc }, data: { db: { kind: "dir", sensitive: "yes" } } }), "$.data.db.sensitive");
  assert.ok(DEFINITION_KEYS.data.every((keys) => (keys as readonly string[]).includes("sensitive")));
});

test("adopt: slot 0 of one cmd checkout service is a systemd unit Sova did not start, on fixed ports no slot allocates", () => {
  const server = { cmd: ["pnpm", "run", "dev:hermetic"], ports: { http: { base: 4810, stride: 10 } }, adopt: { unit: "sova-runtime.service", ports: { http: 4800 } } };
  const def = parse({ version: 1, services: { server } });
  assert.deepEqual(def.services[0]!.adopt, { unit: "sova-runtime.service", ports: { http: 4800 } });
  assert.deepEqual(portsFor(def, 0), { server: { http: 4800 } }, "slot 0 is the unit's port");
  assert.deepEqual(portsFor(def, 2), { server: { http: 4830 } }, "every other slot allocates as usual");
  const at = (adopt: unknown, extra: object = {}) => refusedAt({ version: 1, services: { server: { ...server, ...extra, adopt } } });
  assert.equal(at({ unit: "sova-runtime", ports: { http: 4800 } }), "$.services.server.adopt.unit");
  assert.equal(at({ unit: "sova-svc-abc-x.service", ports: { http: 4800 } }), "$.services.server.adopt.unit");
  assert.equal(at({ unit: "a b.service", ports: { http: 4800 } }), "$.services.server.adopt.unit");
  assert.equal(at({ unit: "x.service", ports: {} }), "$.services.server.adopt.ports");
  assert.equal(at({ unit: "x.service", ports: { http: 4800, admin: 1 } }), "$.services.server.adopt.ports.admin");
  assert.equal(at({ unit: "x.service", ports: { http: 4820 } }), "$.services.server.adopt.ports.http", "slot 1's port");
  assert.equal(at({ unit: "x.service", ports: { http: 4800 }, group: 1 }), "$.services.server.adopt.group");
  assert.equal(at({ unit: "x.service", ports: { http: 4800 } }, { scope: "shared", ports: { http: { fixed: 4810 } } }), "$.services.server.adopt");
  assert.equal(at({ unit: "x.service", ports: { http: 4800 } }, { container: { name: "c" } }), "$.services.server.adopt");
  assert.equal(refusedAt({ version: 1, services: { server, two: { cmd: ["x"], adopt: { unit: "y.service", ports: {} } } } }), "$.services.two.adopt");
  assert.equal(refusedAt({ version: 1, services: { site: { static: ".", ports: { http: { base: 9000 } }, adopt: { unit: "y.service", ports: { http: 9100 } } } } }), "$.services.site.adopt");
});

test('onMerge: "reload" on a checkout cmd service only, kept as written and inside the hash; absent hashes as before', async () => {
  const { defHashOf } = await import("../server/project-services/def-hash");
  const web = { cmd: ["node", "web.js"], ports: { http: { base: 5100 } } };
  const plain = parse({ version: 1, services: { web } });
  const opted = parse({ version: 1, services: { web: { ...web, onMerge: "reload" } } });
  assert.equal(plain.services[0]!.onMerge, undefined);
  assert.equal(opted.services[0]!.onMerge, "reload");
  assert.notEqual(defHashOf(opted), defHashOf(plain), "opting in changes the hash");
  assert.equal(refusedAt({ version: 1, services: { web: { ...web, onMerge: "restart" } } }), "$.services.web.onMerge");
  assert.equal(refusedAt({ version: 1, services: { web: { ...web, onMerge: true } } }), "$.services.web.onMerge");
  assert.equal(refusedAt({ version: 1, services: { site: { static: "public", ports: { http: { base: 5200 } }, onMerge: "reload" } } }), "$.services.site.onMerge");
  assert.equal(refusedAt({ version: 1, services: { db: { cmd: ["db"], scope: "shared", ports: { tcp: { fixed: 5432 } }, onMerge: "reload" } } }), "$.services.db.onMerge");
});

test("open: a checkout service's declared port and a path from / (default /), kept as written, outside the hash", async () => {
  const { defHashOf } = await import("../server/project-services/def-hash");
  const services = {
    web: { cmd: ["node", "web.js"], ports: { http: { base: 5100 }, nrepl: { base: 5150 } } },
    cache: { cmd: ["redis-server"], scope: "shared", ports: { port: { fixed: 6390 } } },
  };
  const plain = parse({ version: 1, services });
  assert.equal(plain.open, undefined);
  assert.deepEqual(parse({ version: 1, services, open: { endpoint: "web.http" } }).open, { endpoint: "web.http", path: "/" });
  const deep = parse({ version: 1, services, open: { endpoint: "web.http", path: "/app?tab=home" } });
  assert.deepEqual(deep.open, { endpoint: "web.http", path: "/app?tab=home" });
  // It exposes nothing: declaring, moving or removing the entry keeps the hash.
  assert.equal(defHashOf(deep), defHashOf(plain));
  assert.equal(refusedAt({ version: 1, services, open: "web.http" }), "$.open");
  assert.equal(refusedAt({ version: 1, services, open: {} }), "$.open.endpoint");
  assert.equal(refusedAt({ version: 1, services, open: { endpoint: "web" } }), "$.open.endpoint");
  assert.equal(refusedAt({ version: 1, services, open: { endpoint: "web.https" } }), "$.open.endpoint");
  assert.equal(refusedAt({ version: 1, services, open: { endpoint: "api.http" } }), "$.open.endpoint");
  assert.equal(refusedAt({ version: 1, services, open: { endpoint: "cache.port" } }), "$.open.endpoint", "a shared service is no copy's own");
  for (const path of ["home", "", "/a b", "/a\\b", "/x\n", 7, `/${"x".repeat(200)}`])
    assert.equal(refusedAt({ version: 1, services, open: { endpoint: "web.http", path } }), "$.open.path", JSON.stringify(path));
  assert.equal(refusedAt({ version: 1, services, open: { endpoint: "web.http", url: "/" } }), "$.open.url");
  assert.ok(DEFINITION_KEYS.top.includes("open"));
});

test("merge: target, push, checks (a list or \"none\"), install and review, parsed strictly, outside the hash", async () => {
  const { defHashOf } = await import("../server/project-services/def-hash");
  const services = { web: { cmd: ["node", "web.js"], ports: { http: { base: 5100 } } } };
  const plain = parse({ version: 1, services });
  assert.equal(plain.merge, undefined);
  const full = parse({
    version: 1,
    services,
    merge: {
      target: "main",
      push: false,
      checks: [
        { id: "unit", label: "Unit tests", run: ["node", "t.mjs", "--base", "${merge.base}"], rerun: true, timeout: 900 },
        { id: "e2e", run: ["node", "e2e.mjs", "${ports.web.http}"], requires: ["web"] },
      ],
      install: { run: ["pnpm", "install", "--offline"], inputs: ["pnpm-lock.yaml"] },
      review: ".sova/playbooks/review",
    },
  });
  assert.deepEqual(full.merge, {
    target: "main",
    push: false,
    checks: [
      { id: "unit", label: "Unit tests", run: ["node", "t.mjs", "--base", "${merge.base}"], timeout: 900, rerun: true, requires: [] },
      { id: "e2e", label: "e2e", run: ["node", "e2e.mjs", "${ports.web.http}"], timeout: 600, rerun: false, requires: ["web"] },
    ],
    install: { run: ["pnpm", "install", "--offline"], inputs: ["pnpm-lock.yaml"], timeout: 120 },
    review: ".sova/playbooks/review",
  });
  // What the queue runs never changes what an instance runs: the conformance hash ignores it.
  assert.equal(defHashOf(full), defHashOf(plain));
  assert.deepEqual(parse({ version: 1, services, merge: { checks: "none" } }).merge, { checks: "none" });
  assert.deepEqual(parse({ version: 1, services, merge: {} }).merge, {});
  const m = (merge: unknown) => refusedAt({ version: 1, services, merge });
  assert.equal(m("x"), "$.merge");
  assert.equal(m({ queue: 1 }), "$.merge.queue");
  assert.equal(m({ target: "a..b" }), "$.merge.target");
  assert.equal(m({ target: "-x" }), "$.merge.target");
  assert.equal(m({ push: "yes" }), "$.merge.push");
  assert.equal(m({ checks: [] }), "$.merge.checks");
  assert.equal(m({ checks: "all" }), "$.merge.checks");
  assert.equal(m({ checks: [{ id: "a", run: "pnpm test" }] }), "$.merge.checks[0].run");
  assert.equal(m({ checks: [{ id: "A", run: ["x"] }] }), "$.merge.checks[0].id");
  assert.equal(m({ checks: [{ id: "a", run: ["x"] }, { id: "a", run: ["y"] }] }), "$.merge.checks");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], when: ["x/**"] }] }), "$.merge.checks[0].when");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], requires: ["db"] }] }), "$.merge.checks[0].requires");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], rerun: 1 }] }), "$.merge.checks[0].rerun");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], label: "" }] }), "$.merge.checks[0].label");
  assert.equal(m({ checks: [{ id: "a", run: ["x", "${merge.nope}"] }] }), "$.merge.checks[0].run[1]");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], optional: "yes" }] }), "$.merge.checks[0].optional");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], optional: true }] }), "$.merge.checks");
  assert.equal(m({ checks: [{ id: "a", run: ["x"], needsSelect: "yes" }] }), "$.merge.checks[0].needsSelect");
  assert.deepEqual(parse({ version: 1, services, merge: { checks: [{ id: "a", run: ["x"], needsSelect: false }, { id: "b", run: ["y"], optional: true, needsSelect: true }] } }).merge?.checks, [
    { id: "a", label: "a", run: ["x"], timeout: 600, rerun: false, requires: [] },
    { id: "b", label: "b", run: ["y"], timeout: 600, rerun: false, requires: [], optional: true, needsSelect: true },
  ]);
  assert.equal(m({ install: { run: ["x"] } }), "$.merge.install.inputs");
  assert.equal(m({ install: { run: ["x", "${merge.base}"], inputs: ["l"] } }), "$.merge.install.run[1]");
  assert.equal(m({ review: "/abs" }), "$.merge.review");
  assert.equal(m({ review: "../out" }), "$.merge.review");
  for (const k of ["target", "push", "checks", "install", "review"]) assert.ok(DEFINITION_KEYS.merge.includes(k as never));
});

test("merge.regenerate: globs of generated files and one command; a lockfile or the definition is never one", () => {
  const services = { web: { cmd: ["x"], ports: { http: { base: 4000 } } } };
  const m = (merge: unknown) => {
    try {
      parse({ version: 1, services, merge });
      return null;
    } catch (e) {
      return (e as DefinitionError).path;
    }
  };
  const install = { run: ["pnpm", "install", "--offline"], inputs: ["pnpm-lock.yaml"] };
  assert.deepEqual(parse({ version: 1, services, merge: { install, regenerate: { paths: ["src/gen/**", "docs/*.md"], run: ["node", "gen.mjs", "${merge.target}"] } } }).merge?.regenerate, { paths: ["src/gen/**", "docs/*.md"], run: ["node", "gen.mjs", "${merge.target}"], timeout: 120 });
  assert.equal(parse({ version: 1, services, merge: { regenerate: { paths: ["g/**"], run: ["x"], timeout: 1800 } } }).merge?.regenerate?.timeout, 1800);
  // Each refusal, at its path. The lockfile and definition cases are the promise: a glob that would match one is refused.
  const refused: [unknown, string][] = [
    [{ regenerate: { run: ["x"] } }, "$.merge.regenerate.paths"],
    [{ regenerate: { paths: [], run: ["x"] } }, "$.merge.regenerate.paths"],
    [{ regenerate: { paths: Array.from({ length: 51 }, (_, i) => `g${i}/**`), run: ["x"] } }, "$.merge.regenerate.paths"],
    [{ regenerate: { paths: ["../out/**"], run: ["x"] } }, "$.merge.regenerate.paths[0]"],
    [{ regenerate: { paths: ["g/**"] } }, "$.merge.regenerate.run"],
    [{ regenerate: { paths: ["g/**"], run: "node gen.mjs" } }, "$.merge.regenerate.run"],
    [{ regenerate: { paths: ["g/**"], run: ["x", "${merge.nope}"] } }, "$.merge.regenerate.run[1]"],
    [{ regenerate: { paths: ["g/**"], run: ["x"], timeout: 1801 } }, "$.merge.regenerate.timeout"],
    [{ regenerate: { paths: ["g/**"], run: ["x"], when: "always" } }, "$.merge.regenerate.when"],
    [{ install, regenerate: { paths: ["g/**", "*.yaml"], run: ["x"] } }, "$.merge.regenerate.paths[1]"],
    [{ install, regenerate: { paths: ["**"], run: ["x"] } }, "$.merge.regenerate.paths[0]"],
    [{ regenerate: { paths: ["**/*.json"], run: ["x"] } }, "$.merge.regenerate.paths[0]"],
  ];
  for (const [merge, path] of refused) assert.equal(m(merge), path, JSON.stringify(merge));
});

test("merge.land (how a branch lands) and merge.request (the request skill folder): optional, strict, outside the hash", async () => {
  const { defHashOf } = await import("../server/project-services/def-hash");
  const services = { web: { cmd: ["node", "web.js"], ports: { http: { base: 5100 } } } };
  const plain = parse({ version: 1, services, merge: { checks: "none" } });
  assert.equal(plain.merge?.land, undefined, "absent: merged locally, as every project before");
  for (const land of ["local", "github-pr", "gitlab-mr", "push-branch"]) {
    const d = parse({ version: 1, services, merge: { checks: "none", land, request: ".sova/playbooks/request" } });
    assert.deepEqual(d.merge, { checks: "none", land, request: ".sova/playbooks/request" });
    assert.equal(defHashOf(d), defHashOf(plain));
  }
  const m = (merge: unknown) => refusedAt({ version: 1, services, merge });
  assert.equal(m({ land: "pr" }), "$.merge.land");
  assert.equal(m({ land: true }), "$.merge.land");
  assert.equal(m({ request: "/abs" }), "$.merge.request");
  assert.equal(m({ request: "../out" }), "$.merge.request");
});

test("Sova's own definition declares its merge checks", async () => {
  const { readFileSync } = await import("node:fs");
  const def = parseDefinition(readFileSync(new URL("../.sova/project.json", import.meta.url), "utf8"));
  const checks = def.merge?.checks;
  assert.ok(Array.isArray(checks));
  assert.deepEqual(checks.filter((c) => !c.optional).map((c) => c.id), ["typecheck", "unit", "integration", "extensions", "playbook-tests", "spec-replay", "statecharts", "build", "spec", "leak-scan"]);
  assert.deepEqual(checks.filter((c) => c.optional).map((c) => c.id), ["e2e", "integration-group"]);
  assert.equal(def.merge?.target, "master");
  assert.equal(def.merge?.install?.inputs.includes("pnpm-lock.yaml"), true);
});

test("a definition with no services is valid (a library, a static site built elsewhere, checks only)", () => {
  for (const d of [{ version: 1 }, { version: 1, services: {} }, { version: 1, merge: { checks: [{ id: "unit", run: ["npm", "test"] }] } }, { version: 1, merge: { checks: "none" } }]) {
    const def = parse(d);
    assert.deepEqual(def.services, [], JSON.stringify(d));
  }
  const withTest = parse({ version: 1, test: { run: ["npm", "test"], smoke: ["a.test.js"] }, setup: [{ id: "deps", run: ["npm", "ci"] }] });
  assert.equal(withTest.test?.run[0], "npm");
  // What would need a service still says so.
  assert.equal(refusedAt({ version: 1, test: { run: ["npm", "test"], requires: ["db"], smoke: ["a"] } }), "$.test.requires");
  assert.equal(refusedAt({ version: 1, open: { endpoint: "web.http" } }), "$.open.endpoint");
  assert.equal(refusedAt({ version: 1, merge: { checks: [{ id: "e2e", run: ["x"], requires: ["web"] }] } }), "$.merge.checks[0].requires");
});
