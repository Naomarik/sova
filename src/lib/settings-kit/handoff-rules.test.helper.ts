/**
 * The rule a hand-off record's names must pass (shared/settings-kit/read-point.ts `HandOff`), which the type can't
 * check: each `carries` path is a file in the repository, `by`'s file is one, and `by`'s export is a function. The
 * registry of hand-offs (Process's) runs it over every record it registers. For tests only: it reads files and
 * imports `by`'s module.
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { HandOff } from "../../../shared/settings-kit";

export const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

const isFile = (root: string, path: string) => existsSync(join(root, path)) && statSync(join(root, path)).isFile();

/** What is wrong with a hand-off's names, one sentence each; none when it passes. */
export async function handOffProblems(h: Pick<HandOff, "kind" | "by" | "carries">, root = REPO_ROOT): Promise<string[]> {
  const out: string[] = [];
  for (const p of h.carries) if (!isFile(root, p)) out.push(`${h.kind}: it carries ${p}, which isn't a file`);
  const at = h.by.lastIndexOf("#");
  const [file, name] = [h.by.slice(0, at), h.by.slice(at + 1)];
  if (!isFile(root, file)) out.push(`${h.kind}: it is built by ${file}, which isn't a file`);
  else {
    const mod = (await import(pathToFileURL(join(root, file)).href)) as Record<string, unknown>;
    if (typeof mod[name] !== "function") out.push(`${h.kind}: ${file} exports no function ${name}`);
  }
  return out;
}
