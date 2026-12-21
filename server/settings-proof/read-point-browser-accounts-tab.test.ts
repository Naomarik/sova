// Settings → Accounts' browser tab preference (`browser-accounts-tab` store, localStorage sova.settings.accountsTab),
// one read point (rule R3): src/lib/provider-keys.ts accountsTabInForce, read afresh at every call; the screen's row
// reads it through settings-forms/accounts.ts storedTab. The store is this browser's storage, so this test backs a
// localStorage stand-in with a file and rewrites that file by hand through Process's handEdit (time set back, read,
// rewritten in place keeping size, mtime and inode, read again): an answer cached on the way fails the second write or
// the hand edit. Then what is stored, in force and why: nothing stored (the default, Claude), a stored part, an unknown
// stored part (refused: the default in force, nothing stored). Then a scan: the screen's row reads through the read
// point.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, settingsList, type Setting } from "../../shared/settings";
import { ACCOUNT_TAB_STORAGE, accountsTabInForce, initialAccountTab } from "../../src/lib/provider-keys";
import { handEdit, importersOf, productSources } from "./read-point.test.helper";

const dir = mkdtempSync(join(tmpdir(), "sova-accounts-tab-read-point-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const FILE = join(dir, "browser-accounts-tab.json");

/** A localStorage stand-in this browser store's reads go through, kept in FILE so a hand edit of it is seen. */
function storageOver(file: string): Storage {
  const read = (): Record<string, string | null> => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, string | null>;
    } catch {
      return {};
    }
  };
  const write = (doc: Record<string, string | null>): void => void writeFileSync(file, JSON.stringify(doc, null, 2).padEnd(200, " "));
  return {
    get length() {
      return Object.keys(read()).length;
    },
    clear: () => write({}),
    getItem: (k) => read()[k] ?? null,
    key: (i) => Object.keys(read())[i] ?? null,
    removeItem: (k) => {
      const d = read();
      delete d[k];
      write(d);
    },
    setItem: (k, v) => {
      const d = read();
      d[k] = String(v);
      write(d);
    },
  };
}
const g = globalThis as { localStorage?: Storage };
const real = g.localStorage;
after(() => {
  if (real === undefined) delete g.localStorage;
  else g.localStorage = real;
});
g.localStorage = storageOver(FILE);
writeFileSync(FILE, JSON.stringify({ [ACCOUNT_TAB_STORAGE]: null }, null, 2).padEnd(200, " "));

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "browser-accounts-tab");
const ID = "accounts.tab";
const value = () => accountsTabInForce()[ID].value;

describe("browser-accounts-tab read point", () => {
  test("it answers accounts.tab: the stored part, else Claude; an unknown stored part is the default with nothing stored", () => {
    assert.deepEqual(SETTINGS.map((s) => s.id), [ID]);
    writeFileSync(FILE, JSON.stringify({ [ACCOUNT_TAB_STORAGE]: null }, null, 2).padEnd(200, " "));
    assert.deepEqual(accountsTabInForce()[ID], { value: "claude", why: "default", stored: undefined }, "nothing stored: Claude");
    localStorage.setItem(ACCOUNT_TAB_STORAGE, "openai");
    assert.deepEqual(accountsTabInForce()[ID], { value: "openai", why: "stored", stored: "openai" }, "stored part in force");
    localStorage.setItem(ACCOUNT_TAB_STORAGE, "no-such-part");
    assert.deepEqual(accountsTabInForce()[ID], { value: "claude", why: "default", stored: undefined }, "refused stored value: Claude, nothing stored");
    for (const tab of ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"] as const) {
      assert.equal(initialAccountTab(null, tab), tab, `${tab}: the owner's own initial reading keeps it`);
    }
  });

  test("each read is fresh: write another part and read it; a hand edit keeps its size and time and is seen", () => {
    localStorage.setItem(ACCOUNT_TAB_STORAGE, "openai");
    assert.equal(value(), "openai", "first stored part");
    localStorage.setItem(ACCOUNT_TAB_STORAGE, "zai");
    assert.equal(value(), "zai", "second stored part, read afresh");
    // The file holds the stored value with the owner's indentation: the hand edit writes the same length or shorter.
    const edited = handEdit(FILE, (doc) => ({ ...doc, [ACCOUNT_TAB_STORAGE]: "fireworks" }), () => value());
    assert.equal(edited.before, "zai", "before the hand edit: the last write");
    assert.equal(edited.after, "fireworks", "after the hand edit, keeping size, mtime and inode: the new stored part");
  });

  test("the screen's row reads the store through its read point (the read removed, this goes red)", () => {
    const sources = productSources();
    const readers = importersOf(sources, "src/lib/provider-keys", ["accountsTabInForce"]);
    assert.ok(readers.includes("src/lib/settings-forms/accounts.ts"), "the Accounts row's storedTab reads through accountsTabInForce");
    const row = sources.find((s) => s.path === "src/lib/settings-forms/accounts.ts")!;
    assert.match(row.text, /storedTab\(\): string \| null \{\s*return accountsTabInForce\(\)\["accounts\.tab"\]\.stored \?\? null;/, "storedTab answers the read point's stored value");
  });
});
