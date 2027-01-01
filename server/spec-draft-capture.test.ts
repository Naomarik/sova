// A change made by shell, said to be the actor's own with its reason: on its record once, and only when it is there.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { SessionStateWriter } from "../shared/harness";
import { SPEC_HISTORY, type SpecHistoryEvent } from "./harness/state-kinds";
import { DraftCapture } from "./spec-draft-capture";
import { scratchRoot } from "./test-scratch";

const ID = "\u00a7a.b/item", SAME = "\u00a7a.b/other";

test("an attested change is on the actor's record once per version; nothing else said to the review tool is", () => {
  const root = scratchRoot("attest-"), hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const put = (path: string, text: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  const body = `# \u00a7a/b \u2014 Area\n\n## ${ID} \u2014 Item\n\nOld words.\n\n## ${SAME} \u2014 Other\n\nUntouched.\n`;
  const manifest = JSON.stringify({ formatVersion: 1, claims: { "\u00a7a/b": { kind: "surface" }, [ID]: { kind: "behavior", code: ["a.ts"] }, [SAME]: { kind: "behavior", code: ["a.ts"] } } });
  const at = ".sova/spec/drafts/one", says = (words: string) => put(`${at}/spec/claims/a/b.md`, body.replace("Old words.", words));
  put(".sova/spec/manifest.json", manifest); put(".sova/spec/claims/a/b.md", body);
  put(`${at}/draft.json`, JSON.stringify({ base: { files: { "manifest.json": hash(manifest), "claims/a/b.md": hash(body) } } }));
  for (const side of ["base", "spec"]) { put(`${at}/${side}/manifest.json`, manifest); put(`${at}/${side}/claims/a/b.md`, body); }
  says("New words.");

  const saved: SpecHistoryEvent[] = [], capture = new DraftCapture();
  const writer = { append: (_: unknown, data: SpecHistoryEvent) => void saved.push(data) } as unknown as SessionStateWriter;
  const ctx = { cwd: root, state: () => ({ latest: () => null, list: (k: unknown) => (k === SPEC_HISTORY ? saved.map((data) => ({ data })) : []) }) } as unknown as Parameters<DraftCapture["attest"]>[2];
  const said = { op: "intent", id: ID, draft: "one", reason: "Agreed.", authored: true };
  const tell = (input: unknown, more: object = {}) => capture.attest({ toolCallId: "c1", toolName: "spec_review", input, ...more }, writer, ctx);

  for (const [what, input, more] of [
    ["no authorship claimed", { ...said, authored: undefined }], ["refused by the server", said, { isError: true }], ["another tool", said, { toolName: "other" }],
    ["another op", { ...said, op: "begin" }], ["the official promise", { ...said, draft: undefined }], ["a promise the draft leaves alone", { ...said, id: SAME }],
    ["no such draft", { ...said, draft: "two" }], ["a folder that isn't the chat's", { ...said, root: "/" }],
  ] as [string, unknown, object?][]) { tell(input, more); assert.equal(saved.length, 0, what); }
  tell(said); tell(said); tell({ ...said, root });
  assert.equal(saved.length, 1);
  const [first] = saved;
  assert.ok(first?.kind === "change" && first.change === "rewritten" && first.root === root && first.callId === "c1");
  assert.match(first.before!, /Old words/);
  assert.match(first.after!, /New words/);
  assert.doesNotMatch(first.after!, /Untouched/);
  says("Newer words.");
  tell(said);
  assert.equal(saved.length, 2, "a later version is a change of its own");
  rmSync(root, { recursive: true, force: true });
});
