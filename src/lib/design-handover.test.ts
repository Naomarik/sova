import { test } from "node:test";
import assert from "node:assert/strict";
import type { DesignBrief, DesignRun, DesignSetup } from "../../shared/design";
import { handoverGroups, handoverKey, handoverMeta, handoverNote, handoverOpen, handoverShotUrl, handoverSize, handoverSub, shotIdOf } from "./design-handover";
import { characterSize, materialTitle } from "./design-material";

const brief = (over: Partial<DesignBrief> = {}): DesignBrief => ({
  rev: 2,
  textRev: 2,
  summary: "A landing page for a bakery.",
  prompt: "Build a bakery landing page with a hero, the menu and the hours.",
  promptBy: "coordinator",
  writing: null,
  conflict: null,
  questions: [],
  looks: {},
  ...over,
});

const setup = (over: Partial<DesignSetup> = {}): DesignSetup => ({
  brief: "A bakery landing page, warm and simple.",
  models: [{ ref: "a/b", name: "b", design: true, coordinator: true, vision: true, route: "tool" }],
  directions: [{ name: "Minimal", on: true }],
  ...over,
});

const run = (over: Partial<DesignRun> = {}): DesignRun => ({
  id: "run_1",
  setup: setup(),
  phase: "brief",
  labels: [],
  brief: brief(),
  createdAt: "2026-12-15T09:00:00.000Z",
  updatedAt: "2026-12-15T09:00:00.000Z",
  ...over,
});

const file = (name: string, text: string) => ({ name, file: `/tmp/${name}`, chars: text.length, text, at: "2026-12-15T09:05:00.000Z" });

test("two groups, the Creative Director's first, each naming its own side", () => {
  const groups = handoverGroups(run());
  assert.deepEqual(groups.map((g) => g.side), ["coordinator", "designers"]);
  assert.deepEqual(groups.map((g) => g.title), ["The Creative Director", "The Designers"]);
});

test("the material is in both groups, each row the same name and the characters Sova copied", () => {
  const audit = file("audit.md", "x".repeat(35_000));
  const groups = handoverGroups(run({ material: [audit] }));
  for (const group of groups) {
    const row = group.items.find((i) => i.kind === "material");
    assert.equal(row?.name, "audit.md");
    assert.equal(row?.size, 35_000);
    assert.equal(row?.text, audit.text, "the viewer opens the text as it was taken, in either group");
  }
});

test("each side's tense is its own: the Creative Director's turns past at its Start, the designers' at Start on the brief", () => {
  const onSetup = handoverGroups(run({ phase: "setup" }));
  assert.deepEqual(onSetup.map((g) => g.tense), ["Will get this at Start Creative Director.", "Will get this when you press Start."]);
  // Start Creative Director has run; Start on the brief has not.
  const preparing = handoverGroups(run({ phase: "brief" }));
  assert.deepEqual(preparing.map((g) => g.tense), ["Was given this at Start Creative Director.", "Will get this when you press Start."]);
  const launched = handoverGroups(run({ phase: "generating", brief: brief({ startedAt: "2026-12-15T09:30:00.000Z", startedRev: 2 }) }));
  assert.deepEqual(launched.map((g) => g.tense), ["Was given this at Start Creative Director.", "Was given this when the designs started."]);
});

test("the designers' list is what the Creative Director wrote, then the material, the skills and the pictures", () => {
  const pictures = brief({ pictures: { names: ["hero"], words: ["logo"] }, skills: ["brand"] });
  const groups = handoverGroups(
    run({
      brief: pictures,
      material: [file("audit.md", "abc")],
      skills: [
        { name: "brand", description: "Brand tokens.", dir: "/k/brand", from: "named" },
        { name: "playwright", description: "Browser tests.", dir: "/k/playwright", from: "named" },
      ],
    }),
  );
  const designers = groups.find((g) => g.side === "designers")!;
  assert.deepEqual(
    designers.items.map((i) => [i.kind, i.name, i.note]),
    [
      ["prompt", "The Full Prompt", undefined],
      ["material", "audit.md", undefined],
      ["skill", "brand", "Brand tokens."],
      ["skill", "playwright", "Left out"],
      ["picture", "hero", undefined],
      ["picture", "logo", "in words"],
    ],
  );
});

test("the designers' group says what happens while it is still empty", () => {
  const groups = handoverGroups(run({ brief: brief({ prompt: null }) }));
  assert.equal(groups.find((g) => g.side === "designers")!.empty, "Nothing yet. They get the Full Prompt once it's written.");
  assert.equal(groups.find((g) => g.side === "coordinator")!.empty, "", "the request is always there, so its group is never empty");
});

test("a row's line carries its size and what became of it, and never a size Sova did not measure", () => {
  const [coordinator, designers] = handoverGroups(
    run({
      setup: setup({ brief: "Make it warm.", links: [{ url: "https://a.example/x", use: "feel" }] }),
      brief: brief({ pictures: { names: [], words: ["logo"] } }),
      material: [file("audit.md", "12345")],
      images: ["pasted"],
      skills: [{ name: "brand", description: "Brand tokens.", dir: "/k/brand", from: "named" }],
    }),
  );
  const row = (side: typeof coordinator, kind: string, name: string) => handoverMeta(side!.items.find((i) => i.kind === kind && i.name === name)!);
  assert.equal(row(coordinator!, "request", "Your request"), "13 characters");
  assert.equal(row(coordinator!, "material", "audit.md"), "5 characters");
  assert.equal(row(coordinator!, "image", "pasted"), "Image");
  assert.equal(row(coordinator!, "skill", "brand"), "Design skill");
  assert.equal(row(coordinator!, "link", "https://a.example/x"), "Just Its Feel");
  assert.equal(row(coordinator!, "plan", coordinator!.items.find((i) => i.kind === "plan")!.name), "1 style · 1 model");
  assert.equal(row(designers!, "picture", "logo"), "in words");
  // Nothing measured it, so no number is invented for a skill or a picture.
  assert.equal(handoverMeta({ kind: "skill", name: "brand" }), "Design skill");
  assert.equal(handoverMeta({ kind: "picture", name: "logo" }), "Picture");
  // A link, a skill and the plan never carry a number, even one handed to them by mistake.
  for (const kind of ["link", "skill", "plan"] as const) {
    assert.equal(handoverSize({ kind, name: "x", size: 1_000 }), "");
    assert.doesNotMatch(handoverMeta({ kind, name: "x", size: 1_000 }), /\d/);
  }
});

test("a size always carries its unit, and the unit follows the kind: characters for text, bytes for a picture", () => {
  assert.equal(handoverSize({ kind: "material", name: "a.md", size: 35_000 }), "35,000 characters");
  assert.equal(handoverSize({ kind: "prompt", name: "The Full Prompt", size: 1 }), "1 character");
  assert.equal(handoverSize({ kind: "picture", name: "hero", size: 348_160 }), "340 KB");
  assert.equal(handoverSize({ kind: "image", name: "pasted", size: 2_048 }), "2 KB");
  assert.equal(handoverSize({ kind: "link", name: "https://a.example", size: 12 }), "", "a link has no size of its own");
  assert.equal(handoverSize({ kind: "picture", name: "hero" }), "");
});

test("the facts the page cannot take from the run alone are the ones it hands over: the chat's images and a picture's bytes", () => {
  const groups = handoverGroups(run({ images: ["attached"], brief: brief({ pictures: { names: ["hero"], words: [] } }) }), {
    images: ["attached", "pasted-later"],
    pictureBytes: { hero: 348_160 },
  });
  const coordinator = groups.find((g) => g.side === "coordinator")!;
  assert.deepEqual(coordinator.items.filter((i) => i.kind === "image").map((i) => i.name), ["attached", "pasted-later"]);
  const picture = groups.find((g) => g.side === "designers")!.items.find((i) => i.kind === "picture")!;
  assert.equal(picture.size, 348_160);
  assert.equal(handoverMeta(picture), "340 KB");
  // No facts: the run's own attached images, and a picture with no size rather than a made-up one.
  const plain = handoverGroups(run({ images: ["attached"], brief: brief({ pictures: { names: ["hero"], words: [] } }) }));
  assert.deepEqual(plain.find((g) => g.side === "coordinator")!.items.filter((i) => i.kind === "image").map((i) => i.name), ["attached"]);
  assert.equal(handoverMeta(plain.find((g) => g.side === "designers")!.items.find((i) => i.kind === "picture")!), "Picture");
});

test("a viewer's line names what the item is, with its size only when Sova measured one", () => {
  assert.equal(handoverSub({ kind: "material", name: "audit.md", size: 35_000 }), "Written file · 35,000 characters");
  assert.equal(handoverSub({ kind: "image", name: "logo" }), "Image");
  assert.equal(handoverSub({ kind: "prompt", name: "The Full Prompt", size: 120 }), "Full Prompt · 120 characters");
  assert.equal(handoverNote({ kind: "skill", name: "brand", note: "Brand tokens." }), "Brand tokens.");
  assert.equal(handoverNote({ kind: "image", name: "logo" }), "");
});

test("a file's size is the characters taken, and the Material row counts its files", () => {
  assert.equal(characterSize(35_000), "35,000 characters");
  assert.equal(characterSize(1), "1 character");
  assert.equal(materialTitle(1), "Material · 1 file");
  assert.equal(materialTitle(3), "Material · 3 files");
});

test("the explorer's open item is keyed by its side too: a run's material opens under the group it was pressed in", () => {
  const groups = handoverGroups(run({ material: [file("audit.md", "abc")] }));
  const coordinatorRow = groups.find((g) => g.side === "coordinator")!.items.find((i) => i.kind === "material")!;
  const designersRow = groups.find((g) => g.side === "designers")!.items.find((i) => i.kind === "material")!;
  assert.equal(coordinatorRow.name, designersRow.name, "one file, listed on both sides");
  assert.notEqual(handoverKey("coordinator", coordinatorRow), handoverKey("designers", designersRow));
  const open = handoverOpen(groups, handoverKey("designers", designersRow));
  assert.equal(open?.side, "designers", "the designers' row opens under The Designers");
  assert.equal(open?.item.name, "audit.md");
  assert.equal(handoverOpen(groups, handoverKey("coordinator", coordinatorRow))?.side, "coordinator");
  // Nothing open, or something the run no longer carries: no reader.
  assert.equal(handoverOpen(groups, null), null);
  assert.equal(handoverOpen(groups, "coordinator\u0000material\u0000gone.md"), null);
  // The key is the side, the kind and the name: one of them changing is another row.
  assert.equal(handoverKey("designers", { kind: "prompt", name: "audit.md" }) === handoverKey("designers", designersRow), false);
  assert.equal(handoverKey("designers", { kind: "material", name: "other.md" }) === handoverKey("designers", designersRow), false);
});

test("a found screen's picture is addressed by its file, and its row finds that address from the picture's id", () => {
  const desktop = "/api/design/shots/s3-desktop.png?path=%2Fp%2Fchat.jsonl";
  assert.equal(shotIdOf(desktop), "s3");
  assert.equal(shotIdOf("https://a.example/s3.png"), "");
  assert.equal(shotIdOf("/api/design/shots/s3-desktop.png"), "s3", "no query string");
  const found = run({ brief: brief({ screen: { text: "The screen found.", screenshots: [desktop, "/api/design/shots/s3-phone.png?path=%2Fp"] } }) });
  assert.equal(handoverShotUrl("s3", found), desktop, "the shot's own address, at the width the picture names first");
  assert.equal(handoverShotUrl("s4", found), null, "no such shot: the row shows no picture");
  // An image of the chat's is not a shot: the catalogue's own address is the caller's, and this says nothing for it.
  assert.equal(handoverShotUrl("logo", found), null);
  assert.equal(handoverShotUrl("s3", run()), null, "no screen found, no shot");
  // A picture the size guard moved to words is its own row, noted "in words", and its name may be a shot id like the
  // others: the row still finds its address, so pressing it shows the picture Sova held, not a broken one.
  const worded = run({ brief: brief({ pictures: { names: [], words: ["s3"] }, screen: { text: "The screen found.", screenshots: [desktop] } }) });
  const row = handoverGroups(worded).find((g) => g.side === "designers")!.items.find((i) => i.kind === "picture")!;
  assert.equal(row.note, "in words");
  assert.equal(handoverShotUrl(row.name, worded), desktop);
});
