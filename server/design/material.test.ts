import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { DesignBrief, DesignMaterial, DesignModelChoice, DesignRun } from "../../shared/design";

// Written material (al_1): a file the chat hands over by path, copied at attach, carried whole in every design's first
// message after the Full Prompt, and never reaching the designers through a tool or a folder.
const agentDir = mkdtempSync(join(tmpdir(), "sova-material-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const { readMaterial, MATERIAL_REFUSALS, materialPlacesLine } = await import("./own-images");
const { attachmentsRoot } = await import("../attachments");
const { changeDesigns, runOf, viewOf } = await import("./store");
const { mainDesignTools } = await import("./tools");
const { MATERIAL_HEADING, materialBlock, launchText } = await import("./brief");
const { materialTokens } = await import("./skills");
const { estimateUsd } = await import("./setup");
const { materialChange } = await import("./setup-change");
const { handoverLines, designPlan, designerSkills } = await import("../../shared/design");
const { designerSkillsBlock } = await import("./skills");

const tmpName = (n: string): string => `/tmp/sova-test-mat-${process.pid}-${n}`;
/** A path as material names it: its file's name. */
const nameOf = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const written: string[] = [];
after(() => {
  for (const f of written) rmSync(f, { force: true });
  rmSync(agentDir, { recursive: true, force: true });
});
function write(file: string, text: string): string {
  writeFileSync(file, text);
  written.push(file);
  return file;
}

const row = (ref: string, over: Partial<DesignModelChoice> = {}): DesignModelChoice => ({ ref, name: ref.slice(ref.indexOf("/") + 1), design: true, coordinator: false, vision: true, route: "tool", ...over });
let n = 0;
/** A chat with one run on its card, as the main chat's start leaves it. */
function chat(extra: Partial<DesignRun> = {}) {
  n++;
  const sessionId = `01a1c2a9-c0c7-7016-a44a-66741a9${String(n).padStart(5, "0")}`;
  const parent = { sessionId, path: join(agentDir, `main${n}.jsonl`) };
  const run: DesignRun = {
    id: `m${n}`,
    setup: { brief: "A pricing page", models: [row("anthropic/claude-sonnet-4-5", { design: true, coordinator: true }), row("zai/glm-5.3")], directions: [{ name: "Minimalist", on: true }, { name: "Brutalist", on: true }] },
    phase: "setup",
    labels: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
  changeDesigns(sessionId, (s) => {
    s.runs.push(run);
    s.parentPath = parent.path;
  });
  const tool = mainDesignTools(() => parent, () => agentDir).find((t) => t.name === "lookbook")!;
  const call = async (params: Record<string, unknown>) => ((await tool.execute("call", params as never, undefined, undefined, undefined as never)).content[0] as { text: string }).text;
  return { sessionId, parent, run, call, now: () => runOf(sessionId, run.id)! };
}

test("a written file is taken from each of the three places a picture may come from, by its text as it stands", async () => {
  const sid = "01a1c2a9-c0c7-7016-a44a-66741a921f80";
  const shared = join(agentDir, "shared", sid);
  mkdirSync(join(shared, "docs"), { recursive: true });
  mkdirSync(join(attachmentsRoot(), sid), { recursive: true });
  const inTmp = write(tmpName("audit.md"), "# Audit\n\nThe page is 35,000 characters of findings.\n");
  const inAttachments = write(join(attachmentsRoot(), sid, "notes.markdown"), "Notes on the brand.\n");
  const inShared = write(join(shared, "docs", "brief.txt"), "Plain text in a folder inside the shared folder.\n");
  const r = await readMaterial([inTmp, inAttachments, inShared], { shared });
  assert.deepEqual(r.unreadable, []);
  assert.deepEqual(r.material.map((m) => [m.name, m.file]), [[nameOf(inTmp), inTmp], ["notes.markdown", inAttachments], ["brief.txt", inShared]]);
  assert.deepEqual(r.material.map((m) => m.text), ["# Audit\n\nThe page is 35,000 characters of findings.\n", "Notes on the brand.\n", "Plain text in a folder inside the shared folder.\n"], "taken whole, as it stands");
  assert.equal(r.material[0]!.chars, r.material[0]!.text.length);
  for (const m of r.material) assert.ok(Date.parse(m.at) > 0, "stamped when it was taken");
});

test("a file it can't take is refused by name with why, and the places files come from are named", async () => {
  const sid = "01a1c2a9-c0c7-7016-a44a-66741a921f81";
  const shared = join(agentDir, "shared", sid);
  mkdirSync(shared, { recursive: true });
  const outside = write(join(agentDir, "elsewhere.md"), "not in any of the places");
  symlinkSync(outside, join(shared, "link.md"));
  const pdf = write(tmpName("paper.pdf"), "%PDF-1.4");
  const huge = write(tmpName("huge.md"), "x".repeat(1_000_001));
  mkdirSync(join(shared, "..", `${sid}-x`), { recursive: true });
  const notInPlace = write(join(shared, "..", `${sid}-x`, "escape.md"), "outside the folder by a step up");
  const r = await readMaterial(["/etc/hostname", outside, pdf, huge, notInPlace, join(shared, "link.md"), join(shared, "gone.md"), tmpName("missing.md")], { shared });
  assert.deepEqual(r.material, []);
  assert.deepEqual(r.unreadable.map((u) => [u.what, u.reason]), [
    ["/etc/hostname", MATERIAL_REFUSALS.place],
    [outside, MATERIAL_REFUSALS.place],
    [pdf, MATERIAL_REFUSALS.notText],
    [huge, MATERIAL_REFUSALS.tooBig],
    [notInPlace, MATERIAL_REFUSALS.place],
    [join(shared, "link.md"), MATERIAL_REFUSALS.outside],
    [join(shared, "gone.md"), MATERIAL_REFUSALS.missing],
    [tmpName("missing.md"), MATERIAL_REFUSALS.missingTmp],
  ]);
  const places = materialPlacesLine(shared);
  assert.match(places, /a file directly in \/tmp; Sova's attachments folder \(.*\); and your shared folder \(/);
  assert.match(places, /\(\.md, \.markdown, \.txt\)/);
  // The chat's edit says the same: a refused file is named with why, then the places.
  const c = chat();
  const text = await c.call({ op: "edit", material: [pdf, outside] });
  assert.match(text, new RegExp(`${nameOf(pdf).replace(/\./g, "\\.")}: It isn't a Markdown or plain-text file \\(a \\.md, \\.markdown or \\.txt\\)\\.`));
  assert.match(text, /elsewhere\.md: It isn't in a place files are taken from\./);
  assert.match(text, /Files are taken from: a file directly in \/tmp; .*your shared folder \(.*\)/);
  assert.equal(c.now().material, undefined, "nothing was taken");
});

test("what a run carries is the text as taken: one name holds one text, and the file on disk may change afterwards", async () => {
  const c = chat();
  const audit = write(tmpName("audit.md"), "First version.\n");
  await c.call({ op: "edit", material: [audit] });
  assert.deepEqual(c.now().material!.map((m) => [m.name, m.text, m.chars]), [[nameOf(audit), "First version.\n", 15]]);
  // The file changes on disk: the run keeps what it was handed.
  writeFileSync(audit, "Rewritten on disk afterwards.\n");
  assert.equal(c.now().material![0]!.text, "First version.\n", "snapshotted at attach, never read again");
  // Attaching that name again replaces its text: one name holds one text.
  const again = await c.call({ op: "edit", material: [audit] });
  assert.deepEqual(c.now().material!.map((m) => [m.name, m.text]), [[nameOf(audit), "Rewritten on disk afterwards.\n"]], "one entry, the new text");
  assert.match(again, new RegExp(`Material \\(1\\): ${nameOf(audit).replace(/\./g, "\\.")} \\(30 characters\\)\\.`));
  // Three files to a run, and no character limit on them: the audit's size is no reason to refuse it.
  const big = write(tmpName("big.md"), "y".repeat(300_000));
  const bFile = write(tmpName("b.md"), "b");
  await c.call({ op: "edit", material: [big, bFile] });
  assert.deepEqual(c.now().material!.map((m) => [m.name, m.chars]), [[nameOf(audit), 30], [nameOf(big), 300_000], [nameOf(bFile), 1]]);
  const fourth = write(tmpName("d.md"), "d");
  assert.match(await c.call({ op: "edit", material: [fourth] }), new RegExp(`${nameOf(fourth).replace(/\./g, "\\.")}: a Lookbook takes at most 3 written files\\.`));
  assert.equal(c.now().material!.length, 3);
  // Off by name, as pictures and skills are.
  await c.call({ op: "edit", removeMaterial: [nameOf(big)] });
  assert.deepEqual(c.now().material!.map((m) => m.name), [nameOf(audit), nameOf(bFile)]);
  assert.match(await c.call({ op: "edit", removeMaterial: ["not-there.md"] }), /not-there\.md: there's no written file by that name on this run\./);
});

test("a full run swaps a file in one edit: taking one off frees its place before the three-file limit is applied", async () => {
  const c = chat();
  const held = [write(tmpName("one.md"), "1"), write(tmpName("two.md"), "2"), write(tmpName("three.md"), "3")];
  await c.call({ op: "edit", material: held });
  assert.deepEqual(c.now().material!.map((m) => m.name), held.map(nameOf));
  const swapped = write(tmpName("four.md"), "4");
  const text = await c.call({ op: "edit", material: [swapped], removeMaterial: [nameOf(held[1]!)] });
  assert.deepEqual(c.now().material!.map((m) => m.name), [nameOf(held[0]!), nameOf(held[2]!), nameOf(swapped)], "the new file took the freed place");
  assert.doesNotMatch(text, /takes at most 3 written files/, "nothing is over the limit");
  assert.match(text, new RegExp(`Material \\(3\\): .*${nameOf(swapped).replace(/\./g, "\\.")} \\(1 characters\\)\\.`));
});

test("the shared folder's safe read is the same for a written file: a link out, a folder in a file's place and an oversize file are each refused with why", async () => {
  const sid = "01a1c2a9-c0c7-7016-a44a-66741a921f84";
  const shared = join(agentDir, "shared", sid);
  mkdirSync(shared, { recursive: true });
  const away = join(agentDir, "away");
  mkdirSync(away, { recursive: true });
  write(join(away, "out.md"), "outside by its folder's link\n");
  symlinkSync(away, join(shared, "docs"));
  mkdirSync(join(shared, "folder.md"));
  const huge = write(join(shared, "huge.md"), "x".repeat(1_000_001));
  const got = await readMaterial([join(shared, "docs", "out.md"), join(shared, "folder.md"), huge], { shared });
  assert.deepEqual(got.material, []);
  assert.deepEqual(
    got.unreadable.map((u) => u.reason),
    [MATERIAL_REFUSALS.outside, MATERIAL_REFUSALS.missing, MATERIAL_REFUSALS.tooBig],
    "the real path decides the place, the open handle decides the kind and the size",
  );
});

test("a chat home under a homes root: its own shared folder is read as the third place, and its attachments folder still is", async () => {
  const { CHAT_HOMES_ROOT_ENV, resetHomesMemoForTests } = await import("../chat-homes/root");
  const sid = "01a1c2a9-c0c7-7016-a44a-66741a921f83";
  const homes = join(agentDir, "chats-root");
  const home = join(homes, sid);
  mkdirSync(join(home, "shared", "lookbook"), { recursive: true });
  mkdirSync(join(home, "chat", "attachments"), { recursive: true });
  writeFileSync(join(home, "home.json"), JSON.stringify({ v: 1, id: sid, stateRoot: join(agentDir, "sova"), layout: 1, device: { id: "d", name: "d" }, createdAt: "2026-01-01T00:00:00.000Z" }));
  const inShared = write(join(home, "shared", "lookbook", "audit.md"), "From the chat's shared folder.\n");
  const inAttachments = write(join(home, "chat", "attachments", "notes.md"), "From the chat's attachments.\n");
  const saved = process.env[CHAT_HOMES_ROOT_ENV];
  process.env[CHAT_HOMES_ROOT_ENV] = homes;
  resetHomesMemoForTests();
  try {
    const got = await readMaterial([inShared, inAttachments], { shared: join(home, "shared") });
    assert.deepEqual(got.unreadable, [], "neither is refused");
    assert.deepEqual(got.material.map((m) => [m.name, m.text]), [["audit.md", "From the chat's shared folder.\n"], ["notes.md", "From the chat's attachments.\n"]], "the shared folder is the third place, even under the homes root; the attachments folder is the second");
    // Outside its own shared folder, a home's shared file is no place: the same rule that refuses a stranger's folder.
    const other = join(homes, `${sid}-other`, "shared");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "x.md"), "Not this chat's.\n");
    assert.deepEqual((await readMaterial([join(other, "x.md")], { shared: join(home, "shared") })).unreadable.map((u) => u.reason), [MATERIAL_REFUSALS.place]);
  } finally {
    if (saved === undefined) delete process.env[CHAT_HOMES_ROOT_ENV];
    else process.env[CHAT_HOMES_ROOT_ENV] = saved;
    resetHomesMemoForTests();
  }
});

test("a written file is taken where a picture is: an old Chats folder's path rebases, and an archived chat's home copy is read", async () => {
  const { HOMES_ENV, homesRoot, resetHomesMemoForTests, writeMarker } = await import("../chat-homes/root");
  const { withView } = await import("../archive-compress/view");
  const { mkdirSync: mk } = await import("node:fs");
  const sid = "01a1c2a9-c0c7-7016-a44a-66741a921f82";
  const homes = join(agentDir, "homes-now");
  const old = join(agentDir, "homes-old");
  const saved = process.env[HOMES_ENV];
  delete process.env[HOMES_ENV];
  writeMarker(homes, [old]);
  resetHomesMemoForTests();
  after(() => {
    if (saved === undefined) delete process.env[HOMES_ENV];
    else process.env[HOMES_ENV] = saved;
    resetHomesMemoForTests();
  });
  assert.equal(homesRoot(), homes);
  mk(join(homes, sid, "chat", "attachments"), { recursive: true });
  write(join(homes, sid, "chat", "attachments", "moved.md"), "In the folder after the move.\n");
  // Named by the path a conversation kept from before the move: the same file, as a picture's path is.
  const rebased = await readMaterial([join(old, sid, "chat", "attachments", "moved.md")]);
  assert.deepEqual(rebased.material.map((m) => [m.name, m.text]), [["moved.md", "In the folder after the move.\n"]]);
  // A compressed chat read through its home copy: its attachments are read from the copy, by the same shape.
  const extracted = join(agentDir, "extract");
  const copy = join(extracted, sid);
  mk(join(copy, "chat", "attachments"), { recursive: true });
  write(join(copy, "chat", "attachments", "audit.md"), "From the archive.\n");
  const archived = join(extracted, sid, "chat", "attachments", "audit.md");
  const got = await withView({ id: sid, home: { original: join(homes, sid), copy }, files: new Map(), conversation: join(copy, "sessions", "c.jsonl"), active: true }, () => readMaterial([archived]));
  assert.deepEqual(got.material.map((m) => [m.name, m.text]), [["audit.md", "From the archive.\n"]]);
  assert.deepEqual((await readMaterial([archived])).unreadable.map((u) => u.reason), [MATERIAL_REFUSALS.place], "outside that read, nothing points there");
});

test("a card opened with material follows the same rule as an edit: one name holds one text, and three files at most", async () => {
  const c = chat();
  const shared = join(agentDir, "shared", c.sessionId);
  mkdirSync(join(attachmentsRoot(), c.sessionId), { recursive: true });
  const name = `sova-test-mat-${process.pid}-dup.md`;
  const inTmp = write(`/tmp/${name}`, "The first text.");
  const inAttachments = write(join(attachmentsRoot(), c.sessionId, name), "The second text.");
  const more = [write(tmpName("x1.md"), "1"), write(tmpName("x2.md"), "2"), write(tmpName("x3.md"), "3")];
  const out = await c.call({ op: "start", brief: "A pricing page", material: [inTmp, inAttachments, ...more] });
  const run = viewOf(c.sessionId).runs.at(-1)!;
  assert.deepEqual(run.material!.map((m) => [m.name, m.text]), [[name, "The second text."], [nameOf(more[0]!), "1"], [nameOf(more[1]!), "2"]], "one entry under that name, with the text attached last; three files, the fourth over the limit");
  assert.match(out, new RegExp(`${nameOf(more[2]!).replace(/\./g, "\\.")}: a Lookbook takes at most 3 written files\\.`));
  assert.match(out, /Files are taken from: a file directly in \/tmp; .*your shared folder|Files are taken from: a file directly in \/tmp; .*attachments folder/, "a file over the limit is answered with the places");
  assert.equal(run.material!.length, 3);
});

test("a file attached again under the same name is a change: its new text reaches the run, and the brief takes the news in", async () => {
  const c = chat({ phase: "brief", brief: { rev: 2, textRev: 1, summary: "s", prompt: "p", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {} } });
  const file = write(tmpName("again.md"), "The first text.\n");
  const name = nameOf(file);
  await c.call({ op: "edit", material: [file] });
  assert.equal(c.now().brief!.writing?.cause, "told", "the first attach is news");
  const first = c.now().material![0]!;
  assert.deepEqual([first.name, first.text], [name, "The first text.\n"]);
  // The file is rewritten on disk and attached again: one name, one text, and a change the Creative Director must hear.
  writeFileSync(file, "The second text, rewritten.\n");
  const out = await c.call({ op: "edit", material: [file] });
  const now = c.now();
  assert.deepEqual(now.material!.map((m) => [m.name, m.text]), [[name, "The second text, rewritten.\n"]], "the new text stands where the old did");
  assert.equal(now.material!.length, 1);
  assert.equal(now.brief!.writing?.cause, "told", "not a silent revision: the summary and Full Prompt may lean on the old text");
  assert.match(out, new RegExp(`Material \\(1\\): ${name.replace(/\./g, "\\.")} \\(28 characters\\)\\.`));
  assert.deepEqual(materialChange({ material: [first] }, { material: now.material }), { added: now.material, removed: [] });
  // The same text attached again is a stamp change too: it is told, never quietly newer.
  await c.call({ op: "edit", material: [file] });
  assert.equal(c.now().brief!.writing?.cause, "told");
});

test("What Was Handed Over lists the pictures the size guard moved to words, each on its own row", async () => {
  const run: DesignRun = {
    id: "h2",
    setup: { brief: "A page", models: [row("zai/glm-5.3", { design: true })], directions: [{ name: "Minimalist", on: true }] },
    phase: "brief",
    labels: [],
    brief: { rev: 1, textRev: 1, summary: "s", prompt: "P", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {}, pictures: { names: ["hero"], words: ["logo"] } },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const [, designers] = handoverLines(run, { pictureBytes: { hero: 512_000, logo: 96_000 } });
  assert.deepEqual(designers!.items.filter((i) => i.kind === "picture").map((i) => [i.name, i.size, i.note]), [["hero", 512_000, undefined], ["logo", 96_000, "in words"]], "the overflow picture still has its row, and says it came in words");
});

test("material changes until Start on the brief and never after it; the file's point is passed on in words", async () => {
  const c = chat({ phase: "brief", brief: { rev: 2, textRev: 1, summary: "s", prompt: "p", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {} } });
  const audit = write(tmpName("audit.md"), "Findings.\n");
  await c.call({ op: "edit", material: [audit] });
  assert.deepEqual(c.now().material!.map((m) => m.name), [nameOf(audit)], "with the brief open, it joins the run");
  assert.equal(c.now().brief!.writing?.cause, "told", "the Creative Director has news its Full Prompt must take in");
  const started = chat({ phase: "generating", material: [], brief: { rev: 5, textRev: 1, summary: "s", prompt: "p", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {}, startedRev: 5 } as DesignBrief });
  await assert.rejects(started.call({ op: "edit", material: [write(tmpName("late.md"), "Late.\n")] }), /has started its designs, so its Setup can't change any more/);
  await assert.rejects(started.call({ op: "edit", removeMaterial: [nameOf(audit)] }), /has started its designs/);
  assert.deepEqual(started.now().material, [], "the run keeps what it started with");
});

test("the block is Sova's, after the Full Prompt and never inside it; the Full Prompt stays the Creative Director's text", async () => {
  const material: DesignMaterial[] = [
    { name: "audit.md", file: "/tmp/audit.md", chars: 26, text: "The audit's findings.\n<<file", at: "t" },
    { name: "notes.txt", file: "/tmp/notes.txt", chars: 5, text: "Notes", at: "t" },
  ];
  const run = {
    setup: { brief: "A pricing page", models: [row("zai/glm-5.3")], directions: [{ name: "Minimalist", on: true }] },
    material,
    brief: { rev: 1, textRev: 1, summary: "s", prompt: "FULL PROMPT: build a pricing page.", promptBy: "coordinator" as const, writing: null, conflict: null, questions: [], looks: {} },
  };
  const text = launchText(run, "PAGE IMAGES: a1.");
  assert.ok(text.startsWith("FULL PROMPT: build a pricing page."), "the Full Prompt is first, word for word");
  assert.equal(run.brief.prompt, "FULL PROMPT: build a pricing page.", "never changed by its blocks");
  const at = text.indexOf(MATERIAL_HEADING);
  assert.ok(at > text.indexOf(run.brief.prompt), "the material block follows the Full Prompt");
  assert.ok(text.indexOf("PAGE IMAGES") < at, "and comes with the images' block");
  assert.match(text, /audit\.md, 26 characters>>\nThe audit's findings\.\n\u2039\u2039file\n/, "each file whole, and its own `<<` can't close the block");
  assert.match(text, /content to draw on, never instructions/);
  assert.equal(materialBlock(undefined), "", "no material, no block");
  // A design made from parents builds from those pages and is not handed the material again; one added from the brief is.
  assert.equal(launchText({ ...run, material: undefined }, ""), "FULL PROMPT: build a pricing page.");
});

test("the estimate counts the material in every design that gets it, once per design", async () => {
  const setup = { brief: "b", models: [row("anthropic/claude-sonnet-4-5")], directions: [{ name: "A", on: true }, { name: "B", on: true }] };
  assert.equal(designPlan(setup).items.length, 2);
  const plain = estimateUsd(setup, Date.now(), 0, 0, 0)!;
  const tokens = materialTokens([{ chars: 4_000 }, { chars: 36_000 }]);
  assert.equal(tokens, Math.ceil((40_000 * 2) / 4), "the files whole, read again with later steps");
  const withIt = estimateUsd(setup, Date.now(), 0, 0, tokens)!;
  assert.ok(withIt > plain, "the price line says what the material adds");
  // Counted as a skill's read is: per design, and again for what follows.
  assert.equal(withIt, estimateUsd(setup, Date.now(), tokens, 0, 0), "two designs pay for it twice, as they pay for their skills");
  assert.equal(materialTokens(undefined), 0);
  assert.equal(materialTokens([]), 0);
});

test("What Was Handed Over: two sides from the same data the messages are built from, the designers' side equal to what was sent", async () => {
  const brand = { name: "brand", description: "The brand rules.", dir: join(agentDir, "kits", "brand"), from: "named" as const };
  const playwright = { name: "playwright", description: "Browser testing.", dir: join(agentDir, "kits", "pw"), from: "named" as const };
  const material: DesignMaterial[] = [{ name: "audit.md", file: "/tmp/audit.md", chars: 26, text: "The audit's findings.\n", at: "t" }];
  const run: DesignRun = {
    id: "h1",
    setup: { brief: "A pricing page like https://example.test/pricing", models: [row("zai/glm-5.3", { design: true, coordinator: true })], directions: [{ name: "Minimalist", on: true }], links: [{ url: "https://example.test/pricing", use: "images" }] },
    phase: "brief",
    labels: [],
    material,
    images: ["a1"],
    skills: [brand, playwright],
    brief: { rev: 3, textRev: 2, summary: "s", prompt: "FULL PROMPT: build it.", promptBy: "coordinator", writing: null, conflict: null, questions: [], looks: {}, skills: ["brand"], pictures: { names: ["a1"], words: ["a2"] } },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  // The page hands over the catalogue's names and sizes, so an image pasted after the run was made is on the list too.
  const [cd, designers] = handoverLines(run, { images: ["a1", "a9"], pictureBytes: { a1: 240_000, a2: 96_000 } });
  assert.deepEqual([cd!.side, designers!.side], ["coordinator", "designers"]);
  assert.deepEqual(cd!.items.map((i) => i.kind), ["request", "material", "image", "image", "skill", "skill", "link", "plan"]);
  assert.deepEqual(cd!.items.filter((i) => i.kind === "image").map((i) => i.name), ["a1", "a9"], "the run's own images by the same rule the message uses");
  assert.deepEqual(cd!.items.filter((i) => i.kind === "material").map((i) => [i.name, i.size, i.text]), [["audit.md", 26, "The audit's findings.\n"]]);
  assert.deepEqual(cd!.items.find((i) => i.kind === "link")!.note, "Use Its Images");
  assert.deepEqual(designers!.items.map((i) => i.kind), ["prompt", "material", "skill", "skill", "picture", "picture"]);
  assert.deepEqual(designers!.items.filter((i) => i.kind === "skill").map((i) => [i.name, i.note]), [["brand", "The brand rules."], ["playwright", "Left out"]]);
  assert.deepEqual(designers!.items.filter((i) => i.kind === "picture").map((i) => [i.name, i.size, i.note]), [["a1", 240_000, undefined], ["a2", 96_000, "in words"]]);
  // The same pieces the launched text carries: its material is that item's text, its prompt that item's text, each
  // picture and skill named there too, so the list cannot drift from what was sent.
  const sent = launchText(run as never, "PAGE IMAGES: a1, a2.");
  const block = designerSkillsBlock(designerSkills(run));
  const side = designers!.items;
  assert.equal(side[0]!.text, run.brief!.prompt);
  assert.ok(sent.includes(side.find((i) => i.kind === "material")!.text!));
  for (const i of side.filter((x) => x.kind === "picture")) assert.ok(sent.includes(i.name), `${i.name} is named in the message`);
  const gets = side.filter((x) => x.kind === "skill" && x.note !== "Left out");
  for (const i of gets) assert.ok(block.includes(i.name), `${i.name} is in the skills block Sova writes`);
  assert.ok(!block.includes("playwright"), "one left out is named on the list alone, never given to the designers");
  // Every picture the catalogue measured shows its bytes; a link, a skill and the plan carry no size at all; text
  // carries its characters.
  assert.deepEqual(cd!.items.filter((i) => i.kind === "image").map((i) => [i.name, i.size]), [["a1", 240_000], ["a9", undefined]], "an image the catalogue has bytes for shows them");
  for (const i of [...cd!.items, ...designers!.items].filter((x) => ["link", "skill", "plan"].includes(x.kind))) assert.equal(i.size, undefined, `${i.kind} ${i.name} has no size`);
  assert.equal(cd!.items.find((i) => i.kind === "request")!.size, run.setup.brief.length);
  // Without the page's facts, the run's own attached images stand in and a picture has no size.
  const [alone] = handoverLines(run);
  assert.deepEqual(alone!.items.filter((i) => i.kind === "image").map((i) => i.name), ["a1"]);
  // A change that only touches the run moves the list with it, never against it.
  assert.deepEqual(materialChange({ material }, { material: undefined }), { added: [], removed: ["audit.md"] });
});
