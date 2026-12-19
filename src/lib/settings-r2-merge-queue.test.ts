// Run: pnpm test -- src/lib/settings-r2-merge-queue.test.ts
// Rule R2's per-setting suite for Settings → Merge Queue: generated from its declarations (shared/settings/merge-queue.ts)
// and run through the screen's own forms (src/lib/settings-forms/merge-queue.ts). The project-file settings live in
// merge-def (a scratch project's `.sova/project.json`) and the checks are a composite editor; r2Suite covers the five
// host-store settings and this file adds a generated case per merge-def setting through the screen's own confirm
// (writeProject) and merge-def's owner read (mergeDefInForce), plus the checks composite. The host stores (the switch,
// the landing and scan overrides, the models) run their generated cases over scratch files through their real owners
// (server/merge-queue/switch.ts, strategy.ts, scan-level.ts, models.ts) behind a stand-in of the queue's routes: one
// that validates like the server and accepts every declared choice, with the q10 host check proven in
// server/merge-queue/queue-land-how.test.ts and this screen's own kit tests. No socket, no git; about 0.9 s fresh.
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MergeQueueSettings, MergeSettingsChange } from "../../shared/merge-queue-settings";
import type { FormBinding, FormSpec, SettingOnlyId, Transport } from "../../shared/settings-kit";
import { CONTRACT_FILE, MERGE_LAND_HOWS, mergeDefInForce, type MergeDefInForce } from "../../shared/project-contract";
import { SCAN_LEVELS } from "../../shared/merge-queue-settings";
import { THINKING_LEVELS } from "../../shared/profiles";
import { declOf, isSetting, type Setting } from "../../shared/settings/index";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { createHeld } from "./settings-kit/held";
import { r2Edges, type R2World } from "./settings-kit/r2.test.helper";
import { QueueSwitch } from "../../server/merge-queue/switch";
import { projectKey } from "../../server/merge-queue/store";
import { servedKey } from "../../server/merge-queue/served-key";
import { readOverride, writeOverride } from "../../server/merge-queue/strategy";
import { readScanOverride, writeScanOverride } from "../../server/merge-queue/scan-level";
import { readModels, writeModels, type ModelRole } from "../../server/merge-queue/models";
import { MERGE_QUEUE_FORM_OPTIONS, MERGE_QUEUE_PROJECT_FORM, scopedTransport } from "./settings-forms/merge-queue";
import { checkParts } from "./merge-queue-form";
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
    const def = mergeDefInForce(root);
    const land = def["merge-queue.land"].value as NonNullable<MergeQueueSettings["how"]>["effective"];
    const scanP = def["merge-queue.scan"].value as NonNullable<NonNullable<MergeQueueSettings["landing"]["scan"]["project"]>>;
    const pushV = def["merge-queue.push"].value as boolean | null;
    const checksV = def["merge-queue.checks"].value as unknown;
    const reviewOn = def["merge-queue.review"].value as boolean;
    const checks: MergeQueueSettings["checks"] = Array.isArray(checksV)
      ? { mode: "declared", list: (checksV as { id: string; label: string; timeout: number; rerun: boolean; optional?: boolean }[]).map((c) => ({ id: c.id, label: c.label, timeoutSec: c.timeout, rerun: c.rerun, optional: c.optional === true })) }
      : checksV === "none"
        ? { mode: "none", list: [] }
        : { mode: "test-command", list: [] };
    return {
      ...s,
      squash: def["merge-queue.squash"].value as boolean,
      deleteBranches: def["merge-queue.delete-branches"].value as boolean,
      reuse: def["merge-queue.reuse"].value as boolean,
      checks,
      how: {
        effective: landHere ?? land,
        from: landHere ? "computer" : "project",
        ...(landHere ? { computer: landHere } : {}),
        project: land,
      },
      landing: {
        ...s.landing,
        push: pushV,
        scan: { effective: scanHere ?? scanP, from: scanHere ? "computer" : "project", ...(scanHere ? { computer: scanHere } : {}), project: scanP },
      },
      review: { ...s.review, on: reviewOn, model: { picked: models.review ?? null, effective: models.review ?? OPUS } },
      thread: { ...s.thread, model: { picked: models.thread ?? null, effective: models.thread ?? OPUS } },
    };
  };
  const projectFile = join(root, CONTRACT_FILE);
  const baseDoc = { version: 1, merge: { checks: [{ id: "unit", label: "Unit tests", run: ["true"], timeout: 600, rerun: false }] } } as const;
  const resetProject = (): void => {
    mkdirSync(join(root, ".sova"), { recursive: true });
    writeFileSync(projectFile, `${JSON.stringify(baseDoc, null, 2)}\n`);
  };
  resetProject();
  const applyProjectChanges = (ch: MergeSettingsChange): void => {
    const def = JSON.parse(readFileSync(projectFile, "utf8")) as { version: number; merge?: Record<string, unknown> };
    const m = (def.merge ??= {});
    if (ch.land !== undefined) m.land = ch.land;
    if (ch.squash !== undefined) m.squash = ch.squash;
    if (ch.push !== undefined) m.push = ch.push;
    if (ch.deleteBranches !== undefined) m.deleteBranches = ch.deleteBranches;
    if (ch.scan !== undefined) m.scan = ch.scan;
    if (ch.reuse !== undefined) m.reuse = ch.reuse;
    if (ch.review !== undefined) {
      if (ch.review) m.review = ".sova/playbook-config/review";
      else delete m.review;
    }
    if (ch.checks) {
      const list = (Array.isArray(m.checks) ? m.checks : []) as { id: string; timeout?: number; rerun?: boolean; optional?: boolean; [k: string]: unknown }[];
      m.checks = list.map((c) => {
        const one = ch.checks![c.id];
        if (!one) return c;
        const out = { ...c };
        if (one.timeoutSec !== undefined) out.timeout = one.timeoutSec;
        if (one.rerun !== undefined) out.rerun = one.rerun;
        if (one.optional !== undefined) {
          if (one.optional) out.optional = true;
          else delete out.optional;
        }
        return out;
      });
    }
    writeFileSync(projectFile, `${JSON.stringify(def, null, 2)}\n`);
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
    if (path === "/api/merge-queue/projects/prj_r2/settings" && method === "POST") {
      if (body?.confirm !== true) return json({ error: { code: "needs-confirm", message: "a settings save lands one commit on the target: confirm it (confirm: true)" } }, 409);
      applyProjectChanges((body?.changes ?? {}) as MergeSettingsChange);
      return json({ state: "saved", commit: "0123456789abcdef", pushed: false });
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
    root,
    resetProject,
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

const mqWorld = world as unknown as R2World & { root: string; resetProject(): void };

describe("merge-queue: R2 project-file settings through the screen's own confirm", () => {
  for (const id of MERGE_QUEUE_PROJECT_FORM.settings) {
    if (id === "merge-queue.checks") continue;
    test(`${id}: a valid value saves through the screen's own confirm and merge-def reads it back`, async () => {
      mqWorld.resetProject();
      const decl = declOf(id) as Setting;
      assert.ok(isSetting(decl), `${id} is a declared setting`);
      const form = mqWorld.makeForm(MERGE_QUEUE_PROJECT_FORM as never) as FormBinding<any>;
      await form.load();
      try {
        const field = form.field(id as never);
        const edges = r2Edges(decl).filter((e) => e.valid && e.pick !== undefined);
        const edge = edges.find((e) => !isDeepStrictEqual(e.value, field.saved()) && !isDeepStrictEqual(e.value, decl.default)) ?? edges.find((e) => !isDeepStrictEqual(e.value, field.saved()));
        assert.ok(edge, `${id}: a valid edge to save`);
        field.pick(edge.pick as never);
        assert.equal(form.problem(), null, `${id}: the picked value has no problem`);
        const held = createHeld(form);
        assert.equal(held.begin(), true, `${id}: the screen's confirm opens`);
        const out = await held.confirm();
        assert.equal(out.status, "saved", `${id}: confirming answered ${JSON.stringify(out)}`);
        assert.equal(form.error(), null, `${id}: the save set an error: ${form.error()?.message}`);
        assert.deepEqual(mergeDefInForce(mqWorld.root)[id as keyof MergeDefInForce].value, edge.value, `${id}: merge-def reads the saved value`);
      } finally {
        form.reset();
      }
    });
  }
  test("merge-queue.checks: changed minutes and reruns save through the screen's own confirm and merge-def reads them back", async () => {
    mqWorld.resetProject();
    const form = mqWorld.makeForm(MERGE_QUEUE_PROJECT_FORM as never) as FormBinding<any>;
    await form.load();
    try {
      const field = form.field("merge-queue.checks" as never);
      const row = (field.value() as { id: string; label: string; timeoutSec: number; rerun: boolean; optional: boolean }[])[0]!;
      const parts = checkParts(row);
      form.part("merge-queue.checks", parts.minutes as never).input("15");
      form.part("merge-queue.checks", parts.rerun as never).pick(true);
      assert.equal(form.problem(), null);
      const held = createHeld(form);
      assert.equal(held.begin(), true, "the screen's confirm opens");
      const out = await held.confirm();
      assert.equal(out.status, "saved");
      assert.equal(form.error(), null, `the save set an error: ${form.error()?.message}`);
      const stored = mergeDefInForce(mqWorld.root)["merge-queue.checks"].value as { id: string; timeout: number; rerun: boolean }[];
      assert.equal(stored[0]?.timeout, 900, "merge-def reads the new time limit");
      assert.equal(stored[0]?.rerun, true, "merge-def reads the new rerun choice");
    } finally {
      form.reset();
    }
  });
});
