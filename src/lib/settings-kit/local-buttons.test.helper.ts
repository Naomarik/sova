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
    file: "src/components/ui.tsx",
    name: "Copy",
    why: "copies to the clipboard; changes no setting, sends no write",
  },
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
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Pick profile",
    why: "opens that profile in the editor; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "New Profile",
    why: "stages a new profile in the unsaved draft and opens it; changes no stored setting until Save",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Make Default",
    why: "stages the open profile as this computer's default in the draft; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Part tab",
    why: "switches the editor between Models and When a Chat Starts; view-only, changes no setting",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Duplicate",
    why: "stages a copy of the open profile in the draft; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Reset to Defaults",
    why: "stages putting the open edited built-in back to the shipped profile; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Delete Profile",
    why: "stages removing the open profile from the draft (refused on the default); saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Use Default Add-Ons",
    why: "stages clearing the profile's add-ons back to not set; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Remove Row Fallback",
    why: "stages clearing an open route's fallback; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Role Row",
    why: "expands or folds a role's rows in place; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Toggle Fallback",
    why: "stages adding or removing a route's fallback row; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Jump To",
    why: "scrolls to and focuses a group heading; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Choose Helpers",
    why: "stages giving the profile a copy of the helpers template; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Open Default",
    why: "opens this computer's default profile in the editor; view-only, changes no setting",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Choose Models",
    why: "stages the team roles from the team defaults; saved with the form",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Use Default Model",
    why: "stages clearing the team roles back to the chat's own model; saved with the form",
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
