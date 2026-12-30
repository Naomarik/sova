import type { AgentCpuState } from "../../../shared/agent-cpu";
import { BRANCH_RULE } from "../../../shared/branch-name";
import { problemOf } from "../../../shared/form-rules";
import type { ContextApprovalSetting } from "../../../shared/approvals";
import type { EndReviewInfo, TeamBriefingModeInfo, UpdatesSettings, UpdatesState, WebSettings } from "../../../shared/protocol";
import { GENERAL } from "../../../shared/settings/general";
import type { FormRead, FormSpec, FormStatus, PartSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import type { ScreenFormOptions } from "../settings-kit/form";
import { announce } from "../ui-state";
import { savedLine } from "../agent-cpu";
import { agentCpuInfo, noteAgentCpu } from "../general-state";
import { readRecentCount, setRecentCount } from "../recent";
import { readRowHoverCard, setRowHoverCard } from "../row-hover-card";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";
import { readShowSummaries, setShowSummaries } from "../summary-line";
import { releaseChoices, setUpdatesState, updatesState } from "../updates";
import { readStoredCompressWork, setCompressWork } from "../work-compression";

/** The Branch part of Settings → General's Update from: a branch name git takes. */
export const BRANCH_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "branch-name",
  label: "Branch",
  kind: "text",
  rule: { kind: "custom", label: "Branch", issue: (raw) => (!raw ? "Name the branch." : /\s|\.\.|^[-/]|[~^:?*[\\]/.test(raw) ? `${raw} isn't a branch name git takes.` : null) },
  read: (w) => (w?.kind === "branch" ? (w.branch ?? "") : ""),
  toValue: (_, branch) => ({ kind: "branch", branch }),
};

/** The Release part of Settings → General's Update from: its choices come at render time from the page's release-choices view (Kit 67). */
export const TAG_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "tag",
  label: "Release",
  kind: "choice",
  choices: [],
  choicesFrom: "release-choices",
  read: (w) => (w?.kind === "release" && w.tag ? w.tag : undefined),
  toValue: (_, tag) => ({ kind: "release", tag }),
};

/**
 * The release list as dynamic choices (Kit 67): the live listed releases this copy can hold, in the list's order,
 * with releaseOptionLabel's words; none while the list is unread, failed or empty. A stored tag outside it is drawn
 * by ChoiceFromRow as its own raw, selected #outside option.
 */
export const releaseTagChoices = (): { value: string; label: string }[] => {
  const list = updatesState()?.releases;
  if (!list || list.error || list.releases.length === 0) return [];
  return releaseChoices(list.releases, "")
    .filter((r) => !r.disabled)
    .map((r) => ({ value: r.tag, label: r.label }));
};

/** The PUT body of Settings → General's Updates form: holding a release saves Upgrade automatically off, whatever the switch held. */
export const updatesBodyOf = (next: Values<UpdatesIds>): UpdatesSettings => ({
  source: next["general.update-source"] as UpdatesSettings["source"],
  autoCheck: next["general.auto-check"],
  autoUpgrade: next["general.update-source"].kind === "release" ? false : next["general.auto-upgrade"],
});

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(GENERAL);

/** Sova's own settings file (the `web` store): General's Chat homes switch rides its `storage` part. */
const WEB = "/api/settings";
const CONTEXT = "/api/settings/context-approval";
const CPU = "/api/settings/agent-cpu";
const UPDATES = "/api/updates";
const UPDATES_SETTINGS = "/api/updates/settings";
const TEAM_BRIEFING_MODE = "/api/settings/team-briefing-mode";
const END_REVIEW = "/api/settings/end-review";

// ---- Sidebar and transcript: this browser's four preferences (immediate; localStorage only, no server) ----------

type BrowserIds = "general.recent-count" | "general.compress-work" | "general.summary-line" | "general.hover-details";

const browserValues = (): Values<BrowserIds> => ({
  "general.recent-count": readRecentCount(),
  "general.compress-work": readStoredCompressWork(),
  "general.summary-line": readShowSummaries(),
  "general.hover-details": readRowHoverCard(),
});

/** What the browser stores hold now: the form's read (fresh from storage on every call). */
async function readBrowser(): Promise<FormRead<BrowserIds>> {
  return { values: browserValues() };
}

/**
 * Writes the browser preferences changed, at once. A value the declared rule refuses is refused in the rule's own
 * words (the same the box says under it), never clamped into storage: the box repairs on leaving, not the store.
 */
async function writeBrowser(_t: Transport, next: Values<BrowserIds>, fresh: FormRead<BrowserIds>): Promise<WriteAnswer<BrowserIds>> {
  const ids = Object.keys(next) as BrowserIds[];
  for (const id of ids) {
    const decl = GENERAL[id];
    if (decl.kind === "number" && decl.rule) {
      const check = problemOf(decl.rule, next[id]);
      if (check) return { ok: false, outcome: "refused", message: check, setting: id, partial: false, status: 400 };
    }
  }
  for (const id of ids) {
    if (next[id] === fresh.values[id]) continue;
    if (id === "general.recent-count") setRecentCount(next[id]);
    else if (id === "general.compress-work") setCompressWork(next[id] as boolean);
    else if (id === "general.summary-line") setShowSummaries(next[id] as boolean);
    else if (id === "general.hover-details") setRowHoverCard(next[id] as boolean);
  }
  return { ok: true, read: { values: browserValues() } };
}

/** Sidebar and transcript's four browser preferences: one immediate form over localStorage, never staged. */
export const BROWSER_FORM: FormSpec<BrowserIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "Sidebar and transcript",
  save: "immediate",
  settings: ["general.recent-count", "general.compress-work", "general.summary-line", "general.hover-details"],
  read: readBrowser,
  write: writeBrowser,
};

// ---- New chats: Chat homes (the web store's storage.chatHomes) ------------------------------------------------

type ChatIds = "general.chat-homes";

const chatValues = (s: WebSettings): Values<ChatIds> => ({ "general.chat-homes": s.storage?.chatHomes !== false });

/** Chat homes, saved immediately through PUT /api/settings with its storage part (today's save). */
export const CHAT_HOMES_FORM: FormSpec<ChatIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "Chat homes",
  save: "immediate",
  settings: ["general.chat-homes"],
  read: async (t) => ({ values: chatValues(await readRoute<WebSettings>(t, WEB)) }),
  async write(t, next) {
    const a = await route<WebSettings>(t, WEB, { method: "PUT", body: { storage: { chatHomes: next["general.chat-homes"] } } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    return { ok: true, read: { values: chatValues(a.body) } };
  },
};

// ---- New chats: Context files and skills (context-approval.json) ---------------------------------------------

type ContextIds = "general.context-approval";

const contextValues = (s: ContextApprovalSetting): Values<ContextIds> => ({ "general.context-approval": s.allowWithoutAsking });

/** New context files and skills start on, saved immediately through PUT /api/settings/context-approval. */
export const CONTEXT_FORM: FormSpec<ContextIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "Context files and skills",
  save: "immediate",
  settings: ["general.context-approval"],
  read: async (t) => ({ values: contextValues(await readRoute<ContextApprovalSetting>(t, CONTEXT)) }),
  async write(t, next) {
    const a = await route<ContextApprovalSetting>(t, CONTEXT, { method: "PUT", body: { allowWithoutAsking: next["general.context-approval"] } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    return { ok: true, read: { values: contextValues(a.body) } };
  },
};

// ---- Agents' CPU (agent-cpu.json) ---------------------------------------------------------------------------

type CpuIds = "general.agent-cpu";

/** What a successful Agents' CPU save announces (the screen's one live region): the accepted ceiling, or every core. */
export function announceCpuSaved(s: Pick<AgentCpuState, "maxCores" | "cores">): void {
  announce(savedLine(s));
}

/** Agents' CPU, saved at once: the switch and the number are the one declared setting (null = no ceiling). */
export const AGENT_CPU_FORM: FormSpec<CpuIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "Agents' CPU",
  save: "immediate",
  settings: ["general.agent-cpu"],
  read: async (t) => {
    const s = await readRoute<AgentCpuState>(t, CPU);
    noteAgentCpu(s);
    return { values: { "general.agent-cpu": s.maxCores } };
  },
  async write(t, next) {
    const a = await route<AgentCpuState>(t, CPU, { method: "PUT", body: { maxCores: next["general.agent-cpu"] } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    noteAgentCpu(a.body);
    announceCpuSaved(a.body);
    return { ok: true, read: { values: { "general.agent-cpu": a.body.maxCores } } };
  },
};

// ---- Updates: the screen's one staged form (updates.json) ---------------------------------------------------

type UpdatesIds = "general.update-source" | "general.auto-check" | "general.auto-upgrade";

const updateValues = (s: UpdatesSettings): Values<UpdatesIds> => ({
  "general.update-source": s.source as Values<UpdatesIds>["general.update-source"],
  "general.auto-check": s.autoCheck,
  "general.auto-upgrade": s.autoUpgrade,
});

/**
 * Updates: Update from, Check for updates automatically and Upgrade automatically, staged and written whole by the
 * dialog's Save Changes (today's updates-draft.ts). Holding a release saves Upgrade automatically off, whatever the
 * switch held before. A branch name is checked by the branch rule before Save; a release needs one chosen. The answer
 * (GET /api/updates, PUT /api/updates/settings) is also what the app knows of updates now.
 */
export const UPDATES_FORM: FormSpec<UpdatesIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "Updates",
  save: "staged",
  settings: ["general.update-source", "general.auto-check", "general.auto-upgrade"],
  read: async (t) => {
    const st = await readRoute<UpdatesState>(t, UPDATES);
    setUpdatesState(st);
    return { values: updateValues(st.settings) };
  },
  async write(t, next, fresh) {
    const was = fresh.values;
    const source = next["general.update-source"];
    const autoUpgrade = source.kind === "release" ? false : next["general.auto-upgrade"];
    const changed =
      source.kind !== was["general.update-source"].kind ||
      (source.kind === "branch" && (was["general.update-source"].kind !== "branch" || source.branch !== (was["general.update-source"] as { branch?: string }).branch)) ||
      (source.kind === "release" && (was["general.update-source"].kind !== "release" || source.tag !== (was["general.update-source"] as { tag?: string }).tag)) ||
      next["general.auto-check"] !== was["general.auto-check"] ||
      autoUpgrade !== was["general.auto-upgrade"];
    if (!changed) return { ok: true, read: { values: { ...was } } };
    const a = await route<UpdatesState>(t, UPDATES_SETTINGS, { method: "PUT", body: updatesBodyOf(next) });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    setUpdatesState(a.body);
    return { ok: true, read: { values: updateValues(a.body.settings) } };
  },
  check(next) {
    const source = next["general.update-source"];
    if (source.kind === "branch") return problemOf(BRANCH_RULE, source.branch) ?? null;
    if (source.kind === "release" && !source.tag) return "Choose a release.";
    return null;
  },
};

// ---- Teams: How the coordinator briefs (team-briefing-mode.json, the subagents extension's normal setting) -------

type BriefingIds = "general.briefing-mode";

const briefingValues = (info: TeamBriefingModeInfo): Values<BriefingIds> => ({
  "general.briefing-mode": info.mode === "one" ? "one" : "all",
});

/**
 * How the coordinator briefs: All at once (the default) or One at a time, staged with the footer and saved to the
 * subagents extension's own file through PUT /api/settings/team-briefing-mode (§app/team-briefing/mode). An existing
 * team keeps the mode it started with.
 */
export const TEAM_BRIEFING_FORM: FormSpec<BriefingIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "How the coordinator briefs",
  save: "staged",
  settings: ["general.briefing-mode"],
  read: async (t) => ({ values: briefingValues(await readRoute<TeamBriefingModeInfo>(t, TEAM_BRIEFING_MODE)) }),
  async write(t, next) {
    const a = await route<TeamBriefingModeInfo>(t, TEAM_BRIEFING_MODE, { method: "PUT", body: { mode: next["general.briefing-mode"] } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    return { ok: true, read: { values: briefingValues(a.body) } };
  },
};

// ---- Spec: End review (end-review.json, the mode extension's normal setting) --------------------------------

type EndReviewIds = "general.end-review";

const endReviewValues = (info: EndReviewInfo): Values<EndReviewIds> => ({ "general.end-review": info.on !== false });

/**
 * End review: on by default, a normal per-computer switch, staged with the footer and saved to the mode extension's own
 * file through PUT /api/settings/end-review (§app.settings-dialog/end-review). It covers only the end check and its
 * differences card; the agreed list, first wording, worker hand-out and worker reports still run when it is off.
 */
export const END_REVIEW_FORM: FormSpec<EndReviewIds> & { readonly screen: "general" } = {
  screen: "general",
  label: "End review",
  save: "staged",
  settings: ["general.end-review"],
  read: async (t) => ({ values: endReviewValues(await readRoute<EndReviewInfo>(t, END_REVIEW)) }),
  async write(t, next) {
    const a = await route<EndReviewInfo>(t, END_REVIEW, { method: "PUT", body: { on: next["general.end-review"] } });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
    return { ok: true, read: { values: endReviewValues(a.body) } };
  },
};

/**
 * The forms' own options, as the screen and the render check make each form: Agents' CPU is disabled with its reason
 * when this computer can't limit the agents' CPU (the GET/PUT answer's `available` and `why`).
 */
export const GENERAL_FORM_OPTIONS: ScreenFormOptions = (spec) => ({
  ...(spec === AGENT_CPU_FORM
    ? {
        // Kit item 11: the declared availability condition (agent-cpu holds unless this computer's answer says not). The
        // server's own why stays the screen's reason through locked(), as today.
        available: (when) => (when === "agent-cpu" ? agentCpuInfo()?.available !== false : true),
        locked: () => {
          const s = agentCpuInfo();
          return s && !s.available ? (s.why ?? "This computer can't limit the agents' CPU.") : null;
        },
      }
    : {}),
  // Kit 67: General's release tag part allows only the same live list its release-choices view draws.
  choicesNow: (id) => (id === "general.update-source#tag" ? releaseTagChoices().map((c) => c.value) : undefined),
});

/**
 * The words each form's banners say (GEN-009, GEN-030, GEN-036, GEN-046, GEN-076): today's own sentences. When two or
 * more forms fail to read at once the kit draws the page's one banner (item 85), titled with today's common sentence
 * "Couldn't read these settings."; one failed form keeps its own title.
 */
export const GENERAL_WORDS = Object.assign(
  (form: FormStatus): { readFailed: string; readUnchanged?: string; saveFailed?: string; saveUnchanged?: string } => {
  switch (form.label) {
    case "Updates":
      return {
        readFailed: "Couldn't read this machine's update settings.",
        readUnchanged: "Nothing was changed. Close and open Settings to try again.",
        saveFailed: "Couldn't save the update settings.",
        saveUnchanged: "Your saved settings are unchanged.",
      };
    case "Chat homes":
      return { readFailed: "Couldn't read these settings." };
    case "Context files and skills":
      return { readFailed: "Couldn't read this setting." };
    case "Agents' CPU":
      return { readFailed: "Couldn't read this setting." };
    case "How the coordinator briefs":
      return {
        readFailed: "Couldn't read how the coordinator briefs.",
        saveFailed: "Couldn't save how the coordinator briefs.",
        saveUnchanged: "Your saved choice is unchanged.",
      };
    case "End review":
      return {
        readFailed: "Couldn't read End review.",
        saveFailed: "Couldn't save End review.",
        saveUnchanged: "Your saved setting is unchanged.",
      };
    default:
      return { readFailed: "Couldn't read this browser's settings." };
  }
  },
  { readFailedPage: "Couldn't read these settings." },
);


/** Settings → General's forms (shared/settings-kit/field.ts `ScreenForm`): browser prefs, host switches, CPU, Updates. */
export const FORMS: readonly ScreenForm<"general">[] = [UPDATES_FORM, BROWSER_FORM, CHAT_HOMES_FORM, CONTEXT_FORM, TEAM_BRIEFING_FORM, END_REVIEW_FORM, AGENT_CPU_FORM];
