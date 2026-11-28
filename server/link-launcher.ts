// Hands an outside link to the user's normal browser on this computer (POST /api/links/open,
// server/link-open-routes.ts). Linux: the default https handler's desktop entry, its Exec line run
// as written (xdg-open's generic path, the one tiling compositors get, answers 0 whatever the browser
// does, so its exit says nothing); `xdg-open <url>` only when no entry is found. Either runs in a
// systemd scope of its own when the server runs as a user unit, so a browser it had to start isn't
// stopped with Sova at its next restart.
// macOS: the default https handler when it is a Chromium-family browser, as a new instance of that
// app by its name (`open -n -a "Google Chrome" --args <url>`, no --user-data-dir), which lands as a
// tab in the user's own Chrome while Sova's app runs as a second instance of it (tested on a Mac);
// never AppleScript or the bundle id, which reached Sova's instance, and never `open -a` without -n.
// Any other default, `open <url>`. The URL is
// one argv element, never a shell's word. A non-zero exit, a spawn error or no display is a failure,
// never a claimed success.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** The program and its arguments, or why nothing can be started. */
export type LaunchPlan = { cmd: string; args: string[]; via: string } | { error: string };

export type LaunchResult = { ok: true } | { ok: false; error: string };

/** How long a launch is watched for its exit: past this, a program still running has started a browser. */
export const LAUNCH_WATCH_MS = 2_000;
/** The default-browser lookup's cap: lookup + launch watch stay well inside the page's 3.5 s wait (src/lib/link-open.ts), so a slow answer never opens the link twice. */
export const HANDLER_LOOKUP_MS = 800;

/** The Chromium-family browsers macOS's default https handler may name, by bundle id (scripts/install.sh's pick_browser). */
const MAC_CHROMIUM: Record<string, string> = {
  "com.google.chrome": "Google Chrome",
  "org.chromium.chromium": "Chromium",
  "com.brave.browser": "Brave Browser",
  "com.microsoft.edgemac": "Microsoft Edge",
  "com.vivaldi.vivaldi": "Vivaldi",
  "net.imput.helium": "Helium",
};

/** An http(s) URL, normalized, or null for anything else. */
export function outsideUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 8192) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
}

/** The bundle id `defaults read …launchservices.secure LSHandlers` names for https, lowercased, or null. */
export function macHttpsHandler(defaultsOut: string): string | null {
  let depth = 0;
  let role = "";
  let https = false;
  for (const line of defaultsOut.split("\n")) {
    if (line.includes("{")) depth++;
    if (depth === 1) {
      const r = /LSHandlerRoleAll = "?([^";]+)"?;/.exec(line);
      if (r) role = r[1]!.trim();
      if (/LSHandlerURLScheme = "?https"?;/.test(line)) https = true;
    }
    if (line.includes("}")) {
      if (depth === 1) {
        if (https && role) return role.toLowerCase();
        role = "";
        https = false;
      }
      depth--;
    }
  }
  return null;
}

const onPath = (cmd: string, env: NodeJS.ProcessEnv): boolean =>
  (env.PATH ?? "").split(delimiter).some((d) => d && existsSync(join(d, cmd)));

/** A desktop entry's Exec line as argv, with the URL in its %u/%U/%f/%F (or last when it names none); null when it has none. */
export function execFromDesktop(entry: string, url: string): string[] | null {
  let inMain = false;
  let exec: string | null = null;
  for (const raw of entry.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) inMain = line === "[Desktop Entry]";
    else if (inMain && line.startsWith("Exec=")) {
      exec = line.slice(5);
      break;
    }
  }
  if (!exec) return null;
  // The spec's quoting: "…" groups a word, a backslash escapes the next character inside it.
  const words: string[] = [];
  let word = "";
  let quoted = false;
  let started = false;
  for (let i = 0; i < exec.length; i++) {
    const ch = exec[i]!;
    if (quoted && ch === "\\" && i + 1 < exec.length) {
      word += exec[++i];
    } else if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(ch)) {
      if (started || word) words.push(word);
      word = "";
      started = false;
    } else {
      word += ch;
      started = true;
    }
  }
  if (started || word) words.push(word);
  let placed = false;
  const argv: string[] = [];
  for (const w of words) {
    if (/^%[uUfF]$/.test(w)) {
      if (!placed) argv.push(url);
      placed = true;
    } else if (/^%[ick]$/.test(w)) continue;
    else argv.push(w.replace(/%%/g, "%"));
  }
  if (!argv.length) return null;
  if (!placed) argv.push(url);
  return argv;
}

/** Where desktop entries live, most personal first. */
const desktopDirs = (env: NodeJS.ProcessEnv): string[] => [
  join(env.XDG_DATA_HOME || join(homedir(), ".local/share"), "applications"),
  ...(env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter(Boolean).map((d) => join(d, "applications")),
];

/** The https handler's desktop entry text (`xdg-mime query default x-scheme-handler/https`), or null. */
async function readLinuxHandler(env: NodeJS.ProcessEnv, has: (cmd: string) => boolean): Promise<string | null> {
  if (!has("xdg-mime")) return null;
  const r = await run("xdg-mime", ["query", "default", "x-scheme-handler/https"], HANDLER_LOOKUP_MS, true);
  const id = r.code === 0 ? r.out.trim().split("\n")[0]!.trim() : "";
  if (!/^[\w.+-]+\.desktop$/.test(id)) return null;
  for (const d of desktopDirs(env)) {
    try {
      return readFileSync(join(d, id), "utf8");
    } catch {
      // not in this one
    }
  }
  return null;
}

/** The session bus answers at the socket its address names (a `unix:path=` one; any other form is taken as reachable). */
export function busReachable(address: string | undefined, exists: (p: string) => boolean): boolean {
  if (!address) return false;
  const path = /(?:^|;)unix:path=([^,;]+)/.exec(address)?.[1];
  return path ? exists(path) : true;
}

/**
 * The Linux launch: the handler entry's Exec (`handler`: its text), else xdg-open; in a scope of its
 * own under a systemd user unit.
 */
export function linuxPlan(url: string, env: NodeJS.ProcessEnv, has: (cmd: string) => boolean, handler: string | null = null, exists: (p: string) => boolean = existsSync): LaunchPlan {
  if (!env.WAYLAND_DISPLAY && !env.DISPLAY) return { error: "No display to open a browser on (neither WAYLAND_DISPLAY nor DISPLAY is set)." };
  const exec = handler ? execFromDesktop(handler, url) : null;
  let argv: string[];
  let via: string;
  if (exec) {
    argv = exec;
    via = exec[0]!.split("/").pop()!;
  } else if (has("xdg-open")) {
    argv = ["xdg-open", url];
    via = "xdg-open";
  } else return { error: "No default browser is set, and xdg-open isn't installed." };
  // Under a unit (systemd sets INVOCATION_ID), a browser started here would be in Sova's own group and stop at its restart.
  if (env.INVOCATION_ID && busReachable(env.DBUS_SESSION_BUS_ADDRESS, exists) && has("systemd-run"))
    return { cmd: "systemd-run", args: ["--user", "--scope", "--quiet", "--collect", "--", ...argv], via: `systemd-run --scope ${via}` };
  return { cmd: argv[0]!, args: argv.slice(1), via };
}

/** The macOS launch: a Chromium-family default as a new instance of that app, by its name; else `open`. */
export function macPlan(url: string, handler: string | null): LaunchPlan {
  const name = handler ? MAC_CHROMIUM[handler] : undefined;
  if (name) return { cmd: "open", args: ["-n", "-a", name, "--args", url], via: `open -n -a ${name}` };
  return { cmd: "open", args: [url], via: "open" };
}

/** Runs `defaults` for the https handler; null when it can't be read. */
async function readMacHandler(): Promise<string | null> {
  const plist = join(homedir(), "Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure");
  const r = await run("defaults", ["read", plist, "LSHandlers"], HANDLER_LOOKUP_MS, true);
  return r.code === 0 ? macHttpsHandler(r.out) : null;
}

interface RunResult {
  /** The exit code; null when still running past the watch, -1 for a spawn error. */
  code: number | null;
  out: string;
  err: string;
}

/** Starts `cmd`; answers its exit within `watchMs`, or null when it is still running (left running, unwatched). */
function run(cmd: string, args: string[], watchMs: number, collectOut = false): Promise<RunResult> {
  return new Promise((done) => {
    let out = "";
    let err = "";
    let settled = false;
    const finish = (r: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(r);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, args, { stdio: ["ignore", collectOut ? "pipe" : "ignore", "pipe"], detached: true, env: process.env });
    } catch (e) {
      return done({ code: -1, out: "", err: (e as Error).message });
    }
    // Drained to the end: a browser that keeps writing must never fill the pipe and block.
    child.stdout?.on("data", (b: Buffer) => {
      if (out.length < 64_000) out += b.toString();
    });
    // Only the tail is kept: the line that says why comes last.
    child.stderr?.on("data", (b: Buffer) => {
      err = (err + b.toString()).slice(-4_000);
    });
    child.once("error", (e) => finish({ code: -1, out, err: e.message }));
    child.once("exit", (code, signal) => finish({ code: code ?? (signal ? 128 : 1), out, err }));
    const timer = setTimeout(() => {
      child.unref();
      finish({ code: null, out, err });
    }, watchMs);
  });
}

/** The last line a program wrote to stderr: a browser's own error comes after its crash reporter's noise. */
const lastLine = (s: string): string => s.trim().split("\n").at(-1)?.slice(0, 300) ?? "";

/** Opens `url` (already checked by outsideUrl) in the user's normal browser; logs how it went, never the URL's path. */
export async function openInBrowser(url: string, platform: NodeJS.Platform = process.platform): Promise<LaunchResult> {
  const env = process.env;
  let plan: LaunchPlan;
  if (platform === "linux") {
    const has = (c: string) => onPath(c, env);
    plan = linuxPlan(url, env, has, await readLinuxHandler(env, has));
  }
  else if (platform === "darwin") plan = macPlan(url, await readMacHandler());
  else plan = { error: `Opening links in your browser isn't supported on ${platform}.` };
  const host = new URL(url).host;
  if ("error" in plan) {
    console.log(`[links] not opened (${host}): ${plan.error}`);
    return { ok: false, error: plan.error };
  }
  const r = await run(plan.cmd, plan.args, LAUNCH_WATCH_MS);
  if (r.code === 0 || r.code === null) {
    console.log(`[links] opened ${host} via ${plan.via} (${r.code === null ? `still running after ${LAUNCH_WATCH_MS} ms` : "exit 0"})`);
    return { ok: true };
  }
  const why = r.code === -1 ? `${plan.cmd} couldn't start: ${r.err}` : `${plan.via} exited ${r.code}${r.err.trim() ? `: ${lastLine(r.err)}` : ""}`;
  console.log(`[links] not opened (${host}): ${why}`);
  return { ok: false, error: why };
}
