import { createSignal } from "solid-js";
import type { ProfilesListing } from "../../shared/profiles";
import type { SessionProfileField } from "../../shared/protocol";
import { fetchProfiles } from "./api";
import { rowProfileShown, type DefaultListing } from "./profiles";

/**
 * The session rows' profile (§app.session-list/content-rules): a row names the profile its chat
 * started on only when it isn't this computer's default. The list holds no default of its own, so
 * this small store reads it (GET /api/profiles) per host the rows are on: this computer's under
 * "", a connected host's under its name, since a peer's rows are on that host's profiles. Each is
 * read the first time a row with a profile asks, taken from this tab's own Settings → Profiles
 * answers (Make Default), and read again when the tab becomes visible. Until a host's default is
 * known (never read, or the read failed) its rows name no profile, so a name never flashes.
 */

const [known, setKnown] = createSignal<ReadonlyMap<string, DefaultListing>>(new Map());
/** The hosts read or being read: each is asked once, then on each return to the tab. */
const asked = new Set<string>();
const reading = new Map<string, Promise<void>>();
let watching = false;

const slim = (l: DefaultListing): DefaultListing => ({ ...(l.defaultProfile ? { defaultProfile: l.defaultProfile } : {}), ...(l.joined ? { joined: l.joined } : {}) });

/** Take a fresh listing for a host ("" or null: this computer): this tab's own answer, or a read. */
export function noteProfilesListing(l: ProfilesListing | DefaultListing, host: string | null = null): void {
  const next = new Map(known());
  next.set(host ?? "", slim(l));
  setKnown(next);
}

/** What a host's default is known as, or undefined while it isn't. */
export const defaultListingOf = (host: string | null): DefaultListing | undefined => known().get(host ?? "");

function read(host: string): Promise<void> {
  const inFlight = reading.get(host);
  if (inFlight) return inFlight;
  const p = fetchProfiles(null, host || null)
    .then((l) => noteProfilesListing(l, host))
    // A failed read keeps what was known; a host never read stays unknown, and its rows name none.
    .catch(() => undefined)
    .finally(() => reading.delete(host));
  reading.set(host, p);
  return p;
}

function onVisible(): void {
  if (document.visibilityState !== "visible") return;
  for (const host of asked) void read(host);
}

/** Read a host's default once (a row with a profile asks); later reads come on each return to the tab. */
export function ensureDefaultProfile(host: string | null): void {
  const h = host ?? "";
  if (asked.has(h)) return;
  asked.add(h);
  void read(h);
  if (!watching && typeof document !== "undefined") {
    watching = true;
    document.addEventListener("visibilitychange", onVisible);
  }
}

/** The profile a session row names (its chat's started-on profile), or null: none, the default, or a default not yet known. */
export function rowProfileOf(profile: SessionProfileField | null | undefined, host: string | null): SessionProfileField | null {
  return profile && rowProfileShown(defaultListingOf(host), profile) ? profile : null;
}

/** The profile's hover text: "Profile: {name}", a project's with its project. */
export const rowProfileTitle = (p: Pick<SessionProfileField, "label" | "projectName">): string => `Profile: ${p.label}${p.projectName ? ` · ${p.projectName}` : ""}`;
