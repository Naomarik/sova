// Settings → Extensions' "Let {name} link computers without asking" (`extension-link-trust` store,
// <state root>/extension-link-trust.json), one read point (rule R3, the template of read-point-align.test.ts): the
// trusts in force come from server/extension-link-trust.ts linkTrustInForce, and readLinkTrustFile (the file's shape)
// and linkTrusted (one extension's standing against what is approved now, the row's read) answer through it.
// Generated over two trusts for the manifest's one extension: one whose approval is what this list's approval key
// gives now (linkTrusted true), one whose approval is another string of the same length (false), with another
// extension's trust kept beside them; save A, read; save B, read; rewrite the file by hand, in place, keeping its
// time, size and inode, read. A cached answer fails at the second save or the hand edit. Then the owner's own switch
// and forgetting write through the same read, and what is stored and why: no file, unreadable text and another shape
// trust none; an empty record is stored; a file given as the argument. Then a scan over every form of import: only
// the owner opens the file, only the row's routes and the switch's writer take more from the owner, and only a place
// the declaration names or a show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { entryHash } from "../extension-gate";
import { forgetLinkTrust, linkTrustFile, linkTrustInForce, linkTrusted, readLinkTrustFile, setLinkTrust, type LinkTrustInForce } from "../extension-link-trust";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "extension-link-trust");
const ID = "extensions.link-trust";
const EXT_ID = "read-point-ext";
const EXT = { id: EXT_ID, title: "Read Point Ext", dist: "/x/read-point-ext/dist" };
// The manifest's one extension, on (no trust file yet, so its list counts as approved as it reads).
delete process.env.SOVA_EXTENSIONS_FILE;
writeFileSync(join(scratchAgentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [EXT] }));
/** What this list makes a trust's approval come to now (server/extension-link-trust.ts approvalKey). */
const KEY = `list:${entryHash(EXT)}:`;
const AT = "2026-12-01T00:00:00.000Z";
const OTHER_TRUST = { approval: "other", at: AT };
/** A trust whose approval matches now, and one whose approval is another string of the same length: equal-sized files. */
const TRUST_A = { "other-ext": OTHER_TRUST, [EXT_ID]: { approval: KEY, at: AT } };
const TRUST_B = { "other-ext": OTHER_TRUST, [EXT_ID]: { approval: "0".repeat(KEY.length), at: AT } };
const VALUES = [TRUST_A, TRUST_B];

/** The file as the owner writes it: version 1, indented, a newline. */
function saveTrust(trusted: Record<string, unknown>): void {
  writeFileSync(linkTrustFile(), `${JSON.stringify({ version: 1, trusted }, null, 2)}\n`, { mode: 0o600 });
}

/** Each way the trust is read: the read point, the file's shape, and the row's boolean for its extension and another. */
function reads() {
  const p = linkTrustInForce()[ID];
  return {
    linkTrustInForce: { value: p.value, why: p.why, stored: p.stored },
    "readLinkTrustFile (the file's shape)": readLinkTrustFile(),
    "linkTrusted (the row's read)": linkTrusted(EXT_ID),
    "another extension's": linkTrusted("other-ext"),
  };
}
const expectReads = (trusted: Record<string, unknown>, holds: boolean) => ({
  linkTrustInForce: { value: trusted, why: "stored", stored: trusted },
  "readLinkTrustFile (the file's shape)": { version: 1, trusted },
  "linkTrusted (the row's read)": holds,
  "another extension's": false,
});

describe("link trust's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the trust", () => {
    assert.equal((STORES["extension-link-trust"] as Store).owner, "server/extension-link-trust.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.ownerParse, "only its owner reads the trusts");
  });

  for (const [a, b] of pairs([0, 1]))
    test(`save trust ${a === 0 ? "whose approval matches" : "whose approval is another"}, save trust ${b === 0 ? "whose approval matches" : "whose approval is another"}, edit by hand back`, () => {
      saveTrust(VALUES[a]!);
      assert.deepEqual(reads(), expectReads(VALUES[a]!, a === 0), "after the first save");
      saveTrust(VALUES[b]!);
      const edited = handEdit(linkTrustFile(), (doc) => ({ ...doc, trusted: VALUES[a] }), reads);
      assert.deepEqual(edited.before, expectReads(VALUES[b]!, b === 0), "after the second save");
      assert.deepEqual(edited.after, expectReads(VALUES[a]!, a === 0), "after the hand edit");
    });

  test("the owner's own switch writes through the read point, and forgetting takes it back", () => {
    rmSync(linkTrustFile(), { force: true });
    setLinkTrust(EXT_ID, true);
    const p = linkTrustInForce()[ID];
    assert.equal(p.why, "stored");
    assert.equal((p.value[EXT_ID] as { approval: string }).approval, KEY);
    assert.equal(linkTrusted(EXT_ID), true);
    assert.equal(readLinkTrustFile().trusted[EXT_ID]?.approval, KEY);
    forgetLinkTrust(EXT_ID);
    assert.deepEqual(linkTrustInForce()[ID], { value: {}, why: "stored", stored: {} });
    assert.equal(linkTrusted(EXT_ID), false);
    assert.deepEqual(readLinkTrustFile(), { version: 1, trusted: {} });
  });
});

describe("link trust's read point says what is stored and why", () => {
  test("no file, unreadable text and another shape trust none; an empty record is stored", () => {
    rmSync(linkTrustFile(), { force: true });
    assert.deepEqual(linkTrustInForce()[ID], { value: {}, why: "default", stored: undefined });
    assert.deepEqual(readLinkTrustFile(), { version: 1, trusted: {} });
    assert.equal(linkTrusted(EXT_ID), false);
    writeFileSync(linkTrustFile(), "not json");
    assert.deepEqual(linkTrustInForce()[ID], { value: {}, why: "default", stored: undefined });
    for (const doc of [{ version: 2, trusted: TRUST_A }, { version: 1, trusted: [] }, { version: 1, trusted: null }, { version: 1, trusted: "x" }, { version: 1 }, null, []]) {
      writeFileSync(linkTrustFile(), JSON.stringify(doc));
      assert.deepEqual(linkTrustInForce()[ID], { value: {}, why: "default", stored: undefined }, JSON.stringify(doc));
      assert.equal(linkTrusted(EXT_ID), false, JSON.stringify(doc));
    }
    writeFileSync(linkTrustFile(), JSON.stringify({ version: 1, trusted: {} }));
    assert.deepEqual(linkTrustInForce()[ID], { value: {}, why: "stored", stored: {} });
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "extension-link-trust-other.json");
    writeFileSync(other, JSON.stringify({ version: 1, trusted: TRUST_B }));
    const p = linkTrustInForce(other)[ID];
    assert.deepEqual({ value: p.value, why: p.why, stored: p.stored }, { value: TRUST_B, why: "stored", stored: TRUST_B });
    writeFileSync(other, JSON.stringify({ version: 1, trusted: TRUST_A }));
    assert.deepEqual(linkTrustInForce(other)[ID].value, TRUST_A);
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/extension-link-trust.ts";
const OWNER_MODULE = "server/extension-link-trust";
/** The read point and the readers built on it. */
const READ_POINT = ["linkTrustInForce", "readLinkTrustFile", "linkTrusted"];
/** What any module may take from the owner beside the read point: the refusal class and the answer's type. */
const ANY = ["LinkTrustRefusal", "LinkTrustInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/extension-routes.ts": { names: ["setLinkTrust"], why: "the row's own POST link-trust switch" },
  "server/extension-loader.ts": { names: ["forgetLinkTrust"], why: "approving again, choosing another folder and Remove turn the trust off" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
type Id = keyof LinkTrustInForce;
/** Callers that only show or save the trust, the setting they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/extension-routes.ts": { shows: [ID], why: "the row shows whether the extension is trusted (linkTrust) and its POST sets it" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("link trust has one read point", () => {
  test("only the owner reaches the owner's readers or opens the file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read link trust through server/extension-link-trust.ts linkTrustInForce or a reader built on it");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?extension-link-trust\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens extension-link-trust.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place the declaration names, the row's routes, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows link trust is one of its places: add it to the follower's by");
    for (const m of ["server/extension-routes.ts", "server/mesh/index.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
    // The mesh's own settings stay on its read point (meshInForce, Team Projects and sharing's): this module reads only
    // the extension list's approval (listedExtension, server/extensions.ts) and the approvals' gate.
    assert.ok(named.has("server/mesh/index.ts"), "the mesh's proposals are the declaration's place");
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !shows?.includes(id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads link trust is one of its places");
  });
});
