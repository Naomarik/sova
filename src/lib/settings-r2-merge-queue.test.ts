// Run: pnpm test -- src/lib/settings-r2-merge-queue.test.ts
// Rule R2's per-setting suite for Settings → Merge Queue: generated from its declarations (shared/settings/merge-queue.ts)
// and run through the screen's own forms (src/lib/settings-forms/merge-queue.ts). The project-file settings live in
// merge-def (a scratch project's `.sova/project.json`) and the checks are a composite editor, so r2Suite proves the
// coverage for them; the four per-project host stores (the switch, the landing and scan overrides, the models) run
// their generated cases over scratch files through their real owners (server/merge-queue/switch.ts, strategy.ts,
// scan-level.ts, models.ts) behind a stand-in of the queue's routes: one that validates like the server and accepts
// every declared choice, with the q10 host check proven in server/merge-queue/queue-land-how.test.ts and this
// screen's own kit tests. No socket, no git; about 0.4 s fresh.
import { after } from "node:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";
import type { FormBinding, FormSpec, SettingOnlyId, Transport } from "../../shared/settings-kit";
import { MERGE_LAND_HOWS } from "../../shared/project-contract";
import { SCAN_LEVELS } from "../../shared/merge-queue-settings";
import { THINKING_LEVELS } from "../../shared/profiles";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import type { R2World } from "./settings-kit/r2.test.helper";
import { QueueSwitch } from "../../server/merge-queue/switch";
import { projectKey } from "../../server/merge-queue/store";
import { servedKey } from "../../server/merge-queue/served-key";
import { readOverride, writeOverride } from "../../server/merge-queue/strategy";
import { readScanOverride, writeScanOverride } from "../../server/merge-queue/scan-level";
import { readModels, writeModels, type ModelRole } from "../../server/merge-queue/models";
import { MERGE_QUEUE_FORM_OPTIONS, scopedTransport } from "./settings-forms/merge-queue";
import { FORMS } from "./settings-forms/index";
import "./settings-kit/all-declarations.test.helper";

const SHA = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b";
const OPUS = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };

function defaultSettings(): MergeQueueSettings {
  return {
    at: SHA,
    projectFileDiffers: false,
    landing: { target: "master", push: false, names: { setUp: false, count: 0 }, scan: { effective: "names-and-secrets", from: "default" } },
    checks: { mode: "declared", list: [] },
    setup: { steps: [] },
    review: { on: false, files: [], model: { picked: null, effective: OPUS }, canTurnOn: true },
    thread: { model: { picked: null, effective: OPUS }, playbooks: [] },
    fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
    how: { effective: "local", from: "default" },
  };
}

const REF = /^[^/\s]+\/\S+$/;
const parseChoice = (v: unknown): { model: string; thinking?: string } | null | "bad" => {
  if (v === null) return null;
  if (!v || typeof v !== "object" || Array.isArray(v)) return "bad";
  const o = v as Record<string, unknown>;
  if (typeof o.model !== "string" || !REF.test(o.model) || o.model.length > 200) return "bad";
  if (o.thinking !== undefined && o.thinking !== null && !(THINKING_LEVELS as readonly unknown[]).includes(o.thinking)) return "bad";
  return { model: o.model, ...(typeof o.thinking === "string" ? { thinking: o.thinking } : {}) };
};

function r2World(): R2World {
  const dir = mkdtempSync(join(tmpdir(), "sova-r2-mq-"));
  const root = join(dir, "project");
  mkdirSync(root, { recursive: true });
  const base = join(dir, "merge-queue");
  const qdir = join(base, projectKey(servedKey(root)));
  mkdirSync(qdir, { recursive: true });
  const settingsOf = (): MergeQueueSettings => {
    const s = defaultSettings();
    const landHere = readOverride(qdir)?.how ?? null;
    const scanHere = readScanOverride(qdir)?.level ?? null;
    const models = readModels(qdir);
    return {
      ...s,
      how: { effective: landHere ?? "local", from: landHere ? "computer" : "default", ...(landHere ? { computer: landHere } : {}) },
      landing: { ...s.landing, scan: { effective: scanHere ?? "names-and-secrets", from: scanHere ? "computer" : "default", ...(scanHere ? { computer: scanHere } : {}) } },
      review: { ...s.review, model: { picked: models.review ?? null, effective: models.review ?? OPUS } },
      thread: { ...s.thread, model: { picked: models.thread ?? null, effective: models.thread ?? OPUS } },
    };
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const refuse = (message: string) => json({ error: { code: "invalid-request", message } }, 400);
  const transport: Transport = scopedTransport({ id: "prj_r2", root }, async (path, init) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    if (path === "/api/project-services/merge.status" && method === "POST") {
      const settings = settingsOf();
      return json({
        v: 1,
        verb: "merge.status",
        project: root,
        ok: true,
        merge: {
          view: {
            project: "prj_r2",
            root,
            target: "master",
            batch: 1,
            state: "idle",
            checks: "declared",
            review: false,
            served: new QueueSwitch(base).isOn(root),
            ...(new QueueSwitch(base).isOn(root) ? {} : { off: true as const }),
            checking: [],
            waiting: [],
            needsYou: [],
            needsFix: [],
            recent: [],
            heads: { target: SHA, hasOrigin: true },
            at: SHA,
            settings,
          },
        },
      });
    }
    if (path === "/api/merge-queue/projects/prj_r2/switch" && method === "POST") {
      if (typeof body?.on !== "boolean") return refuse("the body is {on: true | false}");
      new QueueSwitch(base).set(root, body.on);
      return json({ on: body.on, changed: true });
    }
    if (path === "/api/merge-queue/projects/prj_r2/land-how" && method === "PUT") {
      if (!(MERGE_LAND_HOWS as readonly unknown[]).includes(body?.how)) return refuse('"how" is one of "local", "github-pr", "gitlab-mr", "push-branch"');
      if (body?.where === "computer") writeOverride(qdir, body.how as never);
      return json({ state: "saved" });
    }
    if (path === "/api/merge-queue/projects/prj_r2/land-how/override" && method === "DELETE") {
      writeOverride(qdir, null);
      return json({ ok: true });
    }
    if (path === "/api/merge-queue/projects/prj_r2/scan" && method === "PUT") {
      if (!(SCAN_LEVELS as readonly unknown[]).includes(body?.level)) return refuse('"level" is "names-and-secrets", "secrets-only" or "off"');
      if (body?.where === "computer") writeScanOverride(qdir, body.level as never);
      return json({ state: "saved" });
    }
    if (path === "/api/merge-queue/projects/prj_r2/scan/override" && method === "DELETE") {
      writeScanOverride(qdir, null);
      return json({ ok: true });
    }
    if (path === "/api/merge-queue/projects/prj_r2/models" && method === "PUT") {
      const patch: Partial<Record<ModelRole, { model: string; thinking?: string } | null>> = {};
      for (const role of ["review", "thread"] as const) {
        if (!(role in (body ?? {}))) continue;
        const parsed = parseChoice(body![role]);
        if (parsed === "bad") return refuse(`${role} is {model: "provider/model", thinking?} or null`);
        patch[role] = parsed;
      }
      writeModels(qdir, patch);
      return json({});
    }
    if (path === "/api/merge-queue/projects/prj_r2/settings/pending" && method === "DELETE") return json({ cancelled: true });
    return json({ error: "no route" }, 404);
  });
  const owner = {
    "merge-queue.on": () => new QueueSwitch(base).isOn(root),
    "merge-queue.land-here": () => readOverride(qdir)?.how ?? null,
    "merge-queue.scan-here": () => readScanOverride(qdir)?.level ?? null,
    "merge-queue.review-model": () => readModels(qdir).review ?? null,
    "merge-queue.thread-model": () => readModels(qdir).thread ?? null,
  } as Record<string, () => unknown>;
  return {
    makeForm: (spec) => createForm(spec as unknown as FormSpec<SettingOnlyId>, transport, plainCells, MERGE_QUEUE_FORM_OPTIONS(spec as FormSpec<any>, () => [])) as FormBinding<any>,
    transport,
    readOwner: (id) => {
      const read = owner[id];
      if (!read) throw new Error(`r2: no owner read for ${id}`);
      return read();
    },
    remove: (id) => {
      switch (id) {
        case "merge-queue.on":
          new QueueSwitch(base).set(root, true);
          break;
        case "merge-queue.land-here":
          writeOverride(qdir, null);
          break;
        case "merge-queue.scan-here":
          writeScanOverride(qdir, null);
          break;
        case "merge-queue.review-model":
          writeModels(qdir, { review: null });
          break;
        case "merge-queue.thread-model":
          writeModels(qdir, { thread: null });
          break;
        default:
          throw new Error(`r2: no owner remove for ${id}`);
      }
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  } as R2World & { cleanup(): void };
}

const world = r2World();
after(() => (world as unknown as { cleanup(): void }).cleanup());

const { r2Suite } = await import("./settings-kit/r2.test.helper");
await r2Suite("merge-queue", FORMS["merge-queue"], { world });
