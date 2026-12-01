// Run: pnpm test -- server/json-body.test.ts
// readJsonObject (server/json-body.ts) over its edges, and the empty-body sweep: every write route
// the app registers (POST, PUT, PATCH, DELETE), sent the JSON body null and then no body at all as a
// page would send them, answers something other than a 5xx. Path params are a placeholder, so a
// route that looks its subject up first refuses before it reads the body; the catalogue's own fuzz
// (server/commands-fuzz.test.ts) reaches those routes' body reads with real anchors.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("sova-json-body-");
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const { readJsonObject } = await import("./json-body");
const { testApp } = await import("./mesh/app-test-fixtures");
const { pageHeaders } = await import("./testing/page");

describe("readJsonObject", () => {
  const probe = new Hono().post("/", async (c) => c.json({ body: await readJsonObject(c) }));
  const read = async (raw: string | undefined): Promise<unknown> => {
    const res = await probe.request("/", { method: "POST", ...(raw === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: raw }) });
    return ((await res.json()) as { body: unknown }).body;
  };

  test("a JSON object comes back as it is, an empty one included", async () => {
    assert.deepEqual(await read('{"a":1,"b":{"c":[2]}}'), { a: 1, b: { c: [2] } });
    assert.deepEqual(await read("{}"), {});
  });

  test("every other body is null: no body, an empty one, not JSON, and each JSON value that is no object", async () => {
    for (const raw of [undefined, "", "   ", "{", "nope", "null", "[]", '[{"a":1}]', "0", "42", '"text"', "true", "false"])
      assert.equal(await read(raw), null, `body ${JSON.stringify(raw)}`);
  });

  test("a body naming __proto__ is an object of its own keys and changes no prototype", async () => {
    const body = (await read('{"__proto__":{"polluted":true}}')) as Record<string, unknown>;
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(typeof body, "object");
  });
});

// Routes the sweep leaves out: each reads no body it could break on (or none at all) and, sent a
// page's request, starts real work outside this process, which the unit tier refuses (a download, a
// sign-in program, a probe), or relays to a helper the test app doesn't run. Their 5xx is that
// work's own answer, never a body read's.
const ACTS: Record<string, string> = {
  "POST /api/claude/accounts/flow": "starts a Claude sign-in program; its body read takes null",
  "POST /api/settings/accounts/openai/login": "starts an OpenAI sign-in (a fetch); its body read takes null",
  "POST /api/public-links/cloudflared/download": "reads no body; downloads cloudflared",
  "POST /api/usage/prices/refresh": "reads no body; relays to the usage helper, which the test app doesn't run (503)",
};
// The voice area as a whole: its answers carry this host's GPU probe (the vulkaninfo program on a
// machine with Vulkan), and install and repair start the installer. Its JSON reads take any body:
// install's through readJsonObject, the rest through its own jsonBody, which keeps only an object.
const VOICE = "/api/voice";
const leftOut = (r: { method: string; path: string }): boolean => `${r.method} ${r.path}` in ACTS || r.path === VOICE || r.path.startsWith(`${VOICE}/`);

describe("the empty-body sweep", async () => {
  const app = await testApp();
  const concrete = (path: string): string => path.replace(/:[A-Za-z]+/g, "x");
  const writes = [...new Map(app.routes
    .filter((r) => ["POST", "PUT", "PATCH", "DELETE"].includes(r.method) && !r.path.includes("*"))
    .map((r) => [`${r.method} ${r.path}`, r] as const)).values()];
  const swept = writes.filter((r) => !leftOut(r));

  test("each route the sweep leaves out is a registered write route", () => {
    assert.deepEqual(Object.keys(ACTS).filter((k) => !writes.some((r) => `${r.method} ${r.path}` === k)), []);
    assert.ok(writes.some((r) => r.path.startsWith(`${VOICE}/`)), "the voice area is registered");
  });

  test("the sweep reaches the app's write routes", () => {
    // A guard against a sweep that passes because it sends nothing: the app has hundreds.
    assert.ok(writes.length > 300, `only ${writes.length} write routes found`);
    for (const known of ["POST /api/sessions", "PUT /api/sessions/draft", "POST /api/session-groups/assign", "POST /api/updates/apply"])
      assert.ok(writes.some((r) => `${r.method} ${r.path}` === known), `${known} is swept`);
  });

  // The routes that threw on a field read of null before readJsonObject: each answers its own words.
  test("the routes that read fields off their body answer null, an array or no body with their own 400", async () => {
    for (const [method, path, error] of [
      ["POST", "/api/sessions", "Expected JSON body { cwd } or { target, remoteCwd }"],
      ["POST", "/api/session-groups", "Expected JSON body { name }"],
      ["PATCH", "/api/session-groups/x", "Expected JSON body { name?, order?, labels? }"],
      ["POST", "/api/session-groups/assign", "Expected JSON body { path, groupId, label? }"],
      ["POST", "/api/session-groups/x/prompt", "Expected JSON body { text, members? }"],
      ["POST", "/api/sessions/archive", "Expected JSON body { path, archived }"],
      ["PUT", "/api/sessions/draft", "Expected JSON body { path, text, attachments? }"],
    ] as const) {
      for (const raw of ["null", "[]", undefined]) {
        const res = await app.request(path, { method, headers: { "Content-Type": "application/json", ...pageHeaders() }, ...(raw === undefined ? {} : { body: raw }) });
        assert.equal(res.status, 400, `${method} ${path} ${raw}`);
        assert.deepEqual(await res.json(), { error }, `${method} ${path} ${raw}`);
      }
    }
  });

  for (const [label, init] of [
    ["the JSON body null", { headers: { "Content-Type": "application/json", ...pageHeaders() }, body: "null" }],
    ["no body", { headers: { ...pageHeaders() } }],
  ] as const) {
    test(`no write route answers ${label} with a 5xx`, async () => {
      const fives: string[] = [];
      for (const r of swept) {
        const res = await app.request(concrete(r.path), { method: r.method, ...init });
        if (res.status >= 500) fives.push(`${r.method} ${r.path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      }
      assert.deepEqual(fives, []);
    });
  }
});
