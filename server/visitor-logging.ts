import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { VisitorLogging } from "../shared/public-links";
import { inForce } from "../shared/settings/in-force";
import { PUBLIC_LINKS } from "../shared/settings/public-links";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { stateRoot } from "./state-root";

/**
 * The host's two visitor switches (§mesh.public/visitor-log): `<stateRoot>/visitor-logging.json`
 * `{version: 1, logVisitors, forwardIp}`, 0600, written atomically. Read whole: a missing file or anything
 * not exactly that shape is both off.
 *
 * This module is the store's one read point (rule R3): visitorLoggingInForce answers both switches' value in force,
 * what is stored and why (shared/settings/in-force.ts), read afresh at every call (a hand edit applies at the next
 * read, with no restart and no cache), and readVisitorLogging, which every consumer and the row's GET call, is its values.
 */

export const VISITOR_LOGGING_FILE = "visitor-logging.json";
const fileOf = (): string => join(stateRoot(), VISITOR_LOGGING_FILE);

export type VisitorLoggingInForce = InForceOf<"public-links.log-visitors" | "public-links.forward-ip">;

/** The document, when it is exactly the shape (version 1, both booleans, nothing else); else null (both off). */
function wholeDoc(doc: unknown): { version: 1; logVisitors: boolean; forwardIp: boolean } | null {
  const v = doc as Record<string, unknown> | null;
  return v && typeof v === "object" && v.version === 1 && typeof v.logVisitors === "boolean" && typeof v.forwardIp === "boolean" && Object.keys(v).length === 3
    ? (v as { version: 1; logVisitors: boolean; forwardIp: boolean })
    : null;
}

/** The read point: both switches in force, the file read afresh. Missing is each default; a file not exactly the shape holds neither (both off). */
export function visitorLoggingInForce(): VisitorLoggingInForce {
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(fileOf(), "utf8"));
  } catch (err) {
    // Missing: nothing stored. There but unreadable or not JSON: a document that holds no value.
    doc = (err as NodeJS.ErrnoException)?.code === "ENOENT" ? undefined : null;
  }
  // Read whole: one unusable value and neither is stored.
  const parse = (raw: unknown, d: unknown) => (wholeDoc(d) && typeof raw === "boolean" ? raw : undefined);
  return {
    "public-links.log-visitors": inForce(PUBLIC_LINKS["public-links.log-visitors"], { doc, parse }),
    "public-links.forward-ip": inForce(PUBLIC_LINKS["public-links.forward-ip"], { doc, parse }),
  };
}

/** Both switches' values in force (the row's GET and every consumer). */
export function readVisitorLogging(): VisitorLogging {
  const v = visitorLoggingInForce();
  return { logVisitors: v["public-links.log-visitors"].value, forwardIp: v["public-links.forward-ip"].value };
}

/** A PUT body: both booleans, nothing else; null otherwise. */
export function parseVisitorLogging(body: unknown): VisitorLogging | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.logVisitors !== "boolean" || typeof b.forwardIp !== "boolean" || Object.keys(b).length !== 2) return null;
  return { logVisitors: b.logVisitors, forwardIp: b.forwardIp };
}

export function writeVisitorLogging(next: VisitorLogging): VisitorLogging {
  const path = fileOf();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, logVisitors: next.logVisitors, forwardIp: next.forwardIp }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
  return readVisitorLogging();
}
