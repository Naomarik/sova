// Which conflicts the regenerate step settles (§app.merge-queue/regenerate): only one wholly in the declared files.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { ProjectDef } from "../../shared/project-contract";
import { scratchRoot } from "../test-scratch";
import { regenerable, regenerableBetween } from "./regenerate";

const def = (paths: string[] | null) => ({ merge: paths ? { regenerate: { paths, run: ["x"], timeout: 120 } } : {} }) as Pick<ProjectDef, "merge">;

test("a conflict settles itself only when every conflicted file matches a declared glob (q5: never a mixed one)", () => {
  const paths = ["src/gen/**", "schema.json"];
  const cases: [string[] | null, string[], string[] | null][] = [
    [paths, ["src/gen/a.ts"], ["src/gen/a.ts"]],
    [paths, ["src/gen/a.ts", "src/gen/deep/b.ts", "schema.json"], ["src/gen/a.ts", "src/gen/deep/b.ts", "schema.json"]],
    // One hand-written file anywhere in the list, first or last: the usual way.
    [paths, ["src/app.ts", "src/gen/a.ts"], null],
    [paths, ["src/gen/a.ts", "src/app.ts"], null],
    [paths, ["src/genx/a.ts"], null],
    // No conflict, or no key: no step.
    [paths, [], null],
    [null, ["src/gen/a.ts"], null],
  ];
  for (const [p, files, want] of cases) assert.deepEqual(regenerable(def(p), files), want, `${JSON.stringify(p)} · ${files.join(",")}`);
  assert.equal(regenerable(null, ["src/gen/a.ts"]), null);
});

test("read before a run, in the repository: the merge's conflicted files, spec drafts left out", async () => {
  const root = join(scratchRoot("sova-regen-"), "repo");
  mkdirSync(root, { recursive: true });
  const g = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" }).trim();
  const put = (files: Record<string, string>) => {
    for (const [f, t] of Object.entries(files)) {
      mkdirSync(join(root, f, ".."), { recursive: true });
      writeFileSync(join(root, f), t);
    }
    g("add", "-A");
    g("commit", "-q", "-m", "c");
    return g("rev-parse", "HEAD");
  };
  g("init", "-q", "-b", "main");
  put({ "gen/a.txt": "0\n", "src/b.txt": "0\n", ".sova/spec/drafts/x/draft.json": "{}\n" });
  g("checkout", "-q", "-b", "side");
  const genOnly = put({ "gen/a.txt": "side\n", ".sova/spec/drafts/x/draft.json": "{\"side\":1}\n" });
  const mixed = put({ "src/b.txt": "side\n" });
  g("checkout", "-q", "main");
  const base = put({ "gen/a.txt": "main\n", "src/b.txt": "main\n", ".sova/spec/drafts/x/draft.json": "{\"main\":1}\n" });
  // The side branch's draft edit conflicts too: drafts are never the step's (or anyone's) conflict.
  assert.deepEqual(await regenerableBetween(root, def(["gen/**"]), base, genOnly), ["gen/a.txt"]);
  assert.equal(await regenerableBetween(root, def(["gen/**"]), base, mixed), null);
  assert.equal(await regenerableBetween(root, def(null), base, genOnly), null);
});
