import type { DelegateOptions, MemoryType } from "../../shared/protocol";
import type { FormBinding, OfferRead } from "../../shared/settings-kit";
import type { ResourceReturn } from "solid-js";
import { tildePath } from "./format";
import { resetMemoryInfo, memoryInfoNow } from "./settings-forms/memory";

/** What the Copy Path toast says. */
export const COPY_PATH_TOAST = "Copied the path.";

/**
 * What Settings → Memory's views read: the screen's one form, the file path and saved default type the form's one
 * GET /api/settings/memory answer named, and the path copy. Handed to the views by the screen's live factory.
 */
export interface MemoryViewSource {
  /** Settings → Memory's one staged form (src/lib/memory-draft.ts; a fake form in tests). */
  readonly form: FormBinding<any>;
  /** The path MEM-013 shows: the read's file under the home folder ("~a/..."), or "…" before (and after) a failed read. */
  pathShown(): string;
  /** The saved default memory type the help opens on: the form's own saved value when it holds the setting, else the read's, else UniiChat. */
  savedType(): MemoryType;
  /** Copy the stored path, with the app's toast words. */
  copyPath(text: string): Promise<boolean>;
}

/**
 * The model-list read the picker rows use: whether that one list couldn't be read, and Check Again's re-read of the same
 * list. In the page it is the kit's own live delegate-options resource (src/lib/claude-catalog.ts liveDelegateOptions),
 * shared by the picker rows and the couldn't-check banner (desk 6 M2).
 */
export interface MemoryModelList {
  failed(): boolean;
  retry(): void;
}

/**
 * What the live Memory screen needs from outside itself: its form (whose read is the screen's one GET), the home
 * folder the path is shown relative to, the app's toast used by Copy Path, and the model-list read the picker uses.
 * Every outside call is injected, so the live wiring runs without a DOM.
 */
export interface MemoryDeps {
  form: FormBinding<any>;
  /** home() of ui-state: the path shown is relative to it (null when unknown: shown whole). */
  home(): string | null;
  /** copyText(text, done) from the app's toasts. */
  copyText(text: string, done: string): Promise<boolean>;
  /** The model list the picker rows read: the couldn't-check banner and Check Again follow it. */
  modelList: MemoryModelList;
}

/** The live screen's source, its offer read and its open call (what the tab runs when it mounts). */
export interface MemoryLive {
  source: MemoryViewSource;
  /** The screen's live offer read (Kit item 107): the model list's failure state and its Check Again retry. */
  offer: OfferRead;
  /** Read the screen's one GET /api/settings/memory answer (form, stored path, saved default type): what the tab does when it opens. */
  open(): Promise<void>;
}

/** Set by the R1 named states (a test helper) to drive the exported offer read's failure without a server. */
let offerFailedOverride: boolean | null = null;
export function setMemoryOfferOverride(next: boolean | null): void {
  offerFailedOverride = next;
}

/** The exported offer read for R1 (R1Parts.offer): its failure follows the named state's override. */
export const MEMORY_OFFER: OfferRead = { failed: () => offerFailedOverride ?? false, retry: () => undefined };

/** The offer over the picker's live options resource: failed while its read has an error; retry refetches that same read. */
export function modelListFromResource(resource: ResourceReturn<DelegateOptions>): MemoryModelList {
  const [options, { refetch }] = resource;
  return { failed: () => options.error !== undefined, retry: () => void refetch() };
}

/**
 * The live Settings → Memory screen in one DOM-free factory: the one GET's answer (the form's read keeps the stored
 * path and saved default type), the offer over the picker's model-list read, and Copy Path over the injected toast.
 * Open reads /api/settings/memory once; Try Again reloads the form (and so the path and default type); the screen's
 * offer only fails while the form is loaded and that model list failed, so a failed read shows its one banner alone.
 */
export function createMemoryLive(deps: MemoryDeps): MemoryLive {
  const { form } = deps;
  const offer: OfferRead = {
    failed: () => offerFailedOverride ?? (form.loaded() && form.loadError() === null && deps.modelList.failed()),
    retry: () => deps.modelList.retry(),
  };
  const source: MemoryViewSource = {
    form,
    pathShown: () => {
      const file = form.loadError() === null && form.loaded() ? memoryInfoNow()?.file : undefined;
      return file ? tildePath(file, deps.home()) : "…";
    },
    savedType: () => {
      if (form.loadError() !== null || !form.loaded()) return "uniichat";
      const ids = form.spec.settings as readonly string[];
      const fromForm = ids.includes("memory.new-chats-type") ? (form.field("memory.new-chats-type" as never).saved() as MemoryType | undefined) : undefined;
      return fromForm ?? memoryInfoNow()?.settings.default?.type ?? "uniichat";
    },
    copyPath: (text) => deps.copyText(text, COPY_PATH_TOAST),
  };
  return {
    source,
    offer,
    open: async () => {
      resetMemoryInfo();
      await form.load();
    },
  };
}
