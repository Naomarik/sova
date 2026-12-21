---
title: Fireworks
description: Use Fireworks' open models with your own API key. Sova checks which models your key can really use and offers only those, in every chat and worker.
group: Features
order: 16.5
---

Fireworks serves open models to anyone with a Fireworks API key, but what a key may use differs from
one account to the next: an account can be limited to US-hosted models, to the models an admin
approved, or to a plan, and Fireworks' own lists show models a key is then refused. So Sova doesn't
trust a list. It gathers the models Fireworks is known to have, asks Fireworks about each one with
your key, and offers only those your key can use.

This covers the chats and workers Sova runs. pi in a terminal keeps its own Fireworks list.

## Add your key

Paste your key on the **Fireworks** tab in **Settings → Accounts** and press **Save**. The tab shows:

- **The status chip**: **Connected**, **No key**, **Key refused**, or **Not checked yet**.
- **The key**, masked to its last 4 characters, with **Replace**, **Remove**, **Show** and **Copy**.
- **When it was last checked**, with **Test**, which checks the key again now (only the key, not its
  models).
- **The line about its models**, the same one Settings → Models shows, with **Open Models**. On an
  account limited to the US it adds "This account uses US-hosted models only."

The key in use is the one saved here; with none, one written in `models.json`; else the environment's
`FIREWORKS_API_KEY`. The tab names which.

## Which models you get

Sova asks Fireworks about each model it knows of: everything Fireworks' own lists, models.dev and pi
name, in their **standard** and **fast** versions. Other speeds and price tiers of the same models,
embedding and reranking models, and ids that always mean "the newest" are left out.

To ask, Sova sends Fireworks a request that names the model, holds no message and allows at most one
token of reply; how Fireworks turns it down tells whether your key may use the model. It sends nothing
from any chat, project or file. Fireworks doesn't document this, so Sova makes no promise about what
Fireworks counts or bills for it.

- **Usable** models are offered.
- **Refused** models aren't offered anywhere; Settings → Models lists each one with Fireworks' reason.
- **Not found** models are neither offered nor listed.
- A model Fireworks gave **no clear answer** about (busy, rate-limited, timed out) keeps the state it had
  for your key. One with no earlier state isn't offered and is listed under **Couldn't be checked**.

**US-only accounts** need nothing from you. When Fireworks answers that the account is limited to the
US, Sova checks the models at Fireworks' US address and sends that account's chats there from then on.
A US version reads so in its name, "GLM 5.3 Flash (US)", and is offered only when its standard version
isn't usable.

## When it is checked

- At once when the key in use changes: saved or replaced here, arriving from another of your computers,
  or written into `auth.json` or `models.json` by hand or by another program. A change made while Sova
  was stopped is found when it starts.
- Once a day, and at once on **Check Now** in Settings → Models.

A finished check takes effect at once, with no update or restart: new models join switched on, marked
**New** for a week, and models the key lost leave. A different key never inherits another key's list:
until its own first check succeeds, it offers no Fireworks models. With `PI_OFFLINE` or
`SOVA_MODELS_FETCH=off` set, nothing is checked and the last list for the key stays.

When a check fails (Fireworks can't be reached, or no model got a clear answer), the last list stays,
Settings → Models says when and why, and Sova tries again an hour later. A key Fireworks no longer
recognizes reads **Key refused**. A key that is accepted but can use no model stays **Connected**, and
its tab warns: **This key can use no Fireworks models.**

## Settings → Models

The **Fireworks** group shows while a key is in use. Under its head, one line says how the last check
went, such as "Checked 2 hours ago · 10 available, 11 not available with this key, 1 couldn't be
checked", with **Check Now**. Opened, it lists:

- the models your key can use, by their readable names, each with its **Enabled** and **Subagents**
  switches;
- **Not available with this key**: each refused model, with Fireworks' reason;
- **Couldn't be checked**: each model Fireworks gave no clear answer about, "Not offered until Fireworks
  answers."

Search in Settings → Models finds models in all three lists, by name or by id.

## In your chats

Every chat and worker uses the same list, the last check's, without a reload. The model picker, the
choices an agent gets for its workers and every other model select offer only models your key can use.

Fireworks models go by readable names everywhere Sova shows a model: "GLM 5.3 Flash", "GLM 5.3 Flash
(US)", a fast version marked Fast. The full id is in the hover text, and stays Fireworks' own in saved
chats and settings.

- **A chat on a model that's no longer offered** keeps it, and is never moved to another model on its
  own. If your key can't use it any more, its next message fails with Fireworks' reason.
- **With no Fireworks key left**, the chat's next message isn't sent: "There is no Fireworks API key
  here, so this message wasn't sent. Add one in Settings → Accounts."

A call to a Fireworks model is priced by the version you asked for; see [Usage and costs](/docs/usage/).

## Models you wrote yourself

A Fireworks model you wrote into `models.json` by hand stays offered as you wrote it, with its own
settings and address, whatever key is in use and whatever the check found. An add-on of your own that
registers Fireworks takes the provider over, and none of this page applies.
