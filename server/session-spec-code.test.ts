// The reviewed code as the Spec tab reads it: what the review was saved with, for the same files, each looked at once a reading,
// and never from a hash kept of a file that moved since.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { scratchRoot } from "./test-scratch";
import { filesHashed, ReviewedCode } from "./session-spec-code";

const tmp = realpathSync(scratchRoot("reviewed-code-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
function project(files: Record<string, string>) {
  const root = join(tmp, `p${++n}`);
  const put = (rel: string, body: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
  mkdirSync(root);
  for (const [rel, body] of Object.entries(files)) put(rel, body);
  return { root, put, at: (rel: string) => join(root, rel) };
}
const settled = () => new Promise(resolve => setTimeout(resolve, 2100));
/** What a review is saved with, said plainly: each file once, in order, with its mode and its content's hash, or null for one
 * that isn't there. Throws for a list of none or too many, and for anything but a readable file inside the root. */
function plain(root: string, files: string[]): string {
  const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
  assert.ok(files.length && files.length <= 512);
  return sha([...new Set(files)].sort().map((file) => {
    const parts = file.split("/");
    assert.ok(!/[\\\0]/.test(file) && parts.every((p) => p && ![".", "..", ".git"].includes(p)));
    for (let i = 1; i <= parts.length; i++) { const s = lstatSync(join(root, ...parts.slice(0, i)), { throwIfNoEntry: false }); if (!s) return JSON.stringify([file, null]); assert.ok(!s.isSymbolicLink()); }
    return JSON.stringify([file, lstatSync(join(root, file)).mode, sha(readFileSync(join(root, file)))]);
  }).join(""));
}
const review = async (root: string, files: string[]) => ({ root, files, digest: plain(root, files) });
/** What the tab says now, which must be what hashing everything again says. */
async function standing(of: Awaited<ReturnType<typeof review>>) {
  const said = await new ReviewedCode().standing(of);
  const now = () => { try { return plain(of.root, of.files) === of.digest ? "current" : "code"; } catch { return "unreadable"; } };
  assert.equal(said, now(), "as hashing it all again says");
  return said;
}

test("the digest is the one a review is saved with, and every refusal is the same", async () => {
  const p = project({ "a.ts": "a", "src/b.ts": "b", "src/deep/c.ts": "", "big.bin": "" });
  truncateSync(p.at("big.bin"), 3 * 1024 * 1024 + 7);
  symlinkSync("a.ts", p.at("link.ts"));
  symlinkSync("src", p.at("linked"));
  chmodSync(p.at("src/b.ts"), 0o755);
  mkdirSync(p.at("locked"));
  p.put("locked/x.ts", "x");
  p.put("unreadable.ts", "x");
  chmodSync(p.at("locked"), 0);
  chmodSync(p.at("unreadable.ts"), 0);
  truncateSync(p.at("a.ts"), 1);
  const lists: string[][] = [["a.ts"], ["src/b.ts", "a.ts", "a.ts"], ["big.bin", "src/deep/c.ts"], ["gone.ts"], ["gone/deeper.ts", "a.ts"], ["a.ts/x"], ["src"], ["link.ts"], ["linked/b.ts"],
    ["locked/x.ts"], ["unreadable.ts"], [], ["/a.ts"], ["../x"], ["src//b.ts"], ["./a.ts"], [".git/config"], ["src\\b.ts"], ["a\0"], Array.from({ length: 513 }, (_, i) => `f${i}`), Array.from({ length: 512 }, (_, i) => `f${i}`)];
  const answer = (f: () => Promise<string>) => f().catch(() => "refused");
  const one = new ReviewedCode();
  const answers = [];
  for (const files of lists) {
    const want = await answer(async () => plain(p.root, files));
    assert.equal(await answer(() => one.digest(p.root, files)), want, JSON.stringify(files).slice(0, 80));
    assert.equal(await answer(() => new ReviewedCode().digest(p.root, files)), want);
    answers.push(want);
  }
  chmodSync(p.at("locked"), 0o700);
  assert.equal(answers.filter(a => a === "refused").length, 15);
  symlinkSync(p.root, join(tmp, "way-in"));
  for (const file of ["a.ts", "gone.ts"]) await assert.rejects(new ReviewedCode().digest(join(tmp, "way-in"), [file]), "a root that is itself a link");
});

test("one file's own hash is its content's alone: null when it isn't there, refused as in a digest, kept with it, and of any number of files", async () => {
  const p = project({ "a.ts": "a", "src/b.ts": "b" }), sha = (body: string) => createHash("sha256").update(body).digest("hex");
  symlinkSync("a.ts", p.at("link.ts"));
  p.put("unreadable.ts", "x");
  chmodSync(p.at("unreadable.ts"), 0);
  const one = new ReviewedCode();
  assert.deepEqual([await one.file(p.root, "a.ts"), await one.file(p.root, "src/b.ts"), await one.file(p.root, "gone/x.ts")], [sha("a"), sha("b"), null]);
  for (const file of ["link.ts", "unreadable.ts", "src", "../x", "/a.ts", "", ".git/config", "a.ts/x"]) await assert.rejects(one.file(p.root, file), /not safe|EACCES|ENOTDIR/, file);
  await settled();
  chmodSync(p.at("a.ts"), 0o755);
  assert.equal(await new ReviewedCode().file(p.root, "a.ts"), sha("a"), "its mode says nothing");
  await settled();
  await new ReviewedCode().file(p.root, "a.ts");
  const before = filesHashed(), again = new ReviewedCode();
  await again.file(p.root, "a.ts");
  await again.digest(p.root, ["a.ts"]);
  assert.equal(filesHashed(), before);
  assert.equal((await Promise.all(Array.from({ length: 600 }, (_, i) => again.file(p.root, `f${i}.ts`)))).filter(h => h !== null).length, 0);
});

test("files past 128 MB in one review are refused, whatever other reviews of the reading hold", async () => {
  const p = project({});
  for (const name of ["a.bin", "b.bin"]) { p.put(name, ""); truncateSync(p.at(name), 65 * 1024 * 1024); }
  const one = new ReviewedCode(), alone = await review(p.root, ["a.bin"]), other = await review(p.root, ["b.bin"]);
  for (let look = 0; look < 2; look++) {
    assert.deepEqual([await one.standing(alone), await one.standing(other)], ["current", "current"]);
    assert.equal(await one.standing({ root: p.root, files: ["a.bin", "b.bin"], digest: "x" }), "unreadable");
  }
  await assert.rejects(new ReviewedCode().digest(p.root, ["a.bin", "b.bin"]));
});

test("a file many promises name is hashed once a reading, and not again until it moves", async () => {
  const p = project({ "shared.ts": "shared", "a.ts": "a", "b.ts": "b" });
  const reviews = await Promise.all([["shared.ts", "a.ts"], ["shared.ts", "b.ts"], ["shared.ts"]].map(files => review(p.root, files)));
  const read = async () => { const before = filesHashed(), code = new ReviewedCode(); for (const r of reviews) assert.equal(await code.standing(r), "current"); return filesHashed() - before; };
  assert.equal(await read(), 3);
  assert.equal(await read(), 3, "one changed in the last moments isn't kept");
  await settled();
  assert.deepEqual([await read(), await read()], [3, 0]);
  p.put("a.ts", "A");
  assert.equal(await new ReviewedCode().standing(reviews[0]!), "code");
});

test("Checked never rests on a hash kept of another content: same size, same times, a rename, a link, a mode, gone", async () => {
  const changes: [string, (p: ReturnType<typeof project>) => void, string][] = [
    ["an edit that keeps size and time", p => { p.put("src/a.ts", "two"); utimesSync(p.at("src/a.ts"), 1000, 1000); }, "code"],
    ["another file renamed over it, same size and time", p => { p.put("src/new", "two"); utimesSync(p.at("src/new"), 1000, 1000); renameSync(p.at("src/new"), p.at("src/a.ts")); }, "code"],
    ["an older file renamed over it", p => renameSync(p.at("src/old.ts"), p.at("src/a.ts")), "code"],
    ["its folder replaced by another", p => { renameSync(p.at("src"), p.at("was")); renameSync(p.at("other"), p.at("src")); }, "code"],
    ["a link in its place, to the same content", p => { renameSync(p.at("src/a.ts"), p.at("src/b.ts")); symlinkSync("b.ts", p.at("src/a.ts")); }, "unreadable"],
    ["a link in its folder's place", p => { renameSync(p.at("src"), p.at("was")); symlinkSync("was", p.at("src")); }, "unreadable"],
    ["written through another name", p => { linkSync(p.at("src/a.ts"), p.at("twin.ts")); writeFileSync(p.at("twin.ts"), "two"); utimesSync(p.at("twin.ts"), 1000, 1000); }, "code"],
    ["its mode", p => chmodSync(p.at("src/a.ts"), 0o755), "code"],
    ["no longer readable", p => chmodSync(p.at("src/a.ts"), 0), "unreadable"],
    ["a folder in its place", p => { rmSync(p.at("src/a.ts")); mkdirSync(p.at("src/a.ts")); }, "unreadable"],
    ["deleted", p => rmSync(p.at("src/a.ts")), "code"],
    ["touched alone", p => utimesSync(p.at("src/a.ts"), 5, 5), "current"],
  ];
  const all = await Promise.all(changes.map(async ([name, act, want]) => {
    const p = project({ "src/a.ts": "one", "src/old.ts": "two", "other/a.ts": "two" });
    for (const rel of ["src/a.ts", "src/old.ts", "other/a.ts"]) utimesSync(p.at(rel), 1000, 1000);
    return { name, act, want, p, of: await review(p.root, ["src/a.ts"]) };
  }));
  await settled();
  for (const { of } of all) await standing(of);
  const before = filesHashed();
  for (const { of } of all) assert.equal(await new ReviewedCode().standing(of), "current");
  assert.equal(filesHashed(), before, "each hash is kept before its file moves");
  for (const { name, act, want, p, of } of all) {
    const { size } = statSync(p.at("src/a.ts"));
    assert.equal(size, 3);
    act(p);
    assert.equal(await standing(of), want, name);
    assert.equal(await standing(of), want, `${name}, looked at again`);
  }
});
