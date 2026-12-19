import { problemOf } from "../../../shared/form-rules";
import { labelProblem, type LocalNumber, type OutreachFile, type OutreachInfo, type SenderRoute } from "../../../shared/outreach";
import { NUMBER_NAME_RULE, SOCKET_RULE } from "../../../shared/outreach-limits";
import type { FormRead, FormSpec, ScreenForm, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { OUTREACH } from "../../../shared/settings/outreach";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(OUTREACH);

/** Settings → Outreach's route: this host's file, read whole and patched key by key. */
export const OUTREACH_ROUTE = "/api/outreach";

/** The four settings this screen stages with the footer: the default sender, the added numbers, their labels, accept-from. */
export type OutreachStagedIds = "outreach.sender" | "outreach.numbers" | "outreach.labels" | "outreach.accept-from";
/** The one immediate switch: pause all sending from this host. */
export type OutreachPausedIds = "outreach.paused";

/** Who hears each answer of the setting's route (a read or a save's): the screen's facts follow it. */
const answered = new Set<(info: OutreachInfo) => void>();
/** Hear each answer of the route: the sender's state, peers, protected paths and warnings the screen shows. */
export function followOutreachAnswers(f: (info: OutreachInfo) => void): () => void {
  answered.add(f);
  return () => answered.delete(f);
}
const heard = (info: OutreachInfo): void => {
  for (const f of answered) f(info);
};

/** The labels as saved: trimmed, empty ones dropped. */
export const labelsOf = (labels: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(labels).flatMap(([k, v]) => (v.trim() ? [[k, v.trim()]] : [])));

/** The staged values the file holds, as the form reads them: accept-from and each label's map normalized as yesterday's
 * draft compared them (sorted peers, trimmed labels with the empty ones dropped). */
export const outreachValuesOf = (file: OutreachFile): Values<OutreachStagedIds> => ({
  "outreach.sender": file.sender,
  "outreach.numbers": (file.numbers ?? []).map((n) => ({ ...n })),
  "outreach.labels": labelsOf(file.labels ?? {}),
  "outreach.accept-from": file.acceptFrom === "all" ? "all" : [...file.acceptFrom].sort(),
});

/**
 * Why the staged draft can't be saved, or null: today's own sentences (src/lib/outreach.ts outreachProblem before the
 * rebuild), the same the server's strict parse refuses in. The sender's socket, each added number's name and absolute
 * socket, two numbers with the same name or socket, a default number removed, and each label.
 */
export function outreachProblem(next: Values<OutreachStagedIds>): string | null {
  const sender = next["outreach.sender"] as SenderRoute;
  if (sender && typeof sender === "object" && "local" in sender) {
    const why = problemOf(SOCKET_RULE, sender.local.socket ?? "");
    if (why) return why;
  }
  const numbers = next["outreach.numbers"] as LocalNumber[];
  for (const n of numbers) {
    const why = problemOf(NUMBER_NAME_RULE, n.id) ?? (problemOf(SOCKET_RULE, n.socket || "-") && `${n.id}: the socket path must be absolute.`);
    if (why) return why;
  }
  if (new Set(numbers.map((n) => n.id)).size !== numbers.length) return "Two numbers have the same name.";
  if (new Set(numbers.map((n) => n.socket)).size !== numbers.length) return "Two numbers use the same socket.";
  if (sender && typeof sender === "object" && "number" in sender && !numbers.some((n) => n.id === sender.number.id)) return "The default number was removed: pick another default.";
  const labels = next["outreach.labels"] as Record<string, string>;
  for (const label of Object.values(labels)) {
    if (!label.trim()) continue;
    const why = labelProblem(label);
    if (why) return why;
  }
  return null;
}

/** The route's GET in flight per transport: the screen's two forms share one read as they open. */
const sharedRead = new WeakMap<Transport, Promise<OutreachInfo>>();
/**
 * One read of the screen's route for both forms: a read asked while another is on its way shares its answer, so opening
 * the screen reads the settings once (as today), and its failure is one failure. The answer is heard once.
 */
export function readOutreach(t: Transport): Promise<OutreachInfo> {
  let pending = sharedRead.get(t);
  if (!pending) {
    const asked = readRoute<OutreachInfo>(t, OUTREACH_ROUTE)
      .then((info) => {
        heard(info);
        return info;
      })
      .finally(() => {
        if (sharedRead.get(t) === asked) sharedRead.delete(t);
      });
    sharedRead.set(t, (pending = asked));
  }
  return pending;
}
/** A write ends the sharing first: no read asked after a save takes an answer from before it. */
const endReadSharing = (t: Transport): void => void sharedRead.delete(t);

async function read(t: Transport): Promise<FormRead<OutreachStagedIds>> {
  const info = await readOutreach(t);
  return { values: outreachValuesOf(info.file) };
}

/**
 * One staged form over the four staged settings, as today: Save Changes writes sender, acceptFrom, numbers and labels
 * whole (the labels trimmed, empty ones dropped), the other keys the file holds left as they are.
 */
async function write(t: Transport, next: Values<OutreachStagedIds>, _fresh: FormRead<OutreachStagedIds>): Promise<WriteAnswer<OutreachStagedIds>> {
  endReadSharing(t);
  const answer = await route<OutreachInfo>(t, OUTREACH_ROUTE, {
    method: "PUT",
    body: {
      sender: next["outreach.sender"],
      acceptFrom: next["outreach.accept-from"],
      numbers: next["outreach.numbers"],
      labels: labelsOf(next["outreach.labels"] as Record<string, string>),
    },
  });
  if (!answer.ok) return { ok: false, outcome: answer.outcome, message: answer.message, partial: false, ...(answer.status ? { status: answer.status } : {}) };
  heard(answer.body);
  return { ok: true, read: { values: outreachValuesOf(answer.body.file) } };
}

/** Outreach's one staged form, typed by its four settings (the screen makes it from this). */
export const OUTREACH_FORM: FormSpec<OutreachStagedIds> & { readonly screen: "outreach" } = {
  screen: "outreach",
  label: "Outreach",
  save: "staged",
  settings: ["outreach.sender", "outreach.numbers", "outreach.labels", "outreach.accept-from"],
  read,
  write,
  check: (next) => outreachProblem(next),
};

/** Pause all sending from this host: a switch that saves at once. */
export const OUTREACH_PAUSED_FORM: FormSpec<OutreachPausedIds> & { readonly screen: "outreach" } = {
  screen: "outreach",
  label: "Pause all sending",
  save: "immediate",
  settings: ["outreach.paused"],
  async read(t) {
    const info = await readOutreach(t);
    return { values: { "outreach.paused": info.file.paused } };
  },
  async write(t, next) {
    endReadSharing(t);
    const answer = await route<OutreachInfo>(t, OUTREACH_ROUTE, { method: "PUT", body: { paused: next["outreach.paused"] } });
    if (!answer.ok) return { ok: false, outcome: answer.outcome, message: answer.message, partial: false, ...(answer.status ? { status: answer.status } : {}) };
    heard(answer.body);
    return { ok: true, read: { values: { "outreach.paused": answer.body.file.paused } } };
  },
};

/** Settings → Outreach's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"outreach">[] = [OUTREACH_FORM, OUTREACH_PAUSED_FORM];
