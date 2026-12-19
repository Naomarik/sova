/**
 * Screen-local buttons (item 88): a kit-drawn screen draws its buttons through kit rows and declared actions
 * (ButtonRow). A raw `<button>` with no declaration is a real view-only local button (opens a card, cancels a local
 * form, copies a path), and belongs to this registry: `file` is the screen source that draws it, `name` its literal
 * `data-local="<name>"` attribute, `why` what it does and why it is view-only.
 *
 * Data only (no DOM, no Node): server/form-inventory.test.ts checks every data-local button of a kit-drawn screen
 * against it both ways (drawn <-> listed, each with a non-empty why), and R1 reads the same array (item 145): its
 * off-before-read and reading-line rules skip a drawn button only when it carries `data-local` AND an entry here
 * names its file and name AND that file draws the literal button — never on data-local alone.
 */
export interface LocalButtonEntry {
  /** The screen source file that draws the button, from the project root. */
  file: string;
  /** Its literal data-local name. */
  name: string;
  why: string;
}

export const LOCAL_BUTTONS: readonly LocalButtonEntry[] = [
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
];
