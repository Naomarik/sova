// Run: pnpm test:int server/extension-update-browser.integration.test.ts
// An extension's update seen in an open page (§app.extensions/session-tab, /edit-refused): its tab, that
// tab's page and its refusals, approved before the page ever saw Changed, and across Changed and Approve. And what the
// message box shows of it, the mode label and its row of the + menu, as it changes, goes off and comes back.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { Page } from "playwright-core";
import { browserWorld } from "./edit-ask-browser.test.helper";
import { write } from "./edit-ask.integration.fixture";
import { until } from "./forms-browser.test.helper";

const b = browserWorld();
const PROGRAM = `import { createServer } from "node:http";
createServer((req, res) => {
  const say = (v) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/api/screens/session-tab") return say({ label: "Records VERSION", route: "home" });
  if (path === "/api/asks/edit") return say(req.method === "GET" ? { paths: ["kept/**"] } : { refuse: "It is agreed (VERSION)." });
  say({ ok: true });
}).listen(Number(process.env.PORT), "127.0.0.1");
`;
const TAB = "#session-tab-ext-kit";

describe("an update in an open page", { skip: b.skip }, () => {
  test("approved before the page saw it change, then across Changed and Approve", { timeout: 280_000 }, async () => {
    const { w } = b;
    const folder = join(w.s.scratch, "kit");
    const put = (version: string) => {
      mkdirSync(join(folder, "page"), { recursive: true });
      writeFileSync(join(folder, "server.mjs"), PROGRAM.replaceAll("VERSION", version));
      writeFileSync(join(folder, "page", "index.html"), `<!doctype html><title>kit</title><p id="v">page ${version}</p><textarea id="text"></textarea>`);
      writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "kit", title: "The Kit", needsContract: "1.32", page: "page", backend: { run: ["node", "server.mjs"] }, screens: ["session-tab"], asks: ["edit"] }));
    };
    const post = async (path: string, body: object) => {
      const r = await w.page("POST", `/api/extensions/${path}`, body);
      const answer = (await r.json()) as { review?: { version: string } };
      assert.equal(r.status, 200, JSON.stringify(answer));
      return answer;
    };
    const state = async () => ((await (await w.page("GET", "/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows.find((r) => r.id === "kit")?.state;
    const running = () => w.until("the kit runs", async () => (await state()) === "running");
    const approve = async () => {
      const seen = await post("inspect", { id: "kit" });
      await post("kit/approve", { version: seen.review!.version });
      await running();
    };
    put("v1");
    await post("install", { folder, version: (await post("inspect", { folder })).review!.version });
    await running();
    const c = await w.chat();
    let n = 0;
    const refused = (version: string) => w.say(c, write("kept/a.txt", `${++n}`)).then(async () => assert.equal((await w.marks(c)).edits.at(-1)?.reason, `It is agreed (${version}).`));
    await refused("v1");

    const p: Page = await b.open(c, 1440);
    /** How the page's own polls find the extension; held while `hold` is set. */
    let hold: Promise<void> | null = null;
    const saw: (string | undefined)[] = [];
    await p.route("**/api/extensions", async (r) => {
      await hold;
      const answer = await r.fetch();
      const kit = ((await answer.json()) as { id: string; changed?: true }[]).find((e) => e.id === "kit");
      saw.push(kit?.changed ? "changed" : "as approved");
      await r.fulfill({ response: answer });
    });
    const refusals = () => p.getByRole("group", { name: "Refused by The Kit", exact: true });
    const frame = p.frameLocator("#session-pane iframe");
    const label = () => p.locator(TAB).innerText().then((t) => t.trim());
    await p.locator(".session-details-open:visible, #session-details-open:visible").first().click();
    await p.locator(TAB).click();
    await frame.getByText("page v1").waitFor();
    assert.equal(await label(), "Records v1");
    // Where the person is in it, and what they typed.
    await frame.locator("#text").fill("half a thought");
    const inTab = () => p.frames().find((f) => f.url().includes("/ext/kit/"))!;
    await inTab().evaluate(() => void (location.hash = "#/record/7"));

    // Polls that find the version it has: nothing loads again.
    const before = saw.length;
    await until("two polls", async () => saw.length >= before + 2, 60_000);
    assert.equal(await frame.locator("#text").inputValue(), "half a thought");

    // Changed and approved between two polls: this page never sees it Changed.
    let go = () => {};
    hold = new Promise<void>((r) => (go = r));
    put("v2");
    await approve();
    hold = null;
    go();
    await until("the tab's new name", async () => (await label()) === "Records v2", 45_000, label);
    await frame.getByText("page v2").waitFor();
    assert.ok(!saw.includes("changed"), "the page never saw it change");
    assert.equal(await p.locator(TAB).getAttribute("aria-selected"), "true", "nobody is moved off it");
    assert.equal(new URL(inTab().url()).hash, "#/record/7", "and its page stands where it stood");
    await refused("v2");

    // Seen Changed: its tab goes; what you approved still refuses, and its refusals can still be allowed.
    put("v3");
    await w.until("it reads Changed", async () => (await state()) === "changed");
    await p.locator(TAB).waitFor({ state: "detached", timeout: 45_000 });
    assert.ok(saw.includes("changed"));
    assert.equal(await p.locator("#session-tab-session").getAttribute("aria-selected"), "true");
    await refused("v2");
    await until("three refusals", async () => (await refusals().count()) === 3);
    await refusals().last().getByRole("button", { name: "Allow Once", exact: true }).waitFor();

    await approve();
    await until("its tab is back", async () => (await label()) === "Records v3", 60_000);
    assert.equal(await p.locator("#session-tab-session").getAttribute("aria-selected"), "true", "nobody is taken to it");
    await p.locator(TAB).click();
    await frame.getByText("page v3").waitFor();
    await refused("v3");
    await until("the new version's words", async () => (await refusals().last().innerText()).includes("It is agreed (v3)."));
    assert.equal(w.read("kept/a.txt"), null, "no edit of it was made");
    await p.context().close();
  });

  test("beside the message box: its mode is approved in the menu; the label and its + row follow Changed, Off and On", { timeout: 200_000 }, async () => {
    const { w } = b;
    const folder = join(w.s.scratch, "pad");
    mkdirSync(join(folder, "modes", "neat"), { recursive: true });
    writeFileSync(join(folder, "server.mjs"), PROGRAM);
    writeFileSync(join(folder, "modes", "neat", "MODE.md"), "---\ndescription: Neat\n---\nBe neat.\n");
    writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "pad", title: "The Pad", needsContract: "1.30", backend: { run: ["node", "server.mjs"] }, commands: [{ name: "check", label: "Check the Pad", menu: "composer" }], modes: ["modes/neat"] }));
    const post = async (path: string, body: object) => {
      const r = await w.page("POST", `/api/extensions/${path}`, body);
      const answer = (await r.json()) as { review?: { version: string } };
      assert.equal(r.status, 200, JSON.stringify(answer));
      return answer;
    };
    const state = (want: string) => w.until(`the pad reads ${want}`, async () => ((await (await w.page("GET", "/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows.find((r) => r.id === "pad")?.state === want);
    await post("install", { folder, version: (await post("inspect", { folder })).review!.version });
    await state("running");
    const c = await w.chat();
    await w.say(c, write("free/pad.txt", "x"));
    const p = await b.open(c, 1440);
    const label = (want: string) => p.locator(`.mode-trigger[aria-label="Mode: ${want}"]`).waitFor({ timeout: 45_000 });
    /** Whether the + menu has its row, once it stands as wanted. */
    const plusRow = async (there: boolean) => {
      await p.locator(".composer-menu-trigger").click();
      const menu = p.locator('.composer-flyout-plus[role="menu"]');
      await menu.getByText("Attach images").waitFor();
      await menu.getByText("Check the Pad").waitFor({ state: there ? "visible" : "detached", timeout: 45_000 });
      await p.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
    };

    await label("normal");
    await p.locator(".mode-trigger").click();
    const row = p.locator('.mode-menu:popover-open [id$="mode-project-neat"]');
    await row.click();
    await p.getByRole("button", { name: "Approve and Turn On", exact: true }).click();
    await label("normal · neat");
    await p.keyboard.press("Escape");
    await plusRow(true);

    // Changed: what you approved goes on.
    const heard = p.waitForResponse(async (r) => new URL(r.url()).pathname === "/api/extensions" && ((await r.json()) as { id: string; changed?: true }[]).some((e) => e.id === "pad" && e.changed), { timeout: 45_000 });
    writeFileSync(join(folder, "notes.md"), "Edited.\n");
    await heard;
    await plusRow(true);
    await post("pad/approve", { version: (await post("inspect", { id: "pad" })).review!.version });
    await state("running");

    // Off and on, with nothing opened or sent here in between but the look at the + menu.
    await post("pad/off", {});
    await label("normal");
    await plusRow(false);
    await post("pad/on", {});
    await label("normal · neat");
    await plusRow(true);
    await p.context().close();
  });
});
