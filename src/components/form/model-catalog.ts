/**
 * The catalogue the model row reads (gate G2), from the same sources today's Settings screens use:
 * - the model list (src/lib/models.ts, GET /api/models), filtered by the model policy
 *   (src/lib/model-policy.ts `usableModels`) and named by src/lib/model-names.ts `listNames`;
 * - Delegate's options: in the page the worker picker reads the live list (src/lib/claude-catalog.ts
 *   `liveDelegateOptions`, current when the Claude list changes); the cache here holds only what a string render
 *   and its tests seed. The backends' labels (GET /api/settings/delegate) are read once, on mount.
 *
 * Nothing is fetched during a string render: rows load from onMount. Tests seed the two caches with
 * `loadModels(fake)` (models.ts) and `loadDelegateCatalog(fakeOptions, fakeBackends)`.
 */
import { createSignal } from "solid-js";
import { providerWord } from "../../../shared/fireworks";
import type { DelegateBackendId, DelegateOptions, ModelInfo } from "../../../shared/protocol";
import type { OfferRead } from "../../../shared/settings-kit";
export type { OfferRead };
import { getDelegateSettings } from "../../lib/api";
import { ensureModelPolicy, modelPolicy, usableModels } from "../../lib/model-policy";
export { ensureModelPolicy, modelPolicy };
import { listNames } from "../../lib/model-names";
import { ensureModels, modelList } from "../../lib/models";

export type Backends = { id: DelegateBackendId; label: string; efforts: string[] }[];

/**
 * One press of a "couldn't check" Check Again (item 107): calls the screen's live offer read's `retry` exactly once.
 * The banner follows `offer.failed()`: a successful re-read clears it, a failed one keeps it.
 */
export function checkAgain(retry: (() => void) | undefined): void {
  retry?.();
}

const [options, setOptions] = createSignal<DelegateOptions | undefined>(undefined);
const [backends, setBackends] = createSignal<Backends | undefined>(undefined);
const [backendsFailed, setBackendsFailed] = createSignal(false);
let loading: Promise<void> | null = null;

/** What the worker picker lists: null until the first load. */
export const delegateOptions = options;
export const delegateBackends = backends;
/**
 * Whether the backends' read failed (item 73): `delegateBackends()` undefined means loading while this is false and
 * failed while this is true. A later successful read or a retry clears it.
 */
export const delegateBackendsFailed = backendsFailed;

/** Seed the worker picker's catalogue for a string render or a test (Delegate's options and the backends' labels). */
export async function loadDelegateCatalog(fetchOptions: () => Promise<DelegateOptions>, fetchBackends: () => Promise<{ backends: Backends }>): Promise<void> {
  const [o, s] = await Promise.all([fetchOptions(), fetchBackends()]);
  setOptions(() => o);
  setBackends(() => s.backends);
  setBackendsFailed(false);
}

/**
 * Read the backends' labels once, on mount (never during a string render); the options are the live list's. A
 * failed read records the failure (delegateBackendsFailed) instead of only swallowing it; a retry clears it and a
 * successful one sets the backends.
 */
export function ensureDelegateCatalog(): void {
  if (backends() !== undefined || loading) return;
  setBackendsFailed(false);
  loading = getDelegateSettings()
    .then((s) => {
      setBackends(() => s.backends);
      setBackendsFailed(false);
    })
    .catch(() => {
      setBackendsFailed(true);
    })
    .finally(() => {
      loading = null;
    });
}

/** The model list and policy, read once on mount (never during a string render). */
export function ensureModelCatalogue(): void {
  void ensureModelPolicy().catch(() => undefined);
  void ensureModels().catch(() => undefined);
}

export interface ProviderGroup {
  provider: string;
  label: string;
  models: { ref: string; id: string; label: string }[];
}

/** Usable models grouped by provider (the pickers' optgroups); providers sorted by their word. */
export function providerGroups(host?: string | null): ProviderGroup[] {
  const list: ModelInfo[] = usableModels(modelList(host) ?? [], host);
  const named = listNames(list);
  const by = new Map<string, ProviderGroup>();
  for (const m of list) {
    let g = by.get(m.provider);
    if (!g) by.set(m.provider, (g = { provider: m.provider, label: providerWord(m.provider), models: [] }));
    g.models.push({ ref: m.ref, id: m.id, label: named(m.ref) ?? m.ref });
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** A model ref's provider: from the loaded list, else the ref's own prefix (a saved model not listed). */
export function providerOf(ref: string | null | undefined, groups: readonly ProviderGroup[]): string {
  if (!ref) return "";
  const listed = groups.find((g) => g.models.some((m) => m.ref === ref));
  if (listed) return listed.provider;
  const slash = ref.indexOf("/");
  return slash > 0 ? ref.slice(0, slash) : "";
}
