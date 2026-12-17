#!/usr/bin/env bun
// Installs a commit of Sova on bare Linux systems in containers, as a person would, and checks what it leaves
// running. Run by hand, never by the test suite (README.md beside this file). Every wait has a limit; cleanup
// removes only what carries LABEL, by exact name.
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const LABEL = "sova.install-check";
const PREFIX = "sova-install-check";
const USER = "tester";
const HOME = `/home/${USER}`;
const SRC = "file:///src/sova.git";
// What the installer and the card answer with. Kept here, in one place, so a change in either is one edit.
// The one question of the by-hand run (Enter = yes): anywhere in what came, as the sheet puts its cursor back up after it.
const YES = /\[[Yy]\/[Nn]\]/;
const PASSWORD = /password[^\n]*: ?$/i; // sudo's own prompt, asked once
const UNATTENDED = ["--yes", "--no-open"]; // case 2's switches
const SWITCHES = ["--yes", "--system-packages"]; // case 3: one of these named in its last line
const MISSING_EXIT = 3; // case 3: unattended, something missing, no switch
// The account-setup answer: "no" is exactly "no account works"; "unknown" never counts as no.
const SETUP = { path: "/api/settings/accounts/setup", ok: (j) => j?.connected === "no" };
// Sova's first start tells a new user by what is in the agent dir (server/first-start.ts) and records it in mode-first.json
// before it writes anything. What was there then (the installer's and `sova app`'s files) must be only these; extension
// links are links, not files. The installer here starts Sova itself, so the files changed after mode-first.json are the server's (by change time: a copy keeps its old mtime, never its ctime).
const BEFORE_FIRST_START = ["./settings.json", "./sova/app-server.log", "./sova/auth-token"];

const SYSTEMS = {
  arch: {
    image: "docker.io/library/archlinux@sha256:41533ff3bb032b592d715e3b9cb77853bb2135778af096eb618cec6e80eac08c",
    bare: `pacman -Syu --noconfirm --needed sudo curl ca-certificates && useradd -m -s /bin/bash ${USER} && echo '${USER} ALL=(ALL:ALL) ALL' > /etc/sudoers.d/${USER}`,
  },
  debian: {
    image: "docker.io/library/debian@sha256:a32b8984739287d78c4783b0825bdaaad187d157b16a98e0c0c5e5f2675d81fa",
    bare: `apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends sudo curl ca-certificates && rm -rf /var/lib/apt/lists/* && useradd -m -s /bin/bash -G sudo ${USER}`,
  },
  ubuntu: {
    image: "docker.io/library/ubuntu@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd",
    bare: `apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends sudo curl ca-certificates && rm -rf /var/lib/apt/lists/* && (userdel -r ubuntu 2>/dev/null; true) && useradd -m -s /bin/bash -G sudo ${USER}`,
  },
  fedora: {
    image: "registry.fedoraproject.org/fedora@sha256:0005c3654f184a2d37d45c1e9d9ab9e036b810af02b02d689aef0949bcf73b4a",
    bare: `dnf install -y sudo curl ca-certificates && dnf clean all && useradd -m -s /bin/bash -G wheel ${USER}`,
  },
};
const CASES = { 1: "by hand, at a terminal", 2: "unattended --yes, passwordless sudo", 3: "unattended, something missing, no switch", 4: "v0.22.1 → this commit from Settings (Arch)" };

// ---- arguments --------------------------------------------------------------------------------------------
const argv = Bun.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i < 0 ? dflt : argv[i + 1]; };
if (argv.includes("--help")) { console.log("bun scripts/install-check/run.mjs [--system arch,debian,ubuntu,fedora] [--case 1,2,3,4] [--ref <commit>] [--out <dir>] [--dry] | clean"); process.exit(0); }
const checkout = resolve(import.meta.dir, "../..");
const git = (...a) => {
  const r = Bun.spawnSync(["git", "-C", checkout, ...a], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" }, timeout: 600_000 });
  if (r.exitCode !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout.toString().trim();
};
const sha = git("rev-parse", "--verify", `${opt("--ref", "HEAD")}^{commit}`);
const old = git("rev-parse", "--verify", "v0.22.1^{commit}");
const systems = (opt("--system", "all") === "all" ? Object.keys(SYSTEMS) : opt("--system").split(","));
const cases = opt("--case", "1,2,3,4").split(",").map(Number);
for (const s of systems) if (!SYSTEMS[s]) throw new Error(`unknown system ${s}`);
for (const c of cases) if (!CASES[c]) throw new Error(`unknown case ${c}`);
const out = resolve(opt("--out", join(tmpdir(), "install-check", sha.slice(0, 12))));
const dry = argv.includes("--dry");

// ---- the engine: run, exec, build, rm, cp only, each with a limit --------------------------------------------
class Timeout extends Error {}
const engine = process.env.SOVA_INSTALL_ENGINE
  || (Bun.spawnSync(["docker", "version"], { stdout: "ignore", stderr: "ignore", timeout: 30_000 }).exitCode === 0 ? "docker" : "podman");
async function call(args, { limit = 240_000, input, ok = false } = {}) {
  const p = Bun.spawn([engine, ...args], { stdin: input === undefined ? "ignore" : new TextEncoder().encode(input), stdout: "pipe", stderr: "pipe" });
  let late = false;
  const t = setTimeout(() => { late = true; p.kill("SIGKILL"); }, limit);
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  clearTimeout(t);
  if (late) throw new Timeout(`${engine} ${args.slice(0, 3).join(" ")} … did not finish in ${limit / 1000} s\n${o}${e}`.slice(-3000));
  if (ok && code !== 0) throw new Error(`${engine} ${args.slice(0, 4).join(" ")} … failed (${code})\n${(o + e).slice(-3000)}`);
  return { code, out: o, err: e, text: o + e };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const imageOf = (s) => `localhost/${PREFIX}-${s}:bare`;
const nameOf = (s, c) => `${PREFIX}-${sha.slice(0, 12)}-${s}-${c}`;

if (argv[0] === "clean") {
  // Exact names only: every container and image this script can have made.
  for (const s of Object.keys(SYSTEMS)) {
    for (const c of Object.keys(CASES)) console.log(`rm ${nameOf(s, c)}: ${(await call(["rm", "-f", nameOf(s, c)])).code}`);
    console.log(`image rm ${imageOf(s)}: ${(await call(["image", "rm", imageOf(s)])).code}`);
  }
  process.exit(0);
}

// ---- the source: a bare repository of the commit, its script, read-only in every container ----------------
mkdirSync(out, { recursive: true });
const src = mkdtempSync(join(tmpdir(), "install-check-src-"));
function makeSource() {
  const bare = join(src, "sova.git");
  git("init", "-q", "--bare", "--initial-branch=master", bare);
  git("push", "-q", bare, `${sha}:refs/heads/master`, `${sha}:refs/tags/stable`, "refs/tags/v0.22.1:refs/tags/v0.22.1");
  writeFileSync(join(src, "install.sh"), git("show", `${sha}:scripts/install.sh`) + "\n");
  writeFileSync(join(src, "install-v0.22.1.sh"), git("show", `${old}:scripts/install.sh`) + "\n");
  chmodSync(src, 0o755); // the person in the container is not this folder's owner
}

// ---- one container: a computer with a person on it ---------------------------------------------------------
const password = `pw-${crypto.randomUUID().slice(0, 12)}`;
const strip = (s) => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\x1b[()][A-Z0-9]|\x1b[78=>]/g, "");
const login = ["env", "-i", `HOME=${HOME}`, `USER=${USER}`, `LOGNAME=${USER}`, "SHELL=/bin/bash", "LANG=C.UTF-8", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"];

async function image(s, log) {
  log(`build ${imageOf(s)} from ${SYSTEMS[s].image}`);
  const file = `FROM ${SYSTEMS[s].image}\nRUN ${SYSTEMS[s].bare}\nLABEL ${LABEL}=1\n`;
  await call(["build", "-q", "--label", `${LABEL}=1`, "-t", imageOf(s), "-"], { limit: 1_200_000, ok: true, input: file });
}
async function start(s, c, log) {
  const name = nameOf(s, c);
  await call(["rm", "-f", name], { limit: 120_000 });
  await call(["run", "-d", "--name", name, "--label", `${LABEL}=1`, "--init", "--memory", "6g", "--cpus", "4",
    "-v", `${src}:/src:ro`, imageOf(s), "sleep", "7200"], { limit: 300_000, ok: true });
  await call(["exec", "-i", "--user", "root", name, "chpasswd"], { input: `${USER}:${password}\n`, ok: true });
  // The mounted source belongs to another user in here: git would refuse it as of dubious ownership. GitHub's never is.
  await call(["exec", "-i", "--user", "root", name, "sh", "-c", "cat >> /etc/gitconfig"], { input: "[safe]\n\tdirectory = /src/sova.git\n", ok: true });
  log(`container ${name} started`);
  return name;
}
const root = (name, cmd, limit = 900_000) => call(["exec", "--user", "root", name, "bash", "-c", cmd], { limit, ok: true });
const as = (name, cmd, { limit = 120_000, env = [] } = {}) => call(["exec", "--user", USER, "--workdir", HOME, name, ...login, ...env, "bash", "-c", cmd], { limit });

/** Type `cmd` as the person. With tty: a pseudo-terminal of 80 columns that answers y and the password. */
async function type(name, cmd, { tty = false, env = [], limit = 1_800_000 } = {}) {
  const args = [engine, "exec", ...(tty ? ["-it"] : []), "--user", USER, "--workdir", HOME, name, ...login, `TERM=${tty ? "xterm-256color" : "dumb"}`, ...env, "bash", "-c", cmd];
  let raw = "", seen = 0, last = Date.now();
  const answers = [];
  const take = (s) => { raw += s; last = Date.now(); };
  let proc;
  if (tty) {
    const dec = new TextDecoder();
    proc = Bun.spawn(args, { terminal: { cols: 80, rows: 30, data: (_t, d) => take(dec.decode(d, { stream: true })) } });
  } else {
    proc = Bun.spawn(args, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    for (const st of [proc.stdout, proc.stderr]) (async () => { const dec = new TextDecoder(); for await (const b of st) take(dec.decode(b, { stream: true })); })().catch(() => {});
  }
  let code = null, hung = false;
  const started = Date.now();
  const done = proc.exited.then((x) => { code = x; });
  while (code === null) {
    await Promise.race([done, sleep(200)]);
    if (code !== null) break;
    if (Date.now() - started > limit) { hung = true; proc.kill("SIGKILL"); break; }
    if (!tty || raw.length <= seen || Date.now() - last < 300) continue;
    const tail = strip(raw.slice(seen)).split(/\r?\n/).at(-1) ?? "";
    const yes = !answers.some((a) => a.startsWith("y at:")) && YES.test(strip(raw.slice(seen))); // answered once; a redraw repeats it
    const send = PASSWORD.test(tail) ? [`${password}\r`, "password"] : yes ? ["y\r", "y at: [Y/n]"] : null;
    if (send) { seen = raw.length; answers.push(send[1]); proc.terminal.write(send[0]); }
    else if (Date.now() - last > 3000 && /[?:>] *$/.test(tail)) { seen = raw.length; answers.push(`Enter at: ${tail.trim().slice(-80)}`); proc.terminal.write("\r"); }
  }
  await sleep(200);
  return { code, hung, answers, text: strip(raw), seconds: Math.round((Date.now() - started) / 1000) };
}

/** curl inside the container: {status, body}. */
async function get(name, path, { method = "GET", body, headers = [], port = 4800 } = {}) {
  const h = headers.flatMap((x) => ["-H", x]);
  const r = await call(["exec", "--user", USER, name, "curl", "-sS", "-m", "20", "-X", method, ...h,
    ...(body === undefined ? [] : ["-H", "content-type: application/json", "--data", JSON.stringify(body)]),
    "-w", "\n%{http_code}", `http://127.0.0.1:${port}${path}`], { limit: 60_000 });
  const lines = r.out.split("\n");
  return { status: Number(lines.pop()) || 0, body: lines.join("\n"), err: r.err.trim() };
}
const json = (b) => { try { return JSON.parse(b); } catch { return null; } };
async function health(name, want, limit) {
  const end = Date.now() + limit;
  let last = null;
  while (Date.now() < end) {
    const r = await get(name, "/api/health");
    last = json(r.body)?.head ?? (r.err || `status ${r.status}`);
    if (last === want) return { ok: true, head: last };
    await sleep(2000);
  }
  return { ok: false, head: last };
}
/** The installed Sova running: started by the launcher when the install didn't start it. */
async function running(name, want, log, env = []) {
  let h = await health(name, want, 10_000);
  if (!h.ok) {
    log("nothing answers on 4800: starting ~/.local/bin/sova in the background");
    await call(["exec", "-d", "--user", USER, "--workdir", HOME, name, ...login, ...env, "bash", "-c", "exec ~/.local/bin/sova > ~/sova-server.log 2>&1"], { limit: 60_000 });
    h = await health(name, want, 180_000);
  }
  if (!h.ok) log(`server log:\n${(await as(name, "tail -n 40 ~/sova-server.log")).text}`);
  return h;
}
async function pageCookie(name) {
  await as(name, "~/.local/bin/sova token >/dev/null 2>&1; true");
  const token = (await as(name, "cat ~/.pi/agent/sova/auth-token")).out.trim();
  const hash = new Bun.CryptoHasher("sha256").update(`${HOME}/.pi/agent`).digest("hex").slice(0, 8);
  return [`cookie: sova_token_${hash}=${token}`, "sec-fetch-site: same-origin"];
}

/** The checks after a good install (cases 1 and 2). */
async function afterInstall(name, log) {
  const fails = [];
  const h = await running(name, sha, log);
  if (!h.ok) fails.push(`/api/health head ${h.head}, want ${sha.slice(0, 12)}`);
  // `sova app` as a person runs it next (no browser in here: it opens nothing), then what the first start saw.
  await as(name, "timeout 20 ~/.local/bin/sova app >/dev/null 2>&1 </dev/null; true", { limit: 60_000 });
  const agent = await as(name, "cd ~/.pi/agent && cat mode-first.json; echo; echo ---; find . -type f ! -cnewer mode-first.json ! -name mode-first.json | sort; echo ---; find . -type f | sort");
  const [first, before = "", all = ""] = agent.out.split(/^---$/m);
  log(`agent dir: mode-first.json ${first.trim()}\nthere at the first start:\n${before.trim()}\nnow:\n${all.trim()}`);
  if (json(first)?.newUser !== true) fails.push(`first start did not read a new user: mode-first.json ${first.trim().slice(0, 120)}`);
  const extra = before.split("\n").filter((f) => f && !BEFORE_FIRST_START.includes(f));
  if (extra.length) fails.push(`the installer or sova app left ${extra.join(" ")} in the agent dir (first-start.ts tells a new user by these files)`);
  const page = await get(name, "/");
  if (page.status !== 200 || !page.body.includes("<script")) fails.push(`the page: status ${page.status}`);
  const setup = await get(name, SETUP.path, { headers: await pageCookie(name) });
  log(`${SETUP.path}: ${setup.status} ${setup.body.slice(0, 300)}`);
  if (setup.status !== 200 || !SETUP.ok(json(setup.body))) fails.push(`account setup: ${setup.status} ${setup.body.slice(0, 120)}`);
  // The chat's Node stand-in is written when a chat process starts: an empty scratch chat starts one.
  const chat = await get(name, "/api/sessions", { method: "POST", headers: await pageCookie(name), body: { scratch: true } });
  log(`scratch chat: ${chat.status} ${chat.body.slice(0, 200)}`);
  await as(name, "for i in $(seq 60); do [ -x ~/.pi/agent/sova/node/node ] && exit 0; sleep 1; done; exit 1", { limit: 90_000 });
  const node = await as(name, "PATH=/usr/local/bin:/usr/bin:/bin:$HOME/.pi/agent/sova/node node --version");
  log(`node from a chat's PATH: ${node.text.trim()}`);
  if (!/^v\d+\./.test(node.out.trim())) fails.push(`node --version from a chat's PATH: ${node.text.trim().slice(0, 120)}`);
  return fails;
}

/** The installer's own start (a by-hand or --yes run): its last line says Sova runs. */
const started = (r) => (/Sova is running(: |[\s\S]{0,200}?)http:\/\/127\.0\.0\.1/.test(r.text) ? [] : ["the installer did not say Sova is running"]);
const oneLiner = (file, args = "") => `curl -fsSL file:///src/${file} | bash -s --${args ? ` ${args}` : ""}`;

async function runCase(s, c, log) {
  const name = await start(s, c, log);
  try {
    const env = [`SOVA_REPO=${SRC}`];
    if (c === 1) {
      const r = await type(name, oneLiner("install.sh"), { tty: true, env });
      log(`exit ${r.code}${r.hung ? " (hung)" : ""} in ${r.seconds}s; answers: ${r.answers.join(" | ")}\n--- terminal ---\n${r.text}`);
      if (r.code !== 0) return [`install exited ${r.code}${r.hung ? " (hung at its limit)" : ""}`];
      // One list, one yes, one password: any other question answered is a failure, not a pass.
      const n = (w) => r.answers.filter((a) => a.startsWith(w)).length;
      const asked = n("Enter at:") || n("y at:") > 1 || n("password") > 1 ? [`asked more than one yes and one password: ${r.answers.join(" | ")}`] : [];
      return [...asked, ...started(r), ...(await afterInstall(name, log))];
    }
    if (c === 2) {
      await root(name, `echo '${USER} ALL=(ALL:ALL) NOPASSWD: ALL' > /etc/sudoers.d/zz-nopasswd`);
      const r = await type(name, oneLiner("install.sh", UNATTENDED.join(" ")), { env });
      log(`exit ${r.code}${r.hung ? " (hung)" : ""} in ${r.seconds}s\n--- output ---\n${r.text}`);
      if (r.code !== 0) return [`install exited ${r.code}${r.hung ? " (hung at its limit)" : ""}`];
      return [...started(r), ...(await afterInstall(name, log))];
    }
    if (c === 3) {
      const r = await type(name, oneLiner("install.sh"), { env, limit: 300_000 });
      log(`exit ${r.code}${r.hung ? " (hung)" : ""} in ${r.seconds}s\n--- output ---\n${r.text}`);
      const fails = [];
      if (r.code !== MISSING_EXIT) fails.push(`exit ${r.code}${r.hung ? " (hung: it waited)" : ""}, want ${MISSING_EXIT}`);
      if (!SWITCHES.some((sw) => r.text.includes(sw))) fails.push(`no switch named (${SWITCHES.join(", ")})`);
      return fails;
    }
    // Case 4: the released v0.22.1, which needs Node, npm, git and unzip already there: added here, in this container only.
    log("adding nodejs npm git unzip (v0.22.1 needs them; the bare layer has none)");
    await root(name, "pacman -S --noconfirm --needed nodejs npm git unzip");
    const r = await type(name, oneLiner("install-v0.22.1.sh", "--no-service"), { env: [...env, "SOVA_REF=v0.22.1"] });
    log(`v0.22.1 install: exit ${r.code} in ${r.seconds}s\n${r.text.slice(-3000)}`);
    if (r.code !== 0) return [`v0.22.1 install exited ${r.code}`];
    const upd = [`SOVA_UPDATES_REPO_URL=${SRC}`];
    const h = await running(name, old, log, upd);
    if (!h.ok) return [`v0.22.1 not running: head ${h.head}`];
    const headers = await pageCookie(name);
    const check = await get(name, "/api/updates/check", { method: "POST", headers, body: {} });
    log(`check: ${check.status} ${check.body.slice(0, 600)}`);
    if (check.status !== 200) return [`update check: ${check.status} ${check.body.slice(0, 160)}`];
    const apply = await get(name, "/api/updates/apply", { method: "POST", headers, body: { target: sha, confirm: true } });
    log(`apply: ${apply.status} ${apply.body.slice(0, 600)}`);
    if (apply.status >= 300) return [`apply: ${apply.status} ${apply.body.slice(0, 160)}`];
    // The job, as Settings shows it: every step logged, the case over as soon as it ends (30 min at most).
    const job = "$(ls -td ~/.pi/agent/sova/updates/jobs/*/ | head -1)";
    let state = null, seen = "";
    for (const end = Date.now() + 1_800_000; Date.now() < end && (!state || state.state === "running"); await sleep(3000)) {
      state = json((await as(name, `cat "${job}state.json"`)).out);
      const now = `${state?.state} ${state?.step ?? ""}`;
      if (now !== seen) log(`job: ${(seen = now)} ${state?.detail ?? ""}`);
    }
    const jobLog = (await as(name, `tail -n 80 "${job}log.txt"`)).text;
    log(`job log:\n${jobLog}`);
    const after = await health(name, sha, 120_000);
    return [...(state?.state === "succeeded" ? [] : [`the job: ${state?.state ?? "no state"} ${state?.detail ?? ""}`]),
      ...(/^\S*\s*(\[sudo\]|sudo:)/m.test(jobLog) ? ["the upgrade called sudo"] : []),
      ...(after.ok ? [] : [`after the upgrade /api/health head ${after.head}, want ${sha.slice(0, 12)}`])];
  } finally {
    await call(["rm", "-f", name], { limit: 300_000 }).catch((e) => log(`(${name} not removed: ${e.message.split("\n")[0]})`));
  }
}

// ---- the run ------------------------------------------------------------------------------------------------
const results = [];
const plan = systems.flatMap((s) => cases.filter((c) => c !== 4 || s === "arch").map((c) => [s, c]));
console.log(`engine ${engine}; commit ${sha}; v0.22.1 ${old}; logs ${out}`);
console.log(plan.map(([s, c]) => `  ${s} case ${c}: ${CASES[c]}`).join("\n"));
if (dry) { rmSync(src, { recursive: true, force: true }); process.exit(0); }
try {
  makeSource();
  for (const s of systems) {
    const mine = plan.filter(([x]) => x === s);
    if (!mine.length) continue;
    const sysLog = join(out, `${s}.log`);
    try { await image(s, (m) => appendFileSync(sysLog, `${m}\n`)); } catch (e) {
      for (const [, c] of mine) results.push({ s, c, verdict: "BROKEN RUN", why: `image: ${e.message.split("\n").slice(0, 3).join(" ")}` });
      continue;
    }
    for (const [, c] of mine) { // one container at a time per system
      const file = join(out, `${s}-case${c}.log`);
      const log = (m) => appendFileSync(file, `[${new Date().toISOString()}] ${m}\n`);
      writeFileSync(file, `${s} case ${c}: ${CASES[c]}\ncommit ${sha}\n`);
      console.log(`${s} case ${c} …`);
      let verdict, why;
      try {
        const fails = await runCase(s, c, log);
        verdict = fails.length ? "FAIL" : "pass";
        why = fails.join("; ");
      } catch (e) {
        verdict = "BROKEN RUN";
        why = e.message.split("\n")[0];
        log(`harness: ${e.stack ?? e.message}`);
      }
      log(`verdict: ${verdict} ${why}`);
      results.push({ s, c, verdict, why });
      console.log(`  ${verdict} ${why}`);
    }
  }
} finally {
  rmSync(src, { recursive: true, force: true });
}
const table = [`commit ${sha} (${engine})`, "", "| system | case | verdict | why |", "| --- | --- | --- | --- |",
  ...results.map((r) => `| ${r.s} | ${r.c} ${CASES[r.c]} | ${r.verdict} | ${r.why.replaceAll("|", "/").slice(0, 300)} |`)].join("\n");
writeFileSync(join(out, "summary.md"), `${table}\n`);
console.log(`\n${table}\n\nlogs: ${out}`);
process.exit(results.every((r) => r.verdict === "pass") ? 0 : 1);
