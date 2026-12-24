# §app/web-search — Web search: Sova's own Search and Read
> Part of the Sova design spec · [overview](../design/overview.md)

Sova's chats search the web and read what they find with two tools of Sova's own, **Search** and
**Read** (the tools `search_web` and `read_link`), served by the Sova server the way `project_verbs`
is (§app.project-services/tool-offered), not by a pi add-on and not by an MCP server. Neither takes a
name the old add-on registers, so an agent dir that still has it never sees two tools under one name,
and a new chat is never given look-alike web tools from outside Sova beside them
(§app.web-search/who-gets), so Read is the one way it has to read a link.
Search finds pages and can write a researched answer on request; Read reads one link,
whatever it points at: a web page, a PDF, a YouTube video, something on GitHub or an image. Every
chat and worker whose profile keeps the **Web** capability has both (§chat.profiles/model), and
turning Web off removes both.

Search needs nothing installed: by default it asks Exa's public search, which takes no key. A
**local search service** (a small search engine Sova runs in a container on this computer) is
optional and off until the user turns it on in Settings → Search (§app.web-search/settings); when on,
Search falls back to it and Read reads pages through it. PDFs, YouTube videos and GitHub issues and
pull requests use helper programs already on the computer (`pdftotext`, `yt-dlp`, `gh`); a GitHub
repository's overview and its files come from GitHub's public API, with nothing installed. Sova adds
no npm dependency for any of this.

What comes back from the web is the web's text, never Sova's: it is fenced as untrusted, and nothing a
page says can pass for a line of Sova's (§app.web-search/untrusted). Each call has one deadline and
the chat's Stop ends it at once (§app.web-search/deadlines).

This replaces the `pi-web-access` add-on (`web_search`, `fetch_content`, `get_search_content`,
`source_check`), which Sova no longer installs or mentions (§app.web-search/changeover).

## §app.web-search/search — Search: where results come from

Search takes a query and returns a short numbered list of results (title, address, a snippet), 6 by
default and at most 15, as untrusted web text (§app.web-search/untrusted). A line of Sova's above the
list says how many results came and from where.

- **Exa first.** Search asks Exa's keyless public search endpoint (the one `pi-web-access` used).
  At most 2 Exa searches run at once across the whole server. With the local search service off, a
  search that finds both taken waits for a free one, within its own deadline.
- **The local service when Exa can't.** When the local search service is on and able to run
  (§app.web-search/local-service), a search that finds Exa's 2 searches taken counts Exa as busy at
  once, and Exa gets about 10 seconds of the search's time. When Exa is busy, answers 429 (too many
  requests) or fails, the search goes to the local service instead, once, and Sova's line says so
  ("Exa was busy, so this came from the local search service."). This is the only fallback: no other
  engine is tried.
- **Without the local service**, a search Exa can't answer fails with a plain reason ("Exa's search
  is rate-limiting (too many requests); try again shortly, or turn on the local search service in
  Settings → Search."), never with a stack or an empty list that reads as no results. When the
  service is switched on but can't run, the reason names that too.
- **No results** is said as such, naming the query.

## §app.web-search/depth — A researched answer, on request

Search can be asked for a written, researched answer instead of a list (its `answer` parameter).
Only then does it spend a model. Both models are told to search the web first, even when they think
they know, to rest the answer on what they found, and to end with a list of at least one source
they relied on.

- **Claude first.** Sova runs a short-lived Claude Code helper (`claude -p`, on Sonnet), allowed only
  Claude Code's own WebSearch and WebFetch tools, with none of the user's settings, no session kept
  and a spending cap of 1 US dollar per answer, the way Sova's other one-off Claude helpers run
  (§app.claude-code-provider/pinned-model, §app.claude-code-provider/no-memory). It runs on this
  host's Claude logins as a chat's child does (§app.claude-logins/pool): when a login is at its
  limit or can't sign in, the next one is tried, up to 3 logins per answer, and the failed one is
  recorded so chats skip it too. Its spend is recorded in the usage ledger (§app.insights/usage-ledger)
  as a one-off web search run. It is killed when its share of the answer's time ends and at Stop.
- **OpenAI when Claude can't.** When Claude fails for any reason but Stop (every login tried, its
  limit, no sign-in, an error, its share of the time spent), the answer comes from OpenAI's hosted
  web search on this device's ChatGPT sign-in (`openai-codex`, §app/openai-login), once, with the
  time left (at least about 35 seconds). That request isn't recorded in the usage ledger.
- **Who wrote it.** Sova's line above the answer names the writer ("written by Claude Code Sonnet",
  or "written by OpenAI <model>" with why Claude Code couldn't).
- **An answer that cites no source** (no web address in it) gets a warning in Sova's line that it
  may come from the model's memory, to be treated as unverified and checked with Search and Read.
- **Neither available:** a plain reason naming both ("no written answer: Claude Code failed (…),
  then OpenAI failed (there is no OpenAI (ChatGPT) login on this machine)"). A plain result list
  stays available without either.
- The answer and the sources it cites are untrusted web text like any result.

## §app.web-search/read — Read: one link, by what it points at

Read takes one `http`/`https` link and reads it according to what it points at. No path falls back to
another, except a web page's own (local service or plain reader, by the switch).

- **A web page** is read through the local search service when it is on and able to run, else by Sova's
  plain reader (a time-limited fetch, which runs no scripts, whose page is turned into readable
  text; at most 5 MB of a page, more is cut and said). The text comes back as untrusted web text, in
  parts (§app.web-search/read-parts).
- **An empty or refused page is a failure.** A page that gives next to no readable text (its text
  built by scripts, leaving at most a line such as "enable JavaScript") fails the call, never reads
  as a success with nothing in it; so does a page that answers HTTP 403 or 429, said to refuse
  automated readers. A short page with real text that also runs scripts is read, with a note that
  it may build more of its text with scripts. When the local search service didn't read a failed
  page, the failure tells the agent to stop and tell the user the fix rather than work around it:
  with the service switched off, that the user can switch it on in Settings → Search (it needs
  Docker or Podman), since it can usually read a page that refuses automated readers and may read a
  textless one (it gets through pages that check for bots first, not pages built entirely by
  scripts); with it switched on but not running or unable to start, that reason
  (§app.web-search/local-service), never a claim that it could read the page. A page the local
  service read and found empty fails plainly, with no fix to suggest.
- **Read's guide** (its `help`, §app.web-search/descriptions) says which pages the local service gets
  through that the plain reader can't.
- **A PDF** (by its content type or its `.pdf` address) is downloaded, every redirect checked
  (§app.web-search/public-only), and its text taken out with `pdftotext`, marked page by page.
- **A YouTube video** gives its transcript only: its captions through `yt-dlp`, with the video never
  downloaded (`--skip-download`), no browser cookies and no other service. A video with no captions
  says so.
- **GitHub:** a repository's root (or a folder in it) gives an overview, its description, its list
  of files and its readme, and a file's link (a blob) gives the raw file; both come from GitHub's
  public API and raw files, unsigned, so GitHub allows about 60 such requests an hour, and a refusal
  says it is likely that hourly limit. An issue or a pull request is read through `gh`, with its
  comments; without `gh` it fails with the plain sentence naming it. Nothing is cloned.
- **An image** (PNG, JPEG, GIF or WebP) comes back as an image the model can see, up to 3.5 MB; a
  larger one is refused, saying it is too large.
- **Anything else** that isn't text (a video, audio, an archive, a binary download) is refused,
  naming its type.
- **A missing helper program** fails the call with one plain sentence naming it ("Reading PDFs needs
  pdftotext, which isn't installed on this computer."); Settings → Search lists which helpers were
  found (§app.web-search/settings).

## §app.web-search/read-parts — Long pages in parts

One Read returns at most 40,000 characters. When a page holds more, the part ends with a footer of
Sova's own saying which characters it holds, how many are left, and how to go on: Read the same link
again with the given offset. A part ends at a line or word break near its end when there is one.
Read can also be given text to `find`: instead of a part, it returns the passages that hold it (every
place the whole text appears, else the paragraphs holding most of its words), at most 8, each with
its offset to read on from; when nothing matches it says so. A link's text is kept for a while (up to
20 minutes), so a later offset or find on the same link, from any chat, reads it without fetching
again, and says so. Only a read that gave text is kept: an empty page or a failed read isn't, so
reading the link again (after switching the local service on, say) really fetches it again.

## §app.web-search/public-only — Only public addresses

Read and the plain reader fetch only public addresses. Every hop is checked, the first address and
each redirect (at most 5), at the moment its connection resolves the host: an address that is, or
resolves to, a loopback, private, link-local, carrier-grade NAT, unique-local, unspecified, reserved
or IPv4-mapped one of these is refused with a plain sentence, and nothing is fetched from it. So is a
link to `localhost`, a bare host name or a link carrying a user name or password. The local search
service is reached by Sova itself on `127.0.0.1`; a link a chat gives never is.

## §app.web-search/untrusted — Web text is fenced as untrusted

- **Fenced.** Everything that came from the web (results, snippets, page text, transcripts, file
  contents, a researched answer) is wrapped in Sova's untrusted-text markers, the ones memory recall
  uses (§chat.memory/recall), and a copy of those markers inside the web text is defanged so it can't close
  the fence early.
- **Invisible characters stripped.** Zero-width characters, bidirectional controls and Unicode tag
  characters are removed from web text before it is returned.
- **Sova's lines can't be forged.** Sova's own lines (the continue footer, a fallback note, an error)
  sit outside the fence and carry a prefix of Sova's (`[Sova]`); the same prefix inside web text is
  defanged, so a page can't pass a line off as Sova's.

## §app.web-search/deadlines — One deadline per call, and Stop

- **One deadline per call:** about 20 seconds for a Search, about 45 seconds for a Read, and its
  own, separate limit of about 115 seconds for a researched answer, shared between Claude and then
  OpenAI (§app.web-search/depth). It covers everything the call does: waiting for the local service
  to start, downloading, extracting, and any helper program, which is killed when the deadline
  passes. A call that runs out says which step it was on ("Read ran out of time (45 s) while
  downloading the page."); a site that stops sending for 15 seconds ends the read with that reason.
- **Stop ends it at once.** The chat's Stop aborts a running Search or Read, kills its helper
  programs and returns nothing more than that it was stopped.
- **No chains.** The only fallbacks are Exa → local service for search, Claude → OpenAI for a
  researched answer, and the plain reader for a page the local service, switched on, can't run for;
  nothing else retries or tries another way.

## §app.web-search/descriptions — Short descriptions, the guide on request

Each tool's description is two or three sentences, with its parameters' descriptions short too (at
most 400 characters per tool for the description and its parameters' texts, and at most 600 for the
serialized definition), and no prompt snippet or guidelines of its own. A `help` parameter returns
the tool's full usage guide (sources, link kinds, parts, limits) as the call's result, so a chat pays
for the guide only when it asks. A unit test fails when a definition goes over either budget.

## §app.web-search/local-service — The local search service

The local search service is the open-source sharp-search engine, run by Sova in a container on this
computer.

- **Off until turned on.** It is off on every install until the user turns it on in Settings → Search.
  Off, no call uses it and Sova starts none.
- **Built here, from the reviewed version.** Sova builds the image itself, on this computer, from
  the reviewed source (upstream commit `61e50a9`) kept in Sova's own repository, with its base
  images named in full and pinned; it never runs the author's published image and never pulls on
  start. A changed source builds a new image, and the running container is replaced.
- **Docker or rootless Podman**, whichever this computer can run; neither found is a "can't start"
  with that reason.
- **Started on first use, then kept.** With the switch on, the first call that needs it starts it
  (that call waits for it, within its own deadline), and it keeps running. A container of Sova's
  already running under its fixed name (after a Sova restart) is adopted, not started again.
  Turning the switch off removes Sova's container; the image is kept.
- **Read at every call.** The switch is read from its file at each call that may use the service, so a
  change Sova didn't save itself (the file edited by hand, or written by another server) acts at once, as
  the switch does: off stops every use, stops a build or start and removes Sova's container; on is ready
  to start at the next call that needs it.
- **A file it can't use keeps the last state.** Once the service has read its file, a file it can't use
  (not JSON, half-written during a hand edit, unreadable, or saved by a newer Sova) changes nothing: the
  service keeps its last state, removes no container, starts no build, and the file stays where it is.
  Only a file that says off, or a deleted file, turns it off. The service's first read after Sova starts
  is the one read that sets a damaged file aside (§app.server-runtime/state-files), reading off. A save
  from Settings → Search over a damaged file sets it aside and writes the new one; over a newer Sova's
  file, or one that can't be read, the save is refused and nothing changes.
- **On but unable to run reads as off.** While it is building or can't start, no call waits for it:
  Search uses Exa alone, and Read reads pages with the plain reader and says so in a line of Sova's
  ("The local search service is switched on but isn't running (see Settings → Search), so Sova's
  plain reader read this page."). After a failed start, the next try comes a minute later, or at
  once from Settings' Try Again.
- **Local and hardened.** It listens on `127.0.0.1` only, in HTTP mode, with a read-only root, a
  temporary `/tmp`, every capability dropped, no new privileges and a 512 MB memory cap.
- **Never in tests.** A server started by Sova's test runners finds no container engine, so no test
  ever builds or runs a real one.
- **Its state is shown** in Settings → Search (§app.web-search/settings).

## §app.web-search/settings — Settings → Search

A **Search** tab in Settings (§app/settings-dialog) shows how Sova's web search works on this
computer, and has one switch.

- **The overall reading**, first: a status word with its dot and one line, from the sources alone (Exa is
  always one): **Working**, "Agents can search the web, and every source is available.", or **Working,
  with gaps**, "Agents can search the web, but some sources aren't available until the gaps below are
  fixed." Under the switch and the service's state (with Try Again beside it when the service can't start), a counts line, "Sources 3 of 4 available · Helper
  programs 2 of 3 available". The Sources and Helper
  programs headings carry their counts (" · 4").

- **Local search service** switch, off by default, with one line saying what it adds ("On, Search
  falls back to it when Exa is busy, and Read reads pages through it."). It saves at once.
- **Its state:** Off, On (it starts at the first search or read that needs it), Checking, Building,
  Starting, Running, or Can't start with the reason (no container engine, the build failed, it
  didn't answer in time) and a Try Again button. The tab reads it when it opens, every 5 seconds,
  and every 1.5 seconds while the service builds or starts; a start usually takes about a second,
  so Starting shows only briefly, if at all.
- **Container engine:** Docker or Podman found, or none, with why each can't be used.
- **Sources available:** Exa, the local service, Claude (for researched answers) and OpenAI (for
  researched answers when Claude can't), each available or not, with why not.
- **Helper programs:** `pdftotext`, `yt-dlp` and `gh`, each found or not found, with what each reads.
- **Stored in:** the settings file's path, its home folder shortened to `~`, with **Copy Path** after it, which copies it as shown.
- **As commands.** Reading this standing, turning the switch and Try Again are command catalogue
  entries (§app/settings-commands).

## §app.web-search/outside-sandbox — Served by Sova, outside the chat's sandbox

Search and Read run in the Sova server, outside every chat's sandbox, like `project_verbs`. A chat's
sandbox state (§chat.sandbox/states) and its network allowlist don't limit them, and they can't
read or write the chat's files: they reach only public web addresses (§app.web-search/public-only)
and the local service. Claude Code chats get them the same way as their other tools
(§app/claude-code-provider).

## §app.web-search/who-gets — Who gets Search and Read

- **Every chat with Web.** An ordinary chat, a worker, a team member and a restored worker, on pi
  models and Claude Code models alike, have both while their profile keeps Web, and neither when it
  removes it (§chat.profiles/model). A worker or team member has them when the chat that started it
  has them.
- **Forks and hidden chats.** A chat forked from another keeps what its transcript declared.
  `/explain`'s hidden worker has Search and Read when its parent does, and no longer looks for an
  installed add-on; the read-only handoff writer declares them as its parent does but refuses a
  call; `/btw` has neither.
- **An old add-on named in a request.** A spawn, a team member or a saved setup that lists
  `npm:pi-web-access` in its `extensions` leaves it out, with one note in the result saying so
  ("npm:pi-web-access is retired and was left out: Sova serves its own search_web and read_link to
  every worker of a chat that has them (its Web capability on)."); it is neither loaded nor refused.
- **Not:** a profile that removes Web, the special chats (the merge thread, a release's chat, a
  project's overseer and the like), and a Lookbook's sessions.
- **Never the look-alikes.** A new chat Sova hosts (an ordinary chat, a worker, a team member, a
  hidden chat or a Lookbook's session) is never given web tools from outside Sova that look like
  these, whatever its Web setting or profile, even when an extension it loads registers them: `web_search` and `web_fetch` (the operating system's
  pack, as Omarchy installs it) and the retired add-on's `fetch_content`, `get_search_content` and
  `source_check`. The user's own pi in a terminal is unaffected.
- **Decided once per chat.** A chat's tool set never changes once it has started: a chat whose
  transcript already declared any of those look-alikes keeps them through reloads, and a chat that
  started without them never gets them. A chat from before Sova's chats recorded their tools keeps
  what it has, since what it had can't be read; a forked chat answers as its parent did.

## §app.web-search/changeover — Moving off the old add-on

- **The old add-on goes.** Sova no longer installs `pi-web-access` (`pi-config/settings.json`) and
  nothing of Sova's mentions it as present: not anything a chat is told (tool descriptions, guides),
  nor Sova's docs and notes. It is named only as retired, where Sova leaves it out of a request
  (§app.web-search/who-gets) and keeps its tools from new chats.
- **Open chats keep running, without web.** A chat started before the change keeps its tool set: it
  loses the old tools and is not given Search and Read later, even after a reload or a profile
  change. Only chats started after the change have them. Nothing else about an open chat changes.
