# The campaign folder

One folder per campaign, in the worktree's ignored cache: `<worktree>/.cache/ab/<campaign>/`. Nothing in it is ever committed. Every round is recorded the same way, so any campaign's charts read alike. The one thing a campaign keeps is its subject's record, outside this folder: `references/record.md`.

```
campaign.json            what the campaign measures (below)
cases.jsonl              the frozen cases, one per line
rounds/<n>/arms.json     the arms round n runs (round 0: master alone)
rounds/<n>/results/<arm>/<model>/<case>.json   one reply each (runner.mjs)
rounds/<n>/grades/<arm>/<model>/<case>.json    one verdict each (score.mjs)
rounds/<n>/blind/        replies for the grader, unlabelled; blind-key.json beside it, never shown to the grader
rounds/<n>/outlooks/<seat>.md   each consultant's outlook after the round's report
rounds/<n>/outlook.json  their closing blocks, one entry per seat (below)
rounds/<n>/proposals/    the consultants' proposals for the next round
rounds/<n>/shots/<arm>/<model>/<case>.png      screenshots (shoot.mjs)
rounds/<n>/scores.json   the round's totals and each arm's prediction beside what it did; rounds/<n>/chart.md its chart
tokens.json              each arm's prompt size, measured on its test copy (tokens.mjs, below)
ledger.jsonl             one row per round: arms, what changed, pass rates, predictions, best arm, note
collage.png, collage.html
```

`<model>` folders are the model ref with its effort: `zai_glm-5.3@low`.

## campaign.json

```json
{
  "subject": "Do cheap models use the spec tool instead of grep?",
  "record": "spec-tool",
  "bars": "Every test model passes at least 90%, none below master",
  "testModels": [{ "model": "zai/glm-5.3", "effort": "low" }, { "model": "claude-code/claude-haiku-5-5", "effort": "low" }],
  "parallel": 2,
  "timeoutSec": 300
}
```

`record` is the name of the subject's record (lowercase letters, digits, dashes), from the run's choice The record. `stopWorkersSec` (default 180) is how long, after a case in an arm that resets, the runner waits for the chat's workers to stop.

## cases.jsonl

```json
{"id": "f01", "group": "fail", "prompt": "Where is the password reset email sent from?", "expect": "Uses the spec tool before any grep", "check": {"tool": "spec"}}
{"id": "p01", "group": "pass", "prompt": "...", "expect": "...", "check": {"all": [{"tool": "spec"}, {"maxTools": 6}]}}
{"id": "s01", "group": "sealed", "prompt": "...", "expect": "..."}
```

`group`: `fail` (fails on master today), `pass` (passes today: catches regressions), `sealed` (held back for the confirm run). `expect` is what a good reply does, in words, for the grader. `check` is optional; without one the grader judges. Give a case an id that isn't an ordinary word (`f01`, `arrow-labels`): the record's check refuses a case's id wherever it stands as a word.

### Setup turns

A case that needs a chat in some state first (an open alignment, a running helper) has `setup`: `{"turns": ["<prompt>", ...], "waitWorkers": true}`. The runner (`how: sova`) sends each turn in the same chat first and waits until it settles, and with `waitWorkers` until the chat's workers have finished too (`waitSec`, default twice the case timeout). Only then is the case's `prompt` sent. Checks and the grader read only the case prompt's turn; the result keeps the setup under `setup` (each turn's reply and calls, and the workers still working when the prompt went in). A setup turn that errors fails the case.

### A result

`rounds/<n>/results/<arm>/<model>/<case>.json` holds `reply`, `tools` (the judged turn's tool names), `calls` (its tool calls in order: `{name, args, isError}`, and `error`, the refusal's text, cut short), `ms`, `cost`, `session` (the chat), with `setup` and `msAll` after setup turns, or `error` when the run failed.

**The first error ends the case.** The moment the chat shows an error (an `error` row, Sova's stop row when a reply ended on an error or was aborted, or the chat's activity in state error), the runner stops waiting and records the case as failed with that message. A failed sign-in or a dead model is recorded in seconds, not after the timeout. A model's first failed case also stops that model's queue: a round on a missing model isn't the same round.

### Checks

`{"contains": "text"}` (any case), `{"regex": "pattern", "flags": "i"}`, `{"tool": "name"}` (the reply called that tool), `{"maxTools": 6}`, `{"maxWords": 200}`, and `{"all": [...]}`, `{"any": [...]}`, `{"not": {...}}` to combine them. A run that errored always fails. `scripts/checks.mjs` is the engine; `score.mjs check` and the tests share it.

These read the recorded `calls`, so a result without them fails with "recorded no calls":

- `{"toolCall": {"name": "align", "args": {...}, "ok": true}}`: some call of that tool whose arguments match. `ok: true` needs it accepted, `ok: false` refused; left out, either.
- `{"toolError": "align"}`: some call of that tool was refused (wrap it in `not` for "never refused").
- `{"before": {"first": {"name": ..., "args": ...}, "then": ["edit", "write"]}}`: the first call matching `first` comes before every call named in `then`. None of `then` called passes; one called with no `first` fails.
- `{"noOwnCallsBefore": {"after": {"name": "align", "args": {"ops[0].op": "change_request"}}, "until": ["agent_spawn", "team_create"], "allow": ["align", "vis_guide"]}}`: between the first call matching `after` and the first call named in `until` after it (the planning hand-off), the chat makes no call of its own. Only the `allow` names and rule lookups (below) may come between. bash, read, grep, find, ls, edit, write, spec, vis_check and every other tool count as its own, accepted or refused. With no `until` call, the window runs to the end of the turn. With no `after` call, it passes: pair it with a `toolCall` that needs one. `until` and `allow` default to the lists shown. Spec reads count as own calls by default because in delegate mode the investigation is the planning worker's job; a case that allows them adds `"spec"` to `allow`. It catches a chat that marks a change request and then searches the code itself before handing the plan to a worker.

Arguments are matched by path: `ops[0].op` (a key, an index), `ops[any].op` (some element; every `[any]` under one list in a check binds to the same element), `members[every].kind` (every element, and at least one). A value is a literal (deep equality), `{"in": [...]}`, `{"exists": true|false}` or `{"regex": "...", "flags": "i"}`.

Before any check reads them, calls are normalized: lists and objects a model sent as JSON text are parsed (free-text fields such as `prompt` never are). The check engine also knows **the slim-tools campaign's folded tool names**: a Slim tools `fold` call reads as the tool it folds (`agent_ops {op: "spawn"}` is `agent_spawn`, `team_ops {op: "create"}` is `team_create`). A rule lookup (`agent_ops` / `team_ops` op `guide`, `agent_guide`, an `align` call whose only op is `guide`) is set aside, so it is neither a call nor a refusal. A refused call stays a refusal under every name. These names are campaign knowledge kept in `checks.mjs` (`FOLDED`, `GUIDE_TOOLS`, `GUIDE_OP`): a campaign whose arms rename tools differently adds its own there.

## arms.json

```json
{
  "A": { "label": "master", "baseline": true, "how": "sova", "url": "http://127.0.0.1:4813", "agentDir": "/abs/worktree/.agent", "cwd": "/abs/project", "base": "<commit>", "ref": "<commit>" },
  "B": { "label": "shorter tool text", "change": "Cuts the tool's description to its first rule", "base": "<commit>", "ref": "<commit>", "how": "sova", "url": "http://127.0.0.1:4814", "agentDir": "...", "cwd": "...",
         "problem": "greps before it asks the spec tool", "why": "The first rule is the only one a cheap model acts on", "expectFix": ["f01", "f02"], "mayBreak": ["p01"], "knobs": ["tool-description"] }
}
```

Master's arm has `base`, master's own commit, and `ref`, that commit plus the one that removes the record from the arm (`references/arms.md`).

A candidate arm carries its consultant's prediction (`references/record.md`, "A prediction"): `problem` (the failure it is aimed at, in general words: one of the record's problem names, or a new one), `why`, `expectFix` (case ids expected to turn from fail to pass) and `mayBreak` (case ids that might turn from pass to fail), plus `knobs`, what this cycle allowed. An id that isn't a case, or is a sealed case, is refused by the runner and the scorer (exit 3, naming it). An arm with no `expectFix` has stated no prediction, and every report says so.

`reset` (an arm run by `sova`): `true` (its `ref`) or a commit. Before each case the runner resets the arm's worktree (`worktree`, else `cwd`) to it with `git reset --hard` and `git clean -fd` (never `-x`; `.agent` kept), so one case's edits never reach the next. After each case the runner asks the chat to stop the workers it started and waits for them (`stopWorkersSec`). An arm that resets runs its cases one at a time; arms still run side by side.

`how` is `sova` (a fresh chat per case in that test copy of Sova; optional `mode`, `minorModes`), `command` (a shell command with `{model}`, `{effort}`, `{promptFile}`, `{case}`, `{arm}`; its stdout is the reply, or JSON `{"reply", "tools", "cost"}`) or `rescore` (`"from": <round>`, optional `"fromArm"`: no run, that round's replies re-judged). `references/arms.md` says when each fits.

## Predicted beside observed

`score.mjs total` compares each candidate arm with its base, case by case on each test model, and writes it as `prediction` on the arm in `scores.json`:

```json
{
  "stated": true, "problem": "...", "why": "...", "expectFix": ["f01", "f02"], "mayBreak": ["p01"],
  "base": { "round": 0, "arm": "A" },
  "compared":        { "n": 40, "base": 45, "arm": 72.5, "perModel": { "zai_glm-5.3@low": { "n": 20, "base": 40, "arm": 70 }, "claude-code_claude-haiku-5-5@low": { "n": 20, "base": 50, "arm": 75 } } },
  "fixedExpected":   { "n": 3, "ids": ["f01", "f02"], "perModel": { "zai_glm-5.3@low": 2, "claude-code_claude-haiku-5-5@low": 1 } },
  "notFixed":        { "n": 1, "ids": ["f02"], "perModel": { "claude-code_claude-haiku-5-5@low": 1 } },
  "fixedUnexpected": { "n": 1, "ids": ["f07"], "perModel": { "zai_glm-5.3@low": 1 } },
  "brokeExpected":   { "n": 0, "ids": [], "perModel": {} },
  "brokeUnexpected": { "n": 1, "ids": ["p04"], "perModel": { "zai_glm-5.3@low": 1 } },
  "missing":         { "n": 0, "ids": [], "perModel": {} }
}
```

- The base is the arm of an earlier round whose `ref` is this arm's `base`, else Round 0's master.
- A case on one test model is one count: `n` is how many, `ids` the cases it happened to, `perModel` the count per test model.
- `compared`: what both the arm and its base graded, and the pass rate (%) of each on exactly those; the record's pass rates come from it.
- `fixedExpected`: an `expectFix` case that failed on the base and passes on the arm; `notFixed`: one that still fails. `fixedUnexpected`: any other case that turned from fail to pass. `brokeExpected`: a `mayBreak` case that passed on the base and fails on the arm; `brokeUnexpected`: any other case that did. `missing`: graded on one side only, or named by the prediction and not run, so not compared.
- No verdict: nothing here says a prediction held or failed. The counts are read against the measured noise (`references/noise.md`), and the best arm is still picked by pass rate, then cost.
- Master's arm has no prediction, and a round run on the sealed cases writes none.

`chart.mjs` prints it as the table Predicted vs observed, one row per arm, under the round's chart. The ledger row keeps the counts without the ids.

## outlook.json

```json
[{ "seat": "1", "improve": "likely", "lost": "...", "next": "...", "gain": "+2 cases", "recommend": "cycle", "needs": "none" }]
```

Each consultant's closing block as written (`references/record.md`, "An outlook's line"); `seat` only with rivals. `record.mjs outlook` writes it into the record; the next round's `chart.mjs` shows each `gain` beside what that round did.

## tokens.json

`scripts/tokens.mjs <campaign> --round <n> [--arms B,C]` measures each arm's prompt size on its live test copy. It opens a fresh default chat (the arm's mode and minor modes, the first test model) and sends it one short prompt. Then it reads the chat's context view: tool definitions (each as JSON name, description and parameters) and the system prompt by section, counted as characters / 3. It writes one entry per arm: `tools`, `system`, `total`, and beside them instruction files and the skills listing, which are never added. `--no-measure` only re-derives the web-access fields on the entries already there.

The web-access constant is **the slim-tools campaign's knowledge**, kept in `tokens.mjs` (`WEB_ACCESS_CONST`). Test copies don't load the retired web-access add-on, but a real default chat carried its four tools when that campaign set its bar, about 2,700 tokens in a real chat's context view, and the bar counts them. When an arm's copy declared none of them, `webAccessConst` (2,700) is added and `totalWithWeb` includes it; `total` stays what the copy carried. Another campaign changes or drops the constant there.

## Blind grading

`score.mjs blind` writes each reply that has no check as `blind/<token>.json` (`prompt`, `expect`, `reply`) in a shuffled order, and keeps which is which in `blind-key.json`. The grader writes `blind/<token>.grade.json`: `{"pass": true, "why": "one line"}`. `score.mjs unblind` puts the verdicts back on their arms.

## The ledger

`score.mjs total` writes the round's row; running it again replaces that row. Round 0 is master. The best arm of a round is the highest pass rate over every test model, ties to the cheaper; `--winner` and `--note` record the main chat's own call. `chart.mjs` reads the ledger for master's column and the trend.
