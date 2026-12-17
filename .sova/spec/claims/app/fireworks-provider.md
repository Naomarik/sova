# §app/fireworks-provider — The Fireworks provider
> Part of the Sova design spec · [overview](../design/overview.md)

Fireworks serves open models to anyone with a Fireworks API key, but what a key may use differs from
one account to the next: an account can be limited to US-hosted models, to an admin's approved
models or to a plan, and Fireworks' own model lists show models a key is then refused and leave out
some that work. So Sova never trusts a list alone. It gathers the models Fireworks is known to
have, asks Fireworks about each one with the key in use, and offers only those the key can use.

The key has its own tab in Settings → Accounts (§app.provider-keys/key-tab). Settings → Models shows
when the models were last checked, the ones the key can use and the ones it is refused
(§app.fireworks-provider/settings-group); the model picker lists only the ones that work
(§chat.model-menu/content-and-order). This is Sova's own, for the chats and workers Sova runs: pi in a terminal
keeps its own Fireworks list. Fireworks models the user wrote into `models.json` by hand are outside it
too (§app.fireworks-provider/hand-written).

## §app.fireworks-provider/candidates — Which models are asked about

- The models asked about are every one named by Fireworks' own lists, by models.dev's list of
  Fireworks models and by pi's built-in list, taken together. A model no price is published for
  counts like any other.
- Each list is optional. One the key may not open, or that fails or comes back empty, is skipped
  and is never an error by itself.
- Only **standard** and **fast** versions are offered or named. The other speeds and prices Fireworks
  sells of the same models (half-price and ultra-fast among them) are left out, and so is anything that
  isn't a chat model (embedding and reranking models) or that picks a model for you, an id that always
  means the newest version included.
- A model's context size, output limit, image support and thinking levels come from what pi already
  knows of it or of the model it is a version of, else from models.dev, else from Fireworks' lists.
  A model none of them describes gets cautious defaults and is still offered when the key can use it.

## §app.fireworks-provider/hand-written — Models written by hand in models.json

- A Fireworks model the user wrote into `models.json` stays offered, with the settings and address
  written there, whatever key is in use and whether or not anything was checked. The models Sova finds
  are added beside it.
- It is named as Fireworks' other models are (§app.fireworks-provider/names); one whose id isn't of
  Fireworks' own form goes by the name written there.
- An address written there for the whole provider, such as a proxy's, moves the hand-written models that
  name none of their own. It doesn't move the models Sova checks: those always go to Fireworks
  (§app.fireworks-provider/us-address).
- The line about the last check (§app.fireworks-provider/check-line) speaks only of the models Sova
  checks, so hand-written ones may be offered while it says no Fireworks models are.
- A change there takes effect by itself. While it happens, a hand-written model's message may still go out
  with the old key, to the address you wrote: for up to a second after the key in `models.json` changes,
  or when a command key takes over while the message waits its turn. While `models.json` can't be read, the
  hand-written models may be missing until it is mended.
- Under a request limit for Fireworks (§app.provider-limits/in-flight) hand-written models count with the
  others, except one that uses an API none of pi's own Fireworks models use: that one isn't held back.
- The check neither asks about it nor removes it. It doesn't count in the available or refused numbers,
  is never marked New, and has its switches in Settings → Models as any model has. When the check finds a
  model with the same id, the hand-written entry wins.
- Sova never edits `models.json`. What the rest of these promises say of Fireworks' models is said of the
  ones Sova found itself.

## §app.fireworks-provider/access-check — Each model is checked with your key

- Sova asks Fireworks about each model with the key in use: a chat request that names the model, holds
  no message and allows at most one token of reply. Fireworks turns such a request down before any
  model runs, and how it turns it down tells whether the key may use the model. Should a model
  answer after all, the key can use it. Fireworks doesn't document this behavior, so Sova makes no
  promise about what Fireworks counts or bills for it.
- The check sends nothing from any chat, project or file.
- **Usable:** the model is offered.
- **Refused:** the key may not use it (the account's region, an admin's policy, the plan). It is
  not offered anywhere; Settings → Models names it with Fireworks' reason
  (§app.fireworks-provider/settings-group).
- **Not found:** Fireworks answers that the model isn't there (its lists still name some it withdrew).
  It is neither offered nor named. Fireworks gives the same answer for a model the key has no
  permission to see, so Sova can't tell the two apart.
- **No clear answer** (Fireworks is busy or rate-limits the request, or it times out): the model
  keeps the last state this key had for it at the address in use (§app.fireworks-provider/us-address).
  One with no earlier state there, such as after the address changed, isn't offered, and Settings →
  Models names it under **Couldn't be checked**, never as refused. When a later check finds it usable, it
  joins marked **New**, though it may have been offered before the address changed.
- A model is offered or named once. When its standard version is usable, its US version isn't listed
  as well; when only its US version is usable, that is the one offered and the model isn't named as
  refused. A model's standard and fast versions are separate models here. A US version left out this way
  isn't refused: a chat already on it carries on (§app.fireworks-provider/refused-in-chat).

## §app.fireworks-provider/us-address — US-only accounts

- When Fireworks answers that the account is limited to the US, Sova checks the models at
  Fireworks' US address and sends that account's chats there from then on. Nobody has to choose or
  set it; the Fireworks tab says so: "This account uses US-hosted models only."
- Any other account uses Fireworks' standard address. For the models it found itself, Sova sends
  a Fireworks key only to these two addresses of Fireworks'.
- The address belongs to the key as the models do (§app.fireworks-provider/key-binding) and follows a
  limit set or lifted at Fireworks, but it changes only when Fireworks' answers are clear enough to
  settle it. When a key is already on the US address and the standard one shows no usable model but leaves
  some unanswered, nothing is settled: Sova asks at the US address too, and stays there. A check in
  which no model got a clear answer keeps the address.

## §app.fireworks-provider/key-binding — A list belongs to one key

- The key in use is the saved one; with none saved, the one written in `models.json`; else the
  environment's `FIREWORKS_API_KEY`. Only that one is checked and used. The
  Fireworks tab, like every provider's, doesn't show a key that stands in `models.json`; Settings → Models
  shows what the check of it found.
- The models, their states and the address are kept with a fingerprint of the key they were found
  with, never the key, and are used only while that same key is in use. They survive a restart of
  Sova.
- A different key never inherits them. Until its own first check succeeds, Fireworks reads **Not
  checked yet** and offers no models, however the key arrived and even if that first check fails or
  stays unanswered.
- A check still running when the key changes is dropped: its findings are never shown or used for
  the new key.
- With no key in use Sova offers no Fireworks model and asks Fireworks nothing. A command key
  (§app.provider-keys/check-before-save) is never checked, so Sova finds no models for it either, and
  both screens say so in place of the line about the last check (§app.fireworks-provider/check-line).

## §app.fireworks-provider/refresh — When it is checked again

- Sova's server checks the models at once whenever the key in use changes: one saved or replaced
  here, one that arrived from another of your computers through login sync (§mesh.sync/logins), one
  written into pi's `auth.json` or into `models.json` by another program or by hand, or one that took
  over because another was removed. An edit that leaves the key in use alone checks nothing. A change made while Sova was stopped is found when
  it starts.
- It also checks once a day, and at once on **Check Now** in Settings → Models. One check runs at a
  time; pressing Check Now during one waits for that one.
- A finished check takes effect at once: models Fireworks added join and arrive switched on, and
  ones the key lost leave, with no Sova update or restart. A model that just arrived is marked **New**
  in Settings → Models for a week. A key's first check marks nothing New.
- Nothing is checked with `PI_OFFLINE` set or `SOVA_MODELS_FETCH=off`, as for the other model lists
  (§app.model-levels/cache); the last list for the key still applies, and a key that has none is
  offered no models. Settings → Models says the checks are off.

## §app.fireworks-provider/settings-group — Fireworks in Settings → Models

- The **Fireworks** group is listed whenever a Fireworks key is in use, even while it has no model to
  offer. With no key it is left out, as any provider without one is, unless the model policy or a
  request limit names it; its line then reads "No key yet." with **Add a key in Accounts**.
- Under its head stands one line about the last check (§app.fireworks-provider/check-line) with a
  **Check Now** button, which runs at once, never staged for Save Changes. The button is off while a
  check runs, while checks are off, with a command key and while there is no key. When a check finishes, the line, the rows
  and the picker update in place.
- Opened, the group lists the models the key can use, by their readable names
  (§app.fireworks-provider/names) with the full id in the `title`, each with its Enabled and Subagents
  switches as any model's and, for a week after it arrived, a **New** mark.
- Below them, under **Not available with this key**, comes each standard or fast model the key is
  refused, with Fireworks' reason beneath its name. The heading is there only when there are some.
- Last, under **Couldn't be checked**, come the standard and fast models Fireworks has given no
  clear answer for with this key at the address in use, each with why and "Not offered until Fireworks answers."
- The rows of these two lists have no switch, aren't counted among the group's models (`6 of 9 on`; with
  no model to switch, "No models to offer") and can't be chosen anywhere. A group with nothing but such rows still opens, and they stay listed while
  the provider is switched off.
- A model that kept an earlier state because the last check got no clear answer for it stays where it
  was, with its switches or its last reason, and says under its name: "Couldn't be checked last time, so
  it stays as it was."
- Searching Settings → Models finds the models of all three lists by name as well as by id, and its count
  of matches includes them.

## §app.fireworks-provider/check-line — What the line about the last check says

One line says how the last check went, under the Fireworks group in Settings → Models and on the
Fireworks tab in Settings → Accounts alike:

| When | The line |
|---|---|
| A key's first check is running or about to start | Not checked yet. Checking which models this key can use… |
| A later check is running | Checking… |
| No check yet | Not checked yet. No Fireworks models are offered until the first check. |
| The key's first check failed | Not checked yet. The check failed 5 minutes ago: {reason}. Retrying at 4:30 PM. No Fireworks models are offered until one succeeds. |
| Checked | Checked 2 hours ago · 10 available, 11 not available with this key, 1 couldn't be checked |
| Checked, and every model was refused | Checked 2 hours ago · This key can use no models |
| A later check failed | Last check failed 5 minutes ago: {reason}. Retrying at 4:30 PM. Still using the list from 2 days ago. |
| Checks are off, and this key was never checked | Not checked yet. Model checks are off on this server, so no Fireworks models are offered. |
| Checks are off, with a list kept | Model checks are off on this server. Last checked 3 days ago · 10 available, 11 not available with this key |
| The key in use is a command key | A command key isn't checked, so no Fireworks models are offered with it. |
| Check Now itself couldn't run | Couldn't check: {reason} |
| The last check couldn't be read | Couldn't load Fireworks' last check: {reason}, with **Try Again** |

- Until a key's first check succeeds, the line always starts "Not checked yet". A command key, which is
  never checked, has its own line at once.
- The parts about refused and unchecked models show only when there are some: a full key reads "Checked
  2 hours ago · 21 available". The last part counts every model the last check got no clear answer for,
  those that kept an earlier state included.
- "This key can use no models" is said only when every model got a clear answer, now or earlier. With one
  still unanswered the counts stand instead: "0 available, 11 not available with this key, 2 couldn't be
  checked".

## §app.fireworks-provider/failures — When a check fails

- A check that can't reach Fireworks, or in which no model got a clear answer, has failed. The last
  list for the same key stays as it was, with its address; Settings → Models says when the check
  failed and why; and Sova tries again an hour later on its own.
- When only some models got no clear answer, the check still counts, and Sova asks about those again
  an hour later.
- A check in which Fireworks no longer recognizes the key has failed too: the key reads **Key
  refused** on its tab, and its last list stays as above, with that as the reason. A message sent
  meanwhile gets Fireworks' own refusal (§app.fireworks-provider/refused-in-chat).
- A key Fireworks recognizes but that can use no model keeps **Connected**, and its tab says so in a
  warning banner: **This key can use no Fireworks models.** "Fireworks accepts the key but refused every
  model Sova checked. Settings → Models lists each one with the reason.", with **Open Models**. It shows
  only when every model got a clear answer (§app.fireworks-provider/check-line), and never beside **Key
  refused**.

## §app.fireworks-provider/everywhere — The same list in every chat and worker

- New chats, chats already open and background workers (team members among them) all use the same
  models and the same address, the last check's, whichever of them started first. A chat that was
  open before a check follows it without being reopened or reloaded.
- The model picker, the model choices an agent gets for its workers and every other place Sova lets
  anyone choose a model agree: a Fireworks model the key in use can't use is offered in none of them.
- A request limit on Fireworks (§app.provider-limits/setting) changes neither the models nor the address.
  A message that waited its turn goes by the key in use when its turn comes; one Sova would refuse is
  refused at once, without waiting.
- An add-on of your own that registers Fireworks takes the provider over: its models and address count then,
  and none of this applies. Should it give Fireworks up again, pi's built-in list shows until a restart.
- Each process goes by the key it would send. One whose key doesn't match the list's offers no
  Fireworks models rather than another key's.

## §app.fireworks-provider/refused-in-chat — A chat on a model Fireworks refuses

- When Fireworks refuses a message for a model the last check found usable (a limit set since, a model
  withdrawn, a key no longer recognized), the reply ends with an error that gives Fireworks' reason.
- A chat whose model is no longer offered, after a check or a change of key, keeps that model and its
  name and is never moved to another one on its own. The picker doesn't list the model.
- When the key can't use that model, the chat's next message fails with Fireworks' reason.
- When the model is a US version left out only because its standard version became usable
  (§app.fireworks-provider/access-check), the key can still use it, and the chat carries on normally.
- While nothing has been checked yet for the key in use, the next message fails with Sova's own plain reason
  instead: the Fireworks models this key can use haven't been checked yet. It is never sent to the
  address an earlier key used.
- With no Fireworks key left, the chat stays on its model too, reopened or not, and its next message isn't
  sent: "There is no Fireworks API key here, so this message wasn't sent. Add one in Settings →
  Accounts." Once a key that can use the model is checked, the chat carries on.

## §app.fireworks-provider/names — Readable names

- Apart from the exceptions below, wherever Sova names the provider to a person it says **Fireworks**, and wherever it names one of its
  models it says the model's readable name, "GLM 5.3 Flash", never Fireworks' long internal one
  alone: the model picker and the composer, every other model select (profiles, organizations, the
  Overseers, playbooks, design), Settings, the session header and list, a reply's author line, worker
  rows and their transcripts, workspace panes, the Agents page, the Usage, Costs and Performance tables,
  the line that says who explained an explanation page, and sentences such as "Model changed to GLM 5.3
  Flash" or "GLM 5.3 Flash is turned off in Settings → Models", the notices about Delegate's and the spec
  writer's models and `/btw`'s lines about its model among them. The full id stays in the `title`.
- A US version is marked so, "GLM 5.3 Flash (US)", and a fast one says Fast. A model that a US-only
  account reaches under its plain id carries no US mark.
- Two models are never shown alike: where two in one list share a name, each also shows the part of its
  id that differs ("GLM 5.3 · models/glm-5p3" beside "GLM 5.3 · routers/glm-5p3").
- The name is of the version that was asked for. Fireworks reports a US version's replies as its
  base model's, and Sova doesn't follow it in the name or the price (§app.project-costs/pricing).
- Refs and ids stay Fireworks' own in saved chats, settings, what an agent passes to a tool and what Sova
  writes for an agent alone; the agents' model list gives the name beside the id.
- **Where a person still reads the long id or a small "fireworks":**
  - the tags on an image that another model described for the chat ("[image described by …]", "[via …]"),
    since they are part of the text the chat's model receives;
  - `/btw`'s "Unknown model …", since a model that isn't known has no name;
  - pi's own message that it found no API key for "fireworks", passed on as pi wrote it;
  - `/outline status` while its summarizer is paused, and the notice that an image couldn't be described;
  - alignment cards whose reason was saved before Fireworks had readable names there.
