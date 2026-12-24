// Starting a chat Sova keeps to itself (a merge reviewer, an extension's check chat) that can run commands or write:
// it is made with no message, its own sandbox is turned on and enforced in full, and only then is it sent anything. A
// chat that can't be sealed, or takes no first message, is retired here, so a failed start leaves nothing running.
// Harness-neutral: the chat is reached through injected deps; `confineLive` is the live one.
export type Sealed = { ok: true; status: string } | { ok: false; why: string };

export interface SealedStart {
  /** Turn its sandbox on and answer once it is enforced; absent: nothing here can. */
  confine?(path: string): Promise<Sealed>;
  /** Send it its first message. */
  prompt?(path: string, text: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Stop and put away a chat whose start failed. */
  retire(path: string): void;
}

/** Seal the chat at `path`, then send `text`. `at` says which step refused. */
export async function sealAndSend(path: string, text: string, deps: SealedStart): Promise<{ ok: true } | { ok: false; at: "seal" | "send"; why: string }> {
  const sealed: Sealed = deps.confine
    ? await deps.confine(path).catch((err: unknown) => ({ ok: false as const, why: err instanceof Error ? err.message : String(err) }))
    : { ok: false, why: "nothing here can turn its sandbox on" };
  if (!sealed.ok) {
    deps.retire(path);
    return { ok: false, at: "seal", why: sealed.why };
  }
  return sendFirst(path, text, deps);
}

/** The first message alone, for a chat with nothing to confine. */
export async function sendFirst(path: string, text: string, deps: Pick<SealedStart, "prompt" | "retire">): Promise<{ ok: true } | { ok: false; at: "send"; why: string }> {
  const sent = deps.prompt ? await deps.prompt(path, text).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) })) : { ok: false as const, error: "nothing here can send it its message" };
  if (sent.ok) return { ok: true };
  deps.retire(path);
  return { ok: false, at: "send", why: sent.error };
}

/** What such a chat's sandbox state means for a shell or a fix: only full enforcement confines it (an unattended
 *  chat never runs on a partial one, as the sandbox's own unattended paths refuse it); null while it is still coming on. */
export function confinedBy(info: { on: boolean; enforcement: string; status: string; starting?: true } | null): { ok: true; status: string } | { ok: false; why: string } | null {
  if (info?.on && info.enforcement === "full") return { ok: true, status: info.status };
  if (!info || info.starting) return null;
  if (info.on === false) return { ok: false, why: info.status || "it stayed off" };
  if (info.enforcement === "partial") return { ok: false, why: `its enforcement is only partial${info.status ? ` (${info.status})` : ""}` };
  if (info.enforcement === "unavailable") return { ok: false, why: info.status || "nothing enforces it here" };
  return null;
}

/** Turn a chat's own sandbox on (raising it needs no click) and wait for it to be enforced in full; anything
 *  else is why not. */
export async function confineLive(path: string): Promise<{ ok: true; status: string } | { ok: false; why: string }> {
  const { acquireChatHandle } = await import("./chat-handle");
  const chat = await acquireChatHandle(path);
  const applied = await chat.applySandbox("on");
  if (applied.outcome === "unsupported") return { ok: false, why: "this runtime has no sandbox" };
  for (let i = 0; i < 40; i++) {
    const v = confinedBy(await chat.sandboxInfo());
    if (v) return v;
    await new Promise((res) => setTimeout(res, 250));
  }
  return { ok: false, why: "it didn't come on within 10 s" };
}
