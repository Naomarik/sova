/**
 * Settings → MCP Servers, proven (shared/settings/mcp-servers.ts), on this computer's list in the scratch agent dir.
 * Saved the way the screen saves: Add and Check (POST /api/mcp/servers), Save and Check (PUT /api/mcp/rows/<id>),
 * Remove (DELETE /api/mcp/rows/<id>), a row's switches (PATCH /api/mcp/rows/<id>), Save Secret
 * (PUT /api/mcp/rows/<id>/secrets/<name>). A Check's child process is the outer port: a recording stand-in
 * (server/mcp/check.ts setMcpCheckerForTests) hears what the Check would run (its command and values, filled as
 * the child gets them) and answers with the program's tools. The places:
 * - new-chats: the list a chat takes at its first message (server/mcp/chat.ts chatListFor, as a chat's process asks the
 *   server), in a folder outside every project;
 * - mcp: a Check (server/mcp/check.ts checkServer): what it runs;
 * - open-chats: a chat's start of a server runs its program (server/mcp/transport.ts StdioServer spawns it), so that
 *   follower waits for the integration tier; Approve and Remove Secret are proven at the start's own check
 *   (server/mcp/resolve.ts readyToRun), which a start makes first.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { StoreFiles } from "../store-io.test.helper";
import { json } from "../harness.test.helper";
import { rowId } from "../../mcp/ids";

const COMPUTER = { kind: "computer" } as const;
/** The tools every proof server's program offers when a Check asks. */
const TOOLS = ["read_notes", "write_notes"];
/** The server the rows' switches are proven on, and the one whose secret is. */
const ALPHA = { name: "alpha", command: "node alpha.js" };
const BETA = { name: "beta", command: "node beta.js" };
/** beta's row id as server/mcp/ids.ts rowId makes it for a server of this computer: its route's own path. */
const BETA_ID = Buffer.from(JSON.stringify(["c", BETA.name])).toString("base64url");
const SECRET = "BETA_TOKEN";

/** What each Check ran, as the child would have been handed it. */
let runs: { name: string; argv: string; env: Record<string, string> }[] = [];

const ids = () => import("../../mcp/ids");
const idOf = async (name: string): Promise<string> => (await ids()).rowId({ owner: COMPUTER, name });
const listed = async (): Promise<string[]> => (await import("../../mcp/config")).readComputerList().entries.map((e) => e.name);

/** The world: the Check's stand-in installed; the files the proof opens named (computed from their documented layout). */
export async function mcpWorld(env: ProofEnv): Promise<Partial<StoreFiles>> {
  const { setMcpCheckerForTests } = await import("../../mcp/check");
  setMcpCheckerForTests(async (ready) => {
    runs.push({ name: ready.entry.name, argv: [ready.entry.command, ...(ready.entry.args ?? [])].join(" "), env: { ...ready.entry.env } });
    return { ok: true, record: { protocolVersion: "2025-06-18", serverInfo: { name: ready.entry.name, version: "1" }, tools: TOOLS.map((name) => ({ name, inputSchema: { type: "object" } })) } };
  });
  mkdirSync(chatFolder(env), { recursive: true });
  const hex = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);
  return { slots: { "row key": hex(`computer\0${ALPHA.name}`), "row prefix": hex(`computer\0${BETA.name}`), name: SECRET } };
}
export async function stopMcpWorld(): Promise<void> {
  (await import("../../mcp/check")).setMcpCheckerForTests(undefined);
}

const chatFolder = (env: ProofEnv) => join(env.agentDir, "proof-mcp-chat");
/** The list a new chat in a folder outside every project takes at its first message. */
async function newChatList(env: ProofEnv) {
  const { chatListFor } = await import("../../mcp/chat");
  const list = await chatListFor({ path: join(env.agentDir, "proof-mcp-chat.jsonl"), cwd: chatFolder(env), sandboxOn: false, offMcp: [], onMcp: [] });
  return list?.servers ?? [];
}
/** A Check of each named server now: what it ran ("name: command", values aside), sorted. */
async function checked(names: readonly string[]): Promise<string[]> {
  const { checkServer } = await import("../../mcp/check");
  runs = [];
  for (const n of names) await checkServer(COMPUTER, n);
  return runs.map((r) => `${r.name}: ${r.argv}`).sort();
}

const ok = async (res: Response, what: string): Promise<Response> => {
  if (!res.ok) throw new Error(`${what} was refused (${res.status}): ${await res.clone().text()}`);
  return res;
};
const addServer = (env: ProofEnv, s: { name: string; command: string }, extra: Record<string, unknown> = {}) =>
  env.request("/api/mcp/servers", json("POST", { name: s.name, way: "command", command: s.command, ...extra }));
/** The server on the list as `s` says, added through Add and Check or edited back through Save and Check, and checked. */
async function ensure(env: ProofEnv, s: { name: string; command: string }, extra: Record<string, unknown> = {}): Promise<void> {
  const { currentEntry } = await import("../../mcp/resolve");
  const e = currentEntry(COMPUTER, s.name);
  if (!e) await ok(await addServer(env, s, extra), `adding ${s.name}`);
  else if ([e.command, ...(e.args ?? [])].join(" ") !== s.command) await ok(await env.request(`/api/mcp/rows/${await idOf(s.name)}`, json("PUT", { command: s.command })), `editing ${s.name}`);
  // The row file may have been cleared: a Check records the program's tools again.
  else await ok(await env.request(`/api/mcp/rows/${await idOf(s.name)}/check`, { method: "POST" }), `checking ${s.name}`);
}

/** The server made anew (taken off the list first, its approval and secrets with it), added through Add and Check. */
async function fresh(env: ProofEnv, s: { name: string; command: string }, extra: Record<string, unknown> = {}): Promise<void> {
  if ((await listed()).includes(s.name)) await ok(await env.request(`/api/mcp/rows/${await idOf(s.name)}`, { method: "DELETE" }), `removing ${s.name}`);
  await ok(await addServer(env, s, extra), `adding ${s.name}`);
}

type Server = { name: string; command: string };
/** Every name a value of the list tries, so a Check of each shows exactly the list's. */
const NAMES = ["alpha", "gamma"];
const ONE: Server[] = [ALPHA];
const TWO: Server[] = [{ name: "alpha", command: "node alpha.js --v2" }, { name: "gamma", command: "node gamma.js" }];

/** The list made equal to `v` as a person does it on the screen: Remove, Save and Check, Add and Check. */
async function saveList(v: readonly Server[], env: ProofEnv): Promise<Response> {
  let last: Response | undefined;
  for (const name of await listed()) {
    if (v.some((s) => s.name === name)) continue;
    last = await env.request(`/api/mcp/rows/${await idOf(name)}`, { method: "DELETE" });
    if (!last.ok) return last;
  }
  const { currentEntry } = await import("../../mcp/resolve");
  for (const s of v) {
    const e = currentEntry(COMPUTER, s.name);
    if (e && [e.command, ...(e.args ?? [])].join(" ") === s.command) continue;
    last = e ? await env.request(`/api/mcp/rows/${await idOf(s.name)}`, json("PUT", { command: s.command })) : await addServer(env, s);
    if (!last.ok) return last;
  }
  return last ?? new Response("nothing to change", { status: 200 });
}

const LIST_KEPT = "a chat's list is taken at its first message and kept as a copy in its session (server/harness/pi/mcp.ts before_agent_start); a chat that has begun never reads it again";
const CHECK_READS = "a Check reads the entry, approval and values when it runs (server/mcp/check.ts checkServer → readyToRun); nothing holds them between Checks";
const STARTS_CHECK = "each start of a server checks its entry, approval and values again as the files stand (server/harness/pi/mcp.ts launchOf → readyToRun); a chat holds its list's tools, never the entry, approval or values";

const MCP_SETTINGS = {
  "mcp-servers.servers": {
    values: [ONE, TWO],
    save: saveList,
    malformed: [
      { body: { name: "sova", way: "command", command: "node sova.js" }, error: "sova", send: (b, env) => env.request("/api/mcp/servers", json("POST", b)) },
      { body: { name: "delta", way: "command", command: "" }, error: "Give the command that starts the server.", send: (b, env) => env.request("/api/mcp/servers", json("POST", b)) },
    ],
    places: {
      "new-chats": {
        seam: "server/mcp/chat.ts chatListFor: the servers a new chat lists at its first message",
        observe: async (env) => (await newChatList(env)).map((s) => s.name).sort(),
        expect: (v: Server[]) => v.map((s) => s.name).sort(),
        opened: { none: LIST_KEPT },
      },
      mcp: {
        seam: "server/mcp/check.ts checkServer: what a Check of each server runs",
        observe: () => checked(NAMES),
        expect: (v: Server[]) => v.map((s) => `${s.name}: ${s.command}`).sort(),
        opened: { none: CHECK_READS },
      },
      "open-chats": {
        seam: "server/mcp/resolve.ts readyToRun: what a chat's next start of each server runs, checked as it starts",
        observe: async () => (await Promise.all(NAMES.map(async (n) => `${n} ${await startOf(n)}`))).filter((s) => s.includes(" starts: ")).sort(),
        expect: (v: Server[]) => v.map((s) => `${s.name} starts: ${s.command}`).sort(),
        opened: { none: STARTS_CHECK },
      },
    },
  },
  "mcp-servers.new-chats": {
    prepare: (env) => ensure(env, ALPHA),
    save: async (v, env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}`, json("PATCH", { newChats: v })),
    places: {
      "new-chats": {
        seam: "server/mcp/chat.ts chatListFor: whether a new chat lists the server",
        observe: async (env) => (await newChatList(env)).some((s) => s.name === ALPHA.name),
        expect: (v: boolean) => v,
        opened: { none: LIST_KEPT },
      },
    },
  },
  "mcp-servers.tools": {
    values: [["write_notes"], ["read_notes", "write_notes"]],
    prepare: (env) => ensure(env, ALPHA),
    save: async (v: string[], env) => {
      let last: Response | undefined;
      for (const tool of TOOLS) {
        last = await env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}`, json("PATCH", { tool, on: !v.includes(tool) }));
        if (!last.ok) return last;
      }
      return last!;
    },
    malformed: [{ body: { tool: 5, on: false }, error: "Expected {newChats} or {tool, on}.", send: async (b, env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}`, json("PATCH", b)) }],
    places: {
      "new-chats": {
        seam: "server/mcp/chat.ts chatListFor: the server's tools a new chat lists",
        observe: async (env) => (await newChatList(env)).find((s) => s.name === ALPHA.name)?.record.tools.map((t) => t.name) ?? null,
        expect: (v: string[]) => TOOLS.filter((t) => !v.includes(t)),
        opened: { none: LIST_KEPT },
      },
    },
  },
  "mcp-servers.secrets": {
    values: ["tok-one", "tok-two"],
    prepare: (env) => ensure(env, BETA, { secretName: SECRET }),
    save: async (v: string, env) => env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/${SECRET}`, json("PUT", { value: v })),
    parts: { save: { by: "save", route: `PUT /api/mcp/rows/${rowId({ owner: COMPUTER, name: BETA.name })}/secrets/${SECRET}`, note: "Save Secret on the row sends the secret's save" } },
    malformed: [{ body: { value: "" }, error: "Expected {value} for a named secret.", send: async (b, env) => env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/${SECRET}`, json("PUT", b)) }],
    places: {
      mcp: {
        seam: "server/mcp/check.ts checkServer: the value a Check runs the server with",
        observe: async () => {
          await checked([BETA.name]);
          return runs.length ? `ran with ${SECRET}=${runs[0]!.env[SECRET]}` : "ran nothing";
        },
        // None saved (and none in the environment): the Check fails before it runs anything.
        expect: (v: string) => (v ? `ran with ${SECRET}=${v}` : "ran nothing"),
        opened: { none: CHECK_READS },
      },
      "open-chats": {
        seam: "server/mcp/resolve.ts readyToRun: the value a chat's next start of the server runs it with",
        observe: () => startOf(BETA.name),
        expect: (v: string) => (v ? `starts: ${BETA.command} with ${SECRET}=${v}` : `refused: ${SECRET} isn't saved yet`),
        opened: { none: STARTS_CHECK },
      },
    },
  },
  "mcp-servers.sign-ins": { pending: "a sign-in runs pi's sign-in in the Check's child and opens the server's sign-in page: the integration tier" },
} satisfies Record<string, SettingBinding | { pending: string }>;

/** A start's own check now (server/mcp/resolve.ts readyToRun, which a chat's start makes first): what it would run, or why not. */
async function startOf(name: string): Promise<string> {
  const r = (await import("../../mcp/resolve")).readyToRun(COMPUTER, name);
  return r.ok ? `starts: ${[r.entry.command, ...(r.entry.args ?? [])].join(" ")}${r.entry.env?.[SECRET] ? ` with ${SECRET}=${r.entry.env[SECRET]}` : ""}` : `refused: ${r.reason}`;
}
const NOT_ONE = async (env: ProofEnv) => env.request(`/api/mcp/rows/${await idOf("nobody")}`, json("PUT", { command: "node x.js" }));

const ADD: ActionBinding = {
  press: (env) => addServer(env, { name: "delta", command: "node delta.js" }),
  refusals: [
    { what: "a server named sova", send: (env) => addServer(env, { name: "sova", command: "node sova.js" }), error: "sova" },
    { what: "one with no command", send: (env) => addServer(env, { name: "delta", command: "  " }), error: "Give the command that starts the server." },
    {
      what: "a second server by a name on the list",
      send: async (env) => {
        await ensure(env, ALPHA);
        return addServer(env, { name: ALPHA.name, command: "node other.js" });
      },
      error: "There's already a server named alpha.",
    },
  ],
  places: {
    mcp: {
      seam: "server/mcp/routes.ts POST /api/mcp/servers saveApproved: the entry written and checked (what the Check ran)",
      arrange: async (env) => {
        if ((await listed()).includes("delta")) await ok(await env.request(`/api/mcp/rows/${await idOf("delta")}`, { method: "DELETE" }), "removing delta");
        runs = [];
      },
      observe: async () => runs.filter((r) => r.name === "delta").map((r) => `${r.name}: ${r.argv}`),
      before: [],
      after: ["delta: node delta.js"],
    },
  },
};

const EDIT: ActionBinding = {
  press: async (env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}`, json("PUT", { command: "node alpha.js --edited" })),
  refusals: [
    { what: "a server that isn't on the list", send: NOT_ONE, error: "No such server." },
    { what: "an edit with no command", send: async (env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}`, json("PUT", { command: "" })), error: "Give the command that starts the server." },
  ],
  places: {
    mcp: {
      seam: "server/mcp/routes.ts PUT /api/mcp/rows/<id> saveApproved: the edited entry approved and checked (what a Check runs)",
      arrange: (env) => ensure(env, ALPHA),
      observe: () => checked([ALPHA.name]),
      before: ["alpha: node alpha.js"],
      after: ["alpha: node alpha.js --edited"],
    },
  },
};

const REMOVE: ActionBinding = {
  press: async (env) => env.request(`/api/mcp/rows/${await idOf(BETA.name)}`, { method: "DELETE" }),
  refusals: [{ what: "a server that isn't on the list", send: async (env) => env.request(`/api/mcp/rows/${await idOf("nobody")}`, { method: "DELETE" }), error: "No such server." }],
  // The screen's step: Remove on the row shows src/lib/mcp.ts's question for the row's name (GET /api/mcp/rows/<id>), above
  // Remove and Keep; only that Remove sends the press.
  confirm: {
    seam: "src/lib/mcp.ts removeQuestion (src/components/McpServerRow.tsx's confirm) → DELETE /api/mcp/rows/<id> on Remove",
    step: async (answer, env) => {
      const { removeQuestion } = await import("../../../src/lib/mcp");
      const id = await idOf(BETA.name);
      const row = (await (await env.request(`/api/mcp/rows/${id}`)).json()) as { name: string };
      if (answer) await ok(await env.request(`/api/mcp/rows/${id}`, { method: "DELETE" }), "removing beta");
      return { asked: removeQuestion(row.name), sent: answer };
    },
  },
  parts: { "confirm-button": { by: "press", route: `DELETE /api/mcp/rows/${BETA_ID}`, note: "Remove in the question sends the press's own route" } },
  places: {
    mcp: {
      // The same entry put back from a terminal: removed, its approval and its secret went with it.
      seam: "server/mcp/routes.ts DELETE /api/mcp/rows/<id> (forgetApprovals, removeServerSecrets): the same entry put back from a terminal: whether it may start, then approved again and Checked",
      arrange: async (env) => {
        await fresh(env, BETA, { secretName: SECRET });
        await ok(await env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/${SECRET}`, json("PUT", { value: "tok-kept" })), "saving beta's secret");
        const { currentEntry } = await import("../../mcp/resolve");
        return currentEntry(COMPUTER, BETA.name);
      },
      // Then approved again as the row asks: a Check shows whether its secret is still saved.
      observe: async (entry, env) => {
        const { putComputerEntry } = await import("../../mcp/config");
        putComputerEntry(entry as Parameters<typeof putComputerEntry>[0]);
        // As a start checks it (approval first, then values): whether the approval went with it.
        const unapproved = await startOf(BETA.name);
        const { versionOf } = await import("../../mcp/fingerprint");
        const { baseOf, currentEntry } = await import("../../mcp/resolve");
        const version = versionOf(currentEntry(COMPUTER, BETA.name)!, baseOf(COMPUTER));
        await ok(await env.request(`/api/mcp/rows/${await idOf(BETA.name)}/approve`, json("POST", { version })), "approving beta again");
        await checked([BETA.name]);
        return { "before it is approved again": unapproved, "its saved secret": runs[0]?.env[SECRET] ?? null };
      },
      before: { "before it is approved again": `starts: ${BETA.command} with ${SECRET}=tok-kept`, "its saved secret": "tok-kept" },
      after: { "before it is approved again": "refused: it changed and is waiting for your approval", "its saved secret": null },
    },
    "open-chats": { pending: "a chat's copy of a removed server stops at its next call (server/harness/pi/mcp.ts SnapshotTransport): it runs the program, the integration tier" },
  },
};

/** alpha changed from a terminal since its approval (made anew, so that version was never approved): it waits for Approve. */
async function changedFromTerminal(env: ProofEnv): Promise<string> {
  await fresh(env, ALPHA);
  const { normalizeEntry, putComputerEntry } = await import("../../mcp/config");
  putComputerEntry(normalizeEntry(ALPHA.name, { command: "node", args: ["alpha.js", "--terminal"] }, "computer"));
  const { versionOf } = await import("../../mcp/fingerprint");
  const { baseOf, currentEntry } = await import("../../mcp/resolve");
  return versionOf(currentEntry(COMPUTER, ALPHA.name)!, baseOf(COMPUTER));
}
let waitingVersion = "";
const APPROVE: ActionBinding = {
  prepare: async (env) => void (waitingVersion = await changedFromTerminal(env)),
  press: async (env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}/approve`, json("POST", { version: waitingVersion })),
  refusals: [{ what: "a version other than the one shown", send: async (env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}/approve`, json("POST", { version: "not-this" })), error: "This server changed since you looked." }],
  // The screen's step: a server waiting for Approve shows src/lib/mcp.ts's line for it (new, or changed since approved:
  // GET /api/mcp/rows/<id>'s changed) beside Approve; only Approve sends the press.
  confirm: {
    seam: "src/lib/mcp.ts waitingLine (src/components/McpServerRow.tsx, beside Approve) → POST /api/mcp/rows/<id>/approve on Approve",
    step: async (answer, env) => {
      const { waitingLine } = await import("../../../src/lib/mcp");
      const id = await idOf(ALPHA.name);
      const row = (await (await env.request(`/api/mcp/rows/${id}`)).json()) as { changed?: boolean };
      const built = waitingLine(!!row.changed);
      if (answer) await ok(await env.request(`/api/mcp/rows/${id}/approve`, json("POST", { version: waitingVersion })), "approving alpha");
      return { asked: built, sent: answer, built };
    },
  },
  places: {
    "open-chats": {
      seam: "server/mcp/resolve.ts readyToRun: a chat's start of the server, checked as it starts",
      arrange: async (env) => void (waitingVersion = await changedFromTerminal(env)),
      observe: () => startOf(ALPHA.name),
      before: "refused: it changed and is waiting for your approval",
      after: "starts: node alpha.js --terminal",
    },
    "new-chats": {
      seam: "server/mcp/list.ts chatListOf (as server/mcp/chat.ts asks it): whether a new chat lists the server",
      arrange: async (env) => void (waitingVersion = await changedFromTerminal(env)),
      observe: async (_h, env) => (await newChatList(env)).some((s) => s.name === ALPHA.name),
      before: false,
      after: true,
    },
  },
};

const CHECK: ActionBinding = {
  press: async (env) => env.request(`/api/mcp/rows/${await idOf(ALPHA.name)}/check`, { method: "POST" }),
  refusals: [{ what: "a server that isn't on the list", send: async (env) => env.request(`/api/mcp/rows/${await idOf("nobody")}/check`, { method: "POST" }), error: "No such server." }],
  places: {
    mcp: {
      seam: "server/mcp/check.ts checkServer (POST /api/mcp/rows/<id>/check): the server run now",
      arrange: async (env) => {
        await ensure(env, ALPHA);
        runs = [];
      },
      observe: async () => runs.filter((r) => r.name === ALPHA.name).map((r) => `${r.name}: ${r.argv}`),
      before: [],
      after: ["alpha: node alpha.js"],
    },
  },
};

const REMOVE_SECRET: ActionBinding = {
  press: async (env) => env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/${SECRET}`, { method: "DELETE" }),
  refusals: [{ what: "a name that isn't a secret's", send: async (env) => env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/not-a-name`, { method: "DELETE" }), error: "That's no secret's name." }],
  places: {
    "open-chats": {
      seam: "server/mcp/resolve.ts readyToRun: a chat's next start of the server, checked as it starts",
      arrange: async (env) => {
        await ensure(env, BETA, { secretName: SECRET });
        await ok(await env.request(`/api/mcp/rows/${await idOf(BETA.name)}/secrets/${SECRET}`, json("PUT", { value: "tok-gone" })), "saving beta's secret");
      },
      observe: () => startOf(BETA.name),
      before: `starts: node beta.js with ${SECRET}=tok-gone`,
      after: `refused: ${SECRET} isn't saved yet`,
    },
  },
};

export const MCP_BINDINGS = {
  ...MCP_SETTINGS,
  "mcp-servers.add-server": ADD,
  "mcp-servers.edit-server": EDIT,
  "mcp-servers.remove-server": REMOVE,
  "mcp-servers.approve": APPROVE,
  "mcp-servers.check": CHECK,
  "mcp-servers.remove-secret": REMOVE_SECRET,
};
