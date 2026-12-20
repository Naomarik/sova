// Settings → MCP Servers' R1 module, test-side only (the pattern of src/lib/extensions-r1.test.helper.tsx): it
// re-exports the screen's words, view factory and editor factory, and holds the R1 named states (MCP_STATES) over
// the DOM-free live factory (createMcpServersLive) and the snapshots of src/lib/mcp-servers-states.test.helper.ts.
// No fixture or state ships in the app chunk. src/lib/settings-kit-r1-mcp-servers.test.ts points R1 at this module.
import type { FormBinding, SettingOnlyId, Transport } from "../../shared/settings-kit";
import { ADD_NAME_PART, signInAddressPart } from "./mcp-servers-parts";
import { createMcpServersLive, type AddState, type McpServersLive, type RowUi, type SignInState } from "./mcp-servers-screen";
import { addressRow, sampleRow, serversOf } from "./mcp-servers-states.test.helper";
import { plainCells } from "./settings-kit/cells";
import type { R1Bindings, R1State, R1States } from "./settings-kit/r1.test.helper";

export { makeMcpEditors, makeMcpViews, MCP_WORDS } from "../components/McpSettings";
import { makeMcpEditors, makeMcpViews } from "../components/McpSettings";

/** A check that hangs (for the checking state's running ButtonRow), and a finish that hangs (the signing-in state); every other call fails like an offline server. */
let hangCheck = false;
let hangFinish = false;
const transport: Transport = async (path, init) => {
  if (hangCheck && init?.method === "POST" && path.endsWith("/check")) return new Promise<Response>(() => {});
  if (hangFinish && init?.method === "POST" && path.endsWith("/sign-in/address")) return new Promise<Response>(() => {});
  throw new TypeError("Failed to fetch");
};

/** One fresh live screen over stand-ins: the factory the component also uses, with plain cells. */
function snapshotLive(): McpServersLive {
  return createMcpServersLive({
    transport,
    cells: plainCells,
    fetchServers: async () => serversOf([]),
    every: () => () => {},
    openBlank: () => null,
  });
}

/** The one screen R1 builds over plain cells: each named state resets it and sets its standing. */
const r1Live = snapshotLive();
export const MCP_VIEWS = makeMcpViews(r1Live.source);
export const MCP_EDITORS = makeMcpEditors(r1Live.source);

const formWith = <I extends SettingOnlyId>(forms: readonly FormBinding<any>[], id: I): FormBinding<I> => {
  const f = forms.find((x) => (x.spec.settings as readonly string[]).includes(id));
  if (!f) throw new Error(`mcp r1: no form holds ${id}`);
  return f as unknown as FormBinding<I>;
};

const state = (shows: readonly string[], setup: (forms: readonly FormBinding<any>[]) => void | R1Bindings | Promise<void | R1Bindings>): R1State => ({
  shows,
  async enter({ forms }): Promise<R1Bindings> {
    r1Live.reset();
    hangCheck = false;
    hangFinish = false;
    return (await setup(forms)) ?? {};
  },
});

/** A state over one server card's snapshot. */
const card = (
  shows: readonly string[],
  row: ReturnType<typeof sampleRow>,
  opts: { opened?: boolean; ui?: Partial<RowUi>; signIn?: SignInState; forms?: (forms: readonly FormBinding<any>[]) => void } = {},
): R1State =>
  state(shows, (forms) => {
    r1Live.noteAnswer(serversOf([row]));
    if (opts.opened || opts.ui) r1Live.patchRow(row.id, { ...(opts.opened ? { opened: true } : {}), ...opts.ui });
    if (opts.signIn) r1Live.setSignIn(opts.signIn);
    opts.forms?.(forms);
  });

/** A state over the Add/Edit form's snapshot. */
const forming = (
  shows: readonly string[],
  add: AddState,
  opts: { rows?: ReturnType<typeof sampleRow>[]; name?: string; addError?: string; nameError?: string; forms?: (forms: readonly FormBinding<any>[]) => void } = {},
): R1State =>
  state(shows, (forms) => {
    r1Live.noteAnswer(serversOf(opts.rows ?? []));
    r1Live.setAdd(add);
    if (opts.addError) r1Live.setAddError(opts.addError);
    if (opts.nameError) r1Live.setNameError(opts.nameError);
    if (opts.name !== undefined) formWith(forms, "mcp-servers.servers").part("mcp-servers.servers", ADD_NAME_PART).input(opts.name);
    opts.forms?.(forms);
  });

const connected = sampleRow();
const waitingRow = sampleRow({
  state: "waiting",
  changed: false,
  tools: [],
  secrets: [{ name: "API_TOKEN", saved: false }],
  entry: { version: "v1", runs: "node alpha.js", values: ["API_TOKEN"], secrets: ["API_TOKEN"], unpinned: true },
});
const addressWaiting = addressRow({
  state: "waiting",
  changed: false,
  tools: [],
  secrets: [],
  entry: { version: "v2", address: "https://mcp.example/sse", values: [], secrets: [], unpinned: false },
});
const failedRow = sampleRow({
  state: "failed",
  newChats: false,
  tools: [],
  secrets: [],
  lastCheck: { at: 1_700_000_000_000, ok: false },
  errors: [
    { line: "boom: no key" },
    { line: "sandbox said no", chat: "chat-a", where: "sandbox" },
    { line: "write refused", chat: "worker-a", where: "write-only" },
    { line: "plain chat line", chat: "chat-b" },
  ],
});
const noCheckRow = sampleRow({ state: "no-check", tools: [], secrets: [], lastCheck: undefined });
const offRow = sampleRow({ state: "off", newChats: false, tools: [], secrets: [] });
const signInNeeded = addressRow({ state: "needs-sign-in" });
const reservedRow = sampleRow({ name: "sova", refused: { why: "reserved" }, secrets: [], tools: [] });
const unusableRow = sampleRow({ refused: { why: "unusable", names: ["FOO_BAD"] }, secrets: [], tools: [] });
const refusedSecretRow = sampleRow({ state: "failed", refused: { why: "bad-value", names: ["API_TOKEN"] }, secrets: [{ name: "API_TOKEN", saved: false }], tools: [] });
const replacedRow = sampleRow({ replacedIn: [{ project: "app", projectId: "prj1", name: "beta" }] });
const savingSecretRow = sampleRow({ secrets: [{ name: "API_TOKEN", saved: false }], tools: [] });
const replacingSecretRow = sampleRow({ secrets: [{ name: "API_TOKEN", saved: true }], tools: [] });

const signInAt = (over: Partial<SignInState> = {}): SignInState => ({
  rowId: "sentry",
  flow: { state: "waiting", url: "https://signin.example/authorize" },
  error: null,
  sending: false,
  ...over,
});

export const MCP_STATES: R1States = {
  // The empty list (MCP-005) and the head's Add Server button (MCP-002).
  "mcp-servers.servers#empty": state(["frame:mcp-servers#empty", "mcp-servers.servers#add"], () => {
    r1Live.noteAnswer(serversOf([]));
  }),
  // The Add/Edit form, adding by Address (MCP-007, MCP-009…MCP-019, MCP-021, MCP-022).
  "mcp-servers.servers#adding": forming(
    [
      "mcp-servers.servers",
      "mcp-servers.servers#form",
      "mcp-servers.servers#form-keys",
      "mcp-servers.servers#by-address",
      "mcp-servers.servers#by-command",
      "mcp-servers.servers#by-paste",
      "mcp-servers.servers#cancel",
      "mcp-servers.add-server",
      "mcp-servers.secrets",
    ],
    { step: "form", mode: "add", way: "address" },
  ),
  "mcp-servers.servers#adding-command": forming(["mcp-servers.servers#by-command"], { step: "form", mode: "add", way: "command" }),
  "mcp-servers.servers#adding-paste": forming(["mcp-servers.servers#by-paste", "mcp-servers.servers#paste-name"], { step: "form", mode: "add", way: "paste" }),
  "mcp-servers.servers#editing": forming(
    ["mcp-servers.servers#form", "mcp-servers.edit-server", "mcp-servers.servers#cancel"],
    { step: "form", mode: "edit", way: "command", editing: connected },
    { rows: [connected] },
  ),
  "mcp-servers.servers#name-taken": forming(["mcp-servers.servers#name-taken"], { step: "form", mode: "add", way: "address" }, { rows: [connected], name: "alpha" }),
  "mcp-servers.servers#server-error": forming(["mcp-servers.servers#problems"], { step: "form", mode: "add", way: "address" }, { addError: "Give the server's address, starting with https://." }),
  "mcp-servers.servers#result": forming(["mcp-servers.servers#close"], { step: "result", row: connected }),

  // The waiting card: its line, the facts it shows with Approve, and Approve itself (MCP-036…MCP-042).
  "mcp-servers.approve#waiting": card(
    [
      "mcp-servers.servers#row",
      "mcp-servers.approve#waiting",
      "mcp-servers.approve#confirm",
      "mcp-servers.servers#runs",
      "mcp-servers.servers#values",
      "mcp-servers.secrets#names",
      "mcp-servers.servers#unpinned",
      "mcp-servers.approve",
    ],
    waitingRow,
    { opened: true },
  ),
  "mcp-servers.servers#address-waiting": card(["mcp-servers.servers#address", "mcp-servers.approve#confirm"], addressWaiting, { opened: true }),
  "mcp-servers.approve#changed": card(["mcp-servers.approve#confirm", "mcp-servers.approve"], sampleRow({ ...waitingRow, changed: true }), { opened: true }),

  // The other states: off, no check, connected, checking, failed, needs sign-in (MCP-027…MCP-031, MCP-043…MCP-051).
  "mcp-servers.new-chats#off": card(["mcp-servers.new-chats#off", "mcp-servers.new-chats"], offRow, { opened: true }),
  "mcp-servers.check#none-yet": card(["mcp-servers.check#none-yet", "mcp-servers.check"], noCheckRow, { opened: true }),
  "mcp-servers.check#connected": card(
    [
      "mcp-servers.servers#row",
      "mcp-servers.check#connected",
      "mcp-servers.tools",
      "mcp-servers.tools#list",
      "mcp-servers.secrets",
      "mcp-servers.secrets#names",
      "mcp-servers.secrets#saved",
      "mcp-servers.secrets#replace",
      "mcp-servers.remove-secret",
      "mcp-servers.check#errors",
      "mcp-servers.check#no-errors",
      "mcp-servers.check",
      "mcp-servers.servers#edit",
      "mcp-servers.remove-server",
      "mcp-servers.new-chats",
    ],
    connected,
    { opened: true },
  ),
  "mcp-servers.check#checking": {
    shows: ["mcp-servers.check"],
    async enter(): Promise<R1Bindings> {
      r1Live.reset();
      hangCheck = true;
      const row = sampleRow({ checking: true, tools: [], secrets: [] });
      r1Live.noteAnswer(serversOf([row]));
      r1Live.patchRow(row.id, { opened: true });
      const binding = r1Live.source.checkAction(row);
      void binding.press(() => Promise.resolve(true));
      return { actions: { "mcp-servers.check": binding } };
    },
  },
  "mcp-servers.check#failed": card(["mcp-servers.check#failed", "mcp-servers.check#errors", "mcp-servers.check"], failedRow, { opened: true }),
  "mcp-servers.sign-ins#needed": card(["mcp-servers.sign-ins#needed", "mcp-servers.sign-ins#sign-in"], signInNeeded),

  // The sign-in dialog (MCP-064…MCP-070), drawn inside the card.
  "mcp-servers.sign-ins#dialog": card(
    ["mcp-servers.sign-ins#keys", "mcp-servers.sign-ins", "mcp-servers.sign-ins#about", "mcp-servers.sign-ins#cancel", "mcp-servers.sign-ins#open-page", "mcp-servers.sign-ins#finish"],
    addressRow(),
    { opened: true, signIn: signInAt() },
  ),
  "mcp-servers.sign-ins#signing-in": {
    shows: ["mcp-servers.sign-ins#finish", "mcp-servers.sign-ins"],
    async enter({ forms }): Promise<R1Bindings> {
      r1Live.reset();
      hangCheck = false;
      hangFinish = true;
      const sentry = addressRow();
      r1Live.noteAnswer(serversOf([sentry]));
      r1Live.patchRow(sentry.id, { opened: true });
      r1Live.setSignIn(signInAt());
      formWith(forms, "mcp-servers.sign-ins").part("mcp-servers.sign-ins", signInAddressPart(sentry.id)).input("https://signin.example/return");
      const binding = r1Live.source.finishAction(sentry);
      void binding.press(() => Promise.resolve(true));
      return { actions: { "mcp-servers.sign-ins#finish": binding } };
    },
  },
  "mcp-servers.sign-ins#failed": card(["mcp-servers.sign-ins#failed", "mcp-servers.sign-ins"], addressRow(), {
    opened: true,
    signIn: signInAt({ flow: { state: "failed", error: "Sign-in was refused by the server." }, error: "Sign-in was refused by the server." }),
  }),

  // Secrets and refusals (MCP-056…MCP-063): a missing secret's masked box, Replace's blank box, and the warnings.
  "mcp-servers.secrets#replacing": card(["mcp-servers.secrets", "mcp-servers.secrets#names", "mcp-servers.secrets#save"], savingSecretRow, { opened: true }),
  "mcp-servers.secrets#cancel": card(["mcp-servers.secrets#cancel", "mcp-servers.secrets#save", "mcp-servers.secrets"], replacingSecretRow, {
    opened: true,
    ui: { replacing: ["API_TOKEN"] },
  }),
  "mcp-servers.secrets#refused": card(["mcp-servers.secrets#refused"], refusedSecretRow, { opened: true }),
  "mcp-servers.servers#unusable": card(["mcp-servers.servers#unusable"], unusableRow),
  "mcp-servers.servers#reserved": card(["mcp-servers.servers#reserved-name"], reservedRow),
  "mcp-servers.servers#replaced": card(["mcp-servers.servers#replaced-in-project"], replacedRow),
  "mcp-servers.servers#action-failed": card(["mcp-servers.servers#action-failed", "mcp-servers.servers#row"], connected, {
    opened: true,
    ui: { error: "The server didn't answer." },
  }),
  // Kit's confirm (item 65) lives on the binding: pressing Remove with an ask that doesn't answer yet opens it.
  "mcp-servers.remove-server#confirm": {
    shows: ["mcp-servers.remove-server#confirm", "mcp-servers.remove-server#confirm-button", "mcp-servers.remove-server#keep", "mcp-servers.remove-server"],
    enter(): R1Bindings {
      r1Live.reset();
      r1Live.noteAnswer(serversOf([connected]));
      r1Live.patchRow(connected.id, { opened: true });
      const binding = r1Live.source.removeAction(connected);
      void binding.press(() => new Promise(() => {}));
      return { actions: { "mcp-servers.remove-server": binding } };
    },
  },
  // Kept LAST: R1 renders the page again after the named states over a fresh screen with no standing, as the screen
  // is before any list answer and with the Add/Edit form closed.
  "mcp-servers.servers#closed": state([], () => {}),
};

/** Views and editors over the one R1 screen: the kit's own read / reading / read-failed renders see its standing. */
export const MCP_R1_VIEWS = MCP_VIEWS;
export const MCP_R1_EDITORS = MCP_EDITORS;
