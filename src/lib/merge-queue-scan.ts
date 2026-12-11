// The Private names and secrets scan's setting as words: the Settings → Merge Queue row "Scan for private names and
// secrets" (three positions, the project file's value and this computer's override), what a save or a clear says, and
// the Private names row beside it. Pure: no Solid, no DOM.
//
// The shape is the settings block's (shared/merge-queue-settings.ts ScanSetting, MergeQueueSettings.landing.scan).
import { settingsWaitingClause, type ScanLevel, type ScanSetting } from "../../shared/merge-queue-settings";
export type { ScanLevel, ScanSetting };
/** The three positions, in the row's order: the default first. */
export { SCAN_LEVELS } from "../../shared/merge-queue-settings";

/** What a project with nothing set reads. */
export const SCAN_DEFAULT: ScanSetting = { effective: "names-and-secrets", from: "default" };

/** The radio's words. */
export const SCAN_LABEL: Record<ScanLevel, string> = {
  "names-and-secrets": "Names and secrets",
  "secrets-only": "Secrets only",
  off: "Off",
};

/** One line under each position: what the queue scans before anything is pushed or published. */
export const SCAN_HINT: Record<ScanLevel, string> = {
  "names-and-secrets": "Your private names, and keys and tokens.",
  "secrets-only": "Keys and tokens. Names aren't matched, and nothing waits for them.",
  off: "Nothing this project pushes or publishes is scanned.",
};

const FROM_WORD: Record<ScanSetting["from"], string> = { computer: "this computer", project: "project file", default: "Sova's default" };

/** The setting as read, or the default when the view carries none (an older server). */
export const scanOf = (s: { landing?: { scan?: ScanSetting } } | undefined | null): ScanSetting => s?.landing?.scan ?? SCAN_DEFAULT;

/** "Secrets only · this computer, overrides project: Off", "Off · this computer, overrides Sova's default", "Off · project
    file", "Names and secrets · Sova's default". */
export function scanInEffectWords(s: Pick<ScanSetting, "effective" | "from" | "project">): string {
  const head = `${SCAN_LABEL[s.effective]} · ${FROM_WORD[s.from]}`;
  if (s.from !== "computer") return head;
  return s.project ? `${head}, overrides project: ${SCAN_LABEL[s.project]}` : `${head}, overrides Sova's default`;
}

/** What a save says: kept on this computer, saved to the project file (with its commit), or waiting for the branch
    checking now or the release holding the queue. Each applies from the next run and the next push. */
export function scanSavedWords(mode: ScanLevel, a: { where: "computer" } | { where: "project"; state?: "saved" | "waiting" | "requested" | "pushed"; commit?: string; release?: string; target: string }): string {
  const what = `Scan: ${SCAN_LABEL[mode]}`;
  if (a.where === "computer") return `${what} on this computer, from the next run and the next push.`;
  if (a.state === "waiting") return `${what} saves to the project file ${settingsWaitingClause(a.release)}.`;
  if (a.state === "requested" || a.state === "pushed") return `${what} goes out for review; it applies once it's merged into ${a.target}.`;
  return `${what} saved to ${a.target}${a.commit ? ` as ${a.commit.slice(0, 7)}` : ""}; it applies from the next run.`;
}

/** What clearing this computer's override says: the project file's position (or the default) applies again. */
export const scanClearedWords = (s: Pick<ScanSetting, "project">): string => `Cleared this computer's choice. ${SCAN_LABEL[s.project ?? "names-and-secrets"]} applies from the next run and the next push.`;

/** The Private names row's value: the list as kept, and that it isn't used while the scan doesn't match names. */
export function namesRowWords(names: { setUp: boolean; count: number }, scan: ScanLevel): string {
  const list = names.setUp ? `Set up · ${names.count} name${names.count === 1 ? "" : "s"}` : "Not set up";
  return scan === "names-and-secrets" ? list : `${list} · not matched while the scan is ${scan === "off" ? "off" : "secrets only"}`;
}
