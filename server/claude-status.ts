import { spawn } from "node:child_process";
import type { ClaudeCliStatus } from "../shared/protocol";
import { claudeBaseSpawnEnv, claudeLoginEnv } from "./claude-accounts";
import { claudeExecutable } from "../pi-config/extensions/claude-code/claude-executable.ts";

/**
 * Is the Claude Code CLI on this machine, and which version?
 *
 * Deliberately the smallest possible question. The claude-code extension owns the real protocol
 * work (pi-config/extensions/claude-code), and the server imports none of it but the program every
 * spawn runs (claude-executable.ts, builtins only): the rest is under active development and a
 * server-side import would make Sova's typecheck depend on it.
 * `claude --version` needs none of that, and the model count the status line pairs it with comes
 * from the shared runtime (server/models.ts), which is what the picker will actually show.
 */
const TIMEOUT_MS = 5000;
/** Both answers are short; anything longer is not one, so stop reading. */
const MAX_OUTPUT = 4096;

export function claudeCliStatus(given?: string): Promise<ClaudeCliStatus> {
  let executable: string;
  try {
    executable = given ?? claudeExecutable();
  } catch (error) {
    return Promise.resolve({ error: (error as Error).message });
  }
  return askClaude(executable, ["--version"]).then((ran) => {
    if ("failed" in ran) {
      if (ran.failed === "timeout") return { error: `The Claude Code CLI did not answer within ${TIMEOUT_MS / 1000}s` };
      return { error: ran.failed === "refused" ? "Could not run the Claude Code CLI" : `Could not run \`${executable} --version\`; is the Claude Code CLI installed?` };
    }
    // "2.1.278 (Claude Code)" — keep the whole line, it is what the CLI calls itself.
    const version = ran.out.trim().split("\n")[0]?.trim();
    if (ran.code === 0 && version) return { version };
    return { error: `\`${executable} --version\` exited ${ran.code ?? "unknown"}` };
  });
}

/** How long Claude Code's answer about its sign-in is kept. A login's files are read first, so a sign-in never waits for it. */
export const LOGGED_IN_TTL_MS = 30_000;
let loggedIn: { program: string; at: number; answer: Promise<boolean | null> } | null = null;

/**
 * Whether Claude Code says it is signed in, however it is (`claude auth status`: an environment token, a cloud provider,
 * a login whose files Sova can't read). Null: it didn't say. Only its own `loggedIn` true or false is an answer: an older
 * Claude Code that doesn't know the question, a crash or silence says nothing, and nobody is held back over it.
 */
export function claudeLoggedIn(program: string, now = Date.now(), timeoutMs = TIMEOUT_MS): Promise<boolean | null> {
  if (loggedIn && loggedIn.program === program && now >= loggedIn.at && now - loggedIn.at < LOGGED_IN_TTL_MS) return loggedIn.answer;
  const answer = askClaude(program, ["auth", "status", "--json"], timeoutMs).then((ran) => {
    if ("failed" in ran) return null;
    try {
      // From the first brace: a notice may come before the answer.
      const said = (JSON.parse(ran.out.slice(ran.out.indexOf("{"))) as { loggedIn?: unknown }).loggedIn;
      return typeof said === "boolean" ? said : null;
    } catch {
      return null;
    }
  });
  loggedIn = { program, at: now, answer };
  return answer;
}

/** Run the program on this host's first usable login and read its one short answer. */
function askClaude(executable: string, args: string[], timeoutMs = TIMEOUT_MS): Promise<{ code: number | null; out: string } | { failed: "refused" | "missing" | "timeout" }> {
  return new Promise((resolve) => {
    // The same env hygiene the extension uses (pi-config/extensions/claude-code/transport.ts): these
    // two make the CLI think it is running inside Claude Code, which changes how it behaves.
    // On this host's first usable Claude login, like every `claude` (§app.claude-logins/spawn-selection).
    const env = { ...claudeBaseSpawnEnv(), ...claudeLoginEnv() };
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(executable, args, { shell: false, env, stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      return resolve({ failed: "refused" });
    }

    let out = "";
    let settled = false;
    const finish = (ran: { code: number | null; out: string } | { failed: "missing" | "timeout" }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
      resolve(ran);
    };
    const timer = setTimeout(() => finish({ failed: "timeout" }), timeoutMs);

    child.stdout?.on("data", (b: Buffer) => {
      if (out.length < MAX_OUTPUT) out += b.toString();
    });
    child.stderr?.resume();
    child.on("error", () => finish({ failed: "missing" }));
    child.on("close", (code) => finish({ code, out }));
  });
}
