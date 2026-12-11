import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { servedKey as plainKey } from "../../pi-config/extensions/worktrees/served.ts";
import { servedKey, servedKeyWork } from "./served-key";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-served-key-")));
after(() => rmSync(root, { recursive: true, force: true }));

test("servedKey: one synchronous run resolves a path once and answers as pi-config's; the next run sees a link move", async () => {
  const a = join(root, "a");
  const b = join(root, "b");
  mkdirSync(a);
  mkdirSync(b);
  const link = join(root, "project");
  symlinkSync(a, link);
  const before = servedKeyWork.resolved;
  for (let i = 0; i < 50; i++) assert.equal(servedKey(`${link}/`), plainKey(`${link}/`));
  assert.equal(servedKey(link), a);
  assert.equal(servedKeyWork.resolved - before, 2, "each path once in the run (with and without the slash)");
  await Promise.resolve();
  unlinkSync(link);
  symlinkSync(b, link);
  assert.equal(servedKey(link), b, "the next run resolves again");
  assert.equal(servedKey(join(root, "gone")), join(root, "gone"), "a missing path compares as given");
});
