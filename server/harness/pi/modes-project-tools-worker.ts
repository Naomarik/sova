// A pi worker's project mode tools under Sova's engine: the loader's in-place rewrite answers the
// project-tools slot (PROJECT_TOOLS_WORKER_SLOT in a mode folder, a name with no file behind it) with this
// file, in the same place. The parent's saved copies, the same definitions as the parent's, on for the
// worker's life, run inside the worker's own confinement (server/modes/tool-launch.ts). One addition: a personal mode's programs are told the worker's checkout
// as their project root (§chat.mode-menu/personal-modes), and so are an extension's mode's, as the parent chat's are: asked at each call, since these
// register before session_start and until then `cwd` is the process's own folder, Sova's code. A mode an extension
// brings (§chat.mode-menu/extension-mode-updates) is looked up by its owner at every call: a running helper follows an
// approved update while the tool keeps its form, and runs nothing once the extension changed, went off or is gone.
import { SANDBOX_DISCOVER_EVENT, SANDBOX_STATE_EVENT } from "../../../pi-config/extensions/sandbox/state.ts";
import type { ProjectModeTool } from "../../../pi-config/extensions/mode/project-format.ts";
import { MODE_NOTE_TYPE } from "../../../pi-config/extensions/mode/state.ts";
import { projectToolDefinitions, PROJECT_TOOLS_FILE_ENV, readWorkerToolsFile, type OwnedCopy } from "../../../pi-config/extensions/mode/project-tools.ts";
import { ownedToolRun, ownerStanding } from "../../modes/extension-modes";
import { isPersonalDir, projectRootForCopy } from "../../modes/personal";
import { ToolLaunch } from "../../modes/tool-launch";
import type { PiExtensionAPI } from "./extension-types";

export default function projectToolsWorker(pi: PiExtensionAPI): void {
  const file = process.env[PROJECT_TOOLS_FILE_ENV];
  const copies = file ? readWorkerToolsFile(file) : [];
  if (copies.length === 0) return;
  let cwd = process.cwd();
  let sessionId = "";
  const launch = new ToolLaunch({ cwd: () => cwd, id: () => sessionId });
  const names: string[] = [];
  for (const copy of copies) {
    const projectRoot = copy.owner || isPersonalDir(copy.dir) ? { projectRoot: () => projectRootForCopy(copy, cwd) } : {};
    const owned = { owned: (of: OwnedCopy, tool: ProjectModeTool, name: string, signal?: AbortSignal) => ownedToolRun(of, tool, name, true, signal) };
    for (const definition of projectToolDefinitions(copy, { ...projectRoot, ...owned, cwd: () => cwd, ...launch.options })) {
      pi.registerTool(definition as never);
      names.push(definition.name);
    }
  }

  pi.events?.on(SANDBOX_STATE_EVENT, (data: unknown) => launch.heard(data));
  pi.events?.emit(SANDBOX_DISCOVER_EVENT, { version: 1 });

  // A helper keeps the instructions it started with, so when the extension goes off, or no longer has the mode, it is
  // told at its next step: on its next tool result, as Sova's other notes reach a running worker (spec-worker.ts), or
  // with the next message it is sent. And told once when the mode applies again, only while you approve the very version it was given.
  const owned = copies.filter((copy) => copy.owner);
  const stopped = new Map<string, string>();
  const ownerNote = async (): Promise<string | undefined> => {
    const lines: string[] = [];
    for (const copy of owned) {
      const { id } = copy;
      const { title, state } = await ownerStanding(copy, stopped.has(id));
      // Changed and not approved yet: its tools say so, and the instructions it has are the approved ones.
      if (state === "changed" || (state === "on") !== stopped.has(id)) continue;
      const was = stopped.get(id);
      if (state === "on") stopped.delete(id);
      else stopped.set(id, state);
      if (state === "on") lines.push(`${was === "off" ? `The extension ${title} is on again, so its mode ${id}` : `The mode ${id} of the extension ${title}`} applies again. Follow its instructions from now on.`);
      else {
        const why = state === "off" ? `The extension ${title} is off, so its mode ${id}` : state === "gone" || state === "absent" ? `The extension ${title} no longer has the mode ${id}, so it` : state === "replaced" ? `The mode ${id} of the extension ${title} isn't approved in the version you were given, so it` : `The mode ${id} of the extension ${title} isn't approved as it is now, so it`;
        lines.push(`${why} no longer applies. Stop following its instructions.`);
      }
    }
    return lines.length > 0 ? lines.join("\n") : undefined;
  };
  if (owned.length > 0) {
    pi.on("tool_result", async (event) => {
      const text = await ownerNote();
      return text ? { content: [...event.content, { type: "text" as const, text }] } : undefined;
    });
    pi.on("before_agent_start", async () => {
      const content = await ownerNote();
      return content ? { message: { customType: MODE_NOTE_TYPE, content, display: false } } : undefined;
    });
  }

  // Registered with defaultActive false (as in the parent): put them in the loadout once the session exists.
  pi.on("session_start", async (_event, ctx) => {
    cwd = ctx.cwd;
    sessionId = ctx.sessionManager.getSessionId();
    const active = pi.getActiveTools();
    const next = [...active, ...names.filter((name) => !active.includes(name))];
    if (next.length !== active.length) pi.setActiveTools(next);
  });
}
