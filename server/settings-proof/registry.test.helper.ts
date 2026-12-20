/**
 * The settings proof's reviewed registries, one category file per kind (settings-proof/<registry>.json) keyed by
 * the screen id in SCREENS order: each screen holds its reviewed lines as a string array (empty when none).
 * registry-totals.test.ts checks the keys and shapes, and bindings.test.ts checks what each registry holds both ways.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCREENS } from "../../shared/settings";

export type ProofRegistry = "pending" | "none" | "restart";

export const registryPath = (name: ProofRegistry): string => join(import.meta.dirname, `${name}.json`);

/** A JSON object's top-level keys in file order, duplicates kept: JSON.parse silently overwrites a repeated key. */
export function topLevelKeys(text: string): string[] {
  let i = 0;
  const ws = (): void => {
    while (i < text.length && /\s/.test(text[i]!)) i++;
  };
  const str = (): string => {
    if (text[i] !== '"') throw new Error(`settings-proof: expected a JSON string at ${i}`);
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === '"') {
        i++;
        return JSON.parse(text.slice(start, i)) as string;
      } else i++;
    }
    throw new Error(`settings-proof: unterminated JSON string at ${start}`);
  };
  const value = (): void => {
    ws();
    if (text[i] === '"') str();
    else if (text[i] === "[") {
      i++;
      ws();
      if (text[i] === "]") {
        i++;
        return;
      }
      for (;;) {
        value();
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return;
        }
        throw new Error(`settings-proof: expected "," or "]" at ${i}`);
      }
    } else if (text[i] === "{") {
      i++;
      ws();
      if (text[i] === "}") {
        i++;
        return;
      }
      for (;;) {
        ws();
        str();
        ws();
        if (text[i] !== ":") throw new Error(`settings-proof: expected ":" at ${i}`);
        i++;
        value();
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return;
        }
        throw new Error(`settings-proof: expected "," or "}" at ${i}`);
      }
    } else {
      const start = i;
      while (i < text.length && !/[\s,}\]]/.test(text[i]!)) i++;
      if (i === start) throw new Error(`settings-proof: expected a JSON value at ${i}`);
    }
  };
  ws();
  if (text[i] !== "{") throw new Error("settings-proof: expected a JSON object");
  i++;
  ws();
  const keys: string[] = [];
  if (text[i] === "}") return keys;
  for (;;) {
    ws();
    keys.push(str());
    ws();
    if (text[i] !== ":") throw new Error(`settings-proof: expected ":" after key ${JSON.stringify(keys.at(-1))} at ${i}`);
    i++;
    value();
    ws();
    if (text[i] === ",") {
      i++;
      continue;
    }
    if (text[i] === "}") return keys;
    throw new Error(`settings-proof: expected "," or "}" at ${i}`);
  }
}

/** One registry file read and parsed, with its raw top-level keys (duplicates kept, in file order). */
export function parseRegistry(name: ProofRegistry): { keys: string[]; body: Record<string, unknown> } {
  const text = readFileSync(registryPath(name), "utf8");
  return { keys: topLevelKeys(text), body: JSON.parse(text) as Record<string, unknown> };
}

/** All entries of one registry, in SCREENS order; a malformed, missing, unknown or duplicate screen key throws. */
export function readRegistry(name: ProofRegistry): string[] {
  const { keys, body } = parseRegistry(name);
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) throw new Error(`settings-proof/${name}.json: screen ${JSON.stringify(key)} appears twice`);
    seen.add(key);
    if (!(SCREENS as readonly string[]).includes(key)) throw new Error(`settings-proof/${name}.json: unknown screen ${JSON.stringify(key)}`);
  }
  const missing = SCREENS.filter((s) => !seen.has(s));
  if (missing.length) throw new Error(`settings-proof/${name}.json: missing screen${missing.length === 1 ? "" : "s"} ${missing.join(", ")}`);
  return SCREENS.flatMap((screen) => {
    const entries = body[screen];
    if (!Array.isArray(entries) || entries.some((e) => typeof e !== "string"))
      throw new Error(`settings-proof/${name}.json: expected a string array under ${JSON.stringify(screen)}`);
    return entries as string[];
  });
}
