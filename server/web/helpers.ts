// Which helper programs and sign-ins the web tools can use on this machine (Settings → Search shows
// them): looked up on PATH, cached for a minute so Settings and the tools never probe twice.
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { claudeExecutable } from "../../pi-config/extensions/claude-code/claude-executable.ts";

export type WebHelper = "pdftotext" | "yt-dlp" | "gh" | "claude";

export interface WebHelpersFound {
  pdftotext: boolean;
  "yt-dlp": boolean;
  gh: boolean;
  /** The Claude Code CLI (researched answers, first choice). */
  claude: boolean;
  /** An OpenAI (ChatGPT) sign-in (researched answers, fallback). */
  openai: boolean;
}

const TTL_MS = 60_000;
let cached: { at: number; found: WebHelpersFound; paths: Partial<Record<WebHelper, string | null>> } | null = null;

/** The program's full path on `path`, or null. No process is started. A version manager's shim folder
    (mise, asdf) is passed over: its shim may stand for a program that isn't installed, and running it
    could start an install. */
export function onPath(program: string, path = process.env.PATH ?? ""): string | null {
  for (const dir of path.split(delimiter)) {
    if (!dir || /[\\/]shims[\\/]?$/.test(dir)) continue;
    const file = join(dir, program);
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      /* not here */
    }
  }
  return null;
}

let claudeFound = (): boolean => {
  try {
    // The CLI Sova's own Claude helpers start (an absolute path, or a name on PATH).
    const bin = claudeExecutable();
    if (!isAbsolute(bin)) return onPath(bin) !== null;
    accessSync(bin, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

let openaiFound = async (): Promise<boolean> => {
  try {
    const { getModelRuntime } = await import("../chat-manager");
    return ((await getModelRuntime()) as unknown as { hasConfiguredAuth(p: string): boolean }).hasConfiguredAuth("openai-codex");
  } catch {
    return false;
  }
};

/** What the web tools can use here, cached for a minute. */
export async function webHelpersFound(now = Date.now()): Promise<WebHelpersFound> {
  if (cached && now - cached.at < TTL_MS) return cached.found;
  const paths = { pdftotext: onPath("pdftotext"), "yt-dlp": onPath("yt-dlp"), gh: onPath("gh") };
  const found: WebHelpersFound = {
    pdftotext: paths.pdftotext !== null,
    "yt-dlp": paths["yt-dlp"] !== null,
    gh: paths.gh !== null,
    claude: claudeFound(),
    openai: await openaiFound(),
  };
  cached = { at: now, found, paths };
  return found;
}

/** A helper program's full path, or null when it isn't installed (cached with the rest). */
export async function helperPath(name: "pdftotext" | "yt-dlp" | "gh"): Promise<string | null> {
  await webHelpersFound();
  return cached?.paths[name] ?? null;
}

/** Tests: forget the cache, and swap how Claude and OpenAI are found. */
export function resetWebHelpersForTest(over?: { claude?: () => boolean; openai?: () => Promise<boolean> }): void {
  cached = null;
  if (over?.claude) claudeFound = over.claude;
  if (over?.openai) openaiFound = over.openai;
}
