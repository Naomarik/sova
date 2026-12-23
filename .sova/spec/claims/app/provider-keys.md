# §app/provider-keys — Provider keys in Settings → Accounts
> Part of the Sova design spec · [overview](../design/overview.md)

Settings → Accounts is one page with a part per provider (§app.provider-keys/tabs; where the spec
speaks of a provider's tab in Accounts, it is that provider's part): **Claude**, **OpenAI**, **Antigravity** (only while
its Experimental switch is on: no key, a status of Google's own program and its usage,
§app.antigravity-provider/sign-in), **Ollama Cloud**, **DeepSeek**, **Z.ai**, **Fireworks** and **Other provider**. Each part answers one question: can Sova's chats
use this provider here, and with which key or sign-in. The Claude part keeps the Claude logins
(§app.claude-logins/accounts-tab) and the OpenAI part the ChatGPT subscription sign-in
(§app.openai-login/section), unchanged, each with a pay-as-you-go API key below them
(§app.provider-keys/pay-as-you-go). The other five are key parts (§app.provider-keys/key-tab).

A key lives where pi keeps it, pi's `auth.json` in the agent dir, as the provider's API key, so
every chat, worker and the TUI use it, and the mesh shares it with the computers that get logins
(§mesh.sync/logins). A key is checked before it is saved (§app.provider-keys/check-before-save),
read back only in a browser on this computer (§app.provider-keys/show-copy), and removed
everywhere it went (§app.provider-keys/remove). Only the person's own clicks in the page save,
show or remove one (§app.provider-keys/your-click).

## §app.provider-keys/tabs — The provider parts

- Accounts is one page with a part per provider, in the order Claude, OpenAI, Antigravity (only while
  Settings → Experimental's Antigravity (Google) switch is saved on, §app.antigravity-provider/sign-in:
  while it is off or not read yet there is no Antigravity part and no mark for it), Ollama Cloud,
  DeepSeek, Z.ai, Fireworks, Other provider. Each part is closed to one line: a twisty, the
  provider's name and its status mark, the status chip's tone (§app.provider-keys/key-tab) as a small
  dot with its word, and for Claude and OpenAI their sign-ins' standing; its accessible name says it
  in words ("DeepSeek: Connected"). One part is open at a time: opening one closes the other.
- The parts are drawn at once, while the screen is still reading, and can be opened then; their
  status marks come once the read has answered. Opening parts while the reads run asks nothing twice:
  each of Accounts' reads goes once, and a part adds only a read of its own (OpenAI's sign-in).
- A part's contents load when it is first opened and stay once seen, so closing a part or opening
  another never drops a sign-in in progress; only leaving Accounts or closing Settings ends it. When a part closes, a key
  shown with Show hides (§app.provider-keys/show-copy), a key typed but not saved is dropped, never
  sent, and the part's key errors clear.
- On a phone (the folded sheet) the parts stack in one column, each closed line a 44px target, and
  the page never scrolls sideways.
- Accounts opens on the part last opened by hand in this browser (Claude the first time); opening a
  part by hand remembers it, a link never does.
- `#/settings/accounts/<provider>` (`claude`, `openai`, `antigravity`, `ollama-cloud`, `deepseek`, `zai`,
  `fireworks`, `other`) opens Settings at Accounts with that part open and scrolled into view, also
  while Accounts is already open, as `#/settings/<tab>` does (§app.settings-dialog/outreach); a link to
  Antigravity while its switch is off opens Claude's part. The Mesh page's Claude login line opens
  the Claude part.

## §app.provider-keys/key-tab — A key tab

Ollama Cloud, DeepSeek, Z.ai and Fireworks each show, top to bottom:

- **Status chip:** **Connected** (the last check accepted the key), **No key**, **Key refused**
  (the provider refused it at the last check) or **Not checked yet** (saved, but the provider
  couldn't be reached).
- **Key row:** the saved key masked but for its last 4 characters (`••••••••a1b2`), with
  **Replace** and **Remove** under it; with no key, an empty field to paste into, with **Save**. Then
  **Show** and **Copy** (§app.provider-keys/show-copy).
- **Last checked:** when the key was last checked and what came of it ("Checked 2 minutes ago:
  accepted"), in the key's row, with **Test** beside the key's other buttons, which checks it again now (§app.provider-keys/check-before-save). A
  tab whose key in use was never checked checks it once when it opens.
- **Ollama Cloud: one reading.** One round checks the key and the model list together and writes
  one record: the tab's Test, Settings → Models' Check Now (§app.model-levels/settings-line), the
  server's daily check and a successful save all run it, and both screens show the same time and
  outcome.
- **Fireworks: what the key can use.** Below the key, the line Settings → Models shows about the last
  check of its models (§app.fireworks-provider/check-line), with an **Open Models** link. The tab adds
  "This account uses US-hosted models only." on such an account, and a warning when the key can use no
  model (§app.fireworks-provider/failures). Test checks only the key. The chip and the last-checked line
  go by the newer of the key's own check (at a save or by Test) and the last check of its models that got
  an answer about the key; one that got none changes neither. A Test that gets none does: the chip then
  reads **Not checked yet**, whatever it read before.
- **Mesh:** one muted line that the key is shared with the computers in your mesh that get
  logins, with a link to Settings → Mesh; while the mesh is off it isn't shown.
- **Provider off:** when the provider is switched off in Settings → Models, a line says so with an
  **Open Models** link. Nothing here ever turns it on.
- **Environment key** (`DEEPSEEK_API_KEY`, `ZAI_API_KEY`, `FIREWORKS_API_KEY`, and for the pay-as-you-go rows
  `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`): the tab names the
  key's source, **Saved here**, **Environment** or **None**. Status and Test check whichever key
  is in use; a saved key wins over the environment's. The environment's key is never shown,
  copied or removed: Show, Copy and Remove act only on a saved key.

## §app.provider-keys/check-before-save — A key is checked before it is saved

- A pasted key (Save or Replace) is checked with the provider before anything is written, by a
  free call that spends nothing: its model list or its account's balance, never a model.
- **Fireworks: the models are checked after the key.** Its key check is that same free call. Once the
  key is accepted, a separate check of which models it can use follows
  (§app.fireworks-provider/access-check). That one names each model in a request that stops before
  any model runs; it is part of keeping the model list, and its outcome never decides whether the
  key is saved.
- **Refused:** the key is never saved. The key already saved stays, here and on the mesh
  computers; the field keeps the paste so it can be corrected, and the chip reads **Key
  refused** with the provider's reason. A Fireworks key is refused only when Fireworks doesn't
  recognize it: a limited key that may not open the model list, or gets an empty one, is accepted.
- **Provider unreachable:** the key is saved, and the chip reads **Not checked yet** until a Test
  or the next check reaches the provider.
- **Accepted:** saved, the chip reads **Connected**.
- **Never taken:** a pasted key starting with `!` (a command pi would run) is refused before any
  check. A key never saves over or removes a sign-in (pi OAuth) held under the same provider id:
  "{Provider} holds a sign-in of another kind here. Sign it out first."
- **A command key** already stored (written into `auth.json` by hand) is shown as a command key:
  never revealed, copied or checked ("A command key isn't checked.").
- Test checks the saved (or environment) key the same way and changes nothing but the status.

## §app.provider-keys/show-copy — Show and Copy only on this computer

- **Show** reveals the full key in the field, with **Copy**. It hides again after 30 seconds, on
  **Hide**, on switching to another provider tab, or on closing Settings.
- Show and Copy work only in a browser on this computer: the page's own request on the main
  listener from a loopback address. A phone, another computer, a mesh peer, a request relayed
  through the front door or a linked computer (whatever address it arrives from), a share link, a
  chat, the Overseer or a script never gets a key back.
- A key sent back is never logged, and its answer is `Cache-Control: no-store`.
- Anywhere else, Show and Copy are replaced by one muted line: "Keys can only be read back on this
  computer." Pasting, replacing, Test and Remove still work there.

## §app.provider-keys/remove — Remove removes it everywhere

- **Remove** asks inline first, saying the key is removed from this computer and from every mesh
  computer that shares logins ("Remove the DeepSeek key here and on your mesh computers?"), with
  **Remove Key** and **Cancel**.
- Removing it is a logout of that key in pi's `auth.json`, so it spreads through the mesh like any
  logout (§mesh.sync/logins). That provider's models leave the model menu, unless an environment
  key still serves it. Fireworks' leave either way: an environment key that takes over is a new key,
  and its own models join once they are checked (§app.fireworks-provider/key-binding).

## §app.provider-keys/pay-as-you-go — Claude and OpenAI API keys

- Below the subscription sign-ins, which stay as they are, the Claude tab has an **Anthropic API
  key** (pi's `anthropic` provider) and the OpenAI tab an **OpenAI API key** (pi's `openai`), each
  labelled as billed per token, apart from the subscription.
- Each is a key row as on a key tab (§app.provider-keys/key-tab: status chip, masked key, Save,
  Replace, Remove, Show, Copy, last checked, mesh line, provider off), checked before saving by a
  free model-list call (§app.provider-keys/check-before-save).

## §app.provider-keys/other — Other provider

- The **Other provider** tab has a picker of every pi provider that takes an API key and has no
  tab of its own (OpenRouter among them); picking one shows its key row.
- That row has Save, Replace, Show, Copy and Remove only: no Test, no usage. A saved key's status
  reads **Saved, not checked**; with none, **No key**.

## §app.provider-keys/effects — What a save or a removal changes at once

- Saving, replacing or removing a key reaches the model menu at once: the provider's models join
  or leave it without a restart, and the usage reading for that provider is refreshed. Fireworks'
  models join as soon as the new key's first check of them succeeds; until then it offers none
  (§app.fireworks-provider/key-binding).

## §app.provider-keys/your-click — Only your own clicks in the page

- Saving, replacing and removing a key pass only on the page's own request, by the same test as
  §app.access/your-click: a chat's key, the Overseer, a token script, an extension's key or a mesh
  peer is refused with where to do it ("A chat can't change an API key. Ask the user to do it in
  Settings → Accounts. Nothing changed."), and nothing changes. Showing and copying pass only on
  the page's own request direct from this computer (§app.provider-keys/show-copy).
- **Test** is open to any caller: it changes only the status. The keys list (each provider's last
  4 characters, source and status, never a key) is readable by a mesh peer at the `sessions`
  level.
- None of them has a commands-catalogue entry or any other road for an agent; Settings stays an
  opted-out area (§app.commands/opted-out).

## §app.provider-keys/zai-glm — GLM-5.4

Sova's model list (`pi-config/models.json`) adds **GLM-5.4**, `zai/glm-5.4`, on the Z.ai subscription
key: the same API and address as GLM-5.3, a 1,000,000-token context window, a 131,072-token reply
limit, text and image input, and thinking Low, High and Max with no Off, as GLM-5.3. It is priced as
Z.ai prices it: $1.40 input, $4.40 output and $0.26 cached input per million tokens. It is offered
wherever Z.ai's models are (the chat model menu, the worker model list, the profile editors, the
design model picker and Settings' model lists), and only with a Z.ai key. Sova's entry wins over a
definition of the same id that pi's model catalog adds later. The entry only adds a model: nothing
else in Z.ai's list changes.

- **The design picker ranks it first.** GLM-5.4 leads the ranked models of the Z.ai section, ahead of
  GLM-5.3; your favorites still come before them (§chat.design-mode/model-picker).
- **Saved choices stay.** A profile, setting, favorite or chat that names another model keeps it;
  nothing is moved.
