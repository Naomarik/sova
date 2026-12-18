// Every module that reads a declared store through its owner is a place some declaration names (a follower's
// `by`), the owner itself, or on the short list below of modules that only show or save the settings. A scan,
// never a judgement of meaning: it finds a module that imports an owner's reader and calls it, so the next
// module that starts following a setting can't do it unseen by the declarations and their proof.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { test } from "node:test";
import { STORES, isAction, isSetting, placesOf, settingsList, type Store, type StoreId } from "../shared/settings";

const ROOT = join(import.meta.dirname, "..");

/** Each store's owner readers: the module, and the functions that hand its values to the rest of Sova. */
const READERS: Partial<Record<StoreId, { module: string; names: string[] }[]>> = {
  decisions: [
    { module: "decide-settings", names: ["readDecisionSettings", "normalizeDecisionSettings", "maySend", "isExcluded"] },
    { module: "attention-signals", names: ["exclusionReason"] },
    { module: "decide-runtime", names: ["decisionSettings"] },
  ],
  baton: [
    { module: "baton-settings", names: ["readBatonSettings", "assistantDefault"] },
    { module: "baton-images", names: ["photosFor"] },
    { module: "baton-files", names: ["filesFor"] },
    { module: "project-assistant", names: ["assistantPhotoLimits"] },
  ],
  memory: [
    {
      module: "memory/settings",
      names: ["loadMemorySettings", "normalizeMemorySettings", "memorySettingsReader", "memorySizeFor", "choiceOf", "defaultMemoryChoice", "overseerMemoryOf", "memorySettingsInfo"],
    },
  ],
};

/** Modules that read a store only to show or save it, or to hand it on to a place named elsewhere; each with why. */
const NOT_PLACES: Record<string, string> = {
  "server/decide-routes.ts": "Settings → Decisions' own GET and PUT, and the screen's warning",
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does",
  "server/project-assistant-routes.ts": "Settings → Organizations' own GET and the assistant default's route",
  "server/app.ts": "composition root: hands decisionSettings to alignment triage and worker checks, both declared; the mode menu's GET shows the memory choice new chats start on",
  "server/index.ts": "composition root: hands decisionSettings to the attention signals, declared",
  "server/message-labeller-wiring.ts": "hands decisionSettings to the message labeller, declared",
  "server/memory/routes.ts": "Settings → Memory's own GET and PUT, and a chat's or overseer's memory as its menu shows it",
  "server/mode.ts": "the mode menu's answer: shows the memory choice new chats start on",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper/.test(name) ? [p] : [];
  });
}
const sources = ["server", "src", "shared", "pi-config/extensions"].flatMap((d) => files(join(ROOT, d))).map((p) => ({ path: relative(ROOT, p), text: readFileSync(p, "utf8") }));

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether an import's specifier, written in `file`, names `server/<module>` (a relative path, with or without .ts). */
const importsFrom = (file: string, spec: string, module: string) => spec.startsWith(".") && normalize(join(dirname(file), spec)).replace(/\.tsx?$/, "") === `server/${module}`;

/**
 * The modules that import one of a store's readers from its module and use it: a named or destructured
 * import used beyond its import (called, or handed on), or a namespace (`import * as m`, `m = await import(…)`)
 * whose member it reaches (`m.reader`).
 */
function readersOf(store: StoreId): string[] {
  const found = new Set<string>();
  for (const { module, names } of READERS[store] ?? [])
    for (const f of sources) {
      const named = [/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g, /\{([^}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']/g];
      const imported = named
        .flatMap((re) => [...f.text.matchAll(re)])
        .filter((m) => importsFrom(f.path, m[2]!, module))
        .flatMap((m) => m[1]!.split(",").map((s) => s.trim().split(/\s*(?:as|:)\s+/)[0]!));
      const uses = (n: string) => (f.text.match(new RegExp(`\\b${esc(n)}\\b`, "g")) ?? []).length >= 2;
      const spaces = [/import\s*\*\s*as\s+(\w+)\s+from\s*["']([^"']+)["']/g, /(\w+)\s*=\s*await\s+import\(\s*["']([^"']+)["']/g];
      const ns = spaces
        .flatMap((re) => [...f.text.matchAll(re)])
        .filter((m) => importsFrom(f.path, m[2]!, module))
        .map((m) => m[1]!);
      if (names.some((n) => (imported.includes(n) && uses(n)) || ns.some((m) => new RegExp(`\\b${m}\\.${esc(n)}\\b`).test(f.text)))) found.add(f.path);
    }
  return [...found].sort();
}

const declaredStores = [...new Set(settingsList().flatMap((d) => (isSetting(d) ? [d.store] : isAction(d) && d.store ? [d.store] : [])))];

test("every store with declared settings has its readers listed here", () => {
  assert.deepEqual(declaredStores.filter((s) => !(STORES[s] as Store).single && !READERS[s]), []);
});

for (const store of declaredStores.filter((s) => READERS[s]))
  test(`each module that reads ${store} is a place a declaration names, or not a place`, () => {
    const named = new Set(settingsList().filter((d) => (isSetting(d) ? d.store === store : false)).flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const owner = (STORES[store] as Store).owner;
    const unplaced = readersOf(store).filter((m) => m !== owner && !named.has(m) && !NOT_PLACES[m] && !(READERS[store] ?? []).some((r) => m === `server/${r.module}.ts`));
    assert.deepEqual(unplaced, [], `reads ${store} and no declaration names it: add it to a follower's by, or to NOT_PLACES with why`);
  });

test("the scan itself finds the readers it should", () => {
  assert.ok(readersOf("decisions").includes("server/overseer.ts"));
  assert.ok(readersOf("baton").includes("server/baton.ts"));
  assert.ok(readersOf("baton").includes("server/owner-page.ts"), "a dynamic import counts");
  assert.ok(readersOf("decisions").includes("server/reconcile.ts"), "a namespace's member counts");
  assert.ok(readersOf("decisions").includes("server/message-labeller-wiring.ts"), "a reader handed on, not called, counts");
  assert.ok(!readersOf("decisions").includes("server/harness/boundary-scan.ts"), "its own isExcluded isn't Decisions'");
  assert.ok(readersOf("memory").includes("server/memory/chat.ts"), "an import beside its module (./settings) counts");
  assert.ok(!readersOf("memory").some((m) => m.startsWith("server/outreach/")), "another folder's ./settings isn't Memory's");
});
