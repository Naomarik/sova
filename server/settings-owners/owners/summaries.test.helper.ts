// The owners' readers for this screen's settings.
import { WORKERS, choiceOf, normalizeSessionTitleSettings, readSummarizerSettings, sameChoice, titles, viaFile, workerOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";
import { lineModelsOf } from "../stores/topic-outline.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "summaries.line-models": {
    store: "topic-outline",
    pick: (s) => s.summarizers,
    samples: [
      [{ backend: "pi", model: "p/m" }],
      [{ backend: "claude-code", model: "claude-sonnet-4-5", timeoutMs: 1 }, { backend: "pi", model: "a/b" }, { backend: "pi", model: "c/d" }],
      [{ backend: "x", model: "y" }, { backend: "pi", model: "" }],
      [],
    ],
    // The chain the extension keeps (an entry it can't run skipped), or nothing when it keeps none; each kept
    // entry's timeoutMs and maxBudgetUsd are members of it (item 76).
    parse: (raw) => {
      const info = viaFile(readSummarizerSettings)({ summarizers: raw });
      return info.usingDefaults ? undefined : lineModelsOf({ summarizers: raw });
    },
  },
  "summaries.titles-on": titles((s) => s.enabled),
  "summaries.titles-interval": titles((s) => s.intervalMinutes),
  "summaries.titles-quiet": titles((s) => s.quietMinutes),
  "summaries.titles-primary": titles((s) => s.primary, { samples: WORKERS, parse: workerOf }),
  "summaries.titles-fallback": titles((s) => s.fallback, {
    samples: [...WORKERS, { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" }],
    parse: choiceOf,
    // A fallback that is the same model as the primary in force is none (the primary is its own setting, proven apart).
    adjust: (fb, doc) => (fb && sameChoice(fb, normalizeSessionTitleSettings(doc).primary) ? null : fb),
    docs: [
      { version: 1, primary: normalizeSessionTitleSettings({ version: 1 }).fallback },
      { version: 1, primary: { backend: "pi", model: "a/b", effort: "off" }, fallback: { backend: "pi", model: "a/b", effort: "off" } },
      { version: 1, primary: { backend: "pi", model: "a/b", effort: "off" }, fallback: null },
    ],
  }),
};
