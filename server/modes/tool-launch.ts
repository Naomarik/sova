// How a mode's tool runs where the chat or helper is confined (§chat.sandbox/mode-tools), and what an extension mode's
// tool is given to reach its extension's own program (§app.extensions/tool-address): one place for the mode engine
// (engine.ts) and a helper's tools (server/harness/pi/modes-project-tools-worker.ts). The sandbox's own state event says
// what applies; the command runs through the launcher typed shell commands and MCP servers use, which never falls back
// to an unconfined run.
import { classifyRun } from "../../pi-config/extensions/sandbox/backend.ts";
import type { ParentScope } from "../../pi-config/extensions/sandbox/policy.ts";
import { prepareSessionCommand } from "../../pi-config/extensions/sandbox/session-policy.ts";
import type { SandboxStateEvent } from "../../pi-config/extensions/sandbox/state.ts";
import type { ConfinedTool, ProjectToolOptions, ToolProgram } from "../../pi-config/extensions/mode/project-tools.ts";
import { extensionPassPort } from "../extension-pass-port";
import { findExtension } from "../extensions";
import { agentRoot } from "../state-root";

/** What a failed call ends with where the sandbox keeps the tool from its extension's program (§design.copy-deck/mode-menu). */
export const PROGRAM_CUT_OFF = "This chat's sandbox is on, so its tools can't reach the extension's program. If that is why this failed, ask the user to turn the sandbox off.";

/** The fd the command's environment is handed over on: never on the runner's command line. */
const ENV_FD = 3;

export class ToolLaunch {
  private on = false;
  private scope: SandboxStateEvent["scope"];

  constructor(private readonly session: { cwd(): string; id(): string }) {}

  /** The sandbox's state event (sandbox/state.ts SANDBOX_STATE_EVENT). */
  heard(data: unknown): void {
    const e = data as Partial<SandboxStateEvent> | undefined;
    if (e?.version !== 1) return;
    this.on = e.on === true;
    this.scope = e.scope;
  }

  get sandboxOn(): boolean {
    return this.on;
  }

  /** What projectToolDefinitions needs of this session's confinement. */
  readonly options: Pick<ProjectToolOptions, "sandboxOn" | "confine" | "program"> = {
    sandboxOn: () => this.on,
    confine: (argv, env) => this.confine(argv, env),
    program: (ext, callMs) => this.program(ext, callMs),
  };

  private async confine(argv: string[], env: Record<string, string>): Promise<ConfinedTool | { refused: string }> {
    const scope = this.scope;
    const unavailable = (why: string) => ({ refused: `Sandbox unavailable: ${why}. Nothing ran. Turn the sandbox off to run tools unconfined` });
    // A malformed parent scope refuses the session's own tools; it never widens this one's.
    if (scope?.invalid) return unavailable(scope.invalid);
    const ready = await prepareSessionCommand(
      {
        agentDir: agentRoot(),
        cwd: this.session.cwd(),
        sessionId: this.session.id(),
        ...(scope?.worktreeRoots ? { worktreeRoots: scope.worktreeRoots } : {}),
        ...(scope?.parent ? { parent: scope.parent as ParentScope } : {}),
        ...(scope?.cwdWritable === false ? { cwdWritable: false } : {}),
        ...(scope?.readOnly === true ? { readOnly: true } : {}),
      },
      argv,
      { env, secretFd: ENV_FD, envOnFd: true },
    );
    if (!ready.ok) return unavailable(ready.error);
    const { value } = ready;
    return {
      argv: value.argv,
      env: value.env,
      fds: value.fds ?? [],
      judge: (exitCode, stderr) => {
        const k = classifyRun(value, { exitCode, output: stderr });
        return k.kind === "runner-failure" ? { runnerFailed: true } : k.kind === "denied" ? { note: k.note } : {};
      },
      dispose: () => value.dispose(),
    };
  }

  private async program(ext: string, callMs: number): Promise<ToolProgram | null> {
    if (!findExtension(ext)?.api) return null;
    // Only a write-only helper keeps the host's network: under On every host port is cut off, Sova's included.
    const writeOnly = (this.scope?.parent as { writeOnly?: unknown } | undefined)?.writeOnly === true;
    if (this.on && !writeOnly) return { cutOff: PROGRAM_CUT_OFF };
    const given = await extensionPassPort().pass(ext, callMs).catch(() => null);
    return given && { env: { SOVA_EXTENSION_URL: given.url, SOVA_EXTENSION_PASS: given.pass }, done: () => extensionPassPort().done(given.pass) };
  }
}
