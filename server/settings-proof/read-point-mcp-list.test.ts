// This computer's MCP server list (`mcp-list` store, <agent dir>/mcp.json), one read point (rule R3, the template of
// read-point-mcp-auth.test.ts): the list's value in force comes from server/mcp/config.ts mcpListInForce, read afresh
// at every call, and the owner's reader (readComputerList), a server's entry at its start (resolve.currentEntry) and
// every consumer answer through it. Generated over sample entries, all valid: save A through the owner's writer
// (putComputerEntry), read; save B, read; rewrite the file by hand, in place, keeping its time, size and inode, read;
// then replace and remove through the owner's writer. A list cached anywhere on the path fails at the second save or
// the hand edit. Then what is stored and why: no file, unreadable text and other shapes hold none (the default, []);
// an empty mcpServers object is stored as []; entries are normalized as written, an unusable one keeping its problems;
// a second file as the argument. Then the scans over every form of import: only the owner reaches readMcpFile or
// opens mcp.json, and only a place the declaration names, or the screen's GET, calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { computerListPath, entryJson, mcpListInForce, normalizeEntry, readComputerList, removeComputerEntry, putComputerEntry, type McpEntry, type McpListInForce } from "../mcp/config";
import { currentEntry } from "../mcp/resolve";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "mcp-list");
const ID = "mcp-servers.servers";
const COMPUTER = { kind: "computer" } as const;
const ALPHA = normalizeEntry("alpha", { command: "node", args: ["alpha.js"], env: { A: "1" } }, "computer");
const BETA = normalizeEntry("beta", { url: "https://beta.example/mcp", headers: { H: "v" } }, "computer");
const GAMMA = normalizeEntry("gamma", { command: "gamma", args: ["--x"], cwd: "sub" }, "computer");
const SAMPLES = [ALPHA, BETA, GAMMA];
const file = () => computerListPath();

/** Each way the list is read: the read point, the owner's list reader, and a server's entry at its start. */
function reads() {
  const p = mcpListInForce()[ID];
  return {
    mcpListInForce: { value: p.value, why: p.why, stored: p.stored },
    "readComputerList (the owner's list reader)": readComputerList().entries,
    "resolve.currentEntry (a server's entry)": currentEntry(COMPUTER, ALPHA.name) ?? null,
  };
}
const all = (entries: McpEntry[]) => ({
  mcpListInForce: { value: entries, why: "stored", stored: entries },
  "readComputerList (the owner's list reader)": entries,
  "resolve.currentEntry (a server's entry)": entries.find((e) => e.name === ALPHA.name) ?? null,
});

describe("the computer MCP server list's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the list", () => {
    assert.equal((STORES["mcp-list"] as Store).owner, "server/mcp/config.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.ownerParse, "only its owner reads the list");
  });

  for (const [a, b] of pairs([0, 1, 2]))
    test(`save server ${SAMPLES[a]!.name}, save server ${SAMPLES[b]!.name}, edit by hand back to ${SAMPLES[a]!.name}`, () => {
      rmSync(file(), { force: true });
      putComputerEntry(SAMPLES[a]!);
      assert.deepEqual(reads(), all([SAMPLES[a]!]), "after the first save");
      putComputerEntry(SAMPLES[b]!);
      assert.deepEqual(reads(), all([SAMPLES[a]!, SAMPLES[b]!]), "after the second save");
      const edited = handEdit(file(), (doc) => ({ ...doc, mcpServers: { [SAMPLES[a]!.name]: entryJson(SAMPLES[a]!) } }), reads);
      assert.deepEqual(edited.before, all([SAMPLES[a]!, SAMPLES[b]!]), "before the hand edit");
      assert.deepEqual(edited.after, all([SAMPLES[a]!]), "after the hand edit");
    });

  test("put and remove write through the owner's writer: a name replaced, another removed, an emptied list stored as []", () => {
    rmSync(file(), { force: true });
    putComputerEntry(ALPHA);
    putComputerEntry(BETA);
    const alpha2 = normalizeEntry("alpha", { command: "node", args: ["alpha2.js"] }, "computer");
    putComputerEntry(alpha2);
    assert.deepEqual(reads(), all([alpha2, BETA]), "a saved name replaces its entry");
    removeComputerEntry("beta");
    assert.deepEqual(reads(), all([alpha2]));
    removeComputerEntry("alpha");
    assert.deepEqual(reads(), all([]), "an emptied list is stored as []");
    assert.deepEqual(mcpListInForce()[ID], { value: [], why: "stored", stored: [] });
  });
});

describe("the computer MCP server list's read point says what is stored and why", () => {
  test("no file, unreadable text and other shapes hold none; an empty mcpServers object is stored as []; entries normalize", () => {
    const defaults = { value: [], why: "default", stored: undefined };
    rmSync(file(), { force: true });
    assert.deepEqual(mcpListInForce()[ID], defaults);
    assert.deepEqual(readComputerList(), { file: "missing", entries: [] });
    for (const text of ["not json", "{", "null", "[]", '"text"', "3", "{}", JSON.stringify({ mcpServers: [] }), JSON.stringify({ mcpServers: "x" })]) {
      writeFileSync(file(), text);
      assert.deepEqual(mcpListInForce()[ID], defaults, text);
      assert.equal(readComputerList().file, "broken", text);
    }
    writeFileSync(file(), JSON.stringify({ mcpServers: {} }));
    assert.deepEqual(mcpListInForce()[ID], { value: [], why: "stored", stored: [] });
    assert.deepEqual(readComputerList(), { file: "ok", entries: [] });
    writeFileSync(file(), JSON.stringify({ version: 3, mcpServers: { bad: { type: "nope" }, alpha: { command: "node", args: ["a.js"] } } }));
    const entries = mcpListInForce()[ID].value as McpEntry[];
    assert.deepEqual(entries, [normalizeEntry("bad", { type: "nope" }, "computer"), normalizeEntry("alpha", { command: "node", args: ["a.js"] }, "computer")]);
    assert.deepEqual(readComputerList().entries, entries);
    assert.ok(entries[0]!.problems?.includes("no command or url"), "an unusable entry keeps its problems");
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    rmSync(file(), { force: true });
    putComputerEntry(ALPHA);
    const custom = join(scratchAgentDir, "other-mcp.json");
    writeFileSync(custom, JSON.stringify({ mcpServers: { zeta: { url: "https://z.example/mcp" } } }, null, 2));
    assert.deepEqual(mcpListInForce(custom)[ID].value, [normalizeEntry("zeta", { url: "https://z.example/mcp" }, "computer")]);
    assert.deepEqual(mcpListInForce()[ID].value, [ALPHA], "another file's list is its own");
    const edited = handEdit(custom, (doc) => ({ ...doc, mcpServers: { zeta: { url: "https://z.example/mcp2" } } }), () => mcpListInForce(custom)[ID].value);
    assert.deepEqual(edited.before, [normalizeEntry("zeta", { url: "https://z.example/mcp" }, "computer")]);
    assert.deepEqual(edited.after, [normalizeEntry("zeta", { url: "https://z.example/mcp2" }, "computer")]);

  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/mcp/config.ts";
const OWNER_MODULE = "server/mcp/config";
/** The read point and the owner's list reader (the raw McpFile shape the bindings test and the row keep). */
const READ_POINT = ["mcpListInForce", "readComputerList"];
/** What any module may take from the owner beside the read point: types, pure entry helpers, the project list's reader and paths. */
const ANY = ["McpListInForce", "McpEntry", "McpFile", "entryJson", "normalizeEntry", "reservedName", "computerListPath", "projectListPath", "readProjectList"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/mcp/routes.ts": { names: ["putComputerEntry", "removeComputerEntry"], why: "the row's Add, Save and Remove write the computer's list" },
};
/** Product modules that name mcp.json outside the owner, and why none of them opens this list. */
const NAMES_FILE: Record<string, string> = {
  "pi-config/extensions/claude-code/transport.ts": "the Claude Code extension's own throwaway mcp.json under its temp dir; never the agent dir's list",
};
type Id = keyof McpListInForce;
/** Callers that only show the list's rows, the setting they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/mcp/view.ts": { shows: "all", why: "GET /api/mcp/servers and a project page's computer rows: the screen's list" },
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "mcp-list");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the list keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the computer MCP server list has one read point", () => {
  test("only the owner reaches the owner's readers or opens mcp.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read this computer's MCP server list through server/mcp/config.ts mcpListInForce");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?mcp\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text) && !f.path.startsWith("shared/settings/")).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner names mcp.json (the project list is .mcp.json, not this store)");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or the screen's GET", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows this computer's MCP server list is one of its places: add it to the follower's by");
    for (const m of ["server/mcp/chat.ts", "server/mcp/folder.ts", "server/mcp/list.ts", "server/mcp/resolve.ts", "server/mcp/routes.ts", "server/mcp/view.ts"])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !shows?.includes(id as Id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)) && !(declared.some((d) => isAction(d) && placesOf(d).some((p) => p.by?.includes(m)))))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads this computer's MCP server list is one of its places");
    assert.deepEqual(readsThrough('import { mcpListInForce } from "./config";\nconst all = mcpListInForce()["mcp-servers.servers"].value;', READERS, ["mcpListInForce"]), [ID]);
  });
});
