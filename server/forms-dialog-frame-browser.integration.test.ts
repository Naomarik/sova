// Run: pnpm test:int -- server/forms-dialog-frame-browser.integration.test.ts
// THE one Chrome file for the Settings frame and the kit (design J): one built app, one harmonic server,
// one Chrome start, one page. It holds what only a real browser lays out or focuses:
// - the frame's layout: one height across screens, never scrollable itself; a long list scrolls alone and
//   a switch's hidden box sits on its row (the frame-scroll bug: a hidden input anchored to the dialog);
// - keyboard access: rail arrows, Tab order, `/`, arrows in the find box, Esc closes the box then the dialog;
// - the panel's one scroller: a section link focuses the section's heading, an item hit (a find pick, e.g.
//   the reset) scrolls its row into view and focuses it; a bad section link opens the screen with its notice;
// - the find box's facts: read when it opens, guarding the entries it lists;
// - the phone sheet: one sideways rail strip, nothing scrolls sideways, every target on all 22 screens at
//   least 44 px;
// - one real save smoke: a staged switch saves with Save Changes (one PUT to its route, the changed key, siblings
//   unchanged), an at-once switch saves itself (one PUT to its own route with only its one key), both survive a
//   reload; an invalid staged branch name keeps the text, goes aria-invalid, disables Save and writes nothing;
// - the kit's card grid titles wrap a long unbroken name, clamp to two lines and stay clear of the selected card's
//   check mark; Keyboard's Delete Set confirm takes its own full-width row below the set actions;
// - waits on events, never fixed sleeps (a held chunk gates the slow-screen pick; Playwright's clock advances the
//   give-up window);
// - a link inside a screen that switches screens moves focus into the new panel;
// - the Settings change card: its placeholder holds the card's height (no layout jump at desktop and phone),
//   and a failed load's Try Again imports the card's code afresh, draws it and focuses its title;
// - typing: every control kind the declarations use keeps its element, focus and keys, and across a server push
//   (the kit's rows on Alignment; the other kinds on the typing fixture page).
// Waits on events, never fixed sleeps. In the "forms" group (scripts/test-groups.mjs).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test, before } from "node:test";
import type { SettingsCardView, SettingsToolDetails } from "../shared/project-settings";
import { settingsList } from "../shared/settings/index";
import { TYPING_FIXTURE_CASES, TYPING_FIXTURE_NO_SECTION_HIT } from "./typing-fixture/data";
import { typingFixtureBundle } from "./typing-fixture-build.test.helper";
import { formsBrowser, keepsFocus, until } from "./forms-browser.test.helper";
import type { Locator, Page } from "playwright-core";

const h = formsBrowser({ width: 1440, height: 960 });
const skip = h.skip;
let page: Page;
let s: typeof h.s;
/** The page's /api requests still in flight (Node observes them); 0 until a screen starts reading. */
let apiInflight = 0;
before(async () => {
  ({ page, s } = h);
  if (skip) return;
  const api = (url: string) => url.startsWith(s.base) && url.includes("/api/");
  page.on("request", (r) => {
    if (api(r.url())) apiInflight++;
  });
  const done = (r: import("playwright-core").Request) => {
    if (api(r.url())) apiInflight = Math.max(0, apiInflight - 1);
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  // The page's screens can ask whether its /api reads have all landed while a settle waits in one evaluate.
  await page.exposeFunction("__apiIdle", () => apiInflight === 0);
  // No HTTP cache between tests: a held chunk (the change-card cases) must be asked for on every fresh page, and
  // stubbed /api answers are never served from an earlier test's response.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
});

const dialog = () => page.locator(".settings-modal");
const status = async () => ((await page.locator("#settings-foot-status").textContent()) ?? "").replace(/\s+/g, " ").trim();
const untilStatus = (want: string | RegExp) =>
  until(`footer reads ${want}`, async () => (typeof want === "string" ? (await status()) === want : want.test(await status())), 10_000, async () => `footer: "${await status()}"`);

/** A fresh page load (drafts forgotten), Settings open on `tab`, its panel's title drawn. */
async function open(tab: string): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${s.base}/#/settings/${tab}`);
  await dialog().waitFor({ timeout: 30_000 });
  await page.locator(`#settings-panel-${tab} .settings-page-title`).waitFor({ timeout: 30_000 });
}

/** Clicks a rail tab and waits in the page for its chunk, its kit rows and its own /api reads: the loading line
    gone, no row busy and no request in flight, held across two animation frames (polls on frames, never a sleep). */
const clickTabAndSettleInPage = async (tab: string): Promise<{ ok: boolean; error: boolean; seen: string }> => {
  document.getElementById(`settings-tab-${tab}`)?.click();
  const waitFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
  const deadline = performance.now() + 20_000;
  const idle = () => (window as unknown as { __apiIdle(): Promise<boolean> }).__apiIdle();
  const still = () => {
    const panel = document.querySelector<HTMLElement>(`#settings-panel-${tab}`);
    return !!panel && !!panel.querySelector(".settings-page-title") && !panel.querySelector('[data-item$="#chunk-loading"]') && !panel.querySelector('[aria-busy="true"]');
  };
  for (;;) {
    if (still() && (await idle())) {
      await waitFrame();
      if (still() && (await idle())) {
        const panel = document.querySelector<HTMLElement>(`#settings-panel-${tab}`)!;
        return { ok: true, error: !!panel.querySelector('[data-item$="#chunk-error"]'), seen: (panel.innerText ?? "").replace(/\s+/g, " ").slice(0, 160) };
      }
    } else {
      await waitFrame();
    }
    if (performance.now() > deadline) {
      const seen = ((document.querySelector<HTMLElement>(`#settings-panel-${tab}`)?.innerText ?? "") as string).replace(/\s+/g, " ").slice(0, 160);
      return { ok: false, error: false, seen };
    }
  }
};

/** Opens `tab` (a DOM click on its rail button) and settles it; used by the two every-screen sweeps. */
async function settleScreen(tab: string): Promise<void> {
  const r = await page.evaluate(clickTabAndSettleInPage, tab);
  assert.equal(r.error, false, `${tab}: its screen chunk failed to load`);
  assert.ok(r.ok, `${tab} finishes reading: never happened (${r.seen})`);
}

/** Waits until a panel has no busy kit rows left (a screen's read landed). */
async function untilReadable(tab: string): Promise<void> {
  await page.waitForFunction((t: string) => {
    const panel = document.querySelector<HTMLElement>(`#settings-panel-${t}`);
    return !!panel && !panel.querySelector('[aria-busy="true"]');
  }, tab, { timeout: 15_000, polling: "raf" });
}

/** Mounts the test-only typing fixture page inside the open General panel; its bundle is built and cached. */
async function mountTypingFixture(): Promise<Locator> {
  await page.locator("#settings-panel-general").getByText("Chat homes").waitFor({ timeout: 15_000 });
  const bundle = await typingFixtureBundle();
  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>("#settings-panel-general")!;
    const root = document.createElement("div");
    root.id = "typing-fixture-root";
    panel.appendChild(root);
  });
  await page.addScriptTag({ path: bundle });
  await page.evaluate(() => (window as unknown as { TypingFixture: { mount(root: HTMLElement): void } }).TypingFixture.mount(document.getElementById("typing-fixture-root")!));
  const fixture = page.locator("#typing-fixture-root");
  await fixture.locator("#settings-alignment-typing").waitFor({ timeout: 15_000 });
  return fixture;
}

/** Every visible target in the dialog that is under 44px, and the inline text links exempt by name. The exemption is
    the WCAG target-size inline exception AND a named list: an `<a>` with no button class and no role whose parent
    block carries other text nodes around it, for a screen and label on the list (today only Profiles' "File Format").
    A new inline small link isn't on the list, so it is flagged like any other target, naming it. */
const scanPhoneTargets = (args: { sel: string; screen: string; allowed: readonly { readonly screen: string; readonly label: string }[] }) => {
  const { sel, screen, allowed } = args;
  const modal = document.querySelector<HTMLElement>(".settings-modal")!;
  const inlineTextLink = (e: HTMLElement): boolean => {
    if (e.tagName !== "A") return false;
    if ([...e.classList].some((c) => c === "button" || c.startsWith("button-"))) return false;
    if (e.hasAttribute("role")) return false;
    let parent = e.parentElement;
    while (parent && parent !== modal) {
      if ([...parent.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "")) return true;
      if (!getComputedStyle(parent).display.startsWith("inline")) return false;
      parent = parent.parentElement;
    }
    return false;
  };
  // A row's label or button that takes presses on the whole row does it with its own ::after, laid over the row: that
  // box is its target, not its words'.
  const pressArea = (e: HTMLElement): HTMLElement => {
    const over = getComputedStyle(e, "::after");
    if (over.content === "none" || over.position !== "absolute" || over.pointerEvents === "none") return e;
    let at: HTMLElement | null = e;
    while (at && getComputedStyle(at).position === "static") at = at.parentElement;
    return at ?? e;
  };
  const small: { label: string; tag: string; cls: string; w: number; h: number }[] = [];
  const exempt: { label: string; w: number; h: number }[] = [];
  for (const e of modal.querySelectorAll<HTMLElement>(sel)) {
    if (!e.getClientRects().length) continue;
    const b = pressArea(e).getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0) continue;
    if (b.width >= 44 && b.height >= 44) continue;
    const label = (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (inlineTextLink(e) && allowed.some((a) => a.screen === screen && a.label === label)) exempt.push({ label, w: Math.round(b.width), h: Math.round(b.height) });
    else small.push({ label, tag: e.tagName.toLowerCase(), cls: (e.getAttribute("class") ?? "").slice(0, 36), w: Math.round(b.width), h: Math.round(b.height) });
  }
  const p = modal.querySelector<HTMLElement>(".settings-panel")!;
  return { small, exempt, doc: [document.documentElement.scrollWidth, innerWidth], panel: [p.scrollWidth, p.clientWidth] };
};

/** The named inline-link exemptions: today, Profiles' "File Format" at the end of its stored-in sentence. */
const INLINE_LINK_ALLOW = [{ screen: "profiles", label: "File Format" }] as const;

/** The frame's geometry: its own scroll, its box, head and foot. */
const frameNow = () =>
  page.evaluate(() => {
    const m = document.querySelector<HTMLElement>(".settings-modal")!;
    const p = m.querySelector<HTMLElement>(".settings-panel")!;
    const r = (e: Element) => {
      const b = e.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height) };
    };
    return {
      scrollTop: m.scrollTop,
      modal: r(m),
      head: r(m.querySelector(".modal-head")!),
      foot: r(m.querySelector(".settings-foot")!),
      panel: r(p),
      panelScrollTop: p.scrollTop,
      borderBottom: parseFloat(getComputedStyle(m).borderBottomWidth),
    };
  });
type Rect = { top: number; bottom: number; left: number; right: number; height: number };
const inside = (inner: Rect, outer: Rect) => inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;

describe("Settings dialog: the frame, its scroller, keys, facts, phone, one save, the card", { timeout: 180_000, skip }, () => {
  test("frame layout: one height across screens, never scrolled itself; a long panel scrolls alone and the hidden switch sits on its row", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("general");
    const clean = await frameNow();
    // One height: the dialog's box is the viewport's, not the screen content's.
    for (const tab of ["themes", "experimental", "alignment", "voice"]) {
      await page.locator(`#settings-tab-${tab}`).click();
      await page.locator(`#settings-panel-${tab} .settings-page-title`).waitFor({ timeout: 15_000 });
      const f = await frameNow();
      assert.deepEqual(f.modal, clean.modal, `${tab}: the frame's box differs from General's`);
      assert.equal(f.scrollTop, 0, `${tab}: the frame opened scrolled`);
    }
    await page.locator("#settings-tab-general").click();
    await page.locator("#settings-panel-general .settings-page-title").waitFor({ timeout: 15_000 });
    await page.locator("#settings-panel-general .form-row").first().waitFor({ timeout: 15_000 });
    // A script's scroll of the frame does nothing: it can't scroll at all. The probe makes content overflow the
    // frame, so `overflow: hidden` would scroll while `overflow: clip` still cannot; forcing hidden first proves the
    // probe sees the difference.
    const clip = await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>(".settings-modal")!;
      const probe = document.createElement("div");
      probe.style.cssText = "position:absolute;left:0;top:2000px;width:8px;height:8px;pointer-events:none";
      m.appendChild(probe);
      const scroll = () => {
        m.scrollTop = 10_000;
        const got = m.scrollTop;
        m.scrollTop = 0;
        return got;
      };
      m.style.overflow = "hidden";
      const hiddenScroll = scroll();
      m.style.overflow = "";
      const clipScroll = scroll();
      probe.remove();
      return { hiddenScroll, clipScroll };
    });
    assert.ok(clip.hiddenScroll > 0, "the overflow probe is blind: forcing overflow hidden didn't let a script scroll the frame");
    assert.equal(clip.clipScroll, 0, "a script scrolled the frame: the frame isn't clipped");
    // The last enabled switch low in the long General panel: clicked, it scrolls only the panel.
    const rows = page.locator("#settings-panel-general label.toggle");
    let i = (await rows.count()) - 1;
    while (i > 0 && !(await rows.nth(i).locator("input").isEnabled())) i--;
    const row = rows.nth(i);
    const input = row.locator("input");
    const before = await frameNow();
    const was = await input.isChecked();
    await row.click();
    await until("the clicked switch moves", async () => (await input.isChecked()) !== was, 10_000);
    const afterClick = await frameNow();
    assert.equal(afterClick.scrollTop, 0, `clicking a low switch scrolled the frame by ${afterClick.scrollTop}px`);
    assert.deepEqual(afterClick.head, before.head, "the head moved");
    assert.deepEqual(afterClick.foot, before.foot, "the foot moved");
    assert.ok(Math.abs(afterClick.modal.bottom - afterClick.borderBottom - afterClick.foot.bottom) <= 1, `a blank ${afterClick.modal.bottom - afterClick.foot.bottom}px under the foot`);
    const rowRect = await row.evaluate((e) => {
      const b = e.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height) };
    });
    assert.ok(inside(rowRect, afterClick.panel), `the clicked row ${JSON.stringify(rowRect)} isn't inside the panel ${JSON.stringify(afterClick.panel)}`);
    // Focusing the last switch scrolls the panel to its row, not the frame; the hidden box sits on its row.
    await until("the last switch can take focus", () => input.evaluate((e) => !(e as HTMLInputElement).disabled), 5_000);
    await input.focus();
    await until("the last switch has focus", () => input.evaluate((e) => document.activeElement === e), 5_000);
    const afterFocus = await frameNow();
    assert.equal(afterFocus.scrollTop, 0, `focusing the last switch scrolled the frame by ${afterFocus.scrollTop}px`);
    assert.notEqual(afterFocus.panelScrollTop, before.panelScrollTop, "focusing the last switch didn't scroll the panel to it");
    const got = await input.evaluate((e) => {
      const rect = (n: Element) => {
        const b = n.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height) };
      };
      return { input: rect(e), row: rect(e.closest("label.toggle")!) };
    });
    assert.ok(inside(got.row, afterFocus.panel), `the focused row ${JSON.stringify(got.row)} isn't inside the panel ${JSON.stringify(afterFocus.panel)}`);
    assert.ok(inside(got.input, got.row), `the hidden box ${JSON.stringify(got.input)} isn't on its row ${JSON.stringify(got.row)}`);
  });

  test("keyboard: rail arrows, Tab order, `/` opens the box, arrows step hits, Esc closes the box first and then the dialog", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("general");
    const activeId = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? "");
    await until("the selected tab has focus on open", async () => (await activeId()) === "settings-tab-general", 5_000, activeId);
    await page.keyboard.press("ArrowDown");
    await until("ArrowDown moves to Themes, its panel showing", async () => (await activeId()) === "settings-tab-themes" && (await page.locator("#settings-panel-themes .settings-page-title").count()) === 1, 5_000, activeId);
    await page.keyboard.press("ArrowDown");
    await until("ArrowDown moves to Keyboard", async () => (await activeId()) === "settings-tab-keyboard", 5_000, activeId);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await until("ArrowUp returns to General", async () => (await activeId()) === "settings-tab-general", 5_000, activeId);
    await page.locator("#settings-panel-general .form-row").first().waitFor({ timeout: 10_000 });
    // Tab order: from the selected tab, through the rail's more cue when it shows, into the panel; back to the
    // selected tab, then the find trigger (other tabs are skipped: only the selected one is a tab stop).
    const where = () =>
      page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (a?.closest("#settings-panel-general")) return "panel";
        if (a?.classList.contains("settings-rail-more")) return "more";
        if (a?.id === "settings-tab-general") return "tab";
        if (a?.classList.contains("settings-find-trigger")) return "trigger";
        return a?.tagName ?? "none";
      });
    const forward: string[] = [];
    for (let n = 0; n < 3; n++) {
      await page.keyboard.press("Tab");
      forward.push(await where());
      if (forward.at(-1) === "panel") break;
    }
    assert.equal(forward.at(-1), "panel", `Tab from the rail didn't reach the panel: ${forward.join(" → ")}`);
    const back: string[] = [];
    for (let n = 0; n < 4; n++) {
      await page.keyboard.press("Shift+Tab");
      back.push(await where());
      if (back.at(-1) === "trigger") break;
    }
    assert.equal(back.at(-1), "trigger", `Shift+Tab from the panel didn't reach the find trigger: ${back.join(" → ")}`);
    assert.ok(back.includes("tab"), `Shift+Tab didn't pass the selected rail tab: ${back.join(" → ")}`);
    // `/` opens the box with the cursor in its field; the empty list holds all 22 screens.
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 10_000 });
    await until("the search field has focus", () => page.evaluate(() => document.activeElement?.id === "settings-find-q"), 5_000);
    await until("the empty list lists all 22 screens", async () => (await page.locator(".settings-find-option").count()) === 22, 10_000);
    await box.fill("model");
    await until("the typed query lists matches", async () => (await page.locator(".settings-find-option").count()) >= 2, 10_000);
    await page.keyboard.press("ArrowDown");
    await until("ArrowDown steps to a hit", async () => !!(await box.getAttribute("aria-activedescendant")), 5_000);
    const first = await box.getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowDown");
    await until("ArrowDown steps to the next hit", async () => (await box.getAttribute("aria-activedescendant")) !== first, 5_000);
    await page.keyboard.press("ArrowUp");
    await until("ArrowUp steps back to the earlier hit", async () => (await box.getAttribute("aria-activedescendant")) === first, 5_000);
    // Esc closes the box alone, focus back on the trigger; the next Esc closes the dialog.
    await page.keyboard.press("Escape");
    await until("Esc closes the box, not the dialog", async () => !(await box.isVisible()) && (await dialog().count()) === 1, 5_000);
    await until("focus returns to the find trigger", () => page.evaluate(() => document.activeElement?.classList.contains("settings-find-trigger") === true), 5_000);
    await page.keyboard.press("Escape");
    await until("the next Esc closes the dialog", async () => (await dialog().count()) === 0, 5_000);
  });

  test("the panel's scroller: a section link focuses its heading; an item hit scrolls its row into view and focuses it; a bad link says why", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    // A section link opens the screen at that section, its heading taking focus.
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/alignment/section/review`);
    await dialog().waitFor({ timeout: 30_000 });
    await until("the review section's heading has focus", () => page.evaluate(() => document.activeElement?.id === "settings-alignment-review-title"), 15_000, () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? "none"));
    // Let the screen's read land so the review row's control is enabled and still the heading has focus before Tab.
    await page.waitForFunction(
      () => {
        const heading = document.getElementById("settings-alignment-review-title");
        const c = document.querySelector<HTMLInputElement>('#settings-panel-alignment [data-item="alignment.review"] input');
        return !!heading && document.activeElement === heading && !!c && !c.disabled;
      },
      undefined,
      { timeout: 15_000, polling: "raf" },
    );
    // K1: Tab from the heading (focusable with tabindex -1) goes to the next tabbable control after it in the
    // document order, not to the dialog's first control; Shift+Tab goes to the one before it, not its last.
    await page.keyboard.press("Tab");
    const afterHeadingTab = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { id: a?.id ?? "", inReview: !!a && !!a.closest("#settings-alignment-review"), inPanel: !!a && !!a.closest("#settings-panel-alignment"), tag: a?.tagName ?? "none" };
    });
    assert.ok(afterHeadingTab.inReview && afterHeadingTab.inPanel && afterHeadingTab.id !== "settings-alignment-review-title", `Tab from the section heading left it: ${JSON.stringify(afterHeadingTab)}`);
    await page.evaluate(() => document.getElementById("settings-alignment-review-title")!.focus());
    await page.keyboard.press("Shift+Tab");
    const afterHeadingBack = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { id: a?.id ?? "", inPanel: !!a && !!a.closest("#settings-panel-alignment"), inFoot: !!a && !!a.closest(".settings-foot"), tag: a?.tagName ?? "none" };
    });
    assert.ok(afterHeadingBack.inPanel && !afterHeadingBack.inFoot, `Shift+Tab from the section heading went to ${JSON.stringify(afterHeadingBack)}`);
    // A link to a section the screen doesn't have opens the screen with the fixed notice; another screen clears it.
    await page.goto(`${s.base}/#/settings/general/section/nope`);
    await page.locator("#settings-panel-general .settings-page-title").waitFor({ timeout: 30_000 });
    const notice = page.locator("#settings-panel-general .settings-page-notice");
    await notice.waitFor({ timeout: 10_000 });
    assert.match((await notice.textContent()) ?? "", /section isn't on this screen/, "the notice says the section isn't on this screen");
    await page.locator("#settings-tab-themes").click();
    await page.locator("#settings-panel-themes .settings-page-title").waitFor({ timeout: 15_000 });
    assert.equal(await page.locator(".settings-page-notice").count(), 0, "the notice stayed after another screen opened");
    // An item hit (F1): the reset row is below the fold; picking it scrolls the row into view and focuses it.
    await page.locator("#settings-tab-alignment").click();
    const panel = page.locator("#settings-panel-alignment");
    await panel.waitFor({ timeout: 15_000 });
    const row = panel.locator('[data-item="alignment.reset"]');
    await row.getByRole("button", { name: "Reset Alignment to Defaults" }).waitFor({ timeout: 15_000 });
    const before = await panel.evaluate((p) => {
      const r = p.querySelector('[data-item="alignment.reset"]')!.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      return { scrollTop: p.scrollTop, rowBottom: r.bottom, panelBottom: b.bottom };
    });
    assert.ok(before.rowBottom > before.panelBottom + 1, `the reset row is already inside the panel (${JSON.stringify(before)}): the scroll wouldn't show`);
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Reset Alignment to Defaults");
    await until("the find box lists the reset action", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000, () => page.locator(".settings-find-option").allTextContents().then((t) => JSON.stringify(t)));
    await page.keyboard.press("Enter");
    await until(
      "focus is on the reset's row and its row is inside the panel",
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          if (!p) return false;
          const row = p.querySelector<HTMLElement>('[data-item="alignment.reset"]');
          const a = document.activeElement as HTMLElement | null;
          if (!row || !a || !(a === row || row.contains(a))) return false;
          const r = row.getBoundingClientRect();
          const b = p.getBoundingClientRect();
          return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const a = document.activeElement as HTMLElement | null;
          return `scrollTop ${p?.scrollTop}; active ${a?.tagName} "${(a?.textContent ?? "").trim().slice(0, 40)}"`;
        }),
    );
    const after = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>("#settings-panel-alignment")!;
      const row = p.querySelector<HTMLElement>('[data-item="alignment.reset"]')!;
      const a = document.activeElement as HTMLElement | null;
      return { scrollTop: p.scrollTop, inRow: !!a && (a === row || row.contains(a)), text: (a?.textContent ?? "").trim() };
    });
    assert.ok(after.scrollTop > before.scrollTop, `the panel didn't scroll to the row (${before.scrollTop} -> ${after.scrollTop})`);
    assert.ok(after.inRow, `focus isn't on the reset row ("${after.text}")`);
    assert.match(after.text, /^Reset Alignment to Defaults/);
    // K1: Tab from the picked row (tabindex -1) goes to the next tabbable control after it in document order, not
    // the dialog's top (its reset button is off at defaults, so the next control is the foot's Close after it).
    await page.keyboard.press("Tab");
    const afterRowTab = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      const row = document.querySelector<HTMLElement>('#settings-panel-alignment [data-item="alignment.reset"]');
      return { after: !!a && !!row && !!(row.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING), atTop: a?.classList.contains("settings-find-trigger") ?? false, tag: a?.tagName ?? "none", text: (a?.textContent ?? "").trim().slice(0, 40) };
    });
    assert.ok(afterRowTab.after && !afterRowTab.atTop, `Tab from the picked row went to the dialog's top: ${JSON.stringify(afterRowTab)}`);
    // A row deep in a long section scrolls to the ROW, not the section's top (the section's first row stays above).
    await page.keyboard.press("/");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Writing style");
    await until("the find box lists the style row", async () => (await page.locator(".settings-find-option").count()) >= 1, 10_000, () => page.locator(".settings-find-option").allTextContents().then((t) => JSON.stringify(t)));
    await page.keyboard.press("Enter");
    await until(
      "the style row scrolls to the panel's top and takes focus",
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const r = p?.querySelector<HTMLElement>('[data-item="alignment.style"]');
          if (!p || !r || document.activeElement !== r) return false;
          return Math.abs(r.getBoundingClientRect().top - p.getBoundingClientRect().top) <= 4;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const r = p?.querySelector<HTMLElement>('[data-item="alignment.style"]');
          const a = document.activeElement as HTMLElement | null;
          return `active ${a?.tagName}[${a?.getAttribute("data-item") ?? a?.id ?? ""}]; row gap ${r && p ? Math.round(r.getBoundingClientRect().top - p.getBoundingClientRect().top) : "?"}`;
        }),
    );
    // K1 inside a row: Tab from the picked choice row reaches an enabled control inside that row.
    await page.keyboard.press("/");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Adversarial review");
    await until("the find box lists the review row", async () => (await page.locator(".settings-find-option").count()) >= 1, 10_000);
    await page.keyboard.press("Enter");
    await until(
      "the review row takes focus",
      () => page.evaluate(() => document.activeElement === document.querySelector('#settings-panel-alignment [data-item="alignment.review"]')),
      10_000,
      () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return `${a?.tagName}[${a?.getAttribute("data-item") ?? a?.id ?? ""}]`; }),
    );
    await page.keyboard.press("Tab");
    const inRowTab = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      const row = document.querySelector<HTMLElement>('#settings-panel-alignment [data-item="alignment.review"]');
      return { inRow: !!a && !!row && row.contains(a), tag: a?.tagName ?? "none" };
    });
    assert.ok(inRowTab.inRow, `Tab from the picked review row left it: ${JSON.stringify(inRowTab)}`);
  });

  test("Profiles' When a Chat Starts section takes focus on its heading from its address and from a Find pick", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    const active = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? "none");
    const focused = (id: string) => until(`focus lands on ${id}`, () => page.evaluate((want) => document.activeElement?.id === want, id), 15_000, active);
    // A fresh section address opens Profiles' Starts part; once its lazy body draws and shows the section, its heading takes focus.
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/profiles/section/starts`);
    await dialog().waitFor({ timeout: 30_000 });
    await until(
      "Profiles' Starts part is selected and its section is drawn",
      () =>
        page.evaluate(() => {
          const section = document.getElementById("settings-profiles-starts");
          const tab = document.getElementById("profile-editor-tab-start");
          return !!section && section.getClientRects().length > 0 && tab?.getAttribute("aria-selected") === "true";
        }),
      15_000,
      active,
    );
    await focused("settings-profiles-starts-title");

    // The Find box's section hit opens the same part from another screen and focuses the same heading.
    await open("general");
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("When a Chat Starts");
    await until(
      "the find box lists the When a Chat Starts section",
      async () => (await page.locator(".settings-find-option .popover-item-label").allTextContents()).includes("When a Chat Starts"),
      10_000,
      async () => JSON.stringify(await page.locator(".settings-find-option").allTextContents()),
    );
    await page.keyboard.press("Enter");
    await page.locator("#settings-panel-profiles .settings-page-title").waitFor({ timeout: 15_000 });
    await until(
      "the Find pick opens Profiles' Starts part and draws its section",
      () =>
        page.evaluate(() => {
          const section = document.getElementById("settings-profiles-starts");
          const tab = document.getElementById("profile-editor-tab-start");
          return !!section && section.getClientRects().length > 0 && tab?.getAttribute("aria-selected") === "true";
        }),
      15_000,
      active,
    );
    await focused("settings-profiles-starts-title");
  });

  test("a headingless section is a destination: an item hit focuses its own row, while its section address focuses the first row", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    // Alignment's untitled `defaults` section holds the reset action. A fixture first row injected ahead of it
    // shows the rule's two halves: an item whose row is drawn lands on that row, while the section's own address
    // (and an item's hit whose row is not drawn) lands on the headingless section's first row.
    await open("alignment");
    const panel = page.locator("#settings-panel-alignment");
    await panel.getByRole("button", { name: "Reset Alignment to Defaults" }).waitFor({ timeout: 15_000 });
    await page.evaluate(() => {
      const body = document.querySelector<HTMLElement>("#settings-alignment-defaults .form-body")!;
      const probe = document.createElement("div");
      probe.id = "headingless-first-row";
      probe.textContent = "First row of the headingless section.";
      body.prepend(probe);
      document.querySelector<HTMLElement>("#settings-panel-alignment")!.scrollTop = 0;
    });
    const before = await panel.evaluate((p) => p.scrollTop);
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Reset Alignment to Defaults");
    await until("the find box lists the reset action", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000);
    await page.keyboard.press("Enter");
    // (1) The reset item's row is drawn: it scrolls to and focuses that row, not the injected first row ahead of it.
    await until(
      "the reset item's own row is scrolled to and focused",
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const row = p?.querySelector<HTMLElement>('[data-item="alignment.reset"]');
          if (!p || !row || document.activeElement !== row) return false;
          const r = row.getBoundingClientRect();
          const b = p.getBoundingClientRect();
          return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return `active ${a?.tagName}#${a?.id ?? ""}[${a?.getAttribute("data-item") ?? ""}]; scroll ${document.querySelector<HTMLElement>("#settings-panel-alignment")?.scrollTop}`;
        }),
    );
    const afterItem = await panel.evaluate((p) => p.scrollTop);
    assert.ok(afterItem > before, `the panel didn't scroll to the reset row (${before} -> ${afterItem})`);
    // (2) The section's own address lands on the headingless section's first row (the injected row ahead of the reset).
    await page.evaluate(() => {
      document.querySelector<HTMLElement>("#settings-panel-alignment")!.scrollTop = 0;
      location.hash = "#/settings/alignment/section/defaults";
    });
    await until(
      "the section address focuses the headingless section's first row",
      () =>
        page.evaluate(() => {
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const row = document.getElementById("headingless-first-row");
          if (!p || !row || document.activeElement !== row) return false;
          const r = row.getBoundingClientRect();
          const b = p.getBoundingClientRect();
          return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return `active ${a?.tagName}#${a?.id ?? ""}; scroll ${document.querySelector<HTMLElement>("#settings-panel-alignment")?.scrollTop}`;
        }),
    );
    const afterSection = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>("#settings-panel-alignment")!;
      const row = document.getElementById("headingless-first-row")!;
      return { scrollTop: p.scrollTop, tabindex: row.getAttribute("tabindex"), focused: document.activeElement === row };
    });
    assert.ok(afterSection.scrollTop > 0, "the section address didn't scroll the panel to the headingless section");
    assert.equal(afterSection.tabindex, "-1", "the first row wasn't made focusable");
    assert.equal(afterSection.focused, true);
    await page.evaluate(() => document.getElementById("headingless-first-row")?.remove());
  });

  test("a read that hasn't landed or failed shows no value on any control, and none can be changed", async () => {
    await page.setViewportSize({ width: 1200, height: 900 });
    // Screens whose settings are all the server's; each reads as its tab opens.
    const screens = ["alignment", "memory", "summaries", "overseer"];
    /** Every control that claims a value or can be changed, by its name. */
    const claims = (screen: string) =>
      page.evaluate((id) => {
        const p = document.querySelector<HTMLElement>(`#settings-panel-${id}`)!;
        // An empty picker's own words are no value: "Choose", or what it waits for.
        const asks = (text: string) => text === "" || /^(Choose|Checking…)/.test(text);
        const name = (e: Element) => e.closest("[data-item]")?.getAttribute("data-item") ?? e.id;
        const out: string[] = [];
        let seen = 0;
        for (const e of p.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input")) {
          seen++;
          if (!e.disabled && e.getAttribute("aria-disabled") !== "true") out.push(`${name(e)} can be changed`);
          if (e instanceof HTMLSelectElement ? !asks(e.selectedOptions[0]?.text ?? "") : e.type === "checkbox" ? !e.indeterminate : e.type === "radio" ? e.checked : e.value !== "")
            out.push(`${name(e)} shows ${e instanceof HTMLSelectElement ? e.selectedOptions[0]?.text : e.type === "checkbox" ? (e.checked ? "on" : "off") : e.value}`);
        }
        return { seen, out };
      }, screen);
    const reads = /\/api\//;
    const wrong: string[] = [];
    for (const how of ["held", "failed"] as const) {
      await open("keyboard");
      const held: (() => void)[] = [];
      await page.route(reads, async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        if (how === "failed") return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"fixture"}' });
        await new Promise<void>((resolve) => held.push(resolve));
        await route.continue().catch(() => {});
      });
      try {
        for (const screen of screens) {
          await page.locator(`#settings-tab-${screen}`).click();
          await until(
            `${screen}'s controls are drawn, its read ${how}`,
            () =>
              page.evaluate(
                ([id, h]) => {
                  const p = document.querySelector<HTMLElement>(`#settings-panel-${id}`);
                  return !!p?.querySelector("select, input") && !!p.querySelector(h === "held" ? '[aria-busy="true"]' : '[data-item$="#load-error"]');
                },
                [screen, how] as const,
              ),
            10_000,
          );
          const c = await claims(screen);
          assert.ok(c.seen > 0, `${screen} drew no control`);
          wrong.push(...c.out.map((x) => `${how}: ${x}`));
        }
      } finally {
        for (const release of held) release();
        await page.unroute(reads);
      }
    }
    assert.deepEqual(wrong, [], "controls that show or take a value nobody read");
  });

  test("a hit lands on what is drawn: the button of a row with no box of its own, the box around one that is off, or a control outside the item's hidden section", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("alignment");
    const panel = page.locator("#settings-panel-alignment");
    await panel.getByRole("button", { name: "Reset Alignment to Defaults" }).waitFor({ timeout: 15_000 });
    const pick = async () => {
      await page.evaluate(() => {
        document.querySelector<HTMLElement>("#settings-panel-alignment")!.scrollTop = 0;
      });
      await page.locator(".settings-find-trigger").click();
      const box = page.locator("#settings-find-q");
      await box.waitFor({ timeout: 10_000 });
      await box.fill("Reset Alignment to Defaults");
      await until("the find box lists the reset action", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000);
      await page.keyboard.press("Enter");
    };
    /** The element in focus is `selector`'s and is inside the panel's view. */
    const landed = (what: string, selector: string) =>
      until(
        what,
        () =>
          page.evaluate((sel) => {
            const p = document.querySelector<HTMLElement>("#settings-panel-alignment")!;
            const at = document.querySelector<HTMLElement>(sel);
            if (!at || document.activeElement !== at) return false;
            const r = at.getBoundingClientRect();
            const b = p.getBoundingClientRect();
            return r.top >= b.top - 1 && r.top < b.bottom;
          }, selector),
        10_000,
        () => page.evaluate(() => `active ${document.activeElement?.tagName}#${document.activeElement?.id}[${document.activeElement?.getAttribute("data-item") ?? ""}]`),
      );
    // The row leaves its layout to the box around it, as a line of buttons does. Its button is off: that box is it.
    await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>('#settings-panel-alignment [data-item="alignment.reset"]')!;
      const around = document.createElement("div");
      around.id = "fixture-around";
      row.replaceWith(around);
      around.append(row);
      row.style.display = "contents";
      row.querySelector("button")!.id = "fixture-button";
    });
    await pick();
    await landed("the box around the row takes focus while its button is off", "#fixture-around");
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>("#fixture-button")!.disabled = false;
    });
    await pick();
    await landed("the row's own button takes focus", "#fixture-button");
    // The item's section draws nothing now, and its Add button stands in another section's heading, after a chip.
    await page.evaluate(() => {
      document.getElementById("settings-alignment-defaults")!.style.display = "none";
      const head = document.querySelector<HTMLElement>("#settings-alignment-review .form-head")!;
      head.insertAdjacentHTML("beforeend", '<span data-item="alignment.reset#chip">Off</span><span data-item="alignment.reset#start" style="display: contents"><button type="button" id="fixture-start">Start</button></span>');
    });
    await pick();
    await landed("the item's control outside its hidden section takes focus, never its chip", "#fixture-start");
  });

  test("a hit whose row isn't drawn gives up to its section", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("alignment");
    const panel = page.locator("#settings-panel-alignment");
    await panel.getByRole("button", { name: "Reset Alignment to Defaults" }).waitFor({ timeout: 15_000 });
    // Take the Writing style row's mark away: its find hit names a row that is never drawn on this visit.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('#settings-panel-alignment [data-item="alignment.style"]')?.removeAttribute("data-item");
      document.querySelector<HTMLElement>("#settings-panel-alignment")!.scrollTop = 0;
    });
    await page.keyboard.press("/");
    const box = page.locator("#settings-find-q");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Writing style");
    await until("the find box lists the style row", async () => (await page.locator(".settings-find-option").count()) >= 1, 10_000, () => page.locator(".settings-find-option").allTextContents().then((t) => JSON.stringify(t)));
    await page.keyboard.press("Enter");
    await until(
      "the scroller gives up and lands on the section's heading",
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
          const h = document.getElementById("settings-alignment-choices-title");
          if (!a || !p || !h || a !== h) return false;
          const hr = h.getBoundingClientRect();
          const pr = p.getBoundingClientRect();
          return hr.top >= pr.top - 1 && hr.top <= pr.top + 60;
        }),
      6_000,
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return `active ${a?.id || a?.tagName}; scroll ${document.querySelector<HTMLElement>("#settings-panel-alignment")?.scrollTop}`;
        }),
    );
    // A hit with a section (Profiles' Models row, on the rebuilt kit-drawn Profiles): it focuses that row in view.
    await page.keyboard.press("/");
    await box.waitFor({ timeout: 10_000 });
    await box.fill("Spec writer");
    await until("the find box lists the Profiles row", async () => (await page.locator(".settings-find-option").count()) >= 1, 10_000, async () => JSON.stringify(await page.locator(".settings-find-option").allTextContents()));
    await page.keyboard.press("Enter");
    await page.locator("#settings-panel-profiles .settings-page-title").waitFor({ timeout: 15_000 });
    await until(
      "the Profiles hit focuses its Models row in view",
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          const p = document.querySelector<HTMLElement>("#settings-panel-profiles");
          if (!p || !a || a.getAttribute("data-item") !== "profiles.helpers") return false;
          const ar = a.getBoundingClientRect();
          const pr = p.getBoundingClientRect();
          return ar.top >= pr.top - 1 && ar.top <= pr.bottom;
        }),
      10_000,
      () =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return `active ${a?.id || a?.tagName}[${a?.getAttribute("data-item") ?? ""}]; panel ${document.querySelector(".settings-panel")?.id}; scroll ${document.querySelector<HTMLElement>("#settings-panel-profiles")?.scrollTop}`;
        }),
    );
    // R2: the give-up counts from the draw, never the ask: a pick into a screen whose code is held back past the
    // one-second give-up window still lands on its picked row once the screen draws.
    await open("general");
    let releaseChunk!: () => void;
    const chunkHeld = new Promise<void>((resolve) => (releaseChunk = resolve));
    const alignmentChunk = /\/AlignmentSettings[^/]*\.js$/;
    let chunkRequests = 0;
    await page.route(alignmentChunk, async (route) => {
      chunkRequests++;
      await chunkHeld;
      await route.continue();
    });
    await page.clock.install();
    try {
      await page.keyboard.press("/");
      const b = page.locator("#settings-find-q");
      await b.waitFor({ timeout: 10_000 });
      await b.fill("Reset Alignment to Defaults");
      await until("the find box lists the reset action", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000);
      await page.keyboard.press("Enter");
      // Positive signal that the route really holds the Alignment chunk before the clock moves (a stale regex must
      // fail here, not pass by luck once the chunk has already drawn).
      await until("the Alignment screen chunk request is intercepted", async () => chunkRequests === 1, 5_000);
      // Advance past the one-second give-up window while the chunk is still held: a give-up counted from the ask
      // would settle on the screen's title now; the ask waits for the draw.
      await page.clock.runFor(1_500);
      const settledEarly = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return { title: a === document.getElementById("settings-page-title-alignment"), row: a?.getAttribute("data-item") === "alignment.reset" };
      });
      assert.equal(settledEarly.title, false, "the pick did not give up to the title while the screen's code was still held");
      assert.equal(settledEarly.row, false, "the pick did not reach the row before the screen's code arrived");
      releaseChunk();
      await until(
        "the picked row takes focus once the slow screen draws",
        () =>
          page.evaluate(() => {
            const p = document.querySelector<HTMLElement>("#settings-panel-alignment");
            const r = p?.querySelector<HTMLElement>('[data-item="alignment.reset"]');
            if (!p || !r || document.activeElement !== r) return false;
            const rr = r.getBoundingClientRect();
            const pr = p.getBoundingClientRect();
            return rr.top >= pr.top - 1 && rr.bottom <= pr.bottom + 1;
          }),
        10_000,
        () =>
          page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            return `active ${a?.id || a?.tagName}[${a?.getAttribute("data-item") ?? ""}]; panel ${document.querySelector(".settings-panel")?.id}; scroll ${document.querySelector<HTMLElement>("#settings-panel-alignment")?.scrollTop}`;
          }),
      );
    } finally {
      releaseChunk();
      await page.unroute(alignmentChunk);
    }
  });

  test("a fixture find hit with no section whose row isn't drawn gives up to the screen's top and title", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    const hit = TYPING_FIXTURE_NO_SECTION_HIT;
    const entry = { kind: "action", screen: "general", screenTitle: "General", group: "personal-settings", id: hit.id, label: hit.label, text: hit.query, names: [hit.query] };
    const route = /\/assets\/find-index-[^/]*\.js$/;
    await page.route(route, (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `const entry = ${JSON.stringify(entry)};\nexport const findSettings = (q) => (q.trim().toLowerCase() === ${JSON.stringify(hit.query)} ? [entry] : []);\nexport const findIn = () => findSettings;\n`,
      }),
    );
    try {
      await open("general");
      const fixture = await mountTypingFixture();
      await untilReadable("general");
      await page.evaluate(() => {
        document.querySelector<HTMLElement>("#settings-panel-general")!.scrollTop = 200;
      });
      await page.keyboard.press("/");
      const box = page.locator("#settings-find-q");
      await box.waitFor({ timeout: 10_000 });
      await box.fill(hit.query);
      await until("the find box lists the fixture hit", async () => (await page.locator(".settings-find-option").count()) === 1, 10_000, async () => JSON.stringify(await page.locator(".settings-find-option").allTextContents()));
      await page.keyboard.press("Enter");
      await until(
        "the scroller gives up to the screen's top and title",
        () =>
          page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            const p = document.querySelector<HTMLElement>("#settings-panel-general");
            return !!p && a?.id === "settings-page-title-general" && p.scrollTop === 0;
          }),
        6_000,
        () =>
          page.evaluate(() => {
            const a = document.activeElement as HTMLElement | null;
            const p = document.querySelector<HTMLElement>("#settings-panel-general");
            return `active ${a?.id || a?.tagName}; scroll ${p?.scrollTop}`;
          }),
      );
      assert.ok((await fixture.locator("#settings-alignment-typing").count()) > 0, "the typing fixture stayed mounted");
    } finally {
      await page.unroute(route);
    }
  });

  test("the find box reads the facts it guards entries with when it opens", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    let meshOn = true;
    let counting = false;
    const hits = { cpu: 0, decisions: 0, links: 0, mesh: 0, meshSettings: 0, voice: 0 };
    const seenRequests: string[] = [];
    const onReq = (r: import("playwright-core").Request) => {
      if (r.url().includes("/api/")) seenRequests.push(r.url().replace(s.base, ""));
    };
    page.on("request", onReq);
    // Registered before the page loads, so every request is routed (never served from the page's cache); before the
    // box opens the routes just pass through to the server, so General reads its own settings for real.
    const answer = async (pattern: RegExp, key: keyof typeof hits, body: () => unknown) =>
      page.route(pattern, async (route) => {
        if (!counting) return route.continue();
        hits[key]++;
        await route.fulfill({ json: body() });
      });
    await answer(/\/api\/settings\/agent-cpu$/, "cpu", () => ({ available: true }));
    await answer(/\/api\/settings\/decisions$/, "decisions", () => ({ settings: {}, defaults: {}, key: { present: true, last4: "abcd", source: "file", status: "ok" } }));
    await answer(/\/api\/public-links$/, "links", () => ({ file: { route: "quick" } }));
    await answer(/\/api\/mesh$/, "mesh", () => ({ peers: meshOn ? [{ id: "peer", label: "peer" }] : [] }));
    await answer(/\/api\/mesh\/settings$/, "meshSettings", () => ({ sync: { logins: true } }));
    await answer(/\/api\/voice(\?|$)/, "voice", () => ({ state: "ready" }));
    try {
      await open("general");
      await page.locator("#settings-panel-general").getByText("Chat homes").waitFor({ timeout: 15_000 }); // General's own reads settled
      await page.waitForLoadState("networkidle");
      assert.deepEqual(hits, { cpu: 0, decisions: 0, links: 0, mesh: 0, meshSettings: 0, voice: 0 }, "facts were read before the box opened");
      counting = true;
      await page.keyboard.press("/");
      const box = page.locator("#settings-find-q");
      await box.waitFor({ timeout: 10_000 });
      await until("all six facts are read when the box opens", async () => Object.values(hits).every((n) => n === 1), 10_000, async () => `${JSON.stringify(hits)} requests ${JSON.stringify(seenRequests)} state ${JSON.stringify(await page.evaluate(() => ({ active: (document.activeElement as HTMLElement | null)?.id || (document.activeElement as HTMLElement | null)?.tagName, hidden: document.getElementById("settings-find")?.hasAttribute("hidden"), boxVisible: !!document.getElementById("settings-find-q")?.getClientRects().length })))}`);
      await box.fill("Sync subscriptions");
      const options = page.locator(".settings-find-option");
      await until("the guarded setting is listed while the mesh is on and Logins sync", async () => (await options.count()) === 1, 10_000, async () => `${await options.count()} hits; ${await page.locator(".settings-find-foot").textContent()}`);
      assert.match((await options.first().textContent()) ?? "", /Sync subscriptions/);
      await page.keyboard.press("Escape");
      await until("the box closes", async () => !(await box.isVisible()), 5_000);
      meshOn = false;
      await page.keyboard.press("/");
      await box.waitFor({ timeout: 10_000 });
      await until("the facts are read again on the next open", async () => Object.values(hits).every((n) => n === 2), 10_000, async () => JSON.stringify(hits));
      await box.fill("Sync subscriptions");
      await until("nothing matches while the mesh is off", async () => /Nothing matches/.test((await page.locator(".settings-find-foot").textContent()) ?? ""), 10_000, async () => (await page.locator(".settings-find-foot").textContent()) ?? "");
    } finally {
      page.off("request", onReq);
      for (const p of [/\/api\/settings\/agent-cpu$/, /\/api\/settings\/decisions$/, /\/api\/public-links$/, /\/api\/mesh$/, /\/api\/mesh\/settings$/, /\/api\/voice(\?|$)/]) await page.unroute(p);
    }
  });

  test("phone: the sheet's rail is one sideways strip, nothing scrolls sideways, every screen's targets are at least 44px", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open("general");
    const r = await page.evaluate(() => {
      const modal = document.querySelector<HTMLElement>(".settings-modal")!;
      const panel = modal.querySelector<HTMLElement>(".settings-panel")!;
      const rail = modal.querySelector<HTMLElement>(".settings-rail")!;
      const grip = modal.querySelector<HTMLElement>(".sheet-grip")!;
      const targets = [...modal.querySelectorAll<HTMLElement>(".settings-head button, .settings-rail .settings-tab, .settings-foot button")].filter((e) => e.getClientRects().length > 0);
      const small = targets
        .map((e) => {
          const b = e.getBoundingClientRect();
          return { label: (e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height) };
        })
        .filter((t) => t.w < 44 || t.h < 44);
      const mr = modal.getBoundingClientRect();
      return {
        doc: [document.documentElement.scrollWidth, innerWidth],
        modal: { left: Math.round(mr.left), right: Math.round(mr.right), scrollWidth: modal.scrollWidth, clientWidth: modal.clientWidth },
        panel: [panel.scrollWidth, panel.clientWidth],
        rail: { direction: getComputedStyle(rail).flexDirection, overflowX: getComputedStyle(rail).overflowX, scrollWidth: rail.scrollWidth, clientWidth: rail.clientWidth },
        grip: grip.getClientRects().length > 0,
        targets: targets.length,
        small,
        tabs: modal.querySelectorAll(".settings-rail .settings-tab").length,
        tabHeight: Math.min(...[...modal.querySelectorAll<HTMLElement>(".settings-rail .settings-tab")].map((e) => e.getBoundingClientRect().height)),
      };
    });
    assert.ok(r.doc[0]! <= r.doc[1]!, `the page scrolls sideways: ${r.doc[0]} > ${r.doc[1]}`);
    assert.ok(r.modal.left >= 0 && r.modal.right <= 390, `the sheet is wider than the screen: ${JSON.stringify(r.modal)}`);
    assert.ok(r.modal.scrollWidth <= r.modal.clientWidth + 1, "the sheet scrolls sideways");
    assert.ok(r.panel[0]! <= r.panel[1]! + 1, `the panel scrolls sideways: ${r.panel[0]} > ${r.panel[1]}`);
    assert.equal(r.rail.direction, "row", "the rail isn't a strip on a phone");
    assert.equal(r.rail.overflowX, "auto");
    assert.ok(r.rail.scrollWidth > r.rail.clientWidth, "the rail strip doesn't overflow sideways");
    assert.ok(r.grip, "the sheet's grip isn't drawn");
    assert.equal(r.tabs, 22);
    assert.ok(r.tabHeight >= 44, `a rail tab is ${r.tabHeight}px tall`);
    assert.ok(r.targets > 20);
    assert.deepEqual(r.small, [], "frame targets under 44px");
    // Every screen at 390: its chunk loads, the page and panel never scroll sideways, and every visible
    // target in the dialog is at least 44px (buttons, links, boxes, pickers, switches, choice cards and
    // disclosure heads). The built screens add kit rows beside their own small buttons and CopyButton.
    const TARGETS = [
      "button",
      "a[href]",
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])',
      "select",
      "textarea",
      '[role="button"]:not(input)',
      '[role="switch"]:not(input)',
      '[role="radio"]:not(input)',
      '[role="checkbox"]:not(input)',
      '[role="tab"]:not(input)',
      "summary",
      "label.toggle",
      "label.choice",
      "label.confirm-option",
    ].join(", ");
    const tabs = await page.locator(".settings-rail .settings-tab").evaluateAll((els) => els.map((e) => e.id.replace(/^settings-tab-/, "")));
    assert.equal(tabs.length, 22, "the rail doesn't hold all 22 screens");
    const under: string[] = [];
    const exempted: string[] = [];
    for (const tab of tabs) {
      await settleScreen(tab);
      const s = await page.evaluate(scanPhoneTargets, { sel: TARGETS, screen: tab, allowed: INLINE_LINK_ALLOW });
      if (s.small.length) under.push(`${tab}: ${JSON.stringify(s.small)}`);
      if (s.exempt.length) exempted.push(`${tab}: ${JSON.stringify(s.exempt)}`);
      assert.ok(s.doc[0]! <= s.doc[1]!, `${tab} scrolls the page sideways: ${s.doc}`);
      assert.ok(s.panel[0]! <= s.panel[1]! + 1, `${tab}'s panel scrolls sideways: ${s.panel}`);
    }
    assert.deepEqual(under, [], `targets under 44px: ${under.join(" | ")}`);
    assert.ok(exempted.some((e) => e.startsWith("profiles: ") && e.includes('"File Format"')), `Profiles' "File Format" link was not the exempted one: ${JSON.stringify(exempted)}`);
    // The exemption is the named list only and stays narrow: a new inline small link not on the list is flagged,
    // and so is a link alone on its line and a link with a button class even inside running text (the probe's
    // 20px style just makes it small regardless of the CSS rule).
    await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>(".settings-modal .settings-panel")!;
      const wrap = document.createElement("div");
      wrap.id = "phone-probes";
      wrap.innerHTML =
        '<p>Read the <a href="#probe">Probe Inline Guide</a> before saving.</p><p><a href="#probe">Probe Standalone Link</a></p><p>Press the <a href="#probe" class="button button-sm button-ghost" style="min-height: 20px">Probe Button Link</a> before saving.</p>';
      panel.appendChild(wrap);
    });
    const probes = await page.evaluate(scanPhoneTargets, { sel: TARGETS, screen: "probe", allowed: INLINE_LINK_ALLOW });
    await page.evaluate(() => document.getElementById("phone-probes")?.remove());
    const probeSmall = probes.small.map((t) => t.label);
    const probeExempt = probes.exempt.map((t) => t.label);
    assert.ok(probeSmall.includes("Probe Inline Guide"), `a new inline small link not on the named exemption list wasn't flagged: ${JSON.stringify(probeSmall)}`);
    assert.ok(!probeExempt.includes("Probe Inline Guide"), "an unlisted inline text link was exempted");
    assert.ok(probeSmall.includes("Probe Standalone Link"), `a standalone small link wasn't flagged: ${JSON.stringify(probeSmall)}`);
    assert.ok(probeSmall.includes("Probe Button Link"), `a button-class link wasn't flagged: ${JSON.stringify(probeSmall)}`);
    // The inline text links the check exempted stay visible in the output (today: Profiles' "File Format").
    if (exempted.length) console.log(`phone: inline text links exempt from the 44px check: ${exempted.join(" | ")}`);
    // The Remove confirm's option row (Extensions; Kit 116): one whole-row label.confirm-option wrapping its checkbox
    // and words, at least 44px tall on a phone (SettingsDialog.css's phone rule: min-height var(--tap-min)).
    mkdirSync(join(s.agentDir, "sova"), { recursive: true });
    writeFileSync(join(s.agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: "phone-ext", title: "Phone Extension" }] }));
    await open("extensions");
    const remove = page.getByRole("button", { name: "Remove Phone Extension" });
    await remove.waitFor({ timeout: 15_000 });
    await remove.click();
    const option = page.locator('[data-item="extensions.remove#delete-data"]');
    await option.waitFor({ timeout: 10_000 });
    assert.equal(await option.evaluate((e) => e.tagName === "LABEL" && !!e.querySelector('input[type="checkbox"]') && !!e.querySelector(".confirm-option-label")), true, "the confirm option is one label wrapping its checkbox and words");
    const confirmScan = await page.evaluate(scanPhoneTargets, { sel: TARGETS, screen: "extensions", allowed: INLINE_LINK_ALLOW });
    assert.deepEqual(confirmScan.small, [], `targets under 44px in Extensions' Remove confirm: ${JSON.stringify(confirmScan.small)}`);
    assert.ok(confirmScan.doc[0]! <= confirmScan.doc[1]!, `the confirm scrolls the page sideways: ${confirmScan.doc}`);
    assert.ok(confirmScan.panel[0]! <= confirmScan.panel[1]! + 1, `Extensions' panel scrolls sideways: ${confirmScan.panel}`);
  });

  test("every screen: the frame can't be scrolled and every hidden checkbox and radio sits inside its own row", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("general");
    const tabs = await page.locator(".settings-rail .settings-tab").evaluateAll((els) => els.map((e) => e.id.replace(/^settings-tab-/, "")));
    assert.equal(tabs.length, 22, "the rail doesn't hold all 22 screens");
    const problems: string[] = [];
    const seen: string[] = [];
    {
      for (const tab of tabs) {
        await settleScreen(tab);
        const r = await page.evaluate(async () => {
          // Open every folded part so its boxes are in the DOM (details, Models' provider heads), then settle a frame.
          const m = document.querySelector<HTMLElement>(".settings-modal")!;
          const p = m.querySelector<HTMLElement>(".settings-panel")!;
          for (const d of p.querySelectorAll<HTMLDetailsElement>("details:not([open])")) d.open = true;
          for (const b of p.querySelectorAll<HTMLButtonElement>("button[data-item='models.list#twisty'][aria-expanded='false']")) b.click();
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          m.scrollTop = 10_000;
          const scrolled = m.scrollTop;
          m.scrollTop = 0;
          type Rect = { top: number; bottom: number; left: number; right: number };
          const rect = (e: Element): Rect => {
            const b = e.getBoundingClientRect();
            return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
          };
          const rowOf = (input: HTMLElement) => input.closest<HTMLElement>("label.toggle, label.choice") ?? input.closest<HTMLElement>("label") ?? input.parentElement;
          const boxInRow = (input: HTMLElement, row: HTMLElement) => {
            const ir = rect(input);
            const rr = rect(row);
            return ir.top >= rr.top - 1 && ir.bottom <= rr.bottom + 1 && ir.left >= rr.left - 1 && ir.right <= rr.right + 1;
          };
          const boxes = [...p.querySelectorAll<HTMLInputElement>("input[type=checkbox], input[type=radio]")];
          const bad: { label: string; kind: string; box: Rect; row: Rect }[] = [];
          for (const input of boxes) {
            const row = rowOf(input);
            if (!row) {
              bad.push({ label: input.getAttribute("aria-label") ?? input.id ?? "?", kind: input.type, box: rect(input), row: { top: 0, bottom: 0, left: 0, right: 0 } });
              continue;
            }
            if (!boxInRow(input, row)) bad.push({ label: (input.getAttribute("aria-label") ?? row.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30), kind: input.type, box: rect(input), row: rect(row) });
          }
          const last = boxes.at(-1);
          let focus: { scrollTop: number; focused: boolean; rowInPanel: boolean; boxInRow: boolean } | null = null;
          if (last) {
            last.focus();
            const pr = rect(p);
            const row = rowOf(last);
            focus = {
              scrollTop: m.scrollTop,
              focused: document.activeElement === last,
              rowInPanel: !!row && rect(row).top >= pr.top - 1 && rect(row).bottom <= pr.bottom + 1,
              boxInRow: !!row && boxInRow(last, row),
            };
            (document.activeElement as HTMLElement | null)?.blur();
          }
          return { scrolled, boxes: boxes.length, bad, focus };
        });
        assert.equal(r.scrolled, 0, `${tab}: a script scrolled the frame to ${r.scrolled}px`);
        if (!r.boxes) continue;
        seen.push(tab);
        if (r.bad.length) problems.push(`${tab}: ${JSON.stringify(r.bad)}`);
        if (r.focus?.focused) {
          assert.equal(r.focus.scrollTop, 0, `${tab}: focusing its last checkbox or radio scrolled the frame by ${r.focus.scrollTop}px`);
          assert.ok(r.focus.rowInPanel, `${tab}: its focused last box's row is outside the panel`);
          assert.ok(r.focus.boxInRow, `${tab}: its focused last box isn't inside its row`);
        }
      }
    }
    assert.deepEqual(problems, [], `hidden boxes outside their rows: ${problems.join(" | ")}`);
    assert.ok(seen.includes("models") && seen.includes("overseer"), `the sweep never reached a box on Models and Overseer (${seen.join(", ")})`);
  });

  test("one real save smoke: a staged Update switch saves with Save Changes, an at-once switch saves itself, both survive a reload", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("general");
    const toggle = (label: string) => dialog().getByRole("checkbox", { name: label }).or(dialog().getByRole("switch", { name: label }));
    const move = async (label: string, on: boolean) => {
      const c = toggle(label);
      await c.waitFor({ state: "attached", timeout: 15_000 });
      if ((await c.isChecked()) !== on) await c.evaluate((e) => ((e.closest("label") as HTMLElement | null) ?? (e as HTMLElement)).click());
      await until(`the switch "${label}" moves ${on ? "on" : "off"}`, async () => (await c.isChecked()) === on, 10_000);
    };
    const read = async <T,>(path: string): Promise<T> => (await page.evaluate(async (p) => (await fetch(p as string)).json(), path)) as T;
    const writes: { method: string; path: string; request: import("playwright-core").Request }[] = [];
    const onRequest = (r: import("playwright-core").Request) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/") && r.method() !== "GET") writes.push({ method: r.method(), path: u.pathname, request: r });
    };
    page.on("request", onRequest);
    try {
      const updatesBefore = await read<{ settings: { source: { kind: string } & Record<string, unknown>; autoCheck: boolean; autoUpgrade: boolean } }>("/api/updates");
      const contextBefore = await read<{ allowWithoutAsking: boolean }>("/api/settings/context-approval");
      // The staged Updates form: Save Changes sends one PUT to its own route, changing only the switch, and the
      // server stores it.
      const targetAutoCheck = !updatesBefore.settings.autoCheck;
      await move("Check for updates automatically", targetAutoCheck);
      await untilStatus("Unsaved: Updates");
      assert.equal(writes.length, 0, "a staged switch edit sent no write before Save Changes");
      const save = dialog().getByRole("button", { name: "Save Changes", exact: true });
      assert.equal(await save.isDisabled(), false, "Save Changes is disabled on a valid edit");
      const updatesPut = page.waitForRequest((r) => r.method() === "PUT" && new URL(r.url()).pathname === "/api/updates/settings", { timeout: 15_000 });
      await save.click();
      await untilStatus("Saved Updates.");
      await updatesPut;
      assert.deepEqual(writes.map((w) => ({ method: w.method, path: w.path })), [{ method: "PUT", path: "/api/updates/settings" }], "Save Changes sends exactly one write, the updates settings PUT");
      const updateBody = writes[0]!.request.postDataJSON() as { source: unknown; autoCheck: boolean; autoUpgrade: boolean };
      // Holding a release normalizes autoUpgrade off (updatesBodyOf); otherwise the sibling stays as stored.
      const expectedAutoUpgrade = updatesBefore.settings.source.kind === "release" ? false : updatesBefore.settings.autoUpgrade;
      assert.deepEqual(updateBody, { source: updatesBefore.settings.source, autoCheck: targetAutoCheck, autoUpgrade: expectedAutoUpgrade }, "the PUT carries the staged autoCheck, its sibling source and autoUpgrade as stored");
      const updatesAfter = await read<{ settings: { source: unknown; autoCheck: boolean; autoUpgrade: boolean } }>("/api/updates");
      assert.deepEqual(updatesAfter.settings, updateBody, "the server stores exactly the Updates save");
      // The at-once Context files and skills switch: one PUT to its own route carrying only its one key.
      const targetContext = !contextBefore.allowWithoutAsking;
      const contextPut = page.waitForRequest((r) => r.method() === "PUT" && new URL(r.url()).pathname === "/api/settings/context-approval", { timeout: 15_000 });
      await move("New context files and skills start on", targetContext);
      await contextPut;
      await until("the at-once switch finishes saving", async () => {
        const c = toggle("New context files and skills start on");
        return !(await c.isDisabled()) && (await c.getAttribute("aria-disabled")) === null && (await c.isChecked()) === targetContext;
      }, 10_000);
      assert.equal(await save.count(), 0, "the at-once switch left Save Changes up");
      assert.deepEqual(writes.map((w) => ({ method: w.method, path: w.path })), [{ method: "PUT", path: "/api/updates/settings" }, { method: "PUT", path: "/api/settings/context-approval" }], "the at-once switch sends exactly one more write, PUT /api/settings/context-approval");
      const contextBody = writes[1]!.request.postDataJSON() as { allowWithoutAsking: boolean };
      assert.deepEqual(contextBody, { allowWithoutAsking: targetContext }, "the PUT carries only allowWithoutAsking, its sibling keys absent");
      assert.deepEqual(Object.keys(contextBody), ["allowWithoutAsking"], "the PUT carries no other key");
      const contextAfter = await read<{ allowWithoutAsking: boolean }>("/api/settings/context-approval");
      assert.deepEqual(contextAfter, { allowWithoutAsking: targetContext }, "the server stores the at-once save");
      // Reload: both values come back from the server (and its reads still hold).
      await open("general");
      await until("the staged switch reads back after reload", async () => (await toggle("Check for updates automatically").isChecked()) === targetAutoCheck, 15_000);
      await until("the at-once switch reads back after reload", async () => (await toggle("New context files and skills start on").isChecked()) === targetContext, 15_000);
      const updatesReloaded = await read<{ settings: { source: unknown; autoCheck: boolean; autoUpgrade: boolean } }>("/api/updates");
      assert.deepEqual(updatesReloaded.settings, updateBody, "the reload's GET reads the saved Updates settings");
      const contextReloaded = await read<{ allowWithoutAsking: boolean }>("/api/settings/context-approval");
      assert.deepEqual(contextReloaded, { allowWithoutAsking: targetContext }, "the reload's GET reads the saved Context files and skills switch");
      assert.deepEqual(writes.map((w) => ({ method: w.method, path: w.path })), [{ method: "PUT", path: "/api/updates/settings" }, { method: "PUT", path: "/api/settings/context-approval" }], "the reload and its reads sent no additional write");
      // An invalid staged branch name: the box goes red and keeps the text, Save Changes waits, nothing is written.
      const updateFrom = dialog().getByRole("combobox", { name: "Update from", exact: true });
      await updateFrom.selectOption("branch");
      await until("the Branch source is picked", async () => (await updateFrom.inputValue()) === "branch", 10_000);
      const branch = dialog().getByRole("textbox", { name: "Branch", exact: true });
      await branch.waitFor({ state: "visible", timeout: 15_000 });
      await branch.fill("bad branch");
      await until("the invalid Branch box turns red", async () => (await branch.getAttribute("aria-invalid")) === "true", 10_000);
      assert.equal(await branch.inputValue(), "bad branch", "the Branch box keeps the invalid text as typed");
      assert.equal(await save.isDisabled(), true, "Save Changes waits over an invalid Branch");
      assert.deepEqual(writes.map((w) => ({ method: w.method, path: w.path })), [{ method: "PUT", path: "/api/updates/settings" }, { method: "PUT", path: "/api/settings/context-approval" }], "an invalid staged edit sent no write");
    } finally {
      page.off("request", onRequest);
    }
  });

  test("a link inside a screen switches screens and takes focus into the new panel", async () => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await open("accounts");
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

  // ---- The Settings change card in a real transcript (folded in from forms-settings-card-browser) ----
  const kept = (n: number) => Array.from({ length: n }, (_, i) => ({ field: `field${i}`, label: `A setting ${i + 1}`, from: false, to: true, fromText: "Off", toText: "On" }));
  const card = (over: Partial<SettingsCardView>): SettingsCardView =>
    ({ id: "sw_1", kind: "sova", place: "Sova-wide", state: "waiting", title: "Turn on the review desk", why: "You asked for a second look at each branch.", by: { kind: "project-overseer" }, createdAt: new Date().toISOString(), kept: kept(2), files: [], grants: [], lands: null, diff: "", fingerprint: "f1", ...over }) as SettingsCardView;
  const grant = { key: "g1", setting: "experimental" as never, what: "lets chats run unattended" };
  const file = (path: string) => ({ setting: "profiles" as never, path, change: "changed" as const, summary: "A profile" });
  const SHAPES: { name: string; details: SettingsToolDetails; widths: number[] }[] = [
    { name: "a Sova-wide card: why, where, one row", details: { kind: "settings-card", projectId: null, card: card({ kept: kept(1) }), appliedNow: [] }, widths: [1440, 390] },
    { name: "three rows and a grant, no why", details: { kind: "settings-card", projectId: null, card: card({ why: "", kept: kept(3), grants: [grant] }), appliedNow: [] }, widths: [1440, 390] },
    { name: "a project's files", details: { kind: "settings-card", projectId: "p1", card: card({ id: "sc_1", kind: undefined, place: undefined, kept: [], lands: "main in /srv/app", files: [file(".sova/profiles/a.md"), file(".sova/profiles/b.md")] }), appliedNow: [] }, widths: [1440] },
    { name: "applied at once", details: { kind: "settings-card", projectId: "p1", card: null, appliedNow: [0, 1].map((i) => ({ id: `h${i}`, at: new Date().toISOString(), field: `field${i}`, from: false, to: true, by: { kind: "project-overseer" as const } })) }, widths: [1440] },
  ];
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
  test("the change card shows with no layout jump: its placeholder holds the card's height, at desktop and phone width", async () => {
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
        const after = page.getByText(/waits for your Apply/).last();
        await after.waitFor();
        // Re-read a box until the row holds still: a live transcript update can replace the row for a moment.
        const boxOf = async (loc: ReturnType<Page["locator"]>) => {
          let b: { x: number; y: number; width: number; height: number } | null = null;
          await until("the element has a box", async () => (b = await loc.boundingBox()) !== null, 10_000);
          return b!;
        };
        // How far below the card's row the row after it sits: unchanged when the card replaces its placeholder.
        const gap = async (row: typeof pending) => Math.round((await boxOf(after)).y - (await boxOf(row)).y);
        const placeholder = Math.round((await boxOf(pending)).height);
        const before = await gap(pending);
        release();
        const drawn = page.locator("[data-settings-card]");
        await drawn.waitFor({ timeout: 30_000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const real = Math.round((await boxOf(drawn)).height);
        const moved = (await gap(drawn)) - before;
        await page.unroute(/SettingsChangeCard[^/]*\.js$/);
        // A pixel or two of rounding is no jump; the old estimate (104 + 44 a row) moved the next row 73 to 108 px.
        if (Math.abs(moved) > 4) jumps.push(`${name} at ${width}px: placeholder ${placeholder}, card ${real}, the next row moved ${moved}px`);
      }
    }
    assert.deepEqual(jumps, []);
  });

  test("a failed card load offers Try Again; Try Again imports the code afresh, draws the card and focuses its title", async () => {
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
    // Let the failed import settle first, then allow the code to load: nothing may ask for it until Try Again.
    await page.waitForLoadState("networkidle");
    failing = false;
    const retried = await page.waitForRequest((r) => /SettingsChangeCard[^/]*\.js$/.test(r.url()), { timeout: 500 }).then(
      () => true,
      () => false,
    );
    assert.equal(retried, false, "nothing asks for the code again on its own");
    await page.locator("[data-settings-card-retry]").click();
    const drawn = page.locator("[data-settings-card]");
    await drawn.waitFor({ timeout: 30_000 });
    assert.ok(asked >= 1, "Try Again asked for the card's code again");
    assert.equal(await page.locator("[data-settings-card-failed]").count(), 0);
    await until("focus lands on the card's title", () => drawn.locator(".card-title").evaluate((el) => el === document.activeElement), 5_000, () => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) ?? "none"));
    await page.unroute(/SettingsChangeCard[^/]*\.js$/);
  });

  test("typing: every control kind the declarations use keeps its element, focus and keys, and across a server push", async () => {
    // The kinds come from the declarations: a new control kind without a case here fails this list. Composite,
    // action and fact are not row controls (editors draw composites; actions and facts are not settings).
    const declaredKinds = [...new Set(settingsList().flatMap((d) => (d.kind === "composite" || d.kind === "action" || d.kind === "fact" ? [] : [d.kind])))].sort();
    const coveredKinds = [...new Set(TYPING_FIXTURE_CASES.map((c) => (c.kind === "text-long" ? "text" : c.kind)))].sort();
    assert.deepEqual(coveredKinds, declaredKinds, "the typing cases don't cover every control kind the declarations use");
    assert.equal(TYPING_FIXTURE_CASES.filter((c) => c.kind === "text" || c.kind === "text-long").length, 2, "both a one-line and a long text box are checked");
    for (const c of TYPING_FIXTURE_CASES) {
      const d = settingsList().find((x) => x.id === c.id);
      assert.ok(d, `${c.id} is a declared setting`);
      assert.equal(d.kind, c.kind === "text-long" ? "text" : c.kind, `${c.id} is a ${d.kind}, not a ${c.kind}`);
      if (c.kind === "text-long") assert.ok(d.rule?.kind === "text" && d.rule.max >= 1000, `${c.id} draws the long text box with its count`);
      if (c.kind === "text") assert.ok(!(d.rule?.kind === "text" && d.rule.max >= 1000), `${c.id} draws the one-line text box`);
    }

    await page.setViewportSize({ width: 900, height: 500 });
    // The kit's own rows on the trunk's kit-drawn screen (Alignment): a switch and a choice card's radio.
    await open("alignment");
    const align = page.locator("#settings-panel-alignment");
    await align.locator('[data-item="alignment.visuals"]').waitFor({ timeout: 15_000 });
    await untilReadable("alignment");
    const switchBox = align.locator('[data-item="alignment.visuals"] input[type="checkbox"]');
    await switchBox.focus();
    await until("Alignment's switch is focused and on", () => switchBox.evaluate((e) => document.activeElement === e && !(e as HTMLInputElement).disabled), 10_000);
    const switchEl = await switchBox.elementHandle();
    const wasOn = await switchBox.isChecked();
    await page.keyboard.press("Space");
    await until(
      "Alignment's switch moves with Space, keeping its element and focus",
      async () => (await switchBox.isChecked()) !== wasOn && (await switchEl!.evaluate((e) => e.isConnected && document.activeElement === e)),
      10_000,
    );
    const carefulCard = align.locator('[data-item="alignment.eagerness#careful"]');
    const carefulRadio = carefulCard.locator('input[type="radio"]');
    await carefulRadio.focus();
    await until("Alignment's careful radio is focused and on", () => carefulRadio.evaluate((e) => document.activeElement === e && !(e as HTMLInputElement).disabled), 10_000);
    const carefulEl = await carefulRadio.elementHandle();
    const cardEl = await carefulCard.elementHandle();
    await page.keyboard.press("Space");
    await until(
      "Alignment's choice card radio picks Careful with Space, keeping its element and focus",
      async () => (await carefulRadio.isChecked()) && (await carefulEl!.evaluate((e) => e.isConnected && document.activeElement === e)) && (await cardEl!.evaluate((e) => e.isConnected)),
      10_000,
    );

    // The other kinds — and a server push on each kind — on the typing fixture page: the Chrome file builds the
    // fixture as its own test-only bundle (never in the app) and mounts it inside the open General panel, over the
    // real dialog and kit rows.
    await open("general");
    const fixture = await mountTypingFixture();
    await untilReadable("general");
    const push = (patch: Record<string, unknown>) =>
      page.evaluate(async (p) => {
        await (window as unknown as { __typingFixture: { push(patch: Record<string, unknown>): Promise<void> } }).__typingFixture.push(p);
      }, patch);
    const sameFocused = (el: import("playwright-core").ElementHandle | null) => el!.evaluate((e) => e.isConnected && document.activeElement === e);
    const row = (id: string) => fixture.locator(`[data-item="${id}"]`);

    // Typed kinds: every key stays in the same element and focus, and a push of the stored value keeps the edit as typed.
    for (const c of [
      { id: "overseer.running-at-once", kind: "number", text: "123", server: 99 },
      { id: "mesh.host-name", kind: "text", text: "abc", server: "other-host" },
      { id: "overseer.notes", kind: "text-long", text: "abc", server: "changed on the server" },
    ] as const) {
      const r = row(c.id);
      await r.waitFor({ timeout: 10_000 });
      const box = r.locator(c.kind === "text-long" ? "textarea" : "input");
      await keepsFocus(box, `${c.kind} box ${c.id}`, c.text);
      if (c.kind === "text-long") {
        assert.equal(await fixture.locator('[id="setting-overseer.notes-count"]').textContent(), "3 / 8,000", "the long text box counts the keys as typed");
      }
      const el = await box.elementHandle();
      await push({ [c.id]: c.server });
      assert.ok(await sameFocused(el), `${c.kind} box lost its element or focus across a push`);
      assert.equal(await box.inputValue(), c.text, `${c.kind} box lost its typed text across a push`);
      if (c.kind === "text-long") assert.equal(await fixture.locator('[id="setting-overseer.notes-count"]').textContent(), "3 / 8,000");
    }

    // List row: every key in its line input stays; a push of the list's saved value keeps the edit as typed.
    const listRow = row("models.providers-off");
    await listRow.waitFor({ timeout: 10_000 });
    const line = listRow.locator("input").first();
    await keepsFocus(line, "list row's line", "abc");
    const lineEl = await line.elementHandle();
    await push({ "models.providers-off": ["server-one", "server-two"] });
    assert.ok(await sameFocused(lineEl), "the list row lost its line element or focus across a push");
    assert.equal(await line.inputValue(), "abc", "the list row lost its typed text across a push");

    // Switch: a push changes the shown value without rebuilding the box; Space then moves it in the same element.
    const sw = row("alignment.visuals").locator('input[type="checkbox"]');
    await sw.focus();
    const swEl = await sw.elementHandle();
    await push({ "alignment.visuals": true });
    assert.ok((await sw.isChecked()) && (await sameFocused(swEl)), "the switch lost its element or focus following a pushed value");
    await page.keyboard.press("Space");
    assert.ok(!(await sw.isChecked()) && (await sameFocused(swEl)), "Space didn't move the switch in the same element and focus");

    // Choice card's radio: a push picks another option without rebuilding the radio or its card; Space picks back.
    const fixtureCarefulCard = row("alignment.eagerness").locator('[data-item="alignment.eagerness#careful"]');
    const fixtureCareful = fixtureCarefulCard.locator('input[type="radio"]');
    const fixtureEager = row("alignment.eagerness").locator('[data-item="alignment.eagerness#eager"] input[type="radio"]');
    await fixtureCareful.focus();
    const fixtureCarefulEl = await fixtureCareful.elementHandle();
    const fixtureCardEl = await fixtureCarefulCard.elementHandle();
    await push({ "alignment.eagerness": "careful" });
    assert.ok((await fixtureCareful.isChecked()) && (await sameFocused(fixtureCarefulEl)) && (await fixtureCardEl!.evaluate((e) => e.isConnected)), "the radio lost its element, card or focus following a pushed choice");
    await fixtureEager.focus();
    const fixtureEagerEl = await fixtureEager.elementHandle();
    await page.keyboard.press("Space");
    assert.ok((await fixtureEager.isChecked()) && (await sameFocused(fixtureEagerEl)), "Space didn't pick the other radio in the same element and focus");

    // Model picker: a push changes the shown ref in the same select, still focused.
    const picker = row("overseer.model").locator("select");
    await picker.focus();
    const pickerEl = await picker.elementHandle();
    await push({ "overseer.model": "mock/other" });
    assert.equal(await picker.inputValue(), "mock/other", "the model picker didn't show the pushed ref");
    assert.ok(await sameFocused(pickerEl), "the model picker lost its element or focus following a pushed ref");
  });

  test("a kit switch and a kit button keep focus through their own write and work again once it lands", async () => {
    await page.setViewportSize({ width: 900, height: 500 });
    await open("general");
    const switchWaits: (() => void)[] = [];
    const actionWaits: (() => void)[] = [];
    let switchWrites = 0;
    let actionWrites = 0;
    await page.route("**/__kit119/switch", async (route) => {
      switchWrites++;
      const body = route.request().postDataJSON() as { value: boolean };
      await new Promise<void>((resolve) => switchWaits.push(resolve));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ value: body.value }) });
    });
    await page.route("**/__kit119/action", async (route) => {
      actionWrites++;
      await new Promise<void>((resolve) => actionWaits.push(resolve));
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    try {
      const fixture = await mountTypingFixture();
      await untilReadable("general");
      const sameFocused = (el: import("playwright-core").ElementHandle | null) => el!.evaluate((e) => e.isConnected && document.activeElement === e);

      // Immediate switch: Space starts its write; held open, the switch is aria-disabled (not disabled) and keeps
      // focus; a second Space after it lands moves it and starts the next write.
      const switchBox = fixture.locator('[data-item="general.context-approval"] input[type="checkbox"]');
      await switchBox.waitFor({ state: "attached", timeout: 15_000 });
      await until("the kit switch is enabled", () => switchBox.evaluate((e) => !(e as HTMLInputElement).disabled && e.getAttribute("aria-disabled") !== "true"), 10_000);
      await switchBox.focus();
      const switchEl = await switchBox.elementHandle();
      const before = await switchBox.isChecked();
      const firstWrite = page.waitForRequest((r) => r.url().endsWith("/__kit119/switch"));
      await page.keyboard.press("Space");
      await firstWrite;
      await until("the switch's own write runs with the switch aria-disabled and focused", () => switchBox.evaluate((e, prev) => (e as HTMLInputElement).checked !== prev && e.getAttribute("aria-disabled") === "true" && !(e as HTMLInputElement).disabled && document.activeElement === e, before), 10_000);
      assert.equal(switchWrites, 1, "one switch write is in flight");
      await until("the switch route holds the write", async () => switchWaits.length === 1, 10_000);
      switchWaits.shift()!();
      await until("the switch's write lands, focus still on it", () => switchBox.evaluate((e) => e.getAttribute("aria-disabled") === null && document.activeElement === e), 10_000);
      const moved = await switchBox.isChecked();
      const secondWrite = page.waitForRequest((r) => r.url().endsWith("/__kit119/switch"));
      await page.keyboard.press("Space");
      await secondWrite;
      await until("the second Space moves the switch and starts its own next write, still focused", () => switchBox.evaluate((e, prev) => (e as HTMLInputElement).checked !== prev && e.getAttribute("aria-disabled") === "true" && document.activeElement === e, moved), 10_000);
      await until("the second switch route holds the write", async () => switchWaits.length === 1, 10_000);
      switchWaits.shift()!();
      await until("the second switch write lands", () => switchBox.evaluate((e) => e.getAttribute("aria-disabled") === null), 10_000);
      assert.ok(await sameFocused(switchEl), "the switch kept its element and focus through both writes");

      // ButtonRow press: its action held open, the button is aria-disabled (not disabled) and keeps focus; after it
      // lands a second Space presses it again.
      // Kit item 125 puts an action's mark on its ButtonRow root; the opener button is inside that row.
      const button = fixture.locator('[data-row="general.fixture-press"] button');
      await button.waitFor({ state: "attached", timeout: 10_000 });
      await until("the fixture button is enabled", () => button.evaluate((e) => !(e as HTMLButtonElement).disabled && e.getAttribute("aria-disabled") === null), 10_000);
      await button.focus();
      const buttonEl = await button.elementHandle();
      const firstPress = page.waitForRequest((r) => r.url().endsWith("/__kit119/action"));
      await page.keyboard.press("Space");
      await firstPress;
      await until("the button's action runs with the button aria-disabled and focused", () => button.evaluate((e) => e.getAttribute("aria-disabled") === "true" && e.getAttribute("aria-busy") === "true" && !(e as HTMLButtonElement).disabled && document.activeElement === e), 10_000);
      assert.equal(actionWrites, 1, "one button action is in flight");
      await until("the action route holds the press", async () => actionWaits.length === 1, 10_000);
      actionWaits.shift()!();
      await until("the button's action lands, focus still on it", () => button.evaluate((e) => e.getAttribute("aria-disabled") === null && e.getAttribute("aria-busy") === null && document.activeElement === e), 10_000);
      const secondPress = page.waitForRequest((r) => r.url().endsWith("/__kit119/action"));
      await page.keyboard.press("Space");
      await secondPress;
      await until("the button can be pressed again after its action", () => button.evaluate((e) => e.getAttribute("aria-disabled") === "true" && document.activeElement === e), 10_000);
      await until("the second action route holds the press", async () => actionWaits.length === 1, 10_000);
      actionWaits.shift()!();
      await until("the button's second action lands", () => button.evaluate((e) => e.getAttribute("aria-disabled") === null), 10_000);
      assert.equal(actionWrites, 2, "the second press ran the action again");
      assert.ok(await sameFocused(buttonEl), "the button kept its element and focus through both actions");
    } finally {
      await page.unroute("**/__kit119/switch");
      await page.unroute("**/__kit119/action");
    }
  });

  test("Themes' card titles wrap a long unbroken name, clamp to two lines and stay inside the card clear of the check mark", async () => {
    await page.setViewportSize({ width: 900, height: 700 });
    await open("themes");
    const selected = page.locator("#settings-panel-themes .composite-grid-card:has(.settings-theme-check)").first();
    await selected.waitFor({ state: "visible", timeout: 20_000 });
    const m = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>("#settings-panel-themes .composite-grid-card:has(.settings-theme-check)");
      if (!card) return null;
      const title = card.querySelector<HTMLElement>(".choice-title")!;
      const check = card.querySelector<HTMLElement>(".settings-theme-check")!;
      // A long theme name with no spaces: only wrap-anywhere keeps it inside the card.
      title.textContent = "VeryLongUnbrokenThemeName".repeat(8);
      const cs = getComputedStyle(title);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      const cardR = card.getBoundingClientRect();
      const titleR = title.getBoundingClientRect();
      const checkR = check.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(title);
      const rects = [...range.getClientRects()].map((b) => ({ left: b.left, right: b.right, top: b.top, bottom: b.bottom }));
      return {
        card: { left: cardR.left, right: cardR.right, top: cardR.top, bottom: cardR.bottom },
        title: { left: titleR.left, right: titleR.right, top: titleR.top, bottom: titleR.bottom, height: titleR.height },
        check: { left: checkR.left, right: checkR.right, top: checkR.top, bottom: checkR.bottom },
        lineHeight: lh,
        rects,
      };
    });
    assert.ok(m, "Themes drew a selected card with its check mark");
    assert.ok(m.check.right - m.check.left > 0 && m.check.right <= m.card.right + 1, "the check mark sits inside the card at its right edge");
    // Wrapped to two lines of the unbroken name, and clamped there (not one overflowing line, not many lines).
    assert.ok(m.title.height >= m.lineHeight * 1.5, `the long title wrapped onto two lines (height ${m.title.height}, line ${m.lineHeight})`);
    assert.ok(m.title.height <= m.lineHeight * 2 + 2, `the long title is clamped to two lines (height ${m.title.height}, line ${m.lineHeight})`);
    assert.ok(m.title.left >= m.card.left - 1 && m.title.right <= m.card.right + 1, `the title box stays inside the card (${JSON.stringify(m.title)} vs ${JSON.stringify(m.card)})`);
    assert.ok(m.rects.length > 0, "the title has text boxes");
    for (const r of m.rects) {
      assert.ok(r.left >= m.card.left - 1 && r.right <= m.card.right + 1, `a wrapped title line stays inside the card (${JSON.stringify(r)} vs ${JSON.stringify(m.card)})`);
      assert.ok(r.right <= m.check.left + 1, `a wrapped title line stays clear of the check mark (${JSON.stringify({ r, checkLeft: m.check.left })})`);
    }
  });

  test("Keyboard keeps keys beside their descriptions on wide rows and above them on narrow ones", async () => {
    await open("keyboard");
    const row = page.locator("#settings-panel-keyboard .kb-row").first();
    await row.waitFor();
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const m = await row.evaluate((el) => {
        const key = el.querySelector("button")!.getBoundingClientRect();
        const hint = el.querySelector(".row-hint")!.getBoundingClientRect();
        const panel = el.closest(".settings-panel")!;
        return { width: innerWidth, height: el.clientHeight, tap: key.height, beside: key.left >= hint.right, above: key.bottom <= hint.top, overflow: panel.scrollWidth - panel.clientWidth };
      });
      assert.equal(m.width, width);
      assert.equal(m.overflow, 0);
      assert.ok(m.tap >= 44);
      if (width === 1440) assert.ok(m.beside && m.height <= 64, `one compact row: ${JSON.stringify(m)}`);
      else assert.ok(m.above);
    }
  });

  test("Save Changes keeps the focus while it saves and when the save fails, saves once, and hands it to Close once nothing is left to save", async () => {
    await open("alignment");
    const save = dialog().locator(".settings-foot-edit");
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim());
    const alignRoute = /\/api\/.*align/;
    let writes = 0;
    let fail = true;
    let release = (): void => {};
    await page.route(alignRoute, async (route) => {
      if (route.request().method() === "GET") return route.continue();
      writes++;
      await new Promise<void>((resolve) => (release = resolve));
      return fail ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"fixture"}' }) : route.continue();
    });
    const card = dialog().locator('[data-item="alignment.style"] label.choice:not(:has(input:checked))').first();
    const before = await dialog().locator('[data-item="alignment.style"] input:checked').getAttribute("value");
    try {
      await card.waitFor({ timeout: 15_000 });
      await card.click();
      await save.waitFor({ timeout: 10_000 });
      await save.focus();
      for (const outcome of ["failed", "saved"] as const) {
        fail = outcome === "failed";
        writes = 0;
        await page.keyboard.press("Enter");
        await until("the save is on its way", () => Promise.resolve(writes === 1), 10_000);
        assert.equal(await focused(), "Saving…", "the focus stays on the button while it saves");
        await page.keyboard.press("Enter");
        release();
        const then = outcome === "failed" ? "Save Changes" : "Close";
        await until(`${outcome}: focus is on ${then}`, async () => (await focused()) === then, 10_000, async () => String(await focused()));
        assert.equal(writes, 1, "a second press while it saves writes nothing");
      }
    } finally {
      release();
      await page.unroute(alignRoute);
      if (before !== null) {
        await dialog().locator(`[data-item="alignment.style"] input[value="${before}"]`).evaluate((e) => (e as HTMLElement).click());
        if ((await save.count()) > 0) await save.click();
        await untilStatus(/Saved|No unsaved/);
      }
    }
  });

  test("Keyboard's Delete Set confirm takes its own full-width row below the set actions, with its card border", async () => {
    await page.setViewportSize({ width: 900, height: 700 });
    await page.goto("about:blank");
    await page.goto(`${s.base}/#/settings/general`);
    await dialog().waitFor({ timeout: 30_000 });
    const original = (await page.evaluate(async () => (await fetch("/api/settings/keybindings")).json())) as { revision: number; document: { sets: Record<string, unknown>[] } & Record<string, unknown> };
    const withSecond = { ...original.document, sets: [...original.document.sets, { id: "laptop", name: "Laptop", defaults: {}, overrides: {} }] };
    const seeded = (await page.evaluate(async ({ revision, document }) => {
      const r = await fetch("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, document }) });
      return { ok: r.ok, status: r.status, body: await r.json() };
    }, { revision: original.revision, document: withSecond })) as { ok: boolean; status: number; body: { revision: number } };
    assert.ok(seeded.ok, `seeding a second key set: ${seeded.status}`);
    try {
      await open("keyboard");
      const actions = page.locator("#settings-panel-keyboard .kb-set-actions");
      await actions.waitFor({ state: "visible", timeout: 20_000 });
      const deleteButton = actions.locator('[data-item="keyboard.delete-set"] button').first();
      await until("Delete Set is enabled with a second set", async () => (await deleteButton.isVisible()) && !(await deleteButton.isDisabled()), 15_000);
      await deleteButton.click();
      const confirm = actions.locator('.confirm[data-item="keyboard.delete-set#confirm"]');
      await confirm.waitFor({ state: "visible", timeout: 10_000 });
      // The question stands in its button's place and takes the focus: on Cancel, so a second Enter deletes nothing.
      // Escape and Cancel each bring the button back, focused, with Settings still open.
      const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim());
      for (const leave of ["Escape", "Enter"] as const) {
        assert.equal(await deleteButton.isVisible(), false, "the button is gone while its question is open");
        await until("focus is on Cancel", async () => (await focused()) === "Cancel", 5_000, async () => String(await focused()));
        await page.keyboard.press(leave);
        await confirm.waitFor({ state: "detached", timeout: 10_000 });
        assert.equal(await deleteButton.isVisible(), true, `${leave} on Cancel brings the button back`);
        await until("focus is back on Delete Set", async () => (await focused()) === "Delete Set", 5_000, async () => String(await focused()));
        assert.equal(await dialog().isVisible(), true, "Settings stays open");
        await deleteButton.click();
        await confirm.waitFor({ state: "visible", timeout: 10_000 });
      }
      const m = await page.evaluate(() => {
        const cluster = document.querySelector<HTMLElement>("#settings-panel-keyboard .kb-set-actions")!;
        const confirmEl = cluster.querySelector<HTMLElement>('.confirm[data-item="keyboard.delete-set#confirm"]')!;
        const buttons = [...cluster.querySelectorAll<HTMLElement>("button")].filter((b) => !confirmEl.contains(b));
        const cr = cluster.getBoundingClientRect();
        const fr = confirmEl.getBoundingClientRect();
        const maxBottom = Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom));
        const cs = getComputedStyle(cluster);
        const ccs = getComputedStyle(confirmEl);
        return {
          alignItems: cs.alignItems,
          confirmTop: fr.top,
          maxBottom,
          confirmLeft: fr.left,
          confirmRight: fr.right,
          confirmWidth: fr.width,
          clusterLeft: cr.left,
          clusterRight: cr.right,
          clusterWidth: cr.width,
          borderStyle: ccs.borderTopStyle,
          borderWidth: parseFloat(ccs.borderTopWidth),
          flexDirection: ccs.flexDirection,
        };
      });
      assert.match(m.alignItems, /^(flex|flow)-start$/, "the set actions align to the start, not stretched by the confirm");
      assert.ok(m.confirmTop >= m.maxBottom - 1, `the confirm sits below the action buttons (${JSON.stringify(m)})`);
      assert.ok(m.confirmLeft >= m.clusterLeft - 2 && m.confirmRight <= m.clusterRight + 2, `the confirm spans the cluster's width (${JSON.stringify(m)})`);
      assert.ok(m.confirmWidth >= m.clusterWidth - 2, `the confirm takes the full row (${JSON.stringify(m)})`);
      assert.equal(m.borderStyle, "solid", "the confirm keeps its card border");
      assert.ok(m.borderWidth > 0, "the confirm's border is drawn");
      assert.equal(m.flexDirection, "column", "the confirm stacks its question and actions");
      await confirm.locator('[data-item="keyboard.delete-set#cancel"]').click();
    } finally {
      await page
        .evaluate(async ({ revision, document }) => {
          await fetch("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, document }) });
        }, { revision: seeded.body.revision, document: original.document })
        .catch(() => undefined);
    }
  });
});
