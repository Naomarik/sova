// What may make a decision provider available, or change which one answers (§app.decisions/attention-signals,
// §app.message-labels/labelling): the files that hold the providers' credentials and settings, written by whatever
// process (Settings → Accounts, a sign-in flow, pi's /login in a terminal, a synced login, the Jev key, the Decisions
// settings). A file watch on their folders tells of each write: nothing polls. The background passes that wait on a
// provider (attention signals, message labels) run again then, so pending decisions resume without a session event.
// Node built-ins only.

import { type FSWatcher, watch } from "node:fs";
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

/**
 * Tells `changed` (once per burst) when a file that holds a decision provider's credentials or settings is written,
 * added or removed. Returns the stop. A folder that can't be watched yet (secrets/ before the first key) is watched
 * once it appears.
 */
export function watchDecisionProviders(files: ProviderFiles, changed: () => void, opts: { settleMs?: number } = {}): () => void {
  const watchers = new Map<string, FSWatcher>();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (): void => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!stopped) changed();
    }, opts.settleMs ?? PROVIDERS_SETTLE_MS);
    timer.unref?.();
  };
  const add = (dir: string, names: ReadonlySet<string>, also?: (name: string) => void): void => {
    if (watchers.has(dir)) return;
    try {
      const w = watch(dir, { persistent: false }, (_event, name) => {
        const n = name === null ? null : String(name);
        if (n === null || names.has(n)) {
          also?.(n ?? "");
          soon();
        }
      });
      w.on("error", () => {
        w.close();
        watchers.delete(dir);
      });
      watchers.set(dir, w);
    } catch {
      // missing: secrets/ is armed when it appears (below); the other two exist while Sova runs
    }
  };
  const secrets = join(files.stateRoot, "secrets");
  add(files.agentDir, AGENT_FILES);
  add(files.stateRoot, STATE_FILES, (name) => {
    if (name === "secrets" || name === "") add(secrets, SECRET_FILES);
  });
  add(secrets, SECRET_FILES);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    for (const w of watchers.values()) w.close();
    watchers.clear();
  };
}
