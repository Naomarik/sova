// What the check for extension authors reads, with nothing run (§app.extensions/author-check): a good extension with
// nothing to fix, and one small bad one per finding, each named by its file and line and nothing else.
import { strict as assert } from "node:assert";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { base, DESCRIPTION, described, extension, folderOf, GOOD, MODE, type Files } from "./extension-check.test.helper";
import { cleanUp, copyExtension } from "./extension-check/copies.mjs";
import { LOOK, mayStart } from "./extension-check/places.mjs";
import { readDescribed, readFiles, readLast, type Finding } from "./extension-check/read.mjs";

function read(folder: string): Finding[] {
  const { described: d, findings } = readDescribed(folder);
  return [...findings, ...readFiles(folder, d?.entry).findings];
}
after(cleanUp);
const where = (f: Finding) => (f.line ? `${f.file}:${f.line}` : f.file);
const lineOf = (file: string, text: string, files: Files = GOOD) => `${file}:${files[file]!.split("\n").findIndex((l) => l.includes(text)) + 1}`;

test("a good extension has nothing to fix, an example path, a pressed link and Sova's own styles included", () => {
  assert.deepEqual(read(extension()), []);
});

test("what Sova would refuse or leave out is named at its key, in Sova's own words", () => {
  const cases: [Files, string, RegExp][] = [
    [described({ colour: 1 }), "colour", /has a key Sova doesn't know: colour/],
    [described({ page: "dist" }), "page", /page must be a folder inside this one/],
    [described({ needsContract: "1.99" }), "needsContract", /needs a newer Sova/],
    [described({ commands: [{ name: "Add Note", label: "Add" }] }), "Add Note", /leaves out the command "Add Note": its name must be/],
    [described({ screens: ["session-tab", "ceiling"] }), "screens", /leaves out 1 of its screens/],
    [described({ cards: [{ name: "ask" }] }), "cards", /leaves out .*card/],
  ];
  for (const [files, key, what] of cases) {
    const found = read(extension(files));
    assert.equal(found.length, 1, `${key}: ${JSON.stringify(found)}`);
    assert.match(found[0]!.what, what);
    assert.equal(where(found[0]!), lineOf("sova-extension.json", `"${key}"`, files));
  }
  // Each command left out is named, at its own line, with its own reason.
  const string = { type: "string" };
  const files = described({ commands: [
    { name: "fine", label: "Fine", params: { chat: string } },
    { name: "check", label: "Check", params: { session: string } },
    { name: "fine", label: "Again" },
    { name: "bare" },
    { name: "odd", label: "Odd", params: { when: { type: "date" } } },
  ] });
  const found = read(extension(files));
  assert.deepEqual(found.map(where), ["check", "commands", "bare", "odd"].map((n) => lineOf("sova-extension.json", `"${n}"`, files)));
  const why = [/the command "check": its parameter can't be named session: url, json, session, events and help are the command line's own/, /the command "fine": an earlier one has its name/, /the command "bare": its label must be/, /the command "odd": its parameter when needs a type/];
  why.forEach((w, i) => assert.match(found[i]!.what, w));
  const none = read(folderOf({ "server.mjs": "" }));
  assert.match(none[0]!.what, /no extension description/);
  const mode = read(extension({ "modes/note-keeper/MODE.md": "Keep notes." }));
  assert.deepEqual([mode.length, where(mode[0]!)], [1, lineOf("sova-extension.json", '"modes"')]);
});

test("a path into this computer is named with its line: the extension's own folder, and any home folder", () => {
  const own = extension();
  writeFileSync(join(own, "a.mjs"), `// one\nexport const a = "${own}/x";\nexport const b = "${own}-other/x";\n`);
  const named = read(own).filter((f) => /names this folder/.test(f.what));
  assert.deepEqual(named.map(where), ["a.mjs:2"], "and a longer name isn't this folder");
  const cases: [string, RegExp][] = [
    [`${homedir()}/notes`, /names a home folder/],
    ["/home/kim/notes/x.json", /names a home folder, \/home\/kim/],
    ["/Users/kim/notes", /names a home folder, \/Users\/kim/],
    ["C:\\\\Users\\\\kim\\\\notes", /names a home folder/],
    ["/home/kim", /names a home folder, \/home\/kim$/],
  ];
  for (const [path, what] of cases) {
    const found = read(extension({ "lib/a.mjs": `// one\nexport const a = "${path}";\n` }));
    assert.deepEqual([found.length, found[0] && where(found[0])], [1, "lib/a.mjs:2"], path);
    assert.match(found[0]!.what, what);
  }
  // Placeholders, and a page's own route that only looks like one.
  assert.deepEqual(read(extension({ "lib/a.mjs": 'const a = ["/home/demo/repo", "/home/you", "see /home/you."];\n', "page/route.js": 'location.hash = "/home/notes";\n' })), []);
});

test("a key a Sova older than needsContract refuses is named: reads and records too", () => {
  const plain = { modes: undefined, asks: undefined, screens: undefined };
  for (const [key, value, least] of [["reads", ["chats"], "1.21"], ["records", ["senders"], "1.22"]] as const) {
    const low = described({ ...plain, [key]: value, needsContract: "1.20" });
    const found = read(extension(low));
    assert.deepEqual(found.map(where), [lineOf("sova-extension.json", '"needsContract"', low)], key);
    assert.match(found[0]!.what, new RegExp(`${key}.*${least.replace(".", "\\.")}`));
    assert.deepEqual(read(extension(described({ ...plain, [key]: value, needsContract: least }))), []);
  }
});

test("what would reach your real files from a copy is told apart, wherever it lies", async () => {
  const away = extension();
  const cases: [string, (folder: string) => void][] = [
    ["a link out", (f) => symlinkSync(away, join(f, "data"))],
    ["a link out in what approval skips", (f) => (mkdirSync(join(f, "data")), symlinkSync(away, join(f, "data/kept")))],
    ["a link to nothing yet, outside", (f) => symlinkSync(join(away, "later.json"), join(f, "kept.json"))],
    ["a link by its full path", (f) => symlinkSync(join(f, "page"), join(f, "kept"))],
    ["its full path", (f) => writeFileSync(join(f, "at.json"), `"${f}/data"\n`)],
    ["its full path in data", (f) => (mkdirSync(join(f, "data")), writeFileSync(join(f, "data/at.json"), `"${f}/data"`))],
    ["your home folder", (f) => writeFileSync(join(f, "at.json"), `"${homedir()}/notes"\n`)],
  ];
  for (const [name, change] of cases) {
    const folder = extension();
    change(folder);
    const { copy, reasons } = await mayStart(folder);
    const { findings } = readFiles(folder);
    assert.deepEqual([copy, reasons.length], [null, 1], `${name}: ${JSON.stringify(reasons)}`);
    assert.equal(findings.length, 1, `${name}: ${JSON.stringify(findings)}`);
  }
  // Links that stay inside, as a package manager makes them.
  const fine = extension({ "node_modules/.store/a/index.js": "" });
  symlinkSync(".store/a", join(fine, "node_modules/a"));
  assert.deepEqual([(await mayStart(fine)).reasons, readFiles(fine).findings], [[], []]);
});

test("a real place is seen however it is written, and what only looks like one isn't", async () => {
  const real = folderOf({ "repo/my notes é/a.txt": "" });
  const at = join(real, "repo/my notes é");
  const wide = (s: string) => [...s].join("\0");
  const reasonsFor = async (text: string | Buffer) => {
    const folder = extension();
    mkdirSync(join(folder, "data"));
    writeFileSync(join(folder, "data/x"), text);
    return (await mayStart(folder)).reasons;
  };
  const seen: Record<string, string | Buffer> = {
    plain: at,
    "in it, a file that isn't there yet": `${at}/new.json`,
    "after a word, as a log and a database write it": `error\\n${at}`,
    "slashes twice": at.replaceAll("/", "//"),
    "a dot between": at.replaceAll("/", "/./"),
    "up and down again": at.replace("/repo/", "/none/../repo/"),
    "from the folder's own": `../../../../../../../../..${at}`,
    "an address": pathToFileURL(at).href,
    "all escaped": encodeURIComponent(at),
    "JSON with \\/": JSON.stringify(at).replaceAll("/", "\\/"),
    "JSON with \\u": at.replaceAll("/", "\\u002f").replace("é", "\\u00e9"),
    "a shell's": at.replaceAll(" ", "\\ "),
    "JSON in JSON in JSON, with \\/": JSON.stringify(JSON.stringify(JSON.stringify(at).replaceAll("/", "\\/"))),
    "an address, with \\/": pathToFileURL(at).href.replaceAll("/", "\\/"),
    "all escaped, twice": encodeURIComponent(encodeURIComponent(at)),
    "with the next value stored right after it": `\0\x01name${real}/repoactive\x02`,
    "two bytes a character": wide(`${real}/repo`),
    "over the end of a part that is read": Buffer.concat([Buffer.alloc(4 * 1024 * 1024 + 4096 - 20, "x\n"), Buffer.from(at)]),
    "at the end of a sentence": `It is in ${real}/repo.`,
  };
  // Named to its end, not only by a folder above it that is here too.
  const wrong: string[] = [];
  for (const [name, text] of Object.entries(seen)) {
    const reasons = await reasonsFor(text);
    if (reasons.length !== 1 || !reasons[0]!.includes(` names ${/next value|two bytes|sentence/.test(name) ? join(real, "repo") : at},`)) wrong.push(`${name}: ${reasons.join()}`);
  }
  assert.deepEqual(wrong, []);
  const fine = ["/home/kim/shop /Users/kim/x /home/runner/work", "location.hash = '/home'", '["/home/", "/mnt/", "/media/"]', "#!/usr/bin/env node\n/etc/hosts /dev/stdout /dev/null /proc/self/cwd", "/tmp /tmp/ /tmp/none-such-here/x.sock", "/opt/none/chrome", "https://example.com/usr/bin"];
  for (const text of fine) assert.deepEqual(await reasonsFor(text), [], text);
  assert.match((await reasonsFor(`one\ntwo ${at}`))[0]!, /^data\/x:2 names .*my notes é, which is on this computer$/);
  // Right under the top of the disk too, where this computer has something of yours there.
  for (const name of readdirSync("/")) assert.equal((await reasonsFor(`<at>/${name}</at>`)).length, (await reasonsFor(`"/${name}"`)).length, name);
});

test("a real place is seen in the name of a file, a folder or a link too", async () => {
  const real = folderOf({ "a.txt": "" });
  const name = encodeURIComponent(real);
  for (const make of [(at: string) => writeFileSync(at, "{}"), (at: string) => mkdirSync(at), (at: string) => symlinkSync("../server.mjs", at)]) {
    const folder = extension({ "data/a.json": "{}" });
    make(join(folder, "data", name));
    assert.deepEqual((await mayStart(folder)).reasons, [`data/${name} has a name that names ${real}, which is on this computer`]);
  }
  // Folders that only lie as a path does lead nowhere.
  assert.deepEqual((await mayStart(extension({ [`data${real}/a.txt`]: "" }))).reasons, []);
});

test("an ordinary node_modules lets the program start: starters that hold where they were installed, and the package manager's notes, name the copy or stay behind", async () => {
  const folder = extension();
  const here = `${folder}/node_modules/.pnpm/a@1/node_modules`;
  const above = `${base}/node_modules`;
  mkdirSync(above, { recursive: true });
  const shim = `#!/bin/sh\nbasedir=$(dirname "$0")\nif [ -z "$NODE_PATH" ]; then\n  export NODE_PATH="${here}:${above}"\nelse\n  export NODE_PATH="${here}:${above}:$NODE_PATH"\nfi\nexec node "$basedir/../a/cli.js" "$@"\n`;
  for (const [rel, text] of Object.entries({ ".bin/a": shim, ".modules.yaml": folder, ".cache/x.json": folder, "a/cli.js": "/home/runner/work/a" })) {
    mkdirSync(join(folder, "node_modules", rel, ".."), { recursive: true });
    writeFileSync(join(folder, "node_modules", rel), text);
  }
  chmodSync(join(folder, "node_modules/.bin/a"), 0o755);
  const { copy, reasons } = await mayStart(folder);
  assert.deepEqual(reasons, []);
  const to = copyExtension(copy!, "shims");
  assert.equal(readFileSync(join(to, "node_modules/.bin/a"), "utf8"), shim.replaceAll(folder, to).replaceAll(`:${above}`, ""));
  assert.deepEqual([".modules.yaml", ".cache"].filter((n) => existsSync(join(to, "node_modules", n))), []);
  writeFileSync(join(folder, "node_modules/.bin/b"), `#!/bin/sh\nexec node ${base}/tool.js\n`);
  assert.equal((await mayStart(folder)).reasons.length, 1, "one that starts something elsewhere");
});

test("nothing is copied that wasn't looked at: past a limit, unreadable, new or changed since", async () => {
  const folder = extension({ "data/a.json": "{}" });
  for (const [limit, says] of [[{ files: 3 }, /more than 3 files/], [{ bytes: 100 }, /more than the 0 MB/], [{ ms: -1 }, /takes more than/]] as const) {
    const { copy, reasons } = await mayStart(folder, { ...LOOK, ...limit });
    assert.equal(copy, null);
    assert.match(reasons.join(), says);
  }
  assert.deepEqual([readFiles(folder, undefined, -1).late, readFiles(folder).late], ["README.md", null], "and what there was no time to read is said");
  const { copy } = await mayStart(folder);
  writeFileSync(join(folder, "data/later.json"), "{}");
  assert.equal(existsSync(join(copyExtension(copy!, "later"), "data/later.json")), false);
  writeFileSync(join(folder, "data/a.json"), `"${base}"`);
  assert.throws(() => copyExtension(copy!, "changed"), /data\/a\.json changed while it was checked/);
  if (process.getuid?.() !== 0) {
    chmodSync(join(folder, "data/later.json"), 0);
    chmodSync(join(folder, "page"), 0);
    assert.deepEqual((await mayStart(folder)).reasons.map((r) => r.replace(/ \(.*/, "")).filter((r) => /can't be read/.test(r)), ["data/later.json can't be read", "page can't be read"]);
    chmodSync(join(folder, "page"), 0o755);
  }
});

test("a path in what only people read is noted, not judged; your real home there still keeps the program from starting", async () => {
  for (const file of ["README.md", "docs/setup.txt", "Dockerfile", "LICENSE"]) {
    const folder = extension({ [file]: "one\nCOPY . /home/node/app\n" });
    const { findings, notes } = readFiles(folder);
    assert.deepEqual(findings, [], file);
    assert.match(notes.join(), new RegExp(`${file}:2 names a home folder, /home/node`));
    assert.deepEqual((await mayStart(folder)).reasons, [], file);
  }
  const yours = extension({ "README.md": `${homedir()}/notes\n` });
  assert.deepEqual([readFiles(yours).findings, readFiles(yours).notes.length, (await mayStart(yours)).reasons.length], [[], 1, 1]);
  // A mode's text is its agent's to follow.
  const files = { "modes/note-keeper/MODE.md": `${MODE}Look in /home/kim/shop.\n` };
  assert.deepEqual(read(extension(files)).map((f) => f.file), ["modes/note-keeper/MODE.md"]);
});

test("what approval doesn't cover, or isn't text, is said not to be read", () => {
  const path = "/home/kim/x";
  const { findings, notRead } = readFiles(extension({ "data/a.txt": path, "node_modules/a/index.js": path, "run.log": path, "logo.bin": `\0${path}` }));
  assert.deepEqual(findings, []);
  assert.deepEqual(notRead, ["data/", "logo.bin", "node_modules/", "run.log"]);
});

test("a link that leads out of the folder, nowhere, or by the folder's full path is named", () => {
  const cases: [(folder: string) => string, RegExp][] = [
    [() => extension(), /a link out of what travels/],
    [() => "gone.mjs", /where there is nothing/],
    [(folder) => join(folder, "server.mjs"), /by this folder's full path/],
  ];
  for (const [to, what] of cases) {
    const folder = extension();
    symlinkSync(to(folder), join(folder, "linked"));
    const found = readFiles(folder).findings;
    assert.deepEqual(found.map((f) => f.file), ["linked"]);
    assert.match(found[0]!.what, what);
  }
  const fine = extension();
  symlinkSync("server.mjs", join(fine, "linked"));
  assert.deepEqual(readFiles(fine).findings, []);
  // One that brings a mode can't be approved with such a link: Sova's own refusal is said too.
  mkdirSync(join(fine, "lib"));
  symlinkSync(extension(), join(fine, "lib/out"));
  assert.ok(readDescribed(fine).findings.some((f) => /leads out of what approval checks/.test(f.what)));
});

test("what the page loads from outside is named, whatever loads it; the program's own calls aren't the page's", () => {
  const html = (tag: string): Files => ({ "page/index.html": `<!doctype html>\n${tag}\n` });
  const js = (line: string): Files => ({ "page/page.js": `// one\n${line}\n` });
  const cases: [Files, string][] = [
    [html('<script src="https://cdn.example.com/x.js"></script>'), "page/index.html:2"],
    [html('<link\n rel="stylesheet" href="//cdn.example.com/x.css">'), "page/index.html:3"],
    [html('<img alt="" src="https://cdn.example.com/x.png">'), "page/index.html:2"],
    [html("<style>@import 'https://cdn.example.com/x.css';</style>"), "page/index.html:2"],
    [js('import x from "https://cdn.example.com/x.js";'), "page/page.js:2"],
    [js('const x = await import("https://cdn.example.com/x.js");'), "page/page.js:2"],
    [js("await fetch(`https://api.example.com/x`);"), "page/page.js:2"],
    [js('new WebSocket("wss://api.example.com/x");'), "page/page.js:2"],
    [{ "page/a.css": 'a { background: url("https://cdn.example.com/x.png"); }' }, "page/a.css:1"],
  ];
  for (const [files, at] of cases) {
    const found = read(extension(files));
    assert.deepEqual(found.map(where), [at], JSON.stringify(files));
    assert.match(found[0]!.what, /^loads .*example\.com/);
  }
  assert.deepEqual(read(extension(html('<link rel="canonical" href="https://example.com/"><svg xmlns="http://www.w3.org/2000/svg"></svg>'))), []);
  assert.deepEqual(read(extension({ "lib/a.mjs": 'await fetch("https://api.example.com/x");\n' })), []);
  // A comment loads nothing.
  const quiet = [html('<!-- <script src="https://cdn.example.com/x.js"></script> -->'), js('// import x from "https://cdn.example.com/x.js";'), js('/* import x from\n "https://cdn.example.com/x.js"; */'), { "page/a.css": '/* url("https://cdn.example.com/x.png") */' }];
  for (const files of quiet) {
    const folder = extension(files);
    const { findings, notes } = readFiles(folder, readDescribed(folder).described!.entry);
    assert.deepEqual([findings, notes.filter((n) => /cdn/.test(n))], [[], []], JSON.stringify(files));
  }
});

test("any other outside address in the page's files is noted, not judged", () => {
  const notesOf = (files: Files) => {
    const folder = extension(files);
    const { findings, notes } = readFiles(folder, readDescribed(folder).described!.entry);
    assert.deepEqual(findings, [], JSON.stringify(files));
    return notes.join("\n");
  };
  assert.match(notesOf({ "page/page.js": 'const at = "https://cdn.example.com/x.js";\nawait import(at);\n' }), /https:\/\/cdn\.example\.com\/x\.js \(page\/page\.js:1\)/);
  assert.match(notesOf({ "page/index.html": '<script type="importmap">{"imports": {"x": "https://cdn.example.com/x.js"}}</script>' }), /cdn\.example\.com/);
  assert.match(notesOf({ "page/page.js": 'new Request("//cdn.example.com/x");\n' }), /\/\/cdn\.example\.com\/x/);
  assert.equal(notesOf({ "page/index.html": '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }), "");
});

test("a name the last release had and this one doesn't is named: the id, a command, card, drawing, mode and mode's tool", () => {
  const drawing = { drawings: [{ name: "map" }] };
  const last = extension(described(drawing));
  assert.deepEqual(readLast(extension(described(drawing)), last), []);
  assert.deepEqual(readLast(extension(described({ ...drawing, commands: [...DESCRIPTION.commands, { name: "more", label: "More" }] })), last), [], "a new name is no loss");
  const cases: [Files, RegExp][] = [
    [described({ ...drawing, id: "jotter" }), /the id was notes and is now jotter/],
    [described({ ...drawing, commands: [{ name: "append", label: "Add Note" }] }), /the command add is gone/],
    [described({ ...drawing, cards: [] }), /the card ask is gone/],
    [described({}), /the drawing map is gone/],
    [described({ ...drawing, modes: [] }), /the mode note-keeper is gone/],
    [{ ...described(drawing), "modes/note-keeper/MODE.md": MODE.replace('"name": "note"', '"name": "jot"') }, /the tool note of the mode note-keeper is gone/],
  ];
  for (const [files, what] of cases) {
    const found = readLast(extension(files), last);
    assert.equal(found.length, 1, String(what));
    assert.match(found[0]!.what, what);
  }
  assert.throws(() => readLast(extension(), folderOf({ "a.txt": "" })));
});
