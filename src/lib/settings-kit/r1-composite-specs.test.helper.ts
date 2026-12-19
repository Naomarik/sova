// The data of R1's composite fixture (r1-composite.test.helper.tsx draws it): forms whose settings are all composites,
// their parts and their check. Plain TypeScript, so a test imports it without compiling the editors.
import { PUBLIC_URL_RULE, SHARE_PORT_RULE } from "../../../shared/public-links-limits";
import type { FormRead, FormSpec, PartSpec, WriteAnswer } from "../../../shared/settings-kit";

type Gateway = Record<string, unknown> | null;
type Trust = Record<string, unknown>;

export const GW = "public-links.gateway";
export const TRUST = "extensions.link-trust";
export const URL_PART: PartSpec<Gateway, string> = { key: "publicUrl", label: "Public address", kind: "text", rule: PUBLIC_URL_RULE };
export const PORT_PART: PartSpec<Gateway, number> = { key: "port", label: "Local port", kind: "number", rule: SHARE_PORT_RULE };
export const BROWSER_PART: PartSpec<Trust, boolean> = { key: "browser", label: "Browser", kind: "switch" };
/** The forms' check across a composite's parts: one sentence, refused by the server in the same words. */
export const LAST_PORT = "The gateway can't take the last port.";

export const COMPOSITE_WORDS = { readFailed: "Couldn't read the gateway." };

const unread = async (): Promise<FormRead<any>> => {
  throw new Error("r1 composite fixture: the render check reads in memory");
};
const unwritten = async (): Promise<WriteAnswer<any>> => {
  throw new Error("r1 composite fixture: the render check writes in memory");
};

/** A staged form holding one composite, with a check across its parts. */
export const GATEWAY_SPECS: readonly FormSpec<any>[] = [
  {
    screen: "public-links",
    label: "Gateway",
    save: "staged",
    settings: [GW],
    read: unread,
    write: unwritten,
    check: (next: Record<string, Gateway>) => ((next[GW] as { port?: number } | null)?.port === SHARE_PORT_RULE.max ? LAST_PORT : null),
  },
];

/** An immediate form holding one composite: a part's change saves at once. */
export const TRUST_SPECS: readonly FormSpec<any>[] = [{ screen: "extensions", label: "Link trust", save: "immediate", settings: [TRUST], read: unread, write: unwritten }];
