// Run: pnpm test:int server/edit-allow-browser.integration.test.ts
// Allow Once pressed by a person in a page (§app.extensions/edit-refused), on a wide screen and a phone: what a refused
// edit shows, one press, one edit made with it, the next refused again; the button only while its
// extension can refuse edits; and what becomes of an allowance nobody used when it is turned off or removed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { Page } from "playwright-core";
import { browserWorld } from "./edit-ask-browser.test.helper";
import { edit, GUARD } from "./edit-ask.integration.fixture";
import { until } from "./forms-browser.test.helper";

const b = browserWorld();
const REASON = "This file is agreed. Ask the user before changing it.";
const refusals = (p: Page) => p.getByRole("group", { name: "Refused by Guard", exact: true });
const button = (p: Page) => refusals(p).last().getByRole("button", { name: "Allow Once", exact: true });

const act = async (method: string, path: string, body: object = {}) => assert.equal((await b.w.page(method, `/api/extensions/${GUARD}${path}`, body)).status, 200);
const running = () => b.w.until("its program answers", async () => ((await (await b.w.page("GET", "/api/extensions/installed")).json()) as { rows: { id: string; state: string }[] }).rows.find((r) => r.id === GUARD)?.state === "running");

describe("a refused edit in a page", { skip: b.skip }, () => {
  for (const [width, file] of [[1440, "guarded/a.txt"], [390, "guarded/b.txt"]] as const)
    test(`at ${width} px: one press lets one edit of that file through, and the next is refused again`, { timeout: 200_000 }, async () => {
      const c = await b.w.chat();
      await b.w.say(c, edit(file));
      const p = await b.open(c, width);
      await button(p).waitFor();
      assert.equal(await refusals(p).count(), 1);
      assert.ok((await refusals(p).innerText()).includes(REASON));
      const box = (await button(p).boundingBox())!;
      assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "nothing sideways");
      await button(p).click();
      await refusals(p).getByText("Allowed once", { exact: true }).waitFor();
      assert.equal(await button(p).count(), 0);
      assert.equal(b.w.read(file), "one\n", "the press itself edits nothing");

      await b.w.say(c, edit(file));
      assert.equal(b.w.read(file), "two\n");
      assert.equal(await refusals(p).count(), 1, "the edit it let through is no refusal");
      await b.w.say(c, edit(file, "two", "three"));
      assert.equal(b.w.read(file), "two\n");
      await until("the next refusal", async () => (await refusals(p).count()) === 2);
      await button(p).waitFor();
      await p.context().close();
    });

  test("the button stands only while its extension can refuse edits; a press that comes late allows nothing and says why", { timeout: 200_000 }, async () => {
    const c = await b.w.chat();
    await b.w.say(c, edit("guarded/c.txt"));
    const p = await b.open(c, 1440);
    await button(p).waitFor();
    const ways: [away: [string, object], back: [string, object], says: string][] = [
      [["/off", {}], ["/on", {}], "Guard is off. Nothing was allowed."],
      [["/edits", { on: false }], ["/edits", { on: true }], "\u201cLet Guard refuse edits\u201d is switched off. Nothing was allowed."],
    ];
    for (const [away, back, says] of ways) {
      await act("POST", ...away);
      await button(p).waitFor({ state: "detached" });
      assert.ok((await refusals(p).innerText()).includes(REASON), "the refusal stays");
      await act("POST", ...back);
      await button(p).waitFor();

      // The page hasn't heard yet that it can't refuse any more.
      let hear = () => {};
      const heard = new Promise<void>((r) => (hear = r));
      await p.route("**/api/session-edits?*", async (r) => (await heard, r.continue()));
      await act("POST", ...away);
      await button(p).click();
      await refusals(p).getByRole("alert").getByText(says, { exact: true }).waitFor();
      assert.deepEqual((await b.w.marks(c)).edits.map((m) => m.state), ["refused"]);
      hear();
      await button(p).waitFor({ state: "detached" });
      assert.equal(await refusals(p).getByRole("alert").getByText(says, { exact: true }).count(), 1, "what it said can still be read");
      await p.unroute("**/api/session-edits?*");
      await act("POST", ...back);
      await button(p).waitFor();
    }
    await p.context().close();
  });

  test("an allowance not used yet waits while its extension is off; removed, it is gone, the row reads refused, and installed again it isn't back", { timeout: 250_000 }, async () => {
    const c = await b.w.chat();
    const file = "guarded/d.txt";
    await b.w.say(c, edit(file));
    const p = await b.open(c, 1440);
    const allow = async () => {
      await button(p).click();
      await refusals(p).last().getByText("Allowed once", { exact: true }).waitFor();
    };
    await allow();
    await act("POST", "/off");
    await b.w.say(c, edit(file));
    assert.equal(b.w.read(file), "two\n", "off, nobody is asked");
    await act("POST", "/on");
    await running();
    await b.w.say(c, edit(file, "two", "three"));
    assert.equal(b.w.read(file), "three\n", "on again, the allowance counts");
    await b.w.say(c, edit(file, "three", "four"));
    assert.equal(b.w.read(file), "three\n", "once");
    await until("the next refusal", async () => (await refusals(p).count()) === 2);

    await allow();
    await act("DELETE", "");
    await refusals(p).last().getByText("Allowed once", { exact: true }).waitFor({ state: "detached" });
    assert.ok((await refusals(p).last().innerText()).includes(REASON));
    assert.equal(await button(p).count(), 0);
    assert.deepEqual((await b.w.marks(c)).edits.filter((m) => m.state !== "unchecked").map((m) => m.state), ["allowed", "refused"], "the used one stays used");

    const folder = join(b.w.s.scratch, "guard");
    const seen = (await (await b.w.page("POST", "/api/extensions/inspect", { folder })).json()) as { review: { version: string } };
    assert.equal((await b.w.page("POST", "/api/extensions/install", { folder, version: seen.review.version })).status, 200);
    await running();
    await button(p).waitFor();
    await b.w.say(c, edit(file, "three", "four"));
    assert.equal(b.w.read(file), "three\n", "the old allowance isn't back");
    await p.context().close();
  });
});
