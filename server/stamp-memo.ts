// Small state files read by a stamp (technical note t11): a file whose (inode, size, mtime, ctime) is what it was when
// it was last read is not read or parsed again; one stat answers. A file changed within SETTLE_MS of the read is not
// kept (a second write in the same clock tick could leave its stamp as it was). Each caller gets its own copy, so
// nothing a caller changes reaches the next one. Node built-ins only.
import { readFileSync, statSync } from "node:fs";
import { noteRead } from "./idle-readout";

const SETTLE_MS = 50;
const memo = new Map<string, { stamp: string; value: unknown }>();

/** How many times a file was read and parsed (tests and measurement). */
export let stampedReads = 0;

/** The file's JSON, or undefined when it is missing or not JSON; read again only when its stamp moved. */
export function readJsonByStamp(file: string): unknown {
  let stamp: string;
  let changedMs: number;
  try {
    const st = statSync(file, { bigint: true });
    stamp = `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
    changedMs = Number((st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs) / 1_000_000n);
  } catch {
    memo.delete(file);
    return undefined;
  }
  const hit = memo.get(file);
  if (hit?.stamp === stamp) return hit.value === undefined ? undefined : structuredClone(hit.value);
  let value: unknown;
  try {
    const text = readFileSync(file, "utf8");
    stampedReads++;
    noteRead("small state files", text.length);
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  if (Date.now() - changedMs >= SETTLE_MS) memo.set(file, { stamp, value });
  else memo.delete(file);
  return value === undefined ? undefined : structuredClone(value);
}
