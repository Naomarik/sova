import { createSignal } from "solid-js";
import type { DecisionKeyInfo, DecisionSaveResult, DecisionSettings, DecisionSettingsInfo } from "../../../shared/protocol";
import { RECONCILE_DEFAULT } from "../../../shared/decisions";
import { sameChoice } from "../delegate-form";
import { noWarnings, placeWarnings, type PlacedWarnings } from "../decision-form";
import { DECISIONS } from "../../../shared/settings/decisions";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(DECISIONS);

/** The staged settings of Decisions: every switch and pick, and the Folders list. The Jev key is its own immediate form. */
type Ids = Exclude<SettingIdsOf<"decisions">, "decisions.jev-key">;

/** Settings → Decisions' one staged read and write: the decisions file, through its owner's route. */
const URL = "/api/settings/decisions";

/**
 * The last save's notes placed by section (decision-form.ts `placeWarnings`): the fallback's under its row
 * (DEC-030), the features' under the switches (DEC-037), and the rest — notes that name no section — are the form's
 * own save notes, which the page shows as "Saved, with notes." (DEC-006).
 */
const [warnings, setWarnings] = createSignal<PlacedWarnings>(noWarnings());
export { warnings as decisionWarnings };
export function clearDecisionWarnings(): void {
  setWarnings(noWarnings());
}

/** What the read carries besides the values: the retired `features.tags` switch, kept in the file as it was. */
interface DecisionsRead extends FormRead<Ids> {
  readonly tags: boolean;
}

const valuesOf = (s: DecisionSettings): Values<Ids> => ({
  "decisions.jev": s.jev.enabled,
  "decisions.fallback": s.fallback,
  "decisions.attention": s.features.attention,
  "decisions.reconcile": s.features.reconcile ?? RECONCILE_DEFAULT,
  "decisions.message-labels": s.features.messageLabels === true,
  "decisions.never-send-tui": s.neverSendTui,
  "decisions.exclusions": s.exclusions,
});

const readOf = (s: DecisionSettings): DecisionsRead => ({ values: valuesOf(s), tags: s.features.tags === true });

/** The staged read's values plus the server info it came beside (the screen's live wiring takes both from one GET). */
export type DecisionsFormRead = DecisionsRead & { readonly info?: DecisionSettingsInfo };

async function read(t: Transport): Promise<DecisionsFormRead> {
  const info = await readRoute<DecisionSettingsInfo>(t, URL);
  return { ...readOf(info.settings), info };
}

/**
 * One staged form over the decisions file (DEC-002). The whole file is written, as its strict parser needs it; the retired
 * `features.tags` value rides along unchanged (DEC-038) and `features.reconcile` is always named (its default is on).
 * The server's notes are the form's save notes (DEC-006, DEC-037).
 */
/** A write's answer: on success it carries the server's info beside the read values (the live wiring takes both). */
export type DecisionsFormWrite = WriteAnswer<Ids> & { readonly info?: DecisionSettingsInfo };

async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<DecisionsFormWrite> {
  const tags = (fresh as DecisionsRead).tags === true;
  const body: DecisionSettings = {
    version: 1,
    jev: { enabled: next["decisions.jev"] },
    fallback: next["decisions.fallback"],
    features: {
      attention: next["decisions.attention"],
      tags,
      reconcile: next["decisions.reconcile"],
      ...(next["decisions.message-labels"] === true ? { messageLabels: true } : {}),
    },
    exclusions: next["decisions.exclusions"],
    neverSendTui: next["decisions.never-send-tui"],
  };
  const a = await route<DecisionSaveResult>(t, URL, { method: "PUT", body });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  const placed = placeWarnings(warnings(), a.body.warnings ?? [], !sameChoice((fresh as DecisionsRead).values["decisions.fallback"] as never, next["decisions.fallback"] as never));
  setWarnings(placed);
  return { ok: true, read: readOf(a.body.settings), notes: placed.other, info: a.body };
}

/**
 * A whole fallback: None is complete at once; A model needs both its model and its effort (today's sentences).
 * Checked once every field passes its own rule; Save waits while one holds (DEC-025).
 */
function check(next: Values<Ids>): string | null {
  const fallback = next["decisions.fallback"];
  if (fallback && !fallback.model) return "Choose a fallback model.";
  if (fallback && !fallback.effort) return "Choose an effort for the fallback model.";
  return null;
}

/** Decisions' one staged form, typed by its settings (the screen makes it from this). */
export const DECISIONS_FORM: FormSpec<Ids> & { readonly screen: "decisions" } = {
  screen: "decisions",
  label: "Decisions",
  save: "staged",
  settings: [
    "decisions.jev",
    "decisions.fallback",
    "decisions.attention",
    "decisions.reconcile",
    "decisions.message-labels",
    "decisions.never-send-tui",
    "decisions.exclusions",
  ],
  read,
  write,
  check,
};

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/**
 * The Jev key's own immediate form (DEC-002): outside the staged form, acting at once. It is never read back (the
 * server sends only its last four characters), so its read value is always empty. A key Jev refuses is not stored:
 * PUT answers 422 with the key info as its body, and the form's refusal is the screen's warning (DEC-016).
 */
type KeyIds = "decisions.jev-key";

async function readKey(): Promise<FormRead<KeyIds>> {
  // The key is never read back (the server sends only its last four characters); its row's state comes from the
  // staged read's info, so the key form reads no route (today's one GET decisions on open, W5).
  return { values: { "decisions.jev-key": "" } };
}

/** One PUT of a key, as the key form's save and Save Key send it; answers the screen's refusal words. */
export async function putKey(t: Transport, key: string): Promise<WriteAnswer<KeyIds>> {
  let res: Response;
  try {
    res = await t("/api/settings/decisions/key", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: key.trim() }) });
  } catch (err) {
    const why = err instanceof Error && err.message ? err.message : "The Sova server isn't reachable";
    return { ok: false, outcome: "failed", message: `${sentence(why)} The key wasn't saved.`, partial: false };
  }
  const body = (await res.json().catch(() => null)) as Partial<DecisionKeyInfo> & { error?: unknown } | null;
  if (res.ok) return { ok: true, read: { values: { "decisions.jev-key": "" } } };
  if (res.status === 422 && body && typeof body.present === "boolean" && typeof body.status === "string") {
    const said = typeof body.message === "string" && body.message.trim() ? ` ${sentence(body.message.trim())}` : "";
    return { ok: false, outcome: "refused", message: `Jev didn't accept that key, so it wasn't saved.${said}`, partial: false, status: 422 };
  }
  const why = typeof body?.error === "string" && body.error.trim() ? body.error.trim() : `${res.status} ${res.statusText}`.trim();
  return { ok: false, outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed", message: `${sentence(why)} The key wasn't saved.`, partial: false, status: res.status };
}

async function writeKey(t: Transport, next: Values<KeyIds>): Promise<WriteAnswer<KeyIds>> {
  return putKey(t, next["decisions.jev-key"]);
}

/** Decisions' immediate form for the Jev key: read never returns a key; writing checks it with Jev, then stores it. */
export const DECISIONS_KEY_FORM: FormSpec<KeyIds> & { readonly screen: "decisions" } = {
  screen: "decisions",
  label: "Jev key",
  save: "immediate",
  settings: ["decisions.jev-key"],
  read: readKey,
  write: writeKey,
};

/** Settings → Decisions' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"decisions">[] = [DECISIONS_FORM, DECISIONS_KEY_FORM];
