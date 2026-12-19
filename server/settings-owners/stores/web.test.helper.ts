// Sova's settings.json is read from its one place (a path fixed when the module loads, under the scratch state dir);
// only this file's keys come back: the plan hand-off and team briefing ride the same answer from files of their own.
import { join, mkdirSync, readWebSettings, rmSync, stateRoot, writeFileSync } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const file = join(stateRoot(), "settings.json");
      mkdirSync(stateRoot(), { recursive: true });
      if (doc === undefined) rmSync(file, { force: true });
      else writeFileSync(file, JSON.stringify(doc));
      const r = readWebSettings();
      // The file keeps keys the reader doesn't shape (workerNice, setting from a Create chat's card).
      const raw = doc === undefined ? undefined : (doc as Record<string, unknown>);
      return { version: 1, experimental: { antigravity: r.experimental.antigravity }, alignment: r.alignment, storage: r.storage, ...(raw && "workerNice" in raw ? { workerNice: raw.workerNice } : {}) };
    },
    base: { version: 1 },
  };
