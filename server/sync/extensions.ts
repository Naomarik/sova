import { readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname } from "node:path";
import type { ExtensionEntry } from "../extensions";
import { writeFileAtomic } from "./logins-stores";

/**
 * Extensions across the mesh. An extension is installed per host (its `dist` is an absolute
 * directory there, its backend a loopback process there), so the user's `extensions.json` stays
 * the user's: sync never writes it. Each host PUBLISHES its own entries; each host keeps every
 * peer's last published list and lists the peers' entries for ids it has none of itself. A peer
 * entry is only ever LISTED here (down, with the reason): never served, probed or proxied, since
 * its dist and loopback port name the peer's disk and processes and would be any directory and
 * any local service here. Using one here means installing it in this host's own manifest, which
 * then wins its id. A peer removing an entry removes it everywhere at the next exchange.
 */

export interface ExtensionList {
  hostId: string;
  now: number;
  entries: ExtensionEntry[];
}

export interface PeerExtension {
  entry: ExtensionEntry;
  /** The peer that published it. */
  from: string;
  /** Its dist is a directory on this host too (only changes the reason shown). */
  installed: boolean;
}

export interface ExtensionPeer {
  readonly id: string;
  extensions(): Promise<ExtensionList>;
  /** Hand the peer this host's list now (it stores it under the caller the mesh verified). */
  notify(list: ExtensionList): Promise<void>;
}

export interface ExtensionSyncOptions {
  hostId: string;
  /** `<state root>/mesh-extensions.json`: the peers' last lists. */
  file: string;
  /** This host's own valid entries (server/extensions.ts readExtensions). */
  local: () => ExtensionEntry[];
  /** Every id on this host's list in any state: a peer's entry never takes one. Default: `local`'s. */
  listedIds?: () => readonly string[];
  /** server/extensions.ts validateExtension: a peer's entry is re-checked with the same rules. */
  validate: (raw: unknown) => { entry: ExtensionEntry } | { error: string };
  peers?: () => readonly ExtensionPeer[];
  /** The ids currently in peers.json: lists of removed peers are dropped. */
  peerIds?: () => readonly string[];
  enabled?: () => boolean;
  now?: () => number;
}

type Stored = Record<string, { at: number; entries: ExtensionEntry[] }>;

/** After the manifest's watch starts, when the list is compared with the one read before it. */
const SETTLE_CHECKS_MS = [50, 500];

const isDir = (p: string | undefined) => {
  if (!p) return false;
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export class ExtensionSync {
  private lists: Stored | null = null;
  private readonly peerState = new Map<string, { state: "ok" | "error"; at: number; error?: string }>();
  private readonly now: () => number;
  /** Per peer, the newest pull started: an older pull that answers later never overwrites it. */
  private readonly pullSeq = new Map<string, number>();

  constructor(private readonly opts: ExtensionSyncOptions) {
    this.now = opts.now ?? Date.now;
  }

  private get enabled(): boolean {
    return this.opts.enabled?.() ?? true;
  }

  private load(): Stored {
    if (this.lists) return this.lists;
    this.lists = {};
    try {
      const raw = JSON.parse(readFileSync(this.opts.file, "utf8")) as { version?: unknown; peers?: Record<string, { at?: unknown; entries?: unknown }> };
      if (raw.version === 1 && raw.peers && typeof raw.peers === "object") {
        for (const [id, v] of Object.entries(raw.peers)) {
          if (typeof v?.at === "number" && Array.isArray(v.entries)) this.lists[id] = { at: v.at, entries: this.clean(v.entries) };
        }
      }
    } catch {
      // none yet
    }
    return this.lists;
  }

  private clean(raw: unknown[]): ExtensionEntry[] {
    const out: ExtensionEntry[] = [];
    const seen = new Set<string>();
    for (const r of raw) {
      const v = this.opts.validate(r);
      if ("entry" in v && !seen.has(v.entry.id)) {
        seen.add(v.entry.id);
        out.push(v.entry);
      }
    }
    return out;
  }

  /** What this host publishes: its own entries only (a peer's are that peer's to publish). */
  published(): ExtensionList {
    return { hostId: this.opts.hostId, now: this.now(), entries: this.enabled ? this.opts.local() : [] };
  }

  async syncWith(peer: ExtensionPeer): Promise<void> {
    if (!this.enabled) return;
    const seq = (this.pullSeq.get(peer.id) ?? 0) + 1;
    this.pullSeq.set(peer.id, seq);
    try {
      const got = await peer.extensions();
      if (this.pullSeq.get(peer.id) !== seq) return;
      this.store(peer.id, got);
      this.peerState.set(peer.id, { state: "ok", at: this.now() });
    } catch (e) {
      if (this.pullSeq.get(peer.id) !== seq) return;
      this.peerState.set(peer.id, { state: "error", at: this.now(), error: (e as Error).message });
    }
  }

  /** A peer's list, pulled or pushed; `from` is the mesh-verified caller, never a field of the body. */
  private store(from: string, got: Partial<ExtensionList> | null | undefined): void {
    const entries = Array.isArray(got?.entries) ? this.clean(got.entries) : [];
    const lists = this.load();
    const prev = lists[from];
    lists[from] = { at: this.now(), entries };
    if (JSON.stringify(prev?.entries) !== JSON.stringify(entries)) this.persist();
  }

  /** POST from a peer whose manifest changed. Off: ignored (and nothing is listed anyway). */
  receive(from: string, body: unknown): void {
    if (!this.enabled || !body || typeof body !== "object") return;
    this.store(from, body as Partial<ExtensionList>);
    this.peerState.set(from, { state: "ok", at: this.now() });
  }

  /** Tell every peer this host's list (after a local manifest change). */
  async notifyAll(): Promise<void> {
    if (!this.enabled) return;
    const list = this.published();
    await Promise.all((this.opts.peers?.() ?? []).map((p) => p.notify(list).catch(() => {})));
  }

  private watcher: FSWatcher | null = null;
  private debounce: NodeJS.Timeout | undefined;
  private settles: NodeJS.Timeout[] = [];

  /**
   * Watch this host's manifest (its folder: editors and installers replace files) and push the
   * new list to every peer shortly after it changes, as settings and themes do.
   */
  start(manifestPath: string, debounceMs = 500): void {
    if (this.watcher) return;
    const name = basename(manifestPath);
    const listed = () => JSON.stringify(this.published().entries);
    let seen = listed();
    const changed = () => {
      clearTimeout(this.debounce);
      this.debounce = setTimeout(() => {
        seen = listed();
        void this.notifyAll();
      }, debounceMs);
      this.debounce.unref?.();
    };
    try {
      this.watcher = watch(dirname(manifestPath), { persistent: false }, (_e, f) => {
        if (f !== null && f !== name) return;
        changed();
      });
      this.watcher.on("error", () => {});
    } catch {
      this.watcher = null; // no folder yet: peer-up and the reconcile still carry changes
      return;
    }
    // A new watch isn't live at once (on macOS, FSEvents misses writes in its first moments): an
    // edit made meanwhile is told from the list read before watching, and pushed as any other.
    for (const ms of SETTLE_CHECKS_MS) {
      const t = setTimeout(() => {
        if (this.watcher && listed() !== seen) changed();
      }, ms);
      t.unref?.();
      this.settles.push(t);
    }
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
    clearTimeout(this.debounce);
    for (const t of this.settles.splice(0)) clearTimeout(t);
  }

  async syncAll(): Promise<void> {
    await Promise.all((this.opts.peers?.() ?? []).map((p) => this.syncWith(p)));
  }

  private persist(): void {
    writeFileAtomic(this.opts.file, `${JSON.stringify({ version: 1, peers: this.lists }, null, 2)}\n`);
  }

  /**
   * The peers' entries this host lists, in peer-id order (the first peer to name an id keeps it),
   * leaving out ids this host has locally and peers no longer in peers.json. Off: none.
   */
  peerEntries(): PeerExtension[] {
    if (!this.enabled) return [];
    const lists = this.load();
    const current = this.opts.peerIds ? new Set(this.opts.peerIds()) : null;
    const taken = new Set(this.opts.listedIds?.() ?? this.opts.local().map((e) => e.id));
    const out: PeerExtension[] = [];
    for (const id of Object.keys(lists).sort()) {
      if (current && !current.has(id)) continue;
      for (const entry of lists[id]!.entries) {
        if (taken.has(entry.id)) continue;
        taken.add(entry.id);
        out.push({ entry, from: id, installed: isDir(entry.dist) });
      }
    }
    return out;
  }

  peers(): Record<string, { state: "ok" | "error"; at: number; error?: string }> {
    return Object.fromEntries(this.peerState);
  }
}
