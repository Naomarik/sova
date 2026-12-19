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
];
