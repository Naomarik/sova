import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inForce } from "../shared/settings/in-force";
import { GENERAL } from "../shared/settings/general";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { stateRoot } from "./state-root";

/**
 * The Sova-wide "Allow context files and skills without asking" switch, kept on this computer only:
 * `<state root>/context-approval.json` `{ allowWithoutAsking: true | false }`. No file at all: on (the default).
 * A file that can't be read, isn't JSON or doesn't hold a boolean `allowWithoutAsking` fails closed: asking stays
 * on, with a warning logged. Read at every new chat's build and first send, never cached.
 */

export const CONTEXT_APPROVAL_FILE = "context-approval.json";
export const contextApprovalPath = (): string => join(stateRoot(), CONTEXT_APPROVAL_FILE);

let warned = "";
/** One warning per distinct trouble: the file is read at every build. */
function failClosed(file: string, why: string): false {
  if (why !== warned) {
    warned = why;
    console.warn(`[context-approval] ${file}: ${why}; asking first until it is fixed or set again in Settings → General.`);
  }
  return false;
}

/** One read of the file: the parsed document, and the trouble that makes it fail closed (a warning's words), if any. */
function readState(file: string): { doc: unknown; trouble?: string } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return { doc: undefined };
    return { doc: null, trouble: `unreadable (${err instanceof Error ? err.message : String(err)})` };
  }
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { doc: null, trouble: "not JSON" };
  }
  const allow = (v as { allowWithoutAsking?: unknown } | null)?.allowWithoutAsking;
  if (typeof allow !== "boolean") return { doc: v ?? null, trouble: "no allowWithoutAsking true or false in it" };
  warned = "";
  return { doc: v };
}

/** Settings → General's read point answer for the context-approval switch: its value, what is stored and why. */
export type ContextApprovalInForce = InForceOf<"general.context-approval">;

/**
 * The one read point of Settings → General's context-approval switch (rule R3): general.context-approval from
 * <state root>/context-approval.json, read afresh at every call through the shared in-force rule. A boolean
 * allowWithoutAsking is stored; no file holds the default on (true); a file that is there and can't be read or parsed,
 * or holds no boolean allowWithoutAsking, fails closed (false, asking first) with the owner's one warning per trouble.
 * allowWithoutAsking and askingFirst answer through the same read.
 */
export function contextApprovalInForce(file: string = contextApprovalPath()): ContextApprovalInForce {
  const state = readState(file);
  if (state.trouble) failClosed(file, state.trouble);
  return { "general.context-approval": inForce(GENERAL["general.context-approval"], { doc: state.doc }) };
}

export function allowWithoutAsking(file: string = contextApprovalPath()): boolean {
  return contextApprovalInForce(file)["general.context-approval"].value;
}

/** Whether new chats ask first (the switch is off). */
export const askingFirst = (): boolean => !allowWithoutAsking();

export function setAllowWithoutAsking(on: boolean): void {
  const file = contextApprovalPath();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ allowWithoutAsking: on }, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}
