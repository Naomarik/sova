// A followed folder's watch comes back by itself (server/folder-follow.ts): real folders and real watches in a temp
// root; only the re-arm delay is shortened.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { followFolder, setFolderRearmForTest } from "./folder-follow";

const root = mkdtempSync(join(tmpdir(), "sova-folder-follow-"));
after(() => {
  setFolderRearmForTest(null);
  rmSync(root, { recursive: true, force: true });
});
setFolderRearmForTest(50);
let n = 0;

/** Until `ok()`, 2 s at most. */
async function until(ok: () => boolean): Promise<boolean> {
  for (const end = Date.now() + 2000; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 10));
  return ok();
}

for (const how of ["deleted", "renamed away"] as const)
  test(`a followed folder ${how} and made again is followed again: a write in the new one is heard`, async () => {
    const dir = join(root, `d${n++}`);
    mkdirSync(dir);
    const heard: (string | null)[] = [];
    const stop = followFolder(dir, (name) => heard.push(name));
    try {
      writeFileSync(join(dir, "before.json"), "{}");
      assert.ok(await until(() => heard.includes("before.json")), "followed at the start");
      if (how === "deleted") rmSync(dir, { recursive: true, force: true });
      else renameSync(dir, `${dir}-away`);
      await new Promise((r) => setTimeout(r, 30));
      mkdirSync(dir);
      assert.ok(await until(() => heard.at(-1) === null), "told once the new folder is watched: what changed meanwhile is looked at");
      writeFileSync(join(dir, "after.json"), "{}");
      assert.ok(await until(() => heard.includes("after.json")), "a write in the folder made again is heard");
    } finally {
      stop();
    }
  });

test("a folder made by its owner (make) and deleted is made again and followed", async () => {
  const dir = join(root, `d${n++}`);
  const heard: (string | null)[] = [];
  const stop = followFolder(dir, (name) => heard.push(name), { make: true });
  try {
    rmSync(dir, { recursive: true, force: true });
    assert.ok(await until(() => heard.at(-1) === null), "watched again");
    writeFileSync(join(dir, "after.json"), "{}");
    assert.ok(await until(() => heard.includes("after.json")), "a write in it is heard");
  } finally {
    stop();
  }
});
