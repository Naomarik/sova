// Observed authorship, never a verdict or a claim that an edit was approved.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { HEntry } from "../shared/harness";
import { draftWriterKey, writerKey, type Accounting } from "../pi-config/extensions/spec/core/accounting.mjs";
import { stateView } from "./harness/state-view";
import { readSpecHistory } from "./spec-history";
import { compareVersion } from "./spec-comparison";
import { specRootFor } from "./spec-coding-tool";
import { readStore, writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";
import { locate } from "./spec-proof";
import { digest } from "../pi-config/extensions/spec/core/readiness-receipt.mjs";

interface Writer { actor: string; route: string; at: string }
function store(root: string, key: string) {
  const checkout = createHash("sha256").update(realpathSync(root)).digest("hex");
  return join(stateRoot(), "spec-writers", checkout, `${key}.json`);
}

type Owner = { epoch: string; actor: string };
export function rememberOwner(root: string, draft: string, key: string, owner: Owner) {
  writeJsonStore(store(root, digest([draft, key])), owner, { mode: 0o600, durable: true });
}
export function observedOwner(root: string, draft: string, key: string) {
  const item = readStore<Owner>(store(root, digest([draft, key])), raw => {
    const data = raw as Owner;
    return data && typeof data.epoch === 'string' && typeof data.actor === 'string'
      ? { ok: true, value: data } : { ok: false, why: 'Invalid edit provenance' };
  }, { quarantine: false });
  if (item.state === 'ok') return item.value;
  if (item.state !== 'missing') throw new Error('Spec coverage unknown. Restore the local edit history.');
}

/** Only the hosted runtime's tool completion can trigger this attribution. The
 * model and actor come from the actual request, not a draft's --by or settings. */
export function recordWriter(cwd: string, actor: string, history: HEntry[], callId: string, effort?: string, owner = actor) {
  const caller = [...history].reverse().find(e => e.kind === "assistant" && e.blocks.some(b => b.type === "toolCall" && b.id === callId && ["edit", "write", "spec_review"].includes(b.name)));
  if (!actor || caller?.kind !== "assistant") return;
  const state = stateView(history);
  for (const event of readSpecHistory(state)) {
    if (event.kind !== "change" || event.callId !== callId || !event.pin || !event.draft) continue;
    const { id, draft } = event;
    const root = specRootFor({ cwd, state: () => state }, event.root);
    const version = compareVersion(root, draft, id);
    if (version?.pin !== event.pin || version.revision !== event.revision) continue;
    const key = draftWriterKey(root, draft, id);
    if (!key || compareVersion(root, draft, id)?.pin !== event.pin) continue;
    const epoch = locate({ root, sessionId: owner }).marker?.epoch;
    if (epoch) rememberOwner(root, draft, key, { epoch, actor });
    if (!caller.model || !caller.provider) continue;
    const writer: Writer = { actor, route: `${caller.provider}/${caller.model}${effort ? ` · ${effort}` : ""}`, at: new Date(event.at).toISOString() };
    writeJsonStore(store(root, key), { key, ...writer }, { mode: 0o600, durable: true });
  }
}

export async function lookupWriters(root: string, scope: Accounting): Promise<Map<string, Writer>> {
  const result = new Map<string, Writer>();
  for (const { id, after, changed } of scope.ids) {
    if (!changed) continue;
    const key = writerKey(id, after);
    const entry = readStore<Writer>(store(root, key), raw => {
      const item = raw as Writer & { key: string };
      return item?.key === key && [item.actor, item.route, item.at].every(x => typeof x === "string" && x)
        ? { ok: true, value: { actor: item.actor, route: item.route, at: item.at } }
        : { ok: false, why: "Invalid writer attribution" };
    }, { quarantine: false });
    if (entry.state === "ok") result.set(id, entry.value);
  }
  return result;
}
