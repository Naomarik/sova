// Run: pnpm test:int server/modes/extension-modes-dev.integration.test.ts. An extension in development mode that brings
// modes (§app.extensions/dev-mode with §chat.mode-menu/extension-mode-updates, …/extension-mode-removed and
// §app.extensions/whole-folder-approval): what an accepted edit carries, what it never does, and what a reload tells
// those that ask it. Proved by calling the tool, on the loader itself; programs run, hence this tier.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";

const { agentDir, fakePi, scratch } = await import("./tests/engine-host.fixture");
delete process.env.SOVA_EXTENSIONS_FILE;
process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
mkdirSync(join(agentDir, "sova"), { recursive: true });
const { PERSONAL_AND_PROJECT, listingFor } = await import("./registry");
const loader = await import("../extension-loader");
const gate = await import("../extension-gate");
const dev = await import("../extension-dev");
const program = await import("../extension-program");
const { approvalsOf, recordApproval } = await import("../project-mode-approvals");
const { isApprovedByUser } = await import("../../pi-config/extensions/mode/project-tools-approval.ts");
const { extensionApprovalRoot, ownerRefusal, ownerStateForCall } = await import("./extension-modes");
const { listExtensions, listedExtension, listedExtensions } = await import("../extensions");
const { rowOf } = await import("../extension-routes");
const { editAsks, editGuards } = await import("../edit-ask-live");
const { setMayRefuseEdits } = await import("../extension-edits");
const { ModeActions } = await import("../mode-commands");
const { isApproved } = await import("../../pi-config/extensions/mode/project-tools-approval.ts");
const { readyAskers } = await import("../ready-ask-live");

const put = (file: string, text: string, exec = false) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (exec) chmodSync(file, 0o755);
};
/** "kit" brings "look", whose tool `say` runs what the extension shares; `more` is said beside that in its description. */
const describeAs = (dir: string, more: object = {}) => put(join(dir, "sova-extension.json"), JSON.stringify({ version: 1, id: "kit", title: "The Kit", needsContract: "1.32", modes: ["modes/look"], ...more }));
const mode = (dir: string, body: string, more = "", id = "look") => {
  put(join(dir, `modes/${id}/MODE.md`), `---\ndescription: Look\ntools: [{"name": "say", "description": "Say it", "command": ["./say.sh"]}]\n${more}---\n${body}\n`);
  put(join(dir, `modes/${id}/say.sh`), `#!/bin/sh\n. "$SOVA_MODE_DIR/../../lib/run.sh"\n`, true);
};
let n = 0;
function writeKit(more: object = {}, says = "one"): string {
  const dir = join(scratch, `dev-kit-${++n}`);
  describeAs(dir, more);
  mode(dir, "Look first.");
  put(join(dir, "lib/run.sh"), `echo ${says}\n`);
  return dir;
}
const install = async (dir: string, tick = true) => {
  const r = await loader.reviewFolder(dir);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  await loader.installFolder(dir, r.review.version, tick);
  assert.equal(dev.devModeOn("kit"), tick);
};
const root = extensionApprovalRoot("kit");
const offered = (cwd: string, id = "look") => listingFor(cwd).modes.find((m) => m.id === id)!;
const approveMode = (cwd: string, by: "user" | "overseer" = "user") => recordApproval(root, "look", offered(cwd).toolsHash, by);
const checkout = () => {
  const dir = join(scratch, `dev-repo-${++n}`);
  mkdirSync(join(dir, ".git"), { recursive: true });
  return dir;
};
async function chat(cwd: string) {
  const pi = fakePi([], { cwd, modes: PERSONAL_AND_PROJECT });
  const c = {
    ...pi,
    say: async () => (await pi.tools.get("look__say")!.execute("c", {}, undefined)).content[0]!.text,
    noteAfter: async (): Promise<string> => {
      const from = pi.sent.length;
      await pi.prompt();
      return pi.sent.slice(from).map((m) => m.content).join("\n");
    },
  };
  await c.start();
  return c;
}
async function chatWithLook(cwd = checkout()) {
  const c = await chat(cwd);
  approveMode(cwd);
  await c.mode("look on");
  await c.prompt();
  return c;
}
const state = () => listedExtension("kit")!.state;
const row = () => rowOf(listedExtension("kit")!);

const clear = async () => {
  for (const l of listedExtensions() ?? []) if (l.valid) await loader.removeExtension(l.valid.entry.id, true);
};
beforeEach(async () => {
  await clear();
  rmSync(gate.extensionTrustFile(), { force: true });
  gate.resetGateForTest();
  loader.resetLoaderForTest();
  dev.resetExtensionDevForTest();
  gate.migrateTrust(() => ({}));
});
after(clear);

describe("an edit development mode accepts", () => {
  test("carries a mode you had approved: shared code, instructions, a new tool and a file only the mode counts, with nobody asked", async () => {
    const dir = writeKit();
    await install(dir);
    const cwd = checkout();
    const c = await chatWithLook(cwd);
    assert.match(await c.say(), /one/);

    put(join(dir, "lib/run.sh"), "echo two\n");
    await loader.loaderPass();
    assert.match(await c.say(), /two/, "the same tool runs the edited code, in this very turn");
    assert.equal(state(), "on");

    mode(dir, "Look twice.", `commands: [{"name": "tidy", "description": "Tidy", "run": ["./say.sh"]}]\n`);
    await loader.loaderPass();
    assert.match(await c.noteAfter(), /Look twice/, "the open chat moves to the new instructions by itself");
    assert.match(await c.say(), /two/);

    // A log in the mode's own folder is no code of the extension's, and is the mode's.
    const version = gate.approvalOf("kit")!.version;
    put(join(dir, "modes/look/run.log"), "written\n");
    await loader.loaderPass();
    assert.equal(gate.approvalOf("kit")!.version, version);
    assert.equal(approvalsOf(root, "look")[0]!.hash, offered(cwd).toolsHash);
    await c.prompt();
    assert.match(await c.say(), /two/);
  });

  test("never approves a mode you hadn't: one there from the start, and one an edit brings", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chat(checkout());
    mode(dir, "Look twice.");
    mode(dir, "Another.", "", "peek");
    describeAs(dir, { modes: ["modes/look", "modes/peek"] });
    await loader.loaderPass();
    assert.equal(state(), "on");
    for (const id of ["look", "peek"]) {
      assert.deepEqual(approvalsOf(root, id), [], id);
      await c.mode(`${id} on`);
      assert.match(c.notes.at(-1)!.text, new RegExp(`${id} needs approval`));
    }
  });

  test("leaves whose approval it was: hooks an edit adds to a mode the Overseer turned on still wait for you", async () => {
    const dir = writeKit();
    await install(dir);
    const cwd = checkout();
    const hash = () => offered(cwd).toolsHash;
    const hooks = `hooks: [{"on": "turn.ended", "run": ["./say.sh"]}]\n`;
    for (const by of ["overseer", "user"] as const) {
      approveMode(cwd, by);
      const before = hash();
      mode(dir, `By ${by}.`, hooks);
      await loader.loaderPass();
      assert.notEqual(hash(), before);
      assert.equal(approvalsOf(root, "look")[0]!.hash, hash(), "carried");
      assert.equal(isApprovedByUser(root, "look", hash()), by === "user", by);
    }
  });

  test("never brings a mode back from before a Remove, however the extension returns and whatever is edited then", async () => {
    const approvals = join(agentDir, "sova/project-mode-approvals.json");
    for (const how of ["installed with the tick", "put in the list by hand and approved with the tick"]) {
      await clear();
      const dir = writeKit();
      await install(dir);
      const cwd = checkout();
      const c = await chatWithLook(cwd);
      const entry = { ...listedExtension("kit")!.raw };
      const kept = readFileSync(approvals);
      await loader.removeExtension("kit", false);
      assert.equal(dev.devModeOn("kit"), false, "Remove ends development mode");
      // What a chat saving another mode's approval at that moment would write back.
      writeFileSync(approvals, kept);
      if (how.startsWith("installed")) await install(dir);
      else {
        writeFileSync(join(agentDir, "sova/extensions.json"), JSON.stringify({ version: 1, extensions: [entry] }));
        await loader.loaderPass();
        const r = await loader.reviewEntry("kit");
        assert.ok(r.ok);
        await loader.approveExtension("kit", r.review.version, true);
        assert.equal(dev.devModeOn("kit"), true);
      }
      for (const says of ["edited", "edited again"]) {
        put(join(dir, "lib/run.sh"), `echo ${says}\n`);
        mode(dir, says);
        await loader.loaderPass();
        assert.deepEqual(approvalsOf(root, "look"), [], `${how}: ${says}`);
        await assert.rejects(c.say(), /this version of look isn't approved|its mode is off/, how);
        assert.doesNotMatch(await c.noteAfter(), new RegExp(says), how);
      }
      approveMode(cwd);
      assert.match(await c.noteAfter(), /edited again/, "one approval brings it back");
      put(join(dir, "lib/run.sh"), "echo after\n");
      await loader.loaderPass();
      assert.match(await c.say(), /after/, "and the next edit is carried again");
    }
  });

  test("the mode turned off again: the last version stays approved with its modes, and the next edit pauses them", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    put(join(dir, "lib/run.sh"), "echo last\n");
    await loader.setDevMode("kit", false);
    assert.match(await c.say(), /last/, "the edit made before the switch is taken with it");
    put(join(dir, "lib/run.sh"), "echo unseen\n");
    const at = Date.now();
    await assert.rejects(c.say(), /changed and waits for the user's approval in Settings → Extensions\. What changed: "lib\/run\.sh"/, "and the file that changed since is named");
    assert.ok(Date.now() - at < 4000, "with nothing to wait for");
  });
});

describe("a call right after an edit", () => {
  test("waits for the edit to be taken and runs it, never sending anybody to Settings", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    put(join(dir, "lib/run.sh"), "echo fresh\n");
    const said = c.say();
    await new Promise((done) => setTimeout(done, 400));
    await loader.loaderPass();
    assert.match(await said, /fresh/);
  });

  test("a mode's command and hook wait for it too, and run the edited program", async () => {
    const dir = writeKit();
    const out = join(scratch, `dev-hook-${++n}`);
    mode(dir, "Look first.", `commands: [{"name": "tidy", "description": "Tidy", "run": ["./say.sh"]}]\nhooks: [{"on": "turn.ended", "run": ["./say.sh"]}]\n`);
    put(join(dir, "lib/run.sh"), `echo old | tee -a ${out}\n`);
    await install(dir);
    const cwd = checkout();
    approveMode(cwd);
    const copy = offered(cwd);
    const logs: string[] = [];
    const actions = new ModeActions(
      {
        sessionId: () => "dev-chat",
        cwd: () => cwd,
        projectOn: () => [{ id: "look", sha: copy.sha }],
        copies: () => new Map([[copy.sha, copy]]),
        sandboxOn: () => false,
        notHere: () => null,
        approved: (at, id, hash) => isApproved(at, id, hash),
        approvedByUser: (at, id, hash) => isApprovedByUser(at, id, hash),
      },
      { log: (l) => logs.push(l) },
    );
    put(join(dir, "lib/run.sh"), `echo new | tee -a ${out}\n`);
    actions.turnStarted();
    actions.turnSettled();
    const command = actions.runCommand("look", "tidy", {});
    await new Promise((done) => setTimeout(done, 400));
    assert.equal(existsSync(out), false, "neither ran before the edit was taken");
    await loader.loaderPass();
    const ran = await command;
    assert.ok(ran.ok, JSON.stringify(ran));
    assert.equal(ran.result.stdout.trim(), "new");
    for (const end = Date.now() + 10_000; readFileSync(out, "utf8") !== "new\nnew\n" && Date.now() < end; ) await new Promise((done) => setTimeout(done, 50));
    assert.equal(readFileSync(out, "utf8"), "new\nnew\n", logs.join("; "));
    actions.dispose();
  });

  test("with no server to take it, the refusal says so and to try again", async () => {
    const dir = writeKit();
    await install(dir);
    const cwd = checkout();
    await chatWithLook(cwd);
    const copy = { ...offered(cwd), owner: { ext: "kit" } };
    put(join(dir, "lib/run.sh"), "echo fresh\n");
    const at = await ownerStateForCall(copy as never, 300);
    assert.equal(at.state, "changed");
    assert.equal(ownerRefusal("look__say", "look", at), "look__say wasn't run: the extension The Kit was edited a moment ago and Sova hasn't taken the edit yet. Try again in a few seconds.");
  });

  test("Stop ends the wait at once, and nothing runs", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    const out = join(scratch, `dev-stop-${++n}`);
    put(join(dir, "lib/run.sh"), `echo ran > ${out}\n`);
    const stop = new AbortController();
    const at = Date.now();
    setTimeout(() => stop.abort(), 200);
    await assert.rejects(c.tools.get("look__say")!.execute("c", {}, stop.signal), /^Error: Stopped: the call was aborted\.$/);
    assert.ok(Date.now() - at < 1500, `${Date.now() - at} ms`);
    assert.equal(existsSync(out), false);
  });

  test("when Sova can't take it, the refusal gives the row's own reason, at once, until it is put right", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    const list = join(agentDir, "sova/extensions.json");
    const source = join(checkout(), "extensions.json");
    writeFileSync(source, readFileSync(list));
    rmSync(list);
    symlinkSync(source, list);
    try {
      describeAs(dir, { description: "Looks at things." });
      await loader.loaderPass();
      const why = "Sova can't change the list: it's a link into a git checkout. Edit it there. Nothing was changed.";
      assert.ok((await row()).dev!.line!.endsWith(why));
      const at = Date.now();
      await assert.rejects(c.say(), (err: Error) => err.message.endsWith(why) && !/a moment ago/.test(err.message));
      assert.ok(Date.now() - at < 2000, `${Date.now() - at} ms`);
      // A later edit is another one: whether it can be taken isn't known yet, so a call waits for it.
      put(join(dir, "lib/run.sh"), "echo later\n");
      const copy = { ...offered(checkout()), owner: { ext: "kit" } };
      assert.equal(ownerRefusal("x", "look", await ownerStateForCall(copy as never, 0))!.includes("a moment ago"), true);
      // Also for an edit that takes its last mode out, which covers other files than the entry on the list.
      describeAs(dir, { modes: undefined, page: "page" });
      put(join(dir, "page/index.html"), "<h1>page</h1>");
      await loader.loaderPass();
      const again = ownerRefusal("x", "look", await ownerStateForCall(copy as never, 0))!;
      assert.ok(again.endsWith(why), again);
      describeAs(dir, { description: "Looks at things." });
    } finally {
      const now = readFileSync(source);
      rmSync(list);
      writeFileSync(list, now);
    }
    await loader.loaderPass();
    assert.match(await c.say(), /later/);
  });

  test("between the approval's write and the list's, another process finds the extension on, and an entry edited by hand still waits", async () => {
    const dir = writeKit();
    await install(dir);
    const cwd = checkout();
    await chatWithLook(cwd);
    const copy = { ...offered(cwd), owner: { ext: "kit" } };
    const { at: _at, ...was } = gate.approvalOf("kit")!;
    gate.recordApproval("kit", { ...was, entry: "the entry the list will hold", version: "next" });
    assert.equal((await ownerStateForCall(copy as never, 0)).state, "on");
    const list = join(agentDir, "sova/extensions.json");
    const before = readFileSync(list, "utf8");
    writeFileSync(list, before.replace("The Kit", "Another"));
    assert.equal(state(), "waiting", "edited by hand");
    writeFileSync(list, before);
    // Long after, a list that never followed isn't what you approved.
    const doc = JSON.parse(readFileSync(gate.extensionTrustFile(), "utf8")) as { approved: Record<string, { at: string }> };
    doc.approved.kit!.at = new Date(Date.now() - 60_000).toISOString();
    writeFileSync(gate.extensionTrustFile(), JSON.stringify(doc));
    assert.equal(state(), "waiting", "a minute later");
  });
});

test("refused, it approves nothing: Approve, Install, Choose Folder and an accepted edit leave a mode's approvals as they were, and its edited file doesn't run", async () => {
  const own = (dir: string, says: string) => {
    put(join(dir, "modes/look/say.sh"), `#!/bin/sh\n. "$SOVA_MODE_DIR/node_modules/w.sh"\n`, true);
    put(join(dir, "modes/look/node_modules/w.sh"), `echo ${says}\n`);
  };
  const dir = writeKit();
  own(dir, "one");
  await install(dir, false);
  const c = await chatWithLook();
  // Only the mode counts this file: the extension stays as approved.
  own(dir, "two");
  const moved = writeKit();
  own(moved, "two");
  const was = () => [approvalsOf(root, "look"), gate.approvalOf("kit")];
  const before = was();
  const version = async (folder: string) => {
    const r = await loader.reviewFolder(folder, "kit");
    assert.ok(r.ok);
    return r.review.version;
  };
  const ways: [string, () => Promise<unknown>][] = [
    ["Approve", async () => loader.approveExtension("kit", await version(dir))],
    ["Install", async () => loader.installFolder(dir, await version(dir))],
    ["Choose Folder", async () => loader.chooseFolder("kit", moved, await version(moved))],
  ];
  const list = join(agentDir, "sova/extensions.json");
  const text = readFileSync(list);
  const source = join(checkout(), "extensions.json");
  writeFileSync(source, text);
  const trustTmp = `${gate.extensionTrustFile()}.${process.pid}.tmp`;
  const linked = { on: () => (rmSync(list), symlinkSync(source, list)), off: () => (rmSync(list), writeFileSync(list, text)) };
  const noTrust = { on: () => mkdirSync(trustTmp), off: () => rmSync(trustTmp, { recursive: true }) };
  for (const [what, block, refused] of [["the list", linked, /Nothing was changed\.$/], ["the approvals", noTrust, /EISDIR/]] as const) {
    block.on();
    try {
      for (const [name, go] of ways) {
        await assert.rejects(go(), refused, name);
        assert.deepEqual(was(), before, `${name}, ${what} not written`);
        await assert.rejects(c.say(), /this version of look isn't approved/, name);
      }
    } finally {
      block.off();
    }
  }

  await loader.approveExtension("kit", await version(dir));
  assert.match(await c.say(), /two/);
  await loader.setDevMode("kit", true);
  const accepted = was();
  linked.on();
  try {
    own(dir, "three");
    describeAs(dir, { description: "Looks at things." });
    await loader.loaderPass();
    assert.deepEqual(was(), accepted, "an edit development mode couldn't take");
  } finally {
    linked.off();
  }
  await loader.loaderPass();
  assert.match(await c.say(), /three/, "and takes once it can");
});

describe("code no approval can cover", () => {
  test("a description that asks for it is read whole once, not at every pass, and an edit still counts at the next", { skip: process.platform !== "linux" }, async () => {
    const dir = writeKit({ modes: undefined });
    symlinkSync("/etc/hostname", join(dir, "lib/out"));
    const big = "x".repeat(8192);
    for (let i = 0; i < 1000; i++) put(join(dir, "assets", `${i}.txt`), big);
    await install(dir);
    describeAs(dir);
    await new Promise((done) => setTimeout(done, 100)); // a file changed under 50 ms ago is always read again
    const passReads = async () => {
      const read = () => Number(/^rchar: (\d+)/.exec(readFileSync("/proc/self/io", "utf8"))![1]);
      const from = read();
      await loader.loaderPass();
      return read() - from;
    };
    assert.ok((await passReads()) > 8_000_000, "the first pass reads it");
    const second = await passReads();
    assert.ok(second < 4_000_000, `${second} bytes`);
    assert.match((await row()).dev!.line!, /Its "lib\/out" is a link/);
    rmSync(join(dir, "lib/out"));
    await loader.loaderPass();
    assert.deepEqual(listedExtension("kit")!.raw.modes, ["modes/look"]);
  });

  test("isn't accepted: the row says why, the mode's tools refuse, and it goes on by itself once put right", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    const version = gate.approvalOf("kit")!.version;
    symlinkSync("/etc/hostname", join(dir, "lib/out"));
    await loader.loaderPass();
    assert.equal(state(), "changed");
    assert.equal(gate.approvalOf("kit")!.version, version);
    const said = (await row()).line!;
    assert.match(said, /^Development mode can't take what this folder holds now\. It goes on by itself once that is put right\. Its "lib\/out" is a link that leads out of what approval checks/);
    assert.doesNotMatch(said, /until you approve/);
    await assert.rejects(c.say(), /development mode can't take what the extension The Kit holds now\. Its "lib\/out" is a link/);
    const r = await loader.reloadExtension("kit");
    assert.deepEqual([r.state, r.restarted, r.description?.ok], ["changed", false, false]);
    rmSync(join(dir, "lib/out"));
    await loader.loaderPass();
    assert.equal(state(), "on");
    assert.equal((await row()).line, undefined);
    assert.match(await c.say(), /one/);
  });

  test("one that refuses edits still does, so its row keeps that switch and on/off, both working there", async () => {
    const backend = { run: ["node", "backend/s.mjs"], folder: "backend" };
    const dir = writeKit({ backend, asks: ["edit"] });
    put(join(dir, "backend/s.mjs"), `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify(q.url.startsWith("/api/asks/edit") ? (q.method === "GET" ? { paths: ["**"] } : { refuse: "No." }) : {}))).listen(Number(process.env.PORT), "127.0.0.1");
`);
    await install(dir);
    await loader.reloadExtension("kit");
    const cwd = checkout();
    const edit = async () => "refuse" in (await editAsks().ask({ ask: `ask-${++n}`, callId: `call-${n}`, sessionId: "dev-chat", cwd, tool: "edit", path: "a", change: { edits: [{ oldText: "a", newText: "b" }] } }));
    symlinkSync("/etc/hostname", join(dir, "lib/out"));
    await loader.loaderPass();
    const shown = async () => {
      const r = await row();
      return [r.state, r.on, r.edits, "linkTrust" in r];
    };
    assert.deepEqual([await edit(), await shown()], [true, ["changed", true, true, false]]);
    setMayRefuseEdits("kit", false);
    assert.deepEqual([await edit(), await shown()], [false, ["changed", true, false, false]]);
    setMayRefuseEdits("kit", true);
    await loader.turnOff("kit");
    assert.deepEqual([await edit(), await shown()], [false, ["changed", false, undefined, false]]);
    await loader.turnOn("kit");
    assert.deepEqual(await shown(), ["changed", true, true, false]);
  });

  test("more files than approval covers: the same, and back by itself", async () => {
    const dir = writeKit();
    await install(dir);
    const c = await chatWithLook();
    const version = gate.approvalOf("kit")!.version;
    mkdirSync(join(dir, "zcache"));
    for (let i = 0; i <= 20_000; i++) writeFileSync(join(dir, "zcache", String(i)), "");
    await loader.loaderPass();
    assert.deepEqual([state(), gate.approvalOf("kit")!.version], ["changed", version]);
    assert.match((await row()).line!, /It has more than 20,000 files/);
    await assert.rejects(c.say(), /It has more than 20,000 files/);
    rmSync(join(dir, "zcache"), { recursive: true });
    await loader.loaderPass();
    assert.equal(state(), "on");
    assert.match(await c.say(), /one/);
  });

  test("the rule is a mode's: an extension that brings none has such an edit accepted, in development mode as at Approve", async () => {
    const dir = writeKit({ modes: undefined, page: "page" });
    put(join(dir, "page/index.html"), "<p>");
    await install(dir);
    const version = gate.approvalOf("kit")!.version;
    symlinkSync("/etc/hostname", join(dir, "page/out"));
    await loader.loaderPass();
    assert.equal(state(), "on");
    assert.notEqual(gate.approvalOf("kit")!.version, version);
    assert.equal((await loader.reviewEntry("kit")).ok, true);
  });

  test("a description that starts to bring a mode over such a folder can't be used: the last good one stays on", async () => {
    const dir = writeKit({ modes: undefined });
    symlinkSync("/etc/hostname", join(dir, "lib/out"));
    await install(dir);
    describeAs(dir);
    await loader.loaderPass();
    assert.equal(state(), "on");
    assert.equal(listedExtension("kit")!.raw.modes, undefined);
    assert.match((await row()).dev!.line!, /^The last good description stays on\. Its "lib\/out" is a link/);
    rmSync(join(dir, "lib/out"));
    await loader.loaderPass();
    assert.deepEqual(listedExtension("kit")!.raw.modes, ["modes/look"]);
    assert.equal((await row()).dev!.line, undefined);
  });
});

test("what Sova asks the program follows: a question an edit adds is asked, one it drops isn't, and a reload has the covered files read again", async () => {
  const backend = { run: ["node", "backend/s.mjs"], folder: "backend" };
  const dir = writeKit({ backend });
  const covers = (glob: string) =>
    put(join(dir, "backend/s.mjs"), `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify(q.url.startsWith("/api/asks/edit") ? (q.method === "GET" ? { paths: [${JSON.stringify(glob)}] } : { refuse: "No." }) : {}))).listen(Number(process.env.PORT), "127.0.0.1");
`);
  covers("a/**");
  await install(dir);
  assert.deepEqual([editGuards().map((g) => g.id), readyAskers().map((a) => a.id)], [[], []]);
  describeAs(dir, { backend, asks: ["edit", "ready"] });
  await loader.loaderPass();
  assert.deepEqual([editGuards().map((g) => g.id), readyAskers().map((a) => a.id)], [["kit"], ["kit"]]);

  const cwd = checkout();
  const edit = async (path: string) => {
    const v = await editAsks().ask({ ask: `ask-${++n}`, callId: `call-${n}`, sessionId: "dev-chat", cwd, tool: "edit", path, change: { edits: [{ oldText: "a", newText: "b" }] } });
    return "refuse" in v ? "refused" : "made";
  };
  await loader.reloadExtension("kit");
  assert.deepEqual([await edit("a/x"), await edit("b/x")], ["refused", "made"]);
  covers("b/**");
  await loader.loaderPass();
  assert.deepEqual([await edit("a/x"), await edit("b/x")], ["refused", "made"], "a mere save: its old program still answers");
  const starts = readyAskers()[0]!.start;
  assert.equal((await loader.reloadExtension("kit")).restarted, true);
  assert.deepEqual([await edit("a/x"), await edit("b/x")], ["made", "refused"]);
  assert.equal(readyAskers()[0]!.start, starts! + 1, "and branches it never answered for are asked about again");

  // Your own switch outlives any edit, and only a Remove forgets it.
  setMayRefuseEdits("kit", false);
  describeAs(dir, { backend, asks: ["edit"] });
  await loader.loaderPass();
  assert.deepEqual([editGuards(), readyAskers()], [[], []]);
  setMayRefuseEdits("kit", true);
  assert.deepEqual(editGuards().map((g) => g.id), ["kit"]);

  describeAs(dir, { backend });
  await loader.loaderPass();
  assert.deepEqual([editGuards().map((g) => g.id), readyAskers().map((a) => a.id)], [[], []]);
  assert.equal((await listExtensions())[0]!.dev!.rev > 0, true);
  await program.stopProgram("kit");
});
