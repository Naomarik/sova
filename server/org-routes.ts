import type { Context, Hono } from "hono";
import { sendItem } from "./overseer-org-part";
import type { ItemSendInput } from "../shared/project-overseer";
import { OPERATOR, type BatonInfo, type BatonSession, type BatonStartInput, type OfferInfo, type OfferLink } from "../shared/baton";
import { statSync } from "node:fs";
import { join } from "node:path";
import type { CommitNowOutcome, OrgDetail, OrgNeedsYou, OrgsInfo, PersonInput } from "../shared/orgs";
import { attentionChanged } from "./attention-memo";
import { unroutedConflicts } from "./decisions";
import { askedBy } from "./asked-by";
import { allBatons, batonById, batonOfPath, batonSummaryField, closeBaton, createBaton, extendBudget, handoffTo, keepLink, keptLinks, linkTimes, liveLinkCount, nameOf, namesOf, offerTo, revokeCurrent, rotateLink, sessionPathOf, setAbilities, setHiddenFromOwner, takeBack, withdrawOffer } from "./baton";
import { batonInForce } from "./baton-settings";
import { waitDismissed } from "./needs-you-dismissed";
import { sessionSeesImages } from "./baton-images";
import { BusyError } from "./chat-handle";
import { knownLogin, loginOptions, reservedLoginRefusal, UNKNOWN_LOGIN } from "./claude-login-known";
import { orgLoginView, setOrgLogin } from "./org-claude-login";
import {
  addPerson,
  addProject,
  applyChange,
  approvePerson,
  attachOrg,
  createOrg,
  declinePerson,
  detachOrg,
  orgCostsAnswer,
  orgDetail,
  orgDir,
  orgsInfo,
  OrgError,
  operatorEnvelope,
  patchOrg,
  patchPlacement,
  readHistory,
  readOrg,
  readOrgOrPlaceholder,
  readProjects,
  readRoster,
  recentChanges,
  revertChange,
  revertOrgChange,
  revertOrgHoursChange,
  setOrgHours,
  residenceSid,
  setOperatorName,
  type OperatorBy,
} from "./orgs";
import { confirmRefusal, OVERSEER_CARD_HEADER, OVERSEER_SENDER_HEADER, overseerCard, overseerCardScope, overseerSender } from "./overseer-sender";
import { overseerFolder } from "./overseer-folders";
import { batonData, startedOf, toldOf } from "./baton-told";
import type { EnvelopeCard } from "./org-envelope";
import { holdItem, itemTimeline, pipelineInfo } from "./project-pipeline";
import { engineHeldActs } from "./project-holds";
import { resolveSessionPath } from "./paths";
import { refreshShare } from "./share/hub";
import { awaitShareLinks } from "./share/links-events";
import { linkUrl as shareLinkUrl, linkWarning, shareInfo, shareState } from "./share/listener";
import { nudgeMarks } from "./session-feed";
import { localRequest } from "./mesh/proxy";
import { importProject } from "./project-import";
import { personPage, previewAs } from "./person-page";
import { findLink, linksOfOrg, revokePersonLinks } from "./baton-links";
import { lastVisits } from "./visits";
import type { OwnerLinkResult } from "../shared/owner";
import { ownerLinkFor, ownerLinkNeeds, ownerPageInfo, revokeOwnerLinks, setOwner } from "./owner";
import { featureChatOwnerFirst } from "./feature-chats";
import { ownerConversationOlder, ownerView } from "./owner-page";
import { orgRequests } from "./project-assistant-store";
import { batonSettingsView, registerAssistantRoutes, saveBatonSettings } from "./project-assistant-routes";
import { assistantOlder, assistantPhoto, assistantView } from "./project-assistant";
import { readUpdates, withdrawUpdate } from "./project-updates";
import { setRemote } from "./workspace-git";
import { actOrThrow, hostOf } from "./org-engine";
import { registerOrgHistoryRoutes } from "./org-history-routes";
import { mountTourPreviewRoutes } from "./tours/bindings-routes";
import { mountTourDestinationRoutes } from "./tours/bindings-destination-routes";
import { registerOrgHistoryAnnotationRoutes } from "./org-history-annotations";

/**
 * The operator's routes for organizations and baton sessions (§app/organizations, §app/baton). On
 * the main listener only (loopback + tailnet, peer-reachable like every /api route); the share
 * listener never registers them.
 */

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    return typeof b === "object" && b !== null && !Array.isArray(b) ? b : {};
  } catch {
    throw new OrgError("Expected a JSON object body");
  }
}

/** A hand-off link as the operator copies it (the one helper, server/share/listener.ts): the
    effective public address when known, else the path. Every response carrying a just-minted link
    carries its linkWarning too, when it may not open from outside (§app.baton/links). */
const linkUrl = (token: string): string => shareLinkUrl("h", token);

/** The operator's strip for a baton row (GET /api/baton and every baton route that answers with it). */
export function batonInfo(row: BatonSession): BatonInfo {
  const roster = readRoster(row.orgId);
  const nm = (id: string) => nameOf(row.orgId, id, roster);
  const last = row.offers?.find((o) => o.id === row.offerId) ?? row.offers?.[row.offers.length - 1];
  const offer: OfferInfo | null = last
    ? {
        id: last.id,
        n: last.n,
        to: last.to.map((id) => ({ id, name: nm(id), ...(last.reach?.[id] ? { reach: last.reach[id] } : {}) })),
        state: last.state,
        ...(last.holder ? { holder: { id: last.holder, name: nm(last.holder) } } : {}),
        ...(last.leaseUntil ? { leaseUntil: last.leaseUntil } : {}),
        ...(last.lastActivityAt ? { lastActivityAt: last.lastActivityAt } : {}),
        createdAt: last.createdAt,
      }
    : null;
  const featureFirst = featureChatOwnerFirst(row.sessionId);
  return {
    ...(featureFirst ? { featureChat: { first: featureFirst } } : {}),
    session: row,
    orgName: readOrgOrPlaceholder(row.orgId).name,
    projectName: readProjects(row.orgId).find((p) => p.id === row.projectId)?.name ?? "",
    names: namesOf(row.orgId),
    active: roster.filter((p) => p.status === "active").map((p) => ({ id: p.id, name: p.name, role: p.role, ...(p.tz ? { tz: p.tz } : {}), ...(p.hoursNow ? { hoursNow: p.hoursNow } : {}) })),
    liveLinks: liveLinkCount(row),
    linkAt: linkTimes(row),
    links: Object.fromEntries(Object.entries(keptLinks(row)).map(([pid, k]) => [pid, { link: linkUrl(k.token), at: k.at }])),
    share: { ...shareInfo(), state: shareState() },
    offer,
    proposed: roster
      .filter((p) => p.status === "proposed" && p.referral?.sessionId === row.sessionId)
      .map((p) => {
        const by = p.referral?.referredBy ?? "";
        return {
          id: p.id,
          name: p.name,
          role: p.role,
          why: p.referral?.why ?? "",
          decides: p.decides,
          referredBy: by === OPERATOR || roster.some((x) => x.id === by) ? nm(by) : by,
          ...(p.referral?.quote ? { quote: p.referral.quote } : {}),
        };
      }),
    wrapup: row.wrapup ?? null,
    owner: ownerName(row.orgId, roster),
    started: startedOf(row, batonData(row)),
  };
}

/** The org's owner's name for the strip's Hide From {first}, or null. */
function ownerName(orgId: string, roster: ReturnType<typeof readRoster>): { name: string } | null {
  const id = readOrgOrPlaceholder(orgId).owner;
  const p = id ? roster.find((x) => x.id === id && x.status === "active") : undefined;
  return p ? { name: p.name } : null;
}

const infoOf = (sid: string): BatonInfo => {
  const hit = batonById(sid);
  if (!hit) throw new OrgError("Unknown baton session", 404);
  return batonInfo(hit.row);
};

/** When a link just minted was minted (its record's own time, so it compares with BatonInfo.linkAt). */
const mintedAt = (token: string): { at?: string } => {
  const at = findLink(token)?.createdAt;
  return at ? { at } : {};
};

const offerLinks = (orgId: string, links: { personId: string; token: string }[]): OfferLink[] =>
  links.map((l) => ({ personId: l.personId, name: nameOf(orgId, l.personId), link: linkUrl(l.token), ...mintedAt(l.token) }));

/** The newest of some ISO times and epoch ms ("" when none parses). */
export function latestTime(times: readonly (string | number | undefined)[]): string {
  let best = -Infinity;
  for (const t of times) {
    const ms = typeof t === "number" ? t : t ? Date.parse(t) : NaN;
    if (Number.isFinite(ms) && ms > best) best = ms;
  }
  return Number.isFinite(best) ? new Date(best).toISOString() : "";
}

/** What in one org waits on the operator: the counts, each baton session's reason, each project's conflicts. */
interface Waiting {
  needsYou: OrgNeedsYou;
  batons: Map<string, "reply" | "link">;
  projectConflicts: Record<string, number>;
}

/**
 * What waits on the operator in one org (§app.organizations/org-cards): the items the attention list
 * raises for a baton session (its Needs-you reply, a link to send), the roster's proposed people,
 * and open conflicts routed to the operator that no baton session asks about yet (one that has a
 * session is already that session's reply). `rows` are the org's baton rows.
 */
function waitingIn(orgId: string, dir: string, rows: readonly BatonSession[]): Waiting {
  const w: Waiting = { needsYou: { replies: 0, links: 0, proposals: 0, conflicts: 0, stakeholders: 0, ownerLink: 0, held: 0 }, batons: new Map(), projectConflicts: {} };
  try {
    w.needsYou.ownerLink = ownerLinkNeeds(orgId);
    // Acts waiting in a hold, one each as in Needs you (the same held-act items).
    w.needsYou.held = engineHeldActs(orgId).length;
    w.needsYou.proposals = readRoster(orgId).filter((p) => p.status === "proposed").length;
    // The owner's requests with the team: the same items Needs you raises (only while the org has an owner).
    w.needsYou.requests = readOrgOrPlaceholder(orgId).owner ? orgRequests(orgId).filter((r) => r.status === "with-team").length : 0;
    for (const project of readProjects(orgId)) {
      if (project.stakeholderCleared) w.needsYou.stakeholders = (w.needsYou.stakeholders ?? 0) + 1;
      const n = unroutedConflicts(orgId, project.id);
      if (n) w.projectConflicts[project.id] = n;
      w.needsYou.conflicts += n;
    }
  } catch {
    // an unreadable roster counts nothing; its page names the problem
  }
  for (const r of rows) {
    if (r.state !== "open" && r.state !== "needs-you") continue;
    const path = sessionPathOf(dir, r);
    const field = batonSummaryField(path);
    // A session the operator dismissed counts in nothing it covered (§app.session-list/needs-you-dismiss).
    for (const p of field?.proposals ?? []) if (w.needsYou.proposals > 0 && waitDismissed(path, p.since)) w.needsYou.proposals--;
    if (field?.needsYou) {
      if (waitDismissed(path, field.needsYou.since)) continue;
      w.needsYou.replies++;
      w.batons.set(r.sessionId, "reply");
    } else if (field?.sendLink) {
      if (waitDismissed(path, field.sendLink.since)) continue;
      w.needsYou.links++;
      w.batons.set(r.sessionId, "link");
    }
  }
  return w;
}

/**
 * The list's per-org extras (§app.organizations/org-cards): what waits on the operator, and the
 * newest activity: the org's creation, a roster change, a baton row's events, an open baton
 * session file's last write. Files the org already reads for its summary, and one stat per open
 * baton session.
 */
export function withOrgActivity(info: OrgsInfo): OrgsInfo {
  const rows = allBatons();
  return {
    ...info,
    orgs: info.orgs.map((o) => {
      const mine = rows.filter((r) => r.orgId === o.id);
      const times: (string | number | undefined)[] = [o.createdAt];
      try {
        times.push(readHistory(o.id).at(-1)?.at);
      } catch {
        // as above
      }
      for (const r of mine) {
        times.push(r.createdAt, r.closedAt, r.handoffs.at(-1)?.at, ...(r.offers ?? []).map((x) => x.lastActivityAt));
        if (r.state !== "open" && r.state !== "needs-you") continue;
        try {
          times.push(statSync(join(o.dir, r.file)).mtimeMs);
        } catch {
          // not written yet
        }
      }
      const lastActivityAt = latestTime(times);
      return { ...o, needsYou: waitingIn(o.id, o.dir, mine).needsYou, ...(lastActivityAt ? { lastActivityAt } : {}) };
    }),
  };
}

/** What waits on the operator in one org, and why per baton session: for the global Overseer's reads,
    which never take the org detail (it carries the About text). */
export function orgWaiting(orgId: string): { needsYou: OrgNeedsYou; batons: Map<string, "reply" | "link"> } {
  const w = waitingIn(orgId, orgDir(orgId), allBatons().filter((r) => r.orgId === orgId));
  return { needsYou: w.needsYou, batons: w.batons };
}

/** An org's page (§app.organizations/org-page): its detail, with what waits on the operator for the tabs' dots. */
export async function orgPage(orgId: string): Promise<OrgDetail> {
  const d = await orgDetail(orgId);
  const w = waitingIn(orgId, d.dir, allBatons().filter((r) => r.orgId === orgId));
  return {
    ...d,
    needsYou: w.needsYou,
    batons: d.batons.map((b) => {
      const why = w.batons.get(b.sessionId);
      return why ? { ...b, waiting: why } : b;
    }),
    projectConflicts: w.projectConflicts,
    ...lastOpenedOf(orgId),
    ownerPage: ownerPageInfo(orgId),
    ...ownerRequestsOf(orgId),
  };
}

/** The Requests tab's presence and count (§app.project-assistant/requests-tab): never fails the page. */
function ownerRequestsOf(orgId: string): { ownerRequests?: { open: number; withTeam: number; total: number } } {
  try {
    const all = orgRequests(orgId);
    const withTeam = all.filter((r) => r.status === "with-team").length;
    return { ownerRequests: { open: withTeam + all.filter((r) => r.status === "started").length, withTeam, total: all.length } };
  } catch {
    return {};
  }
}

/** The People cards' "Last opened" (§app.baton/visits): never fails the page. */
function lastOpenedOf(orgId: string): { lastOpened?: Record<string, { at?: string; minted: boolean }> } {
  try {
    const at = lastVisits(orgId);
    const minted = new Set(linksOfOrg(orgId).map((l) => l.personId));
    const out: Record<string, { at?: string; minted: boolean }> = {};
    for (const pid of new Set([...Object.keys(at), ...minted])) out[pid] = { ...(at[pid] ? { at: at[pid] } : {}), minted: minted.has(pid) };
    return Object.keys(out).length ? { lastOpened: out } : {};
  } catch {
    return {};
  }
}

/**
 * Who a write is recorded as (§app.overseer/org-attribution): the operator, and when the request
 * carries the server's sender secret (the global Overseer's own in-process call), the operator
 * through the Overseer. Nothing in a body can claim it.
 */
export function operatorBy(c: Context): OperatorBy {
  const overseerId = overseerSender(c.req.header(OVERSEER_SENDER_HEADER));
  if (!overseerId) return { kind: "operator" };
  const card = overseerCard(c.req.header(OVERSEER_CARD_HEADER));
  return { kind: "operator", via: "overseer", overseerId, ...(card ? { card } : {}) };
}

/** The card rows a sender-marked call carried (§app.overseer/org-project-add): only meaningful when `by.via` is set. */
const cardScope = (c: Context) => overseerCardScope(c.req.header(OVERSEER_CARD_HEADER));

/** The folder the global Overseer's Add Project in `orgId` registers (§app.overseer/org-project-add): one it may add
    (the file guard's refusal otherwise). It runs on the user's word, which the Overseer's act wrapper checks: no card row. */
async function overseerOrgAddRoot(rawRoot: unknown): Promise<string> {
  const f = await overseerFolder(rawRoot);
  if ("problem" in f) throw new OrgError(f.problem);
  return f.asked;
}

/** A route param ("" when absent: every lookup then answers 404). */
const p = (c: Context, name: string): string => c.req.param(name) ?? "";

/** Run a handler, turning OrgError (and BusyError) into their statuses. */
const handle =
  (fn: (c: Context) => Promise<Response> | Response) =>
  async (c: Context): Promise<Response> => {
    try {
      const res = await fn(c);
      // A write that landed may have moved Needs you (a hand-off, a link, an approval).
      if (c.req.method !== "GET" && res.ok) attentionChanged();
      return res;
    } catch (err) {
      if (err instanceof OrgError) return c.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, err.status);
      if (err instanceof BusyError) return c.json({ error: err.message }, 409);
      throw err;
    }
  };

export function registerOrgRoutes(app: Hono<any>): void {
  // The org's History tab: its reads and Purge Reason…, on this listener only.
  registerOrgHistoryRoutes(app);
  registerOrgHistoryAnnotationRoutes(app);
  // The Owner card's Project Assistant part (§app/project-assistant).
  registerAssistantRoutes(app);
  app.get("/api/orgs", (c) => c.json(withOrgActivity(orgsInfo())));
  app.post(
    "/api/orgs",
    handle(async (c) => {
      const b = await body(c);
      const org = await createOrg({ name: b.name, dir: b.dir });
      return c.json(await orgPage(org.id), 201);
    }),
  );
  app.post(
    "/api/orgs/attach",
    handle(async (c) => {
      const b = await body(c);
      const by = operatorBy(c);
      // The global Overseer never takes an org over from another host: only the user's Attach Anyway does (§app.overseer/org-project-add).
      const org = await attachOrg({ dir: b.dir, confirm: by.via ? false : b.confirm }, by);
      return c.json(await orgPage(org.id), 201);
    }),
  );
  app.put(
    "/api/orgs/operator",
    handle(async (c) => {
      setOperatorName((await body(c)).name);
      return c.json(orgsInfo());
    }),
  );
  app.get(
    "/api/orgs/:id",
    handle(async (c) => c.json(await orgPage(p(c, "id")))),
  );
  app.patch(
    "/api/orgs/:id",
    handle(async (c) => {
      const b = await body(c);
      await patchOrg(p(c, "id"), { name: b.name, about: b.about }, operatorBy(c));
      return c.json(await orgPage(p(c, "id")));
    }),
  );
  // The org's Claude login for its projects (§app.claude-logins/project-login): kept on this host.
  app.get("/api/orgs/:id/claude-login", handle(async (c) => c.json({ ...orgLoginView(p(c, "id")), options: loginOptions() })));
  app.put(
    "/api/orgs/:id/claude-login",
    handle(async (c) => {
      const login = (await body(c)).login;
      if (login !== "none" && !knownLogin(login)) throw new OrgError(typeof login === "string" ? UNKNOWN_LOGIN : 'Expected { login: <login id> | "none" }');
      const reserved = reservedLoginRefusal(login);
      if (reserved) throw new OrgError(reserved);
      return c.json({ ...setOrgLogin(p(c, "id"), login as string), options: loginOptions() });
    }),
  );
  // r13: the company's working hours (the default for anyone without their own), operator only.
  app.put(
    "/api/orgs/:id/hours",
    handle(async (c) => {
      const id = p(c, "id");
      const b = await body(c);
      await setOrgHours(id, { tz: b.tz, hours: b.hours }, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  app.post(
    "/api/orgs/:id/hours/revert",
    handle(async (c) => {
      const id = p(c, "id");
      const at = (await body(c)).at;
      if (typeof at !== "string") throw new OrgError("at is required");
      await revertOrgHoursChange(id, at, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  app.post(
    "/api/orgs/:id/about/revert",
    handle(async (c) => {
      const id = p(c, "id");
      const at = (await body(c)).at;
      if (typeof at !== "string") throw new OrgError("at is required");
      revertOrgChange(id, at, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  app.delete(
    "/api/orgs/:id",
    handle(async (c) => {
      const id = p(c, "id");
      const by = operatorBy(c);
      // The global Overseer's detach runs only in the turn a card listing the org opened (§app.overseer/org-project-add).
      if (by.via && !cardScope(c).orgs.includes(id)) return c.json({ error: confirmRefusal(`the organization ${readOrg(id).name} (${id})`) }, 403);
      // Its owner link stops working here; an attach elsewhere sends a new one.
      if (orgDir(id)) revokeOwnerLinks(id, "detached");
      await detachOrg(id, by);
      return c.json({ ok: true });
    }),
  );
  app.post(
    "/api/orgs/:id/commit",
    handle(async (c) => {
      const id = p(c, "id");
      // The residence commits at once (its `commit` effect); the answer is what that commit did.
      const act = await actOrThrow(id, residenceSid(id), "commit/now", { message: `Commit now (${readOrg(id).name})` }, operatorEnvelope(id, null, operatorBy(c)), { settle: true });
      const done = act.effects?.find((e) => e.kind === "commit");
      if (!done) return c.json({ error: "Nothing was committed: the workspace's commit did not run." }, 502);
      if (done.error) return c.json({ error: done.error }, 502);
      const out = (done.result ?? {}) as { committed?: boolean; sha?: string; pushed?: boolean; error?: string };
      if (out.error) return c.json({ error: out.error }, 502);
      const commit: CommitNowOutcome = { committed: !!out.committed, ...(out.sha ? { sha: out.sha } : {}), ...(out.pushed ? { pushed: true } : {}) };
      return c.json({ ...(await orgPage(id)), commit });
    }),
  );
  // The Workspace tab's Reload: retry what did not load (a fixed journal, a restored snapshot); the page's
  // `problems` are what is still wrong.
  app.post(
    "/api/orgs/:id/reload",
    handle(async (c) => {
      const id = p(c, "id");
      orgDir(id); // 404 for an unknown org
      await hostOf(id).reload();
      return c.json(await orgPage(id));
    }),
  );
  app.put(
    "/api/orgs/:id/remote",
    handle(async (c) => {
      const id = p(c, "id");
      const url = (await body(c)).url;
      if (typeof url !== "string" || url.length > 500 || /\s/.test(url.trim())) throw new OrgError("url must be a git remote URL, or empty to remove it");
      await setRemote(orgDir(id), url.trim());
      return c.json(await orgPage(id));
    }),
  );
  app.post(
    "/api/orgs/:id/people",
    handle(async (c) => {
      const id = p(c, "id");
      await addPerson(id, (await body(c)) as unknown as PersonInput, operatorBy(c));
      return c.json(await orgPage(id), 201);
    }),
  );
  app.patch(
    "/api/orgs/:id/people/:pid",
    handle(async (c) => {
      const id = p(c, "id");
      await applyChange(id, p(c, "pid"), await body(c), operatorBy(c));
      nudgeMarks(); // a renamed or re-statused person may be a baton holder or a waiting referral
      return c.json(await orgPage(id));
    }),
  );
  app.post(
    "/api/orgs/:id/people/:pid/approve",
    handle(async (c) => {
      const id = p(c, "id");
      await approvePerson(id, p(c, "pid"), operatorBy(c));
      nudgeMarks(); // the session that proposed them loses its Approve item: re-diff the list now
      return c.json(await orgPage(id));
    }),
  );
  app.post(
    "/api/orgs/:id/people/:pid/decline",
    handle(async (c) => {
      const id = p(c, "id");
      await declinePerson(id, p(c, "pid"), operatorBy(c));
      nudgeMarks();
      return c.json(await orgPage(id));
    }),
  );
  app.get(
    "/api/orgs/:id/changes",
    handle((c) => {
      const limit = Number(c.req.query("limit") ?? 50);
      return c.json(recentChanges(p(c, "id"), Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 50));
    }),
  );
  app.get(
    "/api/orgs/:id/people/:pid",
    handle((c) => c.json(personPage(p(c, "id"), p(c, "pid")))),
  );
  app.get(
    "/api/orgs/:id/people/:pid/preview",
    handle(async (c) => c.json(await previewAs(p(c, "id"), p(c, "pid"), c.req.query("session") ?? ""))),
  );
  app.post(
    "/api/orgs/:id/people/:pid/links/revoke",
    handle(async (c) => {
      const id = p(c, "id");
      const pid = p(c, "pid");
      if (!readRoster(id).some((x) => x.id === pid)) throw new OrgError("Unknown person", 404);
      const b = await body(c).catch(() => ({}) as Record<string, unknown>);
      const one = b.sessionId !== undefined || b.n !== undefined;
      if (one && (typeof b.sessionId !== "string" || !Number.isInteger(b.n))) throw new OrgError("Give both sessionId and n, or neither");
      const changed = revokePersonLinks(id, pid, one ? { sessionId: b.sessionId as string, n: b.n as number } : undefined);
      if (one && !changed.length) throw new OrgError("That link isn't open.", 409);
      for (const sid of changed) refreshShare(sid);
      return c.json(personPage(id, pid));
    }),
  );
  app.get(
    "/api/orgs/:id/people/:pid/history",
    handle((c) => c.json(readHistory(p(c, "id"), p(c, "pid")).reverse())),
  );
  app.post(
    "/api/orgs/:id/people/:pid/revert",
    handle(async (c) => {
      const id = p(c, "id");
      const at = (await body(c)).at;
      if (typeof at !== "string") throw new OrgError("at is required");
      await revertChange(id, p(c, "pid"), at, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  // Add Project in an org (§app.organizations/projects): registered and placed here.
  app.post(
    "/api/orgs/:id/projects",
    handle(async (c) => {
      const id = p(c, "id");
      const b = await body(c);
      const by = operatorBy(c);
      const root = by.via ? await overseerOrgAddRoot(b.root) : b.root;
      const made = await addProject(id, { name: b.name, root }, by);
      return c.json({ ...(await orgPage(id)), ...(made.normalizedFrom ? { normalizedFrom: made.normalizedFrom } : {}) }, 201);
    }),
  );
  // Import a standalone project into the org (§app.projects/import): the operator's own, on this host, confirmed.
  app.post(
    "/api/orgs/:id/projects/import",
    handle(async (c) => {
      if (!localRequest(c)) return c.json({ error: "Projects are imported on their own host." }, 403);
      const by = operatorBy(c);
      // A forged sender header (no secret) is refused as before; the global Overseer imports only in the turn a card
      // listing the project opened (§app.overseer/org-project-add).
      if (c.req.header(OVERSEER_SENDER_HEADER) && !by.via) return c.json({ error: "Only the operator imports a project." }, 403);
      const id = p(c, "id");
      const b = await body(c);
      if (by.via && (typeof b.projectId !== "string" || !by.card?.projects.includes(b.projectId))) return c.json({ error: confirmRefusal(`the project ${typeof b.projectId === "string" ? b.projectId : "to import"}`) }, 403);
      await importProject(id, b.projectId, b.confirm === true, by);
      nudgeMarks();
      return c.json(await orgPage(id));
    }),
  );
  // The org's part of a placed project: its main stakeholder (a person id, or null for none) and whether the
  // owner's page shows it, refused whole. The project's own name, root and shelf are /api/projects/:pid's.
  app.patch(
    "/api/orgs/:id/projects/:pid/placement",
    handle(async (c) => {
      const id = p(c, "id");
      const b = await body(c);
      await patchPlacement(id, p(c, "pid"), { ...(b.stakeholder !== undefined ? { stakeholder: b.stakeholder } : {}), ...(b.ownerHidden !== undefined ? { ownerHidden: b.ownerHidden } : {}) }, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  // Send to person… on a placed project's idea or to-do: a gathering session the operator owns, linked to the item.
  app.post(
    "/api/orgs/:id/projects/:pid/items/send",
    handle(async (c) => {
      const b = (await body(c)) as unknown as ItemSendInput;
      const to = b.to;
      if (!(typeof to === "string" && to) && !(Array.isArray(to) && to.length && to.every((x) => typeof x === "string"))) return c.json({ error: "to must be a person id or a list of them" }, 400);
      // A minted link carries its warning when it may not open from outside (§app.baton/links).
      const { result, outcome } = await awaitShareLinks(() => sendItem(p(c, "id"), p(c, "pid"), b, linkUrl, askedBy(c)));
      return c.json({ ...result, ...(result.links.length ? linkWarning(outcome) : {}) }, 201);
    }),
  );

  // The org's cost rollup: its projects' totals (each project's own card is /api/projects/:pid/costs).
  app.get(
    "/api/orgs/:id/costs",
    handle(async (c) => {
      const a = await orgCostsAnswer(p(c, "id"));
      return new Response(new Uint8Array(a.body), { status: a.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }),
  );

  // ---- the Pipeline and held acts (§app.project-overseer/pipeline, /holds) ---------------------------------

  app.get(
    "/api/orgs/:id/projects/:pid/pipeline",
    handle((c) => c.json(pipelineInfo(p(c, "id"), p(c, "pid")))),
  );
  app.post(
    "/api/orgs/:id/projects/:pid/pipeline/:itemId/hold",
    handle(async (c) => c.json(await holdItem(p(c, "id"), p(c, "pid"), p(c, "itemId"), false, operatorBy(c)))),
  );
  app.post(
    "/api/orgs/:id/projects/:pid/pipeline/:itemId/resume",
    handle(async (c) => c.json(await holdItem(p(c, "id"), p(c, "pid"), p(c, "itemId"), true, operatorBy(c)))),
  );
  app.get(
    "/api/orgs/:id/projects/:pid/pipeline/:itemId/timeline",
    handle((c) => c.json(itemTimeline(p(c, "id"), p(c, "pid"), p(c, "itemId"), { includeQuiet: c.req.query("quiet") === "1" }))),
  );
  // ---- the owner and the Owner page (§app.owner-page) -----------------------------------------------

  app.put(
    "/api/orgs/:id/owner",
    handle(async (c) => {
      const id = p(c, "id");
      const b = await body(c);
      if (!("personId" in b)) throw new OrgError("personId is required (null: no owner)");
      await setOwner(id, b.personId, operatorBy(c));
      return c.json(await orgPage(id));
    }),
  );
  app.get(
    "/api/orgs/:id/owner/link",
    handle(async (c) => {
      // ?keep=1 (Get Owner Link): the live kept link when there is one; without it (Get New Owner Link) a new one.
      const keep = c.req.query("keep") === "1";
      const { result: rec, outcome } = await awaitShareLinks(() => ownerLinkFor(p(c, "id"), { keep }));
      const out: OwnerLinkResult = { link: shareLinkUrl("i", rec.token), createdAt: rec.createdAt, expiresAt: rec.expiresAt, ...linkWarning(outcome) };
      return c.json(out);
    }),
  );
  app.post(
    "/api/orgs/:id/owner/revoke",
    handle(async (c) => {
      const id = p(c, "id");
      revokeOwnerLinks(id);
      return c.json(await orgPage(id));
    }),
  );
  mountTourPreviewRoutes(app);
  mountTourDestinationRoutes(app);
  // Preview Owner Page: the same function the owner's link calls; no token, no visit.
  app.get(
    "/api/orgs/:id/owner/preview",
    handle(async (c) => {
      const project = c.req.query("project");
      const conversation = c.req.query("c");
      // The Project Assistant's conversation as the owner sees it (§app.project-assistant/chat).
      if (c.req.query("assistant") === "1") {
        // One of the owner's photos in it, as Preview as shows them (§app.project-assistant/photos).
        const img = c.req.query("img");
        if (img !== undefined) {
          const got = /^(?:0|[1-9][0-9]{0,4})$/.test(img) ? await assistantPhoto(p(c, "id"), Number(img)) : null;
          if (!got || !/^image\/(?:jpeg|png|webp|gif)$/.test(got.mimeType)) throw new OrgError("No such photo.", 404);
          return c.body(new Uint8Array(Buffer.from(got.data, "base64")), 200, { "Content-Type": got.mimeType, "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "no-store" });
        }
        // An earlier page of it (§app.project-assistant/chat, Paged), as the owner's link reads it.
        const before = c.req.query("before");
        if (before !== undefined) {
          if (!/^(?:0|[1-9][0-9]{0,6})$/.test(before)) throw new OrgError("before is a message number.", 400);
          return c.json(await assistantOlder(p(c, "id"), Number(before)));
        }
        return c.json(await assistantView(p(c, "id")));
      }
      // A conversation's earlier items (§app.owner-page/content).
      const before = c.req.query("before");
      if (conversation !== undefined && before !== undefined) {
        if (!/^(?:0|[1-9][0-9]{0,6})$/.test(before)) throw new OrgError("before is a position.", 400);
        return c.json(await ownerConversationOlder(p(c, "id"), conversation, Number(before)));
      }
      return c.json(await ownerView(p(c, "id"), { ...(project !== undefined ? { project } : {}), ...(conversation !== undefined ? { conversation } : {}) }));
    }),
  );
  app.get(
    "/api/orgs/:id/projects/:pid/updates",
    handle((c) => {
      const id = p(c, "id");
      if (!readProjects(id).some((x) => x.id === p(c, "pid"))) throw new OrgError("Unknown project", 404);
      return c.json(readUpdates(id, p(c, "pid")));
    }),
  );
  app.post(
    "/api/orgs/:id/projects/:pid/updates/:uid/withdraw",
    handle((c) => {
      const id = p(c, "id");
      if (!readProjects(id).some((x) => x.id === p(c, "pid"))) throw new OrgError("Unknown project", 404);
      withdrawUpdate(id, p(c, "pid"), p(c, "uid"));
      return c.json(readUpdates(id, p(c, "pid")));
    }),
  );

  // ---- baton sessions --------------------------------------------------------------------------------

  app.post(
    "/api/baton",
    handle(async (c) => {
      const b = await body(c);
      // `owner` is for in-process callers (the project overseer, the reconciler), never a request.
      const { owner: _owner, mintLink: _mint, startedVia: _via, ...input } = b;
      const { result: created, outcome } = await awaitShareLinks(() => createBaton(input as unknown as BatonStartInput, { by: operatorBy(c), asked: askedBy(c) }));
      const orgId = String(b.orgId);
      return c.json(
        {
          path: created.path,
          sessionId: created.sessionId,
          ...(created.token ? { link: linkUrl(created.token) } : {}),
          ...(created.links ? { links: offerLinks(orgId, created.links) } : {}),
          ...(created.token || created.links ? linkWarning(outcome) : {}),
          ...(created.offHours ? { offHours: created.offHours } : {}),
        },
        201,
      );
    }),
  );
  // The host's defaults, the Project Assistant's default model among them (§app.settings-dialog/organizations).
  app.get("/api/baton/settings", (c) => c.json(batonSettingsView()));
  app.put(
    "/api/baton/settings",
    handle(async (c) => c.json(saveBatonSettings(await body(c)))),
  );
  // What it can do, the operator's change from the strip (§app.baton/abilities): from its next run.
  app.post(
    "/api/baton/:sid/abilities",
    handle(async (c) => {
      const sid = p(c, "sid");
      await setAbilities(sid, await body(c), operatorBy(c));
      return c.json(infoOf(sid));
    }),
  );
  app.post(
    "/api/baton/:sid/extend",
    handle(async (c) => {
      const sid = p(c, "sid");
      await extendBudget(sid, (await body(c)).by, operatorBy(c));
      return c.json(infoOf(sid));
    }),
  );
  app.get(
    "/api/baton",
    handle(async (c) => {
      const path = resolveSessionPath(c.req.query("path"));
      const hit = path ? batonOfPath(path) : null;
      if (!hit) return c.json({ error: "Not a baton session" }, 404);
      // Photos are on but this model can't see them: the strip says people get no attach button (§app.baton/images).
      const noPhotos = batonInForce()["organizations.photos"].value && !(await sessionSeesImages(hit.row, hit.dir).catch(() => false));
      return c.json({ ...batonInfo(hit.row), ...(noPhotos ? { noPhotos: true } : {}) });
    }),
  );
  // What It's Told (§app.baton/told): who started it and why, the prompt as last recorded, its tools. Operator only.
  app.get(
    "/api/baton/:sid/told",
    handle(async (c) => {
      const told = await toldOf(p(c, "sid"));
      if (!told) return c.json({ error: "Not a baton session" }, 404);
      return c.json(told);
    }),
  );
  app.get(
    "/api/baton/:sid/link",
    handle(async (c) => {
      const person = c.req.query("person");
      // ?keep=1 (Get Link): the person's live kept link when there is one; without it (New Link) a new one.
      const keep = c.req.query("keep") === "1";
      const { result, outcome } = await awaitShareLinks(() => (keep ? keepLink : rotateLink)(p(c, "sid"), person || undefined));
      const { token, n } = result;
      return c.json({ link: linkUrl(token), n, ...mintedAt(token), ...linkWarning(outcome) });
    }),
  );
  app.post(
    "/api/baton/:sid/owner",
    handle(async (c) => {
      const sid = p(c, "sid");
      const hidden = (await body(c)).hidden;
      if (typeof hidden !== "boolean") throw new OrgError("hidden must be true or false");
      await setHiddenFromOwner(sid, hidden, operatorBy(c));
      return c.json(infoOf(sid));
    }),
  );
  app.post(
    "/api/baton/:sid/revoke",
    handle((c) => {
      const sid = p(c, "sid");
      revokeCurrent(sid);
      refreshShare(sid);
      return c.json({ ok: true });
    }),
  );
  // The operator's moves (§app.baton/hand-off): the statechart checks them, stops a reply in flight, moves.
  app.post(
    "/api/baton/:sid/take",
    handle(async (c) => {
      await takeBack(p(c, "sid"), operatorBy(c));
      return c.json({ ok: true });
    }),
  );
  app.post(
    "/api/baton/:sid/close",
    handle(async (c) => {
      // Closing ends it as goal_done does: the statechart runs the wrap-up (now, or when a running reply ends).
      await closeBaton(p(c, "sid"), { by: operatorBy(c) });
      return c.json({ ok: true });
    }),
  );
  app.post(
    "/api/baton/:sid/offer",
    handle(async (c) => {
      const sid = p(c, "sid");
      const b = await body(c);
      if (!Array.isArray(b.to)) throw new OrgError("to must be a list of people");
      const hit = batonById(sid);
      if (!hit) throw new OrgError("Unknown baton session", 404);
      const { result: out, outcome } = await awaitShareLinks(() => offerTo(sid, b.to as unknown[], typeof b.question === "string" ? b.question : "", typeof b.briefing === "string" ? b.briefing : "", { by: operatorBy(c) }));
      return c.json({ info: infoOf(sid), links: offerLinks(hit.row.orgId, out.links), ...linkWarning(outcome) }, 201);
    }),
  );
  app.post(
    "/api/baton/:sid/offer/withdraw",
    handle(async (c) => {
      const sid = p(c, "sid");
      await withdrawOffer(sid, operatorBy(c));
      return c.json(infoOf(sid));
    }),
  );
  app.post(
    "/api/baton/:sid/handoff",
    handle(async (c) => {
      const sid = p(c, "sid");
      const b = await body(c);
      if (!batonById(sid)) throw new OrgError("Unknown baton session", 404);
      const to = typeof b.to === "string" ? b.to : "";
      const question = typeof b.question === "string" ? b.question.trim().slice(0, 1000) : "";
      const briefing = typeof b.briefing === "string" ? b.briefing.trim().slice(0, 4000) : "";
      // The statechart refuses who and what in today's words; the link is the move's own (shown once).
      const { result, outcome } = await awaitShareLinks(async () => {
        const moved = await handoffTo(sid, to, question, briefing, operatorBy(c));
        return { ...(moved.token ? { token: moved.token } : rotateLink(sid)), offHours: moved.offHours };
      });
      const { token, offHours } = result;
      return c.json({ info: infoOf(sid), link: linkUrl(token), ...mintedAt(token), ...linkWarning(outcome), ...(offHours ? { offHours } : {}) });
    }),
  );
}

