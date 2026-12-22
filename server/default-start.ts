import { isCapabilityNeutral, type JoinedProfile, type Profile } from "../shared/profiles";
import { scratchModePatch } from "../shared/scratch-sessions";
import { acquireChatHandle, ModeRefusedError } from "./chat-handle";
import { resolveDefaultProfile } from "./default-profile";
import { modelDenial, readModelPolicy } from "./model-policy";
import type { ModePatch } from "./mode-state";
import { noteDefaultNotApplied } from "./default-start-notes";
import { applyProfile } from "./session-profile-routes";
import { shippedChatModel } from "../pi-config/extensions/subagents/builtin-profiles.ts";

/**
 * A new chat with no profile named starts on this computer's default (§chat.profiles/default).
 * A default with no session half needs nothing: the chat follows the default's helpers and is named by
 * them. A default with a session half (chosen, or the built-in one the connected accounts give) is
 * picked as on the empty screen, so its chip, its When a Chat Starts part, its model and its helpers
 * are the chat's.
 *
 * An Overseer's start (and any start a person didn't make) never gets powers or tool changes the
 * profile isn't marked for: a default that isn't capability-neutral and lacks "Overseer may start"
 * (or still needs approval) gives such a chat only its modes, its model and effort and its helpers,
 * with no profile entry. The same holds when its One at a time is live elsewhere.
 *
 * `helpers`: the subagent pick the start named, already on file: it stays the chat's pick whatever
 * the default's helpers are.
 *
 * `ownProfile`: the starter gives the session a profile of its own next (an automation's run, a playbook's with
 * permissions). Nobody may sit at it, where align would wait for an answer, so a default that isn't picked whole sets
 * no modes on it: one refused leaves it untouched, and one that gives only its modes, model and effort and helpers
 * (One at a time and live elsewhere, or not approved) gives it the last two alone.
 */
export async function startOnDefault(path: string, cwd: string, byOverseer: boolean, helpers?: string, ownProfile = false): Promise<{ ok: true; applied: "none" | "whole" | "models" } | { ok: false; error: string }> {
  const r = await startOn(path, cwd, byOverseer, helpers, ownProfile);
  // Kept for the new chat's empty screen (server/default-start-notes.ts): the chat socket's `profile` message says it.
  noteDefaultNotApplied(path, r.ok ? null : { profile: r.profile, reason: r.reason }, r.ok ? undefined : r.modes);
  return r.ok ? r : { ok: false, error: r.error };
}

/** A refusal's words without the "{name} can't be picked here: " the line already says. */
export const ownReason = (error: string, profile: string): string => {
  const lead = `${profile} can't be picked here: `;
  return error.startsWith(lead) ? error.slice(lead.length) : error;
};

/** The modes a profile sets, as a switch; null when it sets none. */
const modesOf = (half: Pick<Profile, "mode" | "minorModes">): ModePatch | null =>
  half.mode || half.minorModes ? { ...(half.mode ? { mode: half.mode as ModePatch["mode"] } : {}), ...(half.minorModes ? { minorModes: [...half.minorModes] } : {}) } : null;

/** `modes`: what a default refused whole still set, so a later pick puts them back as it would a profile's. */
type Started = { ok: true; applied: "none" | "whole" | "models" } | { ok: false; error: string; profile: string; reason: string; modes?: ModePatch };

/**
 * What a new chat in `cwd` starts on (pure, nothing applied): this computer's default profile, its session half,
 * and whether it is picked whole (`whole`; else its modes, model and effort and helpers alone). Null when the default
 * has no session half (or there is none). The one decision startOnDefault applies, and a new chat's hand-off record.
 */
export async function defaultStartPlan(cwd: string, byOverseer: boolean): Promise<{ row: JoinedProfile; half: NonNullable<JoinedProfile["session"]>; whole: boolean } | null> {
  const d = await resolveDefaultProfile(cwd).catch(() => null);
  const half = d?.row.session;
  if (!d || !half) return null;
  const whole = !byOverseer || isCapabilityNeutral(half) || (half.overseerMayStart && half.approval !== "needed");
  return { row: d.row, half, whole: whole && half.approval !== "needed" };
}

async function startOn(path: string, cwd: string, byOverseer: boolean, helpers: string | undefined, ownProfile: boolean): Promise<Started> {
  const plan = await defaultStartPlan(cwd, byOverseer);
  // Helpers alone (a library profile, or a seeded starter shown as Claude, which keeps its own models): nothing to
  // write. The chat follows the default's helpers, and its card is the checked one, named by them
  // (§chat.profiles/default). A built-in profile the accounts give, though nobody chose it, is picked whole, as a
  // chosen default is: the new chat is on it from its first message, its own model included. Existing chats never
  // change model.
  // No default at all (nothing chosen, nothing connected) has no session half either: the chat keeps the model new
  // chats open on, with no helper profile.
  if (!plan) return { ok: true, applied: "none" };
  const { row, half } = plan;
  const profile = row.name;
  if (plan.whole) {
    const r = await applyProfile(path, { source: half.source, id: half.id }, byOverseer ? "overseer" : undefined);
    if (r.ok || !r.running) {
      // Also after a partly applied default, which may have moved the helpers before it failed.
      const repin = helpers === undefined ? null : await acquireChatHandle(path).then((chat) => chat.switchSubagentProfile(helpers)).then(() => null, (e) => String(e));
      if (!r.ok) {
        // Refused whole (its model is off or has no credentials here, say): its modes need no model, so they still hold.
        const modes = ownProfile ? null : modesOf(half);
        if (modes) await acquireChatHandle(path).then((chat) => chat.switchMode(modes).then(() => chat.pinMode())).catch((e) => console.warn(`[profiles] ${path}: the default's modes weren't set either: ${String(e)}`));
        return { ok: false, error: `the default profile wasn't applied: ${r.error}`, profile, reason: ownReason(r.error, profile), ...(modes ? { modes } : {}) };
      }
      return repin ? { ok: false, error: `the named helpers weren't kept: ${repin}`, profile, reason: `the helpers it was started with weren't kept (${repin})` } : { ok: true, applied: "whole" };
    }
  }
  // Its modes (never with a profile of its own next), model and effort, and helpers only.
  const failed: string[] = [];
  try {
    const chat = await acquireChatHandle(path);
    const mode = ownProfile ? null : modesOf(half);
    if (mode) await chat.switchMode(mode).then(() => chat.pinMode()).catch((e) => failed.push(`modes (${String(e)})`));
    const model = half.model ? shippedChatModel(half.model) : undefined;
    if (model && model !== chat.mirror.model?.ref) {
      const why = modelDenial(readModelPolicy(), model) ?? (await chat.findModel(model).then((f) => (f.ok ? null : f.error)));
      if (why) failed.push(`model (${why})`);
      else await chat.setModel(model).catch((e) => failed.push(`model (${String(e)})`));
    }
    if (half.thinking) await chat.setThinking(half.thinking).catch((e) => failed.push(`effort (${String(e)})`));
    if (row.library && helpers === undefined) await chat.switchSubagentProfile(row.library.id).catch((e) => failed.push(`helpers (${String(e)})`));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `the default profile's models weren't applied: ${why}`, profile, reason: `its models couldn't be set (${why})` };
  }
  return failed.length ? { ok: false, error: `the default profile's ${failed.join(", ")} weren't applied`, profile, reason: `its ${failed.join(", ")} couldn't be set` } : { ok: true, applied: "models" };
}

/**
 * A new scratch session's modes (§app.session-list/scratch): after the default or a named profile was applied and before
 * any first message, normal with align and spec off (shared/scratch-sessions scratchModePatch), the rest as they came;
 * pinned even when nothing changed, so a later change of the default never moves it. A chat that has no modes is fine
 * as it is; any other failure is said, and never undoes the start.
 */
export async function startScratchModes(path: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const chat = await acquireChatHandle(path);
    const patch = scratchModePatch(chat.mirror.mode);
    if (patch.mode || patch.minorModes) await chat.switchMode(patch);
    if (!(await chat.pinMode())) return { ok: false, error: "its modes couldn't be kept: the session can't be written now" };
    return { ok: true };
  } catch (err) {
    if (err instanceof ModeRefusedError) return { ok: true };
    return { ok: false, error: `its modes weren't set (${err instanceof Error ? err.message : String(err)})` };
  }
}
