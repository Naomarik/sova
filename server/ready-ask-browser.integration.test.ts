// What an extension says of a finished branch, beside Ready to land, in a real browser at desktop and phone width
// (§app.extensions/ready-ask, §chat.composer/worktrees-control, §chat.composer/land-confirm), against a throwaway server
// with a merge queue of its own. The mark is seeded and the program asks to be read again, as after a server restart.
// Chrome or Chromium must be installed. MQ_UI_SHOTS=<dir> keeps pictures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtApp } from "./built-app.test.helper";
import { keyFileName } from "./extension-keys";
import { until } from "./forms-browser.test.helper";
import { chooseBrowserTemp } from "./settings-browser-temp.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { discoverTourBrowser } from "./tours/browser";

const APP = await builtApp();
const TITLE = "Promise Keeper";
const ID = "00000001-0000-4000-8000-000000000000";
const BRANCH = "feat/cart";
const SECOND = "feat/pay";
const LONG_TITLE = "Release readiness and customer promise checks for every team on the storefront a";
assert.equal(LONG_TITLE.length, 80);
const temp = chooseBrowserTemp();
const skip = "skip" in temp ? temp.skip : undefined;
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let s: HermeticServer;
let browser: Browser | undefined;
let cookie: { name: string; value: string; url: string };
let backend: Server | undefined;
let shop = "";
let chatPath = "";
let answer: unknown = {};
/** The long-titled extension's, and what the first says of the second branch when it isn't the same. */
let longAnswer: unknown = {};
let second: unknown;
let tab: unknown = { label: "Promises", route: "home" };

const PAGE = `<!doctype html><meta charset="utf-8"><title>keeper</title><p id="at"></p><script>const show=()=>(document.getElementById("at").textContent=location.hash);addEventListener("hashchange",show);show()</script>`;
const call = (method: string, path: string, body: unknown, headers: Record<string, string>) =>
  fetch(`${s.base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).then(async (r) => {
    const text = await r.text();
    assert.ok(r.ok, `${method} ${path}: ${r.status} ${text}`);
  });

before(async () => {
  if (skip) return;
  const keptTmpdir = process.env.TMPDIR;
  process.env.TMPDIR = (temp as { dir: string }).dir;
  backend = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      const ready = () => (path.startsWith("/long") ? longAnswer : second !== undefined && (JSON.parse(body) as { branch?: string }).branch === SECOND ? second : answer);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(path.endsWith("/api/asks/ready") ? ready() : path === "/api/screens/session-tab" ? tab : { ok: true }));
    });
  });
  await new Promise<void>((r) => backend!.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
  s = await startHermeticServer({
    env: { SOVA_DIST: APP, SOVA_PROJECT_NO_SYSTEMD: "1" },
    prepare: ({ agentDir, scratch, work }) => {
      const dist = join(scratch, "ext", "page");
      mkdirSync(dist, { recursive: true });
      writeFileSync(join(dist, "index.html"), PAGE);
      shop = join(work, "shop");
      const tree = join(work, "trees", "cart");
      mkdirSync(join(shop, ".sova"), { recursive: true });
      git(shop, "init", "-q", "-b", "master");
      writeFileSync(join(shop, ".sova", "project.json"), JSON.stringify({ version: 1, merge: { target: "master", push: false, checks: "none" } }));
      git(shop, "add", ".");
      git(shop, "commit", "-qm", "first");
      const first = git(shop, "rev-parse", "HEAD");
      git(shop, "worktree", "add", "-q", "-b", BRANCH, tree);
      writeFileSync(join(tree, "cart.txt"), "cart\n");
      git(tree, "add", ".");
      git(tree, "commit", "-qm", "Add the cart");
      const tree2 = join(work, "trees", "pay");
      git(shop, "worktree", "add", "-q", "-b", SECOND, tree2, "master");
      writeFileSync(join(tree2, "pay.txt"), "pay\n");
      git(tree2, "add", ".");
      git(tree2, "commit", "-qm", "Add paying");
      const at = new Date(Date.now() - 600_000).toISOString();
      const dir = join(agentDir, "sessions", `--${shop.replace(/^\//, "").replaceAll("/", "-")}--`);
      mkdirSync(dir, { recursive: true });
      chatPath = join(dir, `${at.replace(/[:.]/g, "-")}_${ID}.jsonl`);
      writeFileSync(chatPath, [
        { type: "session", version: 3, id: ID, timestamp: at, cwd: shop },
        { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", content: [{ type: "text", text: "Build the cart" }], timestamp: Date.parse(at) } },
        { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: at, data: { version: 1, trees: [{ path: tree, branch: BRANCH, base: first, baseBranch: "master", status: "active", session: ID, how: "created", at: 1 }, { path: tree2, branch: SECOND, base: first, baseBranch: "master", status: "active", session: ID, how: "created", at: 2 }] } },
        { type: "message", id: "a1", parentId: "w1", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "The cart is built." }], provider: "mock", model: "m1", api: "openai-completions", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.parse(at) } },
      ].map((r) => `${JSON.stringify(r)}\n`).join(""));
      // Last written long ago: a file that changed just now may have another writer, so its chat only reads.
      utimesSync(chatPath, new Date(at), new Date(at));
      mkdirSync(join(agentDir, "sova"), { recursive: true });
      writeFileSync(join(agentDir, "sova", "ready-to-land.json"), JSON.stringify({ v: 1, trees: { [`${ID}\n${tree}`]: { branch: BRANCH, commit: git(tree, "rev-parse", "HEAD"), at: Date.now(), explicit: true }, [`${ID}\n${tree2}`]: { branch: SECOND, commit: git(tree2, "rev-parse", "HEAD"), at: Date.now() + 1, explicit: true } } }));
      writeFileSync(join(agentDir, "sova", "web-sessions.json"), JSON.stringify([ID]));
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: "keeper", title: TITLE, dist, api, screens: ["session-tab"], asks: ["ready"], needsContract: "1.34" }, { id: "long", title: LONG_TITLE, dist, api: `${api}/long`, asks: ["ready"], needsContract: "1.34" }] }));
    },
  });
  const { authCookieName } = await import("./auth");
  cookie = { name: authCookieName(s.agentDir), value: s.token, url: s.base };
  await call("POST", "/api/projects", { root: shop }, { cookie: `${cookie.name}=${cookie.value}` });
  browser = await chromium.launch({ executablePath: discoverTourBrowser(), headless: true, env: { ...process.env } });
  if (keptTmpdir === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = keptTmpdir;
}, { timeout: 240_000 });
after(async () => {
  await browser?.close();
  await s?.stop();
  backend?.close();
  if ("cleanup" in temp) temp.cleanup();
});

/** The program's answer changed: it says so with its own key. */
const says = async (a: unknown, id = "keeper") => {
  if (id === "long") longAnswer = a;
  else answer = a;
  let key = "";
  await until("its key", async () => {
    try {
      return !!(key = readFileSync(join(s.agentDir, "sova", "extension-keys", keyFileName(id)), "utf8").trim());
    } catch {
      return false;
    }
  });
  await call("POST", "/api/extensions/read-again", { place: "asks.ready", project: shop }, { "x-sova-token": key });
};
const shot = async (p: Page, name: string) => {
  if (process.env.MQ_UI_SHOTS) await p.screenshot({ path: join(process.env.MQ_UI_SHOTS, `${name}.png`) });
};
async function chat(width: number, dark = false): Promise<Page> {
  const phone = width < 768;
  const ctx = await browser!.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addCookies([cookie]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(20_000);
  await p.goto(`${s.base}/#/s/${encodeURIComponent(chatPath)}`);
  await p.locator(".entry").first().waitFor({ timeout: 25_000 });
  await p.evaluate((t) => void (document.documentElement.dataset.theme = t), dark ? "dark" : "light");
  return p;
}
const row = (p: Page) => p.locator(`.wt-queue-modal .wt-queue-row[data-branch="${BRANCH}"]`);
const openWorktrees = async (p: Page) => {
  await p.locator('button[aria-label^="Worktrees:"]:visible').first().click();
  await row(p).waitFor();
};
const line = (p: Page) => row(p).locator(".list-main [data-caution]");
const reads = (p: Page, want: string) => until(`the line "${want}"`, async () => (await line(p).allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).join("|") === want, 30_000);

const LONG = "2 of 9 promises are broken: the cart keeps its items after signing out, and the total is rounded once per line instead of once at the end, on a phone and on a computer alike";

describe("what an extension says beside Ready to land", { timeout: 300_000, skip }, () => {
  for (const width of [1440, 390])
    test(`at ${width}: a failed answer shows on the row and in Land's confirm, Land stays, Details opens its tab; a passed one isn't repeated`, async () => {
      tab = { label: "Promises", route: "home" };
      await says({ state: "fail", summary: LONG, route: "report/cart" });
      const p = await chat(width);
      await openWorktrees(p);
      await reads(p, `${TITLE}: failed · ${LONG} Details`);
      assert.match(await row(p).innerText(), /Ready to land/i);
      assert.equal(await line(p).locator(".text-warn").innerText(), `${TITLE}: failed`);
      const [box, details] = [(await row(p).boundingBox())!, (await line(p).getByRole("button", { name: `Details from ${TITLE}` }).boundingBox())!];
      assert.ok(details.x >= box.x && details.x + details.width <= box.x + box.width + 0.5, "inside its row");
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await shot(p, `ready-fail-${width}`);

      await row(p).locator("[data-land]").click();
      const confirm = row(p).locator(".wt-queue-confirm");
      assert.equal((await confirm.locator("[data-caution]").innerText()).trim(), `${TITLE}: failed · ${LONG}`);
      assert.equal(await confirm.locator(".button-primary").isEnabled(), true);
      await shot(p, `ready-confirm-${width}`);
      await confirm.getByRole("button", { name: "Not Yet" }).click();

      await line(p).getByRole("button", { name: `Details from ${TITLE}` }).click();
      await p.locator('#session-pane [role="tab"][aria-selected="true"]', { hasText: "Promises" }).waitFor();
      assert.equal(await p.locator(".wt-queue-modal").count(), 0, "the dialog is out of the way");
      await until("its page at the route", async () => (await p.frameLocator("#session-pane iframe").locator("#at").textContent()) === "#/report/cart");
      await shot(p, `ready-details-${width}`);
      await p.getByRole("button", { name: "Close session detail" }).click();

      await says({ state: "pass", summary: "all 9 promises hold" });
      await openWorktrees(p);
      await reads(p, `${TITLE}: passed · all 9 promises hold`);
      assert.equal(await line(p).locator(".text-warn").count(), 0);
      await shot(p, `ready-pass-${width}`);
      await row(p).locator("[data-land]").click();
      await row(p).locator(".wt-queue-confirm").waitFor();
      assert.equal(await row(p).locator(".wt-queue-confirm [data-caution]").count(), 0);
      await p.context().close();
    });

  test("no tab in this chat: Details says so and leaves the dialog; an answer that makes no sense, and an extension that is off, say so; Land stays", async () => {
    tab = {};
    await says({ state: "unsure", summary: "the judge couldn't tell", route: "x" });
    const p = await chat(1440, true);
    await openWorktrees(p);
    await reads(p, `${TITLE}: unsure · the judge couldn't tell Details`);
    await line(p).getByRole("button", { name: `Details from ${TITLE}` }).click();
    await p.getByText(`${TITLE} has no tab in this chat.`).first().waitFor();
    assert.equal(await row(p).count(), 1);
    await says({ state: "held", blockers: 3 });
    await reads(p, `${TITLE}: not checked, its answer made no sense.`);
    await call("POST", "/api/extensions/keeper/off", {}, { cookie: `${cookie.name}=${cookie.value}` });
    await reads(p, `${TITLE}: not checked, it's off.`);
    assert.equal(await row(p).locator("[data-land]").isEnabled(), true);
    await shot(p, "ready-off-dark");
    // The project's own lists say it too.
    await call("POST", "/api/extensions/keeper/on", {}, { cookie: `${cookie.name}=${cookie.value}` });
    await says({ state: "fail", summary: LONG, route: "report/cart" });
    await reads(p, `${TITLE}: failed · ${LONG} Details`);
    await p.context().close();
  });

  test("the Agents board (its rows are the project page's too) and the Merge Queue tab carry the same line; Details there opens the chat with its tab", async () => {
    tab = { label: "Promises", route: "home" };
    await says({ state: "fail", summary: LONG, route: "report/cart" });
    for (const width of [1440, 390]) {
      const p = await chat(width);
      const id = await p.evaluate(async () => ((await (await fetch("/api/projects")).json()) as { projects?: { id: string }[] } & { id: string }[]).projects?.[0]?.id ?? "");
      for (const [view, hash] of [["agents", "#/agents"], ["merge-queue", `#/projects/${id}/merge-queue`]]) {
        await p.goto(`${s.base}/${hash}`);
        const at = p.locator('main [data-caution="fail"]:visible, #main [data-caution="fail"]:visible').first();
        await at.waitFor().catch(async (e) => { await shot(p, "DEBUG"); throw e; });
        assert.match((await at.innerText()).replace(/\s+/g, " "), new RegExp(`^${TITLE}: failed · 2 of 9 promises`));
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        await at.scrollIntoViewIfNeeded();
        await shot(p, `ready-${view}-${width}`);
        await p.getByRole("button", { name: `Details from ${TITLE}` }).first().click();
        await p.locator('#session-pane [role="tab"][aria-selected="true"]', { hasText: "Promises" }).waitFor();
      }
      await p.context().close();
    }
  });

  test("Land All's confirm names each branch with a line that isn't a passed one, with those lines, and holds nothing", async () => {
    tab = {};
    for (const [width, dark] of [[1440, false], [390, false], [1440, true], [390, true]] as const) {
      second = { state: "pass", summary: "all hold" };
      await says({ state: "fail", summary: LONG });
      const p = await chat(width, dark);
      await openWorktrees(p);
      await reads(p, `${TITLE}: failed · ${LONG}`);
      await p.locator(".wt-queue-modal [data-land-all]").click();
      const confirm = p.locator(".wt-land-all-confirm");
      const said = () => confirm.locator("[data-said]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-said"), ...[...e.querySelectorAll("[data-caution]")].map((x) => x.textContent!.trim())]));
      await until("the passed one not named", async () => JSON.stringify(await said()) === JSON.stringify([[BRANCH, `${TITLE}: failed · ${LONG}`]]), 30_000);
      assert.equal(await confirm.locator(".button-primary").isEnabled(), true);
      // It changes while the confirm is open: the lines follow.
      second = { state: "couldnt-run", summary: "no browser on this computer" };
      await says({ state: "fail", summary: LONG });
      await until("both named", async () => JSON.stringify(await said()) === JSON.stringify([[BRANCH, `${TITLE}: failed · ${LONG}`], [SECOND, `${TITLE}: couldn't run · no browser on this computer`]]), 30_000);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await confirm.locator("[data-said]").last().evaluate((el) => el.scrollIntoView({ block: "nearest" }));
      await shot(p, `ready-land-all-${width}${dark ? "-dark" : ""}`);
      await p.context().close();
    }
    second = undefined;
  });

  test("on the Agents board an 80-character title is cut, never what the extension says of the branch", async () => {
    try {
      for (const [a, state] of [[{ state: "fail", summary: LONG }, "failed"], [{ state: "couldnt-run", summary: LONG }, "couldn't run"], [{ nonsense: 1 }, "not checked"]] as const) {
        await says(a, "long");
        for (const [width, dark] of [[1440, false], [390, false], [1440, true], [390, true]] as const) {
          const p = await chat(width, dark);
          await p.goto(`${s.base}/#/agents`);
          const why = p.locator(".psess-why[data-caution]:visible", { hasText: LONG_TITLE }).filter({ hasText: state }).first();
          await why.waitFor();
          let last: { ok: boolean } | undefined;
          const measure = () => why.evaluate((el, word) => {
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
              const i = n.textContent!.indexOf(word);
              if (i < 0) continue;
              const range = document.createRange();
              range.setStart(n, i);
              range.setEnd(n, i + word.length);
              const box = el.getBoundingClientRect();
              // A wrap can leave an empty box at the end of a line.
              const rects = [...range.getClientRects()].filter((r) => r.width > 0);
              return { ok: rects.length > 0 && rects.every((r) => r.bottom <= box.bottom + 1 && r.right <= box.right + 1), attached: el.isConnected, box: box.toJSON() as unknown, rects: rects.map((r) => r.toJSON() as unknown) };
            }
            return { ok: false, text: el.textContent };
          }, state);
          // A refresh of the list may have drawn the line anew meanwhile: then it is measured again.
          const shown = await until(`"${state}" in sight at ${width}`, async () => (last = await measure()).ok, 5_000).then(() => true, () => false);
          assert.ok(shown, `${state} at ${width}: ${JSON.stringify(last)}`);
          assert.equal(await why.getAttribute("title").then((t) => t!.startsWith(`${LONG_TITLE}: ${state}`)), true, "its whole line on hover");
          // For the picture, in one step: a list that refreshes draws the line anew, and it need never hold still.
          await why.evaluate((el) => el.scrollIntoView({ block: "nearest" }));
          if (state !== "couldn't run") await shot(p, `ready-long-title-${state.replace(" ", "-")}-${width}${dark ? "-dark" : ""}`);
          await p.context().close();
        }
      }
    } finally {
      await says({}, "long");
    }
  });

  test("Land, with a failed answer beside it, lands the branch as ever", async () => {
    await says({ state: "fail", summary: "2 of 9 promises are broken" });
    const tip = git(shop, "rev-parse", BRANCH);
    const p = await chat(1440);
    await openWorktrees(p);
    await reads(p, `${TITLE}: failed · 2 of 9 promises are broken`);
    await row(p).locator("[data-land]").click();
    await row(p).locator(".wt-queue-confirm .button-primary").click();
    await until("the branch on master", async () => git(shop, "merge-base", tip, "master") === tip, 90_000);
    await p.context().close();
  });
});
