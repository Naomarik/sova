// The owners' readers for this screen's settings.
import { WORKERS, choiceOf, mem, workerOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "memory.summarizer": mem((s) => s.summarizer.primary, { samples: WORKERS, parse: workerOf }),
  "memory.fallback": mem((s) => s.summarizer.fallback, { samples: WORKERS, parse: choiceOf }),
  "memory.size-uniichat": mem((s) => s.sizes?.uniichat),
  "memory.size-zoomable": mem((s) => s.sizes?.zoomable),
  "memory.new-chats-type": mem((s) => s.default?.type ?? "uniichat"),
};
