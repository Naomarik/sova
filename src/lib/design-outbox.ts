// What a Lookbook message box holds and what it has sent: the words and images typed, the messages on
// their way, and the ones that came back. Kept per chat and per target (the Creative Director, or one
// design) for as long as the page is up, so closing a view or going to another design loses nothing and
// never moves words into another target's box.
//
// A send shows at once from here ("Sending…"), then from the server's own list (`waiting`), then as the
// transcript's row, matched by the sender's key: the list dropping a key and the transcript showing its row
// arrive in either order, and the row stays until one of them carries it.
import { createSignal, type Accessor } from "solid-js";
import type { DesignSendAnswer, DesignTakeBackAnswer, DesignWaiting } from "../../shared/design";
import type { TranscriptItem, UploadResult } from "../../shared/protocol";

/** Which box: the Creative Director's, or a design's by its label. */
export type OutboxTarget = { kind: "coordinator" } | { kind: "design"; label: string };

export interface OutboxApi {
  send(text: string, key: string, images: readonly string[]): Promise<DesignSendAnswer>;
  takeBack(key: string): Promise<DesignTakeBackAnswer>;
  /** Read the chat's Lookbook again. */
  refresh(): void;
}

export function designKey(): string {
  return `k_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** A message this page sent and the server hasn't listed yet. */
export interface LocalSend {
  key: string;
  text: string;
  images: UploadResult[];
  at: string;
}

/** One waiting message as the chat draws it. */
export interface WaitingRow {
  key: string;
  text: string;
  where: DesignWaiting["where"];
  by: DesignWaiting["by"];
  at: string;
  /** Where it stands, or stood when it left the list and its transcript row hasn't come yet. */
  state: DesignWaiting["state"];
  error?: string;
  images: UploadResult[];
  /** The server can still take it back: a queued one of the person's, or another sender's that never arrived. */
  canRemove: boolean;
}

/** How long a message its session was given waits for its transcript row (the session may have been replaced). */
export const HANDOVER_MS = 8000;
/** The same for one last heard of as only queued: taken back or dropped somewhere else, or taken so fast that its
    hand-over was never heard of, and then its row is here at once. */
export const QUEUED_GONE_MS = 1500;

/** How long undelivered words are left to the page that sent them, before any other page with this box open takes them. */
export const OTHERS_WAIT_MS = 4000;

// ---- pure rules ----------------------------------------------------------------------------------

/** Words handed back go ahead of what was typed since, a blank line between. */
export const wordsBack = (returned: string, typed: string): string => [returned, typed].filter((t) => t.trim()).join("\n\n");

/** Images handed back go ahead of the ones attached since, each once. */
export const imagesBack = (returned: readonly UploadResult[], held: readonly UploadResult[]): UploadResult[] => {
  const seen = new Set(returned.map((x) => x.path));
  return [...returned, ...held.filter((x) => !seen.has(x.path))];
};

const EXT: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
/** An image known only by its stored path (sent from another page, or before a reload). */
export const imageAt = (path: string): UploadResult => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return { path, name, mimeType: EXT[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "image/png", size: 0 };
};

/** The reason a message came back, then where its words are. */
const BACK = "Your message is back in the box.";
export const cameBack = (why: string): string => `${why.trim().replace(/[.\s]*$/, ".")} ${BACK}`;
/** The same for a line that is cut at its end (the folded chat's bar): what happened to the words first. */
export const cameBackShort = (error: string): string => (error.endsWith(BACK) ? `${BACK} ${error.slice(0, -BACK.length).trim()}` : error);

/** The words of an undelivered entry that go back to this box: a person's own, typed here or in Refine. */
export const returnsToBox = (w: DesignWaiting): boolean => w.state === "undelivered" && w.by === "user";

/** The waiting messages as they stood, plus the ones that left the list and haven't been seen in the transcript. */
export interface Held {
  listed: readonly DesignWaiting[];
  left: readonly { was: WaitingRow; until: number }[];
}
export const NOTHING_HELD: Held = { listed: [], left: [] };

/** The main chat's own files may not be ones this page can show: they are counted in its words instead. */
const shownWords = (w: DesignWaiting): string => {
  const n = w.by === "user" ? 0 : (w.images?.length ?? 0);
  return [w.text, n ? `${n} image${n === 1 ? "" : "s"}` : ""].filter(Boolean).join("\n\n");
};

const listedRow = (w: DesignWaiting, own?: LocalSend): WaitingRow => ({
  key: w.key,
  text: shownWords(w),
  where: w.where,
  by: w.by,
  at: w.at,
  state: w.state,
  ...(w.error ? { error: w.error } : {}),
  images: w.by !== "user" ? [] : own?.images.length ? own.images : (w.images ?? []).map(imageAt),
  canRemove: w.by === "user" ? w.state === "queued" && !w.handed : w.state === "undelivered",
});

/**
 * One step on: `waiting` is the server's newest list, `takenBack` the keys this page took back (they never
 * wait for a transcript row). An entry that leaves while undelivered was taken back by its sender.
 */
export function nextHeld(prev: Held, waiting: readonly DesignWaiting[], o: { takenBack: ReadonlySet<string>; own: ReadonlyMap<string, LocalSend>; now: number }): Held {
  const listed = new Set(waiting.map((w) => w.key));
  const gone = prev.listed.filter((w) => !listed.has(w.key) && w.state !== "undelivered" && !o.takenBack.has(w.key));
  const left = [
    ...prev.left.filter((x) => !listed.has(x.was.key) && o.now < x.until),
    ...gone.map((w) => ({ was: { ...listedRow(w, o.own.get(w.key)), canRemove: false }, until: o.now + (w.handed || w.state === "sending" ? HANDOVER_MS : QUEUED_GONE_MS) })),
  ];
  return { listed: waiting, left };
}

/** The keys a transcript's rows already show. */
export const shownKeys = (rows: readonly TranscriptItem[]): Set<string> => new Set(rows.flatMap((r) => (r.lookbook?.key ? [r.lookbook.key] : [])));

/** A row without a key (the server no longer remembers it) that shows this message all the same. */
const showsWords = (rows: readonly TranscriptItem[], w: WaitingRow): boolean =>
  rows.some((r) => r.lookbook && !r.lookbook.key && !!r.at && r.at >= w.at && (r.lookbook.words === w.text || (!!w.images.length && !!r.lookbook.words?.startsWith(w.text))));

/** The rows drawn after the transcript, in the order sent: those just taken, the server's list, then this page's own not listed yet. */
export function waitingRows(held: Held, local: readonly LocalSend[], own: ReadonlyMap<string, LocalSend>, transcript: readonly TranscriptItem[], where: DesignWaiting["where"], restored: ReadonlySet<string>): WaitingRow[] {
  const shown = shownKeys(transcript);
  const known = new Set([...held.listed.map((w) => w.key), ...held.left.map((x) => x.was.key)]);
  return [
    ...held.left.map((x) => x.was).filter((w) => !showsWords(transcript, w)),
    ...held.listed.map((w) => listedRow(w, own.get(w.key))),
    ...local.filter((l) => !known.has(l.key)).map((l): WaitingRow => ({ key: l.key, text: l.text, where, by: "user", at: l.at, state: "sending", images: l.images, canRemove: false })),
    // Words already back in the box are in one place, not two.
  ].filter((w) => !shown.has(w.key) && !restored.has(w.key));
}

/** A waiting message as a transcript row, for the folded bar's newest line. */
export const waitingItem = (w: WaitingRow): TranscriptItem => ({ id: `waiting-${w.key}`, kind: "user", at: w.at, text: w.text, lookbook: { from: w.by === "coordinator" ? "coordinator" : "you", where: w.where, words: w.text, key: w.key } });

// ---- one box --------------------------------------------------------------------------------------

export interface Outbox {
  text: Accessor<string>;
  setText(text: string): void;
  images: Accessor<UploadResult[]>;
  setImages(list: UploadResult[]): void;
  /** Why the last message came back, or why it couldn't be removed; "" when nothing did. */
  error: Accessor<string>;
  /** Hands the box's words and images on and empties it at once. False: nothing to send. */
  send(api: OutboxApi): boolean;
  /** Takes a queued message back into the box, or another sender's undelivered one off the list. */
  remove(key: string, api: OutboxApi, how?: { undelivered: boolean }): Promise<void>;
  removing: Accessor<readonly string[]>;
  /** Puts back what couldn't be delivered; only a box on screen calls it. Answers how long until it should be asked
      again (words sent from another page are left to that page first), or null. */
  settle(waiting: readonly DesignWaiting[], api: OutboxApi): number | null;
  local: Accessor<readonly LocalSend[]>;
  own: ReadonlyMap<string, LocalSend>;
  takenBack: ReadonlySet<string>;
  restored: Accessor<ReadonlySet<string>>;
  /** How many messages this box has sent: a chat follows its own sends down. */
  sends: Accessor<number>;
}

const RETRY_MS = [500, 1500, 4000];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** An answer that says nothing was recorded, over a request whose fate isn't known. */
const statusOf = (e: unknown): unknown => (e as { status?: unknown } | null)?.status;
const refused = (e: unknown): boolean => {
  const status = statusOf(e);
  return typeof status === "number" && status >= 400;
};
const sentence = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function createOutbox(o: { pause?: (ms: number) => Promise<void>; key?: () => string; now?: () => string; clock?: () => number; announce?: (text: string) => void } = {}): Outbox {
  const pause = o.pause ?? wait;
  const [text, setText] = createSignal("");
  const [images, setImages] = createSignal<UploadResult[]>([]);
  const [error, setError] = createSignal("");
  const [local, setLocal] = createSignal<readonly LocalSend[]>([]);
  const [removing, setRemoving] = createSignal<readonly string[]>([]);
  const [restored, setRestored] = createSignal<ReadonlySet<string>>(new Set<string>());
  const [sends, setSends] = createSignal(0);
  const own = new Map<string, LocalSend>();
  const takenBack = new Set<string>();
  const acking = new Set<string>();
  /** When another page's undelivered words were first seen here. */
  const seenAt = new Map<string, number>();
  const clock = o.clock ?? Date.now;
  /** One POST at a time, in the order sent; a failed one never holds the next. */
  let chain: Promise<void> = Promise.resolve();
  /** The last send whose fate the network hid, back in the box: sent again unchanged, it keeps its key, so it can't go twice. */
  let doubt: LocalSend | null = null;

  const samePaths = (a: readonly UploadResult[], b: readonly UploadResult[]) => a.length === b.length && a.every((x, i) => x.path === b[i]!.path);
  const drop = (key: string) => setLocal((l) => l.filter((x) => x.key !== key));
  /** Once per key, whichever way the news comes. */
  const putBack = (m: { key: string; text: string; images: readonly UploadResult[] }, why: string | null) => {
    if (restored().has(m.key)) return;
    setRestored((s) => new Set(s).add(m.key));
    setText((typed) => wordsBack(m.text, typed));
    setImages((held) => imagesBack(m.images, held));
    setError(why === null ? "" : cameBack(why));
    o.announce?.(why === null ? "Removed from the queue. Your message is back in the box." : cameBack(why));
  };

  const post = async (m: LocalSend, api: OutboxApi) => {
    for (let tries = 0; ; tries++) {
      try {
        await api.send(m.text, m.key, m.images.map((x) => x.path));
        api.refresh();
        // Listed, or already taken: the server's list and the transcript say the rest.
        setTimeout(() => drop(m.key), HANDOVER_MS);
        return;
      } catch (e) {
        if (!refused(e) && tries < RETRY_MS.length) {
          await pause(RETRY_MS[tries]!);
          continue;
        }
        if (!refused(e)) doubt = m;
        drop(m.key);
        putBack(m, sentence(e, "That message didn't go through."));
        return;
      }
    }
  };

  return {
    text,
    setText: (t) => void setText(t),
    images,
    setImages: (list) => void setImages(list),
    error,
    local,
    own,
    takenBack,
    restored,
    removing,
    sends,
    send: (api) => {
      const body = text().trim();
      const pictures = images();
      if (!body && !pictures.length) return false;
      const again = doubt && doubt.text === body && samePaths(doubt.images, pictures) ? doubt : null;
      doubt = null;
      const m: LocalSend = { key: again?.key ?? (o.key ?? designKey)(), text: body, images: pictures, at: (o.now ?? (() => new Date().toISOString()))() };
      if (again) setRestored((s) => new Set([...s].filter((k) => k !== m.key)));
      own.set(m.key, m);
      setLocal((l) => [...l, m]);
      setText("");
      setImages([]);
      setError("");
      setSends((n) => n + 1);
      chain = chain.then(() => post(m, api));
      return true;
    },
    remove: async (key, api, how = { undelivered: false }) => {
      if (removing().includes(key)) return;
      setRemoving((l) => [...l, key]);
      setError("");
      try {
        const { removed } = await api.takeBack(key);
        takenBack.add(key);
        if (doubt?.key === key) doubt = null;
        // Another sender's words were never typed here: they only leave the list.
        if (removed.by !== "user") o.announce?.("Removed.");
        else putBack({ key, text: removed.text, images: own.get(key)?.images ?? (removed.images ?? []).map(imageAt) }, null);
      } catch (e) {
        const status = statusOf(e);
        // Already off the list is what was asked for, for a message that never arrived.
        if (status === 404 && how.undelivered) return;
        // Taken in the same moment (it shows as sent), or gone from the list another way: the row says which.
        if (status === 404 || status === 409) {
          setError("Already sent. It can't be removed now.");
          o.announce?.("Already sent. It can't be removed now.");
        } else setError(`Couldn't remove it from the queue. ${sentence(e, "")}`.trim());
      } finally {
        setRemoving((l) => l.filter((x) => x !== key));
        api.refresh();
      }
    },
    settle: (waiting, api) => {
      // The server's list speaks for these from here on.
      const listed = new Set(waiting.map((w) => w.key));
      if (local().some((l) => listed.has(l.key))) setLocal((l) => l.filter((x) => !listed.has(x.key)));
      let again: number | null = null;
      // The network hid that it was listed after all: it is in the chat, so the copy in the box goes if it is untouched.
      const d = doubt;
      if (d && waiting.some((w) => w.key === d.key && w.state !== "undelivered")) {
        doubt = null;
        setRestored((s) => new Set([...s].filter((k) => k !== d.key)));
        if (text() === d.text && samePaths(images(), d.images)) {
          setText("");
          setImages([]);
          setError("");
        }
      }
      // Newest first, each going ahead of what the box holds: they read in the order they were sent.
      for (const w of [...waiting].reverse()) {
        if (!returnsToBox(w) || takenBack.has(w.key)) continue;
        if (!own.has(w.key) && !restored().has(w.key)) {
          if (!seenAt.has(w.key)) seenAt.set(w.key, clock());
          const left = seenAt.get(w.key)! + OTHERS_WAIT_MS - clock();
          if (left > 0) {
            again = Math.max(again ?? 0, left);
            continue;
          }
        }
        // The server has heard this key now and never delivers it: the words go again as a message of their own.
        if (doubt?.key === w.key) doubt = null;
        // In the box first, then acknowledged: a lost answer shows them again rather than losing them.
        putBack({ key: w.key, text: w.text, images: own.get(w.key)?.images ?? (w.images ?? []).map(imageAt) }, w.error || "That message couldn't be delivered.");
        if (acking.has(w.key)) continue;
        acking.add(w.key);
        api.takeBack(w.key).then(
          () => takenBack.add(w.key),
          (e: unknown) => {
            if (statusOf(e) === 404) takenBack.add(w.key);
            else acking.delete(w.key); // tried again with the next list
          },
        ).finally(() => api.refresh());
      }
      return again;
    },
  };
}

const boxes = new Map<string, Outbox>();
/** The box of one target in one chat. */
export function outboxOf(cacheKey: string, target: OutboxTarget, announce?: (text: string) => void): Outbox {
  const key = JSON.stringify([cacheKey, target.kind, target.kind === "design" ? target.label : ""]);
  let box = boxes.get(key);
  if (!box) boxes.set(key, (box = createOutbox({ announce })));
  return box;
}
