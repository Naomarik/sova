// What may make a decision provider available, or change which one answers (§app.decisions/attention-signals,
// §app.message-labels/labelling): the files that hold the providers' credentials and settings, written by whatever
// process (Settings → Accounts, a sign-in flow, pi's /login in a terminal, a synced login, the Jev key, the Decisions
// settings). A file watch on their folders tells of each write: nothing polls. The background passes that wait on a
// provider (attention signals, message labels) run again then, so pending decisions resume without a session event.
// A write that leaves which providers are usable as it was (a sign-in's token refresh rewriting auth.json) restarts
// nothing, unless a provider is held out by a failure (a key replaced after a rejection). Node built-ins only.

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { followFolder } from "./folder-follow";
import { join } from "node:path";

export interface ProviderFiles {
  /** pi's agent directory: auth.json (API keys and sign-ins), models.json (providers' keys), claude-accounts.json. */
  agentDir: string;
  /** Sova's state root: decisions.json (Jev's switch, the fallback model), provider-keys.json, secrets/jev-key. */
  stateRoot: string;
}

const AGENT_FILES = new Set(["auth.json", "models.json", "claude-accounts.json"]);
const STATE_FILES = new Set(["decisions.json", "provider-keys.json", "secrets"]);
const SECRET_FILES = new Set(["jev-key"]);

/** How long writes gather before one change is told (a write is a temp file and a rename). */
export const PROVIDERS_SETTLE_MS = 500;

/** Credential files a sign-in rewrites on its own (a token refresh): their secrets count only as present or not. */
const CREDENTIAL_FILES = new Set(["auth.json", "models.json", "claude-accounts.json"]);
/** Fields whose value is a secret or changes with every refresh; only whether one is set counts. */
const SECRET_FIELD = /^(access|refresh|expires|expiresAt|expires_at|key|apiKey|api_key|token|accessToken|refreshToken|access_token|refresh_token|idToken|secret|password)$/i;

/**
 * What in one file can make a provider usable or change which one answers, as a digest (never the secret itself): for
 * a credential file its structure, with each secret field reduced to present or not (a refreshed token reads the
 * same; a provider signed in or out, an account added, does not); for the settings and the Jev key their whole text.
 * Missing or unreadable: "".
 */
export function providerFingerprint(name: string, path: string): string {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return "";
  }
  let basis = text;
  if (CREDENTIAL_FILES.has(name)) {
    try {
      basis = JSON.stringify(JSON.parse(text), (k, v) => (k && SECRET_FIELD.test(k) ? v !== null && v !== undefined && v !== "" : v));
    } catch {
      // half-written or not JSON: its text, so the write that completes it reads as a change
    }
  }
  return createHash("sha256").update(basis).digest("hex");
}

/**
 * Tells `changed` (once per burst) when a file that holds a decision provider's credentials or settings is written,
 * added or removed and what it says about the providers changed (providerFingerprint), or on any such write while
 * `held()` says a provider is held out by a failure (its breaker open: a replaced key is worth trying at once).
 * Returns the stop. A folder that can't be watched yet (secrets/ before the first key) is watched once it appears.
 */
export function watchDecisionProviders(files: ProviderFiles, changed: () => void, opts: { settleMs?: number; held?: () => boolean } = {}): () => void {
  /** secrets/'s follow, while the folder is there, and which folder it follows. */
  let secretsWatch: { stop: () => void; id: string } | null = null;
  const secrets = join(files.stateRoot, "secrets");
  const tracked: [name: string, path: string][] = [
    ...[...AGENT_FILES].map((n): [string, string] => [n, join(files.agentDir, n)]),
    ...[...STATE_FILES].filter((n) => n !== "secrets").map((n): [string, string] => [n, join(files.stateRoot, n)]),
    ...[...SECRET_FILES].map((n): [string, string] => [n, join(secrets, n)]),
  ];
  const prints = (): Map<string, string> => new Map(tracked.map(([n, p]) => [p, providerFingerprint(n, p)]));
  let last = prints();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (): void => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (stopped) return;
      const now = prints();
      const moved = [...now].some(([p, f]) => last.get(p) !== f);
      last = now;
      if (moved || opts.held?.()) changed();
    }, opts.settleMs ?? PROVIDERS_SETTLE_MS);
    timer.unref?.();
  };
  const dirId = (dir: string): string | null => {
    try {
      const s = statSync(dir);
      return s.isDirectory() ? `${s.dev}:${s.ino}` : null;
    } catch {
      return null;
    }
  };
  const heard = (names: ReadonlySet<string>, also?: (name: string) => void) => (n: string | null): void => {
    if (n === null || names.has(n)) {
      also?.(n ?? "");
      soon();
    }
  };
  // secrets/ is followed while it is there (a lost watch comes back by itself, server/folder-follow.ts); its making,
  // replacing and removing are told by the state root's events for it, so nothing is tried while it is missing.
  const reconcileSecrets = (): void => {
    if (stopped) return;
    const id = dirId(secrets);
    if (secretsWatch?.id === id) return;
    secretsWatch?.stop();
    secretsWatch = id === null ? null : { stop: followFolder(secrets, heard(SECRET_FILES)), id };
  };
  // The agent folder and the state root exist while Sova runs; either missing at the start, or its watch lost, is
  // watched again by itself (server/folder-follow.ts), and what changed meanwhile looked at then. secrets/ follows the
  // state root's events for it.
  const roots = [
    followFolder(files.agentDir, heard(AGENT_FILES)),
    followFolder(
      files.stateRoot,
      heard(STATE_FILES, (name) => {
        if (name === "secrets" || name === "") reconcileSecrets();
      }),
    ),
  ];
  reconcileSecrets();
  return () => {
    stopped = true;
    for (const stop of roots) stop();
    if (timer) clearTimeout(timer);
    secretsWatch?.stop();
    secretsWatch = null;
  };
}
