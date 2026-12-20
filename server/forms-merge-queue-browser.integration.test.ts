// Run: pnpm test:int -- server/forms-merge-queue-browser.integration.test.ts
// Settings → Merge Queue in a real browser (Chrome, the Forms in a browser group): the screen's own confirm
// commits through the live screen (one POST with today's body); a refused save shows its reason in Sova's words;
// the turn-off confirm takes focus and Escape closes only it (MQ-020); a failed reload read draws one banner with no
// raw server text; no projects and a projects read failure finish reading and show only the project bar; an
// unreadable project offers "Open Its Merge Queue".
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, beforeEach, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();
const skip = h.skip;
let page: Page;
let s: typeof h.s;
let projectId = "";
let root = "";

before(async () => {
  if (skip) return;
  ({ page, s } = h);
  root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "mq-browser-"));
  mkdirSync(join(root, ".sova"), { recursive: true });
  writeFileSync(join(root, "README.md"), "# Merge Queue Browser\n");
  writeFileSync(
    join(root, ".sova", "project.json"),
    JSON.stringify(
      { version: 1, merge: { target: "master", push: false, checks: [{ id: "unit", label: "Unit tests", run: ["true"], timeout: 600, rerun: false }] } },
      null,
      2,
    ),
  );
  const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { stdio: "ignore" });
  git("init", "-q");
  git("symbolic-ref", "HEAD", "refs/heads/master");
  git("add", "-A");
  git("-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-qm", "init");
  const r = await fetch(`${s.base}/api/projects`, {
    method: "POST",
    headers: { "x-sova-token": s.token, "content-type": "application/json" },
    body: JSON.stringify({ root, name: "MergeQueueBrowser" }),
  });
  assert.equal(r.status, 201, "the scratch project registers");
  projectId = ((await r.json()) as { project: { id: string } }).project.id;
});

beforeEach(async () => {
  if (skip) return;
  const headers = { "x-sova-token": s.token, "content-type": "application/json" };
  const base = `${s.base}/api/merge-queue/projects/${projectId}`;
  await fetch(`${base}/land-how/override`, { method: "DELETE", headers });
  await fetch(`${base}/scan/override`, { method: "DELETE", headers });
  await fetch(`${base}/models`, { method: "PUT", headers, body: JSON.stringify({ review: null, thread: null }) });
  await fetch(`${base}/switch`, { method: "POST", headers, body: JSON.stringify({ on: true }) });
});

const dialog = () => page.locator('[role="dialog"]:has(#settings-foot-status)');
const panel = () => page.locator("#settings-panel-merge-queue");
const openScreen = async (hash: string): Promise<void> => {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/${hash}`);
  await dialog().waitFor({ timeout: 30_000 });
  await panel().locator(".settings-page-title").waitFor({ timeout: 30_000 });
};
const openProject = async (): Promise<void> => {
  await openScreen(`merge-queue/${projectId}`);
  await panel().locator('[data-item="merge-queue.checks#caption"]').waitFor({ timeout: 25_000 });
};

describe("Settings → Merge Queue in the browser", { timeout: 240_000, skip }, () => {
  test("the project picker and landing cards use all the space not taken by Proposed changes", async () => {
    await openProject();
    const bounds = () => panel().evaluate((el) => {
      const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
      return {
        width: innerWidth,
        available: box(".settings-page").width,
        project: box(".mqs-project select").width,
        card: box(".mq-landhow .choice").width,
        proposed: box('[data-section="proposed"]').width,
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    const toggle = panel().locator('[data-item="merge-queue.squash"] label.toggle');
    for (const width of [1440, 900, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const m = await bounds();
      assert.equal(m.width, width);
      assert.equal(m.proposed, 0);
      assert.equal(m.overflow, 0);
      for (const w of [m.card, m.project]) assert.ok(Math.abs(m.available - w) <= 1, `no unused column: ${JSON.stringify(m)}`);
      await toggle.click();
      await panel().locator(".mq-proposed").waitFor();
      const staged = await bounds();
      assert.equal(staged.overflow, 0);
      assert.ok(staged.proposed > 0);
      if (width === 1440) assert.ok(staged.card + staged.proposed <= m.available, "space for a separate summary");
      else assert.equal(staged.card, m.card, "a stacked summary leaves the form full width");
      await toggle.click();
      await panel().locator(".mq-proposed").waitFor({ state: "hidden" });
    }
    await page.setViewportSize({ width: 1440, height: 960 });
  });

  test("Confirm the save sends one request with today's body and commits the merge section", async () => {
    await openProject();
    const before = Number(execFileSync("git", ["-C", root, "rev-list", "--count", "master"], { encoding: "utf8" }).trim());
    const posts: { body: unknown }[] = [];
    const onRequest = (r: import("playwright-core").Request) => {
      if (r.method() === "POST" && r.url().endsWith(`/api/merge-queue/projects/${projectId}/settings`)) posts.push({ body: r.postDataJSON() });
    };
    page.on("request", onRequest);
    try {
      await panel().locator('[data-item="merge-queue.squash"] label.toggle').click();
      await panel().locator('[data-item="merge-queue.save-project"]').waitFor({ state: "visible", timeout: 10_000 });
      await panel().locator('[data-item="merge-queue.save-project"] button').first().click();
      await panel().locator('[data-item="merge-queue.save-project#confirm"]').waitFor({ state: "visible", timeout: 10_000 });
      await panel().locator('[data-item="merge-queue.save-project#confirm"]').getByRole("button", { name: /^(Save to master|Push a Branch)$/ }).click();
      await until("the save reports its outcome", async () => ((await panel().locator('[data-item="merge-queue.save-project#outcome"]').textContent()) ?? "").includes("Saved to master as"));
      assert.equal(posts.length, 1, "confirming sends exactly one settings save");
      assert.deepEqual(posts[0]?.body, { changes: { squash: true }, confirm: true }, "today's body: only the changed values, confirmed");
      const after = Number(execFileSync("git", ["-C", root, "rev-list", "--count", "master"], { encoding: "utf8" }).trim());
      assert.equal(after, before + 1, "the merge section committed as one commit on the target");
      const def = JSON.parse(execFileSync("git", ["-C", root, "show", "master:.sova/project.json"], { encoding: "utf8" })) as { merge?: { squash?: boolean } };
      assert.equal(def.merge?.squash, true, "the target's project file holds the saved value");
    } finally {
      page.off("request", onRequest);
    }
  });

  test("a refused save shows its reason in Sova's words, never raw JSON, and it survives a re-read", async () => {
    await openProject();
    // An override to clear later, so a real re-read (Clear Override's reload) happens after the failed save.
    await panel().locator('[data-item="merge-queue.land#push-branch"]').click();
    await panel().locator('[data-item="merge-queue.land-here#save"]').waitFor({ state: "visible", timeout: 10_000 });
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/merge-queue/projects/${projectId}/land-how`) && r.request().method() === "PUT");
    await panel().locator('[data-item="merge-queue.land-here#save"] button').click();
    await saved;
    await until("the override saved", async () => ((await panel().innerText()).includes("on this computer, from the next Land.")));
    const refusal = "Commit or discard the edit in the project folder first. Nothing was saved.";
    const route = (r: import("playwright-core").Route) => r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid-request", message: refusal } }) });
    await page.route(`**/api/merge-queue/projects/${projectId}/settings`, route);
    try {
      await panel().locator('[data-item="merge-queue.delete-branches"] label.toggle').click();
      await panel().locator('[data-item="merge-queue.save-project"] button').first().click();
      await panel().locator('[data-item="merge-queue.save-project#confirm"]').waitFor({ state: "visible", timeout: 10_000 });
      await panel().locator('[data-item="merge-queue.save-project#confirm"]').getByRole("button", { name: /^(Save to master|Push a Branch)$/ }).click();
      await until("the refusal shows in Sova's words", async () => ((await panel().innerText()).includes(refusal)));
      const text = await panel().innerText();
      assert.equal(text.includes('"error"'), false, "no raw JSON on screen");
      assert.equal(text.includes("invalid-request"), false, "no raw error code on screen");
      const clear = page.waitForResponse((r) => r.url().endsWith(`/api/merge-queue/projects/${projectId}/land-how/override`) && r.request().method() === "DELETE");
      const reread = page.waitForResponse((r) => r.url().includes("/api/project-services/merge.status"));
      await panel().locator('[data-item="merge-queue.land-here#clear"] button').click();
      await clear;
      await reread;
      await until("the refusal survives a re-read", async () => ((await panel().innerText()).includes(refusal)));
      assert.equal(await panel().locator('[role="alert"]').count(), 1, "one save-error banner after the re-read");
    } finally {
      await page.unroute(`**/api/merge-queue/projects/${projectId}/settings`, route);
    }
  });

  test("the turn-off confirm takes focus and Escape closes only the confirm, leaving Settings open", async () => {
    await openProject();
    const route = (r: import("playwright-core").Route) =>
      r.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "needs-confirm", message: "1 branch in line", inLine: { waiting: 1, checking: 0, branches: ["feat/x"], openRequests: [] } } }),
      });
    await page.route(`**/api/merge-queue/projects/${projectId}/switch`, route);
    try {
      await panel().locator('[data-item="merge-queue.on"] label.toggle').click();
      await panel().locator('[data-item="merge-queue.on#confirm"]').waitFor({ state: "visible", timeout: 10_000 });
      await until("focus lands on the confirm's Cancel", async () => page.evaluate(() => document.activeElement?.getAttribute("data-item") === "merge-queue.on#cancel-off"));
      await page.keyboard.press("Escape");
      await until("Escape closes the confirm", async () => (await panel().locator('[data-item="merge-queue.on#confirm"]').count()) === 0);
      assert.equal(await dialog().isVisible(), true, "Settings stays open after Escape on the confirm");
      assert.equal(await panel().locator('[data-item="merge-queue.on"] input[type="checkbox"]').isChecked(), true, "the switch stays on");
    } finally {
      await page.unroute(`**/api/merge-queue/projects/${projectId}/switch`, route);
    }
  });

  test("a failed reload read draws one banner in Sova's words, with no raw server text", async () => {
    await openProject();
    // Save a computer override, then fail the queue read the Clear Override's reload makes.
    await panel().locator('[data-item="merge-queue.land#push-branch"]').click();
    await panel().locator('[data-item="merge-queue.land-here#save"]').waitFor({ state: "visible", timeout: 10_000 });
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/merge-queue/projects/${projectId}/land-how`) && r.request().method() === "PUT");
    await panel().locator('[data-item="merge-queue.land-here#save"] button').click();
    await saved;
    await until("the override saved", async () => ((await panel().innerText()).includes("on this computer, from the next Land.")));
    const failing = (r: import("playwright-core").Route) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom-reload-raw" }) });
    await page.route("**/api/project-services/merge.status", failing);
    try {
      const clear = page.waitForResponse((r) => r.url().endsWith(`/api/merge-queue/projects/${projectId}/land-how/override`) && r.request().method() === "DELETE");
      await panel().locator('[data-item="merge-queue.land-here#clear"] button').click();
      await clear;
      await until("the read-failed banner shows", async () => ((await panel().innerText()).includes("Couldn't read this project's merge queue.")));
      const text = await panel().innerText();
      assert.equal(text.includes("boom-reload-raw"), false, "no raw server reason on screen");
      assert.equal(await panel().locator('[role="alert"]').count(), 1, "one alert, not two");
      assert.equal(await panel().locator(".banner").count(), 1, "one banner");
      assert.equal(await panel().locator('[data-item="frame:merge-queue#load-error"]').count(), 1, "one load-error mark");
      assert.equal(await dialog().isVisible(), true, "Settings stays open");
    } finally {
      await page.unroute("**/api/project-services/merge.status", failing);
    }
  });

  test("no projects and a projects read failure finish reading and show only the project bar", async () => {
    const empty = (r: import("playwright-core").Route) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ projects: [] }) });
    const mergeStatus: string[] = [];
    const onRequest = (r: import("playwright-core").Request) => {
      if (r.url().includes("/api/project-services/merge.status")) mergeStatus.push(r.url());
    };
    page.on("request", onRequest);
    await page.route(/\/api\/projects$/, empty);
    try {
      await openScreen("merge-queue");
      await until(
        "the empty screen finishes reading",
        async () =>
          page.evaluate(() => {
            const p = document.querySelector("#settings-panel-merge-queue .settings-page");
            return !!p && !p.matches('[aria-busy="true"]') && !p.querySelector('[aria-busy="true"]') &&
              !p.querySelector('[data-item="frame:merge-queue#loading"]') && !/Not read yet\./.test(p.textContent ?? "");
          }),
        15_000,
        () =>
          page.evaluate(() => {
            const panelEl = document.querySelector("#settings-panel-merge-queue");
            const p = panelEl?.querySelector(".settings-page");
            return `page=${!!p} busy=${p ? !!p.querySelector('[aria-busy="true"]') : "?"} text=${(panelEl?.textContent ?? "").replace(/\s+/g, " ").slice(0, 240)}`;
          }),
      );
      const text = await panel().innerText();
      assert.match(text, /No projects yet\. Add one on the Projects page and its queue shows here\./);
      assert.equal(await panel().locator('[data-section="landing"]').count(), 0, "no settings sections without a project");
      assert.equal(mergeStatus.length, 0, "no queue read without a project");
    } finally {
      await page.unroute(/\/api\/projects$/, empty);
    }
    const failing = (r: import("playwright-core").Route) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom-projects-raw" }) });
    await page.route(/\/api\/projects$/, failing);
    try {
      await openScreen("merge-queue");
      await until("the failed projects screen finishes reading", async () => ((await panel().innerText()).includes("Couldn't read the projects.")));
      const text = await panel().innerText();
      assert.match(text, /Couldn't read the projects\./);
      assert.equal(text.includes("boom-projects-raw"), false, "no raw projects failure reason");
      assert.equal(await panel().locator('[data-section="landing"]').count(), 0, "no settings sections when the projects read failed");
    } finally {
      await page.unroute(/\/api\/projects$/, failing);
      page.off("request", onRequest);
    }
  });

  test("an unreadable project offers Open Its Merge Queue", async () => {
    const view = {
      project: projectId,
      root,
      target: "master",
      batch: 1,
      state: "idle",
      checks: "declared",
      review: false,
      served: false,
      invalid: "boom-invalid-raw",
      heads: { target: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b", hasOrigin: false },
      at: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
    };
    const route = (r: import("playwright-core").Route) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ v: 1, verb: "merge.status", project: root, ok: true, merge: { view } }) });
    await page.route("**/api/project-services/merge.status", route);
    try {
      await openScreen(`merge-queue/${projectId}`);
      await panel().getByRole("link", { name: "Open Its Merge Queue", exact: true }).waitFor({ state: "visible", timeout: 20_000 });
      const href = await panel().getByRole("link", { name: "Open Its Merge Queue", exact: true }).getAttribute("href");
      assert.ok(href && href.includes(projectId), "the link opens this project's merge queue tab");
      const text = await panel().innerText();
      assert.match(text, /This project's \.sova\/project\.json can't be read, so its queue settings are unavailable\./);
      assert.equal(text.includes("boom-invalid-raw"), false, "no raw invalid reason");
    } finally {
      await page.unroute("**/api/project-services/merge.status", route);
    }
  });
});
