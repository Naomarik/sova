// Run: pnpm test -- src/lib/settings-kit-profiles.test.ts
// Settings → Profiles on the Settings kit: its one staged form over the profiles listing route (read, save by the
// page's own write, re-read of what the server answered, a partial save, the parts' rules, the three declared
// actions), driven through createForm over a fake profiles server (src/lib/profiles-test-fixture.test.helper.ts).
// The generated R2 suite (src/lib/settings-r2-profiles.test.ts) covers profiles.default's text-without-rule edges; the
// composite halves' saves are proven here.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding } from "../../shared/settings-kit";
import { PROFILES_FORM } from "./settings-forms/profiles";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { listingFixture } from "./profiles-test-fixture.test.helper";
import { HELPER, ROW } from "./profiles-parts.test.helper";
import { libraryPart, namePart, rowsPart } from "./profiles-parts";
import { limitPart, noteProfileName } from "./profiles-starts-parts";
import { teamNumberPart, teamRolePart } from "./profiles-worker-parts";
import { aimHideFor, profilesActionsFor } from "./profiles-live";

async function loaded(init?: Parameters<typeof listingFixture>[0]) {
  const world = listingFixture(init);
  const form = createForm(PROFILES_FORM, world.transport, plainCells);
  await form.load();
  return { world, form };
}

const part = <P,>(form: FormBinding<any>, id: "profiles.yours" | "profiles.helpers", spec: unknown) => form.part(id as never, spec as never) as unknown as { pick(v: P): void; input(raw: string): void; problem(): string | null; value(): P };

test("one staged form: the listing reads into its three settings; Save writes only what changed; the answer is what's read next", async () => {
  const { world, form } = await loaded();
  assert.equal(world.requests.filter((r) => r.method === "GET" && r.path.startsWith("/api/profiles")).length, 1, "one read on open");
  assert.equal(form.field("profiles.default").value(), "mine", "the stored default is the profile id");
  assert.deepEqual((form.field("profiles.yours").value() as any).rows.map((r: any) => [r.key, r.name, r.lib]), [["user:mine", "Mine", "mine"], ["user:other", "Other", "other"]]);
  assert.ok((form.field("profiles.helpers").value() as any).library.mine.delegate.planning);
  // The name edit saves through POST /api/profiles/mine; nothing else is written.
  part(form, "profiles.yours", namePart("user:mine")).input("Mine 2");
  world.requests.length = 0;
  const out = await form.save();
  assert.deepEqual(out, { status: "saved", notes: [] });
  const writes = world.requests.filter((r) => r.method !== "GET");
  assert.deepEqual(writes.map((w) => `${w.method} ${w.path}`), ["POST /api/profiles/mine"]);
  assert.deepEqual(writes[0]!.body, { name: "Mine 2", key: "user:mine" });
  assert.equal(world.listing().joined?.find((j) => j.key === "user:mine")?.name, "Mine 2");
  assert.equal(part(form, "profiles.yours", namePart("user:mine")).value(), "Mine 2", "the form takes what landed");
  assert.equal(form.dirty(), false);
  assert.equal(world.requests[0]!.method, "GET", "a staged save reads afresh before writing");
});

test("Make Default is a staged edit of profiles.default: Save writes PUT /api/profiles/default only", async () => {
  const { world, form } = await loaded();
  form.field("profiles.default").pick("user:other" as never);
  world.requests.length = 0;
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const writes = world.requests.filter((r) => r.method !== "GET");
  assert.deepEqual(writes, [{ method: "PUT", path: "/api/profiles/default", body: { key: "user:other" } }]);
  assert.equal(form.field("profiles.default").saved(), "other", "the stored default reads back as the profile id");
  assert.equal(world.listing().defaultProfile?.key, "user:other");
});

test("a save that lands in part keeps the edits that didn't: partial is said, the landed profile is no longer an edit", async () => {
  const { world, form } = await loaded();
  part(form, "profiles.yours", namePart("user:mine")).input("Mine 2");
  form.field("profiles.default").pick("user:other" as never);
  world.failOnce("/api/profiles/default", 500, "disk full");
  const out = await form.save();
  assert.equal(out.status, "failed");
  assert.match((out as { message: string }).message, /disk full/);
  assert.equal((out as { partial: boolean }).partial, true, "the name landed before the default failed");
  assert.deepEqual(form.error(), { message: "disk full", partial: true });
  assert.equal(world.listing().joined?.find((j) => j.key === "user:mine")?.name, "Mine 2");
  assert.equal((form.part("profiles.yours" as never, namePart("user:mine") as never) as unknown as { saved(): unknown }).saved(), "Mine 2", "what landed is no longer an edit");
  assert.equal(form.field("profiles.default").dirty(), true, "the default edit waits");
});

test("a new profile is written with its helper half and takes its saved key back", async () => {
  const { world, form } = await loaded();
  const rows = [...((form.field("profiles.yours").value() as any).rows as any[]), { ...ROW(), key: "new:1", name: "New profile", lib: "new:1" }];
  part(form, "profiles.yours", rowsPart()).pick(rows as never);
  part(form, "profiles.helpers", libraryPart()).pick({ ...((form.field("profiles.helpers").value() as any).library as object), "new:1": HELPER() } as never);
  world.requests.length = 0;
  const out = await form.save();
  assert.equal(out.status, "saved");
  const writes = world.requests.filter((r) => r.method !== "GET");
  assert.equal(writes.length, 1);
  assert.equal(writes[0]!.path, "/api/profiles/mine");
  const body = writes[0]!.body as any;
  assert.equal(body.key, undefined, "a new profile names no key");
  assert.equal(body.name, "New profile");
  assert.ok(body.helpers?.delegate?.planning, "its helper half goes with it");
  const savedRows = (form.field("profiles.yours").value() as any).rows as any[];
  assert.ok(savedRows.some((r) => r.key === "user:new"), "the saved key is taken back");
});

test("the parts' rules: the name's 48, the role name, the team numbers, the profile-named limits, duplicate names and Off", async () => {
  const { form } = await loaded();
  const name = part(form, "profiles.yours", namePart("user:mine"));
  name.input("P".repeat(60));
  assert.match(name.problem() ?? "", /at most 48/);
  name.input("Mine");
  const role = part(form, "profiles.helpers", teamRolePart("mine", "coordinator"));
  role.input("   ");
  assert.equal(role.problem(), "Name the role.");
  role.input("Coordinator");
  const pct = part(form, "profiles.helpers", teamNumberPart("mine", "contextPct"));
  for (const raw of ["abc", "1.", "500"]) {
    pct.input(raw);
    assert.match(pct.problem() ?? "", /Wrap-up context % must be a whole number from 1 to 100\./);
  }
  pct.input("80");
  assert.equal(pct.problem(), null);
  noteProfileName("user:mine", "Mine");
  const hops = part(form, "profiles.yours", limitPart("user:mine", "hops"));
  hops.input("0");
  assert.match(hops.problem() ?? "", /Mine's Hops must be a whole number from 1 to 10,000\./);
  hops.input("3");
  // A duplicate name, and Off, are the form's own checks (today's sentences).
  part(form, "profiles.yours", namePart("user:other")).input("Mine");
  assert.equal(PROFILES_FORM.check!(currentValues(form)), "Another profile has this name.");
  part(form, "profiles.yours", namePart("user:other")).input("Off");
  assert.equal(PROFILES_FORM.check!(currentValues(form)), `Profile name can't be "Off".`);
});

function currentValues(form: FormBinding<any>): any {
  return {
    "profiles.yours": form.field("profiles.yours").value(),
    "profiles.helpers": form.field("profiles.helpers").value(),
    "profiles.default": form.field("profiles.default").value(),
  };
}

test("hide is the declared action over its own route: a press sends the key and hidden flag and takes the listing back", async () => {
  const { world, form } = await loaded();
  aimHideFor(form, "user:mine", true, "Mine");
  const actions = profilesActionsFor(form, world.transport, plainCells);
  world.requests.length = 0;
  const out = await actions.hide.press(() => Promise.resolve(true));
  assert.deepEqual(out, { status: "saved", notes: [] });
  const writes = world.requests.filter((r) => r.method !== "GET");
  assert.deepEqual(writes, [{ method: "POST", path: "/api/profiles/hidden", body: { key: "user:mine", hidden: true } }]);
  assert.equal(world.listing().hidden?.includes("user:mine"), true);
});
