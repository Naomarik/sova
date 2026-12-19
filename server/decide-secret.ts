import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { JEV_KEY_MAX, JEV_KEY_MIN, JEV_KEY_RULE } from "../shared/decision-limits";
import { check } from "../shared/form-rules";
import { stateRoot } from "./state-root";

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

/** Why `raw` isn't a usable key, in the words the key box says (JEV_KEY_RULE); null when it is. */
export function keyProblem(raw: unknown): string | null {
  if (typeof raw !== "string") return "Paste a key.";
  const c = check(JEV_KEY_RULE, raw);
  return c.ok ? null : c.message;
}

export interface StoredKey {
  key: string;
  source: "file" | "env";
}

export function readJevKey(env: NodeJS.ProcessEnv = process.env): StoredKey | null {
  const fromEnv = cleanKey(env[JEV_KEY_ENV]);
  if (fromEnv) return { key: fromEnv, source: "env" };
  try {
    const fromFile = cleanKey(readFileSync(jevKeyFile(), "utf8"));
    return fromFile ? { key: fromFile, source: "file" } : null;
  } catch {
    return null;
  }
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
