---
title: Web search
description: Chats search the web and read what they find with Search and Read, two tools Sova serves itself. No key or install needed; an optional local search service and Settings → Search.
group: Features
order: 17.6
---

Chats search the web and read what they find with two tools Sova serves itself: **Search** finds
pages, and **Read** reads one link, whatever it points at. Every chat and worker whose profile
keeps the **Web** capability has both; turning Web off removes both. They replace the
`pi-web-access` add-on, which Sova no longer installs.

Other web tools that look like these, such as Omarchy's `web_search` and `web_fetch`, are never
given to a new chat, whatever its Web setting, so a chat reaches for Search and Read. Your terminal
pi keeps them.

Neither needs a key or anything installed. Both run in Sova's server, outside the chat's sandbox,
so a chat's sandbox doesn't limit them, and they can't read or write the chat's files.

## Search

Search returns a short numbered list: each result's title, address and a snippet, 6 by default and
at most 15. A line of Sova's above the list says how many came and from where.

- **Exa first.** Search asks Exa's public search, which takes no key.
- **The local search service when Exa can't.** With the [local search service](#the-local-search-service)
  on, a search Exa can't answer (busy, rate-limiting or failing) goes to it instead, once, and Sova's
  line says so. Nothing else is tried.
- **Without it**, a search Exa can't answer fails with the reason, such as "Exa's search is
  rate-limiting (too many requests); try again shortly, or turn on the local search service in
  Settings → Search.", never with an empty list that reads as no results.

### A researched answer

Search can also be asked for a written answer instead of a list. Only then does it spend a model.
The model is told to search the web first, even when it thinks it knows, and to end with at least
one source it relied on. An answer that cites no source says it may be from memory.

- **Claude first**, on this computer's Claude logins as chats use them: a login at its limit is
  skipped for the next, up to 3. Each answer is capped at 1 US dollar and recorded in your usage.
- **OpenAI when Claude can't**, through OpenAI's hosted web search on your ChatGPT sign-in, once,
  with the time left.

## Read

Read takes one `http` or `https` link and reads it by what it points at:

- **A web page** is read through the local search service when it's on and running, else by Sova's
  plain reader, which runs no scripts. A page that refuses automated readers, or that has no
  readable text (one built by scripts), fails the call. The failure tells the chat what fixes it:
  with the local service off, that it can read many such pages (Reddit, X and other pages that check
  for bots, though not pages built entirely by scripts) and that you can switch it on in Settings →
  Search; with it switched on but not running, why. The chat is told to stop and tell you, not to
  work around it. A short page with a little text is still read, with a note that scripts may build
  more of it.
- **A PDF** has its text taken out page by page, with `pdftotext`.
- **A YouTube video** gives its captions, through `yt-dlp`. The video is never downloaded.
- **GitHub**: a repository or folder gives an overview (its description, files and readme), and a
  file's link gives the file, from GitHub's public API (about 60 requests an hour). An issue or pull
  request is read with its comments, through `gh`.
- **An image** (PNG, JPEG, GIF or WebP, up to 3.5 MB) comes back as an image the model can see.
- **Anything else** that isn't text, such as a video file or an archive, is refused, naming its type.

A missing helper program fails the call with one sentence naming it. Settings → Search lists which
ones were found.

A long page comes in parts of at most 40,000 characters, each ending with where to go on. Read can
also be asked to find some text and returns the passages that hold it. A link's text is kept for up
to 20 minutes, so reading on doesn't fetch it again. A page that couldn't be read is not kept: try
again once the local service is on and it reads the page afresh.

Read only fetches public addresses. A link to `localhost`, a private or local network address, or
one that redirects there is refused, and nothing is fetched from it.

## What a chat is told

Everything that comes from the web, results, page text, transcripts, an answer, is marked to the
model as untrusted text, with invisible characters stripped. Sova's own lines, such as where to read
on or why a search fell back, sit outside it, and a page can't pass a line off as Sova's.

Each call has one deadline: about 20 seconds for a Search, 45 for a Read and 115 for a researched
answer. A call that runs out says what it was doing. The chat's **Stop** ends a running Search or
Read at once.

## The local search service

The local search service is a small open-source search engine Sova runs in a container on this
computer. It's optional and **off** until you turn it on in Settings → Search. On, Search falls
back to it when Exa is busy, and Read reads pages through it.

- **Built here.** Sova builds its image itself, from a reviewed version kept in Sova's repository,
  with Docker or rootless Podman, whichever this computer can run. It never pulls a published image.
- **Started on first use.** The first search or read that needs it starts it, and it keeps running.
  Turning the switch off removes the container and keeps the image.
- **Never in the way.** While it builds or can't start, nothing waits for it: Search uses Exa alone,
  and Read uses the plain reader and says so. After a failed start, it tries again a minute later.
- **Local and locked down.** It listens on `127.0.0.1` only, with a read-only file system, no added
  privileges and a 512 MB memory cap.
- **Read at every call.** The switch is read from its file each time it may be used, so an edit by
  hand acts at once. A file it can't use (half-written, not JSON) changes nothing: the service keeps
  its last state.

## Settings → Search

The **Search** tab shows how web search works on this computer:

- **The overall reading**, first: **Working** when agents can search and every source is available,
  or **Working, with gaps** when some sources aren't available until the gaps below are fixed, with
  a counts line ("Sources 3 of 4 available · Helper programs 2 of 3 available").
- **Local search service**, the one switch, off by default. It saves at once.
- **Its state**: Off, On, Checking, Building, Starting, Running, or Can't start with the reason and
  **Try Again**.
- **Container engine**: Docker or Podman found, or none, with why.
- **Sources available**: Exa, the local service, Claude and OpenAI, each with why not when it
  isn't.
- **Helper programs**: `pdftotext`, `yt-dlp` and `gh`, each found or not, with what each reads.
- **Stored in**: the settings file's path, with **Copy Path**.

## Chats from before

A chat started before Search and Read keeps the tools it started with: it loses the old add-on's
tools and isn't given Search and Read later, even after a reload. Only new chats have them. In the
same way, a chat that started with a look-alike web tool such as `web_fetch` keeps it, even after a
reload. A
worker asked to load `npm:pi-web-access` leaves it out, with a note, and gets Search and Read when
its chat has them.
