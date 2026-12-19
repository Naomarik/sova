// Every module that reads a declared store through its owner is a place some declaration names (a follower's
// `by`), the owner itself, or on the short list below of modules that only show or save the settings. A scan,
// never a judgement of meaning: it finds a module that imports an owner's reader and calls it, so the next
// module that starts following a setting can't do it unseen by the declarations and their proof.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { test } from "node:test";
import { STORES, STORE_IDS, isAction, isSetting, placesOf, settingsList, type Store, type StoreId } from "../shared/settings";
import { NOT_PLACES, READERS } from "./settings-readers/registry.test.helper";

const ROOT = join(import.meta.dirname, "..");

/**
 * Stores with one read point (rule R3): each setting's value in force comes from one exported function of the store's
 * owner, and the store's own generated test scans that only the owner opens the file and only its places, the row's
 * read or a show-only module call the read point. Such a store leaves READERS and NOT_PLACES.
 */
const READ_POINTS: Partial<Record<StoreId, string>> = {
  align: "server/settings-proof/read-point-align.test.ts",
  baton: "server/settings-proof/read-point-baton.test.ts",
  peers: "server/settings-proof/read-point-peers.test.ts",
  auth: "server/settings-proof/read-point-auth.test.ts",
  web: "server/settings-proof/read-point-web.test.ts",
  "team-briefing": "server/settings-proof/read-point-team-briefing.test.ts",
  "align-worker-card": "server/settings-proof/read-point-align-worker-card.test.ts",
  "search-settings": "server/settings-proof/read-point-search.test.ts",
  decisions: "server/settings-proof/read-point-decisions.test.ts",
  "public-links": "server/settings-proof/read-point-public-links.test.ts",
  "share-account-token": "server/settings-proof/read-point-share-account-token.test.ts",
  "visitor-logging": "server/settings-proof/read-point-visitor-logging.test.ts",
  "decisions-key": "server/settings-proof/read-point-decisions-key.test.ts",
  extensions: "server/settings-proof/read-point-extensions.test.ts",
  "extension-link-trust": "server/settings-proof/read-point-extension-link-trust.test.ts",
  "claude-accounts": "server/settings-proof/read-point-claude-accounts.test.ts",
  "session-profiles": "server/settings-proof/read-point-session-profiles.test.ts",
  "subagent-profiles": "server/settings-proof/read-point-subagent-profiles.test.ts",
  "default-profile": "server/settings-proof/read-point-default-profile.test.ts",
  "voice-settings": "server/settings-proof/read-point-voice-settings.test.ts",
  "merge-def": "server/settings-proof/read-point-merge-def.test.ts",
  "merge-queue-strategy": "server/settings-proof/read-point-merge-queue-strategy.test.ts",
  "merge-queue-switch": "server/settings-proof/read-point-merge-queue-switch.test.ts",
  "merge-queue-scan": "server/settings-proof/read-point-merge-queue-scan.test.ts",
  "merge-queue-models": "server/settings-proof/read-point-merge-queue-models.test.ts",
  "claude-pool": "server/settings-proof/read-point-claude-pool.test.ts",
  "model-policy": "server/settings-proof/read-point-model-policy.test.ts",
  "mcp-list": "server/settings-proof/read-point-mcp-list.test.ts",
  "mcp-rows": "server/settings-proof/read-point-mcp-rows.test.ts",
  "provider-limits": "server/settings-proof/read-point-provider-limits.test.ts",
  "mcp-auth": "server/settings-proof/read-point-mcp-auth.test.ts",
  overseer: "server/settings-proof/read-point-overseer.test.ts",
  "overseer-notes": "server/settings-proof/read-point-overseer-notes.test.ts",
  push: "server/settings-proof/read-point-push.test.ts",
  "session-titles": "server/settings-proof/read-point-session-titles.test.ts",
  "topic-outline": "server/settings-proof/read-point-topic-outline.test.ts",
  "mcp-secrets": "server/settings-proof/read-point-mcp-saved-values.test.ts",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    // The one generated data file (the find box's table) reads no store: skipped by its exact path, never by a glob,
    // so another *.generated.ts is scanned like any other source.
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper/.test(name) && p !== join(ROOT, "src", "lib", "settings", "find-table.generated.ts") ? [p] : [];
  });
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An import's specifier written in `file`, as the repo path it names without its extension; a package's stays as written. */
const resolved = (file: string, spec: string) => (spec.startsWith(".") ? normalize(join(dirname(file), spec)).replace(/\.tsx?$/, "") : spec);

/** One source's imports: named or destructured (`{ a, b as c }` → a, b) and namespaces (`* as m`, `m = await import(…)`). */
function parsed(path: string, text: string) {
  const named = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g), ...text.matchAll(/\{([^{}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']/g)].map((m) => ({
    from: resolved(path, m[2]!),
    names: m[1]!.split(",").map((s) => s.trim().split(/\s*(?:as|:)\s+/)[0]!),
  }));
  const spaces = [...text.matchAll(/import\s*\*\s*as\s+(\w+)\s+from\s*["']([^"']+)["']/g), ...text.matchAll(/(\w+)\s*=\s*await\s+import\(\s*["']([^"']+)["']/g)].map((m) => ({ from: resolved(path, m[2]!), ns: m[1]! }));
  return { path, text, named, spaces };
}
/** Each source's imports, parsed once. */
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => parsed(relative(ROOT, p), readFileSync(p, "utf8")));
/** Run `fn` with one more source in the scan (a probe of a form), or one source's text replaced. */
function withSource(path: string, text: string, fn: () => void): void {
  const i = sources.findIndex((s) => s.path === path);
  const before = i >= 0 ? sources[i]! : undefined;
  if (before) sources[i] = parsed(path, text);
  else sources.push(parsed(path, text));
  try {
    fn();
  } finally {
    if (before) sources[i] = before;
    else sources.pop();
  }
}

/**
 * The modules that import one of a store's readers from its module and use it: a named or destructured
 * import used beyond its import (called, or handed on), or a namespace whose member it reaches (`m.reader`).
 * A module's exempt uses (NOT_PLACES `only`) are taken out before counting, so any other use still counts.
 */
function readersOf(store: StoreId, exempt = false, key?: string): string[] {
  const found = new Set<string>();
  const strip = (f: (typeof sources)[number]) => (exempt ? (NOT_PLACES[f.path]?.only ?? []).reduce((t, use) => t.split(use).join(""), f.text) : f.text);
  for (const r of READERS[store] ?? []) {
    if (key !== undefined && !("access" in r && r.key === key)) continue;
    if ("access" in r) {
      for (const f of sources) if (r.access.test(strip(f))) found.add(f.path);
      continue;
    }
    const { module, names } = r;
    const target = module.startsWith("pi-config/") ? module : `server/${module}`;
    for (const f of sources) {
      const imported = f.named.filter((i) => i.from === target).flatMap((i) => i.names);
      const ns = f.spaces.filter((s) => s.from === target).map((s) => s.ns);
      if (!imported.length && !ns.length) continue;
      const text = strip(f);
      const uses = (n: string) => (text.match(new RegExp(`\\b${esc(n)}\\b`, "g")) ?? []).length >= 2;
      if (names.some((n) => (imported.includes(n) && uses(n)) || ns.some((m) => new RegExp(`\\b${m}\\.${esc(n)}\\b`).test(text)))) found.add(f.path);
    }
  }
  return [...found].sort();
}

const declaredStores = [...new Set(settingsList().flatMap((d) => (isSetting(d) ? [d.store] : isAction(d) && d.store ? [d.store] : [])))];

test("every store with declared settings has its readers listed here", () => {
  assert.deepEqual(declaredStores.filter((s) => !(STORES[s] as Store).single && !READERS[s] && !READ_POINTS[s]), []);
});

test("a store with one read point has its test and no rows here", () => {
  for (const [store, file] of Object.entries(READ_POINTS)) {
    assert.ok(statSync(join(ROOT, file!)).isFile(), `${store}: ${file} is its read point's test`);
    assert.equal(READERS[store as StoreId], undefined, `${store}: its read point's test scans its readers`);
  }
});

for (const store of declaredStores.filter((s) => READERS[s]))
  test(`each module that reads ${store} is a place a declaration names, or not a place`, () => {
    // A setting's places, and a button's that changes the store.
    const named = new Set(settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === store).flatMap((d) => placesOf(d).flatMap((p) => p.by)));
    const owner = (STORES[store] as Store).owner;
    const beyondExempt = new Set(readersOf(store, true));
    const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
    const unplaced = readersOf(store).filter((m) => m !== owner && !named.has(m) && !exempt(m) && !(READERS[store] ?? []).some((r) => "module" in r && m === `${r.module.startsWith("pi-config/") ? "" : "server/"}${r.module}.ts`));
    assert.deepEqual(unplaced, [], `reads ${store} and no declaration names it: add it to a follower's by, or to NOT_PLACES with why`);
  });

// A key read off a parsed config or an API object: each module that reads it is a place of the setting kept there.
for (const store of declaredStores)
  for (const key of (READERS[store] ?? []).flatMap((r) => ("access" in r && r.key ? [r.key] : [])))
    test(`each module that reads ${store}'s ${key} is a place of the setting kept there, or not a place`, () => {
      const kept = settingsList().filter((d) => isSetting(d) && d.store === store && d.key === key);
      assert.ok(kept.length, `no setting is kept at ${store}'s ${key}`);
      const named = new Set(kept.flatMap((d) => placesOf(d).flatMap((p) => p.by)));
      const owner = (STORES[store] as Store).owner;
      const beyondExempt = new Set(readersOf(store, true, key));
      const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
      // Only the store's owner is exempt: a module that hands the store's readers out may still read the key itself.
      const unplaced = readersOf(store, false, key).filter((m) => m !== owner && !named.has(m) && !exempt(m));
      assert.deepEqual(unplaced, [], `reads ${store}'s ${key}: add it to ${kept.map((d) => d.id).join(", ")}'s places, or to NOT_PLACES with why`);
    });

// A mirror of a setting (STORES' `mirror`): each module that reads it is one of that setting's places.
for (const store of STORE_IDS.filter((s) => (STORES[s] as Store).mirror))
  test(`each module that reads ${store} is a place of the setting it mirrors, or not a place`, () => {
    const { mirror, owner } = STORES[store] as Store;
    const d = settingsList().find((x) => x.id === mirror!.of)!;
    const named = new Set([mirror!.by, ...placesOf(d).flatMap((p) => p.by)]);
    const beyondExempt = new Set(readersOf(store, true));
    const exempt = (m: string) => !!NOT_PLACES[m] && (!NOT_PLACES[m]!.only || !beyondExempt.has(m));
    const isReader = (m: string) => (READERS[store] ?? []).some((r) => "module" in r && m === `${r.module.startsWith("pi-config/") ? "" : "server/"}${r.module}.ts`);
    const unplaced = readersOf(store).filter((m) => m !== owner && !named.has(m) && !exempt(m) && !isReader(m));
    assert.deepEqual(unplaced, [], `reads ${store}, a mirror of ${mirror!.of}: add it to that setting's places, or to NOT_PLACES with why`);
  });

test("the scan itself finds the readers it should", () => {
  assert.ok(readersOf("memory").includes("server/app.ts"), "a composition root reads before its exemptions are taken out");
  assert.ok(readersOf("merge-queue-switch").includes("server/merge-queue/served.ts"), "a dynamic import counts");
  assert.ok(readersOf("default-profile").includes("server/projects/runtime-routes.ts"), "a dynamic import inside a function body counts");
  assert.ok(readersOf("baton").includes("server/baton.ts"));
  assert.ok(readersOf("baton").includes("server/owner-page.ts"), "a dynamic import counts");
  withSource("server/probe-dyn.ts", 'async function f() { const m = await import("./memory/settings"); m.loadMemorySettings(); }', () =>
    assert.ok(readersOf("memory").includes("server/probe-dyn.ts"), "a dynamic import inside a function body counts"),
  );
  const probe = "server/settings-readers-probe.ts";
  withSource(probe, 'const m = await import("./memory/settings");\nm.loadMemorySettings();', () => assert.ok(readersOf("memory").includes(probe), "a namespace's member counts"));
  withSource(probe, 'import { loadMemorySettings } from "./memory/settings";\nexport const deps = { settings: loadMemorySettings };', () =>
    assert.ok(readersOf("memory").includes(probe), "a reader handed on, not called, counts"),
  );
  withSource(probe, "function loadMemorySettings() {}\nloadMemorySettings();", () => assert.ok(!readersOf("memory").includes(probe), "its own function of the same name isn't the store's"));
  assert.ok(readersOf("memory").includes("server/memory/chat.ts"), "an import beside its module (./settings) counts");
  assert.ok(readersOf("merge-def").includes("server/worktree-retire.ts"), "a read of a declared key off a parsed definition counts");
  withSource("server/probe-peer.ts", "const x = { sync: { settings: true } };\nconst v = x.sync.settings;", () =>
    assert.ok(readersOf("peers", false, "sync.settings").includes("server/probe-peer.ts"), "a read of a declared key counts"),
  );
  assert.ok(readersOf("peers").includes("server/auth-hosts-wiring.ts"), "the front door read off the mesh's config counts");
  assert.ok(!readersOf("peers", false, "frontDoor").includes("server/mesh/details.ts"), "another key beginning frontDoor isn't the front door");
  assert.ok(readersOf("peers", false, "self.label").includes("server/claude-pool/index.ts"), "a key read off the mesh's API object handed in counts");
  assert.ok(!readersOf("peers", false, "self.label").includes("server/sync/logins.ts"), "a module reading another key of the same store isn't this key's reader");
  assert.ok(readersOf("public-links").includes("server/tour-routes.ts"), "a reader the share code hands on (routeSetting) counts");
  assert.ok(readersOf("peers").includes("server/create-settings-run.ts"), "the mesh's state as handed to a Create chat counts");
  assert.ok(readersOf("peers").includes("server/provider-keys.ts"), "the mesh's logins switch read through the ChatGPT row's service counts");
  assert.ok(!readersOf("merge-def").includes("src/card-toolkit/commands.gen.ts"), "a verb's name in a string isn't a read");
  assert.ok(!readersOf("memory").some((m) => m.startsWith("server/outreach/")), "another folder's ./settings isn't Memory's");
  assert.ok(!readersOf("memory", true).includes("server/app.ts"), "a composition root's hand-on uses are exempt");
  withSource("pi-config/extensions/subagents/probe.ts", 'import { readProfilesDefault } from "./subagent-profiles";\nreadProfilesDefault("/x");', () =>
    assert.ok(readersOf("subagent-profiles-default").includes("pi-config/extensions/subagents/probe.ts"), "a pi-config module's own reader counts"),
  );
  assert.ok(readersOf("mode-default").includes("server/modes/engine.ts"), "a mirror's readers are found like a store's");
});

test("an exempt use is one the module still has, so an exemption can't outlive the code it names", () => {
  const stale = Object.entries(NOT_PLACES).flatMap(([path, { only }]) => {
    const f = sources.find((s) => s.path === path);
    if (!f) return [`${path}: no such module`];
    return (only ?? []).filter((use) => !f.text.includes(use)).map((use) => `${path}: ${use}`);
  });
  assert.deepEqual(stale, []);
});

test("the scan itself: another use of a reader in an exempt composition root still counts", () => {
  const path = "server/app.ts";
  const f = sources.find((s) => s.path === path)!;
  withSource(path, `${f.text}\nconst x = defaultMemoryChoice();\n`, () => assert.ok(readersOf("memory", true).includes(path)));
});
