// A thread of the list's read pool (server/session-scan-pool.ts starts it): runs scanFile on the jobs the main
// thread posts and answers each with its record (and the bytes this thread has read so far, for scanIo). Loaded by URL, so the dev watcher doesn't restart on an edit to
// it alone. It reads session files and nothing of Sova's state.
import { parentPort } from "node:worker_threads";
import { type ScanJob, scanFile, scanIo } from "./session-scan";

parentPort?.on("message", (msg: { id: number; job: ScanJob }) => {
  scanFile(msg.job).then(
    (scan) => parentPort!.postMessage({ id: msg.id, ok: true, scan, bytes: scanIo.bytes }),
    (err) => parentPort!.postMessage({ id: msg.id, ok: false, name: err instanceof Error ? err.name : "Error", message: err instanceof Error ? err.message : String(err), bytes: scanIo.bytes }),
  );
});
