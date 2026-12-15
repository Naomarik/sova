// Run: node scripts/run-tests.mjs server/vis-tool-rules.test.ts. lookbook, record_tour and show_tour: short stubs
// pointing at vis_guide, plain fields (every field, op and limit kept), and a refused call answers with that op's
// section of the guide; a service's failure is untouched.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mainDesignTools } from "./design/tools.ts";
import { tourTools } from "./tours/tools.ts";
import { guideSection, refusalWithRules } from "./vis-tool-rules.ts";

type Schema = { properties: Record<string, { enum?: string[]; maxItems?: number; maxLength?: number; properties?: Record<string, unknown> }>; required?: string[] };
const fieldsOf = (s: unknown) => (s as Schema).properties;
const lookbook = () => mainDesignTools(() => ({ sessionId: "s", path: "p" }) as never, () => "")[0]!;

test("the three declarations: stubs naming the ops, every field kept, no field descriptions", () => {
  const tools = [lookbook(), ...tourTools("s", "p")];
  assert.deepEqual(tools.map((t) => t.name), ["lookbook", "record_tour", "show_tour"]);
  const [book, rec, show] = tools;
  assert.deepEqual(Object.keys(fieldsOf(book!.parameters)), ["op", "run", "brief", "models", "removeModels", "modelGroups", "removeModelGroups", "efforts", "directions", "removeDirections", "layouts", "removeLayouts", "combine", "coordinator", "skills", "removeSkills", "images", "removeImages", "material", "removeMaterial", "label", "version", "view", "size", "text"]);
  assert.deepEqual(fieldsOf(book!.parameters).op!.enum, ["start", "edit", "read", "look", "tell"]);
  assert.deepEqual(Object.keys(fieldsOf(rec!.parameters)), ["op", "script", "tourId", "source", "sites", "signIn", "signInRoute", "pages", "credentials", "dryRunId", "jobId", "capture", "verification"]);
  assert.deepEqual(fieldsOf(rec!.parameters).op!.enum, ["look", "dry-run", "record", "status", "cancel", "inspect", "check"]);
  assert.equal(fieldsOf(rec!.parameters).pages!.maxItems, 10);
  assert.equal(fieldsOf(rec!.parameters).capture!.maxLength, 124);
  assert.deepEqual(Object.keys(fieldsOf(rec!.parameters).verification!.properties!), ["overviewReviewed", "suspiciousCapturesReviewed", "notes"]);
  assert.deepEqual(Object.keys(fieldsOf(show!.parameters)), ["tourId", "editionId"]);
  for (const t of tools) {
    assert.ok(!JSON.stringify(t.parameters).includes('"description"'), `${t.name}: no field descriptions`);
    assert.ok(t.description.length <= 340, `${t.name}: a stub (${t.description.length} chars)`);
    assert.equal(t.promptSnippet, undefined);
    assert.equal(t.promptGuidelines, undefined);
  }
  assert.match(book!.description, /start \| edit \| read \| look \| tell/);
  assert.match(book!.description, /Call vis_guide with kind "lookbook" first/);
  assert.match(rec!.description, /look\(source, pages.*dry-run\(script.*record\(dryRunId.*inspect\(jobId.*check\(jobId, verification\); status\/cancel\(jobId\)/);
  assert.match(rec!.description, /Call vis_guide with kind "tour" first/);
  assert.match(show!.description, /tourId, editionId\?.*only after record_tour's check/);
});

test("a refused lookbook call answers with that op's section of the guide", async () => {
  const book = lookbook();
  await assert.rejects(book.execute("c", { op: "look" }, undefined, undefined, undefined), (e: Error) =>
    e.message.startsWith('look needs label: a design ("A"), or one of its versions ("A11").\n\nThe rules for op look (vis_guide lookbook-passing-on):\n\n## Reading') &&
    e.message.includes('{"op":"look","label":"A16","view":"Deploy","size":"phone"}') && !e.message.includes("## Passing on"));
  await assert.rejects(book.execute("c", { op: "look", label: "A", size: "tablet" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith('size is "desktop" or "phone".\n\nThe rules for op look'));
  await assert.rejects(book.execute("c", { op: "tell" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith("tell needs the text to pass on, or images.") && e.message.includes("## Passing on"));
  await assert.rejects(book.execute("c", { op: "edit" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith("edit needs what to change") && e.message.includes("## Changing the card"));
  await assert.rejects(book.execute("c", { op: "paint" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith('op must be "start"') && e.message.includes("The rules for lookbook (vis_guide lookbook)") && e.message.includes("## Starting"));
});

test("a refused tour call answers with that op's section; past the tool's own checks nothing is added", async () => {
  const [rec, show] = tourTools("s", "p");
  await assert.rejects(rec!.execute("c", { op: "dry-run" }, undefined, undefined, undefined), (e: Error) =>
    e.message.startsWith("dry-run needs script. Read vis_guide with tour for the exact workflow.\n\nThe rules for op dry-run (vis_guide tour):\n\n## The script") &&
    e.message.includes("## Actions (per size, in order)") && !e.message.includes("## Workflow"));
  await assert.rejects(rec!.execute("c", { op: "look", source: {}, pages: [], bogus: 1 }, undefined, undefined, undefined), (e: Error) => e.message.includes("Unknown tour parameter for look: bogus") && e.message.includes("## Explore: read a little, then look"));
  await assert.rejects(rec!.execute("c", { op: "fly" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith('record_tour needs "op"') && e.message.includes("## Workflow"));
  await assert.rejects(show!.execute("c", { tourId: "Not An Id" }, undefined, undefined, undefined), (e: Error) => e.message.startsWith("Invalid tour or edition id.\n\nThe rules for show_tour (vis_guide tour):\n\n## Workflow"));
  // The owning chat's context is the server's to verify: its refusal carries no rules.
  await assert.rejects(rec!.execute("c", { op: "status", jobId: "job-1" }, undefined, undefined, undefined), (e: Error) => e.message === "The tour request has no trusted owning chat context.");
});

test("guide sections: a heading's section up to the next, a file's lead, nothing for what isn't there", () => {
  const reading = guideSection("lookbook-passing-on", "Reading");
  assert.ok(reading.startsWith("## Reading\n") && !reading.includes("## Passing on"));
  assert.ok(guideSection("lookbook-setup").startsWith("# lookbook-setup") && !guideSection("lookbook-setup").includes("## Changing the card"));
  assert.doesNotMatch(guideSection("lookbook", "Starting"), /<!--/);
  assert.equal(guideSection("tour", "No such heading"), "");
  assert.equal(guideSection("no-such-file"), "");
  assert.equal(refusalWithRules("Nope.", "op x", [{ file: "tour", heading: "No such heading" }]), "Nope.");
});
