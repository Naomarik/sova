// How a chat's own process asks its server for a mode tool's pass (server/extension-pass.ts), and says the call ended:
// set by the process (server/chat-runtime/host.ts), read where the tools run. Unset (no server): no pass.
import type { ChatAsks } from "../shared/chat-runtime-wire";

export type ToolPass = NonNullable<ChatAsks["extension.pass"]["result"]>;
export interface ExtensionPassPort {
  /** Null: no server, the extension off, or it has no program. */
  pass(ext: string, callMs: number): Promise<ToolPass | null>;
  done(pass: string): void;
}
const none: ExtensionPassPort = { pass: async () => null, done: () => {} };
let port = none;
export const setExtensionPassPort = (p: ExtensionPassPort | null): void => {
  port = p ?? none;
};
export const extensionPassPort = (): ExtensionPassPort => port;
