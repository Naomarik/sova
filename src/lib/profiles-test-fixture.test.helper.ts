// A small fake profiles server for the screen's unit tests (never shipped): a listing in memory, the screen's
// read routes (profiles, library, delegate, team, web settings, models), the write routes answering with the
// listing, and the requests recorded.
import type { ProfilesListing, ProfileWriteAnswer } from "../../shared/profiles";
import type { Transport } from "../../shared/settings-kit";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const BASE_HELPER = {
  delegate: {
    planning: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null },
    investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "medium" }, fallback: null },
    routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
    complex: { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null },
  },
  teams: {
    coordinator: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null, role: "Coordinator", instructions: "" },
    monitor: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null, role: "Monitor", instructions: "", contextPct: 80, everyMinutes: 5, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 30 } },
    handover: { retireTimeoutMinutes: 10 },
  },
  members: null,
  specWriter: null,
  reviewer: null,
};

export const OPTIONS = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      efforts: ["low", "medium", "high"],
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["high"] },
      ],
    },
    {
      id: "pi",
      label: "pi",
      efforts: ["low", "medium", "high"],
      models: [{ id: "zai/glm-5.3", name: "glm-5.3", efforts: ["low", "medium", "high"] }],
    },
  ],
};
const MODELS = [{ ref: "claude-code-cli/claude-sonnet-5-5", provider: "claude-code-cli", id: "claude-sonnet-5-5", name: "Sonnet 5.5", thinkingLevels: ["low", "medium", "high"] }];
const WEB = { experimental: {}, alignment: { review: false }, storage: { chatHomes: true }, teamBriefing: { on: false, mode: "auto" } };
const DELEGATE = { settings: {}, defaults: {}, profiles: [], backends: OPTIONS.backends, file: "/home/u/.pi/agent/delegate.json" };
const TEAM = { settings: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } }, defaults: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } }, stored: false, backends: OPTIONS.backends, file: "/home/u/.pi/agent/team-defaults.json" };

export function listingOf(over: Partial<ProfilesListing> = {}): ProfilesListing {
  const mine = {
    key: "user:mine",
    id: "mine",
    kind: "pair",
    group: "yours",
    name: "Mine",
    libraryId: "mine",
    library: { id: "mine", name: "Mine", ...BASE_HELPER },
    footprint: "Sonnet 5.5",
    providers: ["claude"],
    helperRoles: 1,
  };
  const other = { ...mine, key: "user:other", id: "other", name: "Other", libraryId: "other", library: { id: "other", name: "Other", ...BASE_HELPER } };
  return {
    builtins: [],
    yours: [],
    yoursFile: "/home/u/.pi/agent/sova/session-profiles.json",
    project: { state: "none", profiles: [] },
    problems: [],
    hidden: [],
    running: {},
    joined: [mine, other] as never,
    defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: true },
    library: { file: "/home/u/.pi/agent/subagent-profiles.json" },
    template: {
      delegate: {
        planning: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
        investigation: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
        routine: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
        complex: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
      },
      teams: null,
      members: null,
      specWriter: null,
      reviewer: null,
    },
    ...over,
  } as ProfilesListing;
}

/** A built-in profile row as the server lists it (both halves), for first-change tests. */
export function builtinOf(over: Record<string, unknown> = {}) {
  return {
    key: "sova:balanced",
    id: "balanced",
    kind: "builtin",
    group: "builtin",
    name: "Balanced",
    libraryId: "balanced",
    library: { id: "balanced", name: "Balanced", ...clone(BASE_HELPER) },
    session: {
      id: "balanced",
      label: "Balanced",
      icon: "grid",
      description: "",
      remove: [],
      grant: [],
      singleton: false,
      limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 },
      overseerMayStart: false,
      mode: "normal",
      minorModes: ["align"],
      model: "claude-code-cli/claude-sonnet-5-5",
      thinking: "low",
      source: "sova",
      key: "sova:balanced",
    },
    footprint: "Sonnet 5.5 + glm-5.3",
    providers: ["claude", "pi"],
    helperRoles: 4,
    ...over,
  };
}

export function listingFixture(init: Partial<ProfilesListing> = {}) {
  let current = listingOf(init);
  /** Every built-in row ever listed (kept for a reset after a copy replaced it). */
  const builtins = new Map<string, any>();
  for (const r of current.joined ?? ([] as any[])) if ((r as any).group === "builtin") builtins.set((r as any).key, clone(r));
  const libs: Record<string, any> = {};
  for (const r of current.joined ?? ([] as any[])) {
    const row = r as any;
    if (row.library) libs[row.libraryId ?? row.library.id] = clone(row.library);
  }
  let libraryExtra: Record<string, unknown> = {};
  const requests: { method: string; path: string; body?: unknown }[] = [];
  let failNext: { path: string; status: number; error: string; methods?: string } | null = null;
  let failRead: { path: string } | null = null;
  let failNet: { path: string } | null = null;
  let seq = 0;
  const json = (v: unknown, status = 200) => Response.json(v, { status });
  const libraryInfo = () => ({
    settings: { version: 1, profiles: [] },
    default: "off",
    template: current.template,
    profiles: Object.entries(libs).map(([id, h]) => ({ id, name: id, ...h })),
    current: { id: "mine", name: "Mine", source: "pick" },
    file: "/home/u/.pi/agent/subagent-profiles.json",
    ...libraryExtra,
  });
  const transport: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, path, ...(body !== undefined ? { body } : {}) });
    if (failRead && method === "GET" && path.startsWith(failRead.path)) {
      const f = failRead;
      failRead = null;
      throw new TypeError("Failed to fetch");
    }
    if (failNet && method !== "GET" && path.startsWith(failNet.path)) {
      const f = failNet;
      failNet = null;
      throw new TypeError("Failed to fetch");
    }
    if (failNext && path.startsWith(failNext.path) && method !== "GET") {
      const f = failNext;
      failNext = null;
      return json({ error: f.error }, f.status);
    }
    const url = new URL(`http://x${path}`);
    const pathname = url.pathname;
    if (method === "GET" && pathname === "/api/profiles") return json(current);
    if (method === "GET" && pathname === "/api/settings/subagents") return json(libraryInfo());
    if (method === "GET" && pathname === "/api/settings/delegate/options") return json(OPTIONS);
    if (method === "GET" && pathname === "/api/settings/delegate") return json(DELEGATE);
    if (method === "GET" && pathname === "/api/settings/team") return json(TEAM);
    if (method === "GET" && pathname === "/api/settings") return json(WEB);
    if (method === "GET" && pathname === "/api/models") return json(MODELS);
    if (method === "GET" && pathname === "/api/settings/models") return json({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] });
    if (method === "POST" && pathname === "/api/profiles/mine") {
      const b = body as { key?: string; name: string; helpers?: any; model?: string | null; thinking?: string | null; starts?: any };
      const joined = clone(current.joined ?? []) as any[];
      if (b.key) {
        const row = joined.find((j) => j.key === b.key);
        if (!row) return json({ error: "That profile isn't here anymore." }, 404);
        row.name = b.name;
        if (b.starts !== undefined) row.session = { ...(row.session ?? { id: row.id, label: b.name, icon: "grid", source: "user", key: row.key }), ...b.starts };
        if (b.model !== undefined) row.session = { ...(row.session ?? {}), model: b.model };
        if (b.thinking !== undefined) row.session = { ...(row.session ?? {}), thinking: b.thinking ?? undefined };
        if (row.libraryId && b.helpers) libs[row.libraryId] = { ...clone(b.helpers), id: row.libraryId, name: row.name };
        current = { ...current, joined: joined as never };
        return json({ ...current, savedKey: b.key } as ProfileWriteAnswer);
      }
      const builtin = joined.find((j) => j.group === "builtin" && j.name.toLowerCase() === b.name.toLowerCase());
      const id = builtin?.id ?? (seq++ === 0 ? "new" : `new${seq}`);
      const key = `user:${id}`;
      const libId = id;
      if (b.helpers) libs[libId] = { ...clone(b.helpers), id: libId, name: b.name };
      const row: any = {
        key,
        id,
        kind: "pair",
        group: "yours",
        name: b.name,
        libraryId: libId,
        library: { id: libId, name: b.name, ...clone(b.helpers ?? BASE_HELPER) },
        footprint: "Sonnet 5.5",
        providers: ["claude"],
        helperRoles: 1,
        ...(builtin ? { replaces: builtin.key } : {}),
        session: {
          id,
          label: b.name,
          icon: "grid",
          description: "",
          remove: [],
          grant: [],
          singleton: false,
          limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 },
          overseerMayStart: false,
          source: "user",
          key,
          ...(b.starts ?? {}),
          ...(b.model !== undefined ? { model: b.model ?? undefined } : {}),
          ...(b.thinking ? { thinking: b.thinking } : {}),
        },
      };
      const nextJoined = [...joined.filter((j) => j.key !== builtin?.key && j.key !== key), row];
      const beforeDefault = current.defaultProfile;
      let defaultProfile: typeof beforeDefault = beforeDefault;
      if (builtin && beforeDefault && beforeDefault.key === builtin.key) defaultProfile = { key, id, name: b.name, chosen: beforeDefault.chosen };
      current = { ...current, joined: nextJoined as never, ...(defaultProfile ? { defaultProfile } : {}) };
      return json({ ...current, savedKey: key } as ProfileWriteAnswer);
    }
    if (method === "POST" && pathname === "/api/profiles/mine/delete") {
      const b = body as { key: string; reset?: boolean };
      const joined = (current.joined ?? []) as any[];
      const row = joined.find((j) => j.key === b.key);
      let next = joined.filter((j) => j.key !== b.key);
      if (b.reset && row?.replaces && builtins.has(row.replaces)) next = [...next, clone(builtins.get(row.replaces))];
      current = { ...current, joined: next as never };
      return json(current as ProfileWriteAnswer);
    }
    if (method === "POST" && pathname === "/api/profiles/hidden") {
      const b = body as { key: string; hidden: boolean };
      const hidden = new Set(current.hidden ?? []);
      if (b.hidden) hidden.add(b.key);
      else hidden.delete(b.key);
      current = { ...current, hidden: [...hidden] };
      return json(current);
    }
    if (method === "POST" && pathname === "/api/profiles/approve") {
      const b = body as { id: string; grant: string[]; overseerMayStart: boolean };
      const joined = (current.joined ?? []) as any[];
      const row = joined.find((j) => j.id === b.id && j.group === "project");
      if (row) row.approval = "approved";
      current = { ...current, joined: joined as never };
      return json(current);
    }
    if (method === "PUT" && pathname === "/api/profiles/default") {
      const b = body as { key: string };
      const row = [...((current.joined ?? []) as any[]), ...builtins.values()].find((j) => j.key === b.key) ?? [...((current.joined ?? []) as any[])].find((j) => j.id === b.key);
      current = { ...current, defaultProfile: { key: row?.key ?? b.key, id: row?.id ?? b.key, name: row?.name ?? b.key, chosen: true } };
      return json(current as ProfileWriteAnswer);
    }
    if (method === "POST" && pathname === "/api/settings/subagents/restore") {
      libraryExtra = {};
      return json(libraryInfo());
    }
    return json({ error: "no route" }, 404);
  };
  return {
    transport,
    requests,
    listing: () => current,
    library: () => libs,
    failOnce: (path: string, status: number, error: string) => void (failNext = { path, status, error }),
    failReadOnce: (path: string) => void (failRead = { path }),
    failWriteNetworkOnce: (path: string) => void (failNet = { path }),
    setLibraryExtra: (extra: Record<string, unknown>) => void (libraryExtra = extra),
    setListing: (next: Partial<ProfilesListing>) => void (current = { ...current, ...next }),
  };
}
