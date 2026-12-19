// Run: pnpm test:int -- server/merge-queue-user-action.integration.test.ts
// Merge Queue's user-action chunks (scripts/user-action-imports.json) are not requested when the screen opens, and
// each is requested after its click: ./MergeQueueProposed after staging an edit, ./FolderViewer after Open Folder,
// ./MergeQueueClickParts after picking a landing choice (both the editor and the Settings view import it),
// ./merge-queue-actions and ../merge-queue-writes after Save on This Computer.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser();
const skip = h.skip;
let projectId = "";
let page: Page;

type Manifest = { graph: Record<string, { modules?: string[] }> };

before(async () => {
  if (!h.s) return;
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "mq-ua-"));
  mkdirSync(join(root, ".sova", "playbook-config", "review"), { recursive: true });
  writeFileSync(join(root, "README.md"), "# Queue UA\n");
  writeFileSync(join(root, ".sova", "playbook-config", "review", "PLAYBOOK.md"), "# Review\n");
  writeFileSync(
    join(root, ".sova", "project.json"),
    JSON.stringify(
      { version: 1, merge: { target: "master", push: false, review: ".sova/playbook-config/review", checks: [{ id: "unit", label: "Unit tests", run: ["true"], timeout: 600, rerun: false }] } },
      null,
      2,
    ),
  );
  const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.email=t@example.invalid", "-c", "user.name=t", "commit", "-qm", "init");
  const r = await fetch(`${h.s.base}/api/projects`, {
    method: "POST",
    headers: { "x-sova-token": h.s.token, "content-type": "application/json" },
    body: JSON.stringify({ root, name: "QueueUA" }),
  });
  assert.equal(r.status, 201, "the scratch project registers");
  projectId = ((await r.json()) as { project: { id: string } }).project.id;
  page = h.page;
});

describe("Merge Queue's user-action chunks load only after their click", { timeout: 240_000, skip }, () => {
  test("open requests none of them; staging, Open Folder, picking a landing choice and Save on This Computer load each", async () => {
    const { s } = h;
    const manifest = (await (await fetch(`${s.base}/assets/sova-chunks.json`)).json()) as Manifest;
    const chunkOf = (module: string): string[] =>
      Object.entries(manifest.graph)
        .filter(([, n]) => (n.modules ?? []).includes(module))
        .map(([file]) => file);
    const chunks = {
      folder: chunkOf("src/components/FolderViewer.tsx"),
      click: chunkOf("src/components/MergeQueueClickParts.tsx"),
      proposed: chunkOf("src/components/MergeQueueProposed.tsx"),
      actions: chunkOf("src/lib/merge-queue-actions.ts"),
      writes: chunkOf("src/lib/merge-queue-writes.ts"),
    };
    for (const [name, files] of Object.entries(chunks)) assert.ok(files.length > 0, `${name}: its chunk is in the build manifest`);
    const requested: string[] = [];
    page.on("request", (r) => requested.push(new URL(r.url()).pathname));
    const loaded = (files: string[]) => files.some((f) => requested.includes(f));

    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/merge-queue/${projectId}`);
    const dialog = page.locator('[role="dialog"]:has(#settings-foot-status)');
    await dialog.getByRole("heading", { name: "Merge Queue", exact: true }).waitFor({ timeout: 30_000 });
    await page.locator('[data-item="merge-queue.checks#caption"]').waitFor({ state: "visible", timeout: 20_000 });

    assert.equal(loaded(chunks.folder), false, "./FolderViewer is not requested on open");
    assert.equal(loaded(chunks.click), false, "./MergeQueueClickParts is not requested on open");
    assert.equal(loaded(chunks.proposed), false, "./MergeQueueProposed is not requested on open");
    assert.equal(loaded(chunks.actions), false, "./merge-queue-actions is not requested on open");
    assert.equal(loaded(chunks.writes), false, "../merge-queue-writes is not requested on open");

    // Stage an edit: the Proposed changes panel opens -> ./MergeQueueProposed.
    await dialog.locator('[data-item="merge-queue.squash"] label.toggle').click();
    await until("./MergeQueueProposed after staging a project-file edit", async () => loaded(chunks.proposed));

    // Open the review instructions folder -> ./FolderViewer.
    await dialog.locator('button[data-item="merge-queue.review-kit#open-folder"]').click();
    await until("./FolderViewer after Open Folder", async () => loaded(chunks.folder));
    await dialog.locator('button[data-item="merge-queue.review-kit#open-folder"]').click();

    // Pick a landing choice: the Keep it panel opens -> ./MergeQueueClickParts.
    await dialog.locator('[data-item="merge-queue.land#github-pr"]').click();
    await until("./MergeQueueClickParts after picking a landing choice", async () => loaded(chunks.click));

    // Save on This Computer: the action and its write load -> ./merge-queue-actions and ../merge-queue-writes.
    await dialog.locator('[data-item="merge-queue.land-here#save"] button').click();
    await until("./merge-queue-actions after Save on This Computer", async () => loaded(chunks.actions));
    await until("../merge-queue-writes after Save on This Computer", async () => loaded(chunks.writes));
  });
});
