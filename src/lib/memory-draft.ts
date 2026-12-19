import { createSignal } from "solid-js";
import type { MemorySettingsInfo, MemoryType } from "../../shared/protocol";
import { getMemorySettings } from "./api";
import { joinFooter } from "./settings-draft";
import { MEMORY_FORM } from "./settings-forms/memory";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Memory's one form (§app.settings-dialog/memory), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/memory.ts): the summarizer (its primary and optional fallback) and each type's Summary
 * size, kept in the memory store's file. It saves with the footer (staged), so it joins the footer and the close-hold once,
 * here.
 */
export const memoryForm = createForm(MEMORY_FORM, pageTransport, solidCells);
joinFooter(memoryForm);

/**
 * What the page reads beside its form's values: the file's path (the stored-in line, MEM-013) and the saved default
 * memory type (the help opens on it, MEM-003). One GET when the screen opens; a failed read leaves the form's own
 * load error to speak.
 */
const [info, setInfo] = createSignal<MemorySettingsInfo | null>(null);

export const memoryFile = (): string | null => info()?.file ?? null;

/** The saved default memory type: the form's own saved value when it holds the setting, else the read, else UniiChat. */
export function memorySavedType(): MemoryType {
  const ids = memoryForm.spec.settings as readonly string[];
  const fromForm = ids.includes("memory.new-chats-type") ? (memoryForm.field("memory.new-chats-type" as never).saved() as MemoryType | undefined) : undefined;
  return fromForm ?? info()?.settings.default?.type ?? "uniichat";
}

export async function loadMemoryInfo(): Promise<void> {
  try {
    setInfo(await getMemorySettings());
  } catch {
    // The form's read shows the page's load-error banner; the path line stays blank until the next open.
  }
}
