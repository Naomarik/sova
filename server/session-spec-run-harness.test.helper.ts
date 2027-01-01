// The throwaway server, the scripted model and the project the Spec tab's full run needs, for the files that run its acts.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before } from "node:test";
import { builtApp } from "./built-app.test.helper";
import { ModelControl, scriptedModel, type ScriptedModel } from "./session-spec-model.test.helper";
import { agentFiles, harbor, list, type Target } from "./session-spec-run.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";
import { launchTourBrowser } from "./tours/browser";

const APP = await builtApp(), SHOTS = join(import.meta.dirname, "../.cache/spec-run");
/** `project`: makes the project, and whatever else has to be there before the server first starts; Harbor by itself unless said. */
export function runHarness(project_: (dirs: { scratch: string; agentDir: string; chatHomes: string; work: string }) => string = ({ work }) => harbor(join(work, "harbor"))): { t: Target; s: HermeticServer } {
  const h = {} as { t: Target; s: HermeticServer };
  let s: HermeticServer, model: ScriptedModel, t: Target;
  before(async () => {
    model = await scriptedModel();
    let project = "";
    s = await startHermeticServer({
      env: { SOVA_DIST: APP, SOVA_PROJECT_NO_SYSTEMD: "1", SOVA_SHARE_HOST: "127.0.0.1", SOVA_SHARE_PORT: "0" }, extensions: ["subagents", "worktrees", "spec"],
      prepare: (dirs) => {
        const { agentDir } = dirs;
        for (const [file, value] of Object.entries(agentFiles(model.port))) writeFileSync(join(agentDir, file), JSON.stringify(value, null, 2));
        project = project_(dirs);
      },
    });
    // A chat presents the install's token file, as beside a person's own server; the hermetic one is only told its token.
    writeFileSync(join(s.agentDir, "sova", "auth-token"), `${s.token}\n`);
    t = {
      log: (line) => void appendFileSync(join(SHOTS, "log.txt"), `${line}\n`),
      base: s.base, token: s.token, agentDir: s.agentDir, project, model: new ModelControl(`http://127.0.0.1:${model.port}`), browser: await launchTourBrowser(),
      shot: async (page, name) => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }); }, // to look at by hand
    };
    mkdirSync(SHOTS, { recursive: true });
    await list(t);
    Object.assign(h, { t, s });
  }, { timeout: 240_000 });
  after(async () => {
    await t?.browser.close();
    // A sandboxed worker makes the policy's three cache folders in the home, empty: take away those, and only empty ones.
    for (const name of [".cache", ".npm", ".m2"]) if (existsSync(join(s.home, name))) rmdirSync(join(s.home, name));
    const changed = await s?.stop();
    await model?.close();
    assert.deepEqual(changed ?? [], [], "the sentinel HOME changed");
  });
  return h;
}
