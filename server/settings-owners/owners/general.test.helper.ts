// The owners' readers for this screen's settings.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseNice } from "../../../pi-config/extensions/subagents/priority.ts";
import { stateRoot } from "../../state-root";
import { allowWithoutAsking, normalizeRecentCount, parseSource } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

/** workerNice as the owner reads it: a niceness the file holds whatever its version, else 10. */
function workerNiceOf(doc: unknown): number {
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  return (obj(doc) ? parseNice(doc.workerNice) : undefined) ?? 10;
}

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "general.recent-count": { store: "browser-recent-count", pick: (s) => s, samples: ["7", "3", "20", "50", "1", "7.5"], parse: (raw) => normalizeRecentCount(raw) },
  "general.compress-work": { store: "browser-compress-work", pick: (s) => s, samples: ["true", "false"] },
  "general.summary-line": { store: "browser-show-summaries", pick: (s) => s, samples: ["true", "false"] },
  "general.hover-details": { store: "browser-row-hover-card", pick: (s) => s, samples: ["true", "false"] },
  "general.chat-homes": {
    store: "web",
    pick: (s) => s.storage.chatHomes,
    // server/web-settings.ts reads it through inForce (webInForce). By hand: on unless a version 1 file stores false.
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return !(obj(doc) && doc.version === 1 && obj(doc.storage) && doc.storage.chatHomes === false);
    },
  },
  // server/web-settings.ts reads workerNice from an object document whatever the file's version (webInForce hands the
  // rule a version-1 document holding only workerNice, as readWorkerNice always read it); SOVA_WORKER_NICE is the
  // override, not stored. By hand: parseNice of the document's workerNice whatever the version, else 10.
  "general.worker-priority": {
    store: "web",
    pick: () => {
      try {
        return workerNiceOf(JSON.parse(readFileSync(join(stateRoot(), "settings.json"), "utf8")));
      } catch {
        return 10; // no file: the default, as readWorkerNice answers
      }
    },
    adjust: (_v, doc) => workerNiceOf(doc),
    expect: (doc) => workerNiceOf(doc),
    samples: [0, 1, 19],
  },
  "general.end-review": {
    store: "end-review",
    pick: (s) => s.on,
    parse: (raw) => (typeof raw === "boolean" ? raw : undefined),
  },
  "general.context-approval": {
    store: "context-approval",
    pick: (s) => s.allowWithoutAsking,
  },
  "general.agent-cpu": {
    store: "agent-cpu",
    pick: (s) => s.maxCores,
    samples: [4, 1, 0, 2.5, "4", null],
    parse: (raw) => (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : null),
  },
  "general.update-source": {
    store: "updates",
    pick: (s) => s.source,
    samples: [{ kind: "master" }, { kind: "branch", branch: "feat/x" }, { kind: "release", tag: "v1.2.3" }, { kind: "release", tag: "nope" }, { kind: "branch", branch: "" }],
    parse: (raw) => parseSource(raw) ?? undefined,
  },
  "general.auto-check": { store: "updates", pick: (s) => s.autoCheck },
  "general.auto-upgrade": { store: "updates", pick: (s) => s.autoUpgrade },
  // The mode in force: the new file's strict parse, and while its file is absent an old team-briefing.json that was
  // on with One at a time. The store owner reads team-briefing-mode.json; the carry-over is the owner's inherited
  // answer (its `resolves`), given to the in-force rule from a document's presence.
  "general.briefing-mode": {
    store: "team-briefing-mode",
    pick: (s) => s.mode,
    parse: (raw) => (raw === "all" || raw === "one" ? raw : undefined),
  },
};
