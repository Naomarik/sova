import type { IconName } from "../components/ui";
import {
  CAPABILITY_LABEL,
  CAPABILITY_TOOLS,
  DEFAULT_LIMITS,
  DEFAULT_PROFILE_ID,
  GRANTABLE,
  limitsLine,
  REMOVABLE,
  toolRemoved,
  keyOf,
  nextBoard,
  type Grantable,
  type JoinedProfile,
  type ListedProfile,
  type Profile,
  type ProfilesListing,
  type Removable,
  type WorkersSwitch,
} from "../../shared/profiles";
import type { ChatProfileInfo } from "../../shared/protocol";
import { compactModel, modelLabel } from "./format";
import { builtinGroup, isEditedBuiltin } from "./profile-switch";
import { majorGlyph, minorGlyph, type ModeGlyph } from "./mode-glyphs";

/** The Icon a profile's icon names (an unknown one reads as the wrench). */
export function profileIconName(icon: string | undefined): IconName {
  const known: IconName[] = ["grid", "eye", "network", "branch", "wrench", "shield", "search", "terminal", "bulb", "building"];
  return (known as string[]).includes(icon ?? "") ? (icon as IconName) : "wrench";
}

/** Whether a listed profile is Default, the picker's My settings (no profile). */
export const isMySettings = (p: Pick<ListedProfile, "source" | "id">) => p.source === "sova" && p.id === DEFAULT_PROFILE_ID;

/**
 * The picker's groups (§chat.profiles/picker), in its order: My settings (always, never hidden),
 * Yours, This project, then the profiles Sova ships, each without the hidden ones.
 */
export function pickerProfiles(l: ProfilesListing | undefined): { mine: ListedProfile | null; yours: ListedProfile[]; project: ListedProfile[]; projectName: string | null; builtins: ListedProfile[] } {
  if (!l) return { mine: null, yours: [], project: [], projectName: null, builtins: [] };
  const shown = (p: ListedProfile) => !l.hidden.includes(p.key);
  return {
    mine: l.builtins.find(isMySettings) ?? null,
    yours: l.yours.filter(shown),
    project: l.project.profiles.filter(shown),
    projectName: l.project.state === "ok" ? (l.project.name ?? null) : null,
    builtins: l.builtins.filter((p) => !isMySettings(p) && shown(p)),
  };
}

/** The grid's sections in the picker's order, each with its label (none for My settings), empty ones left out. */
export function pickerSections(g: ReturnType<typeof pickerProfiles>): { id: "mine" | "yours" | "project" | "builtins"; label: string | null; cards: ListedProfile[] }[] {
  const all = [
    { id: "mine" as const, label: null, cards: g.mine ? [g.mine] : [] },
    { id: "yours" as const, label: "Yours", cards: g.yours },
    { id: "project" as const, label: `This project (${g.projectName ?? "this folder"})`, cards: g.project },
    { id: "builtins" as const, label: "Built in", cards: g.builtins },
  ];
  return all.filter((s) => s.cards.length > 0);
}

/** The settings My settings stands for: the session's own, now or as remembered (§chat.profiles/picker). */
export interface MySettingsState {
  mode?: string | null;
  minorModes?: readonly string[] | null;
  model?: string | null;
  thinking?: string | null;
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** My settings' caption: "Delegate · Align, Spec · Opus 5.5 · high", each part only when known; "Your own settings" when none is. */
export function mySettingsCaption(s: MySettingsState | null | undefined): string {
  const parts: string[] = [];
  if (s?.mode) parts.push(capital(s.mode));
  if (s?.minorModes?.length) parts.push(s.minorModes.map(capital).join(", "));
  if (s?.model) parts.push(modelLabel(s.model) ?? s.model);
  if (s?.thinking) parts.push(s.thinking);
  return parts.length ? parts.join(" · ") : "Your own settings";
}

/** Every profile the listing has, in the pickers' order, hidden ones included. */
export const allProfiles = (l: ProfilesListing | undefined): ListedProfile[] => (l ? [...l.builtins, ...l.project.profiles, ...l.yours] : []);

/** What a pick sends for a listed profile. */
export const pickRef = (p: Pick<ListedProfile, "source" | "id">) => ({ source: p.source, id: p.id });

/** "reads and messages sessions · no edit files · One at a time · delegate · align, spec": a profile's summary line (Settings → Profiles). */
export function profileSummary(p: Pick<Profile, "remove" | "grant" | "singleton" | "mode" | "minorModes">): string {
  const parts: string[] = [];
  const g = new Set(p.grant);
  if (g.has("sessions.message")) parts.push(g.has("sessions.all") ? "sees and messages all sessions" : "reads and messages sessions");
  else if (g.has("sessions.read")) parts.push(g.has("sessions.all") ? "reads all sessions" : "reads sessions");
  const off = p.remove.filter((r) => r !== "workers" || !p.remove.some(takesWorkersAway));
  if (off.length) parts.push(`no ${off.map((r) => CAPABILITY_LABEL[r].toLowerCase()).join(", ")}`);
  if (p.singleton) parts.push("One at a time");
  parts.push(...modeParts(p));
  return parts.length ? parts.join(" · ") : "Nothing changed";
}

/** A profile's mode and minor modes as line parts, each only when it sets it: "delegate", "align, spec, vis" or "no minor modes". */
function modeParts(p: Pick<Profile, "mode" | "minorModes">): string[] {
  return [...(p.mode ? [p.mode] : []), ...(p.minorModes ? [p.minorModes.length ? p.minorModes.join(", ") : "no minor modes"] : [])];
}

/** A removal that takes Workers & teams with it (shared/profiles normalizeCaps): any tool, but not MCP Servers. */
const takesWorkersAway = (cap: Removable): boolean => cap !== "workers" && cap !== "mcp";

/** The Custom… board after the person flipped `cap`'s switch: nextBoard's rule for Workers & teams, as the server writes
    it. `profile`: what the chat was on before its first edit. Switching Read other sessions off takes the powers that need it. */
export function flippedBoard(
  was: { remove: readonly string[]; grant: readonly string[]; workers?: WorkersSwitch },
  cap: Removable | Grantable,
  on: boolean,
  profile: Parameters<typeof nextBoard>[2],
): ReturnType<typeof nextBoard> {
  const isGrant = (GRANTABLE as readonly string[]).includes(cap);
  const flip = (list: readonly string[], add: boolean) => (add ? [...list, cap] : list.filter((x) => x !== cap));
  const remove = isGrant ? was.remove : flip(was.remove, !on);
  const grant = !isGrant ? was.grant : flip(was.grant, on).filter((g) => on || cap !== "sessions.read" || (g !== "sessions.message" && g !== "sessions.all"));
  return nextBoard(was, { remove, grant }, profile);
}

/** One row of "What changes vs My settings". */
export interface ChangeRow {
  sign: "+" | "−";
  cap: Removable | Grantable;
  label: string;
  detail: string;
}

/** The rows a profile changes, grants first (§chat.profiles/picker). `present`: the tools My settings has here. */
export function changeRows(p: Pick<Profile, "remove" | "grant" | "limits">, present: readonly string[]): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const g of GRANTABLE)
    if (p.grant.includes(g))
      rows.push({
        sign: "+",
        cap: g,
        label: CAPABILITY_LABEL[g],
        detail:
          g === "sessions.read"
            ? "Marked untrusted when read"
            : g === "sessions.message"
              ? `${limitsLine(p.limits)}. Its messages arrive tagged with this session's title.`
              : "Every session Sova lists on this host",
      });
  for (const r of REMOVABLE)
    if (p.remove.includes(r)) {
      const names = present.filter((t) => toolRemoved(t, [r]));
      const shown = names.length ? names : CAPABILITY_TOOLS[r].map((t) => t.replace("*", "…"));
      rows.push({ sign: "−", cap: r, label: CAPABILITY_LABEL[r], detail: shown.length > 3 ? `${shown.slice(0, 2).join(", ")}, ${shown.length - 2} more` : shown.join(", ") });
    }
  return rows;
}

/** The tools My settings (no profile) would have in this runtime: what is active, less the grants, plus what the removals took. */
export function defaultTools(info: Pick<ChatProfileInfo, "tools" | "granted" | "removed">): string[] {
  return [...info.tools.filter((t) => !info.granted.includes(t)), ...info.removed].sort();
}

/** The guardrail note, or null when nothing is removed (§chat.profiles/picker). */
export function guardrailNote(remove: readonly string[]): string | null {
  if (!remove.length) return null;
  return remove.includes("shell")
    ? "The shell is off, so these removals hold."
    : "The shell is on, so removals are guardrails, not a boundary. Bash can still change files and call Sova's API.";
}

/** The grid shows a Find a profile field past this many cards (Custom… included). */
export const CARD_FILTER_AFTER = 9;

/** How many cards the grid draws: My settings, every shown profile, plus Custom…. */
export const cardCount = (g: ReturnType<typeof pickerProfiles>): number => (g.mine ? 1 : 0) + g.yours.length + g.project.length + g.builtins.length + 1;

/** Whether a profile matches the Find a profile field (by name, ignoring case; an empty query matches all). */
export const cardMatches = (p: Pick<Profile, "label">, query: string): boolean => !query.trim() || p.label.toLowerCase().includes(query.trim().toLowerCase());

/**
 * A card's one caption line: what it sets of "{model} · {effort} · helpers: {footprint} · {mode} ·
 * {minor modes}", or its description when it sets none. `subagents`: this device's subagent profiles
 * (the listing's), for the footprint; "off" reads "off", and an id this device lacks reads as the id.
 */
export function profileCaption(p: Pick<Profile, "model" | "thinking" | "subagents" | "mode" | "minorModes" | "description">, subagents: readonly { id: string; footprint: string }[] = []): string {
  const parts: string[] = [];
  if (p.model) parts.push(modelLabel(p.model) ?? p.model);
  if (p.thinking) parts.push(p.thinking);
  if (p.subagents) parts.push(`helpers: ${p.subagents === "off" ? "off" : (subagents.find((s) => s.id === p.subagents)?.footprint || p.subagents)}`);
  parts.push(...modeParts(p));
  return parts.length ? parts.join(" · ") : p.description;
}

/** One drawn part of a card's settings caption, each with its complete words for its `title`. */
export type CaptionPart =
  /** The effort ring and the model's short name, each only when the profile sets it. */
  | { kind: "model"; name: string | null; level: string | null; title: string }
  /** The helpers (subagents) icon and the helper profile's distinct primary models, or "off". */
  | { kind: "subagents"; text: string; title: string }
  /** A mode's icon, or a project mode's letter. */
  | { kind: "mode"; glyph: ModeGlyph; title: string }
  /** Words where the profile sets something no glyph draws (minor modes set to none). */
  | { kind: "words"; text: string; title: string };

/**
 * A card's caption as drawn (§chat.profiles/picker): `words` for a caption that isn't settings (a
 * description, a disabled reason in the warn tone), or `glyphs`, the parts for what the profile
 * sets, with `label` the whole caption in words (profileCaption / mySettingsCaption) for its
 * accessible name and hover text.
 */
export type CardCaption = { kind: "words"; text: string; tone?: "warn" } | { kind: "glyphs"; label: string; parts: CaptionPart[] };

const modelPart = (model: string | null | undefined, level: string | null | undefined): CaptionPart[] =>
  model || level
    ? [{ kind: "model", name: model ? (compactModel(model) ?? model) : null, level: level ?? null, title: [model ? (modelLabel(model) ?? model) : null, level ? `effort ${level}` : null].filter(Boolean).join(" · ") }]
    : [];

const modePartsOf = (mode: string | null | undefined, minors: readonly string[] | null | undefined): CaptionPart[] => [
  ...(mode ? [{ kind: "mode" as const, glyph: majorGlyph(mode), title: `mode: ${mode}` }] : []),
  ...(minors ?? []).map((m) => ({ kind: "mode" as const, glyph: minorGlyph(m), title: `minor mode: ${m}` })),
];

/**
 * A profile card's caption parts: the model and effort, the subagents count, then the mode icons,
 * each only when the profile sets it; its description when it sets none; `why` (it can't be used
 * here) in the warn tone over either.
 */
export function profileCaptionParts(
  p: Pick<Profile, "model" | "thinking" | "subagents" | "mode" | "minorModes" | "description">,
  subagents: readonly { id: string; footprint: string; models?: number }[] = [],
  why: string | null = null,
): CardCaption {
  if (why) return { kind: "words", text: why, tone: "warn" };
  const parts: CaptionPart[] = [...modelPart(p.model, p.thinking)];
  if (p.subagents) {
    const s = subagents.find((x) => x.id === p.subagents);
    const footprint = p.subagents === "off" ? "off" : (s?.footprint || p.subagents);
    const text = p.subagents === "off" ? "off" : s?.models !== undefined ? String(s.models) : p.subagents;
    parts.push({ kind: "subagents", text, title: `helpers: ${footprint}` });
  }
  parts.push(...modePartsOf(p.mode, p.minorModes));
  if (p.minorModes && !p.minorModes.length) parts.push({ kind: "words", text: "no minor modes", title: "no minor modes" });
  if (!parts.length) return { kind: "words", text: p.description };
  return { kind: "glyphs", label: profileCaption(p, subagents), parts };
}

/** My settings' caption parts, in its own order: the mode icons first, then the model and effort. */
export function mySettingsCaptionParts(s: MySettingsState | null | undefined): CardCaption {
  const parts = [...modePartsOf(s?.mode, s?.minorModes), ...modelPart(s?.model, s?.thinking)];
  const label = mySettingsCaption(s);
  return parts.length ? { kind: "glyphs", label, parts } : { kind: "words", text: label };
}

/** What a profile sets for a chat, or a chat is on: any mode, also one no profile holds. */
interface ProfileSettings {
  model?: string;
  thinking?: string;
  subagents?: string;
  mode?: string;
  minorModes?: readonly string[];
}

/**
 * The picked profile's settings in full words (§chat.profiles/picker), the first line of its
 * details: "Model: Opus 5.5 · Effort: high · Helpers: Claude subs (Opus 5.5, glm-5.3) · Main mode:
 * delegate · Add-on modes: align, spec", what it leaves unset left out; null when it sets none.
 */
export function profileSettingsLine(
  p: ProfileSettings,
  subagents: readonly { id: string; name: string; footprint: string }[] = [],
): string | null {
  const parts: string[] = [];
  if (p.model) parts.push(`Model: ${modelLabel(p.model) ?? p.model}`);
  if (p.thinking) parts.push(`Effort: ${p.thinking}`);
  if (p.subagents) {
    const s = subagents.find((x) => x.id === p.subagents);
    parts.push(`Helpers: ${p.subagents === "off" ? "off" : s ? `${s.name} (${s.footprint.split(" · ").join(", ")})` : p.subagents}`);
  }
  if (p.mode) parts.push(`Main mode: ${p.mode}`);
  if (p.minorModes) parts.push(`Add-on modes: ${p.minorModes.length ? p.minorModes.join(", ") : "none"}`);
  return parts.length ? parts.join(" · ") : null;
}

/** What the chat runs on now, as its own messages say. */
export interface ChatDetailsLive {
  model?: string | null;
  thinking?: string | null;
  /** The id of the helpers in effect; absent from an older server. */
  helpers?: string | null;
  mode?: string | null;
  /** Every one on, memory and project modes too. */
  minorModes?: readonly string[] | null;
}

/**
 * The details line of a chat's profile: the parts the profile sets (profileSettingsLine), each as the chat is really on,
 * changed by hand or not. A Custom edit moves tools only, so its line is that of the profile it was made from (`base`);
 * one made with no profile picked has none, as before it. What isn't known is left out, never filled from the profile.
 */
export function chatDetailsLine(
  p: ProfileSettings & { custom?: boolean },
  base: ProfileSettings | null | undefined,
  live: ChatDetailsLive,
  subagents: readonly { id: string; name: string; footprint: string }[] = [],
): string | null {
  const sets = p.custom ? base : p;
  if (!sets) return null;
  return profileSettingsLine(
    {
      ...(sets.model && live.model ? { model: live.model } : {}),
      ...(sets.thinking && live.thinking ? { thinking: live.thinking } : {}),
      ...(sets.subagents && live.helpers ? { subagents: live.helpers } : {}),
      ...(sets.mode && live.mode ? { mode: live.mode } : {}),
      ...(sets.minorModes && live.minorModes ? { minorModes: live.minorModes } : {}),
    },
    subagents,
  );
}

/** Why a card can't be picked on this host now (the listing's sentence), or null. */
export const cardUnusable = (l: ProfilesListing | undefined, p: Pick<ListedProfile, "key">): string | null => l?.unusable?.[p.key] ?? null;

// ── The joined list on the new chat's cards (§chat.profiles/picker, §chat.profiles/joined) ─────────

/** A card: the session half the picker always drew, with the joined row it stands for. A library
    profile no session profile links to gets a capability-neutral stand-in that sets only its helpers. */
export type JoinedCard = ListedProfile & { joined?: JoinedProfile };

/** The Custom… board's head once a switch moved: "{profile}, edited". */
export const editedLabel = (name: string): string => `${name}, edited`;

/**
 * The picker's groups from the joined list: Yours (pairs, library-only profiles and unlinked
 * session profiles), This project, then Built in (an edited built-in one in its place there); hidden rows left out. No card stands for no
 * profile: an older server's Off row is never drawn. Without a joined list (an older server) the
 * old groups, less their no-profile card.
 */
export function joinedPickerProfiles(l: ProfilesListing | undefined): ReturnType<typeof pickerProfiles> {
  const old = pickerProfiles(l);
  if (!l?.joined) return { ...old, mine: null };
  const card = (r: JoinedProfile): JoinedCard | null => {
    if (r.kind === "off") return null;
    if (r.session) return { ...r.session, label: r.name, joined: r };
    return {
      id: r.id,
      key: r.key,
      source: "user",
      label: r.name,
      icon: "wrench",
      description: r.footprint,
      remove: [],
      grant: [],
      singleton: false,
      limits: DEFAULT_LIMITS,
      ...(r.libraryId ? { subagents: r.libraryId } : {}),
      overseerMayStart: false,
      joined: r,
    };
  };
  const shown = l.joined.filter((r) => r.kind !== "off" && !r.hidden);
  const cards = (rows: readonly JoinedProfile[]) => rows.map(card).filter((c): c is JoinedCard => c !== null);
  // An edited built-in one is listed in its built-in one's place, under Built in (§chat.subagent-profiles/edited-builtin).
  return {
    mine: null,
    yours: cards(shown.filter((r) => r.group === "yours" && !isEditedBuiltin(r))),
    project: cards(shown.filter((r) => r.group === "project")),
    projectName: old.projectName,
    builtins: cards(builtinGroup(shown)),
  };
}

/** Every card of the picker's groups, in their order. */
export const pickerCards = (g: ReturnType<typeof pickerProfiles>): JoinedCard[] => [...(g.mine ? [g.mine] : []), ...g.yours, ...g.project, ...g.builtins];

/**
 * The card of the profile in effect for a chat (its check, §chat.profiles/picker): the session's own
 * pick when it has one (a board edit is no card), else the joined profile its `chat_profile` names
 * (by key, else by the helpers in effect, `libraryId`) — a library profile picked with its helpers
 * only, or the default the chat follows. Null when
 * neither names a card here (an older server's Off, a hidden or deleted profile).
 */
export function inEffectCard(
  g: ReturnType<typeof pickerProfiles>,
  picked: { id: string; source?: ListedProfile["source"]; builtin?: boolean; project?: string; custom?: boolean } | null | undefined,
  chat: { id: string; key?: string; libraryId?: string } | null | undefined,
): JoinedCard | null {
  const all = pickerCards(g);
  if (picked) {
    if (picked.custom) return null;
    const k = keyOf(picked);
    // A built-in one it picked that you have changed since: your version's card, in its place.
    return all.find((p) => p.key === k || p.joined?.key === k) ?? all.find((p) => p.joined?.replaces === k) ?? null;
  }
  if (!chat || chat.id === "off" || chat.key === "sova:default") return null;
  const byKey = chat.key ? all.find((p) => p.key === chat.key || p.joined?.key === chat.key || p.joined?.replaces === chat.key) : undefined;
  if (byKey) return byKey;
  // Helpers alone (no session half): the card whose helpers they are, a library-only one first.
  const lib = chat.libraryId;
  const byLib = lib ? (all.find((p) => p.joined?.kind === "library" && p.joined.libraryId === lib) ?? all.find((p) => p.joined?.libraryId === lib)) : undefined;
  return byLib ?? all.find((p) => p.joined?.id === chat.id) ?? null;
}

/**
 * The card the Custom… board started from: before an edit the card in effect; after one, the card of the profile the
 * server says it was made from (`base`; null: the one the chat's helpers name), else null where it has no card here
 * any more. Only an edit an older server made (`base` undefined) is found by its name.
 */
export function boardOrigin(
  g: ReturnType<typeof pickerProfiles>,
  current: ({ label: string } & NonNullable<Parameters<typeof inEffectCard>[1]>) | null | undefined,
  base: Parameters<typeof inEffectCard>[1] | null,
  chat: Parameters<typeof inEffectCard>[2],
): JoinedCard | null {
  if (!current?.custom) return inEffectCard(g, current, chat);
  if (base === undefined) return pickerCards(g).find((p) => current.label === editedLabel(p.label)) ?? null;
  return inEffectCard(g, base, chat);
}

/** Whether this computer has a default profile: none with no profile at all (no account connected and
    none of yours chosen), which the listing sends as the old Off's key with no name. */
export const hasDefaultProfile = (l: DefaultListing | undefined): boolean => {
  const d = l?.defaultProfile;
  return !!d && d.id !== "off" && d.key !== "sova:default" && d.name.trim() !== "";
};

/** What the default decision reads of a listing: the default and the joined rows. */
export type DefaultListing = Pick<ProfilesListing, "defaultProfile" | "joined">;

/**
 * Whether a profile is this computer's default (§chat.profiles/default), the ONE rule the picker's
 * Default chip and the session row's profile both use: by the joined row it stands for when it has
 * one (the default names a joined row's key, which need not be its session half's), else by its own key.
 */
export const isDefaultProfile = (l: DefaultListing | undefined, ownKey: string, row: Pick<JoinedProfile, "key"> | null | undefined): boolean => {
  const d = l?.defaultProfile;
  if (!d) return false;
  return row ? row.key === d.key : ownKey === d.key;
};

/**
 * Whether a new chat is on this computer's default, picked and not edited: matched as the ticked card is (inEffectCard),
 * over every row, so a default hidden from the picker still counts. Not known yet: no.
 */
export function onDefaultProfile(l: DefaultListing | undefined, picked: Parameters<typeof inEffectCard>[1], chat: Parameters<typeof inEffectCard>[2]): boolean {
  if (picked?.custom) return false;
  const key = picked ? keyOf(picked) : chat?.key;
  if (!key) return false;
  const rows = l?.joined ?? [];
  const lib = picked ? undefined : chat?.libraryId;
  const row = rows.find((r) => r.key === key || r.session?.key === key) ?? rows.find((r) => r.replaces === key) ?? (lib ? rows.find((r) => r.libraryId === lib) : undefined);
  // No pick of its own, so on helpers alone: the default whole only where the default sets nothing else.
  if (!picked && row?.session) return false;
  return isDefaultProfile(l, key, row);
}

/** Whether a card is this computer's default (§chat.profiles/default): its Default chip. */
export const isDefaultCard = (l: DefaultListing | undefined, p: Pick<ListedProfile, "key">): boolean => isDefaultProfile(l, p.key, (p as JoinedCard).joined);

/**
 * The joined row a chat's recorded profile stands for, over the rows the picker draws (no hidden or
 * Off row), matched as the picker matches a pick to its card (inEffectCard): the row of that key or
 * whose session half has it. Then, where the picker has no card at all (a built-in profile a row of
 * yours now takes the place of), that row. None for a custom pick (a board edit), or a profile the
 * listing doesn't have.
 */
export function joinedRowOf(l: DefaultListing | undefined, p: { id: string; source?: ListedProfile["source"]; project?: string; custom?: boolean }): JoinedProfile | undefined {
  if (p.custom || !l?.joined) return undefined;
  const k = keyOf(p);
  const shown = l.joined.filter((r) => r.kind !== "off" && !r.hidden);
  return shown.find((r) => r.key === k || r.session?.key === k) ?? shown.find((r) => r.replaces === k);
}

/**
 * Whether a session row names the profile its chat started on (§app.session-list/content-rules): only
 * when it isn't this computer's default, decided as the picker decides its Default chip. Never while
 * the default is unknown (`l` undefined: not read yet, or the read failed), never for no profile (or
 * the old Default's); with no default at all, every profile shows. A custom pick (a board edit) is never
 * the default; a profile with no `source` otherwise reads as the picker keys it (keyOf).
 */
export function rowProfileShown(l: DefaultListing | undefined, p: { id: string; source?: ListedProfile["source"]; project?: string; custom?: boolean } | null | undefined): boolean {
  if (!p || !l) return false;
  if (!p.custom && p.source === "sova" && p.id === DEFAULT_PROFILE_ID) return false;
  if (!hasDefaultProfile(l)) return true;
  if (p.custom) return true;
  return !isDefaultProfile(l, keyOf(p), joinedRowOf(l, p));
}

/** Whether a card stands for a library profile no session profile links to: picked with its helpers only. */
export const isLibraryCard = (p: Pick<ListedProfile, "key">): boolean => (p as JoinedCard).joined?.kind === "library";
