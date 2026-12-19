import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { JEV_KEY_MAX, JEV_KEY_MIN, JEV_KEY_RULE } from "../shared/decision-limits";
import { check } from "../shared/form-rules";
import { stateRoot } from "./state-root";
import { DECISIONS } from "../shared/settings/decisions";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";

// The Jev key: `<stateRoot>/secrets/jev-key` (dir 0700, file 0600), plain text, the whole file is
// the key. SOVA_JEV_KEY overrides it (hermetic runs, tests). The key is read per call, never
// logged, never sent to the browser (the wire carries DecisionKeyInfo: present/last4/status), and
// the Overseer's Redactor reads the same file (overseer-redact.ts secretSources).

export const JEV_KEY_ENV = "SOVA_JEV_KEY";
export const KEY_MIN = JEV_KEY_MIN;
export const KEY_MAX = JEV_KEY_MAX;

export const jevKeyFile = () => join(stateRoot(), "secrets", "jev-key");

/** A usable key: trimmed, KEY_MIN..KEY_MAX characters, no whitespace inside (the box's own JEV_KEY_RULE). Else null. */
export function cleanKey(raw: unknown): string | null {
  const c = check(JEV_KEY_RULE, raw);
  return c.ok ? (c.value as string) : null;
}

export interface StoredKey {
  key: string;
  source: "file" | "env";
}

export type JevKeyInForce = InForceOf<"decisions.jev-key">;

/**
 * The one read point of the Jev key (rule R3): the key in force, what is stored and why, by the shared in-force rule
 * over its declaration, read afresh at every call. A usable SOVA_JEV_KEY overrides the file (why "overridden", from
 * the variable; the stored key kept as it is); else a usable key in the file is stored; else none (the default, "").
 * The value is the secret itself: it never leaves the server (the wire carries DecisionKeyInfo).
 */
export function jevKeyInForce(env: NodeJS.ProcessEnv = process.env, file = jevKeyFile()): JevKeyInForce {
  let doc: string | undefined;
  try {
    doc = readFileSync(file, "utf8");
  } catch {
    doc = undefined; // no file: nothing stored
  }
  const fromEnv = cleanKey(env[JEV_KEY_ENV]);
  return {
    "decisions.jev-key": inForce(DECISIONS["decisions.jev-key"], {
      doc,
      parse: (raw) => cleanKey(raw) ?? undefined,
      ...(fromEnv ? { override: { value: fromEnv, from: JEV_KEY_ENV } } : {}),
    }),
  };
}

/** The key in force in the shape its callers use (the key and where it comes from), or null when none: the read point's answer. */
export function readJevKey(env: NodeJS.ProcessEnv = process.env): StoredKey | null {
  const k = jevKeyInForce(env)["decisions.jev-key"];
  if (!k.value) return null;
  return { key: k.value, source: k.why === "overridden" ? "env" : "file" };
}

/** Store the key atomically with owner-only permissions. Throws on a key cleanKey refuses. */
export function writeJevKey(raw: string): void {
  const key = cleanKey(raw);
  if (!key) throw new Error(`a Jev key is ${KEY_MIN}..${KEY_MAX} characters with no spaces`);
  const file = jevKeyFile();
  const dir = join(stateRoot(), "secrets");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${key}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export function deleteJevKey(): void {
  rmSync(jevKeyFile(), { force: true });
}

export const last4 = (key: string) => key.slice(-4);
