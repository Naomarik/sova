/**
 * Settings → Accounts' Claude pool (shared/settings/accounts.ts: the keeper, the pool's order and each pooled login),
 * proven with the mesh on: this host and b, as Settings → Mesh's sync proofs have them (mesh-peer.test.helper.ts
 * meshWorld: b listed, its calls reaching this host through the peer listener's own gate, this host's calls to b
 * answered 404 by the test wire, so a login sent there stays here, on its way). The pool agent is this host's one, made
 * at the mesh's start; nothing listens on a port and nothing is spawned.
 *
 * Four logins are in the pool before each look, as the pool leaves them: b gives each back to this host as the keeper
 * (POST /api/peer/claude-pool/return, as a holder's give-back sends it), so each is kept free here (FREE); two are then
 * taken here for this host's own Claude processes, as a want a Claude process writes is served by one pass of the agent
 * (HELD). Their ids and ages are fixed, so an order is a value. Saved as the screen saves them: the keeper by PUT
 * /api/claude/pool/keeper `{ device }`, the order by PUT /api/claude/pool/order `{ order }`.
 *
 * The agent reads its document (claude-pool.json) without the keeper or the order as no document at all (server/claude-pool/
 * doc.ts parseDoc): an empty pool, with no keeper; so "nothing stored" is proven with the file gone.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json } from "../harness.test.helper";
import { B, bAsks, meshWorld } from "./mesh-peer.test.helper";

// The pool agent's own timer (a pass every 5 s) never runs during a proof: each pass is the proof's (`pass`), so a place
// that follows from the next pass is looked at before it and after it. Read when the agent is made, at the mesh's start
// (server/claude-pool/index.ts testTimings); poolWorld refuses an agent made without it.
const DAY_MS = 86_400_000;
process.env.SOVA_CLAUDE_POOL_TICK_MS ??= String(DAY_MS);

const F1 = "l-0000c0f1";
const F2 = "l-0000c0f2";
const H1 = "l-0000c0e1";
const H2 = "l-0000c0e2";
const FREE = [F1, F2] as const;
const HELD = [H1, H2] as const;
/** Their ages, oldest first: an order not listed is by age. */
const ADDED_AT: Record<string, number> = { [F1]: 1_000, [F2]: 2_000, [H1]: 3_000, [H2]: 4_000 };
/** F1's account, as Claude Code's sign-in names it: a chat names F1 by it while no name is given (F2 has none). */
const F1_EMAIL = "pool-one@proof.invalid";
/** This host, as the keeper's value: its mesh id, read when saved (it is the machine's own name). */
const HERE = "this host";

const self = async (): Promise<string> => (await import("../../mesh/index")).meshSelf().id;
const agent = async () => {
  const a = (await import("../../claude-pool")).poolAgent();
  if (!a) throw new Error("the mesh's pool agent isn't running");
  return a;
};
/** One pass of this host's pool agent that is ours: a pass already running (its own timer's) ends first. */
async function pass(): Promise<void> {
  const a = await agent();
  const busy = a as unknown as { ticking: boolean };
  while (busy.ticking) await new Promise((r) => setTimeout(r, 5));
  await a.tick();
}

// A sign-in file with no access token: the pool moves it as any other, and the usage poller asks nothing with it.
const files = (id: string) => ({ credentials: JSON.stringify({ claudeAiOauth: { proof: id } }), claudeJson: {} });
/** b gives `id` back to this host, as a holder's give-back sends it: what this host answered. */
async function giveBack(env: ProofEnv, id: string, seq = 1): Promise<{ ok?: true; refused?: string }> {
  const r = await bAsks(env, "POST", "/api/peer/claude-pool/return", { id, seq, files: files(id), standing: null, identity: id === F1 ? { email: F1_EMAIL } : null, addedAt: ADDED_AT[id] });
  if (r.status !== 200) throw new Error(`b's give-back of ${id} answered ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body as { ok?: true; refused?: string };
}

/** The pool as Settings → Accounts lists it (GET /api/claude/accounts, its `pool`). */
async function poolView(env: ProofEnv): Promise<import("../../../shared/protocol").ClaudePoolInfo> {
  const res = await env.request("/api/claude/accounts");
  if (!res.ok) throw new Error(`the accounts list answered ${res.status}`);
  const pool = ((await res.json()) as { pool?: import("../../../shared/protocol").ClaudePoolInfo }).pool;
  if (!pool) throw new Error("the accounts list has no pool: the mesh's pool agent isn't running");
  return pool;
}

/**
 * The pool's world before each look: b listed, this host the keeper, F1 and F2 kept free here and H1 and H2 held here
 * (a want naming each, as a Claude process here writes one, served by a pass). Its document is gone before (each
 * setting's proof starts from no store), so every login enters it anew.
 */
async function poolWorld(env: ProofEnv): Promise<void> {
  await meshWorld(env);
  const tickMs = ((await agent()) as unknown as { o: { tickMs: number } }).o.tickMs;
  if (tickMs < DAY_MS) throw new Error(`the pool agent passes by itself every ${tickMs} ms: a look before the proof's pass could see one (set SOVA_CLAUDE_POOL_TICK_MS before the mesh starts)`);
  const keeper = await env.request("/api/claude/pool/keeper", json("PUT", { device: await self() }));
  if (!keeper.ok) throw new Error(`making this host the keeper answered ${keeper.status}: ${await keeper.text()}`);
  for (const id of [...FREE, ...HELD]) {
    const r = await giveBack(env, id);
    if (!r.ok) throw new Error(`b's give-back of ${id} was refused: ${r.refused}`);
  }
  const { wantsDir } = await import("../../../pi-config/extensions/claude-code/accounts");
  const dir = wantsDir(env.agentDir);
  mkdirSync(dir, { recursive: true });
  for (const id of HELD) {
    writeFileSync(join(dir, `${process.pid}-proof-pool-${id}.json`), JSON.stringify({ v: 1, at: Date.now(), pid: process.pid, only: id }));
    await pass();
  }
  const here = await self();
  const pool = await poolView(env);
  for (const id of [...FREE, ...HELD]) {
    const l = pool.logins.find((x) => x.id === id);
    const want = (HELD as readonly string[]).includes(id) ? "held" : "free";
    const got = !l ? "missing" : l.holder.device !== here ? `at ${l.holder.device}` : l.holder.free ? "free" : "held";
    if (got !== want) throw new Error(`${id} should be ${want} here before the look, and is ${got}`);
  }
}

/**
 * b asks this host for a login, as a borrowing peer's agent asks the keeper (POST /api/peer/claude-pool/lend through the
 * peer listener's gate): the login offered, or why none. Then the pool is put back as it was: b takes the offer
 * (POST …/lend/commit, as its agent commits a staged copy) and gives it straight back (POST …/return), so it is kept free
 * here again for the next look.
 */
let asked = 0;
async function lentToB(env: ProofEnv): Promise<string> {
  const requestId = `proof-pool-${++asked}`;
  const r = await bAsks(env, "POST", "/api/peer/claude-pool/lend", { requestId });
  if (r.status !== 200) throw new Error(`b's ask for a login answered ${r.status}: ${JSON.stringify(r.body)}`);
  const reply = r.body as { offer?: { id: string; seq: number }; none?: string };
  if (!reply.offer) return `none: ${reply.none}`;
  const { id, seq } = reply.offer;
  const c = await bAsks(env, "POST", "/api/peer/claude-pool/commit", { id, seq, requestId });
  if (c.status !== 200 || !(c.body as { ok?: true }).ok) throw new Error(`b's commit of ${id} answered ${c.status}: ${JSON.stringify(c.body)}`);
  const back = await giveBack(env, id, seq);
  if (!back.ok) throw new Error(`b's give-back of ${id} after its borrow was refused: ${back.refused}`);
  return id;
}

/** Whether b, asking this host as a keeper, gets past the keeper's check: a lend asked with no request, and a give-back. */
async function keeperAnswers(env: ProofEnv): Promise<{ lend: string; giveBack: string }> {
  const lend = await bAsks(env, "POST", "/api/peer/claude-pool/lend", {});
  if (lend.status !== 200) throw new Error(`b's ask answered ${lend.status}`);
  // F1, given back again: kept free here already when this host is the keeper (its answer is then ok, nothing changes).
  const back = await giveBack(env, F1, 1);
  return { lend: (lend.body as { none?: string }).none ?? "offered", giveBack: back.ok ? "kept" : back.refused ?? "?" };
}

/** The logins kept free here that are on their way to another device after one pass of the agent, each to where. */
async function freeMoving(env: ProofEnv): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const l of (await poolView(env)).logins)
    if ((FREE as readonly string[]).includes(l.id) && l.moving?.op === "leave") out[l.id] = `${l.moving.reason} → ${l.moving.peer ?? "?"}`;
  return out;
}

/** An organization here, made once: its Claude login card lists this device's logins in its order, then the pool's others. */
let orgId: string | undefined;
async function heldInCardOrder(env: ProofEnv): Promise<string[]> {
  return (await cardOptions(env)).map((o) => o.id).filter((id) => (HELD as readonly string[]).includes(id));
}
/** The organization's Claude login card's options (GET /api/orgs/:id/claude-login), as its Settings card lists them. */
async function cardOptions(env: ProofEnv): Promise<{ id: string; name: string }[]> {
  if (!orgId) {
    const made = await env.request("/api/orgs", json("POST", { name: "Proof Pool", dir: join(env.agentDir, "proof-pool-org") }));
    orgId = ((await made.json()) as { id?: string }).id;
    if (!orgId) throw new Error(`making the organization: ${made.status}`);
  }
  const res = await env.request(`/api/orgs/${orgId}/claude-login`);
  if (!res.ok) throw new Error(`the login card answered ${res.status}`);
  return ((await res.json()) as { options: { id: string; name: string }[] }).options;
}

/** What a place that follows from the agent's next pass is looked at either side of: one pass, the proof's. */
const NEXT_PASS = { name: "the agent's pass", run: pass };

const NO_DOC = "the pool agent reads its document without this key as no document (server/claude-pool/doc.ts parseDoc): an empty pool, with no keeper";
const AGENT_AFRESH = "every ask and every pass is this host's one pool agent, made at the mesh's start before any save, which reads its document afresh at each";
const PASS_AFRESH = "every pass is this host's one pool agent, made at the mesh's start before any save, which reads its document afresh at each";

const KEEPER = {
  "accounts.pool-keeper": {
    // This host by name (its mesh id, the machine's own, read as it is saved), then b.
    values: [HERE, B.id],
    prepare: poolWorld,
    missing: { noFile: NO_DOC },
    save: async (v: string | null, env) => env.request("/api/claude/pool/keeper", json("PUT", { device: v === HERE ? await self() : v })),
    malformed: [{ body: { device: "c" }, error: "Expected { device } naming this host or a peer", send: (b, env) => env.request("/api/claude/pool/keeper", json("PUT", b)) }],
    places: {
      mesh: [
        {
          seam: "server/claude-pool/agent.ts PoolAgent's lend and receiveReturn (POST /api/peer/claude-pool/lend and /return from b, through the peer listener's gate): whether this host answers as the keeper, lending and keeping logins given back",
          observe: keeperAnswers,
          // As the keeper, a lend asked with no request id is refused as malformed (after the keeper's check).
          expect: (v: string | null) => (v === HERE ? { lend: "bad request", giveBack: "kept" } : { lend: "not the keeper", giveBack: "not the keeper" }),
          opened: { none: AGENT_AFRESH },
        },
      ],
      // At the agent's next pass: as it was before the proof's pass, as saved after it.
      accounts: [
        {
          seam: "server/claude-pool/agent.ts PoolAgent's decide and progressLeave (one pass, as Settings → Accounts lists the pool after it, GET /api/claude/accounts): the logins kept free here go to a new keeper",
          observe: freeMoving,
          step: NEXT_PASS,
          expect: (v: string | null) => (v === B.id ? { [F1]: `keeper → ${B.id}`, [F2]: `keeper → ${B.id}` } : {}),
          opened: { none: PASS_AFRESH },
        },
      ],
    },
  },
} satisfies Record<string, SettingBinding>;

/** What the order decides: the login the keeper lends b first, and the order of this device's own (held) logins. */
const lentFirst = (order: readonly string[]): string => (order.length ? order : Object.keys(ADDED_AT)).find((id) => (FREE as readonly string[]).includes(id))!;
const heldOrder = (order: readonly string[]): string[] => (order.length ? order : Object.keys(ADDED_AT)).filter((id) => (HELD as readonly string[]).includes(id));

const ORDER = {
  "accounts.pool-order": {
    // Every login of the pool, each once, as Up and Down leave them.
    values: [
      [F2, H2, F1, H1],
      [H1, F1, H2, F2],
      [H2, H1, F2, F1],
    ],
    prepare: poolWorld,
    missing: { noFile: NO_DOC },
    save: (v: string[], env) => env.request("/api/claude/pool/order", json("PUT", { order: v })),
    malformed: [
      { body: { order: [F1, F2, H1] }, error: "The order must list every login of the pool, each once", send: (b, env) => env.request("/api/claude/pool/order", json("PUT", b)) },
      { body: { order: [F1, F1, H1, H2] }, error: "The order must list every login of the pool, each once", send: (b, env) => env.request("/api/claude/pool/order", json("PUT", b)) },
    ],
    places: {
      mesh: [
        {
          seam: "server/claude-pool/agent.ts PoolAgent's lend (POST /api/peer/claude-pool/lend from b, through the peer listener's gate, as a borrowing peer asks the keeper): the login lent first",
          observe: lentToB,
          // With no document there is no keeper: nothing is lent.
          expect: (v: string[]) => (v.length ? lentFirst(v) : "none: not the keeper"),
          opened: { none: AGENT_AFRESH },
        },
      ],
      // At the agent's next pass: as it was before the proof's pass, as saved after it.
      accounts: [
        {
          seam: "server/claude-pool/agent.ts PoolAgent's followDoc (one pass), into this device's order, as an organization's Claude login card lists it (GET /api/orgs/:id/claude-login): this device's own logins in the pool's order",
          observe: heldInCardOrder,
          step: NEXT_PASS,
          // With no document, this device's order stays as it was: by age, as the world made it.
          expect: (v: string[]) => heldOrder(v),
          opened: { none: PASS_AFRESH },
        },
      ],
    },
  },
} satisfies Record<string, SettingBinding>;

/** One pooled login as Settings → Accounts' row sets it: its pin (Always give to), its name (Rename) and its Use switch. */
type PoolLogin = { pin: string | null; label: string | null; enabled: boolean };
type PoolLogins = Record<string, PoolLogin>;

/** A pass of the agent the screen's save started (PATCH /api/claude/pool/:id ticks it) ends before anything is looked at. */
async function settled(): Promise<void> {
  const busy = (await agent()) as unknown as { ticking: boolean };
  while (busy.ticking) await new Promise((r) => setTimeout(r, 5));
}

/** The login lent to b first, by the pins, the Use switches and the pool's order (by age: F1, then F2). */
const lentFirstOf = (v: PoolLogins): string => {
  const usable = FREE.filter((id) => v[id]?.enabled !== false);
  return [...usable.filter((id) => v[id]?.pin === B.id), ...usable.filter((id) => v[id]?.pin !== B.id)][0] ?? "none: no free login";
};

const LOGINS = {
  "accounts.pool-logins": {
    // The two logins kept free here, as their rows set them; the two held here keep theirs (a pin elsewhere on a held login
    // sends it there, which this world's wire to b doesn't carry). Pins only to b or none: a pin to this host takes a free
    // login here at the next pass.
    values: [
      { [F1]: { pin: null, label: "Pool One", enabled: true }, [F2]: { pin: B.id, label: null, enabled: true } },
      { [F1]: { pin: null, label: null, enabled: false }, [F2]: { pin: null, label: "Pool Two", enabled: true } },
      { [F1]: { pin: B.id, label: "First", enabled: true }, [F2]: { pin: null, label: "Second", enabled: false } },
    ] as PoolLogins[],
    prepare: poolWorld,
    missing: { noFile: NO_DOC },
    // As the rows save each: the select by PATCH /api/claude/pool/:id { pin }, Rename and Use by PATCH /api/claude/accounts/:id.
    // Every pin first: a pin's save runs a pass of the agent (its own), which would carry a name saved before it to this
    // device's registry; the names and Use switches after them wait for the next pass, as a lone Rename does.
    save: async (v: PoolLogins, env) => {
      const of = (id: string) => v[id] ?? { pin: null, label: null, enabled: true };
      for (const id of FREE) {
        const pinned = await env.request(`/api/claude/pool/${id}`, json("PATCH", { pin: of(id).pin }));
        await settled();
        if (!pinned.ok) return pinned;
      }
      let last: Response | undefined;
      for (const id of FREE) {
        last = await env.request(`/api/claude/accounts/${id}`, json("PATCH", { label: of(id).label, enabled: of(id).enabled }));
        if (!last.ok) return last;
      }
      return last!;
    },
    malformed: [
      { body: { pin: "c" }, error: "Expected { pin } naming a device, or null", send: (b, env) => env.request(`/api/claude/pool/${F1}`, json("PATCH", b)) },
      { body: { enabled: "yes" }, error: "enabled must be true or false", send: (b, env) => env.request(`/api/claude/accounts/${F1}`, json("PATCH", b)) },
    ],
    places: {
      mesh: [
        {
          seam: "server/claude-pool/agent.ts PoolAgent's lend (POST /api/peer/claude-pool/lend from b, through the peer listener's gate, as a borrowing peer asks the keeper): the login lent first, a login pinned to b before the others, never one whose Use is off",
          observe: lentToB,
          // With no document there is no keeper: nothing is lent.
          expect: (v: PoolLogins) => (Object.keys(v).length ? lentFirstOf(v) : "none: not the keeper"),
          opened: { none: AGENT_AFRESH },
        },
        {
          seam: "server/claude-pool/agent.ts PoolAgent's doc (GET /api/peer/claude-pool/doc from b, through the peer listener's gate, as b's agent pulls the pool at each sync, syncWith): each free login's name, Use and pin, as every device takes them",
          observe: async (env: ProofEnv) => {
            const r = await bAsks(env, "GET", "/api/peer/claude-pool/doc");
            if (r.status !== 200) throw new Error(`b's pull of the pool answered ${r.status}: ${JSON.stringify(r.body)}`);
            type Reg<T> = { value: T } | undefined;
            const logins = (r.body as { logins?: Record<string, { label?: Reg<string | null>; enabled?: Reg<boolean>; pin?: Reg<string | null> }> }).logins ?? {};
            return Object.fromEntries(FREE.filter((id) => logins[id]).map((id) => [id, { pin: logins[id]!.pin?.value ?? null, label: logins[id]!.label?.value ?? null, enabled: logins[id]!.enabled?.value ?? null }]));
          },
          // With no document b pulls an empty pool.
          expect: (v: PoolLogins) => Object.fromEntries(Object.keys(v).length ? FREE.map((id) => [id, v[id] ?? { pin: null, label: null, enabled: true }]) : []),
          opened: { none: AGENT_AFRESH },
        },
        { pending: "a login moved to a linked Sova leaves the pool and comes back to it: no linked Sova in this world", by: "server/claude-handover.ts" },
      ],
      "project-sessions": {
        seam: "server/claude-login-known.ts loginOptions (GET /api/orgs/:id/claude-login, as an organization's Claude login card lists them): the pool's logins kept free here, each by its account's email, else its name in the pool, else its id",
        observe: async (env: ProofEnv) => Object.fromEntries((await cardOptions(env)).filter((o) => (FREE as readonly string[]).includes(o.id)).map((o) => [o.id, o.name])),
        // With no document the pool lists none, and this device's order holds only the logins it holds. F1's email names it
        // whatever its name: F2's name is the one followed.
        expect: (v: PoolLogins) => Object.fromEntries(Object.keys(v).length ? FREE.map((id) => [id, id === F1 ? F1_EMAIL : v[id]?.label ?? id]) : []),
        opened: { none: "the card's options are listed anew at each ask" },
      },
      "open-chats": [
        {
          seam: "server/claude-login-state.ts loginName (the name a chat shows for a login it may be moved to): F1, kept free here, by this device's registry, which takes its name in the pool at the agent's next pass (followDoc), else by its account's email",
          observe: async () => (await import("../../claude-login-state")).loginName(F1),
          expect: (v: PoolLogins) => (Object.keys(v).length ? v[F1]?.label ?? F1_EMAIL : F1_EMAIL),
          step: NEXT_PASS,
          opened: { none: "a chat names a login anew at each ask, from this device's registry" },
        },
        { pending: "whether a chat's pick of a login can be asked for is of a login another device holds, which no device holds in this world", by: "server/claude-login-state.ts" },
      ],
      accounts: { pending: "the Connect an account card counts a pooled login whatever its pin, name or Use (as F3: it follows sign-in only), and this host's own held logins answer it first in this world" },
    },
  },
} satisfies Record<string, SettingBinding>;

export const POOL_BINDINGS = { ...KEEPER, ...ORDER, ...LOGINS };

/**
 * A login b holds, new to the pool, as b's agent tells this host of one (POST /api/peer/claude-pool/doc, b's document with
 * it added: syncWith's push); its id, fresh each time (a removed login stays in the document, marked).
 */
let heldThere = 0;
export async function heldByB(env: ProofEnv): Promise<string> {
  await meshWorld(env);
  const id = `l-0000d0${(++heldThere).toString(16).padStart(2, "0")}`;
  const pulled = await bAsks(env, "GET", "/api/peer/claude-pool/doc");
  if (pulled.status !== 200) throw new Error(`b's pull of the pool answered ${pulled.status}`);
  const { newPoolLogin } = await import("../../claude-pool/doc");
  const doc = pulled.body as { logins: Record<string, unknown> };
  doc.logins[id] = newPoolLogin({ addedAt: 10_000 + heldThere, identity: null, enabled: true, device: B.id, now: Date.now() });
  const pushed = await bAsks(env, "POST", "/api/peer/claude-pool/doc", doc);
  if (pushed.status !== 200) throw new Error(`b's push of the pool answered ${pushed.status}: ${JSON.stringify(pushed.body)}`);
  if (!(await inPoolAsBPulls(env, id))) throw new Error(`${id}, held by b, isn't in the pool b pulls`);
  return id;
}
/** Whether `id` is in the pool, not removed, as b pulls it (GET /api/peer/claude-pool/doc, its agent's syncWith). */
export async function inPoolAsBPulls(env: ProofEnv, id: string): Promise<boolean> {
  const r = await bAsks(env, "GET", "/api/peer/claude-pool/doc");
  if (r.status !== 200) throw new Error(`b's pull of the pool answered ${r.status}`);
  const l = (r.body as { logins?: Record<string, { removed?: { value: boolean } }> }).logins?.[id];
  return !!l && l.removed?.value !== true;
}
