/**
 * Settings → Merge Queue's world fixture for the generated user-action proofs (scripts/write-user-action-proofs.ts and
 * src/lib/settings/user-action-proof.test.helper.ts): WORLD's fetch answers Merge Queue's read routes from the R1
 * fixture data (src/lib/merge-queue-r1-fixtures.test.helper.ts: PROJECTS, settingsOf, viewOf, REVIEW_MODEL_PICK), so
 * the real screen mounts at every openable address and each click-only part loads on its click. The review model
 * starts picked (the R1 review-model-picked state), so its Use New-Chat Model button is drawn for the immediate-save
 * click that loads merge-queue-actions and merge-queue-writes. Test-only: no app module imports this file.
 */
import { PROJECTS, REVIEW_MODEL_PICK, settingsOf, viewOf } from "./merge-queue-r1-fixtures.test.helper";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";

const EMPTY_POLICY = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };

function initialSettings(): MergeQueueSettings {
  const base = settingsOf();
  return settingsOf({ review: { ...base.review, model: { picked: REVIEW_MODEL_PICK, effective: REVIEW_MODEL_PICK } } });
}

let settings = initialSettings();

const pathOf = (input: unknown): string => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : typeof input === "object" && input !== null && "url" in input ? String((input as { url: unknown }).url) : String(input);
  return new URL(raw, "http://localhost").pathname;
};
const methodOf = (init?: { method?: string }): string => (init?.method ?? "GET").toUpperCase();
const json = (body: unknown, status = 200): Response => Response.json(body as object, { status });

function route(path: string, method: string, rawBody: unknown): Response {
  let body: unknown = rawBody;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = undefined;
    }
  }
  if (method === "GET" && path === "/api/projects") return json({ projects: PROJECTS });
  if (method === "POST" && path === "/api/project-services/merge.status") return json({ ok: true, verb: "merge.status", merge: { view: viewOf(settings) } });
  if (method === "GET" && path === "/api/models") return json([]);
  if (method === "GET" && path === "/api/settings/models") return json(EMPTY_POLICY);
  if (method === "GET" && path === "/api/folders/list") return json({ files: settings.review.files.map((path) => ({ path, size: 0, kind: "markdown" })) });
  if (method === "PUT" && /^\/api\/merge-queue\/projects\/[^/]+\/models$/.test(path)) {
    const changes = (typeof body === "object" && body !== null ? body : {}) as { review?: unknown; thread?: unknown };
    if (changes.review === null) settings = { ...settings, review: { ...settings.review, model: { ...settings.review.model, picked: null } } };
    if (changes.thread === null) settings = { ...settings, thread: { ...settings.thread, model: { ...settings.thread.model, picked: null } } };
    return json({ ok: true });
  }
  if (/^\/api\/merge-queue\/projects\/[^/]+\/(switch|settings|land-how|scan)(\/override|\/pending)?$/.test(path)) return json({ ok: true, on: true });
  if (/^\/api\/projects\/[^/]+\/setup$/.test(path)) return json({ path: "setup.jsonl", reopened: false });
  return json({});
}

/** The world fixture the generated Merge Queue user-action proof installs (src/lib/settings/user-action-proof.test.helper.ts). */
export const WORLD: {
  fetch(input: unknown, init?: { method?: string; body?: unknown }): Promise<Response>;
  reset(): void;
} = {
  async fetch(input, init) {
    return route(pathOf(input), methodOf(init), init?.body);
  },
  reset() {
    settings = initialSettings();
  },
};
