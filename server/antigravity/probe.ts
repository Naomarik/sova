// Asking agy where it stands (§app/antigravity-provider): installed, new enough, signed in, which plan, which
// models. A throwaway `initialize` + `session/new` in Sova's own settings folder, never a prompt, so no model call.
// Sova never reads the sign-in: this is agy's own answer. Pi-free.
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ANTIGRAVITY_MIN_VERSION, type AntigravityStatus, versionAtLeast } from "../../shared/antigravity";
import { AgyClient, isSignInRequired } from "./acp";
import { type AntigravityCatalog, type AntigravityModel, DEFAULT_CONTEXT_WINDOW, saveAntigravityCatalog, selectOption } from "./catalog";
import { antigravityRoot } from "./launch";
import { SovaMcpServer } from "./mcp-server";
import { ensureProfile, RELAY_SOCKET_ENV, RELAY_TOKEN_ENV } from "./profile";

export interface ProbeResult {
  status: AntigravityStatus;
  models?: AntigravityModel[];
}

const ORDER = ["minimal", "low", "medium", "high", "xhigh", "max"];
const byLadder = (a: string, b: string) => (ORDER.indexOf(a) < 0 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) < 0 ? 99 : ORDER.indexOf(b));

/** Ask agy; on success store its model list (`save` false leaves the catalog alone). Never throws. */
export async function probeAntigravity(opts: { timeoutMs?: number; save?: boolean } = {}): Promise<ProbeResult> {
  const checkedAt = Date.now();
  let client: AgyClient | null = null;
  let mcp: SovaMcpServer | null = null;
  const cwd = join(antigravityRoot(), "probe", `${process.pid}-${checkedAt}`);
  let size = 0;
  try {
    const files = ensureProfile();
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    mcp = new SovaMcpServer({ tools: () => [], onCall: (c) => c.answer({ content: [{ type: "text", text: "no tools here" }], isError: true }) });
    await mcp.ready();
    client = new AgyClient({
      cwd,
      profileDir: files.dir,
      extraEnv: mcp.env(RELAY_SOCKET_ENV, RELAY_TOKEN_ENV),
      onUpdate: (_sid, u) => {
        if (u.sessionUpdate === "usage_update" && typeof (u as { size?: unknown }).size === "number") size = (u as { size: number }).size;
      },
      onPermission: () => null,
    });
    const c = client;
    const work = (async (): Promise<ProbeResult> => {
      let init;
      try {
        init = await c.initialize();
      } catch (err) {
        if ((c.exit?.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return { status: { state: "not-installed", checkedAt } };
        throw err;
      }
      const version = init.agentInfo?.version;
      if (version && !versionAtLeast(version, ANTIGRAVITY_MIN_VERSION)) return { status: { state: "too-old", version, checkedAt } };
      let session;
      try {
        session = await c.startConversation(cwd);
      } catch (err) {
        if (isSignInRequired(err)) return { status: { state: "not-signed-in", ...(version ? { version } : {}), checkedAt } };
        throw err;
      }
      const plan = session._meta?.antigravity?.tier?.name;
      const modelOpt = selectOption(session.configOptions, "model");
      const models: AntigravityModel[] = [];
      for (const m of modelOpt?.values ?? []) {
        // Each model's own thinking levels: setting a model is no model call.
        const r = await c.setConfigOption(session.sessionId, "model", m.value).catch(() => null);
        const level = selectOption(r?.configOptions ?? session.configOptions, "thought_level");
        const efforts = (level?.values ?? []).map((v) => v.value).sort(byLadder);
        models.push({ id: m.value, name: m.name, efforts, ...(level?.current ? { defaultEffort: level.current } : {}) });
      }
      await c.closeSession(session.sessionId).catch(() => undefined);
      if (opts.save !== false && models.length > 0) {
        const catalog: AntigravityCatalog = { models, contextWindow: size > 0 ? size : DEFAULT_CONTEXT_WINDOW, ...(version ? { version } : {}), at: checkedAt };
        saveAntigravityCatalog(catalog);
      }
      return { status: { state: "signed-in", ...(version ? { version } : {}), ...(plan ? { plan } : {}), checkedAt }, models };
    })();
    const timeout = new Promise<ProbeResult>((r) => setTimeout(() => r({ status: { state: "error", reason: "Antigravity didn't answer in time.", checkedAt } }), opts.timeoutMs ?? 30_000).unref?.());
    return await Promise.race([work, timeout]);
  } catch (err) {
    if ((client?.exit?.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return { status: { state: "not-installed", checkedAt } };
    return { status: { state: "error", reason: err instanceof Error ? err.message : String(err), checkedAt } };
  } finally {
    mcp?.close();
    await client?.stop().catch(() => undefined);
    try {
      rmSync(cwd, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}
