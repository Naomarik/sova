// Fireworks' pi glue (§app/fireworks-provider): Sova's own `fireworks` provider over pi's built-in one, on the one
// model runtime of each process, the server, every chat and every pi worker alike. It offers the models the
// server's last check found this process's key can call, sends each request to the address settled for the key that
// request carries, and leaves the models the user wrote in models.json alone (quirk P55). The server alone checks
// (server/fireworks/check.ts), on the timer of model-sync.ts and whenever the key in use changes.
import { readFileSync, statSync, unwatchFile, watchFile } from "node:fs";
import { join } from "node:path";
import { lazyStream, type Provider } from "@earendil-works/pi-ai";
import type { ModelRuntime, ProviderConfig } from "@earendil-works/pi-coding-agent";
import { type CheckRecord, modelFetchEnabled } from "../../../pi-config/extensions/model-levels/core.ts";
import { FIREWORKS_NAME, FIREWORKS_PROVIDER, fireworksModelName } from "../../../shared/fireworks";
import type { StoredProviderKey } from "../../../shared/harness";
import { metaOf, type PiFireworksModel, type Request } from "../../fireworks/candidates";
import { checkFireworks, cleanReason } from "../../fireworks/check";
import { fireworksBaseUrl } from "../../fireworks/hosts";
import { type FireworksAttempt, fireworksEntry, fireworksFile, type FireworksListFile, type FireworksMeta, readFireworksFile, writeFireworksFile } from "../../fireworks/list-file";
import { keyFingerprint } from "../../key-fingerprint";
import { agentRoot } from "../../state-root";
import { createModelCheck, type ModelCheck } from "./model-sync";
import { apiKeyInForce, piAuthPath, storedKeyOf } from "./sign-in";

type PiModel = ReturnType<Provider["getModels"]>[number];
type StreamArgs = Parameters<Provider["streamSimple"]>;
type Runtime = Pick<ModelRuntime, "getProvider" | "registerNativeProvider" | "refresh" | "getAuth" | "getModel" | "getModels" | "getAvailable" | "getAvailableSnapshot" | "registerProvider" | "getRegisteredProviderConfig" | "getRegisteredNativeProvider">;
type StreamSimple = NonNullable<ProviderConfig["streamSimple"]>;

/** The most passes one whole read of the available list runs, when refreshes outside its turn keep voiding them (P58). */
const WHOLE_PASSES = 4;
/** On every model Sova puts in the list itself; an entry of models.json, which pi adds over them, has none. */
const OURS = Symbol("sova.fireworks");
/** The file the user's own provider entries and keys live in, as pi names it. */
const MODELS_FILE = "models.json";
/** offered: usable with the key in use. held: not offered, and a chat here is on it. standin: what a models.json entry inherits from. */
type Ours = "offered" | "held" | "standin";
const oursOf = (m: unknown): Ours | undefined => (m as { [OURS]?: Ours } | undefined)?.[OURS];
/** A checked model's address until a request picks one: nothing is there, so a request that skipped the choice fails. */
const UNSETTLED = "https://unsettled.fireworks.invalid";

/** The mark the provider-limits extension puts on a stream that waits for its turn (its index.ts, not imported: it
    loads pi). fireworks.test.ts runs that extension's own code against this. */
const LIMITED = Symbol.for("sova.provider-limits.gated");
/** The mark the model-levels extension puts on every model it registers (its core.ts): the hand-written ones of
    models.json again, with their thinking levels. */
const LEVELED = Symbol.for("sova:model-levels.sig");
/** On the options of a request under a limit, through its wait: how it was asked for. */
const ASKED = Symbol("sova.fireworks.asked");
interface Asked {
  /** The key as it was written then. */
  key: KeyWritten;
  /** pi's stream() rather than its streamSimple(). */
  plain: boolean;
}

/** Why a message on a checked model isn't sent while nothing has been checked for the key in use. */
export const FIREWORKS_NOT_CHECKED = "The Fireworks models this key can use haven't been checked yet, so this message wasn't sent. Settings → Models shows the check.";

/** Why a message on any Fireworks model isn't sent with no key left. */
export const FIREWORKS_NO_KEY = "There is no Fireworks API key here, so this message wasn't sent. Add one in Settings → Accounts.";

/** pi's own reading of models.json (its stripJsonComments, not exported): line comments and trailing commas allowed. */
export function plainJson(text: string): unknown {
  return JSON.parse(
    text
      .replace(/^\uFEFF/, "")
      .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g, (m) => (m[0] === '"' ? m : ""))
      .replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g, (m, tail?: string) => tail ?? (m[0] === '"' ? m : "")),
  );
}

interface HandWritten {
  /** Each entry's id, and the API it or its provider names. */
  models: Map<string, string | undefined>;
  /** The provider's key, as written. */
  apiKey?: string;
  /** The file says anything about the provider, so pi lays it over Sova's. */
  any: boolean;
}
let handRead: { file: string; stamp: string; value: HandWritten; whole: boolean } | null = null;
/** What the user wrote about Fireworks in models.json: read only, and again only when the file changed. One that can't
    be parsed, caught half-written above all, keeps what it last held. */
function handWritten(): HandWritten {
  const file = join(agentRoot(), MODELS_FILE);
  const none: HandWritten = { models: new Map(), any: false };
  let stamp: string;
  try {
    const s = statSync(file);
    stamp = `${file}:${s.mtimeMs}:${s.size}:${s.ino}`;
  } catch {
    handRead = null;
    return none;
  }
  if (handRead?.stamp === stamp) return handRead.value;
  let value = handRead?.file === file ? handRead.value : none;
  let whole = true;
  try {
    const provider = (plainJson(readFileSync(file, "utf8")) as { providers?: Record<string, { api?: unknown; apiKey?: unknown; models?: { id?: unknown; api?: unknown }[] }> }).providers?.[FIREWORKS_PROVIDER];
    const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    value = {
      models: new Map((provider?.models ?? []).flatMap((m) => (text(m?.id) ? [[m.id as string, text(m.api) ?? text(provider?.api)]] : []))),
      ...(text(provider?.apiKey) ? { apiKey: provider!.apiKey as string } : {}),
      any: provider !== undefined,
    };
  } catch {
    whole = false;
  }
  handRead = { file, stamp, value, whole };
  return value;
}
/** Whether models.json can be read as it is now (or isn't there at all). */
const handWrittenWhole = (): boolean => (handWritten(), handRead?.whole ?? true);

let storedLast: { file: string; value: StoredProviderKey } | null = null;
/** What auth.json holds now. pi rewrites that file in place, so one caught half-written keeps what it last held. */
function storedKey(): StoredProviderKey {
  const file = piAuthPath();
  let value = storedKeyOf(FIREWORKS_PROVIDER, file);
  if (value.kind === "none" && storedLast?.file === file) {
    try {
      JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      if ((err as { code?: string }).code !== "ENOENT") value = storedLast.value;
    }
  }
  storedLast = { file, value };
  return value;
}

/** The key as it is written where pi would take it from: auth.json, else models.json, else the environment. Sova never
    asks for a command key's value (pi runs one saved in auth.json itself whenever it lists models), and a sign-in of
    another kind is no key. */
type KeyWritten = { kind: "key"; raw: string } | { kind: "command" | "none" };
function keyWritten(): KeyWritten {
  const stored = storedKey();
  if (stored.kind === "key") return { kind: "key", raw: stored.key };
  if (stored.kind !== "none") return { kind: stored.kind === "command" ? "command" : "none" };
  // Inherited through the owner's read point: models.json's own key (as written), else FIREWORKS_API_KEY.
  const written = handWritten().apiKey;
  const inForce = apiKeyInForce(FIREWORKS_PROVIDER, written !== undefined ? { modelsApiKey: written, modelsFrom: MODELS_FILE, env: {} } : {})["accounts.api-keys"];
  const raw = inForce.value[FIREWORKS_PROVIDER];
  if (inForce.why !== "inherited" || typeof raw !== "string" || raw === "") return { kind: "none" };
  return inForce.from === MODELS_FILE && raw.startsWith("!") ? { kind: "command" } : { kind: "key", raw };
}

/** One process's Fireworks provider. `stop` is a test's: a process keeps its own for its life. */
export interface InstalledFireworks {
  /** The key pi would send here now, or null (none, a command key, another kind of sign-in). */
  key(): Promise<string | null>;
  /** Have pi's own record of what is set up here follow the key and the saved list. */
  sync(): Promise<void>;
  /** The model `id` for a chat here that is on it, offered or not: handed to pi as the session's own, never listed. */
  hold(id: string): Promise<PiModel>;
  /** A session opened here: the provider minds which Fireworks model it is on. */
  follow(session: { readonly model?: { provider: string; id: string } | undefined }): void;
  /** pi's own Fireworks models, to ask about and to copy settings from. */
  pi(): PiFireworksModel[];
  stop(): void;
}

/** Put Sova's provider over pi's on `runtime`, with the list for the key in use already taken. */
export async function installFireworks(runtime: Runtime, o: {
    /** auth.json or models.json changed, so the key in use may have: instead of `sync`. */
    onKeyChange?: () => void;
    watchMs?: number;
  } = {}): Promise<InstalledFireworks | null> {
  const base = runtime.getProvider(FIREWORKS_PROVIDER) as Provider | undefined;
  if (!base) return null;
  /** Keys that name a variable ("$NAME"), and what pi made of each once it had loaded the file it is written in. */
  const expanded = new Map<string, string>();
  /** models.json's key as pi last loaded it. */
  let loadedKey: string | undefined;
  /** The key in use at this moment, read and not remembered, so nothing is ever offered for the one before it: its
      fingerprint, or null for none and for a command key; `any` when pi has some key to send with. */
  const keyNow = (): { fp: string | null; any: boolean } => {
    const now = keyWritten();
    if (now.kind !== "key") return { fp: null, any: now.kind === "command" };
    const key = now.raw.includes("$") ? expanded.get(now.raw) : now.raw;
    return { fp: key ? keyFingerprint(key) : null, any: true };
  };
  /** What models.json said as pi last loaded it, which it may go on laying over the list after an edit. */
  let laid: Pick<HandWritten, "models" | "any"> = { models: new Map(), any: false };
  const held = new Set<string>();
  const sessions = new Set<WeakRef<{ readonly model?: { provider: string; id: string } | undefined }>>();

  const ownPi = (): PiFireworksModel[] => {
    const hand = handWritten().models;
    return (base.getModels() as unknown as PiFireworksModel[]).filter((m) => !hand.has(m.id));
  };
  const toPi = (id: string, meta: FireworksMeta, as: Ours): PiModel =>
    ({ ...structuredClone(meta), id, name: fireworksModelName(id) ?? id, provider: FIREWORKS_PROVIDER, type: "chat", baseUrl: UNSETTLED, [OURS]: as }) as unknown as PiModel;

  /** The Fireworks models chats here are on, offered or not. */
  const inUse = (): Set<string> => {
    const ids = new Set(held);
    for (const ref of sessions) {
      const session = ref.deref();
      if (!session) sessions.delete(ref);
      else if (session.model?.provider === FIREWORKS_PROVIDER) ids.add(session.model.id);
    }
    return ids;
  };

  /** A model not offered, as the last check or pi's own list describes it. */
  const heldModel = (id: string): PiModel => toPi(id, fireworksEntry(readFireworksFile(), id)?.meta ?? metaOf(id, new Map(ownPi().map((m) => [m.id, m])), new Map(), new Map()), "held");

  /** The models as pi gets them, models.json's entries still to be laid over them by pi. */
  const models = (): PiModel[] => {
    const hand = handWritten().models;
    const file = readFireworksFile();
    const { fp } = keyNow();
    const out = new Map<string, PiModel>();
    if (file && fp && file.fp === fp) for (const m of file.models) if (m.state === "usable" && !m.twin && !hand.has(m.id)) out.set(m.id, toPi(m.id, m.meta, "offered"));
    // pi sends a request on through its own clients, at no address, when models.json says anything about the provider
    // and no model listed is of the request's API: only then is a chat's unoffered model listed too, to be filtered out.
    if (laid.any || handWritten().any) for (const id of inUse()) if (!out.has(id) && !hand.has(id)) out.set(id, heldModel(id));
    // pi fills an entry's missing `api` and `baseUrl` from the list below it, and drops every entry when there is
    // nothing to fill them from: each gets what pi's own list would have given it.
    const own = base.getModels();
    for (const [id, api] of new Map([...laid.models, ...hand])) {
      const from = own.find((m) => m.id === id) ?? (api ? own.find((m) => m.api === api) : undefined) ?? own.find((m) => m.api === "openai-completions") ?? own[0];
      if (from) out.set(id, { ...from, id, [OURS]: "standin" } as unknown as PiModel);
    }
    return [...out.values()];
  };
  const offered = <T>(list: readonly T[]): T[] => (keyNow().any ? list.filter((m) => (oursOf(m) ?? "offered") === "offered") : []);

  /** The key in use now, for a request pi resolved `given` for. Undefined while what is written can't be told: a name
      pi hasn't read yet, or a command that replaced another key while the request waited. */
  const keyFor = (given: string, asked?: Asked): string | undefined => {
    const now = keyWritten();
    if (now.kind === "key") return now.raw.includes("$") ? expanded.get(now.raw) : now.raw;
    if (now.kind === "none") throw new Error(FIREWORKS_NO_KEY);
    return asked?.key.kind === "key" ? undefined : given;
  };
  /** Where this request goes: the address settled for the very key it carries, or a refusal with nothing sent. */
  const settled = <O extends { apiKey?: string }>(model: StreamArgs[0], options: O | undefined, asked?: Asked): [StreamArgs[0], O] => {
    if (!options?.apiKey) throw new Error(FIREWORKS_NO_KEY);
    // The user's own entry goes where it says, with the key pi gave it unless another took over while it waited.
    if (!oursOf(model) && model.baseUrl !== UNSETTLED) {
      const same = !asked || JSON.stringify(asked.key) === JSON.stringify(keyWritten());
      return [model, same ? options : { ...options, apiKey: keyFor(options.apiKey, asked) ?? options.apiKey }];
    }
    // pi goes on with a key it loaded from models.json until its next refresh: the one written now is the key in use.
    // Until pi has said what a name written there stands for, what it hands over may be what the last one did.
    const key = keyFor(options.apiKey, asked);
    const file = readFireworksFile();
    if (!key || !file || file.fp !== keyFingerprint(key) || !file.checkedAt) throw new Error(FIREWORKS_NOT_CHECKED);
    return [{ ...model, baseUrl: fireworksBaseUrl(file.host, model.api) }, { ...options, apiKey: key }];
  };
  const send = (plain: boolean, model: StreamArgs[0], context: StreamArgs[1], options: StreamArgs[2], asked?: Asked) => {
    const [to, using] = settled(model, options, asked);
    return plain ? base.stream(to, context, using) : base.streamSimple(to, context, using);
  };
  /** A request whose turn has come: its key and address are settled only now. A refusal is a reply, since a thrown one
      reaches the chat with the extension's name before it. */
  const turn: StreamSimple = (model, context, options) => {
    const { [ASKED]: asked, ...rest } = (options ?? {}) as NonNullable<StreamArgs[2]> & { [ASKED]?: Asked };
    return lazyStream(model, async () => send(asked?.plain ?? false, model, context, rest, asked), undefined, options?.signal);
  };
  /** `turn` behind the request limit's queue, once the provider-limits extension has wrapped it (P57). */
  let limited: StreamSimple | undefined;
  const ask = (plain: boolean) => (model: StreamArgs[0], context: StreamArgs[1], options: StreamArgs[2]) => {
    if (!limited) return send(plain, model, context, options);
    settled(model, options); // what would be refused now is refused now, not after its wait
    return limited(model, context, { ...options, [ASKED]: { key: keyWritten(), plain } } as StreamArgs[2]);
  };

  /** With no key, pi refuses a message before it reaches the provider, with its terminal's advice and no reply in the
      chat. While a chat here is on a Fireworks model the provider says it is set up, so `settled` refuses it instead. */
  const keyAuth = base.auth.apiKey;
  const auth: Provider["auth"] = keyAuth
    ? {
        ...base.auth,
        apiKey: {
          ...keyAuth,
          async check(input) {
            const own = keyAuth.check ? await keyAuth.check(input) : await keyAuth.resolve(input).then((r) => (r ? { type: "api_key" as const, source: r.source } : undefined));
            return own ?? (inUse().size ? { type: "api_key", source: "no key" } : undefined);
          },
          resolve: async (input) => (await keyAuth.resolve(input)) ?? (inUse().size ? { auth: {}, source: "no key" } : undefined),
        },
      }
    : base.auth;

  const provider = {
    ...base,
    auth,
    name: FIREWORKS_NAME,
    getModels: models,
    getAllModels: models,
    filterModels: offered,
    filterAllModels: offered,
    stream: ask(true),
    streamSimple: ask(false),
  } as Provider;
  runtime.registerNativeProvider(provider);
  /** Until an extension of the user's own registers Fireworks: from then on it is that extension's, as pi has it. */
  const inForce = () => runtime.getRegisteredNativeProvider(FIREWORKS_PROVIDER) === provider;

  // Any registration makes pi drop this provider, and two of Sova's own extensions make one, told here by their marks
  // (P57). A request limit brings a stream alone: it is given `turn` to wrap, and what it makes of it is what requests
  // go through. Thinking levels bring the hand-written models alone, as a fixed list, while nothing else is listed:
  // that one is let go, and those models stay as written. Every other call is pi's to answer.
  const register = runtime.registerProvider.bind(runtime);
  const registered = runtime.getRegisteredProviderConfig.bind(runtime);
  runtime.registerProvider = (id, config) => {
    if (id === FIREWORKS_PROVIDER && inForce()) {
      const { models: list, streamSimple } = config;
      if (!list && streamSimple && LIMITED in streamSimple) return void (limited = streamSimple);
      if (list?.length && list.every((m) => LEVELED in m)) return;
    }
    register(id, config);
  };
  // The extension wraps the stream of the one API named here. `turn` serves every API the provider has.
  runtime.getRegisteredProviderConfig = (id) => (id === FIREWORKS_PROVIDER && inForce() ? { api: "openai-completions", streamSimple: limited ?? turn } : registered(id));

  // What pi answers as available is a list it made earlier, and for a moment at each refresh one it hasn't filtered.
  // Its Fireworks part is made when it is asked for instead, so a pick, an agent's model list and a new chat go by the
  // key and the check of that moment, in a chat open since before either (P56).
  const withCurrent = <T extends { provider: string }>(list: readonly T[]): readonly T[] => {
    if (!inForce()) return list;
    const at = list.findIndex((m) => m.provider === FIREWORKS_PROVIDER);
    const rest = list.filter((m) => m.provider !== FIREWORKS_PROVIDER);
    rest.splice(at < 0 ? rest.length : at, 0, ...(offered(runtime.getModels(FIREWORKS_PROVIDER)) as unknown as T[]));
    return rest;
  };
  // One at a time: this module's refreshes and every read of the whole list. pi lets a refresh of one provider void
  // a whole read already running, which then answers the list from before, a sign-in or sign-out too (P58).
  let chain: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work);
    chain = run.catch(() => undefined);
    return run;
  };
  const available = runtime.getAvailable.bind(runtime);
  const snapshot = runtime.getAvailableSnapshot.bind(runtime);
  // A refresh outside this queue (pi's own sign-in and sign-out, a provider registering itself, Sova's refresh of the
  // Claude Code provider) can still void a whole read. pi counts its passes in a field TypeScript marks private, bumped
  // as a pass starts and by each such refresh: a read whose count moved runs again, up to WHOLE_PASSES passes, then
  // answers what pi has. With no such field, one pass (P58).
  const passes = (): number | undefined => {
    const n = (runtime as unknown as { availabilityRefreshSeq?: unknown }).availabilityRefreshSeq;
    return typeof n === "number" ? n : undefined;
  };
  const whole = async (options: Parameters<typeof available>[1]) => {
    for (let pass = 1; ; pass++) {
      const read = available(undefined, options);
      const mine = passes();
      const list = await read;
      if (mine === undefined || passes() === mine || pass >= WHOLE_PASSES) return list;
    }
  };
  runtime.getAvailable = async (provider, options) => {
    const list = await (provider === undefined ? inTurn(() => whole(options)) : available(provider, options));
    return provider === undefined || provider === FIREWORKS_PROVIDER ? withCurrent(list) : list;
  };
  runtime.getAvailableSnapshot = () => withCurrent(snapshot());

  /** `load`: the refresh, run in its turn by a caller not already in one (P58). */
  const keyBy = (load: () => Promise<void>) => async (): Promise<string | null> => {
    const now = keyWritten();
    if (now.kind !== "key") return null;
    // As written, which is what pi sends once it has loaded the file again; only a name it stands for is pi's to say.
    if (!now.raw.includes("$")) return now.raw;
    if (handWritten().apiKey !== loadedKey) await load();
    const value = (await runtime.getAuth(FIREWORKS_PROVIDER).catch(() => undefined))?.auth.apiKey || null;
    if (value) expanded.set(now.raw, value);
    return value;
  };
  // pi's own record of which providers have a key, and its copy of models.json, follow only a refresh.
  const refresh = async () => {
    // pi would load a half-written models.json as empty. The rest of that write is a change, and brings us back here.
    if (!handWrittenWhole()) return;
    const before = handWritten();
    laid = { models: new Map([...laid.models, ...before.models]), any: laid.any || before.any };
    await runtime.refresh({ allowNetwork: false, providers: [FIREWORKS_PROVIDER] });
    loadedKey = before.apiKey;
    const now = handWritten();
    laid = { models: new Map([...before.models, ...now.models]), any: before.any || now.any };
  };
  const sync = (): Promise<void> =>
    inTurn(async () => {
      await refresh();
      await keyBy(refresh)();
    });
  await sync();

  const listFile = fireworksFile();
  const authFile = piAuthPath();
  const modelsFile = join(agentRoot(), MODELS_FILE);
  type Seen = { mtimeMs: number; ino: number; size: number };
  // By path, through any link to what it points at now: a file replaced, or a link pointed elsewhere, is a change too.
  const onChange = (then: () => void) => (cur: Seen, prev: Seen) => {
    if (cur.mtimeMs !== prev.mtimeMs || cur.ino !== prev.ino || cur.size !== prev.size) then();
  };
  const resync = () => void sync().catch((err) => console.warn("[fireworks] models not re-applied:", err instanceof Error ? err.message : String(err)));
  const onList = onChange(resync);
  const onAuth = onChange(o.onKeyChange ?? resync);
  const watching = { interval: o.watchMs ?? 1000, persistent: false };
  watchFile(listFile, watching, onList);
  watchFile(authFile, watching, onAuth);
  watchFile(modelsFile, watching, onAuth);

  return {
    key: keyBy(() => inTurn(refresh)),
    sync,
    async hold(id) {
      if (!held.has(id)) {
        held.add(id);
        await inTurn(refresh);
      }
      return (runtime.getModel(FIREWORKS_PROVIDER, id) as PiModel | undefined) ?? heldModel(id);
    },
    follow: (session) => void sessions.add(new WeakRef(session)),
    pi: ownPi,
    stop() {
      unwatchFile(listFile, onList);
      unwatchFile(authFile, onAuth);
      unwatchFile(modelsFile, onAuth);
    },
  };
}

// -- this process's one --------------------------------------------------------------------------------------

let installed: InstalledFireworks | null = null;
/** Set by the server only: what a changed auth.json or models.json sets off beyond taking the new key. */
let onKey: (() => void) | null = null;

/** getModelRuntime's step (open.ts), before anything can open a chat on the runtime. Never throws. */
export async function installFireworksHere(runtime: Runtime): Promise<void> {
  try {
    installed = await installFireworks(runtime, { onKeyChange: () => (onKey ? onKey() : void installed?.sync().catch(() => undefined)) });
  } catch (err) {
    console.warn(`[fireworks] provider: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function here(): Promise<InstalledFireworks | null> {
  await (await import("./open")).getModelRuntime();
  return installed;
}

/**
 * A session about to open whose file records a Fireworks model: the model it must open on, offered or not and with
 * or without a key. Handed to pi as the session's model, since pi restores a recorded one only while its provider
 * has a key, and otherwise moves the chat, its history with it, to another provider's without a word.
 */
export async function recordedFireworksModel(recorded: { provider?: string; modelId?: string } | null | undefined): Promise<PiModel | undefined> {
  return recorded?.provider === FIREWORKS_PROVIDER && recorded.modelId ? installed?.hold(recorded.modelId) : undefined;
}

/** A session opened here (InstalledFireworks.follow). */
export function followFireworksSession(session: Parameters<InstalledFireworks["follow"]>[0]): void {
  installed?.follow(session);
}

/** The saved list when it is the key in use's, else null. models.json's entries are left out: they aren't the check's. */
export async function fireworksList(): Promise<FireworksListFile | null> {
  const key = await (await here())?.key();
  const file = readFireworksFile();
  if (!key || !file || file.fp !== keyFingerprint(key)) return null;
  const hand = handWritten().models;
  return hand.size ? { ...file, models: file.models.filter((m) => !hand.has(m.id)) } : file;
}

/** What kind of key is in use: a command key (`!…`) is one, though nothing is ever checked with it. */
export async function fireworksKeyKind(): Promise<"key" | "command" | "none"> {
  if (keyWritten().kind === "command") return "command";
  return (await (await here())?.key()) ? "key" : "none";
}

/** The model for `ref` when it is a US version hidden only by its usable standard one (a worker started from a chat
    that is on it); undefined for any other ref. */
export async function fireworksTwin(ref: string): Promise<PiModel | undefined> {
  if (!ref.startsWith(`${FIREWORKS_PROVIDER}/`)) return undefined;
  const id = ref.slice(FIREWORKS_PROVIDER.length + 1);
  if (!fireworksEntry(await fireworksList(), id)?.twin) return undefined;
  return installed?.hold(id);
}

// -- the server's check --------------------------------------------------------------------------------------

/** What a check runs on; a test hands in its own. */
export interface FireworksCheckerDeps {
  installed(): Promise<InstalledFireworks | null>;
  request?: Request;
  enabled?: boolean;
  now?: () => number;
}
export interface FireworksChecker extends ModelCheck {
  enabled: boolean;
  /** Compare the key in use with the last one seen; another one drops a running check and starts its own. Resolves
      once the new key is taken (its check then shows as running), not when that check ends. */
  keyChanged(): Promise<void>;
  /** At startup: the key in use is the saved list's own, so only the timer is owed. */
  adopt(fp: string): void;
}

export function createFireworksChecker(deps: FireworksCheckerDeps): FireworksChecker {
  const enabled = deps.enabled ?? modelFetchEnabled(process.env);
  const now = deps.now ?? Date.now;
  const request: Request = deps.request ?? ((url, init) => fetch(url, init));
  let running: { fp: string; stop: AbortController } | null = null;
  let seen: string | null | undefined;

  const run = async (): Promise<FireworksAttempt> => {
    const fw = await deps.installed();
    for (;;) {
      const key = await fw?.key();
      if (!fw || !key) {
        seen = null;
        return { at: now(), ok: true };
      }
      const fp = keyFingerprint(key);
      seen = fp;
      const mine = { fp, stop: new AbortController() };
      running = mine;
      try {
        const record = await checkFireworks({ key, fp, request, pi: fw.pi(), exclude: new Set(handWritten().models.keys()), previous: readFireworksFile(), now, signal: mine.stop.signal });
        // Findings of a key no longer in use are dropped, and the one that took over is checked.
        const still = await fw.key();
        if (mine.stop.signal.aborted || !still || keyFingerprint(still) !== fp) continue;
        writeFireworksFile(record);
        await fw.sync();
        if (seen !== fp) continue;
        return record.last;
      } catch (error) {
        if (mine.stop.signal.aborted) continue;
        console.warn(`[fireworks] check failed: ${cleanReason(error instanceof Error ? error.message : String(error), key)}`);
        throw new Error(cleanReason(error instanceof Error ? error.message : String(error), key));
      } finally {
        if (running === mine) running = null;
      }
    }
  };
  /** When and how a check went, as the timer reads it. */
  const timing = (r: FireworksAttempt): CheckRecord => ({ at: r.at, ok: r.ok, ...(r.error ? { error: r.error } : {}), ...(r.retryAt ? { retryAt: r.retryAt } : {}) });
  const last = () => {
    const file = readFireworksFile();
    return file && file.fp === seen ? timing(file.last) : undefined;
  };
  const check = createModelCheck({ enabled, run: async () => timing(await run()), last });

  return {
    ...check,
    enabled,
    async keyChanged() {
      const fw = await deps.installed();
      if (!fw) return;
      await fw.sync();
      const key = await fw.key();
      const fp = key ? keyFingerprint(key) : null;
      const changed = fp !== seen;
      seen = fp;
      if (running && running.fp !== fp) running.stop.abort();
      if (!changed || !fp) return;
      // A check that was just ending when the key changed is joined, not redone: then this key is still owed one.
      void check.checkNow().then(() => {
        if (enabled && seen === fp && readFireworksFile()?.fp !== fp) void check.checkNow();
      });
    },
    adopt(fp) {
      seen = fp;
    },
  };
}

let checker: FireworksChecker | null = null;
/** The server's check, made on first use (the routes, or startup). */
export const fireworksCheck = (): FireworksChecker => (checker ??= createFireworksChecker({ installed: here }));
/** A key may have changed here (a save, a removal, auth.json or models.json written by anyone). An extra call is harmless. */
export const fireworksKeyChanged = (): Promise<void> => fireworksCheck().keyChanged();

/** Startup (server/index.ts), the server only: the key compared with the saved list's, the timer, and the files a key can be in followed. */
export async function startFireworks(): Promise<void> {
  onKey = () => void fireworksKeyChanged().catch(() => undefined);
  const fw = await here();
  const key = await fw?.key();
  const file = readFireworksFile();
  const check = fireworksCheck();
  if (key && file?.fp === keyFingerprint(key)) check.adopt(file.fp);
  else await check.keyChanged();
  check.start();
}
