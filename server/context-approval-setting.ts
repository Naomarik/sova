import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateRoot } from "./state-root";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { GENERAL } from "../shared/settings/general";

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
function failClosed(why: string): false {
  if (why !== warned) {
    warned = why;
    console.warn(`[context-approval] ${contextApprovalPath()}: ${why}; asking first until it is fixed or set again in Settings → General.`);
  }
  return false;
}

export type ContextApprovalInForce = InForceOf<"general.context-approval">;

/**
 * The store's one read point (rule R3): New context files and skills start on, its value in force, what is stored and
 * why, by the shared in-force rule over its declaration, read afresh from the file at every call. No file: on (the
 * default). A file that can't be read, isn't JSON or holds no boolean fails closed (asking first); one warning is
 * logged per distinct trouble, as before.
 */
export function contextApprovalInForce(): ContextApprovalInForce {
  let doc: unknown;
  let why: string | null = null;
  try {
    const text = readFileSync(contextApprovalPath(), "utf8");
    try {
      const v = JSON.parse(text) as { allowWithoutAsking?: unknown } | null;
      doc = v !== null && typeof v === "object" ? v : {};
      if (typeof v?.allowWithoutAsking !== "boolean") why = "no allowWithoutAsking true or false in it";
      else warned = "";
    } catch {
      doc = {};
      why = "not JSON";
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      doc = undefined;
      warned = "";
    } else {
      doc = {};
      why = `unreadable (${err instanceof Error ? err.message : String(err)})`;
    }
  }
  if (why !== null) failClosed(why);
  return { "general.context-approval": inForce(GENERAL["general.context-approval"], { doc }) };
}

export function allowWithoutAsking(): boolean {
  return contextApprovalInForce()["general.context-approval"].value;
}

/** Whether new chats ask first (the switch is off). */
export const askingFirst = (): boolean => !contextApprovalInForce()["general.context-approval"].value;

export function setAllowWithoutAsking(on: boolean): void {
  const file = contextApprovalPath();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ allowWithoutAsking: on }, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}
