// Run: pnpm test:int server/message-box-short-window-browser.integration.test.ts
// The message box in a short window, a phone with its keyboard open or on its side, in a real browser
// (§chat.composer/behavior, §chat.shell-mode/card; src/design/base.css, .composer-fit): what is above a long draft gives
// way and scrolls in place, so its caret, Send and the foot stay on the screen; in every taller window nothing shrinks.
// Against a throwaway server (message-box-browser.test.helper.ts). Chrome or Chromium must be installed.
import assert from "node:assert/strict";
import { describe } from "node:test";
import { until } from "./forms-browser.test.helper";
import { box, chat, chatHash, opened, skip, test, useMessageBox } from "./message-box-browser.test.helper";

useMessageBox();

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

describe("the message box in a short window, in a browser", { timeout: 300_000, skip }, () => {
  for (const [w, h] of [[390, 500], [360, 480], [475, 330]] as const)
    test(`${w} x ${h}, a phone with its keyboard open: whatever pictures stand above a long draft, its caret, Send and the foot stay on the screen`, async () => {
      const { page, ctx } = await opened(chatHash(chat.path), w);
      try {
        await page.setViewportSize({ width: w, height: h });
        await box(page).waitFor({ timeout: 30_000 });
        await box(page).fill(Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join("\n"));
        const row = (n: number) => box(page).evaluate((el: HTMLTextAreaElement, n) => el.setSelectionRange(n * 7 - 1, n * 7 - 1), n);
        /** Everything that must stay, the caret on the draft's line `n`. */
        const holds = async (why: string, n: number) => {
          const at = () => page.evaluate((n) => {
            const input = document.querySelector<HTMLTextAreaElement>("textarea.composer-input")!;
            const { lineHeight, paddingTop } = getComputedStyle(input);
            const [top, bottom] = [n - 1, n].map((i) => parseFloat(paddingTop) + i * parseFloat(lineHeight) - input.scrollTop);
            const inside = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 0.5; };
            // Less the few pixels under a line's letters, which the browser itself leaves out.
            return { caret: top! >= -4 && bottom! <= input.clientHeight + 4, head: inside(".session-head"), box: inside("textarea.composer-input"), lines: input.clientHeight >= 3 * parseFloat(lineHeight), send: inside('.composer button[type="submit"]'), foot: inside(".composer-foot") };
          }, n);
          await until(why, async () => Object.values(await at()).every(Boolean), 5_000, async () => JSON.stringify(await at()));
        };
        await holds("nothing above it", 8);
        // The draft is drawn before a picture comes, as any draft someone typed is.
        await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
        const attach = async (from: number, to: number) => {
          await page.locator('.composer input[type="file"]').setInputFiles(Array.from({ length: to - from }, (_, i) => ({ name: `poster-${from + i}.png`, mimeType: "image/png", buffer: PNG })));
          await until("the pictures are attached", async () => (await page.locator(".composer .attachment").count()) === to);
        };
        await attach(0, 2);
        await holds("two pictures that came while the draft stood", 8);
        await row(6);
        await attach(2, 6);
        await holds("six pictures", 6);
        const reached = await page.locator(".attachments button").evaluateAll((all) => all.filter((b) => {
          b.scrollIntoView({ block: "nearest" });
          const r = b.getBoundingClientRect();
          return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }).length);
        assert.equal(reached, 0, "no button is out of reach");
        await holds("after scrolling through them", 6);
      } finally {
        await ctx.close();
      }
    });

  // Above the limit of the short window's rules (base.css, .composer-fit): just above where all of this fits there.
  for (const [w, h] of [[390, 640], [390, 844], [1440, 561], [1440, 900]] as const)
    test(`${w} x ${h}, not a short window: nothing above the box or in it shrinks or scrolls, however often a picture comes`, async () => {
      const { page, ctx } = await opened(chatHash(chat.path), w);
      try {
        await page.setViewportSize({ width: w, height: h });
        await box(page).waitFor({ timeout: 30_000 });
        await box(page).fill(Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join("\n"));
        const attach = async (name: string) => {
          await page.locator('.composer input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: PNG });
          await page.getByRole("button", { name: `Remove ${name}` }).waitFor();
        };
        await attach("first.png");
        await attach("second.png");
        // The short window's rules all hang on this class or on the list of running commands: without it, the same boxes.
        const same = await page.evaluate(() => {
          const composer = document.querySelector(".composer")!;
          const boxes = () => [".transcript-wrap", ".composer", ...["", " *"].map((q) => `.composer-inner${q}`)].flatMap((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return `${e.classList[0] ?? e.tagName} ${r.x} ${r.y} ${r.width} ${r.height}`; }));
          const now = boxes();
          composer.classList.remove("composer-fit");
          const plain = boxes();
          composer.classList.add("composer-fit");
          return { count: now.length, moved: now.filter((b, i) => b !== plain[i]) };
        });
        assert.ok(same.count > 30, `${same.count} boxes`);
        assert.deepEqual(same.moved, []);
        await page.evaluate(() => {
          const w = window as unknown as { frames: number; squeezed: string[] };
          Object.assign(w, { frames: 0, squeezed: [] });
          const look = () => {
            w.frames++;
            for (const e of document.querySelectorAll(".attachments, textarea.composer-input")) if (e.scrollHeight > e.clientHeight + 1 || (!e.matches("textarea") && getComputedStyle(e).overflowY !== "visible")) w.squeezed.push(`${e.className} ${e.clientHeight} of ${e.scrollHeight}`);
            if (document.querySelector(".composer-foot")!.getBoundingClientRect().bottom > innerHeight + 0.5) w.squeezed.push("the foot is off");
            requestAnimationFrame(look);
          };
          look();
        });
        for (let i = 0; i < 10; i++) {
          await attach(`more-${i}.png`);
          await page.getByRole("button", { name: `Remove more-${i}.png` }).click();
          await until("it is gone", async () => (await page.locator(".composer .attachment").count()) === 2);
        }
        const { frames, squeezed } = await page.evaluate(() => { const w = window as unknown as { frames: number; squeezed: string[] }; return { frames: w.frames, squeezed: w.squeezed }; });
        assert.ok(frames > 10, `${frames} frames`);
        assert.deepEqual([...new Set(squeezed)], []);
      } finally {
        await ctx.close();
      }
    });

  for (const [w, h] of [[390, 700], [360, 640], [1280, 600], [390, 561]] as const)
    test(`${w} x ${h}: while a second and a third picture upload, neither the pictures nor the draft are ever cut`, async () => {
      const { page, ctx } = await opened(chatHash(chat.path), w);
      try {
        await page.setViewportSize({ width: w, height: h });
        await box(page).waitFor({ timeout: 30_000 });
        let gate: Promise<void> | undefined;
        await page.route("**/api/upload*", async (route) => (await gate, route.continue()));
        const pick = (name: string) => page.locator('.composer input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: PNG });
        const there = (name: string) => page.getByRole("button", { name: `Remove ${name}` });
        await page.evaluate(() => {
          const w = window as unknown as { frames: number; cut: Set<string> };
          Object.assign(w, { frames: 0, cut: new Set() });
          const look = () => {
            const room = document.querySelector(".transcript-wrap")!.clientHeight;
            w.frames++;
            for (const e of document.querySelectorAll(".attachments, textarea.composer-input")) if (room > 0 && e.scrollHeight > e.clientHeight + 1) w.cut.add(`${e.classList[0]} ${e.clientHeight} of ${e.scrollHeight}, ${room} free`);
            requestAnimationFrame(look);
          };
          look();
        });
        for (const draft of ["What is wrong here?", Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join("\n")]) {
          await box(page).fill(draft);
          await pick("first.png");
          await there("first.png").waitFor();
          for (const name of ["second.png", "third.png"]) {
            let go!: () => void;
            gate = new Promise((r) => (go = r));
            const frames = await page.evaluate(() => (window as unknown as { frames: number }).frames);
            await pick(name);
            await page.locator(".composer-notice", { hasText: "Uploading" }).waitFor();
            await until("some frames of the upload", () => page.evaluate((n) => (window as unknown as { frames: number }).frames > n + 5, frames));
            go();
            await there(name).waitFor();
          }
          for (const name of ["first.png", "second.png", "third.png"]) await there(name).click();
        }
        assert.deepEqual(await page.evaluate(() => [...(window as unknown as { cut: Set<string> }).cut]), []);
      } finally {
        await ctx.close();
      }
    });

  test("the focus ring of an attachment's button is whole, in a short window too", async () => {
    const { page, ctx } = await opened(chatHash(chat.path));
    try {
      await box(page).waitFor({ timeout: 30_000 });
      await page.locator('.composer input[type="file"]').setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: PNG });
      await page.getByRole("button", { name: "Remove poster.png" }).waitFor();
      /** Every attachment's button, focused by keyboard: the sides on which a box that clips cuts its ring. */
      const cut = async () => {
        await page.keyboard.press("Tab");
        return page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>(".attachments button")].map((b) => {
            b.focus();
            const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(b);
            const out = parseFloat(outlineWidth) + parseFloat(outlineOffset);
            const r = b.getBoundingClientRect();
            const sides = new Set<string>(outlineStyle === "none" || out <= 0 ? ["no ring"] : []);
            for (let up = b.parentElement; up; up = up.parentElement) {
              const { overflowX, overflowY } = getComputedStyle(up);
              if (overflowX === "visible" && overflowY === "visible") continue;
              const o = up.getBoundingClientRect();
              const [left, top] = [o.left + up.clientLeft, o.top + up.clientTop];
              if (r.left - out < left - 0.5) sides.add("left");
              if (r.top - out < top - 0.5) sides.add("top");
              if (r.right + out > left + up.clientWidth + 0.5) sides.add("right");
              if (r.bottom + out > top + up.clientHeight + 0.5) sides.add("bottom");
            }
            return `${b.getAttribute("aria-label") ?? b.textContent!.trim()}: ${[...sides].join(", ") || "whole"}`;
          }),
        );
      };
      // Each size is a change of size, so everything above the box is laid out afresh: as a picture arrives, Chromium can
      // draw what is above it squeezed though there is room, which cuts a ring too and isn't what is asked here.
      for (const [width, height] of [[390, 844], [390, 500], [1440, 900], [1440, 550]] as const) {
        await page.setViewportSize({ width, height });
        const whole = (rings: string[]) => rings.some((r) => r.startsWith("Remove")) && rings.every((r) => r.endsWith(": whole"));
        await until(`every ring whole at ${width} x ${height}`, async () => whole(await cut()), 5_000, async () => (await cut()).join("; "));
      }
    } finally {
      await ctx.close();
    }
  });

  for (const [w, h] of [[390, 500], [360, 480]] as const)
    test(`${w} x ${h}: the opened list of running commands gives way too, so the foot stays under a long draft`, async () => {
      const { page, ctx } = await opened(chatHash(chat.path), w);
      try {
        await page.setViewportSize({ width: w, height: h });
        await box(page).waitFor({ timeout: 30_000 });
        const draft = Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join("\n");
        for (let n = 1; n <= 3; n++) {
          await box(page).fill("");
          await box(page).click();
          await page.keyboard.type(`!sleep ${300 + n}`);
          await page.keyboard.press("Enter");
          await page.locator(".shell-dock .chip", { hasText: `${n} running` }).waitFor({ timeout: 20_000 });
          if (n === 1) continue;
          if (n === 2) await page.locator(".shell-bar-toggle").click();
          await box(page).fill(draft);
          const at = () => page.evaluate(() => {
            const inside = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 0.5; };
            const input = document.querySelector<HTMLTextAreaElement>("textarea.composer-input")!;
            const list = document.querySelector(".shell-list")!;
            return { rows: list.childElementCount, head: inside(".session-head"), bar: inside(".shell-bar"), stopAll: inside(".shell-bar-actions .button"), lines: input.clientHeight >= 3 * parseFloat(getComputedStyle(input).lineHeight), send: inside('.composer button[type="submit"]'), foot: inside(".composer-foot") };
          });
          const all = { rows: n, head: true, bar: true, stopAll: true, lines: true, send: true, foot: true };
          await until(`${n} commands`, async () => JSON.stringify(await at()) === JSON.stringify(all), 5_000, async () => JSON.stringify(await at()));
        }
        // What the list gave up it still holds: every command can be stopped from it.
        const reached = await page.locator(".shell-list button").evaluateAll((all) => all.map((b) => {
          b.scrollIntoView({ block: "nearest" });
          const r = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }));
        assert.deepEqual(reached, Array(6).fill(true));
      } finally {
        await ctx.close();
      }
    });

  for (const height of [900, 550]) test(`entering and leaving Focus view covers a long draft and never resizes it, ${height} tall`, async () => {
    const { page, ctx } = await opened(chatHash(chat.path));
    try {
      await page.setViewportSize({ width: 1440, height });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await box(page).waitFor({ timeout: 30_000 });
      await box(page).fill(Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join("\n"));
      const tall = await box(page).evaluate((el) => el.clientHeight);
      assert.ok(tall > height / 3, `a long draft (${tall}px)`);
      // In and out until each way was seen with the box part-way: a busy machine can draw a whole move in one frame.
      const partWay = { entering: false, leaving: false };
      for (let i = 0; i < 12 && !(partWay.entering && partWay.leaving); i++) {
        const way = i % 2 ? "leaving" : "entering";
        const seen = page.evaluate(() => new Promise<{ draft: number[]; composer: number[] }>((done) => {
          const input = document.querySelector("textarea.composer-input")!;
          const composer = document.querySelector(".composer")!;
          const draft: number[] = [];
          const heights: number[] = [];
          const start = performance.now();
          const look = () => {
            draft.push(input.clientHeight);
            heights.push(Math.round(composer.getBoundingClientRect().height));
            if (performance.now() - start < 1_200) requestAnimationFrame(look);
            else done({ draft, composer: heights });
          };
          look();
        }));
        await page.locator(".focus-toggle").click();
        const { draft, composer } = await seen;
        assert.deepEqual([...new Set(draft)], [tall], way);
        partWay[way] ||= composer.some((h) => h > Math.min(...composer) && h < Math.max(...composer));
      }
      assert.deepEqual(partWay, { entering: true, leaving: true });
    } finally {
      await ctx.close();
    }
  });
});
