#!/usr/bin/env -S node --import tsx
// Writes every generated user-action proof test from scripts/user-action-imports.json and deletes stale ones.
//   node --import tsx scripts/write-user-action-proofs.ts
// The generated files (src/lib/user-action-<screen>.generated.test.ts) are checked byte for byte by
// scripts/user-action-proofs.test.ts and the size guard; never edit them by hand.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT_TABS } from "../src/lib/settings-nav";
import { screenQualifiedAddresses } from "../src/lib/settings/address";
import { addressesForScreens } from "./settings-address-listing";
import { repoDeclarationsForScreen, validateSaveEdit } from "./save-trigger";
import { GENERATED_PROOF_PATH, generatedProofPath, loadUserActionWorld, parseUserActionEntry, proofFileText, resolveSpecifierSource, sameClickTarget, splitRegistryKey, USER_ACTION_IMPORTS_FILE, type ProofEntry, type UserActionEntry } from "./user-action-proofs";

/** Every generated proof file the registry calls for, by repo-relative path, plus any registry problem that stops it. */
export async function buildProofFiles(sourceRoot = process.cwd()): Promise<{ files: Map<string, string>; problems: string[] }> {
  const problems: string[] = [];
  const files = new Map<string, string>();
  const regPath = join(sourceRoot, USER_ACTION_IMPORTS_FILE);
  let registry: Record<string, unknown> = {};
  if (existsSync(regPath)) {
    try {
      const parsed = JSON.parse(readFileSync(regPath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
      registry = parsed as Record<string, unknown>;
    } catch (err) {
      problems.push(`${USER_ACTION_IMPORTS_FILE} could not be read as a JSON object: ${err instanceof Error ? err.message : String(err)}`);
      return { files, problems };
    }
  }
  const byScreen = new Map<string, { key: string; spec: string; target: string; entry: UserActionEntry }[]>();
  const parsedEntries = new Map<string, UserActionEntry>();
  for (const key of Object.keys(registry).sort()) {
    const parsed = parseUserActionEntry(key, registry[key]);
    problems.push(...parsed.problems);
    if (!parsed.entry) continue;
    if (parsed.entry.click.save) {
      const problem = validateSaveEdit(parsed.entry.screen, parsed.entry.click.save.edit, repoDeclarationsForScreen(parsed.entry.screen));
      if (problem) {
        problems.push(`user-action registry entry "${key}": ${problem}`);
        continue;
      }
    }
    parsedEntries.set(key, parsed.entry);
    const split = splitRegistryKey(key);
    if (!split) {
      problems.push(`user-action registry entry "${key}" is not "<file>:<specifier>"`);
      continue;
    }
    const target = resolveSpecifierSource(sourceRoot, split.importer, split.spec);
    if (!target) {
      problems.push(`user-action import "${key}" resolves to no source module for its generated proof: "${split.spec}" from ${split.importer} names no file under the source root`);
      continue;
    }
    let list = byScreen.get(parsed.entry.screen);
    if (!list) byScreen.set(parsed.entry.screen, (list = []));
    list.push({ key, spec: split.spec, target, entry: parsed.entry });
  }
  for (const [key, entry] of parsedEntries) {
    for (const other of entry.click.loads ?? []) {
      const otherEntry = parsedEntries.get(other);
      if (!otherEntry || otherEntry.screen !== entry.screen) {
        problems.push(`user-action registry entry "${key}" click.loads names "${other}", which is not a user-action import of screen "${entry.screen}": list only other entries of the same screen this click legitimately loads too in ${USER_ACTION_IMPORTS_FILE}`);
      } else if (!sameClickTarget(entry.click, otherEntry.click)) {
        problems.push(`user-action registry entry "${key}" click.loads names "${other}", whose click target differs: list only entries sharing this click target in ${USER_ACTION_IMPORTS_FILE}`);
      }
    }
  }
  if (byScreen.size) {
    const opts = { accounts: ACCOUNT_TABS };
    const qualified = screenQualifiedAddresses(opts);
    let addressesByScreen: Map<string, { address: string }[]>;
    try {
      addressesByScreen = await addressesForScreens(sourceRoot, [...byScreen.keys()].sort(), qualified, opts);
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
      return { files, problems };
    }
    for (const [screen, list] of [...byScreen.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const worlds = [...new Set(list.map((i) => i.entry.world))];
      if (worlds.length !== 1) {
        problems.push(`user-action entries for screen ${screen} name different world fixtures (${worlds.sort().join(", ")}): a screen has one world in ${USER_ACTION_IMPORTS_FILE}`);
        continue;
      }
      const world = worlds[0]!;
      try {
        await loadUserActionWorld(sourceRoot, world);
      } catch (err) {
        problems.push(`${err instanceof Error ? err.message : String(err)} (screen ${screen}): fix "world" in ${USER_ACTION_IMPORTS_FILE}`);
        continue;
      }
      const addresses = (addressesByScreen.get(screen) ?? []).map((a) => a.address);
      for (const item of list) {
        for (const addr of item.entry.addresses) {
          if (!addresses.includes(addr)) {
            problems.push(`user-action import "${item.key}" lists address "${addr}", which is not an openable address of ${screen}: its openable addresses are ${addresses.map((a) => `"${a}"`).join(", ")}`);
          }
        }
      }
      const entries: ProofEntry[] = list.map((i) => ({ key: i.key, spec: i.spec, target: i.target, addresses: i.entry.addresses, click: i.entry.click }));
      files.set(generatedProofPath(screen), proofFileText({ screen, world, addresses, entries }));
    }
  }
  return { files, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = resolve(import.meta.dirname, "..");
  const { files, problems } = await buildProofFiles(root);
  if (problems.length) {
    for (const p of problems) console.error(`user-action proofs: ${p}`);
    process.exit(1);
  }
  for (const [rel, text] of files) {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const libDir = join(root, "src/lib");
  let removed = 0;
  if (existsSync(libDir)) {
    for (const name of readdirSync(libDir)) {
      const rel = `src/lib/${name}`;
      if (!GENERATED_PROOF_PATH.test(rel) || files.has(rel)) continue;
      rmSync(join(root, rel));
      removed++;
    }
  }
  console.log(`user-action proofs: wrote ${files.size} generated file(s), removed ${removed} stale`);
}
