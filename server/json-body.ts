// A request body read as one JSON object. A route that reads fields off its body takes it through
// here, so a body that is empty, not JSON, or JSON but no object (null, an array, a number, a
// string, a boolean) comes back as null and the route answers its own 400 sentence instead of
// throwing on a field read.
import type { Context } from "hono";

/** The body's JSON object, or null when the body is empty, not JSON, or any JSON value but a plain object. */
export async function readJsonObject(c: Context): Promise<Record<string, unknown> | null> {
  let parsed: unknown;
  try {
    parsed = await c.req.json();
  } catch {
    return null;
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
}
