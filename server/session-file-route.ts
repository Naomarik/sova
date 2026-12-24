import type { Hono } from "hono";
import { FILES_OPEN_THERE } from "../shared/document-files";
import { isReadable, readableOrError } from "./archive-compress/read";
import { compressedAt } from "./archive-compress/store";
import { chatHandle } from "./chat-handle";
import { homeIdOfPath } from "./chat-homes/root";
import { readStoredCwd } from "./git-summary";
import { readBranch } from "./harness/pi/reader";
import { localRequest } from "./mesh/proxy";
import { resolveSessionPath } from "./paths";
import { readSessionFile, REFUSED } from "./session-file";

const COMPRESSED = "It was compressed with this chat. Unarchive the chat to open it.";

/**
 * GET /api/sessions/file?path=<session .jsonl>&file=<path> → SessionSetupFileText: the text of one document this chat
 * read, wrote or was pointed at by its user (server/session-file.ts), for the reading window. On this computer's own
 * door only: a linked computer's request, relayed or run as a remote command, is refused. Never cached.
 */
export function registerSessionFileRoute(app: Hono<any>): void {
  app.get("/api/sessions/file", async (c) => {
    if (!localRequest(c)) return c.json({ error: FILES_OPEN_THERE }, 403);
    const path = resolveSessionPath(c.req.query("path"));
    if (!path) return c.json({ error: "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)" }, 400);
    const file = c.req.query("file");
    if (!file) return c.json({ error: "Missing ?file=" }, 400);
    if (!isReadable(path)) return c.json({ error: "Session file not found" }, 404);
    const read = await readableOrError(path);
    if ("error" in read) return c.json({ error: read.error }, 404);
    const cwd = await readStoredCwd(read.file);
    let r = readSessionFile(file, cwd, await readBranch(read.file));
    // What an open chat hasn't saved yet: its own process knows it.
    if (!r.ok && r.error === REFUSED.notUsed) {
      const live = await chatHandle(path)?.branch();
      if (live) r = readSessionFile(file, cwd, live);
    }
    // A file the chat kept in its own home went into the compressed copy with it.
    if (!r.ok && r.error === REFUSED.gone && compressedAt(path) && homeIdOfPath(file) !== null && homeIdOfPath(file) === homeIdOfPath(path)) return c.json({ error: COMPRESSED }, 409);
    return r.ok ? c.json(r.file, 200, { "Cache-Control": "no-store" }) : c.json({ error: r.error }, r.status);
  });
}
