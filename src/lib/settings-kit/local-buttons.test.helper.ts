/**
 * Local controls (items 88, 145, 150): a kit-drawn screen draws its buttons through kit rows and declared actions
 * (ButtonRow), and its inputs through kit rows over field bindings. A raw control with no declaration is a real
 * view-only local control — a button that opens a card, cancels a local form or copies a path; an input that only
 * filters what is already on screen (a search box) — and belongs to this registry: `file` is the source that draws
 * it, `name` its literal `data-local="<name>"` attribute, `why` what it does and why it is view-only (`kind` is
 * `"input"` for a view-only input; left out, `"button"`).
 *
 * Data and pure text rules (no DOM, no Node): server/form-inventory.test.ts checks every data-local control of a
 * kit-drawn screen against this list both ways (drawn <-> listed, each with a non-empty why), and R1 reads the same
 * array (item 145): its off-before-read and reading-line rules skip a drawn control only when it carries `data-local`
 * AND an entry here names its file, name and kind AND that file draws the literal control — never on data-local
 * alone. A registered input must stay view-only: settingBoundReason refuses a file that uses a field binding or a
 * form write (item 150).
 */
export interface LocalButtonEntry {
  /** The source file that draws the control, from the project root. */
  file: string;
  /** Its literal data-local name. */
  name: string;
  why: string;
  /** What draws it: `"button"` (left out) a raw `<button>`; `"input"` a view-only input (item 150). */
  kind?: "button" | "input";
}

export const LOCAL_BUTTONS: readonly LocalButtonEntry[] = [
  {
    file: "src/components/form/fold-view.tsx",
    name: "Fold",
    why: "shows or hides a section; changes no setting, sends no write",
  },
  {
    file: "src/components/ui.tsx",
    name: "Copy",
    why: "copies to the clipboard; changes no setting, sends no write",
  },
  // Accounts' own view-only and flow buttons (src/lib/accounts-key-row.tsx, accounts-claude-rows.tsx, accounts-claude-flow.tsx
  // and the provider part modules under src/lib/accounts-part-*.tsx). The effectful ones (Up/Down orders, Save Name, Save Key, the two sign-in Cancels that
  // send DELETE) are deliberately NOT here: they stay raw, a named blocking red until Kit's reorder control (Kit 123)
  // and a kit part-save button land (coordinator 2026-12-19).
  { file: "src/lib/accounts-claude-rows.tsx", name: "Rename Login", why: "opens the inline rename box on a login row" },
  { file: "src/lib/accounts-rename-box.tsx", name: "Cancel Rename", why: "closes the inline rename box without saving" },
  { file: "src/lib/accounts-claude-rows.tsx", name: "Open Mesh", why: "closes Settings and opens the Mesh page, where the Sync logins switch is" },
  { file: "src/lib/accounts-key-row.tsx", name: "Mesh settings", why: "opens Settings → Mesh from a key row's shared-with-mesh note" },
  { file: "src/lib/accounts-key-row.tsx", name: "Open Models", why: "opens Settings → Models from a key provider switched off in Models (Models Policy count)" },
  { file: "src/lib/accounts-part-fireworks.tsx", name: "Open Models", why: "opens Settings → Models from the Fireworks check note and the no-models warning" },
  { file: "src/lib/accounts-part-fireworks.tsx", name: "Try Again", why: "Fireworks check line's retry link, opening Models (the check's own button)" },
  { file: "src/lib/accounts-claude-flow.tsx", name: "Copy Link", why: "copies the Claude sign-in link" },
  { file: "src/lib/accounts-claude-flow.tsx", name: "Done Claude Sign-In", why: "closes the finished Claude add-login step" },
  { file: "src/lib/accounts-claude-flow.tsx", name: "Close Claude Sign-In", why: "closes the failed Claude add-login step" },
  { file: "src/lib/accounts-part-openai.tsx", name: "Copy OpenAI Link", why: "copies the OpenAI sign-in link" },
  { file: "src/lib/accounts-part-openai.tsx", name: "Done OpenAI Sign-In", why: "closes the finished OpenAI sign-in step" },
  { file: "src/lib/accounts-part-openai.tsx", name: "Close OpenAI Sign-In", why: "closes the failed or expired OpenAI sign-in step" },
  { file: "src/lib/accounts-key-row.tsx", name: "Show Key", why: "reveals a saved key on this computer for 30 seconds" },
  { file: "src/lib/accounts-key-row.tsx", name: "Hide Key", why: "hides a revealed key at once" },
  { file: "src/lib/accounts-key-row.tsx", name: "Copy Key", why: "copies a revealed key (Copied for 2 seconds)" },
  { file: "src/lib/accounts-key-row.tsx", name: "Replace Key", why: "shows the paste box beside the saved key" },
  { file: "src/lib/accounts-key-row.tsx", name: "Cancel Replace", why: "closes the paste box without saving" },
  {
    file: "src/vis/Visual.tsx",
    name: "Visual Source",
    why: "view-only: switches the diagram between its drawing and its source; changes no setting, sends no write",
  },
  {
    file: "src/vis/Visual.tsx",
    name: "Copy Diagram",
    why: "view-only: copies the diagram to the clipboard; changes no setting, sends no write",
  },
  {
    file: "src/vis/stepper.tsx",
    name: "Step Through",
    why: "view-only: starts stepping through the diagram's items; changes no setting, sends no write",
  },
  {
    file: "src/vis/stepper.tsx",
    name: "Previous",
    why: "view-only: reveals the previous diagram item; changes no setting, sends no write",
  },
  {
    file: "src/vis/stepper.tsx",
    name: "Next",
    why: "view-only: reveals the next diagram item; changes no setting, sends no write",
  },
  {
    file: "src/vis/stepper.tsx",
    name: "Show All",
    why: "view-only: shows every diagram item again; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/wireframe/View.tsx",
    name: "Wireframe Screen Link",
    why: "view-only: opens the wireframe screen the block links to; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/wireframe/View.tsx",
    name: "Wireframe Screen",
    why: "view-only: shows that wireframe screen; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/wireframe/View.tsx",
    name: "Previous Screen",
    why: "view-only: shows the previous wireframe screen; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/wireframe/View.tsx",
    name: "Next Screen",
    why: "view-only: shows the next wireframe screen; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/chart/ChartControls.tsx",
    name: "Chart View",
    why: "view-only: shows that drawing of the chart; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/chart/ChartControls.tsx",
    name: "Chart Toggle",
    why: "view-only: turns a chart drawing detail on or off; changes no setting, sends no write",
  },
  {
    file: "src/vis/kinds/chart/ChartControls.tsx",
    name: "Chart Options",
    why: "view-only: opens the chart's options menu; changes no setting, sends no write",
  },
];

/** A source text without its comments, line breaks kept (so a comment naming a binding never counts). */
function withoutComments(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const ch = text[i]!;
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < text.length) {
        const c = text[i]!;
        out += c;
        if (c === "\\") {
          out += text[i + 1] ?? "";
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Why a source may not draw a registered view-only input (item 150), or null: it uses the kit's field binding, reads
 * or changes a binding, or reaches or writes a form. A registered input must not be bound to a setting, so a planted
 * data-local input that writes a field goes red.
 */
export function settingBoundReason(source: string): string | null {
  const text = withoutComments(source);
  const rules: readonly [RegExp, string][] = [
    [/shared\/settings-kit/, "it imports the kit's field binding contract"],
    [/\b(?:FieldBinding|PartBinding|RowBinding|FormBinding|FormStatus|FormSpec)\b/, "it names a kit binding type"],
    [/\b(?:field|part|binding)\s*\.\s*(?:input|pick|toDefault|text|value|dirty|problem|saved|shown)\s*\(/, "it reads or changes a field binding"],
    [/\)\s*\.\s*(?:input|pick|toDefault)\s*\(/, "it changes a value through a field binding"],
    [/\bform\s*\.\s*(?:field|part|save|discard|reset|load)\s*\(/, "it reaches or writes a form"],
    [/\.form\s*\.\s*(?:field|part|save|discard|reset|load)\s*\(/, "it reaches or writes a form"],
    [/\.form\s*\(\s*\)\s*\.\s*(?:field|part|save|discard|reset|load)\s*\(/, "it reaches or writes a form"],
  ];
  for (const [re, why] of rules) if (re.test(text)) return why;
  return null;
}
