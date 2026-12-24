// Run: pnpm test src/lib/follow-extension-modes.browser.test.ts (Solid's reactive build).
// An open chat's mode label follows its extensions (§chat.mode-menu/extension-mode-updates) from the page's own list.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { followExtensionModes } = await import("./follow-extension-modes");
type ExtensionInfo = import("../../shared/protocol").ExtensionInfo;
type ChatProjectModes = import("../../shared/protocol").ChatProjectModes;
type Mode = ChatProjectModes & { mode: string };

const kit = (over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ id: "kit", title: "The Kit", status: "ok", version: "v1", ...over });
const row = (id: string, ext?: string) => ({ id, description: "", workers: false, tools: [], dir: `/${id}`, ...(ext ? { extension: { id: ext, title: ext } } : {}) });
const ON: ChatProjectModes = { projectModes: ["own", "look"], projectMinors: [row("own"), row("look", "kit")] };
const OFF: ChatProjectModes = { projectModes: ["own"], projectMinors: [row("own")] };
const settle = () => new Promise((r) => setTimeout(r, 0));

function chat(list: ExtensionInfo[] | undefined, mode: Mode | null) {
  const [extensions, setExtensions] = solid.createSignal(list);
  const [now, setNow] = solid.createSignal<Mode | null>(mode);
  const reads: { answer(r: ChatProjectModes): void; fail(): void }[] = [];
  const dispose = solid.createRoot((d) => {
    followExtensionModes<Mode>({ extensions, mode: now, setMode: setNow, read: () => new Promise((answer, no) => reads.push({ answer, fail: () => no(new Error("closed")) })) });
    return d;
  });
  return { setExtensions, setNow, now, reads, dispose, on: () => now()?.projectModes ?? [] };
}

test("asks once for each change of the list, never for a poll that says the same, nor for the first list", async () => {
  const c = chat(undefined, { mode: "normal", ...ON });
  c.setExtensions([kit()]);
  c.setExtensions([kit({ status: "down", error: "slow" })]);
  assert.equal(c.reads.length, 0);
  // Off, on, Changed, approved, another version approved between two polls.
  for (const list of [[], [kit()], [kit({ changed: true })], [kit()], [kit({ version: "v2" })]]) {
    const before: number = c.reads.length;
    c.setExtensions(list);
    c.setExtensions([...list]);
    assert.equal(c.reads.length, before + 1, JSON.stringify(list));
  }
  c.dispose();
});

test("off: the mode is out at once, asleep too; on again: as the chat answers, its other modes kept", async () => {
  const c = chat([kit()], { mode: "delegate", ...ON });
  c.setExtensions([]);
  assert.deepEqual(c.on(), ["own"]);
  c.reads[0]!.fail();
  await settle();
  assert.deepEqual(c.on(), ["own"]);
  c.setExtensions([kit()]);
  c.reads[1]!.answer(ON);
  await settle();
  assert.deepEqual(c.now(), { mode: "delegate", ...ON });
  c.dispose();
});

test("an answer the chat's own word, or a later question, overtook is dropped", async () => {
  const c = chat([kit()], { mode: "normal", ...ON });
  c.setExtensions([]);
  c.setExtensions([kit()]);
  c.reads[1]!.answer(ON);
  await settle();
  c.reads[0]!.answer(OFF);
  await settle();
  assert.deepEqual(c.on(), ["own", "look"]);
  c.setExtensions([kit({ version: "v2" })]);
  c.setNow({ mode: "create", ...OFF });
  c.reads[2]!.answer(ON);
  await settle();
  assert.deepEqual(c.now(), { mode: "create", ...OFF });
  c.dispose();
});
