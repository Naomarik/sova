// Run: pnpm test -- src/lib/settings-kit-summaries-policy.test.ts
// SUM-032: Session titles' and the summary line's model offers respect the global model policy only, never the
// subagent switches. A model merely off for subagents is still a title/summary model, so neither picker marks it
// "off for subagents". The summary-line words (summarizer-form.ts) already do; the titles rows use Kit's
// background-job offer mode (item 61, copy.offer: "background" with the screen's words on the page).
// Time (R6): compiles the kit's model-row TSX for Solid's SSR on each fresh run (importSsr, no shared SSR cache):
// about 1.5 s fresh at load 48; no server app and no transport here.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DelegateOptions } from "../../shared/protocol";
import type { RowCopy } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { EMPTY_POLICY } from "./model-policy";
import { PAGE } from "./settings-pages/summaries";
import { bindForTest } from "./settings-kit/testing.test.helper";
import { summarizerModelOptions } from "./summarizer-form";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low"], denied: "claude-haiku-5-5 is off for subagents in Settings → Models" },
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] },
      ],
    },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low"] }] },
  ],
};
await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const items = (PAGE.sections as readonly { items: readonly object[] }[]).flatMap((s) => s.items);
const copyOf = (id: string) => (items.find((i) => "row" in i && (i as { row: string }).row === id) as { copy?: RowCopy<unknown> }).copy;

test("SUM-032: a model off only for subagents isn't marked 'off for subagents' in the titles or summary-line picker", async () => {
  // The summary line's option words: a subagent-only policy never denies or marks a model.
  const subagentsOnly = { ...EMPTY_POLICY, subagentDisabledModels: ["claude-haiku-5-5"], subagentDisabledProviders: ["claude-code"] };
  const labels = summarizerModelOptions(OPTIONS, subagentsOnly, { backend: "claude-code", model: "claude-haiku-5-5" }).map((o) => o.label);
  assert.deepEqual(labels, ["Haiku 5.5", "Sonnet 5.5"], "summary line: subagent switches don't mark a model off");

  // Session titles' picker: its row copy on the page (the one picker, the background-job offer mode once Kit lands).
  const field = await bindForTest("summaries.titles-primary", { stored: { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" } });
  const out = html(() => rows.ModelRow({ field: field as never, copy: copyOf("summaries.titles-primary") as never }));
  assert.ok(out.includes("Haiku 5.5"), "the model is listed");
  assert.doesNotMatch(out, /off for subagents/, "titles: a subagent-denied model is not marked off for subagents");
});
