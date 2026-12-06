// The pre-start tool budget check for an Antigravity chat (§app/antigravity-provider): agy silently leaves out
// eager (native) tools once their declarations pass about 57,000 characters (~15,000 tokens), the largest first, and
// a left-out tool can't be called at all. Sova's tools are lazy (named in agy's settings file, loaded on demand),
// which no budget cuts; any tool declared eager is counted here before the chat starts, and the chat is told which
// would be cut, so nothing vanishes without a word. Pi-free and pure.

/** agy's measured budget for eager tool declarations: {name, description, schema} JSON, in characters (agy 1.5.21–1.5.25). */
export const ANTIGRAVITY_TOOL_BUDGET_CHARS = 57_000;

/** One tool as a chat declares it. */
export interface DeclaredTool {
  name: string;
  description?: string;
  /** Its JSON schema (`parameters` or `inputSchema`). */
  parameters?: unknown;
  inputSchema?: unknown;
}

export interface ToolBudget {
  /** Characters of every eager tool's declaration. */
  chars: number;
  budget: number;
  /** The tools agy would leave out, largest first. Empty when everything fits. */
  cut: string[];
}

/** A tool's declaration size as agy is sent it: its name, description and schema as JSON. */
export function declarationChars(tool: DeclaredTool): number {
  return JSON.stringify({ name: tool.name, description: tool.description ?? "", inputSchema: tool.inputSchema ?? tool.parameters ?? {} }).length;
}

/**
 * Which of `tools` agy would leave out: only those `eager` names (the rest are lazy and uncut), dropped largest
 * first until the remainder fits the budget, as agy does.
 */
export function toolBudget(tools: readonly DeclaredTool[], eager: (name: string) => boolean, budget = ANTIGRAVITY_TOOL_BUDGET_CHARS): ToolBudget {
  const sized = tools.filter((t) => eager(t.name)).map((t) => ({ name: t.name, chars: declarationChars(t) }));
  const chars = sized.reduce((n, t) => n + t.chars, 0);
  const cut: string[] = [];
  let left = chars;
  for (const t of [...sized].sort((a, b) => b.chars - a.chars || a.name.localeCompare(b.name))) {
    if (left <= budget) break;
    cut.push(t.name);
    left -= t.chars;
  }
  return { chars, budget, cut };
}

/** The chat's warning before it starts, naming the tools that would be cut; null when none would. */
export function toolBudgetWarning(b: ToolBudget): string | null {
  if (b.cut.length === 0) return null;
  const n = b.cut.length;
  const names = b.cut.map((t) => `\`${t}\``).join(", ");
  return `${n} of this chat's tools won't reach Antigravity's model: ${names}. Antigravity leaves out tools past about 15,000 tokens of tool descriptions, largest first, and can't call one it left out. Turn on Slim tools in Settings → Experimental or remove a tool server, then reload the chat.`;
}
