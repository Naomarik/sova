// Run: pnpm test server/sessions-index-sources.test.ts
// Every way this server hears that a row changed, fired through its real path while the folders are watched (a feed
// connected, so rows are kept), with no safety net and no clock moving past a minute: the next listing equals a build
// of every row (listSessionsAfresh), shows the change, and builds again only the rows the source names (a store keyed
// by session id, a held chat's frames) or every row (a source any row may read). §app.session-list/listing-reuse.
//
// What no file date (mtime, size) can show, so a row reads it only through an event of this process, never through
// the build's stat checks: a held chat's state (busy, dialogs, model and mode; its `state` and `touched` frames), who
// has a chat on screen (trackViewer), merge readiness and merge-queue answers (sessionRowChanged, the queue's
// digest), the model runtime's context windows (compared per row), an org statechart step (listInputsMoved), a
// server-hosted tool's writes (a bump at its end), and a store another process writes without moving its file's
// (mtime, size). What a file date does show, with no event: a session file written or added (the watch, else the
// minute's stat sweep), a row store's file written by another process (sessions-index storesMoved: a stamp this
// process didn't leave), a chat home's records written by another process (homesGeneration), a job folder.
//
// Seen to fail in a scratch copy: with sessionIdsChanged naming no row, the first store case keeps its old row; with
// the remote handle's `state` frame naming no row, the busy case is never heard; with storesMoved taking no stamp as
// known, this process's own store writes read as another's and build every row.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ChatRuntimeMirror, ChatWireFrame, ChatWireType, FrameOf } from "../shared/chat-runtime-wire";
import type { SessionSummary } from "../shared/protocol";

const agentDir = mkdtempSync(join(tmpdir(), "sova-session-sources-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsRoot = join(agentDir, "sessions");
const sessionsDir = join(sessionsRoot, "--tmp-session-sources--");
const liveDir = join(sessionsRoot, "live");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(liveDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });

const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
after(() => {
  Date.now = realNow;
  rmSync(agentDir, { recursive: true, force: true });
});

const { LIST_REUSE_MS, keptStats, listSessions, listSessionsAfresh, listSessionsTracked, listStamps, trackSessionFiles } = await import("./sessions-index");
const { heardGeneration, sessionFileWritten, sessionsChanged } = await import("./list-generation");
const { SessionFeed } = await import("./session-feed");
const { watchFeedInputs } = await import("./session-feed-watch");
const { setArchived } = await import("./archived-sessions");
const { setSessionTitle } = await import("./session-titles");
const { markSeen, trackViewer } = await import("./seen");
const { setDraft } = await import("./drafts");
const { createGroup, assignSession } = await import("./session-groups");
const { setUserTags } = await import("./session-tags");
const { updateSignals } = await import("./signals-store");
const { readDecisionSettings, writeDecisionSettings } = await import("./decide-settings");
const { setSovaChatName } = await import("./sova-chat-names");
const { addWebSession } = await import("./web-sessions");
const { createRun } = await import("./playbook-runs/store");
const { stateRoot } = await import("./state-root");
const { canonicalPath } = await import("./paths");
const { RemoteChatHandle } = await import("./chat-handle-remote");
const { setChatRouter } = await import("./chat-handle");

let n = 0;
const uuid = () => `01234567-89ab-7cde-8f01-${String(++n).padStart(12, "0")}`;
const header = (id: string) => JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-09-27T00:00:00.000Z", cwd: "/tmp" });
const user = (text: string) => JSON.stringify({ type: "message", id: `m${++n}`, parentId: null, message: { role: "user", content: text } });
/** A chat with a message of the user's; `husk`: none yet (listed only for a draft, a card, a profile…). */
function session(name: string, opts: { husk?: boolean } = {}): { id: string; path: string } {
  const id = uuid();
  const path = canonicalPath(join(sessionsDir, `2026-09-27T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  writeFileSync(path, opts.husk ? `${header(id)}\n` : `${header(id)}\n${user(`hello from ${name}`)}\n`);
  return { id, path };
}
type Rows = SessionSummary[];
const byId = (rows: Rows, id: string) => rows.find((r) => r.id === id);
const until = async (what: string, ok: () => boolean) => {
  const t = realNow();
  while (!ok()) {
    if (realNow() - t > 10_000) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** A link the test drives for a chat in a process of its own (server/chat-handle-remote.ts). */
class FakeLink {
  isOpen = true;
  compatible = true;
  peerProto = 2;
  private handlers = new Map<string, ((f: unknown) => void)[]>();
  readonly closed: Promise<never> = new Promise(() => {});
  on<T extends ChatWireType>(t: T, fn: (f: FrameOf<T>) => void): () => void {
    this.handlers.set(t, [...(this.handlers.get(t) ?? []), fn as (f: unknown) => void]);
    return () => {};
  }
  send(_f: ChatWireFrame): boolean {
    return true;
  }
  deliver(f: ChatWireFrame): void {
    for (const fn of this.handlers.get(f.t) ?? []) fn(f);
  }
  close(): void {}
}
const handles = new Map<string, InstanceType<typeof RemoteChatHandle>>();
setChatRouter({ ready: async () => {}, get: (p) => handles.get(p), all: () => [...handles.values()], acquire: async () => assert.fail("no chat is opened here"), close: async () => false });
const mirror = (o: Partial<ChatRuntimeMirror>): ChatRuntimeMirror => ({ sessionId: "sid", special: null, closed: false, running: false, dialogs: [], ...o }) as unknown as ChatRuntimeMirror;
function held(path: string): FakeLink {
  const link = new FakeLink();
  handles.set(path, new RemoteChatHandle(path, path, { unit: "u", pid: 1 }, link as never, mirror({}), 1));
  return link;
}

/** The feed as the server wires it: the file tracker and the folder and live-record watch, no safety net within the test. */
function connect() {
  const feed = new SessionFeed({
    list: (opts) => listSessionsTracked(opts),
    stamps: listStamps,
    debounceMs: 0,
    minGapMs: 0,
    intervalMs: 1_000_000,
    watch: (changed) => {
      const tracked = trackSessionFiles();
      const off = watchFeedInputs(changed, { sessionsDir: sessionsRoot, liveDir, roots: () => [], liveCheckMs: 100, files: tracked.note });
      return () => {
        off();
        tracked.stop();
      };
    },
  });
  const leave = feed.add(() => {});
  return { feed, stop: () => leave() };
}

/** Stores dated back past their settling time, as any store is a while after its last write. */
const settleStores = () => {
  const t = new Date(realNow() - 10_000);
  for (const f of readdirSync(stateRoot())) if (f.endsWith(".json")) utimesSync(join(stateRoot(), f), t, t);
};

const plain = session("plain");
const other = session("other");
const husk = session("husk", { husk: true });
const huskCard = session("husk with a card", { husk: true });
const busy = session("held in a process");
const elsewhere = session("renamed elsewhere");
session("bystander two");
const busyLink = held(busy.path);

const pastTheSecond = () => {
  skew += LIST_REUSE_MS + 1;
};

interface Source {
  name: string;
  /** Fired through its real path. */
  fire: () => void;
  /** What the change shows on its row(s). */
  shows: (rows: Rows) => boolean;
  /** Rows built again: the rows it names, or "all" for a source every row may read. */
  builds: number | "all";
  /** Nothing in this process hears it: the next build that runs for any other reason finds it by its stat. */
  unheard?: true;
}

const sources: Source[] = [
  { name: "rename (titles store)", fire: () => void setSessionTitle(plain.id, "Its own name"), shows: (r) => byId(r, plain.id)?.title === "Its own name", builds: 1 },
  { name: "archive (archived store)", fire: () => setArchived(other.id, true), shows: (r) => byId(r, other.id)?.archived === true, builds: 1 },
  { name: "unarchive", fire: () => setArchived(other.id, false), shows: (r) => byId(r, other.id)?.archived === false, builds: 1 },
  { name: "seen mark (seen store)", fire: () => markSeen(plain.id, realNow() + 5_000), shows: (r) => (byId(r, plain.id)?.seenAt ?? 0) > realNow(), builds: 1 },
  {
    name: "a pane on screen (viewers, seen store)",
    fire: () => trackViewer(other.id, 1),
    shows: (r) => byId(r, other.id)?.seenAt !== undefined,
    builds: 1,
  },
  { name: "a draft in a chat with no message yet (drafts store)", fire: () => setDraft(husk.id, "half a thought"), shows: (r) => byId(r, husk.id)?.hasDraft === true, builds: 1 },
  {
    name: "a group assignment (groups store)",
    fire: () => {
      const g = createGroup("Sources");
      assert.ok(g.ok);
      assignSession(plain.id, g.group.id);
    },
    shows: (r) => !!byId(r, plain.id)?.groupId,
    builds: 1,
  },
  { name: "tags (tags store)", fire: () => void setUserTags(other.id, ["picked"]), shows: (r) => byId(r, other.id)?.tags?.user?.[0] === "picked", builds: 1 },
  {
    name: "an attention signal (signals store)",
    fire: () =>
      updateSignals((d) => {
        d.sessions[plain.id] = { turnId: "t1", replyAt: realNow(), at: realNow(), provider: "pi", model: "m", schema: 3, answers: { asks_user: { type: "boolean", p: 0.95 } } } as never;
      }),
    shows: (r) => !!byId(r, plain.id)?.signals,
    builds: 1,
  },
  { name: "a Sova name (names store)", fire: () => void setSovaChatName(other.id, "release", "Release v9"), shows: (r) => byId(r, other.id)?.title === "Release v9", builds: 1 },
  { name: "a web session (origin store)", fire: () => addWebSession(plain.id), shows: (r) => byId(r, plain.id)?.origin === "web", builds: 1 },
  {
    name: "a playbook card shown in a chat (playbook runs)",
    fire: () =>
      void createRun({
        playbook: { source: "sova", id: "ab-cycle", dir: "/pb/ab-cycle", entry: "PLAYBOOK.md", title: "A/B cycle" },
        cwd: "/tmp",
        shownIn: { id: huskCard.id, path: huskCard.path },
        initial: { choices: {}, origins: {} },
      }),
    shows: (r) => byId(r, huskCard.id)?.draftPreview === "Playbook: A/B cycle",
    builds: 1,
  },
  {
    name: "a held chat's state frame (busy)",
    fire: () => busyLink.deliver({ t: "state", mirror: mirror({ running: true }) } as never),
    shows: (r) => byId(r, busy.id)?.busy === true,
    builds: 1,
  },
  {
    name: "a held chat's touched frame (its process bumped)",
    fire: () => {
      // What the chat's process changed reaches the server as `touched` alone here: its row reads it again.
      handles.get(busy.path)!.mirror = mirror({ running: false });
      busyLink.deliver({ t: "touched" } as never);
    },
    shows: (r) => byId(r, busy.id)?.busy === false,
    builds: 1,
  },
  {
    name: "another process writing a row store (titles file)",
    fire: () => {
      writeFileSync(join(stateRoot(), "session-titles.json"), JSON.stringify({ titles: { [elsewhere.id]: { title: "From elsewhere", by: "user" } } }));
      // Settled by the clock: within 2 s of a write a store is read again at every build anyway.
      skew += 3_000;
    },
    shows: (r) => byId(r, elsewhere.id)?.title === "From elsewhere",
    builds: "all",
    unheard: true,
  },
  {
    name: "the Decisions settings (every row reads them)",
    fire: () => {
      const d = readDecisionSettings();
      writeDecisionSettings({ ...d, features: { ...d.features, attention: !d.features.attention } });
    },
    shows: () => true,
    builds: "all",
  },
  { name: "a bump of every row (sessionsChanged)", fire: () => sessionsChanged(), shows: () => true, builds: "all" },
];

test("each source, fired through its real path, shows in the next listing as a build of every row would, building only what it names", async () => {
  // Attention on, so a signal shows on its row.
  const d = readDecisionSettings();
  writeDecisionSettings({ ...d, features: { ...d.features, attention: true } });
  const { feed, stop } = connect();
  try {
    for (const s of sources) {
      settleStores();
      sessionsChanged();
      pastTheSecond();
      await listSessions();
      await feed.idle();
      const before = await listSessions();
      const total = before.length;
      const built = keptStats.rowsBuilt;
      const ages = keptStats.misses["age"] ?? 0;
      const heard = heardGeneration();
      s.fire();
      // Unheard: any later build finds it (here one a session file this server wrote starts), never a clock.
      if (s.unheard) sessionFileWritten();
      await until(`${s.name} to be heard`, () => heardGeneration() > heard);
      await feed.idle();
      pastTheSecond();
      const got = await listSessions();
      await feed.idle();
      const rebuilt = keptStats.rowsBuilt - built;
      assert.ok(s.shows(got), `${s.name}: shows in the next listing`);
      assert.equal(keptStats.misses["age"] ?? 0, ages, `${s.name}: no row is built again for its age`);
      if (s.builds === "all") assert.ok(rebuilt >= total, `${s.name}: every row is built again (${rebuilt} of ${total})`);
      else assert.equal(rebuilt, s.builds, `${s.name}: only the rows it names are built again`);
      assert.deepEqual(got, await listSessionsAfresh(), `${s.name}: the next listing is a build of every row's`);
    }
  } finally {
    await feed.idle();
    stop();
  }
});

test("with nothing heard, a minute's builds keep every row: none is built again for its age", async () => {
  const { feed, stop } = connect();
  try {
    settleStores();
    sessionsChanged();
    await listSessions();
    await feed.idle();
    const built = keptStats.rowsBuilt;
    for (let i = 0; i < 3; i++) {
      skew += 61_000;
      // A build that keeps rows (the generation moves, nothing a row reads does), as the feed's safety net runs.
      feed.nudge(0);
      await feed.idle();
      await listSessions();
    }
    assert.equal(keptStats.rowsBuilt - built, 0, "no row built again in 3 minutes with nothing changed");
    appendFileSync(plain.path, `${user("one more")}\n`);
    const heard = heardGeneration();
    await until("the write to be heard", () => heardGeneration() > heard);
    await feed.idle();
    assert.equal(keptStats.rowsBuilt - built, 1, "a write builds its own row");
  } finally {
    await feed.idle();
    stop();
  }
});
