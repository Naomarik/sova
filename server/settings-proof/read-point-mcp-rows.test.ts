// Settings → MCP Servers' row switches (`mcp-rows` store, <state root>/mcp/<row key>.json: each server's New Chats and
// tools switched off), one read point (rule R3, the template of read-point-session-titles.test.ts): the two settings'
// values in force come from server/mcp/store.ts mcpRowInForce, read afresh at every call, and readRow (the row's read,
// through list.ts and rows.ts) answers through the same in-force answer. Generated per setting: save A through the
// owner's writer (changeRow), read; save B, read; rewrite the row file by hand, in place, keeping its time, size and
// inode, read; then forgetRow returns both settings to their defaults. A row cached anywhere on the path fails at the
// second save or the hand edit. Then what is stored and why: no file, unreadable text and non-objects hold the defaults;
// an unusable New Chats is on and unusable switched-off tools are none; an empty tool list is stored; each row and each
// owner keeps its own file. Then the scans over every form of import: only the owner reaches the read point or opens a
// row, and only a place a declaration names, the row's show, or the owner's writers call the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { changeRow, forgetRow, mcpRowInForce, readRow, type McpRowInForce } from "../mcp/store";
import type { McpOwner } from "../mcp/trust";
import { stateRoot } from "../state-root";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof McpRowInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "mcp-rows");
const COMPUTER: McpOwner = { kind: "computer" };
const NAME = "read-point-row";
const rowFile = (owner: McpOwner = COMPUTER, name = NAME): string => {
  const key = createHash("sha256").update(`${owner.kind === "computer" ? "computer" : owner.checkout}\0${name}`).digest("hex").slice(0, 32);
  return join(stateRoot(), "mcp", `${key}.json`);
};
mkdirSync(join(stateRoot(), "mcp"), { recursive: true });

/** Two values of each setting the declarations take. */
const VALUES: Record<Id, unknown[]> = {
  "mcp-servers.new-chats": [true, false],
  "mcp-servers.tools": [[], ["a"], ["a", "b"]],
};
const KEY: Record<Id, "newChats" | "offTools"> = {
  "mcp-servers.new-chats": "newChats",
  "mcp-servers.tools": "offTools",
};

/** Save one field through the owner's writer (changeRow). */
function save(id: Id, v: unknown): void {
  changeRow(COMPUTER, NAME, (r) => {
    if (id === "mcp-servers.new-chats") r.settings.newChats = v as boolean;
    else r.settings.offTools = v as string[];
  });
}

/** Each way the setting is read: the read point and the row's read (readRow). */
function reads(id: Id) {
  const p = mcpRowInForce(COMPUTER, NAME)[id];
  const row = readRow(COMPUTER, NAME);
  return {
    mcpRowInForce: { value: p.value, why: p.why, stored: p.stored },
    "readRow (the row's read)": row.settings[KEY[id]],
  };
}
const all = (v: unknown) => ({
  mcpRowInForce: { value: v, why: "stored", stored: v },
  "readRow (the row's read)": v,
});

describe("an MCP row's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in VALUES", () => {
    assert.equal((STORES["mcp-rows"] as Store).owner, "server/mcp/store.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(VALUES).sort(), "a new mcp-rows setting needs its field in mcpRowInForce and VALUES here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]!))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        rmSync(rowFile(), { force: true });
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        // The owner writes compact JSON; leave room so the hand edit (compact, padded) fits the same bytes.
        writeFileSync(rowFile(), `${readFileSync(rowFile(), "utf8")}${" ".repeat(64)}`);
        const edited = handEdit(
          rowFile(),
          (doc) => ({ ...doc, settings: { ...((doc.settings as Record<string, unknown>) ?? {}), [KEY[id]]: a } }),
          () => reads(id),
        );
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      });

  test("changeRow saves both switches together; forgetRow returns both to their defaults", () => {
    rmSync(rowFile(), { force: true });
    changeRow(COMPUTER, NAME, (r) => {
      r.settings.newChats = false;
      r.settings.offTools = ["a", "b"];
    });
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME), {
      "mcp-servers.new-chats": { value: false, why: "stored", stored: false },
      "mcp-servers.tools": { value: ["a", "b"], why: "stored", stored: ["a", "b"] },
    });
    assert.deepEqual(readRow(COMPUTER, NAME).settings, { newChats: false, offTools: ["a", "b"] });
    forgetRow(COMPUTER, NAME);
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME), {
      "mcp-servers.new-chats": { value: true, why: "default", stored: undefined },
      "mcp-servers.tools": { value: [], why: "default", stored: undefined },
    });
  });
});

describe("an MCP row's read point says what is stored and why", () => {
  test("no row, unreadable text and other shapes hold the defaults; a bad field is its default; an empty list is stored; rows are apart", () => {
    const defaults = {
      "mcp-servers.new-chats": { value: true, why: "default", stored: undefined },
      "mcp-servers.tools": { value: [], why: "default", stored: undefined },
    };
    rmSync(rowFile(), { force: true });
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME), defaults);
    assert.deepEqual(readRow(COMPUTER, NAME), { settings: { newChats: true, offTools: [] }, versions: [] });
    for (const text of ["not json", "{", "null", "[]", '"x"', "3"]) {
      writeFileSync(rowFile(), text);
      assert.deepEqual(mcpRowInForce(COMPUTER, NAME), defaults, text);
      assert.deepEqual(readRow(COMPUTER, NAME), { settings: { newChats: true, offTools: [] }, versions: [] }, text);
    }
    writeFileSync(rowFile(), JSON.stringify({ settings: "x", versions: "x", last: 7 }));
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME), defaults);
    assert.deepEqual(readRow(COMPUTER, NAME), { settings: { newChats: true, offTools: [] }, versions: [] }, "records and a last Check of the wrong shape are none");
    for (const v of ["no", 0, null, 1, []]) {
      writeFileSync(rowFile(), JSON.stringify({ settings: { newChats: v, offTools: ["a", 3] } }));
      assert.deepEqual(mcpRowInForce(COMPUTER, NAME), defaults, `New Chats ${JSON.stringify(v)} and tools with a number`);
      assert.deepEqual(readRow(COMPUTER, NAME).settings, { newChats: true, offTools: [] });
    }
    writeFileSync(rowFile(), JSON.stringify({ settings: { newChats: false, offTools: ["a", "b"], extra: 1 } }));
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME), {
      "mcp-servers.new-chats": { value: false, why: "stored", stored: false },
      "mcp-servers.tools": { value: ["a", "b"], why: "stored", stored: ["a", "b"] },
    });
    assert.deepEqual(readRow(COMPUTER, NAME).settings, { newChats: false, offTools: ["a", "b"], extra: 1 }, "other settings fields stay as written");
    writeFileSync(rowFile(), JSON.stringify({ settings: { newChats: true, offTools: [] } }));
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME)["mcp-servers.tools"], { value: [], why: "stored", stored: [] }, "an empty tool list is stored");
    const project: McpOwner = { kind: "project", projectId: "p", checkout: join(scratchAgentDir, "row-checkout") };
    writeFileSync(rowFile(project), JSON.stringify({ settings: { newChats: false, offTools: ["z"] } }));
    assert.deepEqual(mcpRowInForce(project, NAME)["mcp-servers.new-chats"], { value: false, why: "stored", stored: false });
    assert.equal(mcpRowInForce(project, "another")["mcp-servers.new-chats"].why, "default");
    writeFileSync(rowFile(), JSON.stringify({ settings: { newChats: false, offTools: ["a"] } }));
    assert.deepEqual(mcpRowInForce(COMPUTER, NAME)["mcp-servers.tools"].value, ["a"], "the computer row and the project row are separate files");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/mcp/store.ts";
const OWNER_MODULE = "server/mcp/store";
/** The read point and the owner's row reader (through list.ts and rows.ts). */
const READ_POINT = ["mcpRowInForce", "readRow"];
/** What any module may take from the owner beside the read point: types and pure helpers. */
const ANY = ["McpRowInForce", "RowFile", "McpRecordTool", "McpCheckRecord", "McpErrorLine", "recordOf"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/mcp/routes.ts": { names: ["changeRow", "forgetRow"], why: "the row's PATCH switches and Remove write and forget the row" },
  "server/mcp/check.ts": { names: ["saveCheck", "saveFailedCheck"], why: "a Check saves its record and failure on the row" },
  "server/harness/pi/mcp.ts": { names: ["addChatLine"], why: "a chat's failed copy adds its error line beside the row" },
  "server/mcp/rows.ts": { names: ["chatLines"], why: "the row shows the chat copies' error lines; the .chat.json file is not one of the row's settings" },
};
/** Callers that only show the row's switches, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/mcp/rows.ts": { shows: "all", why: "a server's row as Settings → MCP Servers and a project page show it: its New Chats and tools switches" },
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "mcp-rows");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point answers both row switches. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => ["mcp-servers.new-chats", "mcp-servers.tools"]]));

describe("an MCP row has one read point", () => {
  test("only the owner reaches the owner's readers", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read an MCP row's switches through server/mcp/store.ts mcpRowInForce or readRow");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
  });

  test("every caller of the read point is a place a declaration names, or the row's show", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an MCP row's switches is one of its places: add it to the follower's by");
    for (const m of ["server/mcp/list.ts", "server/mcp/rows.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !shows?.includes(id as Id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads an MCP row's switches is one of its places");
    assert.deepEqual(readsThrough('import { readRow } from "./store";\nconst r = readRow(o, n); const a = r.settings.newChats;', READERS, ["readRow"]), ["mcp-servers.new-chats", "mcp-servers.tools"]);
  });
});
