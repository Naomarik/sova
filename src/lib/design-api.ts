import type { DesignBoxDraft, DesignChatView, DesignHistory, DesignLinkUse, DesignSendAnswer, DesignSetup, DesignTakeBackAnswer } from "../../shared/design";
import type { DesignAssetCatalogue, DesignAssetShown, DesignShotWords } from "../../shared/design-assets";
import { ApiError, uploadImage, withJsonType } from "./api";
import { onAuthorized, onUnauthorized } from "./auth";
import { hostUrl, routeUrl } from "./mesh";

/** What Start on the brief answers when a launch above 12 needs confirming: the number of designs the confirmation is for. */
export interface DesignSpendAsk {
  needsConfirm: true;
  designs: number;
  estimateUsd?: number;
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(routeUrl(url, init?.body), withJsonType({ cache: "no-store", ...init }));
  } catch {
    throw new ApiError("The Sova server isn't reachable.", 0);
  }
  if (res.status === 401) onUnauthorized(await res.clone().json().catch(() => undefined));
  else if (res.ok) onAuthorized();
  return res;
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await send(url, init);
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body as T;
  const error = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : `The design request failed (${res.status}).`;
  throw new ApiError(error, res.status, body);
}

const post = (body?: unknown): RequestInit => ({ method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** Every design route for one chat, named by its session file. */
export function designApi(path: string, host: string | null) {
  const url = (route: string, extra = "") => hostUrl(host, `/api/design${route}?path=${encodeURIComponent(path)}${extra}`);
  const label = (l: string) => `/${encodeURIComponent(l)}`;
  const run = (id: string) => `/runs/${encodeURIComponent(id)}`;
  const boxParam = (t: { kind: "coordinator" } | { kind: "design"; label: string }) => `&box=${encodeURIComponent(t.kind === "design" ? t.label : "coordinator")}`;
  return {
    view: () => json<DesignChatView>(url("")),
    /** The whole card, naming the version of the card it was made from (the run's setupAt, else createdAt): a card
        changed since then refuses it (409, stale). */
    setup: (runId: string, setup: DesignSetup, baseSetupAt?: string) =>
      json<unknown>(url(`${run(runId)}/setup`), { method: "PATCH", body: JSON.stringify(baseSetupAt === undefined ? setup : { ...setup, baseSetupAt }) }),
    /** Hide or show a provider's section on this card, remembered for later cards (a section id, designSectionOf). */
    hidden: (runId: string, section: string, hidden: boolean) => json<unknown>(url(`${run(runId)}/hidden`), post({ section, hidden })),
    /** Start Coordinator: asks for no money, that's Start on the brief. */
    start: (runId: string) => json<unknown>(url(`${run(runId)}/start`), post({})),
    /** Start on the brief, on the version you read: a spend ask comes back as a value, any other refusal throws.
        `confirmed`: the number of designs the ask named, once you confirmed it. */
    briefStart: async (runId: string, rev: number, confirmed?: number): Promise<DesignSpendAsk | null> => {
      try {
        await json<unknown>(url(`${run(runId)}/brief/start`), post({ rev, ...(confirmed === undefined ? {} : { confirmDesigns: confirmed }) }));
        return null;
      } catch (e) {
        const body = e instanceof ApiError ? e.body : undefined;
        if (e instanceof ApiError && e.status === 409 && body && typeof body === "object" && "needsConfirm" in body) return body as DesignSpendAsk;
        throw e;
      }
    },
    briefEdit: (runId: string, edit: { field: "summary" | "prompt" | "look" | "notes"; text: string; url?: string }) => json<unknown>(url(`${run(runId)}/brief/edit`), post(edit)),
    briefAnswers: (runId: string, answers: { recommended: true } | { picks: { id: string; option?: number; text?: string }[] }) => json<unknown>(url(`${run(runId)}/brief/answers`), post(answers)),
    briefConflict: (runId: string, choice: "keep" | "rewrite") => json<unknown>(url(`${run(runId)}/brief/conflict`), post({ choice })),
    briefLink: (runId: string, link: string, use: DesignLinkUse) => json<unknown>(url(`${run(runId)}/brief/link`), post({ url: link, use })),
    briefNotThisScreen: (runId: string, text?: string) => json<unknown>(url(`${run(runId)}/brief/not-this-screen`), post(text ? { text } : {})),
    /** Answers once the message is listed; a key already sent is never sent twice. */
    message: (l: string, text: string, key: string, images?: readonly string[]) => json<DesignSendAnswer>(url(`${label(l)}/message`), post({ text, key, ...(images?.length ? { images } : {}) })),
    /** Takes a waiting message back, or says its undelivered words are in the box again. 404: the session has it (or
        another page took it); 409: it is being handed over now. */
    takeBack: (target: { kind: "coordinator" } | { kind: "design"; label: string }, key: string) =>
      json<DesignTakeBackAnswer>(url(`${target.kind === "design" ? label(target.label) : "/coordinator"}/waiting/${encodeURIComponent(key)}`), { method: "DELETE" }),
    /** What one message box held when it was last saved. */
    boxDraft: (target: { kind: "coordinator" } | { kind: "design"; label: string }) => json<DesignBoxDraft>(url("/box-draft", boxParam(target))),
    /** Saves the whole box; an empty one is forgotten. `leaving`: the page is going, and the request outlives it. */
    saveBoxDraft: (target: { kind: "coordinator" } | { kind: "design"; label: string }, draft: DesignBoxDraft, leaving = false) =>
      json<{ ok: true }>(url("/box-draft", boxParam(target)), { method: "PUT", body: JSON.stringify(draft), keepalive: leaving }),
    refine: (l: string, text: string, quick: readonly string[], key: string) => json<DesignSendAnswer>(url(`${label(l)}/refine`), post({ text, quick, key })),
    retry: (l: string) => json<unknown>(url(`${label(l)}/retry`), post()),
    /** Stop, Remove, Restore: the card's More menu. Start Again is retry. */
    stop: (l: string) => json<unknown>(url(`${label(l)}/stop`), post()),
    remove: (l: string) => json<unknown>(url(`${label(l)}/remove`), post()),
    restore: (l: string) => json<unknown>(url(`${label(l)}/restore`), post()),
    history: () => json<DesignHistory>(url("/history")),
    coordinatorMessage: (text: string, key: string, images?: readonly string[]) => json<DesignSendAnswer>(url("/coordinator/message"), post({ text, key, ...(images?.length ? { images } : {}) })),
    /** Stores a pasted image where the coordinator's box can name it. */
    uploadImage: (file: File) => uploadImage(file, path),
    coordinatorAnswer: (id: string, answer: unknown) => json<unknown>(url("/coordinator/answer"), post({ id, answer })),
    /** What has been written so far of the page in progress; null when there is none. */
    live: async (l: string): Promise<{ version: number; draw?: number; text: string } | null> => {
      try {
        return await json<{ version: number; draw?: number; text: string }>(url(`${label(l)}/live`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    /** Where a frame may read the page in progress as it is written; null when none is being written, and for another computer's chat, whose card keeps its Writing note. */
    liveUrl: async (l: string): Promise<{ url: string; version: number; expires: number } | null> => {
      const route = url(`${label(l)}/live-url`);
      if (routeUrl(route).startsWith("/peer/")) return null;
      try {
        return await json<{ url: string; version: number; expires: number }>(route);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    /** A finished page's text; the page is never loaded as a document from Sova's origin. */
    page: async (l: string, version: number, images?: "small" | "full"): Promise<string> => {
      const res = await send(url(`${label(l)}/page`, `&v=${version}${images ? `&images=${images}` : ""}`));
      if (!res.ok) throw new ApiError(res.status === 404 ? "This page isn't there." : `This page couldn't be loaded (${res.status}).`, res.status);
      return res.text();
    },
    /** What a stopped design had written, kept as a still: sealed like a page. */
    stillPage: async (l: string, n: number, images?: "small" | "full"): Promise<string> => {
      const res = await send(url(`${label(l)}/page`, `&still=${n}${images ? `&images=${images}` : ""}`));
      if (!res.ok) throw new ApiError(res.status === 404 ? "This page isn't there." : `This page couldn't be loaded (${res.status}).`, res.status);
      return res.text();
    },
    assets: () => json<DesignAssetCatalogue>(url("/assets")),
    /** Your own uploaded images, into the chat's set: a run on Setup starts with them. */
    ownImages: (paths: readonly string[]) => json<{ refused: { what: string; reason: string }[] }>(url("/assets/own"), post({ paths })),
    /** A captured image as the page may show it; only "original" downloads. */
    assetUrl: (name: string, part: DesignAssetShown | "original") => routeUrl(url(`/assets/${encodeURIComponent(name)}/${part}`)),
    /** words: a screenshot's words for designers as you saved them; null gives them back to the Creative Director's. */
    imageNote: (name: string, change: { note?: string | null; kind?: string | null; words?: DesignShotWords | null }) => json<unknown>(url(`/images/${encodeURIComponent(name)}`), { method: "PATCH", body: JSON.stringify(change) }),
    imageDescribe: (name: string) => json<unknown>(url(`/images/${encodeURIComponent(name)}/describe`), post()),
    briefImage: (runId: string, name: string, use: boolean) => json<unknown>(url(`${run(runId)}/brief/image`), post({ name, use })),
    /** A pasted screenshot: Rebuild This Screen or Just Its Feel, your click over the Creative Director's. */
    briefScreen: (runId: string, name: string, use: "rebuild" | "feel") => json<unknown>(url(`${run(runId)}/brief/screenshot`), post({ name, use })),
    /** A coordinator screenshot, as an image URL the page may load. */
    shotUrl: (src: string) => routeUrl(src),
  };
}
export type DesignApi = ReturnType<typeof designApi>;
