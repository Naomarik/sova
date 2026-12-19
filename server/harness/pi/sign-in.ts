// A model provider's sign-in through pi's own login code (§app.openai-login): pi signs in, stores the
// credential in its auth.json under its own lock (the store chats and pi /login read) and signs out.
// Sova answers pi's questions itself: the method menu by the method asked for, the browser route's
// paste-back from the dialog; pi's own text never reaches the user (quirk P37).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CredentialSynchronizationError, ModelRuntime, readStoredCredential } from "@earendil-works/pi-coding-agent";
import type { ProviderKeyStore, ProviderSignIn, SignInHandlers, SignInMethod, SignInOutcome, StoredProviderKey } from "../../../shared/harness";
import type { UsageProvider } from "../../../shared/protocol";
import { ACCOUNTS } from "../../../shared/settings/accounts";
import { inForce } from "../../../shared/settings/in-force";
import type { InForceOf } from "../../../shared/settings-kit/read-point";
import { agentRoot } from "../../state-root";

/** The ids of pi's method menu (openai-codex's `select` prompt), by Sova's method (quirk P37). */
export const PI_METHOD_IDS: Record<SignInMethod, string> = { code: "device_code", browser: "browser" };

/** What pi's AuthInteraction asks and tells, as far as this file reads it (pi-ai's AuthPrompt and AuthEvent). */
type PiPrompt = { type: string; message?: string; options?: readonly { id: string }[]; signal?: AbortSignal };
type PiEvent =
  | { type: "device_code"; userCode: string; verificationUri: string; expiresInSeconds?: number }
  | { type: "auth_url"; url: string }
  | { type: "progress" | "info"; message: string };

/** pi's error when OpenAI answers the code request with 404: the code route isn't offered (quirk P37). */
export const PI_CODE_REFUSED = /device code login is not enabled/i;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A throwaway model runtime on the store at `authPath`: no models file, no network, nothing refreshed at start. */
function runtimeFor(authPath: string): Promise<ModelRuntime> {
  return ModelRuntime.create({ authPath, modelsPath: null, allowModelNetwork: false, refreshOnCreate: false });
}

/**
 * pi's AuthInteraction for one sign-in. `shown` turns true once the user has something to act on
 * (a code or a link); a code route that fails before that with pi's 404 text was refused by the provider.
 */
export function piInteraction(method: SignInMethod, handlers: SignInHandlers, signal: AbortSignal, shown: { value: boolean }) {
  return {
    signal,
    async prompt(prompt: PiPrompt): Promise<string> {
      if (prompt.type === "select") {
        const want = PI_METHOD_IDS[method];
        if (!prompt.options?.some((o) => o.id === want)) throw new Error(`This provider has no ${method === "code" ? "code" : "browser"} sign-in`);
        return want;
      }
      if (prompt.type === "manual_code") {
        const signals = [signal, ...(prompt.signal ? [prompt.signal] : [])];
        return handlers.askAddress(AbortSignal.any(signals));
      }
      throw new Error("The sign-in asked for something Sova can't answer");
    },
    notify(event: PiEvent): void {
      if (event.type === "device_code") {
        shown.value = true;
        handlers.onEvent({
          type: "code",
          userCode: event.userCode,
          url: event.verificationUri,
          ...(typeof event.expiresInSeconds === "number" ? { expiresInMs: event.expiresInSeconds * 1000 } : {}),
        });
      } else if (event.type === "auth_url") {
        shown.value = true;
        handlers.onEvent({ type: "url", url: event.url });
      } else if (event.type === "progress") {
        handlers.onEvent({ type: "finishing" });
      }
      // `info` and pi's instructions are pi's wording for its terminal: never shown.
    },
  };
}

/** pi's sign-in over the auth.json at `authPath()` (the agent directory's, read at each call). */
export function piProviderSignIn(authPath: () => string): ProviderSignIn {
  return {
    async signIn(provider, method, handlers, signal): Promise<SignInOutcome> {
      const shown = { value: false };
      try {
        const runtime = await runtimeFor(authPath());
        await runtime.login(provider, "oauth", piInteraction(method, handlers, signal, shown) as never);
        return { ok: true };
      } catch (error) {
        // Stored, but this throwaway runtime's own model list failed to follow: the sign-in is saved.
        if (error instanceof CredentialSynchronizationError) return { ok: true };
        if (signal.aborted) return { ok: false, error: "Cancelled", cancelled: true };
        if (method === "code" && !shown.value && PI_CODE_REFUSED.test(message(error))) return { ok: false, error: message(error), refused: true };
        return { ok: false, error: message(error) };
      }
    },
    async signOut(provider): Promise<void> {
      const runtime = await runtimeFor(authPath());
      try {
        await runtime.logout(provider);
      } catch (error) {
        if (!(error instanceof CredentialSynchronizationError)) throw error;
      }
    },
  };
}

/** What pi's api-key login asks for the key, as far as this file reads it (pi-ai's `envApiKeyAuth`, quirk P38). */
const PI_KEY_PROMPT = "secret";

/** What pi's auth.json holds for `provider`, read without resolving a key (a `!command` key is never run). */
export function storedKeyOf(provider: string, authPath: string): StoredProviderKey {
  let credential: { type?: unknown; key?: unknown } | undefined;
  try {
    credential = readStoredCredential(provider, authPath) as typeof credential;
  } catch {
    return { kind: "none" };
  }
  if (!credential) return { kind: "none" };
  if (credential.type !== "api_key") return { kind: "other" };
  if (typeof credential.key !== "string" || !credential.key) return { kind: "none" };
  return credential.key.startsWith("!") ? { kind: "command" } : { kind: "key", key: credential.key };
}

/**
 * Pay-as-you-go API keys in pi's auth.json at `authPath()` (§app/provider-keys, quirk P38): stored by pi's own
 * api-key login (`ModelRuntime.login(provider, "api_key")`, its key prompt answered with the key) and removed by
 * its logout, each a modify or delete under pi's lock, so login sync reads a save as a login and a removal as a
 * logout. The runtime is a throwaway one on the agent dir's models.json (`modelsPath()`), so a provider
 * models.json defines (ollama-cloud) is known too; it fetches nothing.
 */
export function piProviderKeys(authPath: () => string, modelsPath: () => string): ProviderKeyStore {
  const runtime = () => ModelRuntime.create({ authPath: authPath(), modelsPath: modelsPath(), allowModelNetwork: false, refreshOnCreate: false });
  /** Stored, but the throwaway runtime's own model list didn't follow: the change is saved all the same. */
  const saved = (error: unknown) => {
    if (!(error instanceof CredentialSynchronizationError)) throw error;
  };
  return {
    async setApiKey(provider, key) {
      if (storedKeyOf(provider, authPath()).kind === "other") throw new Error("This provider holds a sign-in of another kind here; sign it out first");
      const rt = await runtime();
      const interaction = {
        async prompt(prompt: PiPrompt): Promise<string> {
          if (prompt.type !== PI_KEY_PROMPT) throw new Error("The key login asked for something Sova can't answer");
          return key;
        },
        notify() {},
      };
      await rt.login(provider, "api_key", interaction as never).then(() => undefined, saved);
    },
    async removeApiKey(provider) {
      const held = storedKeyOf(provider, authPath()).kind;
      if (held === "none") return;
      if (held === "other") throw new Error("This provider holds a sign-in of another kind here, not an API key");
      const rt = await runtime();
      await rt.logout(provider).then(() => undefined, saved);
    },
    storedKey: (provider) => storedKeyOf(provider, authPath()),
    async apiKeyProviders() {
      const rt = await runtime();
      return rt
        .getProviders()
        .filter((p) => typeof (p as { auth?: { apiKey?: { login?: unknown } } }).auth?.apiKey?.login === "function")
        .map((p) => ({ id: p.id, name: p.name || p.id }));
    },
  };
}

// ---- Settings → Accounts' API keys: the auth.json read point (rule R3) ------------------------------------------

/** The environment variable whose key serves a provider when nothing is saved here (pi reads the same ones). */
export const ENV_KEYS: Record<string, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  zai: "ZAI_API_KEY",
  fireworks: "FIREWORKS_API_KEY",
};

/** The agent directory's pi credential store: `<agent dir>/auth.json` (or a test's own directory). */
export const piAuthPath = (agentDir: string = agentRoot()): string => join(agentDir, "auth.json");

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The settings file read afresh: parsed JSON, or undefined when it is missing or not JSON. A leading byte-order mark is stripped before parsing, as pi does. */
function authDocument(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

/** A stored credential as pi keeps it: read through pi's readStoredCredential without resolving a key (a `!command` is never run). */
function storedCredential(provider: string, file: string): { type?: unknown; key?: unknown } | undefined {
  try {
    return readStoredCredential(provider, file) as { type?: unknown; key?: unknown } | undefined;
  } catch {
    return undefined;
  }
}

/** The `{ [provider]: keyText }` map of a document's stored API keys: each own provider whose entry is an api_key (a `!command` key's text included, never run); an oauth sign-in is not an API key. */
function apiKeysOf(doc: Record<string, unknown>, file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const provider of Object.keys(doc)) {
    const cred = storedCredential(provider, file);
    if (cred && cred.type === "api_key" && typeof cred.key === "string" && cred.key !== "") out[provider] = cred.key;
  }
  return out;
}

/** Settings → Accounts' read point answer: the API-key map in force, what is stored and why. */
export type ApiKeysInForce = InForceOf<"accounts.api-keys">;

/**
 * The one read point of Settings → Accounts' API keys (rule R3): `auth.json`'s stored API keys as Settings' map
 * `{ [provider]: keyText }` — every own provider whose entry pi keeps as an api_key (a `!command` key's text is part of
 * the stored value and is never run), oauth sign-ins left out — what is stored and why, read afresh at every call. A
 * missing, unreadable, non-JSON or non-object file holds none (the default, {}); a file holding no api_key entry still
 * reads as stored {}. pi's own runtime reads `auth.json` itself for chats and workers (it is pi's file).
 */
export function authInForce(file: string = piAuthPath()): ApiKeysInForce {
  const doc = authDocument(file);
  return {
    "accounts.api-keys": inForce(ACCOUNTS["accounts.api-keys"], {
      doc,
      parse: (raw) => (isRec(raw) ? apiKeysOf(raw, file) : undefined),
    }),
  };
}

export type ApiKeyOptions = { file?: string; env?: NodeJS.ProcessEnv } & (
  | { modelsApiKey?: undefined; modelsFrom?: undefined }
  | {
      /** The key the caller read for this provider in its models file, as written (a `!command` text is kept as written, never run). */
      modelsApiKey: string;
      /** What the caller calls that models file; it is the answer's `from` when its key serves. */
      modelsFrom: string;
    }
);

/**
 * The same read point narrowed to one provider: its API key in force — the one saved in `auth.json` (why "stored",
 * a `!command` key's text included), else the provider's environment variable (why "inherited", from its name; every
 * provider whose variable that is is in ENV_KEYS), else `modelsApiKey` when the caller read one from its models file
 * (why "inherited", from the caller's `modelsFrom`), else the default, {}. Another kind of sign-in kept for the provider
 * (oauth) is no API key and nothing wider serves it. Read afresh at every call.
 */
export function apiKeyInForce(provider: string, opts: ApiKeyOptions = {}): ApiKeysInForce {
  const { file = piAuthPath(), env = process.env, modelsApiKey, modelsFrom } = opts;
  const map = authInForce(file)["accounts.api-keys"].stored;
  const stored = map === undefined ? undefined : Object.hasOwn(map, provider) ? { [provider]: map[provider]! } : {};
  const answer = (value: Record<string, unknown>, why: "stored" | "inherited" | "default", from?: string): ApiKeysInForce => ({
    "accounts.api-keys": { value, why, stored, ...(from ? { from } : {}) },
  });
  if (stored && Object.hasOwn(stored, provider)) return answer({ [provider]: stored[provider]! }, "stored");
  if (storedKeyOf(provider, file).kind === "other") return answer({}, "default");
  const envName = ENV_KEYS[provider];
  const envValue = envName ? env[envName] : undefined;
  if (typeof envValue === "string" && envValue !== "") return answer({ [provider]: envValue }, "inherited", envName);
  if (typeof modelsApiKey === "string" && modelsApiKey !== "" && typeof modelsFrom === "string" && modelsFrom !== "") return answer({ [provider]: modelsApiKey }, "inherited", modelsFrom);
  return answer({}, "default");
}

/** The JWT claim OpenAI keeps the account's profile under. */
const OPENAI_PROFILE_CLAIM = "https://api.openai.com/profile";
const EMAIL = /^[^\s@]{1,128}@[^\s@]{1,253}$/;

/**
 * An OpenAI access token's email (`https://api.openai.com/profile` → `email`), decoded from its
 * payload and nothing else: no signature is checked, as this is a label. Anything that isn't a
 * plain email address gives nothing.
 */
export function emailOf(token: unknown): { email?: string } {
  if (typeof token !== "string") return {};
  const payload = token.split(".")[1];
  if (!payload) return {};
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const email = isRec(claims) && isRec(claims[OPENAI_PROFILE_CLAIM]) ? claims[OPENAI_PROFILE_CLAIM].email : undefined;
    return typeof email === "string" && EMAIL.test(email) ? { email } : {};
  } catch {
    return {};
  }
}

/** auth.json keys fetch.ts reads an API key from, by usage provider. */
const API_KEY_ENTRIES: [string, UsageProvider["id"]][] = [["ollama-cloud", "ollama"], ["zai", "zai"], ["deepseek", "deepseek"]];

/** What pi's auth.json says for the usage view: the OpenAI sign-in's expiry and email, and which providers' keys are stored — numbers, flags and the one email label, never a token or key. */
export interface PiAuthFacts {
  openai?: { expiresAt?: number; email?: string };
  apiKeys: UsageProvider["id"][];
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const has = (v: unknown): boolean => typeof v === "string" && v.length > 0;

/** The auth.json facts the usage view reads (§app.usage): its openai-codex sign-in and stored API keys, read afresh at every call; undefined when the file is missing, unreadable or not an object. */
export function piAuthFacts(file: string = piAuthPath()): PiAuthFacts | undefined {
  const doc = authDocument(file);
  if (!isRec(doc)) return undefined;
  const codex = doc["openai-codex"];
  return {
    ...(isRec(codex) && has(codex.access) ? { openai: { expiresAt: num(codex.expires), ...emailOf(codex.access) } } : {}),
    apiKeys: API_KEY_ENTRIES.filter(([key]) => isRec(doc[key]) && has((doc[key] as Record<string, unknown>).key)).map(([, id]) => id),
  };
}
