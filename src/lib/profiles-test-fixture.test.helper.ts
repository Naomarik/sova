// A small fake profiles server for the screen's unit tests (never shipped): a listing in memory, the three write
// routes answering with the listing, and the requests recorded.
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

export function listingFixture(init: Partial<ProfilesListing> = {}) {
  let current = listingOf(init);
  let library: Record<string, any> = { mine: JSON.parse(JSON.stringify(BASE_HELPER)), other: JSON.parse(JSON.stringify(BASE_HELPER)) };
  const requests: { method: string; path: string; body?: unknown }[] = [];
  let failNext: { path: string; status: number; error: string } | null = null;
  const json = (v: unknown, status = 200) => Response.json(v, { status });
  const transport: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, path, ...(body !== undefined ? { body } : {}) });
    if (failNext && path.startsWith(failNext.path) && method !== "GET") {
      const f = failNext;
      failNext = null;
      return json({ error: f.error }, f.status);
    }
    const url = new URL(`http://x${path}`);
    if (method === "GET" && url.pathname === "/api/profiles") return json(current);
    if (method === "GET" && url.pathname === "/api/settings/subagents") return json({ settings: { version: 1, profiles: [] }, default: "off", template: current.template, profiles: [], current: { id: null, name: "", source: "pick" }, file: "/home/u/.pi/agent/subagent-profiles.json" });
    if (method === "POST" && url.pathname === "/api/profiles/mine") {
      const b = body as { key?: string; name: string; helpers?: unknown; model?: string | null; thinking?: string | null; starts?: unknown };
      const key = b.key ?? "user:new";
      const joined = clone(current.joined ?? []) as any[];
      let row = joined.find((j) => j.key === key);
      if (!row) {
        row = { key, id: key.replace(/^user:/, ""), kind: "pair", group: "yours", name: b.name, libraryId: key, footprint: "Sonnet 5.5", providers: ["claude"], helperRoles: 1 };
        joined.push(row);
        if (b.helpers) library[row.libraryId] = clone(b.helpers);
      }
      row.name = b.name;
      if (b.model !== undefined) row.session = { ...(row.session ?? { label: b.name, key }), model: b.model, thinking: b.thinking ?? undefined };
      current = { ...current, joined: joined as never };
      return json({ ...current, savedKey: key } as ProfileWriteAnswer);
    }
    if (method === "POST" && url.pathname === "/api/profiles/mine/delete") {
      const b = body as { key: string };
      const joined = (current.joined ?? []).filter((j) => j.key !== b.key);
      current = { ...current, joined: joined as never };
      return json(current as ProfileWriteAnswer);
    }
    if (method === "POST" && url.pathname === "/api/profiles/hidden") {
      const b = body as { key: string; hidden: boolean };
      const hidden = new Set(current.hidden ?? []);
      if (b.hidden) hidden.add(b.key);
      else hidden.delete(b.key);
      current = { ...current, hidden: [...hidden] };
      return json(current);
    }
    if (method === "PUT" && url.pathname === "/api/profiles/default") {
      const b = body as { key: string };
      const row = (current.joined ?? []).find((j) => j.key === b.key);
      current = { ...current, defaultProfile: { key: b.key, id: row?.id ?? b.key, name: row?.name ?? b.key, chosen: true } };
      return json(current as ProfileWriteAnswer);
    }
    return json({ error: "no route" }, 404);
  };
  return {
    transport,
    requests,
    listing: () => current,
    library: () => library,
    failOnce: (path: string, status: number, error: string) => void (failNext = { path, status, error }),
  };
}
