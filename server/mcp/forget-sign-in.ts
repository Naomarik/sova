// A server's sign-in in pi's `mcp-auth.json` (`<namespace>|<url>`, quirk P33). Remove takes it, and an Edit that
// moves the server takes the old address's. The file stays the owner's alone: pi's OAuth store writes it on a
// sign-in (the Check's child) and Sova reads and removes entries through the one read point below.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inForce } from "../../shared/settings/in-force";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { MCP_SERVERS } from "../../shared/settings/mcp-servers";
import { agentRoot } from "../state-root";
import type { McpEntry } from "./config";

const authPath = () => join(agentRoot(), "mcp-auth.json");

/** pi's key for this server's sign-in at this address. */
function keyOf(e: McpEntry): string | undefined {
  try {
    return e.url ? `mcp__${e.name.replace(/-/g, "_")}|${String(new URL(e.url))}` : undefined;
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The file's document as pi writes it: an object of sign-ins. Absent, unreadable or any other shape: none. */
function readAuth(file = authPath()): Record<string, unknown> {
  try {
    const doc: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(doc) ? doc : {};
  } catch {
    return {};
  }
}

export type McpSignInInForce = InForceOf<"mcp-servers.sign-ins">;

/**
 * The one read point of an MCP server's sign-in (rule R3): the sign-in pi keeps for this server at this address, what
 * is stored and why, by the shared in-force rule over its declaration, read afresh at every call. The value is the
 * stored entry as text (a secret: never shown on the wire or in the row); no sign-in is the default, "". pi writes it
 * on a sign-in; Sova only reads it (hasSignIn) and forgets it (forgetSignIn).
 */
export function mcpSignInInForce(e: McpEntry, file = authPath()): McpSignInInForce {
  const key = keyOf(e);
  return {
    "mcp-servers.sign-ins": inForce(MCP_SERVERS["mcp-servers.sign-ins"], {
      doc: readAuth(file),
      parse: (raw) => {
        if (!key || !isRecord(raw) || !Object.hasOwn(raw, key)) return undefined;
        return JSON.stringify(raw[key]);
      },
    }),
  };
}

/** A sign-in is kept for this server at this address: the read point's stored case. */
export function hasSignIn(e: McpEntry): boolean {
  return mcpSignInInForce(e)["mcp-servers.sign-ins"].why === "stored";
}

export function forgetSignIn(e: McpEntry): void {
  const key = keyOf(e);
  const doc = readAuth();
  if (!key || !Object.hasOwn(doc, key)) return;
  delete doc[key];
  const path = authPath();
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}
