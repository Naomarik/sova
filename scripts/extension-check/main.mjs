// The check itself (scripts/extension-check.mjs): its options, what it reads and runs, in order, and what it says.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { EXTENSION_DESCRIPTION } from "../../server/extension-fingerprint.ts";
import { cleanUp, interrupted } from "./copies.mjs";
import { LOOK, mayStart, reasonsSaid } from "./places.mjs";
import { readDescribed, readFiles, readLast } from "./read.mjs";
import { checkLanding, checkProgram } from "./run.mjs";

const USAGE = `node scripts/extension-check.mjs <extension's folder> [options]
  --last <folder>       the last release's folder: names what this one no longer has
  --ask <path>          one more GET to compare between the two copies, such as /api/notes; may be repeated
  --landing <command>   your check at landing, run by sh in a copy of each project folder below
  --passes <folder>     a project it should let land
  --stops <folder>      a project it should not let land

It runs the extension's program and your landing check as you, with no sandbox, in copies in a throwaway folder. Before each
it looks through what it would copy, for full paths to real places on this computer in their usual spellings, and doesn't run
it when there is one: it names at most six files with the first place in each, and counts the rest. It doesn't look for a path
that is built while something runs, packed (an archive, a project's history) or unusually written, nor in the command you
give --landing. What finds a real place so, or talks to a service on a fixed port such as your database, still reaches it:
only check code you trust.
Exit code: 0 nothing to fix in what was checked, 1 something to fix, 2 it couldn't judge, or didn't run one of the two.`;

/** It couldn't judge: exit 2. */
class CantJudge extends Error {}

function optionsOf(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { last: { type: "string" }, ask: { type: "string", multiple: true }, landing: { type: "string" }, passes: { type: "string" }, stops: { type: "string" }, help: { type: "boolean", short: "h" } } });
  } catch (err) {
    throw new CantJudge(`${err.message}\n\n${USAGE}`);
  }
  const { values: v, positionals } = parsed;
  if (v.help) return { help: true };
  const wrong = (why) => new CantJudge(`${why}\n\n${USAGE}`);
  if (positionals.length !== 1) throw wrong(positionals.length ? "Name one extension's folder." : "Name the extension's folder.");
  for (const path of v.ask ?? []) if (!/^\/(?!\/)/.test(path)) throw wrong(`--ask takes a path of the program, starting with one /: ${path}`);
  if (v.landing !== undefined && !v.landing.trim()) throw wrong("--landing needs a command.");
  if (v.landing !== undefined && !v.passes && !v.stops) throw wrong("--landing needs a project's folder: --passes, --stops or both.");
  if (v.landing === undefined && (v.passes !== undefined || v.stops !== undefined)) throw wrong("--passes and --stops need --landing.");
  const folder = (path, what) => {
    const at = resolve(path);
    try {
      if (statSync(at).isDirectory()) return at;
    } catch {
      // said below
    }
    throw new CantJudge(`${what} isn't a folder: ${at}`);
  };
  return {
    folder: folder(positionals[0], "The extension"),
    last: v.last === undefined ? null : folder(v.last, "--last"),
    ask: v.ask ?? [],
    landing: v.landing === undefined ? null : { command: v.landing, cases: [["passes", true], ["stops", false]].filter(([k]) => v[k] !== undefined).map(([k, lands]) => ({ folder: folder(v[k], `--${k}`), lands })) },
  };
}

const say = (line = "") => process.stdout.write(`${line}\n`);

async function check(o) {
  const { described, findings } = readDescribed(o.folder);
  const entry = described?.entry;
  const notes = [];
  const notChecked = [];
  say(entry ? `Checking ${entry.title} (${entry.id}), which needs a Sova with extension contract ${described.needs} or later.` : `Checking ${o.folder}.`);

  const files = readFiles(o.folder, entry);
  findings.push(...files.findings);
  notes.push(...files.notes);
  if (files.notRead.length) notChecked.push(`what is in ${files.notRead.slice(0, 6).join(", ")}${files.notRead.length > 6 ? ` and ${files.notRead.length - 6} more` : ""}: approval doesn't cover it, or it isn't text`);

  if (files.late) notChecked.push(`${files.late} and what comes after it, for what ties it to this computer: reading took more than ${LOOK.ms / 1000} s`);

  if (o.last) {
    try {
      findings.push(...readLast(o.folder, o.last));
    } catch (err) {
      throw new CantJudge(`The last release can't be read: ${err.message}`);
    }
  } else notChecked.push("whether a name from the last release is gone: name its folder with --last");

  let notStarted = false;
  if (!entry) notChecked.push("its program, since Sova refuses the description");
  else if (!entry.run) say("It has no program to run.");
  else {
    const { copy, reasons } = await mayStart(o.folder);
    notStarted = !copy;
    if (copy) {
      say("Now its program runs, as you and with no sandbox, as an installed one does. Only check code you trust.");
      say("It gets copies in a throwaway folder, with a throwaway home, and no key or address of your Sova:");
      const line = readFileSync(resolve(o.folder, EXTENSION_DESCRIPTION), "utf8").split("\n").findIndex((l) => l.includes('"backend"')) + 1;
      const ran = await checkProgram({ copy, entry, asked: o.ask, say, at: { file: EXTENSION_DESCRIPTION, line } });
      findings.push(...ran.findings);
      notes.push(...ran.notes);
      notChecked.push(
        ...ran.notChecked,
        "what your program reached outside its copies: it ran as you, with no sandbox. No full path to a real place outside the system's own folders was found in what was copied with it, in the usual spellings. One that is built, packed or unusually written isn't looked for, and it can find your home folder another way, or talk to a service on a fixed port, such as your database",
        "a program it left running with an environment and a folder of its own, once what started it had ended: look for one yourself",
        "records it keeps in the temporary folder or a cache, which are lost there",
        "whether each answer has the form Sova draws: only that it is JSON",
        "whether it keeps saved work: nothing was saved, so one that empties its records at each start looks the same",
      );
    } else {
      say("Its program isn't started: from a copy it could still reach real files of yours.");
      say("To have it run, check a fresh copy of the folder without what is named under Not checked, such as a new clone with its packages installed again.");
      say("A .venv, or a package compiled on this computer, names real paths again after every reinstall: check without it. For Python, packages installed with pip install --target are known to start, without the bin folder it makes.");
      notChecked.push(`its program, which wasn't started: ${reasonsSaid(reasons)}. So nothing is known of whether it starts, answers, stops, runs after a move, and writes only where it should`);
    }
  }
  const acts = [...(entry?.commands?.length ? ["its commands"] : []), ...(entry?.modes?.length ? ["its modes' tools"] : []), ...(entry?.cards?.length ? ["its cards"] : []), ...(entry?.drawings?.length ? ["its drawings"] : []), ...((entry?.asks ?? []).includes("edit") ? ["its answer to an edit"] : []), ...((entry?.asks ?? []).includes("ready") ? ["its answer about a finished branch"] : []), ...(entry?.dist ? ["its page in a browser"] : [])];
  if (acts.length) notChecked.push(`${acts.join(", ")}: these only run in a chat or a browser`);
  if ((!entry?.run || notStarted) && o.ask.length) notChecked.push("what --ask names, since no program ran");

  let notLanded = false;
  if (o.landing && notStarted) notChecked.push("the landing check, which wasn't run, since the program wasn't started");
  else if (o.landing) {
    say("The landing check, with the extension, its data and Sova all absent:");
    const ran = await checkLanding({ ...o.landing, extension: [...new Set([o.folder, realpathSync(o.folder)])], say });
    findings.push(...ran.findings);
    notChecked.push(...ran.notChecked);
    notLanded = ran.notChecked.length > 0;
    if (o.landing.cases.length === 1) notChecked.push(o.landing.cases[0].lands ? "whether the landing check stops anything: name a project it should stop with --stops" : "whether the landing check ever lets one through: name a project it should pass with --passes");
  } else notChecked.push("a check at landing: name yours with --landing, if a project relies on one");

  notChecked.push(
    "whether it does what it promises, and whether it is safe to install",
    "whether an update that changes the form of its records keeps them",
    "whether its id, or a mode's, is taken by something else people have",
    "how it behaves in a real Sova's chats, on a phone, or on another system",
    "a path put together only while something it wasn't asked runs",
    "whether it would suit being rebuilt as a part of Sova",
  );
  if (findings.length) {
    say("\nTo fix:");
    for (const { file, line, what, fix } of findings) say(`- ${file ? `${file}${line ? `:${line}` : ""}: ` : ""}${what}${/[.!?]$/.test(what) ? "" : "."}${fix ? ` ${fix}` : ""}`);
  }
  if (notes.length) say(`\nSeen, not judged:\n${notes.map((n) => `- ${n}`).join("\n")}`);
  say(`\nNot checked:\n${notChecked.map((n) => `- ${n}`).join("\n")}`);
  if (findings.length) say(`\n${findings.length} ${findings.length === 1 ? "thing" : "things"} to fix.`);
  else say(notStarted ? "\nIt can't be called ready: its program wasn't started." : notLanded ? "\nIt can't be called ready: its landing check wasn't run." : "\nReady: nothing to fix in what was checked.");
  return findings.length ? 1 : notStarted || notLanded ? 2 : 0;
}

let stopping = false;
for (const name of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(name, () => {
    if (stopping) return;
    stopping = true;
    process.stderr.write("\nInterrupted: stopping what it started. Nothing was judged.\n");
    interrupted().finally(() => process.exit(2));
  });
// Whatever ends the check, nothing it started stays.
process.on("exit", cleanUp);
// Nobody reads on (piped into head, say): what is left to say reaches no one, so it isn't a judgement.
for (const out of [process.stdout, process.stderr]) out.on("error", () => process.exit(2));

try {
  const o = optionsOf(process.argv.slice(2));
  if (o.help) say(USAGE);
  else {
    const code = await check(o);
    if (!stopping) process.exitCode = code;
  }
} catch (err) {
  if (!stopping) {
    process.stderr.write(`Couldn't judge: ${err instanceof CantJudge ? err.message : (err?.stack ?? err)}\n`);
    process.exitCode = 2;
  }
}
