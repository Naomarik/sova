// Run: pnpm test:int server/extension-dev-tab-browser.integration.test.ts
// The session pane tab of an extension in development mode, in a real page (§app.extensions/session-tab with
// §app.extensions/dev-mode): an edit accepted by itself loads nothing again, however many polls find it; a reload does,
// once, and `extension_dev` counts the tab among the open pages while it is looked at.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { Page } from "playwright-core";
import { browserWorld } from "./edit-ask-browser.test.helper";
import { callWith, write } from "./edit-ask.integration.fixture";
import { until } from "./forms-browser.test.helper";

const b = browserWorld();
const PROGRAM = `import { createServer } from "node:http";
createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(req.url.startsWith("/api/screens/session-tab") ? { label: "Records VERSION", route: "home" } : { ok: true }));
}).listen(Number(process.env.PORT), "127.0.0.1");
`;

describe("in an open page", { skip: b.skip }, () => {
  test("an accepted edit keeps the tab as it is, what is typed included; a reload brings the new name and page, where it stood", { timeout: 200_000 }, async () => {
    const { w } = b;
    const folder = join(w.s.scratch, "kit");
    const put = (version: string) => {
      mkdirSync(join(folder, "page"), { recursive: true });
      writeFileSync(join(folder, "server.mjs"), PROGRAM.replaceAll("VERSION", version));
      writeFileSync(join(folder, "page", "index.html"), `<!doctype html><title>kit</title><p id="v">page ${version}</p><textarea id="text"></textarea>`);
      writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "kit", title: "The Kit", needsContract: "1.27", page: "page", backend: { run: ["node", "server.mjs"] }, screens: ["session-tab"] }));
    };
    const post = async (path: string, body: object) => {
      const r = await w.page("POST", `/api/extensions/${path}`, body);
      const answer = (await r.json()) as { review?: { version: string } };
      assert.equal(r.status, 200, JSON.stringify(answer));
      return answer;
    };
    const rows = async () => ((await (await w.page("GET", "/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows;
    put("v1");
    await post("install", { folder, version: (await post("inspect", { folder })).review!.version, dev: true });
    await w.until("the kit runs", async () => (await rows()).find((r) => r.id === "kit")?.state === "running");

    const c = await w.chat();
    await w.say(c, write("a.txt", "1"));
    const p = await b.open(c, 1440);
    const saw: string[] = [];
    await p.route("**/api/extensions", async (r) => {
      const answer = await r.fetch();
      saw.push(((await answer.json()) as { id: string; version?: string }[]).find((e) => e.id === "kit")?.version ?? "");
      await r.fulfill({ response: answer });
    });
    const tab = p.locator("#session-tab-ext-kit");
    const label = () => tab.innerText().then((t) => t.trim());
    const frame = p.frameLocator("#session-pane iframe");
    await p.locator(".session-details-open:visible, #session-details-open:visible").first().click();
    await tab.click();
    await frame.getByText("page v1").waitFor();
    await frame.locator("#text").fill("half a thought");
    const inTab = () => p.frames().find((f) => f.url().includes("/ext/kit/"))!;
    await inTab().evaluate(() => void (location.hash = "#/record/7"));
    await until("a poll of the version approved first", async () => saw.length > 0, 30_000);
    const first = saw.at(-1);

    put("v2");
    await until("three polls after the edit was accepted", async () => saw.filter((v) => v !== first).length >= 3, 60_000);
    assert.equal(await label(), "Records v1");
    assert.equal(await frame.locator("#v").innerText(), "page v1");
    assert.equal(await frame.locator("#text").inputValue(), "half a thought");

    await post("kit/program", { action: "reload" });
    await frame.getByText("page v2").waitFor({ timeout: 45_000 });
    await until("the tab's new name", async () => (await label()) === "Records v2", 45_000, label);
    assert.equal(await tab.getAttribute("aria-selected"), "true");
    assert.equal(new URL(inTab().url()).hash, "#/record/7");
  });

  test("a reload counts the tab while it is looked at, beside the page, and loads it once; out of sight it isn't counted and loads when looked at again", { timeout: 300_000 }, async () => {
    const { w } = b;
    const folder = join(w.project, "bench");
    const put = (version: string) => writeFileSync(join(folder, "page", "index.html"), `<!doctype html><title>bench</title><p id="v">page ${version}</p>`);
    mkdirSync(join(folder, "page"), { recursive: true });
    mkdirSync(join(folder, "backend"));
    put("v1");
    writeFileSync(join(folder, "backend", "server.mjs"), PROGRAM);
    writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "bench", title: "The Bench", needsContract: "1.27", page: "page", backend: { run: ["node", "backend/server.mjs"], folder: "backend" }, screens: ["session-tab"] }));
    const post = async (path: string, body: object) => {
      const r = await w.page("POST", `/api/extensions/${path}`, body);
      const text = await r.text();
      assert.equal(r.status, 200, text);
      return JSON.parse(text) as { review?: { version: string } };
    };
    await post("install", { folder, version: (await post("inspect", { folder })).review!.version });
    await w.until("the bench runs", async () => ((await (await w.page("GET", "/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows.find((r) => r.id === "bench")?.state === "running");

    const c = await w.chat();
    await w.say(c, write("b.txt", "1"));
    /** What the chat's own tool answers. */
    const tool = async (verb: "status" | "reload") => {
      await w.say(c, callWith("extension_dev", { verb }));
      const rows = readFileSync(c.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { message?: { role: string; content: { text?: string }[] } });
      return rows.filter((r) => r.message?.role === "toolResult").at(-1)!.message!.content.map((x) => x.text ?? "").join("");
    };
    /** How often the extension's page was loaded there, and its waits for a reload. */
    const watch = (page: Page) => {
      const seen = { loads: 0, asks: 0 };
      page.on("request", (r) => {
        if (r.isNavigationRequest() && r.url().includes("/ext/bench/")) seen.loads++;
        if (r.url().includes("/api/extensions/bench/rev")) seen.asks++;
      });
      return seen;
    };
    const waiting = (page: Page) => page.waitForRequest((r) => r.url().includes("/bench/rev?have="));

    const p = await b.open(c, 1440);
    const inTab = watch(p);
    await p.locator(".session-details-open:visible, #session-details-open:visible").first().click();
    await p.locator("#session-tab-ext-bench").click();
    const shows = (page: Page, version: string) => page.frameLocator('iframe[src^="/ext/bench/"]').getByText(`page ${version}`).waitFor({ timeout: 45_000 });
    await shows(p, "v1");
    await p.waitForResponse((r) => r.url().endsWith("/api/extensions"), { timeout: 30_000 });
    assert.deepEqual(inTab, { loads: 1, asks: 0 }, "nothing is asked outside development mode");

    let held = waiting(p);
    await post("bench/dev", { on: true });
    await held;
    assert.match(await tool("status"), /1 open page of it will refresh/);
    put("v2");
    assert.match(await tool("reload"), /1 open page of it refreshed\./);
    await shows(p, "v2");

    const own = await p.context().newPage();
    const inPage = watch(own);
    held = waiting(own);
    await own.goto(`${w.s.base}/#/ext/bench`);
    await held;
    put("v3");
    assert.match(await tool("reload"), /2 open pages of it refreshed\./);
    await Promise.all([shows(p, "v3"), shows(own, "v3")]);
    await own.close();
    assert.deepEqual([inTab.loads, inPage.loads], [3, 2], "once for each reload");

    /** Out of sight: behind another tab of the pane, or in a browser tab that isn't looked at. */
    const look = (hidden: boolean) =>
      p.evaluate((h) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    const outOfSight: [string, () => Promise<void>, () => Promise<void>][] = [
      ["v4", () => p.getByRole("tab", { name: "Timeline" }).click(), () => p.locator("#session-tab-ext-bench").click()],
      ["v5", () => look(true), () => look(false)],
    ];
    for (const [version, leave, back] of outOfSight) {
      const { loads } = inTab;
      await leave();
      put(version);
      assert.match(await tool("reload"), /No page of it is being looked at; one in a background tab refreshes when it is looked at again\./, version);
      // The list tells of the reload meanwhile, where it is still read.
      await p.waitForTimeout(4_000);
      assert.equal(inTab.loads, loads, `${version}: not before it is looked at`);
      held = waiting(p);
      await back();
      await shows(p, version);
      await held;
      await p.waitForTimeout(4_000);
      assert.equal(inTab.loads, loads + 1, `${version}: once`);
    }

    await post("bench/dev", { on: false });
    await until("the waits end", async () => {
      const { asks } = inTab;
      await p.waitForTimeout(5_000);
      return inTab.asks === asks;
    }, 60_000);
    assert.equal(inTab.loads, 5, "turning the mode off loads nothing");

    // One it never got to see: loaded once the mode is off, since nothing waits for it any more.
    held = waiting(p);
    await post("bench/dev", { on: true });
    await held;
    await p.getByRole("tab", { name: "Timeline" }).click();
    put("v6");
    await tool("reload");
    await p.waitForTimeout(4_000);
    assert.equal(inTab.loads, 5);
    await post("bench/dev", { on: false });
    await until("the missed reload", async () => inTab.loads === 6, 45_000);
    await p.locator("#session-tab-ext-bench").click();
    await shows(p, "v6");
  });
});
