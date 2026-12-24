// Run: pnpm test:int server/modes/extension-modes-in-force.integration.test.ts. The one rule of an extension's mode over
// what can happen to its extension (§chat.mode-menu/extension-mode-updates): it is in force in a chat only while your
// present approvals hold the very copy that chat runs. Each state is read where it counts: what the model was last told,
// the tool called, what a helper started now is handed, what an edit's question names, the label and the menu's row. Programs run.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Recorded as RecordedChat } from "./tests/harness.fixture";

const { agentDir, beginCase, cm, Recorded, sessionFile, systemText, workspace } = await import("./tests/harness.fixture");
delete process.env.SOVA_EXTENSIONS_FILE;
const loader = await import("../extension-loader");
const gate = await import("../extension-gate");
const { listedExtension } = await import("../extensions");
const { markOwned } = await import("../write-guard");
mkdirSync(join(agentDir, "sova"), { recursive: true });
gate.migrateTrust(() => ({}));
after(async () => {
  await cm.disposeAllChats();
});

const starts: { spec: unknown }[] = [];
cm.setWorkerHostSource(
  () =>
    ({
      async start(req: { spec: unknown }) {
        starts.push(req);
        const n = starts.length;
        return { chatId: `w${n}`, sessionId: `w${n}`, sessionFile: "", workerId: `ag_0${n}`, kind: "worker", pid: null, state: "open" };
      },
      send: async () => ({ queued: false }),
      abort: async () => {},
      stop: async () => {},
      watch: () => () => {},
      list: async () => [],
    }) as never,
);

let n = 0;
let dir = "";
const describe = (folder: string, id: string, modes: string[]) => writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id, title: `The ${id}`, needsContract: "1.30", modes }));
/** The extension `id` in `folder`, bringing `look` in the version `says` (null: without the mode). */
function write(says: string | null, folder = dir, id = "kit"): string {
  mkdirSync(join(folder, "modes/look"), { recursive: true });
  describe(folder, id, says === null ? [] : ["modes/look"]);
  if (says === null) return folder;
  writeFileSync(join(folder, "modes/look/MODE.md"), `---\ndescription: Look\nworkers: yes\ntools: [{"name": "say", "description": "Say it", "command": ["sh", "./say.sh"]}]\n---\nLook first (${says}).\n`);
  writeFileSync(join(folder, "modes/look/say.sh"), `echo "said ${says}"\n`);
  return folder;
}
const add = async (folder = dir) => {
  const r = await loader.reviewFolder(folder);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  await loader.installFolder(folder, r.review.version);
};
const approveUpdate = async () => {
  const r = await loader.reviewEntry("kit");
  assert.ok(r.ok, r.ok ? "" : r.reason);
  await loader.approveExtension("kit", r.review.version);
};
const remove = (id = "kit") => loader.removeExtension(id, false);
const again = async (says: string | null) => {
  await remove();
  write(says);
  await add();
};
const editFile = () => writeFileSync(join(dir, "notes.txt"), `edit ${++n}`);
const row = (c: RecordedChat) => c.chat.modeResult().projectMinors?.find((m) => m.id === "look");
const approveMode = (c: RecordedChat) => c.chat.switchMode({ projectModes: ["look"], approve: [{ id: "look", hash: row(c)!.toolsHash! }], approvedBy: "user" });

type Message = { role?: string; content?: unknown };
const messages = (c: RecordedChat) => (c.model.calls.at(-1)!.context as { messages: Message[] }).messages;
/** The version of the instructions the model was last told to follow: its system prompt's, then whatever a note said since. */
function told(c: RecordedChat): string | null {
  let [now, seen]: (string | null)[] = [null, null];
  const notes = messages(c).filter((m) => m.role !== "system").map((m) => JSON.stringify(m));
  for (const text of [systemText(messages(c)), ...notes])
    for (const [, says, went] of text.matchAll(/Look first \((\w+)\)|mode look, which the extension [^,]+ brings, is (off now|on again)/g)) now = says ? (seen = says) : went === "off now" ? null : seen!;
  return now!;
}
const lastResult = (c: RecordedChat) => JSON.stringify(messages(c).filter((m) => m.role === "toolResult").at(-1));
async function inForce(c: RecordedChat) {
  const { projectModes } = c.chat.modeResult();
  const r = row(c);
  const label = projectModes?.includes("look") ?? false;
  await c.prompt("say", { toolCall: { name: "look__say", arguments: {} } }, { text: "ok" });
  const text = told(c);
  const tool = /said (\w+)/.exec(lastResult(c))?.[1] ?? null;
  const asked = c.chat.projectModesInForce().some((m) => m.id === "look");
  const from = starts.length;
  await c.prompt("spawn", { toolCall: { name: "agent_ops", arguments: { op: "spawn", prompt: "do it", name: `h${n}`, model: "scripted/scripted" } } }, { text: "ok" });
  assert.equal(starts.length, from + 1, "a helper started");
  const helper = /Look first \((\w+)\)/.exec(JSON.stringify(starts.at(-1)!.spec))?.[1] ?? null;
  return { text, tool, helper, asked, label, row: r ? [r.needsApproval ? "asks" : "", r.wasOn ? "was on" : "", r.paused ?? ""].filter(Boolean).join(", ") || "offered" : null };
}

const nothing = { text: null, tool: null, helper: null, asked: false, label: false };
const runs = (v: string) => ({ text: v, tool: v, helper: v, asked: true, label: true, row: "offered" });
const STATES: [string, (b: RecordedChat) => Promise<unknown>, Awaited<ReturnType<typeof inForce>>][] = [
  ["left alone", async () => {}, runs("one")],
  ["removed", () => remove(), { ...nothing, row: null }],
  ["removed, the same added", () => again("one"), { ...nothing, row: "asks, was on" }],
  [
    "removed, the same added from another folder",
    async () => {
      const moved = `${dir}-moved`;
      cpSync(dir, moved, { recursive: true });
      await remove();
      await add(moved);
    },
    { ...nothing, row: "asks, was on" },
  ],
  ["removed, the same added and approved in another chat", async (b) => (await again("one"), await approveMode(b)), runs("one")],
  ["removed, another version added and approved in another chat", async (b) => (await again("two"), await approveMode(b)), runs("two")],
  ["removed, the same added and edited", async () => (await again("one"), editFile()), { ...nothing, row: "asks, was on, changed" }],
  ["removed, one without the mode added", () => again(null), { ...nothing, row: null }],
  ["removed, one without the mode added and edited", async () => (await again(null), editFile()), { ...nothing, row: null }],
  ["removed, the same added and its MODE.md broken by an edit", async () => (await again("one"), writeFileSync(join(dir, "modes/look/MODE.md"), "nothing")), { ...nothing, row: null }],
  ["removed, another version added, approved in another chat, then edited", async (b) => (await again("two"), await approveMode(b), write("three")), { ...nothing, row: "asks, was on, changed" }],
  ["the same, edited back to the removed version's bytes", async (b) => (await again("two"), await approveMode(b), write("one")), { ...nothing, row: "asks, was on, changed" }],
  ["the same, its MODE.md broken by the edit", async (b) => (await again("two"), await approveMode(b), writeFileSync(join(dir, "modes/look/MODE.md"), "nothing")), { ...nothing, row: null }],
  ["the same, the edit approved as an update", async (b) => (await again("two"), await approveMode(b), write("three"), await approveUpdate()), runs("three")],
  ["removed, and another extension's mode of the name added and approved", async (b) => (await remove(), await add(write("other", `${dir}-kit2`, "kit2")), await approveMode(b)), { ...nothing, row: "offered" }],
  // Never removed: what was agreed stays.
  ["edited", async () => write("two"), { text: "one", tool: null, helper: "one", asked: true, label: true, row: "changed" }],
  ["its MODE.md broken by an edit", async () => writeFileSync(join(dir, "modes/look/MODE.md"), "nothing"), { text: "one", tool: null, helper: "one", asked: true, label: true, row: "changed" }],
  ["updated and approved", async () => (write("two"), await approveUpdate()), runs("two")],
  ["updated without the mode and approved", async () => (write(null), await approveUpdate()), { ...nothing, label: true, row: "gone" }],
  ["off", () => loader.turnOff("kit"), { ...nothing, row: null }],
  ["off and on", async () => (await loader.turnOff("kit"), await loader.turnOn("kit")), runs("one")],
  [
    "its folder moved with Choose Folder",
    async () => {
      const moved = `${dir}-moved`;
      cpSync(dir, moved, { recursive: true });
      rmSync(dir, { recursive: true });
      const r = await loader.reviewFolder(moved, "kit");
      assert.ok(r.ok);
      await loader.chooseFolder("kit", moved, r.review.version);
    },
    runs("one"),
  ],
];

/** A chat with `look` on in the version "one" and its model told, and another with it on too. */
async function world(fn: (a: RecordedChat, b: RecordedChat, open: (from?: string) => Promise<RecordedChat>) => Promise<void>): Promise<void> {
  beginCase("in-force");
  for (const id of ["kit", "kit2"]) if (listedExtension(id)) await remove(id);
  dir = join(agentDir, `kit-${++n}`);
  write("one");
  await add();
  const w = workspace(`in-force-${n}`, { git: true, files: { "keep.txt": "x\n" } });
  const opened: RecordedChat[] = [];
  const open = async (from?: string) => {
    const path = sessionFile({ cwd: w.cwd, dir: w.dir });
    // A fork: another chat, with the first one's entries.
    if (from) {
      writeFileSync(path, [readFileSync(path, "utf8").split("\n")[0], ...readFileSync(from, "utf8").split("\n").slice(1)].join("\n"));
      markOwned(path);
    }
    const c = await Recorded.open(path);
    opened.push(c);
    return c;
  };
  try {
    const [a, b] = [await open(), await open()];
    await approveMode(a);
    await b.chat.switchMode({ projectModes: ["look"] });
    await a.prompt("hello", { text: "ok" });
    assert.equal(told(a), "one");
    await fn(a, b, open);
  } finally {
    for (const c of opened) await cm.disposeHeldChat(c.path, "test");
  }
}

for (const [state, happens, want] of STATES)
  test(`${state}: open, reopened and forked, the same is in force`, () =>
    world(async (a, b, open) => {
      const from = a.path;
      const fork = await open(from);
      await happens(b);
      assert.deepEqual(await inForce(a), want, "open");
      assert.deepEqual(await inForce(fork), want, "forked before it");
      await a.reopen();
      assert.deepEqual(await inForce(a), want, "reopened");
    }));
