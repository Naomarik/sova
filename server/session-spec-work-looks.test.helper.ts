// Every state of a block of work with an agreed list, seen in a real Chrome: at a phone's width and in the pane, in both
// themes, folded and with everything open. The answers are session-spec-work-states.test.helper.ts's; the pictures land in
// .cache/pane-ui (work-*.png) for a person to look at. In two files, each with every second state: all in one came near the
// runner's limit for a file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { controlsTall, noSideScroll, until, words } from "./session-spec-tab-browser.test.helper";
import { setTheme, type Shown, spec, type StateName, STATES, workHarness } from "./session-spec-work-states.test.helper";

/** Those where one opened promise is worth a look: its review out of date, its second round, its reviews by several. */
const SIGNED: StateName[] = ["differences", "not-reviewed-again", "still-differs", "changed", "landed"];
export function looks(half: 0 | 1) {
  const { h, show } = workHarness();
  for (const name of (Object.keys(STATES) as StateName[]).filter((_, i) => i % 2 === half)) test(`${name}: fits a phone and the pane, in both themes, with nothing cut off sideways`, async () => {
    const o = await show(name);
    await setTheme(o.page, "dark");
    await tall(h, o, `${name}-1440-dark`);
    // Everything there is, open: the words, tables, code and addresses of every section.
    for (const b of await spec(o.page).locator(".spec-section-title > .spec-fold[aria-expanded=false], .spec-steps-head").all().then(l => l.reverse())) await b.click();
    for (const b of await spec(o.page).getByRole("button", { name: /^Read (Division|Report|Summary)/ }).all()) await b.click();
    if (name === "long") for (const id of ["how-it-warns", "every-word"]) await spec(o.page).locator(`[data-promise="§pantry.alerts/${id}"] .spec-toggle`).click();
    // Each agreed line and the journey, and one promise with its sign-offs, where there are any.
    for (const b of await spec(o.page).locator(".spec-check-open, .spec-difference-head[aria-expanded=false]").all().then(l => l.reverse())) await b.click();
    if (SIGNED.includes(name)) await spec(o.page).locator('[data-promise="§pantry.alerts/quiet-hours"] .spec-toggle').click();
    await until("its parts are read", async () => (await spec(o.page).locator("[data-part][aria-busy=true]").count()) === 0);
    assert.doesNotMatch(await words(spec(o.page)), /\d+%|No report\b|not settled/);
    for (const width of [1440, 390]) {
      await o.page.setViewportSize({ width, height: 900 });
      await noSideScroll(o.page);
      for (const theme of ["dark", "light"]) {
        await setTheme(o.page, theme);
        await tall(h, o, `${name}-${width}-${theme}-open`);
      }
    }
    await controlsTall(o.page, name);
    // The tab's own width from its narrowest to its widest, whatever the window: nothing reaches past it.
    for (const width of [390, 416, 520, 576, 880]) {
      assert.deepEqual(await o.page.locator(".spec-scroll").evaluate((pane, w) => {
        pane.style.width = `${w}px`;
        const edge = pane.getBoundingClientRect().right;
        return [...pane.querySelectorAll<HTMLElement>("*")].filter(el => el.getClientRects().length && !el.closest(".visually-hidden") && el.getBoundingClientRect().right > edge + 1).map(el => `${el.className} ${Math.round(el.getBoundingClientRect().right - edge)}px`).slice(0, 5);
      }, width), [], `${name} at ${width}`);
    }
    assert.deepEqual(o.errors, []);
    await h.close(o);
  });
}
/** The whole tab in one picture: the pane as tall as what is in it. */
async function tall(h: ReturnType<typeof workHarness>["h"], o: Shown, name: string) {
  const size = o.page.viewportSize()!;
  const height = await o.page.locator(".spec-scroll").evaluate(el => el.scrollHeight + (innerHeight - el.clientHeight));
  await o.page.setViewportSize({ width: size.width, height: Math.min(6000, Math.max(size.height, height)) });
  await h.shot(o.page, `work-${name}`);
  await o.page.setViewportSize(size);
}
