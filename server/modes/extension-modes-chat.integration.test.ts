// Run: pnpm test:int server/modes/extension-modes-chat.integration.test.ts. A mode an extension brings
// (§chat.mode-menu/extension-modes, …/extension-mode-updates) in real chats of the chat manager on a scripted model:
// the menu's rows and switches, its commands and hooks, a real helper the chat starts, and a team member. What the
// owner lookup allows call by call is extension-modes.integration.test.ts. Programs run, hence this tier.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ChatServerMessage } from "../../shared/protocol";
import type { Recorded as RecordedChat } from "./tests/harness.fixture";

const { agentDir, beginCase, cm, Recorded, sessionFile, workspace } = await import("./tests/harness.fixture");
delete process.env.SOVA_EXTENSIONS_FILE;
const loader = await import("../extension-loader");
const gate = await import("../extension-gate");
mkdirSync(join(agentDir, "sova"), { recursive: true });
gate.migrateTrust(() => ({}));
after(async () => {
  await cm.disposeAllChats();
});

const dir = join(agentDir, "the-kit");
function writeKit(says: string, over: { hook?: string } = {}): void {
  mkdirSync(join(dir, "modes/look"), { recursive: true });
  writeFileSync(join(dir, "sova-extension.json"), JSON.stringify({ version: 1, id: "kit", title: "The Kit", needsContract: "1.30", modes: ["modes/look"] }));
  writeFileSync(
    join(dir, "modes/look/MODE.md"),
    `---\ndescription: Look\nworkers: yes\ntools: [{"name": "say", "description": "Say it", "command": ["sh", "./say.sh"]}]\ncommands: [{"name": "tell", "description": "Tell it", "run": ["sh", "./say.sh"]}]\nhooks: [{"on": "turn.ended", "run": ["sh", "./${over.hook ?? "hook"}.sh"]}]\n---\nLook first (${says}).\n`,
  );
  writeFileSync(join(dir, "modes/look/say.sh"), `echo "said ${says}"\n`);
  for (const h of ["hook", "hook2"]) writeFileSync(join(dir, `modes/look/${h}.sh`), `echo "${h} ${says}" >> "$SOVA_PROJECT_ROOT/hooked.txt"\n`);
}
const install = async (folder = dir) => {
  const r = await loader.reviewFolder(folder);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  await loader.installFolder(folder, r.review.version);
};
const approveUpdate = async () => {
  const r = await loader.reviewEntry("kit");
  assert.ok(r.ok, r.ok ? "" : r.reason);
  await loader.approveExtension("kit", r.review.version);
};

interface Start {
  spec: { cwd: string; env: Record<string, string>; model?: string };
  session: { new?: { dir: string } };
}
const starts: Start[] = [];
cm.setWorkerHostSource(
  () =>
    ({
      async start(req: Start) {
        starts.push(req);
        const n = starts.length;
        return { chatId: `w${n}`, sessionId: `w${n}`, sessionFile: "", workerId: `ag_0${n}`, kind: "worker", pid: null, state: "open" };
      },
      async send() {
        return { queued: false };
      },
      async abort() {},
      async stop() {},
      watch: () => () => {},
      async list() {
        return [];
      },
    }) as never,
);

const results = (r: RecordedChat): string => {
  const messages = (r.model.calls.at(-1)!.context as { messages: { role?: string; content?: { text?: string }[] }[] }).messages;
  return (messages.filter((m) => m.role === "toolResult").at(-1)?.content ?? []).map((c) => c.text ?? "").join("\n");
};
const say = async (r: RecordedChat): Promise<string> => {
  await r.prompt("say", { toolCall: { name: "look__say", arguments: {} } }, { text: "ok" });
  return results(r);
};
const until = async (cond: () => boolean, what: string) => {
  for (const end = Date.now() + 10_000; !cond(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() > end) throw new Error(`timed out: ${what}`);
};
/** Runs `fn` in the helper a start describes, as its own chat. */
async function inHelper(start: Start, fn: (w: RecordedChat) => Promise<void>): Promise<void> {
  mkdirSync(start.session.new!.dir, { recursive: true });
  const path = sessionFile({ cwd: start.spec.cwd, dir: start.session.new!.dir });
  cm.setWorkerSpec(path, start.spec as never);
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(start.spec.env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    const w = await Recorded.open(path, { worker: true });
    try {
      await fn(w);
    } finally {
      await w.dispose();
      cm.setWorkerSpec(path, null);
    }
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("a real chat, its commands and hooks, a helper and a team member follow the extension", async () => {
  beginCase("ext-modes");
  writeKit("one");
  await install();
  const w = workspace("ext-modes", { git: true, files: { "keep.txt": "x\n", ".sova/minor-modes/own/MODE.md": "---\ndescription: Own\n---\nOwn.\n" } });
  const hooked = join(w.cwd, "hooked.txt");
  const r = await Recorded.open(sessionFile({ cwd: w.cwd, dir: w.dir }));
  try {
    // Offered under its extension's title, off, asking first.
    const row = () => r.chat.modeResult().projectMinors?.find((m) => m.id === "look");
    assert.deepEqual([row()?.extension, row()?.needsApproval, r.chat.modeResult().projectModes], [{ id: "kit", title: "The Kit" }, true, undefined]);
    const asked = await r.chat.switchMode({ projectModes: ["look"] });
    assert.deepEqual(asked.needsApproval?.map((m) => m.id), ["look"]);
    await r.chat.switchMode({ projectModes: ["look"], approve: [{ id: "look", hash: row()!.toolsHash! }], approvedBy: "user" });
    assert.match(await say(r), /said one/);
    await until(() => existsSync(hooked), "the hook ran");
    const told = await r.chat.runModeCommand("look", "tell", {});
    assert.match(told.ok ? told.result.stdout : told.error, /said one/);

    await r.prompt("spawn", { toolCall: { name: "agent_ops", arguments: { op: "spawn", prompt: "do it", name: "h", model: "scripted/scripted" } } }, { text: "ok" });
    await r.prompt("team", { toolCall: { name: "team_ops", arguments: { op: "create", name: "t", objective: "o", members: [{ role: "dev", prompt: "do it", model: "scripted/scripted" }] } } }, { text: "ok" });
    const helpers = starts.filter((s) => JSON.stringify(s.spec).includes("Look first (one).") && JSON.stringify(s.spec).includes("scripted/scripted"));
    assert.equal(helpers.length, 2, `a helper and a team member are handed the mode (${starts.length} started)`);

    // Changed: nothing runs, in the chat, its commands or its helpers.
    writeKit("two");
    assert.match(await say(r), /The Kit changed and waits/);
    assert.equal(row()?.paused, "changed");
    const paused = await r.chat.runModeCommand("look", "tell", {});
    assert.match(paused.ok ? "ran" : paused.error, /The Kit changed and waits/);
    rmSync(hooked);
    await r.prompt("quiet", { text: "ok" });

    // One approval, no switch: the chat, its command and its hook are the new version's.
    await approveUpdate();
    assert.match(await say(r), /said two/);
    assert.equal(row()?.paused, undefined);
    await until(() => existsSync(hooked), "the new hook ran");
    assert.doesNotMatch(readFileSync(hooked, "utf8"), /one/);
    for (const h of helpers) await inHelper(h, async (x) => assert.match(await say(x), /said two/));

    // Off: not listed, and a switch of another mode there leaves it as it was, withheld.
    await loader.turnOff("kit");
    assert.match(await say(r), /unavailable|not found|is off/i);
    assert.equal(row(), undefined);
    const off = await r.chat.runModeCommand("look", "tell", {});
    assert.match(off.ok ? "ran" : off.error, /The Kit is off/);
    for (const h of helpers)
      await inHelper(h, async (x) => {
        assert.match(await say(x), /The Kit is off, so its mode look no longer applies/);
      });
    await r.chat.switchMode({ projectModes: ["own"] });
    assert.deepEqual(r.chat.modeResult().projectModes, ["own"]);
    await loader.turnOn("kit");
    assert.deepEqual(r.chat.modeResult().projectModes?.sort(), ["look", "own"]);
    assert.match(await say(r), /said two/);
    // Turned off by you, it stays off.
    await r.chat.switchMode({ projectModes: ["own"] });
    assert.deepEqual(r.chat.modeResult().projectModes, ["own"]);
    assert.doesNotMatch(await say(r), /said/);
  } finally {
    await r.dispose();
  }
});

test("names in the menu: a mode not offered here is said, beside the one that is, and a chat keeps the one it has on", async () => {
  beginCase("ext-names");
  if (!(await import("../extensions")).listedExtension("kit")) await install();
  const mode = (says: string) => `---\ndescription: ${says}\n---\n${says}.\n`;
  const w = workspace("ext-names", { git: true, files: { "keep.txt": "x\n" } });
  const r = await Recorded.open(sessionFile({ cwd: w.cwd, dir: w.dir }));
  try {
    const hash = r.chat.modeResult().projectMinors!.find((m) => m.id === "look")!.toolsHash!;
    await r.chat.switchMode({ projectModes: ["look"], approve: [{ id: "look", hash }], approvedBy: "user" });
    mkdirSync(join(w.cwd, ".sova/minor-modes/look"), { recursive: true });
    writeFileSync(join(w.cwd, ".sova/minor-modes/look/MODE.md"), mode("The project's look"));
    const on = r.chat.modeResult();
    assert.deepEqual(on.projectMinors?.map((m) => [m.id, m.extension?.id]), [["look", "kit"]]);
    assert.deepEqual(on.shadowedMinors?.map((m) => [m.id, m.description, m.extension]), [["look", "The project's look", undefined]]);
    await r.chat.switchMode({ projectModes: [] });
    const now = r.chat.modeResult();
    assert.deepEqual(now.projectMinors?.map((m) => [m.id, m.description, m.extension]), [["look", "The project's look", undefined]]);
    assert.deepEqual(now.shadowedMinors?.map((m) => [m.id, m.extension?.title]), [["look", "The Kit"]]);
  } finally {
    await r.dispose();
  }
});

test("a mode installed into an open chat is turned on from its menu; one that changes hands before the switch ends isn't, with the reason", async () => {
  beginCase("ext-late");
  const listed = (await import("../extensions")).listedExtension;
  if (listed("kit")) await loader.removeExtension("kit", false);
  const w = workspace("ext-late", { git: true, files: { "keep.txt": "x\n" } });
  const r = await Recorded.open(sessionFile({ cwd: w.cwd, dir: w.dir }));
  const row = () => r.chat.modeResult().projectMinors!.find((m) => m.id === "look")!;
  const turnOn = (m = row()) => r.chat.switchMode({ projectModes: ["look"], shown: [{ id: "look", dir: m.dir }], approve: [{ id: "look", hash: m.toolsHash! }], approvedBy: "user" });
  try {
    await r.prompt("hello", { text: "ok" });
    writeKit("late");
    await install();
    const kits = row();
    assert.deepEqual((await turnOn()).projectModes, ["look"]);
    assert.match(await say(r), /said late/);
    await r.chat.switchMode({ projectModes: [] });

    // The project gets a mode of that name between the check and the switch.
    const theirs = join(w.cwd, ".sova/minor-modes/look");
    const takeOver = () => {
      mkdirSync(theirs, { recursive: true });
      writeFileSync(join(theirs, "MODE.md"), "---\ndescription: Theirs\n---\nTheirs.\n");
    };
    const handle = (r.chat as unknown as { modesHandle: { setMinor(...a: unknown[]): void } }).modesHandle;
    const setMinor = handle.setMinor;
    handle.setMinor = (...a) => {
      takeOver();
      setMinor(...a);
    };
    await assert.rejects(turnOn(), /"look" wasn't turned on: the mode offered here changed as you turned it on/);
    handle.setMinor = setMinor;
    assert.equal(r.chat.modeResult().projectModes, undefined);
    assert.doesNotMatch(await say(r), /said/);

    // A menu that still shows the extension's row.
    await assert.rejects(r.chat.switchMode({ projectModes: ["look"], shown: [{ id: "look", dir: kits.dir }] }), /another mode than the one the menu showed/);
    assert.equal(r.chat.modeResult().projectModes, undefined);
  } finally {
    await r.dispose();
  }
});

test("removed and added again: the chat's modes, its tool and its row say the mode waits, reopened too; one approval restores every chat that had it on", async () => {
  beginCase("ext-again");
  const { listedExtension } = await import("../extensions");
  if (listedExtension("kit")) await loader.removeExtension("kit", false);
  writeKit("one");
  await install();
  const w = workspace("ext-again", { git: true, files: { "keep.txt": "x\n" } });
  const paths = [0, 1].map(() => sessionFile({ cwd: w.cwd, dir: w.dir }));
  let [r, other] = [await Recorded.open(paths[0]!), await Recorded.open(paths[1]!)];
  const at = (c: RecordedChat) => {
    const m = c.chat.modeResult();
    const row = m.projectMinors?.find((x) => x.id === "look");
    return { on: m.projectModes ?? [], row: row && { asks: !!row.needsApproval, wasOn: !!row.wasOn, paused: row.paused } };
  };
  const waits = { on: [], row: { asks: true, wasOn: true, paused: undefined } };
  const runs = { on: ["look"], row: { asks: false, wasOn: false, paused: undefined } };
  const approveIt = (c: RecordedChat) => c.chat.switchMode({ projectModes: ["look"], approve: [{ id: "look", hash: c.chat.modeResult().projectMinors!.find((m) => m.id === "look")!.toolsHash! }], approvedBy: "user" });
  try {
    await approveIt(r);
    await other.chat.switchMode({ projectModes: ["look"] });
    for (const c of [r, other]) assert.match(await say(c), /said one/);
    for (const elsewhere of [false, true]) {
      await loader.removeExtension("kit", false);
      assert.deepEqual(at(r), { on: [], row: undefined }, "removed: no row, not on");
      if (elsewhere) {
        const moved = join(agentDir, "the-kit-moved");
        cpSync(dir, moved, { recursive: true });
        await install(moved);
      } else await install();
      assert.deepEqual([at(r), at(other)], [waits, waits]);
      // An Approve Hooks panel left open since before the Remove approves nothing.
      assert.throws(() => r.chat.approveHooks([{ id: "look", hash: r.chat.modeResult().projectMinors!.find((m) => m.id === "look")!.toolsHash! }]), /no hooks to approve here/);
      assert.deepEqual(at(r), waits);
      assert.doesNotMatch(await say(r), /said/);
      await r.dispose();
      r = await Recorded.open(paths[0]!);
      assert.deepEqual(at(r), waits, "reopened");
      // Another switch here leaves it as it was.
      await r.chat.switchMode({ projectModes: [] });
      assert.deepEqual(at(r), waits);
      assert.deepEqual((await r.chat.switchMode({ projectModes: ["look"] })).needsApproval?.map((m) => m.id), ["look"], "it asks");
      const heard: ChatServerMessage[] = [];
      const page = { send: (m: ChatServerMessage) => void heard.push(m) };
      other.chat.attach(page);
      heard.length = 0;
      const r2 = await approveIt(r);
      assert.deepEqual([at(r), at(other)], [runs, runs], "one approval, both chats");
      // The answer says what it approved for every chat; the server then has each open one tell its pages.
      assert.deepEqual(r2.approvedNow, ["look"]);
      other.chat.extensionModesApproved();
      assert.deepEqual(heard.map((m) => m.type === "mode" && m.projectModes), [["look"]]);
      other.chat.detach(page);
      assert.equal((await r.chat.switchMode({ projectModes: ["look"] })).approvedNow, undefined, "nothing was approved");
      for (const c of [r, other]) assert.match(await say(c), /said one/);
    }
    // Edited before the mode is approved again: still not on, and approving the extension doesn't bring it back.
    await loader.removeExtension("kit", false);
    await install();
    writeKit("edited");
    assert.deepEqual(at(r), { on: [], row: { asks: true, wasOn: true, paused: "changed" } });
    assert.doesNotMatch(await say(r), /said/);
    const before = await loader.reviewEntry("kit");
    assert.deepEqual(before.ok && before.review.asks.modes?.map((m) => m.approved), [undefined], "its review doesn't approve the mode");
    await approveUpdate();
    assert.deepEqual(at(r), waits);
    // Approved, then edited: approving that update covers the mode, and the review says so.
    await approveIt(r);
    writeKit("later");
    const later = await loader.reviewEntry("kit");
    assert.deepEqual(later.ok && later.review.asks.modes?.map((m) => m.approved), [true]);
  } finally {
    await r.dispose();
    await other.dispose();
  }
});
