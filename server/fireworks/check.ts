// One check of the Fireworks models with one key (§app.fireworks-provider/access-check, /us-address, /failures):
// each candidate is asked for with no message in the request, so Fireworks turns it down before any model runs, and
// how it does says whether the key may use it. Pure but for `request`: the caller reads the key and saves the result.
import { fireworksModelName } from "../../shared/fireworks";
import { type Candidate, gatherCandidates, type PiFireworksModel, type Request } from "./candidates";
import { FIREWORKS_HOSTS, type FireworksHost } from "./hosts";
import { fireworksModelKey, fireworksVersion } from "./ids";
import { type FireworksListFile, type FireworksModel, keyWord } from "./list-file";

/** Asked again after a failure, or for the models left unanswered. */
export const FIREWORKS_RETRY_MS = 60 * 60 * 1000;
const ASK_TIMEOUT_MS = 15_000;
const AT_ONCE = 8;
const REASON_MAX = 300;

type Answer =
  | { is: "usable" }
  | { is: "refused"; reason: string; usOnly: boolean }
  | { is: "missing" }
  | { is: "badkey"; reason: string }
  /** `unreached`: no HTTP answer at all. */
  | { is: "unclear"; reason: string; unreached?: true };

/** Fireworks' words for a person: the message alone (a body also carries a request id), without the key, short. */
export function cleanReason(message: string, key: string): string {
  const plain = message.split(key).join("…").replace(/\s+/g, " ").trim();
  return plain.length > REASON_MAX ? `${plain.slice(0, REASON_MAX - 1)}…` : plain;
}

async function messageOf(res: Response, key: string): Promise<string> {
  const body = await res.text().catch(() => "");
  let message: unknown;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    message = typeof parsed.error === "object" ? parsed.error?.message : (parsed.error ?? parsed.message);
  } catch {
    /* not JSON: its text says nothing to a person */
  }
  return typeof message === "string" && message.trim() ? cleanReason(message, key) : `HTTP ${res.status}`;
}

/**
 * The standard address' way to say the account is limited to the US. The US address refuses a model in almost the
 * same words ("region not allowed: To use us.api.fireworks.ai, choose …"), so the address named isn't enough. Other
 * wording is a plain refusal, shown as it is. The address in the text is only recognized, never used.
 */
const US_ONLY = /region not allowed.*send requests to https:\/\/us\.api\.fireworks\.ai(?![\w-]|\.\w|:\d)/is;

async function ask(request: Request, key: string, host: FireworksHost, id: string, signal: AbortSignal): Promise<Answer> {
  let res: Response;
  try {
    res = await request(`${FIREWORKS_HOSTS[host]}/inference/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: id, messages: [], max_tokens: 1 }),
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(ASK_TIMEOUT_MS)]),
    });
  } catch (error) {
    signal.throwIfAborted();
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { is: "unclear", reason: timedOut ? "Fireworks didn't answer in time." : "Couldn't reach Fireworks.", unreached: true };
  }
  const reason = await messageOf(res, key);
  signal.throwIfAborted();
  if (res.status === 200 || res.status === 400) return { is: "usable" };
  if (res.status === 401) return { is: "badkey", reason };
  if (res.status === 403) return { is: "refused", reason, usOnly: host === "standard" && US_ONLY.test(reason) };
  if (res.status === 404) return { is: "missing" };
  return { is: "unclear", reason };
}

/** Every id asked on `host`. Stops early on a key Fireworks doesn't know, or when the first ones all go unreached. */
async function askAll(request: Request, key: string, host: FireworksHost, ids: readonly string[], outer: AbortSignal): Promise<Map<string, Answer> | { badkey: string }> {
  const out = new Map<string, Answer>();
  const stop = new AbortController();
  const signal = AbortSignal.any([outer, stop.signal]);
  let next = 0;
  let badkey: string | undefined;
  let reached = false;
  const worker = async () => {
    while (next < ids.length && badkey === undefined) {
      if (!reached && out.size >= AT_ONCE) return; // nothing got through: the rest would only wait as long
      const id = ids[next++]!;
      let answer: Answer;
      try {
        answer = await ask(request, key, host, id, signal);
      } catch (error) {
        if (badkey !== undefined) return;
        throw error;
      }
      if (answer.is === "badkey") {
        badkey = answer.reason;
        stop.abort();
        return;
      }
      if (!(answer.is === "unclear" && answer.unreached)) reached = true;
      out.set(id, answer);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, ids.length) }, worker));
  outer.throwIfAborted();
  if (badkey !== undefined) return { badkey };
  const unreached = [...out.values()].find((a) => a.is === "unclear")?.reason ?? "Couldn't reach Fireworks.";
  for (const id of ids) if (!out.has(id)) out.set(id, { is: "unclear", reason: unreached, unreached: true });
  return out;
}

const clear = (a: Answer) => a.is === "usable" || a.is === "refused" || a.is === "missing";

export interface FireworksCheckInput {
  key: string;
  /** The key's fingerprint, saved in its place. */
  fp: string;
  request: Request;
  /** pi's own Fireworks models. */
  pi: readonly PiFireworksModel[];
  /** Ids written by hand in models.json: the user's own choice, never asked about. */
  exclude?: ReadonlySet<string>;
  /** The saved list, whichever key it belongs to: only the same key's is used. */
  previous: FireworksListFile | null;
  now: () => number;
  signal: AbortSignal;
}

/** Check every candidate; the record to save. Throws only when `signal` aborts (the key changed): nothing to save. */
export async function checkFireworks(o: FireworksCheckInput): Promise<FireworksListFile> {
  // An id this code leaves out goes with the next check whatever comes of it, though an older Sova saved it.
  const previous = o.previous?.fp === o.fp ? { ...o.previous, models: o.previous.models.filter((m) => fireworksVersion(m.id)) } : null;
  const failed = (error: string, key: NonNullable<FireworksListFile["last"]["key"]>): FireworksListFile => {
    const at = o.now();
    const keySaid = key.result === "unreachable" && previous ? keyWord(previous) : undefined;
    return { version: 1, fp: o.fp, host: previous?.host ?? "standard", ...(previous?.checkedAt ? { checkedAt: previous.checkedAt } : {}), last: { at, ok: false, error, retryAt: at + FIREWORKS_RETRY_MS, key }, ...(keySaid ? { keySaid } : {}), models: previous?.models ?? [] };
  };
  const badKey = (reason: string) => failed(`Fireworks refused this key: ${reason}`, { result: "refused", reason });

  const candidates = await gatherCandidates({ key: o.key, request: o.request, pi: o.pi, known: previous?.models.map((m) => m.id), exclude: o.exclude, signal: o.signal });
  const ids = candidates.map((c) => c.id);
  const standard = await askAll(o.request, o.key, "standard", ids, o.signal);
  if ("badkey" in standard) return badKey(standard.badkey);
  let host: FireworksHost = "standard";
  let answers = standard;
  const all = [...standard.values()];
  const usOnly = all.some((a) => a.is === "refused" && a.usOnly);
  // Nothing usable and some left unanswered doesn't lift a limit found earlier: the US address is asked then too.
  const stillUs = previous?.host === "us" && !all.every(clear);
  if (!all.some((a) => a.is === "usable") && (usOnly || stillUs)) {
    const us = await askAll(o.request, o.key, "us", ids, o.signal);
    if ("badkey" in us) return badKey(us.badkey);
    // The account is limited to the US, so only the US address' answers count, its refusals' reasons included.
    host = "us";
    answers = us;
  }
  if (![...answers.values()].some(clear)) {
    const why = [...answers.values()].find((a) => a.is === "unclear")?.reason ?? "Fireworks named no models.";
    return failed(why, { result: "unreachable", reason: why });
  }

  const at = o.now();
  const models = settle(candidates, answers, previous, previous?.host === host, at);
  const unanswered = models.some((m) => m.state === "unknown" || m.kept);
  return { version: 1, fp: o.fp, host, checkedAt: at, last: { at, ok: true, ...(unanswered ? { retryAt: at + FIREWORKS_RETRY_MS } : {}), key: { result: "accepted" } }, models };
}

/**
 * One entry per model and speed from its versions' answers, plus a usable US version kept aside as a twin. A state is
 * one address' word: an unanswered model keeps its earlier one only with `sameHost`, the address it was found at.
 */
function settle(candidates: readonly Candidate[], answers: ReadonlyMap<string, Answer>, previous: FireworksListFile | null, sameHost: boolean, at: number): FireworksModel[] {
  const before = new Map(previous?.models.map((m) => [m.id, m]));
  const offeredBefore = new Set(previous?.models.filter((m) => m.state === "usable").map((m) => modelKey(m.id)));
  const groups = new Map<string, { standard?: FireworksModel; us?: FireworksModel }>();
  for (const { id, meta } of candidates) {
    const answer = answers.get(id)!;
    if (answer.is === "missing" || answer.is === "badkey") continue;
    const version = fireworksVersion(id)!;
    const entry: FireworksModel = { id, name: fireworksModelName(id) ?? id.split("/").at(-1)!, kind: version.kind, state: "unknown", meta };
    const had = before.get(id);
    if (answer.is === "usable") entry.state = "usable";
    else {
      entry.reason = answer.reason;
      if (answer.is === "refused") entry.state = "refused";
      else if (sameHost && had && had.state !== "unknown") {
        entry.state = had.state;
        entry.kept = true;
        // The reason stays with the state it explains: Fireworks' own words for a refusal, none for a usable model.
        if (had.reason) entry.reason = had.reason;
        else delete entry.reason;
      }
    }
    if (had?.firstSeenAt) entry.firstSeenAt = had.firstSeenAt;
    const key = modelKey(id);
    const group = groups.get(key) ?? {};
    const side = version.us ? "us" : "standard";
    // models/x beside routers/x: the one that works, else the first.
    if (!group[side] || (group[side].state !== "usable" && entry.state === "usable")) group[side] = entry;
    groups.set(key, group);
  }
  const out: FireworksModel[] = [];
  for (const [key, { standard, us }] of groups) {
    const pick = standard?.state === "usable" ? standard
      : us?.state === "usable" ? us
      // A refusal of one version isn't the model's while the other may still work.
      : [standard, us].find((m) => m?.state === "unknown") ?? standard ?? us!;
    // New is the model's, not a version's: one that only changed version was here before.
    if (pick.state === "usable" && previous?.checkedAt && !offeredBefore.has(key)) pick.firstSeenAt = at;
    out.push(pick);
    if (pick === standard && us?.state === "usable") out.push({ ...us, twin: true });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function modelKey(id: string): string {
  const v = fireworksVersion(id);
  return v ? fireworksModelKey(v) : id;
}
