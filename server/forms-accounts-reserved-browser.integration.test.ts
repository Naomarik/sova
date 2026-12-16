// Run: pnpm test:int -- server/forms-accounts-reserved-browser.integration.test.ts
// Settings → Accounts names a reserved login's group wherever its row is (§app.claude-logins/reserved), in a real
// Chrome: in this device's own list while the pool doesn't know the login, and in the pool's list, which every login
// here joins when the server starts. The login is signed in through the stand-in `claude`; one kept free here is seeded.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const FREE = "l-000000f1";
const PLAIN = "l-000000f2";
const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const keptTmpdir = process.env.TMPDIR;
let browser: Browser | undefined;
let s: HermeticServer;
let page: Page;

async function api(method: string, path: string, body: unknown): Promise<any> {
  const r = await fetch(`${s.base}${path}`, { method, headers: { "x-sova-token": s.token, "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await r.text();
  assert.ok(r.ok, `${method} ${path}: ${r.status} ${text}`);
  return JSON.parse(text);
}

before(async () => {
  if (skip) return;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP },
    prepare: ({ agentDir }) => {
      // The mesh on, with one (unreachable) device: the pool's list shows.
      writeFileSync(join(agentDir, "sova", "peers.json"), JSON.stringify({ version: 1, self: { id: "shared", label: "Shared" }, peers: [{ id: "desk", label: "Desk", nodeId: "n-desk", dnsName: "desk.example.invalid" }] }));
      const login = (id: string, device: string | null, name: string) => {
        const dir = join(agentDir, "claude-accounts", id);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: `fake-${id}`, refreshToken: `fake-${id}` } }));
        return { id, addedAt: Date.UTC(2026, 0, 5), enabled: true, device, identity: { accountUuid: `acct-${name}`, email: `${name}@example.com` } };
      };
      writeFileSync(join(agentDir, "claude-accounts.json"), JSON.stringify({ version: 1, logins: [login(FREE, null, "free"), login(PLAIN, "shared", "plain")], devices: {} }));
    },
  });
  await api("POST", "/api/mesh/home", {}); // peers.json was written for it: the mesh starts once it is this folder's
  await until("the pool", async () => !!(await (await fetch(`${s.base}/api/claude/accounts`, { headers: { "x-sova-token": s.token } })).json()).pool);
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } as Record<string, string> });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
  const { authCookieName } = await import("./auth");
  await ctx.addCookies([{ name: authCookieName(s.agentDir), value: s.token, url: s.base }]);
  page = await ctx.newPage();
}, { timeout: 180_000 });

after(async () => {
  await browser?.close();
  await s?.stop();
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
  if ("cleanup" in temp) temp.cleanup();
});

/** Settings → Accounts, read anew: which list login `id`'s row is in, and what the row says of a reservation. */
async function rows(ids: string[]): Promise<Record<string, { list: string; reserved: string[] }>> {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/accounts/claude`);
  await until("the logins' rows", async () => (await page.locator(ids.map((id) => `[data-login="${id}"]`).join(",")).count()) === ids.length, 20_000);
  return Object.fromEntries(
    await Promise.all(
      ids.map(async (id) => {
        const row = page.locator(`[data-login="${id}"]`);
        const list = await row.evaluate((el) => el.closest("[data-testid]")?.getAttribute("data-testid") ?? "");
        return [id, { list, reserved: await row.getByText(/^Reserved for /).allInnerTexts() }];
      }),
    ),
  );
}

test("a reserved login's row says its group in this device's list and, after a restart, in the pool's; kept free or with its group removed too", { skip, timeout: 180_000 }, async () => {
  await api("PUT", "/api/login-reservations", { on: true, groups: [{ id: "g", label: "Build room", callers: ["operator"] }] });
  await api("POST", "/api/claude/accounts/flow", { reservedFor: "g" });
  const id = (await api("POST", "/api/claude/accounts/flow/code", { code: "ok-held#s" })).login.id as string;
  await api("PUT", `/api/claude/accounts/${FREE}/reservation`, { group: "g" });
  const said = ["Reserved for Build room"];
  assert.deepEqual((await rows([id]))[id], { list: "claude-logins", reserved: said });

  await s.restart();
  assert.deepEqual(await rows([id, FREE, PLAIN]), {
    [id]: { list: "claude-pool", reserved: said },
    [FREE]: { list: "claude-pool", reserved: said },
    [PLAIN]: { list: "claude-pool", reserved: [] },
  });

  await api("PUT", "/api/login-reservations", { on: true, groups: [] });
  assert.deepEqual((await rows([id]))[id], { list: "claude-pool", reserved: ["Reserved for a group that was removed"] });
});
