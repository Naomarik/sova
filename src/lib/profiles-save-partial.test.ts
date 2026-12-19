// Run: pnpm test -- src/lib/profiles-save-partial.test.ts
// The Profiles screen's partial-save banner, pinned on the mounted screen (PageView over Profiles' own page, words,
// views and editors): a save that landed in part says the reason then the Overseer sentence through Kit 72
// (main-chat ruling al_1 q14: "Your other changes were saved."). R1's quote check doesn't draw the partial state yet
// (Kit 153), so this test holds PRF-002's wording in place until it does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "solid-js/web";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { listingFixture } from "./profiles-test-fixture.test.helper";
import { namePart } from "./profiles-parts";
import { noteProfileName } from "./profiles-starts-parts";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import { PAGE } from "./settings-pages/profiles";

const screen = await loadR1Screen("profiles", {
  component: new URL("../components/ProfilesSettings.tsx", import.meta.url),
  helper: new URL("../components/ProfilesSettings.r1.test.helper.tsx", import.meta.url),
  words: "PROFILES_WORDS",
  views: "PROFILES_VIEWS",
  editors: "PROFILES_EDITORS",
  actions: "PROFILES_ACTIONS",
  offer: "PROFILES_OFFER",
  probe: "PROFILES_PROBE",
  states: "PROFILES_STATES",
  primeFrom: "profile: yours",
});

test("a save that landed in part says the reason then Your other changes were saved.", async () => {
  const world = listingFixture();
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  await form.load();
  noteProfileName("user:mine", "Mine");
  form.part("profiles.yours" as never, namePart("user:mine") as never).input("Mine 2");
  form.field("profiles.default").pick("user:other" as never);
  world.failOnce("/api/profiles/default", 500, "disk full");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.deepEqual(form.error(), { message: "disk full", partial: true }, "the write answers the plain reason with partial");
  const html = renderToString(() =>
    screen.PageView({
      page: PAGE,
      forms: [form],
      words: screen.words,
      views: screen.views,
      editors: screen.editors,
      actions: screen.actions,
      offer: screen.offer,
      probe: screen.probe,
    } as never),
  )
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const banner = /<div data-item="frame:profiles#save-error">[\s\S]*?<\/div>\s*<\/div>/.exec(html)?.[0] ?? "";
  assert.match(banner, /Couldn't save profiles\./, "the save-failed banner is drawn");
  assert.ok(banner.replace(/<[^>]*>/g, " ").includes("disk full. Your other changes were saved."), `the partial banner says the reason then the q14 sentence: ${banner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()}`);
  assert.ok(!/unchanged/i.test(banner), "a save that landed in part never says the profile is unchanged");
});
