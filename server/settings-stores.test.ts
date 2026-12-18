// The stores Settings declares (shared/settings/stores.ts), checked against their real owners: every key an
// owner keeps is a declared setting's (or inside one, for a model pick or an editor's value), an old name a
// setting still reads, the store's own (`internal`), or retired (shared/settings/retired.ts). A key that is
// none of these is a value Sova keeps that no declaration explains, and fails here.
import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { RETIRED, STORES, isRetired, isSetting, settingsList, type StoreId } from "../shared/settings";
import { normalizeDecisionSettings } from "./decide-settings";
import { readBatonSettings } from "./baton-settings";

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Every leaf's dotted path in a document (an array or a scalar is a leaf). */
function leaves(doc: unknown, at = ""): string[] {
  if (!isRecord(doc) || Object.keys(doc).length === 0) return at ? [at] : [];
  return Object.entries(doc).flatMap(([k, v]) => leaves(v, at ? `${at}.${k}` : k));
}

/** Why a stored key is there, or null when nothing explains it. */
function explained(store: StoreId, key: string): string | null {
  const within = (owned: string) => owned === "" || key === owned || key.startsWith(`${owned}.`);
  for (const d of settingsList().filter(isSetting))
    if (d.store === store && [d.key, ...(d.oldKeys ?? [])].some(within)) return d.id;
  if ((STORES[store] as { internal?: readonly string[] }).internal?.some(within)) return "internal";
  if (RETIRED.some((r) => r.store === store && within(r.key))) return "retired";
  return null;
}

const unexplained = (store: StoreId, doc: unknown) => leaves(doc).filter((k) => explained(store, k) === null);

const dir = mkdtempSync(join(tmpdir(), "sova-settings-stores-"));
after(() => rmSync(dir, { recursive: true, force: true }));

describe("each owner keeps only declared, internal or retired keys", () => {
  test("decisions.json, as its owner reads (and so writes) a full file", () => {
    const full = normalizeDecisionSettings({
      version: 1,
      jev: { enabled: false },
      fallback: { backend: "pi", model: "prov/m", effort: "off" },
      features: { attention: true, tags: true, reconcile: false, messageLabels: true },
      exclusions: ["~/x"],
      neverSendTui: true,
    });
    assert.deepEqual(unexplained("decisions", full), []);
    assert.ok(isRetired("decisions", "features.tags"), "the old automatic-tags value is retired");
  });

  test("baton-settings.json, as its owner reads a full file", () => {
    const file = join(dir, "baton-settings.json");
    writeFileSync(
      file,
      JSON.stringify({ messagesMax: 10, photos: { enabled: false, perMessage: 2, maxBytes: 2 * 1024 * 1024, perConversation: 9 }, files: { maxBytes: 3 * 1024 * 1024 }, assistant: { model: "p/m", thinking: "low" } }),
    );
    assert.deepEqual(unexplained("baton", readBatonSettings(file)), []);
  });

  test("the check itself: a key no one declares is caught, a retired one isn't", () => {
    assert.deepEqual(unexplained("decisions", { version: 1, features: { tags: true, somethingNew: true } }), ["features.somethingNew"]);
  });
});
