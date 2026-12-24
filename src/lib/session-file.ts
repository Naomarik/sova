// Opening a text document the chat used (the Gallery's Files) in the reading window.

import { fetchSessionFile } from "./api";
import { openMarkdown } from "./markdown-viewer";
import { OPEN_FILE_FAILED } from "./session-setup";
import { toast } from "./ui-state";

/** Reads `file` now and opens it, shown by its type. `file` is an absolute path or `~/…` (shared/document-files.ts
    `documentPath`). Only for a chat on this computer: another computer's is refused before anything is asked. A refusal
    is a toast with its reason, and the window stays shut. `opener` gets focus back on close. */
export async function openSessionFile(sessionPath: string, file: string, opener: HTMLElement | null = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)): Promise<void> {
  try {
    const r = await fetchSessionFile(sessionPath, file);
    openMarkdown({ title: r.path.slice(r.path.lastIndexOf("/") + 1), subtitle: r.path, name: r.path, markdown: r.text, opener });
  } catch (err) {
    toast(`${OPEN_FILE_FAILED} ${err instanceof Error ? err.message : String(err)}`);
  }
}
