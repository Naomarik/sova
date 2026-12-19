/**
 * Settings → MCP Servers' parts and per-row value shapes (shared/settings-kit/field.ts `PartSpec`), pure and DOM-free.
 *
 * The declarations (shared/settings/mcp-servers.ts) name each per-server setting once: `mcp-servers.new-chats` is a
 * switch, `mcp-servers.tools` a list of tool names, `mcp-servers.secrets` and `mcp-servers.sign-ins` secret text. The
 * screen draws one control per server row (one New Chats switch, one Use {tool} switch per tool, one masked Value of
 * {name} box per required secret, one sign-in address box per dialog). The switches' values are per-row records keyed
 * by row (and tool name) and the write diffs them against the fresh read, patching each changed row; the secret and
 * sign-in boxes are write-only parts whose typed text never enters the form's values (Save Secret and Finish Sign-In
 * send their own routes).
 *
 * `mcp-servers.servers` is the screen's composite (MCP-007's Add/Edit form): its parts are the form's boxes (Name,
 * Address, Command, Paste from Another Tool, Secret's Name, Secret); its value is the draft those boxes hold, kept by
 * the Add/Edit editor in its own immediate form so card saves never touch it.
 *
 * The defaults the read checker (R1) gives every setting are the declarations' (`[]`, `true`, `""`); each part's read
 * accepts them as an empty record, so an unread/default form draws every switch and box without a crash.
 */
import type { PartSpec } from "../../shared/settings-kit";
import type { Rule } from "../../shared/form-rules";
import { SECRET_NAME_RULE, SERVER_NAME_RULE } from "../../shared/mcp-limits";

/** The Add/Edit form's draft: what each part of mcp-servers.servers reads and writes. */
export interface AddDraft {
  name: string;
  address: string;
  command: string;
  paste: string;
  secretName: string;
  secret: string;
}

export const EMPTY_ADD_DRAFT: Readonly<AddDraft> = { name: "", address: "", command: "", paste: "", secretName: "", secret: "" };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A whole value as a record of its per-row parts (the declaration's default reads as the empty record). */
export const recordOf = (whole: unknown): Record<string, unknown> => (isRecord(whole) ? whole : {});

/** The draft the composite's parts read and write: R1's default `[]` reads as an empty draft. */
export function draftOf(whole: unknown): AddDraft {
  const o = isRecord(whole) ? (whole as Partial<AddDraft>) : {};
  return {
    name: typeof o.name === "string" ? o.name : "",
    address: typeof o.address === "string" ? o.address : "",
    command: typeof o.command === "string" ? o.command : "",
    paste: typeof o.paste === "string" ? o.paste : "",
    secretName: typeof o.secretName === "string" ? o.secretName : "",
    secret: typeof o.secret === "string" ? o.secret : "",
  };
}

/** A paste box can hold a whole pasted entry (a long JSON document), and the kit draws a long text box from 1000. */
export const PASTE_RULE: Rule = { kind: "text", label: "Paste from Another Tool", max: 20_000 };

function addPart<K extends keyof AddDraft>(
  key: K,
  label: string,
  labelRule?: Rule,
  secret = false,
): PartSpec<unknown[], string> {
  return {
    key,
    label,
    kind: "text",
    ...(labelRule ? { rule: labelRule } : {}),
    ...(secret ? { secret: true as const } : {}),
    read: (whole) => draftOf(whole)[key],
    toValue: (whole, value) => ({ ...EMPTY_ADD_DRAFT, ...draftOf(whole), [key]: value }) as unknown as unknown[],
  };
}

/** The Add/Edit form's boxes, parts of the `mcp-servers.servers` composite (gate G3). */
export const ADD_NAME_PART = addPart("name", "Name", SERVER_NAME_RULE);
export const ADD_ADDRESS_PART = addPart("address", "Address");
export const ADD_COMMAND_PART = addPart("command", "Command");
export const ADD_SECRET_NAME_PART = addPart("secretName", "Secret's Name", SECRET_NAME_RULE);
export const ADD_SECRET_PART = addPart("secret", "Secret", undefined, true);
/** Paste is multi-line (a long text box) and nonblank when submitting. */
export const ADD_PASTE_PART: PartSpec<unknown[], string> = {
  ...addPart("paste", "Paste from Another Tool", PASTE_RULE),
};

/** Per-row part key helpers: `<row id>|<encoded name>`, so each row's box or switch is its own part. */
export const rowPartKey = (rowId: string, name?: string): string => (name === undefined ? rowId : `${rowId}|${encodeURIComponent(name)}`);
export function splitRowPartKey(key: string): { rowId: string; name?: string } {
  const at = key.indexOf("|");
  if (at < 0) return { rowId: key };
  return { rowId: key.slice(0, at), name: decodeURIComponent(key.slice(at + 1)) };
}

const newChatsSpecs = new Map<string, PartSpec<boolean, boolean>>();
/** One server row's New Chats switch: a part of `mcp-servers.new-chats` over the record keyed by row id. */
export function newChatsPart(rowId: string): PartSpec<boolean, boolean> {
  let spec = newChatsSpecs.get(rowId);
  if (!spec) {
    spec = {
      key: rowId,
      label: "New Chats",
      kind: "switch",
      read: (whole) => {
        const rec = recordOf(whole);
        const v = rec[rowId];
        return typeof v === "boolean" ? v : whole === true;
      },
      toValue: (whole, on) => ({ ...recordOf(whole), [rowId]: on }) as unknown as boolean,
    };
    newChatsSpecs.set(rowId, spec);
  }
  return spec;
}

const toolSpecs = new Map<string, PartSpec<string[], boolean>>();
/**
 * One tool's Use {tool} switch: a part of `mcp-servers.tools` over the per-row record `Record<rowId, string[]>`
 * (each row's switched-off tool names, the declaration's stored shape keyed by row id, as Kit item 84's per-row
 * R2 reads it). On = the tool is not in that row's off list.
 */
export function toolPart(rowId: string, toolName: string): PartSpec<string[], boolean> {
  const key = rowPartKey(rowId, toolName);
  let spec = toolSpecs.get(key);
  if (!spec) {
    spec = {
      key,
      label: `Use ${toolName}`,
      kind: "switch",
      read: (whole) => {
        const rec = recordOf(whole);
        const off = rec[rowId];
        if (Array.isArray(off)) return !off.includes(toolName);
        return true;
      },
      toValue: (whole, on) => {
        const rec = recordOf(whole);
        const off = Array.isArray(rec[rowId]) ? [...(rec[rowId] as string[])] : [];
        const next = on ? off.filter((n) => n !== toolName) : off.includes(toolName) ? off : [...off, toolName];
        return { ...rec, [rowId]: next } as unknown as string[];
      },
    };
    toolSpecs.set(key, spec);
  }
  return spec;
}

const secretSpecs = new Map<string, PartSpec<string, string>>();
/**
 * One required secret's masked Value of {name} box: a part of `mcp-servers.secrets` whose typed text is ephemeral, as
 * the sign-in address box is. Typing into it never changes the form's values and never makes the form dirty: only
 * Save Secret sends the value (its own PUT), so no other save on the screen can carry it (Desk 3 P1).
 */
export function secretPart(rowId: string, name: string): PartSpec<string, string> {
  const key = rowPartKey(rowId, name);
  let spec = secretSpecs.get(key);
  if (!spec) {
    spec = {
      key,
      label: `Value of ${name}`,
      kind: "text",
      secret: true,
      read: () => "",
      // The value is write-only: typing it must not make the form dirty or save anything.
      toValue: (whole) => whole ?? "",
    };
    secretSpecs.set(key, spec);
  }
  return spec;
}

const signInSpecs = new Map<string, PartSpec<string, string>>();
/** A sign-in dialog's Address from the browser box: typed text held by the part, never a stored value. */
export function signInAddressPart(rowId: string): PartSpec<string, string> {
  let spec = signInSpecs.get(rowId);
  if (!spec) {
    spec = {
      key: rowPartKey(rowId, "sign-in"),
      label: "Address from the browser",
      kind: "text",
      read: () => "",
      // The address is ephemeral: typing it must not make the form dirty or save anything.
      toValue: (whole) => whole ?? "",
    };
    signInSpecs.set(rowId, spec);
  }
  return spec;
}
