// What an extension author copies: the sample's answer (examples/extensions/client-tabs) and every `controls` example in
// the guide (docs/customization.md) pass Sova's own check with nothing left out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { validateListTopAnswer } from "./list-top";

const ROOT = join(import.meta.dirname, "..", "..");
/** The sample's program: plain JavaScript that authors copy, so its types are said here. */
const { listTopAnswer, readClients } = (await import(join(ROOT, "examples", "extensions", "client-tabs", "server.mjs"))) as {
  readClients(file: string): { id: string; name: string }[];
  listTopAnswer(clients: { id: string; name: string }[], rows: { client: string | null; at: number }[]): unknown;
};
const EXT = { id: "client-tabs", title: "Client Tabs", commands: ["build"], page: true };
const check = (raw: unknown) => {
  const r = validateListTopAnswer(raw, EXT);
  assert.deepEqual({ malformed: r.malformed, problems: r.problems }, { malformed: false, problems: [] }, JSON.stringify(raw));
  return r.answer.controls;
};

test("the sample: tabs, a menu past four, the drawing once a client has a recent session", () => {
  const clients = readClients("/no/such/file");
  assert.deepEqual(check(listTopAnswer(clients, [])).map((c) => c.kind), ["tabs", "button"]);
  assert.deepEqual(check(listTopAnswer(clients, [{ client: clients[0]!.id, at: Date.now() }])).map((c) => c.kind), ["tabs", "button", "view"]);
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, name: `Client ${i}` }));
  const full = Array.from({ length: 2000 }, (_, i) => ({ client: `c${i % 8}`, at: Date.now() - i * 1000 }));
  assert.deepEqual(check(listTopAnswer(many, full)).map((c) => c.kind), ["menu", "button", "view"]);
  assert.deepEqual(check(listTopAnswer([], [])), []);
});

test("the guide's examples", () => {
  const guide = readFileSync(join(ROOT, "docs", "customization.md"), "utf8").split("### The top of the session list")[1]!;
  const answers = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>).filter((v) => "controls" in v);
  assert.equal(answers.length, 4);
  for (const a of answers) check(a);
});
