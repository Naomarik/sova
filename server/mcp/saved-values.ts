// Saved secrets: `<state root>/secrets/mcp/` (0700), one file (0600) per value, the whole file
// the value, which is what the Overseer's redactor reads (server/overseer-redact.ts). A secret belongs to its row:
// a computer server, or a project's server, every checkout of the project sharing it. So a repository can't reach
// another's by naming it. Nothing here answers a value but the read point, `mcpSecretInForce` (and `readSecret`, the
// same read of what is saved), which only a start or a Check calls.
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateRoot } from "../state-root";
import { MCP_SERVERS } from "../../shared/settings/mcp-servers";
import { inForce } from "../../shared/settings/in-force";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import type { McpOwner } from "./trust";

export const mcpSecretsDir = () => join(stateRoot(), "secrets", "mcp");

const prefixOf = (owner: McpOwner, server: string) =>
  createHash("sha256").update(`${owner.kind === "computer" ? "computer" : `project:${owner.projectId}`}\0${server}`).digest("hex").slice(0, 32);
const fileOf = (owner: McpOwner, server: string, name: string) => join(mcpSecretsDir(), `${prefixOf(owner, server)}.${name}`);

export type McpSecretInForce = InForceOf<"mcp-servers.secrets">;

/**
 * The one read point of a row's saved secret (rule R3): the value a start fills in, what is saved and why, by the
 * shared in-force rule over its declaration, read afresh at every call. A saved value is stored (the whole file, as
 * written); with none saved, a computer server's entry takes the environment variable of that name (why "inherited",
 * from the variable); a project's server takes nothing from the environment; else none (why "default", the value "").
 * The value is the secret itself: it never leaves the server (a row carries only whether one is saved).
 */
export function mcpSecretInForce(owner: McpOwner, server: string, name: string, env: NodeJS.ProcessEnv = process.env): McpSecretInForce {
  let doc: string | undefined;
  try {
    doc = readFileSync(fileOf(owner, server, name), "utf8");
  } catch {
    doc = undefined; // none saved
  }
  const fromEnv = owner.kind === "computer" ? env[name] : undefined;
  return {
    "mcp-servers.secrets": inForce(MCP_SERVERS["mcp-servers.secrets"], {
      doc,
      parse: (raw) => (typeof raw === "string" ? raw : undefined),
      ...(fromEnv !== undefined ? { inherited: { value: fromEnv, from: name } } : {}),
    }),
  };
}

/** The value a start fills in for `name`: the read point's, or undefined when none stands (nothing saved, nothing inherited). */
export function secretValue(owner: McpOwner, server: string, name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const s = mcpSecretInForce(owner, server, name, env)["mcp-servers.secrets"];
  return s.why === "default" ? undefined : s.value;
}

/** What is saved for `name`, or undefined: the read point's stored value. */
export const readSecret = (owner: McpOwner, server: string, name: string): string | undefined => mcpSecretInForce(owner, server, name, {})["mcp-servers.secrets"].stored;

export const hasSecret = (owner: McpOwner, server: string, name: string): boolean => readSecret(owner, server, name) !== undefined;

export function saveSecret(owner: McpOwner, server: string, name: string, value: string): void {
  const dir = mcpSecretsDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const file = fileOf(owner, server, name);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, value, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export const removeSecret = (owner: McpOwner, server: string, name: string): void => rmSync(fileOf(owner, server, name), { force: true });

export function removeServerSecrets(owner: McpOwner, server: string): void {
  const prefix = `${prefixOf(owner, server)}.`;
  let names: string[] = [];
  try {
    names = readdirSync(mcpSecretsDir());
  } catch {
    return;
  }
  for (const n of names) if (n.startsWith(prefix)) rmSync(join(mcpSecretsDir(), n), { force: true });
}

/** Every saved value of a server, to take out of an error line. */
export function secretValues(owner: McpOwner, server: string): string[] {
  const prefix = `${prefixOf(owner, server)}.`;
  let names: string[] = [];
  try {
    names = readdirSync(mcpSecretsDir());
  } catch {
    return [];
  }
  return names.filter((n) => n.startsWith(prefix)).flatMap((n) => {
    try {
      return [readFileSync(join(mcpSecretsDir(), n), "utf8")];
    } catch {
      return [];
    }
  });
}

/** `text` with each value gone. */
export function withoutSecrets(text: string, values: readonly string[]): string {
  let out = text;
  for (const v of [...values].filter(Boolean).sort((a, b) => b.length - a.length)) out = out.split(v).join("[secret]");
  return out;
}
