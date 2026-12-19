// The Settings change card in a real transcript, in Chrome (components/SettingsToolCardLazy.tsx): its code loads only
// when a row draws one, and until it comes the row holds a placeholder at the card's estimated height, so the first
// card shows with no layout jump: the row after it stays where it was when the card replaces the placeholder.
// The card's code is held back (page.route) so the placeholder is seen; each card shape is measured at desktop and
// phone width against settingsCardEstimate. A failed load says so; Try Again imports the code afresh, draws the card
// and puts focus on its title.
// For now its own file: it folds into the one Chrome file for the Settings kit and frame when that is written.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { SettingsCardView, SettingsToolDetails } from "../shared/project-settings";
import { formsBrowser, until } from "./forms-browser.test.helper";

const h = formsBrowser({ width: 1440, height: 960 });

const kept = (n: number) => Array.from({ length: n }, (_, i) => ({ field: `field${i}`, label: `A setting ${i + 1}`, from: false, to: true, fromText: "Off", toText: "On" }));
const card = (over: Partial<SettingsCardView>): SettingsCardView =>
  ({ id: "sw_1", kind: "sova", place: "Sova-wide", state: "waiting", title: "Turn on the review desk", why: "You asked for a second look at each branch.", by: { kind: "project-overseer" }, createdAt: new Date().toISOString(), kept: kept(2), files: [], grants: [], lands: null, diff: "", fingerprint: "f1", ...over }) as SettingsCardView;

const grant = { key: "g1", setting: "experimental" as never, what: "lets chats run unattended" };
const file = (path: string) => ({ setting: "profiles" as never, path, change: "changed" as const, summary: "A profile" });
/** Each shape a transcript can carry (its details, as the tool result records them), and the widths it is measured at. */
const SHAPES: { name: string; details: SettingsToolDetails; widths: number[] }[] = [
  { name: "a Sova-wide card: why, where, one row", details: { kind: "settings-card", projectId: null, card: card({ kept: kept(1) }), appliedNow: [] }, widths: [1440, 390] },
  { name: "three rows and a grant, no why", details: { kind: "settings-card", projectId: null, card: card({ why: "", kept: kept(3), grants: [grant] }), appliedNow: [] }, widths: [1440, 390] },
  // On a phone its words wrap (the foot's hint, the commit line), which no estimate from the details can know.
  { name: "a project's files", details: { kind: "settings-card", projectId: "p1", card: card({ id: "sc_1", kind: undefined, place: undefined, kept: [], lands: "main in /srv/app", files: [file(".sova/profiles/a.md"), file(".sova/profiles/b.md")] }), appliedNow: [] }, widths: [1440] },
  { name: "applied at once", details: { kind: "settings-card", projectId: "p1", card: null, appliedNow: [0, 1].map((i) => ({ id: `h${i}`, at: new Date().toISOString(), field: `field${i}`, from: false, to: true, by: { kind: "project-overseer" as const } })) }, widths: [1440] },
];

/** A chat whose transcript has a question, the sova_settings call with `details`, and an answer after it. */
function seed(agentDir: string, details: SettingsToolDetails): string {
  const sid = randomUUID();
  const now = Date.now();
  const iso = (k: number) => new Date(now - 60_000 + k * 1000).toISOString();
  const cwd = join(agentDir, "proj");
  const dir = join(agentDir, "sessions", `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`);
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const path = join(dir, `${iso(0).replace(/[:.]/g, "-")}_${sid}.jsonl`);
  let parent: string | null = null;
  const lines: unknown[] = [{ type: "session", version: 3, id: sid, timestamp: iso(0), cwd }];
  const msg = (k: number, message: unknown) => {
    const id = `e${k}`;
    lines.push({ type: "message", message: { ...(message as object), timestamp: now - 50_000 + k * 1000 }, id, parentId: parent, timestamp: iso(k) });
    parent = id;
  };
  msg(1, { role: "user", content: [{ type: "text", text: "Turn on the review desk." }] });
  msg(2, { role: "assistant", content: [{ type: "toolCall", id: "call_1", name: "sova_settings", arguments: {} }] });
  msg(3, { role: "toolResult", toolCallId: "call_1", toolName: "sova_settings", content: [{ type: "text", text: "Prepared a card." }], details, isError: false });
  msg(4, { role: "assistant", content: [{ type: "text", text: "The card waits for your Apply." }] });
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

describe("the Settings change card in a browser", { timeout: 180_000, skip: h.skip }, () => {
  test("the first card shows with no layout jump: its placeholder holds the card's height, at desktop and phone width", async () => {
    const { page, s } = h;
    const jumps: string[] = [];
    for (const { name, details, widths } of SHAPES) {
      const path = seed(s.agentDir, details);
      for (const width of widths) {
        await page.setViewportSize({ width, height: width > 500 ? 960 : 844 });
        // A fresh page each time: the card's code is not loaded yet, and is held back until released.
        let release!: () => void;
        const held = new Promise<void>((r) => (release = r));
        await page.route(/SettingsChangeCard[^/]*\.js$/, async (route) => {
          await held;
          await route.continue();
        });
        await page.goto("about:blank");
        await page.goto(`${s.base}/#/s/${encodeURIComponent(path)}`);
        const pending = page.locator("[data-settings-card-pending]");
        await pending.waitFor({ timeout: 30_000 });
        const after = page.getByText("The card waits for your Apply.").last();
        await after.waitFor();
        // How far below the card's row the row after it sits: unchanged when the card replaces its placeholder.
        const gap = async (row: typeof pending) => Math.round((await after.boundingBox())!.y - (await row.boundingBox())!.y);
        const placeholder = Math.round((await pending.boundingBox())!.height);
        const before = await gap(pending);
        release();
        const drawn = page.locator("[data-settings-card]");
        await drawn.waitFor({ timeout: 30_000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const real = Math.round((await drawn.boundingBox())!.height);
        const moved = (await gap(drawn)) - before;
        await page.unroute(/SettingsChangeCard[^/]*\.js$/);
        // A pixel or two of rounding is no jump; the old estimate (104 + 44 a row) moved the next row 73 to 108 px.
        if (Math.abs(moved) > 4) jumps.push(`${name} at ${width}px: placeholder ${placeholder}, card ${real}, the next row moved ${moved}px`);
      }
    }
    assert.deepEqual(jumps, []);
  });

  test("a failed load offers Try Again; Try Again imports the card's code afresh, draws the card and focuses its title", async () => {
    const { page, s } = h;
    await page.setViewportSize({ width: 1440, height: 960 });
    const path = seed(s.agentDir, SHAPES[0]!.details);
    // The card's code can't be fetched until the failure shows; then it can, and only Try Again may ask for it.
    let failing = true;
    let asked = 0;
    await page.route(/SettingsChangeCard[^/]*\.js$/, (route) => (failing ? route.abort() : (asked++, route.continue())));
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/s/${encodeURIComponent(path)}`);
    await page.locator("[data-settings-card-failed]").waitFor({ timeout: 30_000 });
    assert.equal(await page.locator("[data-settings-card]").count(), 0, "no card while its code failed");
    failing = false;
    await page.waitForTimeout(500);
    assert.equal(asked, 0, "nothing asks for the code again on its own");
    await page.locator("[data-settings-card-retry]").click();
    const drawn = page.locator("[data-settings-card]");
    await drawn.waitFor({ timeout: 30_000 });
    assert.ok(asked >= 1, "Try Again asked for the card's code again");
    assert.equal(await page.locator("[data-settings-card-failed]").count(), 0);
    await until("focus lands on the card's title", () => drawn.locator(".card-title").evaluate((el) => el === document.activeElement), 5_000, () => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) ?? "none"));
    await page.unroute(/SettingsChangeCard[^/]*\.js$/);
  });
});

describe("Settings: a link inside a screen switches screens and takes focus into the new panel", { timeout: 180_000, skip: h.skip }, () => {
  test("Accounts' Open Models link opens Models with focus on the new screen's heading", async () => {
    const { page, s } = h;
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/accounts/deepseek`);
    const panel = page.locator("#settings-panel-accounts");
    await panel.waitFor({ timeout: 30_000 });
    // DeepSeek is turned off in Models: its key row then carries the link, which calls openSettings("models") with no section.
    const policy = (await page.evaluate(async () => (await fetch("/api/settings/models")).json())) as { disabledProviders: string[] };
    const saved = policy.disabledProviders;
    try {
      const put = await page.evaluate(
        async (p) => {
          const r = await fetch("/api/settings/models", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
          return { ok: r.ok, status: r.status, text: await r.text() };
        },
        { ...policy, disabledProviders: [...saved, "deepseek"] },
      );
      assert.ok(put.ok, `couldn't turn DeepSeek off in Models: ${put.status} ${put.text}`);
      await page.goto("about:blank");
      await page.goto(`${s.base}/#/settings/accounts/deepseek`);
      await panel.waitFor({ timeout: 30_000 });
      const link = panel.getByRole("button", { name: "Open Models" });
      await link.waitFor({ timeout: 15_000 });
      await link.click();
      await page.locator("#settings-panel-models").waitFor({ timeout: 30_000 });
      await until(
        "focus is on the Models heading inside its panel",
        () =>
          page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            return a?.id === "settings-page-title-models" && !!a.closest("#settings-panel-models");
          }),
        5_000,
        () =>
          page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            return `${a?.tagName}#${a?.id ?? ""} in ${a?.closest(".settings-panel")?.id ?? "no panel"}`;
          }),
      );
    } finally {
      if (!page.url().startsWith(s.base)) await page.goto(s.base);
      await page.evaluate(
        async ([p, list]) => {
          await fetch("/api/settings/models", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(p as object), disabledProviders: list }) });
        },
        [policy, saved] as const,
      );
    }
  });
});

describe("Settings: a find-box item hit brings its row into view and focuses it", { timeout: 180_000, skip: h.skip }, () => {
  test("'Reset Alignment to Defaults' opens Alignment, scrolls the reset row into view and focuses its button", async () => {
    const { page, s } = h;
    await page.setViewportSize({ width: 900, height: 500 });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/alignment`);
    const panel = page.locator("#settings-panel-alignment");
    await panel.waitFor({ timeout: 30_000 });
    const row = panel.locator('[data-item="alignment.reset"]');
    const button = row.getByRole("button", { name: "Reset Alignment to Defaults" });
    await button.waitFor({ timeout: 30_000 });
    const before = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>("#settings-panel-alignment")!;
      const r = p.querySelector<HTMLElement>('[data-item="alignment.reset"]')!.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      return { scrollTop: p.scrollTop, rowTop: r.top, rowBottom: r.bottom, panelTop: b.top, panelBottom: b.bottom };
    });
    assert.ok(before.rowBottom > before.panelBottom + 1, `the reset row is already inside the panel (${JSON.stringify(before)}): the scroll wouldn't show`);
    // The find box: `/`, type the hit's words, Enter on the one match.
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 15_000 });
    await box.fill("Reset Alignment to Defaults");
    await until("the find box lists the reset action", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000, () => page.locator(".settings-find-option").allTextContents().then((t) => JSON.stringify(t)));
    await page.keyboard.press("Enter");
    await until(
      "focus is on the reset's button and its row is inside the panel",
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          if (!p) return false;
          const row = p.querySelector<HTMLElement>('[data-item="alignment.reset"]');
          const a = document.activeElement as HTMLElement | null;
          if (!row || !a || !row.contains(a)) return false;
          const r = row.getBoundingClientRect();
          const b = p.getBoundingClientRect();
          return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const row = p?.querySelector<HTMLElement>('[data-item="alignment.reset"]');
          const a = document.activeElement as HTMLElement | null;
          return `panel ${p?.id ?? "none"} scrollTop ${p?.scrollTop}; active ${a?.tagName} "${(a?.textContent ?? "").trim().slice(0, 40)}" in row ${!!row && !!a && row.contains(a)}`;
        }),
    );
    const after = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>("#settings-panel-alignment")!;
      const r = p.querySelector<HTMLElement>('[data-item="alignment.reset"]')!.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      const row = p.querySelector<HTMLElement>('[data-item="alignment.reset"]')!;
      const a = document.activeElement as HTMLElement | null;
      return { scrollTop: p.scrollTop, rowTop: r.top, rowBottom: r.bottom, panelTop: b.top, panelBottom: b.bottom, focused: a?.tagName, inRow: !!a && (a === row || row.contains(a)), text: (a?.textContent ?? "").trim() };
    });
    assert.ok(after.scrollTop > before.scrollTop, `the panel didn't scroll to the row (${before.scrollTop} -> ${after.scrollTop})`);
    assert.ok(after.inRow, `focus isn't on the reset row (${after.focused} "${after.text}")`);
    assert.match(after.text, /^Reset Alignment to Defaults/);
  });
});
