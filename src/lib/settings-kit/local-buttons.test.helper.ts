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
    file: "src/components/HelpPopover.tsx",
    name: "How memory works",
    why: "the ? opener of Memory's help card (MEM-003); a view-only control with no declared action, usable while the page reads or after a failed read",
  },
  {
    file: "src/components/HelpPopover.tsx",
    name: "Close memory help",
    why: "closes Memory's help card (MEM-003); a view-only control with no declared action",
  },
  {
    file: "src/components/MemorySettings.tsx",
    name: "Memory help tab UniiChat",
    why: "the help card's UniiChat tab switches which type's sentences and drawings show (MEM-003/MEM-004); a view-only control with no declared action",
  },
  {
    file: "src/components/MemorySettings.tsx",
    name: "Memory help tab Zoomable compaction",
    why: "the help card's Zoomable compaction tab switches which type's sentences and drawings show (MEM-003/MEM-004); a view-only control with no declared action",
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
    file: "src/components/ModelsSearch.tsx",
    name: "Search models and providers",
    why: "view-only filter: narrows the models and providers this visit lists; changes no setting, saves nothing, sends no write",
    kind: "input",
  },
  {
    file: "src/components/ModelsSettings.tsx",
    name: "Try Again",
    why: "view-only: reads Fireworks' last check again when it couldn't be loaded (MOD-026); no server write",
  },
  {
    file: "src/components/ModelsSettings.tsx",
    name: "Retry",
    why: "view-only: reads the request limits file again when it can't be read (MOD-011); no server write",
  },
  {
    file: "src/vis/Visual.tsx",
    name: "Visual Source",
    why: "view-only: switches the diagram between its drawing and its source; changes no setting, sends no write",
  },
  {
    file: "src/components/overseer-quick-actions.tsx",
    name: "Quick action edit",
    why: "view-only: Edit/Done opens or closes a quick action's Label, Description and Prompt boxes; changes no setting, sends no write",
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
  },  {
    file: "src/components/MergeQueueControls.tsx",
    name: "Project picker",
    why: "view-only project chooser: switches which project's Merge Queue settings the screen shows (asking before dropping unsaved edits); changes no setting, saves nothing, sends no write",
    kind: "input",
  },
  {
    file: "src/components/MeshResyncSheet.tsx",
    name: "Close",
    why: "view-only: closes the resync sheet after or without a job; changes no setting and sends no write",
  },
  {
    file: "src/components/MeshResyncSheet.tsx",
    name: "Cancel",
    why: "view-only: dismisses the resync confirm without starting a resync; changes no setting and sends no write",
  },
  {
    file: "src/components/FolderViewer.tsx",
    name: "Close",
    why: "view-only: closes the read-only folder viewer (Merge Queue's review instructions and merge-thread playbooks); changes no setting, sends no write",
  },
  {
    file: "src/components/FolderViewer.tsx",
    name: "Open file",
    why: "view-only: opens that file in the read-only reader (a read only); changes no file, setting or server state",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Filter folders",
    why: "view-only filter: narrows the folder list already loaded to the typed text; changes no setting, saves nothing, sends no write",
    kind: "input",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Show hidden folders",
    why: "view-only browser preference of the folder picker itself (sova:show-hidden-folders, kept in this browser; no settings screen declares it): shows or hides hidden folders in this picker and the New Session recent lists; changes no setting value, draft or server state",
    kind: "input",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Folder crumb",
    why: "view-only navigation: opens the ancestor folder whose breadcrumb was pressed; changes the folder this visit browses, no setting, draft or server write",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Folder home",
    why: "view-only navigation: Home (Start on a remote target) returns the picker to the starting/configured folder view; changes no setting, draft or server state",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Recent",
    why: "view-only navigation: switches the picker between the folder list and the recent folders list (pressing again returns); changes no setting, draft or server state",
  },
  {
    file: "src/components/FolderPicker.tsx",
    name: "Use This Folder",
    why: "view-only close: closes the picker with the folder already reported through onPick as it was browsed; it fills no field itself, changes no setting value or draft and sends no write",
  },
  {
    file: "src/components/SearchSettings.tsx",
    name: "Copy Path",
    why: "Search's Copy Path beside the Stored in path copies the settings file path to the clipboard (J-150, addition #14); view-only, saves nothing",
  },
  { file: "src/components/ExtensionsSettings.tsx", name: "Keep", why: "cancels Remove's inline confirmation, changing only the view (no declaration, no effects, no find entry)" },
  { file: "src/components/ExtensionsSettings.tsx", name: "Choose Another Folder", why: "reopens the folder picker after a selection, changing only the view (no declaration, no effects, no find entry)" },
  { file: "src/components/ExtensionsSettings.tsx", name: "Cancel", why: "closes the add flow or drops the review, changing only the view (both Cancels; no declaration, no effects, no find entry)" },
  { file: "src/components/McpSettings.tsx", name: "Add Server", why: "opens the inline Add Server form (today's button, always on)" },
  { file: "src/components/McpSettings.tsx", name: "How to add it tab", why: "switches the inline form between Address, Command and Paste from Another Tool" },
  { file: "src/components/McpSettings.tsx", name: "Cancel form", why: "closes the inline Add/Edit form without saving" },
  { file: "src/components/McpSettings.tsx", name: "Close result", why: "closes the Add and Check result row" },
  { file: "src/components/McpSettings.tsx", name: "Open server", why: "opens or closes a server card from its name row" },
  { file: "src/components/McpSettings.tsx", name: "Details", why: "opens or closes a server card's details fold" },
  { file: "src/components/McpSettings.tsx", name: "Review", why: "opens a waiting server's card to read what it runs (never one-click Approve)" },
  { file: "src/components/McpSettings.tsx", name: "Edit", why: "opens the inline Edit form for this server" },
  { file: "src/components/McpSettings.tsx", name: "Sign In (closed)", why: "opens the sign-in dialog from a closed card that needs a sign-in" },
  { file: "src/components/McpSettings.tsx", name: "Sign In (open)", why: "opens the sign-in dialog from an open card" },
  { file: "src/components/McpSettings.tsx", name: "Replace", why: "opens the masked box to type a replacement secret" },
  { file: "src/components/McpSettings.tsx", name: "Cancel replacement", why: "closes the replacement box without saving" },
  { file: "src/components/ExperimentalSettings.tsx", name: "Antigravity Account", why: "the J-153 view-only link to Accounts → Antigravity, shown by the saved Antigravity switch" },
  { file: "src/components/DecisionSettings.tsx", name: "Cancel", why: "closes the key box and discards the typed key (DEC-018): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Replace Key", why: "opens the key box over a stored key (DEC-019): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Check Again", why: "re-reads the fallback model options after their read failed (DEC-028): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Suggested", why: "each suggestion button picks that whole fallback choice into the staged form (DEC-031): a view-only local button, no declared action" },
  { file: "src/lib/voice-screen.tsx", name: "Show Log", why: "Show Log / Hide Log folds the setup log, changing only the view (VOI-011; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Copy Command", why: "Copy Command copies the setup packages' or Parakeet's install command to the clipboard and marks it Copied., changing only the view (VOI-015, VOI-046; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Copy Path", why: "Copy Path beside a copied model's path copies that path to the clipboard, changing only the view (addition #14; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Calibrate", why: "Calibrate This Device / Calibrate Again opens the recording flow, changing only the view; each recorded sentence uploads through the declared voice.calibrate binding (VOI-053)" },
  { file: "src/lib/voice-screen.tsx", name: "Done", why: "Done dismisses an unchanged calibration result, changing only the view (VOI-075; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Compare Row", why: "a score row opens or closes its recorded clips' comparison, a read that changes only the view (VOI-077; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Cancel Calibration", why: "Cancel Calibration leaves the recording flow, changing only the view; clips already kept stay (VOI-065; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Next Sentence", why: "Next Sentence moves to the next sentence to read, changing only the view (VOI-062; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Skip Sentence", why: "Skip Sentence moves past a sentence with no clip, changing only the view (VOI-064; no declaration, no effects, no find entry)" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "keep-editing", why: "stays on the current project with its staged edits when switching projects asks" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "discard-and-switch", why: "drops the staged edits and switches to the picked project; a local navigation choice" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "cancel-turn-off", why: "dismisses the queue switch's turn-off confirm without turning it off" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "save-project", why: "stages the landing or scan choice for the project file's own confirm" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "cancel-override", why: "closes the landing or scan editor and drops its pending choice" },
  { file: "src/components/MergeQueueFieldEditors.tsx", name: "show-more-checks", why: "reveals or folds the checks past the first shown rows" },
  { file: "src/components/MergeQueueFieldEditors.tsx", name: "change-model", why: "opens the inline review or thread model picker" },
  { file: "src/components/MergeQueueSettings.tsx", name: "open-review-folder", why: "opens or closes the review instructions folder viewer" },
  { file: "src/components/MergeQueueSettings.tsx", name: "open-thread-folder", why: "opens or closes the merge-thread playbooks folder viewer" },
  { file: "src/components/MergeQueueProposed.tsx", name: "cancel-confirm", why: "backs out of the project-file save's own confirm without committing" },
  { file: "src/components/MergeQueueProposed.tsx", name: "discard-changes", why: "drops the staged project-file edits without saving" },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "Dismiss Notice",
    why: "clears the local stale/damaged notice line (a view signal); saves nothing",
  },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "Show Them",
    why: "filters the key rows to changed defaults (view state only)",
  },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "Show All Keys",
    why: "clears the changed-defaults filter (view state only)",
  },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "New Set",
    why: "opens the naming form; the set is saved by the declared keyboard.new-set action",
  },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "Rename Set",
    why: "opens the naming form; the rename is saved by the declared keyboard.rename-set action",
  },
  {
    file: "src/lib/keyboard-screen.tsx",
    name: "Cancel Naming",
    why: "closes the naming form; saves nothing",
  },
  { file: "src/components/OutreachSettings.tsx", name: "Manage", why: "selects a sender to inspect; changes only the page, never the draft (OUT-012)" },
  { file: "src/components/OutreachSettings.tsx", name: "Remove Unsaved Number", why: "drops an unsaved added number from the draft; changes only the draft (OUT-013)" },
  { file: "src/components/OutreachSettings.tsx", name: "Add a Number", why: "opens the inline add form; changes only the page (OUT-017)" },
  { file: "src/components/OutreachSettings.tsx", name: "Add Number", why: "stages a valid name and socket into the numbers draft; changes only the draft (OUT-021)" },
  { file: "src/components/OutreachSettings.tsx", name: "Cancel", why: "closes the add form and the pairing-code box; sends and stages nothing (OUT-022, OUT-061)" },
  { file: "src/components/OutreachSettings.tsx", name: "Remove Number", why: "stages an added number's removal in the draft; changes only the draft (OUT-029)" },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Pick profile",
    why: "opens that profile in the editor; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Part tab",
    why: "switches the editor between Models and When a Chat Starts; view-only, changes no setting",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Role Row",
    why: "expands or folds a role's rows in place; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Jump To",
    why: "scrolls to and focuses a group heading; view-only, changes no setting, sends no write",
  },
  {
    file: "src/components/ProfilesSettings.tsx",
    name: "Open Default",
    why: "opens this computer's default profile in the editor; view-only, changes no setting",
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
