// Run: pnpm test:int server/modes/engine-sandbox.integration.test.ts. A chat's own confinement (§chat.sandbox/mode-tools)
// through Sova's mode engine: with the chat's sandbox On, the tools the engine registers for a project's mode and an
// extension's run inside it. Judged by the files on the host. The same calls with it off write outside first, so a tool
// that merely broke can't pass. How a tool is launched, case by case, is tool-launch.integration.test.ts.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { refusalSkip, sandboxRoot } from "../shell-mode-sandbox.test.helper";

// Off /tmp on Linux: a confined command has a /tmp of its own. The fixture takes its folder from TMPDIR once, on import.
const base = sandboxRoot();
const tmpBefore = process.env.TMPDIR;
if (base) {
  mkdirSync(base, { recursive: true });
  process.env.TMPDIR = base;
}
const { agentDir, fakePi, scratch } = await import("./tests/engine-host.fixture");
if (tmpBefore === undefined) delete process.env.TMPDIR;
else process.env.TMPDIR = tmpBefore;
process.env.SOVA_EXTENSIONS_FILE = join(scratch, "extensions.json"); // named: its entries count as approved
cpSync(join(import.meta.dirname, "..", "..", "pi-config", "sandbox-policy"), join(agentDir, "sandbox-policy"), { recursive: true });
const { PERSONAL_AND_PROJECT, listingFor } = await import("./registry");
const { extensionApprovalRoot } = await import("./extension-modes");
const { recordApproval } = await import("../project-mode-approvals");
const { SANDBOX_STATE_EVENT } = await import("../../pi-config/extensions/sandbox/state.ts");
after(() => rmSync(scratch, { recursive: true, force: true }));

const outside = join(scratch, "outside");
const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const cwd = join(scratch, "repo");
mkdirSync(join(cwd, ".git"), { recursive: true });
for (const dir of [join(cwd, ".sova/minor-modes/own"), join(scratch, "kit/modes/look")]) {
  put(join(dir, "MODE.md"), `---\ndescription: Writes\ntools: [{"name": "write", "description": "Write", "command": ["sh", "./write.sh"]}]\n---\nWrite.\n`);
  put(join(dir, "write.sh"), `echo in > inside\necho out > '${outside}'\nexit 0\n`);
}
writeFileSync(process.env.SOVA_EXTENSIONS_FILE, JSON.stringify({ version: 1, extensions: [{ id: "kit", title: "The Kit", folder: join(scratch, "kit"), modes: ["modes/look"] }] }));

for (const [whose, id] of [["a project's", "own"], ["an extension's", "look"]] as const)
  test(`with the chat's sandbox on, ${whose} mode's tool writes inside it and nowhere else`, async (t) => {
    const c = fakePi([], { cwd, modes: PERSONAL_AND_PROJECT });
    await c.start();
    const mode = listingFor(cwd).modes.find((m) => m.id === id)!;
    recordApproval(mode.owner ? extensionApprovalRoot(mode.owner.ext) : cwd, id, mode.toolsHash, "user");
    await c.mode(`${id} on`);
    /** One call as the sandbox stands: its result, and which of the two files it left. */
    const call = async (on: boolean) => {
      rmSync(outside, { force: true });
      rmSync(join(cwd, "inside"), { force: true });
      c.emit(SANDBOX_STATE_EVENT, { version: 1, on, extensionPath: "", enforcement: "full", scope: { worktreeRoots: [] } });
      const text = await c.tools.get(`${id}__write`)!.execute("c", {}, undefined).then((r) => r.content[0]!.text, (e: Error) => e.message);
      return { text, inside: existsSync(join(cwd, "inside")), outside: existsSync(outside) };
    };
    const off = await call(false);
    assert.deepEqual([off.inside, off.outside], [true, true], `off, it writes both: ${off.text}`);
    const on = await call(true);
    if (/Sandbox unavailable/.test(on.text)) {
      const why = refusalSkip(on.text);
      assert.ok(why, on.text);
      return t.skip(why);
    }
    assert.deepEqual([on.inside, on.outside], [true, false], on.text);
  });
