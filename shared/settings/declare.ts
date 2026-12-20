/**
 * The one way a setting of Settings is declared: what it is called and found by, what kind of control
 * holds it, its rule and default, where it is kept and how it saves, and every place in Sova that must
 * follow it and when. One module per Settings screen (`shared/settings/<screen>.ts`) declares its own
 * settings, buttons and facts with the factories below; `shared/settings/index.ts` joins them. A
 * declaration names a store by id, and where the value lives ("This computer", "Project file", …) is the
 * store's, never typed on the setting (`shared/settings/stores.ts`).
 *
 * The proof of each follower (every place × every setting) and the bindings to real code live beside the
 * server, not here: this file is pure data and types. Pure, no DOM, no Solid: the server, the app and
 * the card toolkit all load it.
 */
import type { Rule } from "../form-rules";
import { PLACES, STORE_SHAPES, type Place, type StoreShape, type StoreId } from "./store-shapes";

/** The Settings screens, by the id their tab has today (src/lib/settings-nav.ts SETTINGS_TABS). */
export const SCREENS = [
  "general",
  "models",
  "accounts",
  "mcp-servers",
  "search",
  "extensions",
  "alignment",
  "profiles",
  "overseer",
  "notifications",
  "decisions",
  "summaries",
  "memory",
  "organizations",
  "merge-queue",
  "themes",
  "keyboard",
  "mesh",
  "public-links",
  "outreach",
  "voice",
  "experimental",
] as const;
export type Screen = (typeof SCREENS)[number];

/**
 * The kinds of control. `composite` is a bespoke editor over many values (a profile, a quick-action list,
 * a key set); `action` is a button that does something; `fact` is read-only, shown and never saved.
 */
export const SETTING_KINDS = ["switch", "choice", "number", "text", "list", "model", "composite"] as const;
export type SettingKind = (typeof SETTING_KINDS)[number];
export type DeclKind = SettingKind | "action" | "fact";

/**
 * How a change is saved. `staged`: held until Settings' Save Changes; `immediate`: written as it is
 * changed; `own-confirm`: held, then written by its screen's own confirm (Merge Queue's project file,
 * §app.merge-queue/settings-save); `action`: a button, done at once; `read-only`: never saved.
 */
export const SAVE_KINDS = ["staged", "immediate", "own-confirm", "action", "read-only"] as const;
export type SaveKind = (typeof SAVE_KINDS)[number];

/**
 * The places in Sova that follow a setting. Each is one kind of real thing a value changes, and the
 * proof (one per setting × place) drives that thing: a new chat starting, an open chat's next turn, a
 * worker starting, a notification going out. Append only; a new place is a new seam the proof must cover.
 */
export const CONTEXTS = {
  "new-chats": "a chat started after the change",
  "open-chats": "a chat already open when it changed",
  "project-sessions": "a project's coding sessions",
  workers: "a worker a chat starts",
  teams: "a team and its members",
  overseer: "the Overseer",
  "project-overseer": "a project's overseer",
  "project-assistant": "an organization's Project Assistant",
  "gathering-sessions": "a gathering (hand-off) session",
  notifications: "a notification Sova sends",
  "merge-queue": "a project's merge queue",
  summaries: "the summary line and chat memory",
  titles: "session titles",
  decisions: "the Decisions checks (needs you, message labels)",
  mesh: "the computers linked in the mesh",
  search: "web search and reading links",
  extensions: "installed extensions",
  mcp: "MCP servers",
  voice: "voice input",
  outreach: "messages Sova sends through Outreach",
  "public-links": "public links and where they open",
  "session-list": "the session list's rows and Needs you",
  usage: "a session's Time Spent and the usage view",
  updates: "Sova's updates",
  server: "Sova's server on this computer",
  accounts: "sign-ins and keys chats use",
  models: "which models a chat may pick and run",
  page: "this browser's page",
} as const;
export type Context = keyof typeof CONTEXTS;
export const CONTEXT_IDS = Object.keys(CONTEXTS) as readonly Context[];

/**
 * When a change reaches a place. Fixed words, so a screen's "when it applies" line and the proof read the
 * same thing: `at-once` means the next use after the save, with nothing restarted.
 */
export const MOMENTS = {
  "at-once": "at once",
  "next-turn": "from its next turn",
  "next-message": "from its next message",
  "next-new-chat": "new chats only",
  "first-message": "chats that haven't sent their first message",
  "next-session": "new sessions only",
  "next-worker": "workers started after",
  "next-process": "when its Claude process starts",
  "next-request": "from its next request",
  "next-check": "from the next check",
  "next-pass": "from the pool's next pass",
  "next-step": "from the queue's next step",
  "next-sweep": "from the next sweep",
  "next-send": "from the next send",
  "next-notification": "from the next notification",
  "next-upload": "from the next upload",
  "next-landing": "from the next landing",
  "next-review": "from the next review",
  "next-cleanup": "from the next cleanup",
  "next-merge-thread": "from the next fresh merge thread",
  "next-approval": "from the next approval",
  "next-proposal": "from the next proposal",
  "once-merged": "once the change is merged on the host",
  "next-reload": "after the page reloads",
  "next-page-read": "when an open page next re-reads it",
  "after-restart": "after Sova restarts",
} as const;
export type Moment = keyof typeof MOMENTS;
export const MOMENT_IDS = Object.keys(MOMENTS) as readonly Moment[];

/**
 * One place that must follow a setting, and from when. `note` says what about it follows, when not obvious;
 * `by` names the modules that act on it there (every reader of the key found in the code, so a reviewer and
 * the proof can see which place each one is).
 */
export interface Follower {
  context: Context;
  when: Moment;
  note?: string;
  /** The modules that act on it there, by path from the repo root: at least one, so its proof has a seam to name. */
  by: readonly string[];
}
/** At least one: a setting nothing follows can't be declared. */
export type Followers = readonly [Follower, ...Follower[]];

/** The same places, each saying what about it follows this setting (one list shared by several gates). */
export const gating = (list: Followers, what: string): Followers => list.map((f) => ({ ...f, note: f.note ? `${f.note}: ${what}` : what })) as unknown as Followers;

/**
 * A condition on another declaration, by id: shown (or usable) only while `setting` is `equals`. `because`
 * is the row's reason when it isn't ("Turn on Photos first.").
 */
export interface Condition {
  setting: string;
  equals: unknown;
  because: string;
  /**
   * Compare the value's variant, not the whole value (`variantOf`): for a composite whose values carry data
   * ({ via: { nodeId } } is "via"), so a row shows for every value of one kind.
   */
  variant?: true;
}

/** The helpers in this file are mirrored in shared/settings/decl-runtime.ts for the Settings frame (item 174);
 * shared/settings/decl-runtime.test.ts pins the two equal over every declaration, so change both together. */
/** A value's variant: an object of exactly one key is that key ({ via: {…} } is "via"); any other value is its own. */
export const variantOf = (v: unknown): unknown => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  const keys = Object.keys(v);
  return keys.length === 1 ? keys[0] : v;
};

/** What a condition compares with its `equals`: the value, or its variant. */
export const conditionValue = (c: Condition, v: unknown): unknown => (c.variant ? variantOf(v) : v);
/**
 * A condition of this computer the server answers (the platform, an installed service, a pinned
 * environment variable): its id, and the row's reason when it doesn't hold.
 */
export interface Availability {
  when: string;
  because: string;
}

interface Common {
  /** Append only: `<screen>.<name>`. */
  id: string;
  label: string;
  /** Extra words search finds it by, beyond its label. */
  words?: readonly string[];
  /** Old names it was known by (a screen's or a setting's), found by search too. */
  aliases?: readonly string[];
  visibleWhen?: Condition;
  enabledWhen?: Condition;
  available?: Availability;
  /** Never listed by search or shown to a chat: a key or a token. */
  secret?: true;
  /**
   * What search lists it as, where its label can't stand alone: a label with a placeholder ("Enable <provider>"), or
   * one another entry of its screen shares ("Check Now", "Model"). Without it, search lists the label.
   */
  searchLabel?: string;
}

/** The words search lists a declaration by: its search label, or else its label. */
export const searchLabelOf = (d: { label: string; searchLabel?: string }): string => d.searchLabel ?? d.label;

/**
 * A button that is a part of a declared action or composite setting (item 52): its own button, its own plain-data
 * words and its own parity mark `<base id>#<key>` (Voice's calibration Apply/Revert on voice.device-settings#entry /
 * #revert, Public links' candidate Cancel on public-links.verify#cancel, Accounts' cancel parts on the sign-in
 * actions, MCP's per-server buttons). createActionPart (src/lib/settings-kit/actions.ts) reads its words from here
 * and refuses a key the declaration doesn't list; R1 checks a drawn part button's label against it; the find box
 * lists a row for it, placed in the base's section. Plain data; never a declaration of its own (no binding row, no
 * parity item of its own).
 */
/** A composite edit action's declared change (item 156): what its press stages and the server effect it carries. */
export interface EditActionSpec {
  /**
   * The keys of the composite setting's value the press may change (e.g. ["rows", "library"]; "*" for a change of the
   * whole value): R2 proves every other key of the value and every other setting's value stays as it was.
   */
  stages: readonly string[];
  /**
   * A declared server effect the staged edit carries when its press changed the value, run at save (never at the
   * press): its route and body. Body string values are 101 templates filled from the binding's plain-data values
   * ("{key}"); any other JSON value stands as written. Plain data. Left out: the form's own save writes the staged
   * value alone.
   */
  effect?: EditEffectSpec;
}
/** A composite edit action's declared server effect (item 156, EditActionSpec.effect): route plus body. */
export interface EditEffectSpec {
  /** The request's path ("/api/profiles/mine/delete"). */
  route: string;
  /** Its method: "POST" (left out) or "PUT". */
  method?: "POST" | "PUT";
  /** Its JSON body, plain data; string values are 101 templates filled from the binding's plain-data values. */
  body?: Readonly<Record<string, string | number | boolean>>;
}

/**
 * The variant ids a composite edit part may declare (item 160): Profiles' fallback flips between adding one and
 * removing one. A screen's `variant` prop/option is typed as this union, so a misspelt id fails the type checker.
 */
export const EDIT_VARIANT_IDS = ["add", "remove"] as const;
export type EditVariantId = (typeof EDIT_VARIANT_IDS)[number];

/** One declared variant of a composite edit part (item 160): its own id, label and declared staged change. */
export interface EditVariantSpec {
  /** The variant's id (one of EDIT_VARIANT_IDS), passed as CompositeEditButton's/`createEditPart`'s `variant`. */
  id: EditVariantId;
  /** Its visible label and accessible name (a plain-data template, 142's rule); blank refused. */
  label: string;
  /** Its own declared change: the composite keys it may change and any declared server effect (156's EditActionSpec). */
  edit: EditActionSpec;
}

export interface ActionPartSpec {
  /** The part, after "#": the mark is `<id>#<key>`; unique on its declaration (`entry`, `revert`, `cancel`). */
  key: string;
  /**
   * Its visible words and accessible name ("Use These Settings", "Revert to Previous", "Cancel"). A plain-data template
   * (item 142): `{…}` placeholders are filled from createActionPart's plain-data `values` (101's map), e.g. Keyboard's
   * Take It From "Take It From {action}"; left out of `values`, a variant without placeholders is shown instead.
   */
  label: string;
  /**
   * Other plain-data labels the part may show (item 142), each a template as `label` is: Keyboard's Reset is "Reset" or
   * "Back to {default}", its Take It From is "Take It From {action}", "Take It From Both" or "Take It From All
   * {count}". createActionPart shows the first placeholder-bearing template `values` fills, else the first without
   * placeholders; R1 checks a drawn part button's name is the label or a variant, filled.
   */
  variants?: readonly string[];
  /** Its own question, when it asks before running (plain words; `{…}` filled from createActionPart's values). */
  confirm?: string;
  /** Its icon, drawn before its label with the existing Icon component (item 139: Voice's Revert to Previous has `undo`); decorative. */
  icon?: string;
  /** Draw its icon small (`Icon small`, 16px; today's `<Icon name="undo" small />`). */
  iconSmall?: boolean;
  /** Its small look beside `button`: `"sm"` adds `button-sm` (item 139: Voice's Use These Settings is button-sm). */
  size?: "sm";
  /** Its look beyond the plain `.button` (item 142: `"primary"` adds base.css `button-primary`); a placement's `look` overrides it. */
  look?: "destructive" | "quiet" | "primary";
  /** No find row: a part shown only in a passing state (a sign-in flow's Cancel, a waiting save's Cancel Save, a confirm's Turn Off Queue) or as a variant of another (the save verbs of the other landing methods); plain data, only `false`. */
  find?: false;
  /**
   * Item 156: the part is a composite EDIT ACTION — a button in its composite setting's bespoke editor that stages a
   * draft change through the setting's field binding (no server write of its own; the form's Save writes the staged
   * value): what it stages and the server effect it carries at save. Only on a composite setting's parts.
   */
  edit?: EditActionSpec;
  /**
   * Item 160: a composite edit part's declared variants — each its own id, its own label and its own declared change
   * (stages and any effect). The screen passes `variant` to pick one; the part's own `label`/`edit` stay the default
   * when none is passed. Only on an edit part (which must also carry `edit`). Plain data.
   */
  editVariants?: readonly EditVariantSpec[];
}

/** The looks a button or part may draw (base.css classes only). */
export const ACTION_PART_LOOKS = ["destructive", "quiet", "primary"] as const;

/** Parts of a declaration: each its own valid part key, a label, not a duplicate. */
function partsOk(id: string, parts: readonly ActionPartSpec[] | undefined): void {
  if (parts === undefined) return;
  const keys = new Set<string>();
  for (const p of parts) {
    if (!/^[a-z][a-z0-9-]*$/.test(p.key)) throw new Error(`settings: ${id}'s part key "${p.key}" needs a part key (a lowercase word, digits or dashes)`);
    if (keys.has(p.key)) throw new Error(`settings: ${id} names part "${p.key}" twice`);
    keys.add(p.key);
    if (!p.label.trim()) throw new Error(`settings: ${id}'s part "${p.key}" has no label`);
    if (p.variants !== undefined) {
      const seen = new Set<string>([p.label]);
      for (const v of p.variants) {
        if (!v.trim()) throw new Error(`settings: ${id}'s part "${p.key}" has a blank variant`);
        if (seen.has(v)) throw new Error(`settings: ${id}'s part "${p.key}" names the label "${v}" twice`);
        seen.add(v);
      }
    }
    if (p.confirm !== undefined && !p.confirm.trim()) throw new Error(`settings: ${id}'s part "${p.key}" has a blank confirm`);
    if (p.icon !== undefined && !p.icon.trim()) throw new Error(`settings: ${id}'s part "${p.key}" has a blank icon`);
    if (p.size !== undefined && p.size !== "sm") throw new Error(`settings: ${id}'s part "${p.key}" says size: ${String(p.size)}: only size: "sm" is allowed`);
    if (p.look !== undefined && !(ACTION_PART_LOOKS as readonly string[]).includes(p.look)) throw new Error(`settings: ${id}'s part "${p.key}" says look: ${String(p.look)}: only ${ACTION_PART_LOOKS.join(", ")} are allowed`);
    if (p.find !== undefined && p.find !== false) throw new Error(`settings: ${id}'s part "${p.key}" says find: ${String(p.find)}: only find: false is allowed`);
    if (p.editVariants !== undefined) {
      if (p.edit === undefined) throw new Error(`settings: ${id}'s part "${p.key}" declares editVariants but no edit: variants belong to a composite edit part`);
      if (!Array.isArray(p.editVariants) || p.editVariants.length === 0) throw new Error(`settings: ${id}'s edit part "${p.key}" names no variants`);
      const ids = new Set<string>();
      const labels = new Set<string>();
      for (const v of p.editVariants) {
        if (typeof v.id !== "string" || !(EDIT_VARIANT_IDS as readonly string[]).includes(v.id)) throw new Error(`settings: ${id}'s edit part "${p.key}" variant id "${String(v.id)}" isn't one of ${EDIT_VARIANT_IDS.join(", ")}`);
        if (ids.has(v.id)) throw new Error(`settings: ${id}'s edit part "${p.key}" names variant "${v.id}" twice`);
        ids.add(v.id);
        if (typeof v.label !== "string" || !v.label.trim()) throw new Error(`settings: ${id}'s edit part "${p.key}" variant "${v.id}" has no label`);
        if (labels.has(v.label)) throw new Error(`settings: ${id}'s edit part "${p.key}" names variant label "${v.label}" twice`);
        labels.add(v.label);
        editOk(id, `edit part "${p.key}" variant "${v.id}"`, v.edit);
      }
    }
    if (p.edit !== undefined) editOk(id, `edit part "${p.key}"`, p.edit);
  }
}

/** A composite edit action's declared change (item 156): its stages and its declared server effect, plain data. */
function editOk(id: string, what: string, edit: EditActionSpec): void {
  if (!Array.isArray(edit.stages) || edit.stages.length === 0) throw new Error(`settings: ${id}'s ${what} names no stages (the composite keys its press changes)`);
  const seen = new Set<string>();
  for (const k of edit.stages) {
    if (typeof k !== "string" || !k.trim() || k !== k.trim() || /[{}]/.test(k)) throw new Error(`settings: ${id}'s ${what} stages "${String(k)}": give a composite key or "*"`);
    if (seen.has(k)) throw new Error(`settings: ${id}'s ${what} names stage "${k}" twice`);
    seen.add(k);
  }
  const effect = edit.effect;
  if (effect === undefined) return;
  if (typeof effect.route !== "string" || !effect.route.startsWith("/") || /\s/.test(effect.route)) throw new Error(`settings: ${id}'s ${what} effect route "${String(effect.route)}" needs a path starting with /`);
  if (effect.method !== undefined && effect.method !== "POST" && effect.method !== "PUT") throw new Error(`settings: ${id}'s ${what} effect method "${String(effect.method)}": only POST or PUT is allowed`);
  if (effect.body === undefined) return;
  if (!effect.body || typeof effect.body !== "object" || Array.isArray(effect.body)) throw new Error(`settings: ${id}'s ${what} effect body needs a plain object`);
  for (const [k, v] of Object.entries(effect.body)) {
    if (!k.trim()) throw new Error(`settings: ${id}'s ${what} effect body has a blank key`);
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") throw new Error(`settings: ${id}'s ${what} effect body "${k}" must be plain data (string, number or boolean)`);
    if (typeof v === "string" && v === "") throw new Error(`settings: ${id}'s ${what} effect body "${k}" is blank`);
  }
}

/**
 * Where a choice's options come from at render time (item 142: Keyboard's keyboard.set picks a shared set from
 * keyboard.sets): another setting's live value, an array of elements. Each option's key is `element[key]`, its label
 * `element[label]`, and picking it writes the element as `{ [key]: element[key], [label]: element[label] }` (Keyboard's
 * `{ id, name }` set pick). Plain data; the source setting must be in the same form.
 */
export interface OptionsFrom {
  /** The source setting's id (e.g. "keyboard.sets", an array of set objects). */
  setting: string;
  /** The element field that keys the option (and its mark part) and the written pick: e.g. "id". */
  key: string;
  /** The element field that labels the option: e.g. "name". */
  label: string;
}

/** A value of a setting as it is kept. */
export interface SettingSpec<T> extends Common {
  kind: SettingKind;
  default: T;
  /** The shared rule both the form and the save check (shared/form-rules.ts, a shared/*-limits.ts table). */
  rule?: Rule;
  /**
   * The setting refuses the empty value (item 159): allowed only on a text with no `rule`, whose field limits
   * would otherwise draw an empty-box edge (Profiles' default profile can't be unset). Plain data, never true.
   */
  empty?: false;
  choices?: readonly T[];
  /**
   * A choice's options taken at render time from another setting's live value (item 142), instead of a declared
   * `choices` list: plain data naming the source setting and the element fields for the option's key and label. Only on
   * a choice; it and `choices` are never both given.
   */
  optionsFrom?: OptionsFrom;
  /**
   * The stored value read the way its owner reads it, or undefined when it doesn't hold one (the default
   * is then in force). Without it a value is read by its kind (shared/settings/in-force.ts `byKind`).
   * `doc` is the store's whole document, for a value its owner reads against its siblings.
   */
  parse?: (raw: unknown, doc: unknown) => T | undefined;
  /**
   * Only its owner can read it (its parser lives where the declarations can't import it: a pi-config
   * extension, a server module that touches files). The value in force is then resolved with the owner's
   * parse handed in (shared/settings/in-force.ts `Situation.parse`), never guessed by kind.
   */
  ownerParse?: true;
  /**
   * Its value in force is read against another value of its store, stored or not (a title fallback that is the
   * same model as the primary is none): says which and how. The owner's own `adjust` is then handed in
   * (shared/settings/in-force.ts `Situation.adjust`) and applied to what is stored or to the default alike.
   */
  dependsOn?: string;
  /**
   * What its owner acts on when the store is there but holds no usable value (an unreadable file, no switch in it):
   * a value that fails closed, never the default, which then holds only while there is no store at all.
   */
  failsClosed?: T;
  /** A number kept in smaller units than it is typed in: stored = typed × scale (MB typed, bytes kept). */
  scale?: number;
  store: StoreId;
  /** Where in the store: a dotted path ("features.messageLabels"), or "" for the whole document. */
  key: string;
  /**
   * Older paths of the same value its owner still reads when `key` holds nothing (a renamed key). One written
   * as an object is read only while `key` is absent (present but unusable isn't absent), and, with `while`,
   * only while another key holds a value (an older file's size kept with its default type, for that type alone).
   */
  oldKeys?: readonly (string | OldKey)[];
  /**
   * The ways its value in force can differ from what is stored (shared/settings/in-force.ts), each with
   * what causes it: an environment variable that overrides it, a wider value it inherits (a computer
   * that can't have it is `available`). The proof adds "acted on what is stored instead of what is in
   * force" for these.
   */
  resolves?: Readonly<Partial<Record<"overridden" | "inherited", string>>>;
  /**
   * Its override (`resolves.overridden`) is this host's environment: while its read point says `overridden`, its row is
   * read-only, shows the value in force, and says why in the read point's own words (`from`). Opt-in: an override that
   * is another place's choice (a profile's own model, this computer's over the project's) leaves the row editable.
   */
  pinnedWhenOverridden?: true;
  save: "staged" | "immediate" | "own-confirm";
  /** It asks first, in these words, before a change that undoes work (turning a project's queue off with branches in line). */
  confirm?: string;
  /**
   * The open confirm group's accessible name (item 131), plain data ("Confirm the restart", General's
   * "Confirm going back to {version}"): `{…}` placeholders filled from createAction's plain-data values as item 101's
   * `confirm` is; left out, the group is named `${button name}?`. Plain data, never a function.
   */
  confirmName?: string;
  /** The pure function that builds its question, when the words depend on what is asked about: see ConfirmBy. */
  confirmBy?: ConfirmBy;
  /** Its own buttons that are parts of this setting (item 52), e.g. Voice's calibration Apply/Revert; make each with createActionPart. */
  parts?: readonly ActionPartSpec[];
  followers: Followers;
  /**
   * Saved today, but set from outside Settings (a chat's menu): no control of today's screen holds it, so the
   * parity gate doesn't look for one (shared/settings/parity.test.ts). Where it is set, and the modules that write it.
   */
  setElsewhere?: { where: string; by: readonly string[] };
}

/** An older path of a setting's value its owner reads only while another key holds a value (see `oldKeys`). */
export interface OldKey {
  key: string;
  while?: { key: string; equals: unknown };
}
/** An old key's path. */
export const oldKeyPath = (k: string | OldKey): string => (typeof k === "string" ? k : k.key);

/**
 * Where a question's words come from when they depend on what is asked about (a key's clash, its warning): the pure
 * function the screen shows them by, `module` from the repo root and its export `name`. `confirm` then describes them,
 * and the proof checks the words asked equal that function's output, never a pattern.
 */
export interface ConfirmBy {
  module: string;
  name: string;
}

/** One checkbox a button's confirm asks beside its question: a boolean, off unless `default` is true. */
export interface ConfirmOption {
  /** Its mark's part after the action's id: `<action id>#<key>` (EXT-069: `extensions.remove#delete-data`). */
  key: string;
  label: string;
  default?: boolean;
}

/**
 * A typed-word gate inside a button's confirm (item 110, Outreach's Unlink Number): one text input labelled `label`,
 * the confirm button off until the box holds exactly `word` (case-sensitive, untrimmed); the typed text reaches the
 * action's run as `chosen[field]`. Plain data.
 */
export interface ConfirmGate {
  /** The input's label ("Type UNLINK to confirm"). */
  label: string;
  /** The exact word that turns the confirm button on: case-sensitive, no trimming. */
  word: string;
  /** The key the run receives the typed text under ("confirm"). A key with no spaces or #, not an option's key. */
  field: string;
}

/** A button: what it does is its effect on the places it names. */
export interface ActionSpec extends Common {
  /** The store it changes, if any (Remove an extension); none for one that only starts something. */
  store?: StoreId;
  /** It asks first, in these words. */
  confirm?: string;
  /**
   * The open confirm group's accessible name (item 131): plain data such as "Confirm the restart", with `{…}`
   * placeholders filled from createAction's plain-data values as item 101's `confirm` is; left out, the group is named
   * `${button name}?`. Plain data, never a function.
   */
  confirmName?: string;
  /** The pure function that builds its question (see ConfirmBy). */
  confirmBy?: ConfirmBy;
  /** Checkboxes the confirm shows beside its question, each a boolean; the run gets them by key. */
  confirmOptions?: readonly ConfirmOption[];
  /** A typed-word gate inside the confirm (item 110): a labelled text input gating the confirm button, its text to the run. */
  confirmGate?: ConfirmGate;
  /** Its own buttons that are parts of this action (item 52), e.g. Accounts' Cancel Sign-In; make each with createActionPart. */
  parts?: readonly ActionPartSpec[];
  effects: Followers;
}

/** A read-only fact the screen shows: where it comes from. */
export interface FactSpec extends Common {
  /** A store it reads, or "probe": something the server asks this computer (an engine, a program). */
  source: StoreId | "probe";
  /**
   * A probe fact's where (item 21: "This host"): what it asks runs on that place, printed as its where tag in the
   * section head; a probe fact is never synced. Refused on a fact with a store: its where is the store's own.
   */
  where?: Place;
}

declare const brand: unique symbol;
interface Branded<K extends DeclKind> {
  readonly [brand]: K;
}

/** A declared setting: made only by `setting()`, so nothing can stand in for a declaration. */
export type Setting<T = unknown> = Readonly<Omit<SettingSpec<T>, "followers"> & { followers: Followers; save: SettingSpec<T>["save"] }> & Branded<SettingKind>;
export type Action = Readonly<ActionSpec & { kind: "action"; save: "action" }> & Branded<"action">;
export type Fact = Readonly<FactSpec & { kind: "fact"; save: "read-only" }> & Branded<"fact">;
export type Decl = Setting<any> | Action | Fact;

const ID = /^[a-z][a-z0-9-]*\.[a-z0-9][a-z0-9.-]*$/;
function confirmByOk(id: string, confirm: string | undefined, by: ConfirmBy | undefined): void {
  if (by && (!confirm?.trim() || !/^[\w./-]+\.tsx?$/.test(by.module) || !/^\w+$/.test(by.name))) throw new Error(`settings: ${id}'s question is built by ${by.module}#${by.name}: say what it asks (confirm), and name a module and its export`);
}
function confirmNameOk(id: string, confirm: string | undefined, by: ConfirmBy | undefined, name: string | undefined): void {
  if (name === undefined) return;
  if (!confirm?.trim() && !by) throw new Error(`settings: ${id} names a confirm group but asks no question`);
  if (!name.trim()) throw new Error(`settings: ${id}'s confirm group name is blank`);
}
function confirmOptionsOk(id: string, confirm: string | undefined, by: ConfirmBy | undefined, options: readonly ConfirmOption[] | undefined): void {
  if (options === undefined) return;
  if (!confirm?.trim() && !by) throw new Error(`settings: ${id} has confirm options but no question to ask them beside`);
  const keys = new Set<string>();
  for (const o of options) {
    if (!o.key.trim() || /[\s#]/.test(o.key)) throw new Error(`settings: ${id}'s confirm option "${o.key}" needs a key with no spaces or #`);
    if (keys.has(o.key)) throw new Error(`settings: ${id} names confirm option "${o.key}" twice`);
    keys.add(o.key);
    if (!o.label.trim()) throw new Error(`settings: ${id}'s confirm option "${o.key}" has no label`);
  }
}
function confirmGateOk(id: string, confirm: string | undefined, by: ConfirmBy | undefined, gate: ConfirmGate | undefined, options: readonly ConfirmOption[] | undefined): void {
  if (gate === undefined) return;
  if (!confirm?.trim() && !by) throw new Error(`settings: ${id} has a confirm gate but no question to ask it with`);
  if (!gate.label.trim()) throw new Error(`settings: ${id}'s confirm gate has no label`);
  if (!gate.word.trim()) throw new Error(`settings: ${id}'s confirm gate has no word`);
  if (!/^[\w-]+$/.test(gate.field)) throw new Error(`settings: ${id}'s confirm gate field "${gate.field}" needs a key with no spaces or #`);
  if ((options ?? []).some((o) => o.key === gate.field)) throw new Error(`settings: ${id}'s confirm gate field "${gate.field}" is also a confirm option's key`);
}
function common(c: Common): void {
  if (!ID.test(c.id)) throw new Error(`settings: "${c.id}" isn't a declaration id (<screen>.<name>)`);
  if (!(SCREENS as readonly string[]).includes(c.id.slice(0, c.id.indexOf(".")))) throw new Error(`settings: "${c.id}" names no screen`);
  if (!c.label.trim()) throw new Error(`settings: ${c.id} has no label`);
  if (c.searchLabel !== undefined && !c.searchLabel.trim()) throw new Error(`settings: ${c.id} has a blank searchLabel`);
}
function followersOk(id: string, list: readonly Follower[] | undefined): void {
  // The type already wants one; this holds a cast or a spread of an empty list to it too.
  if (!Array.isArray(list) || list.length === 0) throw new Error(`settings: ${id} names no place that follows it`);
  for (const f of list) {
    if (!Array.isArray(f.by) || f.by.length === 0) throw new Error(`settings: ${id} names a place (${f.context}) with no module that acts on it (by)`);
    if (!(f.context in CONTEXTS)) throw new Error(`settings: ${id} names an unknown place "${f.context}"`);
    if (!(f.when in MOMENTS)) throw new Error(`settings: ${id} names an unknown moment "${f.when}"`);
  }
}

/**
 * "This browser's page" alone can't stand for a place that follows a value kept anywhere but the browser:
 * that would let a control no one reads declare itself followed. A value kept elsewhere names what in Sova
 * acts on it.
 */
function notOnlyPage(id: string, store: StoreId | undefined, list: readonly Follower[]): void {
  // A store kept for the pages alone says why (stores.ts `pagesOnly`): its pages are what acts on it.
  if (store === undefined || (STORE_SHAPES[store] as StoreShape).place === "browser" || (STORE_SHAPES[store] as StoreShape).pagesOnly?.trim()) return;
  if (list.every((f) => f.context === "page")) throw new Error(`settings: ${id} is kept in ${store} and names only this browser's page as following it`);
}

/** Declare a setting: a value the person sets, kept in a store, followed by at least one place. */
export function setting<T>(spec: SettingSpec<T>): Setting<T> {
  common(spec);
  followersOk(spec.id, spec.followers);
  if (!(spec.store in STORE_SHAPES)) throw new Error(`settings: ${spec.id} names an unknown store "${spec.store}"`);
  notOnlyPage(spec.id, spec.store, spec.followers);
  // "" (the whole store) only for a store of one value: anywhere else it would claim every key of the store.
  if ((spec.key === "") !== !!(STORE_SHAPES[spec.store] as StoreShape).single) throw new Error(`settings: ${spec.id}'s key "${spec.key}" doesn't fit ${spec.store}, a store of ${(STORE_SHAPES[spec.store] as StoreShape).single ? "one value" : "keys"}`);
  // A project's own file changes by a commit its screen confirms (§app.merge-queue/settings-save), never by Save Changes.
  const projectFile = (STORE_SHAPES[spec.store] as StoreShape).place === "project-file";
  if (projectFile !== (spec.save === "own-confirm")) throw new Error(`settings: ${spec.id} ${projectFile ? "is in a project's file and must save by its own confirm" : "saves by its own confirm but isn't in a project's file"}`);
  if (spec.setElsewhere && (!spec.setElsewhere.where.trim() || !spec.setElsewhere.by.length)) throw new Error(`settings: ${spec.id} is set elsewhere: say where, and the modules that write it`);
  if (spec.pinnedWhenOverridden && !spec.resolves?.overridden?.trim()) throw new Error(`settings: ${spec.id} is pinned while overridden: say what overrides it (resolves.overridden)`);
  if (spec.empty !== undefined) {
    if ((spec.empty as unknown) !== false) throw new Error(`settings: ${spec.id}'s empty is ${String(spec.empty)}: only empty: false is allowed`);
    if (spec.kind !== "text" || spec.rule !== undefined) throw new Error(`settings: ${spec.id}'s empty: false: only a text with no rule may refuse the empty value`);
  }
  if (spec.kind === "choice" && !spec.choices?.length && !spec.optionsFrom) throw new Error(`settings: ${spec.id} is a choice with no choices`);
  if (spec.optionsFrom !== undefined) {
    if (spec.kind !== "choice") throw new Error(`settings: ${spec.id}'s optionsFrom is for a choice only`);
    if (spec.choices !== undefined) throw new Error(`settings: ${spec.id} declares both choices and optionsFrom: name one source`);
    const of = spec.optionsFrom;
    if (typeof of.setting !== "string" || !ID.test(of.setting)) throw new Error(`settings: ${spec.id}'s optionsFrom names no setting ("${String(of.setting)}")`);
    if (of.setting === spec.id) throw new Error(`settings: ${spec.id}'s optionsFrom names itself: give another setting`);
    for (const k of ["key", "label"] as const) if (typeof of[k] !== "string" || !of[k].trim()) throw new Error(`settings: ${spec.id}'s optionsFrom has no ${k} field`);
  }
  confirmByOk(spec.id, spec.confirm, spec.confirmBy);
  confirmNameOk(spec.id, spec.confirm, spec.confirmBy, spec.confirmName);
  partsOk(spec.id, spec.parts);
  // Item 156: an edit part stages a draft change of a composite setting's value; a plain setting's parts are actions' runs.
  if (spec.parts?.some((p) => p.edit !== undefined || p.editVariants !== undefined) && spec.kind !== "composite") throw new Error(`settings: ${spec.id} has an edit part but is a ${spec.kind}: edit parts belong to a composite setting`);
  return Object.freeze({ ...spec }) as unknown as Setting<T>;
}

/** Declare a button: what it changes and where that shows. */
export function action(spec: ActionSpec): Action {
  common(spec);
  followersOk(spec.id, spec.effects);
  if (spec.store !== undefined && !(spec.store in STORE_SHAPES)) throw new Error(`settings: ${spec.id} names an unknown store "${spec.store}"`);
  notOnlyPage(spec.id, spec.store, spec.effects);
  confirmByOk(spec.id, spec.confirm, spec.confirmBy);
  confirmOptionsOk(spec.id, spec.confirm, spec.confirmBy, spec.confirmOptions);
  confirmGateOk(spec.id, spec.confirm, spec.confirmBy, spec.confirmGate, spec.confirmOptions);
  confirmNameOk(spec.id, spec.confirm, spec.confirmBy, spec.confirmName);
  partsOk(spec.id, spec.parts);
  if (spec.parts?.some((p) => p.edit !== undefined)) throw new Error(`settings: ${spec.id} is an action: edit parts belong to a composite setting`);
  return Object.freeze({ ...spec, kind: "action", save: "action" }) as unknown as Action;
}

/** Declare a read-only fact the screen shows. */
export function fact(spec: FactSpec): Fact {
  common(spec);
  if (spec.where !== undefined) {
    if (spec.source !== "probe") throw new Error(`settings: ${spec.id}'s where is for a probe fact only`);
    if (!(spec.where in PLACES)) throw new Error(`settings: ${spec.id}'s where "${String(spec.where)}" isn't a place`);
  }
  return Object.freeze({ ...spec, kind: "fact", save: "read-only" }) as unknown as Fact;
}

/**
 * One screen's declarations, keyed by id. The key must be the declaration's own id and start with the
 * screen's, so a declaration can't be filed under another's name or another screen.
 */
export function screen<const S extends Screen, const D extends Record<string, Decl>>(name: S, decls: D & { [K in keyof D]: K extends `${S}.${string}` ? D[K] : never }): D {
  for (const [key, d] of Object.entries(decls)) {
    if (d.id !== key) throw new Error(`settings: ${key} is filed under another id (${d.id})`);
    if (!key.startsWith(`${name}.`)) throw new Error(`settings: ${key} is filed under the ${name} screen`);
  }
  return decls;
}

export const isSetting = (d: Decl): d is Setting<any> => d.kind !== "action" && d.kind !== "fact";
export const isAction = (d: Decl): d is Action => d.kind === "action";
export const isFact = (d: Decl): d is Fact => d.kind === "fact";

/** The places a declaration names: a setting's followers, an action's effects, none for a fact. */
export const placesOf = (d: Decl): readonly Follower[] => (isSetting(d) ? d.followers : isAction(d) ? d.effects : []);
