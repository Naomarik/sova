// Whether a session file already holds a message that was being handed to it: what tells a server that lost the answer
// (it stopped, or the session's process went) whether the message arrived.
import { readFileSync } from "node:fs";
import type { HEntry } from "../shared/harness";
import { joinedText, toHEntry } from "./harness/pi/reader";

/** Whether a user message holding `task.text` was written to session file `path` after `task.from`. */
export function sessionHolds(path: string, task: { text: string; from: number }): boolean {
  // An empty task matches any message: never taken for one. A file shorter than at the start was
  // rewritten: what follows `from` is no record of this start (the key still dedupes on a live process).
  if (!task.text.trim()) return false;
  let tail: string;
  try {
    const bytes = readFileSync(path);
    if (bytes.length < task.from) return false;
    tail = bytes.subarray(task.from).toString("utf8");
  } catch {
    return false;
  }
  for (const line of tail.split("\n")) {
    if (!line.includes('"user"')) continue;
    let h: HEntry | null;
    try {
      h = toHEntry(JSON.parse(line));
    } catch {
      continue; // a partial last line
    }
    if (h?.kind === "user" && joinedText(h, { sep: "", images: false }).includes(task.text)) return true;
  }
  return false;
}
