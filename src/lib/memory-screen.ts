import type { DelegateOptions, MemorySettingsInfo, MemoryType } from "../../shared/protocol";
import type { FormBinding, OfferRead, Transport } from "../../shared/settings-kit";
import { getMemoryOptions } from "./api";
import { tildePath } from "./format";
import type { Cells } from "./settings-kit/cells";
import { route } from "./settings-kit/http";

/** What the Copy Path toast says. */
export const COPY_PATH_TOAST = "Copied the path.";

/**
 * What Settings → Memory's views read: the screen's one form, the file path and saved default type the last answer
 * of GET /api/settings/memory named, and the path copy. Handed to the views by the screen's live factory.
 */
export interface MemoryViewSource {
  /** Settings → Memory's one staged form (src/lib/memory-draft.ts; a fake form in tests). */
  readonly form: FormBinding<any>;
  /** The path MEM-013 shows: the last answer's file under the home folder ("~a/..."), or "…" before (and after) a failed read. */
  pathShown(): string;
  /** The saved default memory type the help opens on: the form's own saved value when it holds the setting, else the read's, else UniiChat. */
  savedType(): MemoryType;
  /** Copy the stored path, with the app's toast words. */
  copyPath(text: string): Promise<boolean>;
}

/**
 * What the live Memory screen needs from outside itself: its form, the transport the route read goes through, the
 * cells (Solid's signals in the page, plain cells in tests), the home folder the path is shown relative to, and the
 * app's toast used by Copy Path. Every outside call is injected, so the live wiring runs without a DOM.
 */
export interface MemoryDeps {
  form: FormBinding<any>;
  transport: Transport;
  cells: Cells;
  /** home() of ui-state: the path shown is relative to it (null when unknown: shown whole). */
  home(): string | null;
  /** copyText(text, done) from the app's toasts. */
  copyText(text: string, done: string): Promise<boolean>;
  /** The model offer list the couldn't-check banner follows (default: GET /api/settings/memory/options). */
  readOptions?(): Promise<DelegateOptions>;
}

/** The live screen's source and its open call (what the tab runs when it mounts). */
export interface MemoryLive {
  source: MemoryViewSource;
  /** The screen's live offer read (Kit item 107): the model list's failure state and its Check Again retry. */
  offer: OfferRead;
  /** Read the form, the answer's stored path and saved default type, and the model offer: what the tab does when it opens. */
  open(): Promise<void>;
}

/** Set by the R1 named states (a test helper) to drive the exported offer read's failure without a server. */
let offerFailedOverride: boolean | null = null;
export function setMemoryOfferOverride(next: boolean | null): void {
  offerFailedOverride = next;
}

/** The exported offer read (R1's R1Parts.offer): its failure follows the named state's override, else the last read. */
let lastOfferFailed = false;
async function loadMemoryOptions(): Promise<void> {
  lastOfferFailed = false;
  try {
    await getMemoryOptions();
  } catch {
    lastOfferFailed = true;
  }
}
export const MEMORY_OFFER: OfferRead = { failed: () => offerFailedOverride ?? lastOfferFailed, retry: () => void loadMemoryOptions() };

/**
 * The live Settings → Memory screen in one DOM-free factory: the one GET's answer for the stored path and default
 * type, the saved-type pick the help opens on, and Copy Path over the injected toast. The component calls it with
 * the page's real transport, cells and toast; the tests call it with stand-ins.
 */
export function createMemoryLive(deps: MemoryDeps): MemoryLive {
  const { form, cells } = deps;
  const info = cells.cell<MemorySettingsInfo | null>(null);
  const optionsFailed = cells.cell(false);
  const loadOptions = async (): Promise<void> => {
    optionsFailed.set(false);
    try {
      await (deps.readOptions ?? getMemoryOptions)();
    } catch {
      optionsFailed.set(true);
    }
  };
  const offer: OfferRead = { failed: () => offerFailedOverride ?? optionsFailed.get(), retry: () => void loadOptions() };
  const readInfo = async (): Promise<void> => {
    const a = await route<MemorySettingsInfo>(deps.transport, "/api/settings/memory");
    // The form's read owns the page's load-error banner; a failed info read leaves the path blank ("…").
    if (a.ok) info.set(a.body);
  };
  const source: MemoryViewSource = {
    form,
    pathShown: () => {
      const file = info.get()?.file;
      return file ? tildePath(file, deps.home()) : "…";
    },
    savedType: () => {
      const ids = form.spec.settings as readonly string[];
      const fromForm = ids.includes("memory.new-chats-type") ? (form.field("memory.new-chats-type" as never).saved() as MemoryType | undefined) : undefined;
      return fromForm ?? info.get()?.settings.default?.type ?? "uniichat";
    },
    copyPath: (text) => deps.copyText(text, COPY_PATH_TOAST),
  };
  return {
    source,
    offer,
    open: async () => {
      await Promise.all([form.load(), readInfo(), loadOptions()]);
    },
  };
}
