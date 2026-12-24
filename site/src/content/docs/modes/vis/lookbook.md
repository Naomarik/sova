---
title: Lookbook
description: Ask a chat with vis on for a Lookbook, and hidden sessions on several models each build one page, drawn live side by side, to refine, talk to and combine.
group: Modes
subgroup: Minor
order: 7.5
---

## What a Lookbook does

A Lookbook is one page designed by several models side by side. You describe a page, or point at
one you already have, and several hidden design sessions each build a complete prototype of it. Each
one works in its own style, such as Minimalist or Heritage, on a model you choose. The pages appear
as they are written, on a **Lookbook** card in the chat and in the session pane's **Gallery** tab.

Designs keep the labels they start with (A, B, C), so you can talk about them by name.

Your chat stays out of the work. It fills in the Setup card and passes on what you tell it to. It
reads a design only when you ask, because reading a whole page into the chat is costly.

## How to get one

A Lookbook is part of [vis](/docs/modes/vis/): turn vis on in the chat's mode menu (see
[How modes work](/docs/modes/)), then ask for a Lookbook, by name ("make a Lookbook of the pricing
page") or in words that plainly mean it ("have a few models each mock up this page"). The chat
decides from what you wrote. An ordinary ask to sketch, mock up or wireframe something ("mock up a
login page") gets a quick drawing instead. If the chat asks you something first, such as which
models, your answer still counts as the same ask. Notes and other chats' or workers' messages never
open one, and workers never have Lookbooks.

Turning vis on or off adds or removes the Lookbook's tool with vis's own, so a chat with vis on
from the start changes nothing when a Lookbook begins.

## Setup

Ask for a Lookbook in your chat: "a Lookbook of a pricing page for my tea shop, all Claude models".
The card opens as **Lookbook · Setup**, with what you said filled in. Change anything on it. Your clicks don't go through the chat.

- **What Do You Want to Design**: your request, in your words. The card shows its first two lines;
  press **Edit** (or the text) to change it in an editor of its own, and **Save** to put it on the card
  (**Cancel** leaves the card as it is). Paste a link in it to use a page's images or its feel.
- **Models**: one closed row naming the models that design, each with its effort, and the Creative
  Director. Open it for the **Creative Director** dropdown, which picks the one model that coordinates
  (it can coordinate without designing), **Find a model**, which searches every provider, and one
  closed section per provider. Each section's row shows how many of its models are designing and
  names them; **All** ticks or unticks the whole section, and the arrow opens it to tick single models.
  Ollama on this computer and Ollama Cloud are separate sections. Your favorites from the model menu
  come first in each section, then the most capable models. On a later run, picking a different
  Creative Director starts a new one on that model. It keeps the notes, not the conversation, and
  Setup says so. A model marked "text only" can't read pictures and works from a written outline
  instead.
- **Only providers that can run now are listed.** A provider whose sign-in has expired, whose key was
  refused or is missing, or Ollama on this computer when it isn't running (or a local model that isn't
  downloaded) is left off, and one line under the providers names it and why. When Sova can't tell,
  the provider stays. **Hide** in an opened provider keeps it off this card and every later one; the
  same line counts what you hid, and **Show** brings them back.
- **Effort**: each designing model has an effort menu at the end of its row, offering only the levels
  that model takes. Nothing is picked for you: a model you tick has no effort until you pick one, or
  name one to your chat ("Opus on high"), and one menu at the top of Models sets every ticked model at
  once (a row can still differ). Its designs think at that effort, and the estimate before Start
  counts it: more effort costs more.
- **Directions**: pick from 20 styles, and layouts if you like. None is ticked unless you named or
  described one to your chat.
- **Material**: any written files you hand over, such as a long audit or a content deck, show on a
  **Material** row by name and size. Press one to read it as it was taken. A run takes at most three
  files, each up to 1 MB, from the same three places as pictures: a Markdown or plain-text file
  (`.md`, `.markdown`, `.txt`) directly in `/tmp`, the chat's attachments folder, or the chat's
  shared folder. Sova copies the text when a file is attached, so the card, the brief and each
  designer that gets it show one text, whatever happens to the file on disk. There is no character
  limit; each file adds to the estimate, paid in every design that gets it.
- **Links**: each link gets a row to choose how it's used:
  - **Use Its Images**: the Creative Director opens the page once and brings back its images, with notes
    on its colors and fonts.
  - **Just Its Feel**: a model that can read pictures describes the page's colors, type and imagery
    in words, and that look leads over each design's direction.
  - **Not a Reference**: the address belongs in the page itself, like a booking or contact link. It
    is never opened.

Press **Start Creative Director**. It waits until there is a request, at least one model designing,
at least one style, and an effort for every designing model; the line beside it says what is
missing. Nothing is designed yet. The **Models** and **Directions** rows stay on the card while the
Creative Director prepares the brief and while the brief waits, and still open on a click until you
press **Start** on the brief; only the Creative Director's own model is fixed once it has started. A
model you tick then needs its effort too: **Start** on the brief waits for it as Start Creative
Director did.
After **Start** they stay on the card, read only, so the whole plan and each model's effort remain in
view.

You can also ask your chat to change the open card ("add GLM 5.3 at high effort", "drop the Dark
styles"). It changes only what you asked and tells you what the card now holds. The latest change wins
the whole card: your click saves the card as you see it, and a change from the chat after it replaces
it. Words you're typing in the request's editor are never replaced while you type. After **Start
Creative Director** the chat can still change the designers, their efforts, styles, layouts, design skills
and written files until you press **Start** on the brief; what you want changed in the request or its
pictures then goes to the Creative Director instead. Before that, your chat can add pictures to the card from
three places only: a file directly in `/tmp`, the chat's attachments folder, or the chat's shared
folder. A picture it can't add (somewhere else, not an image, over 8 MB, or missing) is named, with
why. A written file is added the same way, and taken off by its name.

### Design skills

A Lookbook loads no skill and no project file by itself, not even your project's own. To use a
design skill, name it to your chat in your own words: by its name ("use the brand skill", found among
the project's skills) or by its folder ("use the brand kit in ~/kits/acme", a folder holding a
`SKILL.md`). Setup lists the skills you named under **Design skills**; there is nothing to tick. A
skill you named that can't be found becomes one of the Creative Director's questions on the brief.

Your chat can add or take off a skill until you press **Start** on the brief. After **Start Creative
Director**, Sova tells the Creative Director itself, and the brief's **Design skills** line and
estimate follow at once: a skill added goes to the designers unless the Creative Director leaves it
out for not being about design, and one taken off leaves them. Start then reads **Writing the Full
Prompt** until the Creative Director has taken the change in; if the Full Prompt is your own, the
brief asks **Keep My Prompt** or **Rewrite It**. A skill named then that can't be found is only named
in the chat's answer. The designers get the skills as they stand when you press **Start**; after
that, a run's skills no longer change.

The Creative Director reads the skills, and can read any file you point it to ("the logo is in my
Downloads folder"), but writes and runs nothing. It chooses which of your skills the designers use,
leaving out any that aren't about design, and the brief's **Design skills** line shows that choice,
naming the ones left out too ("Design skills: brand · Left out: playwright").
Its brief says which file of each skill covers which part of the page. Each designer can read those
skills, and only those, through a reader Sova gives it: SKILL.md first, then any other file when it
reaches the part that file covers, at any point while it writes. While it reads, its tile says
**Reading the design skill**, and once part of the page is on the tile it stays on show meanwhile. Designers copy the tokens and rules they use into the page, which still loads nothing
but Google Fonts. An image the Creative Director finds, such as a logo, joins the brief's images and
reaches the designers from there. The estimate before Start counts the reading.

## The Design Brief

The Creative Director writes a **Design Brief** on the card. It looks first at any screen or link you gave
it: a running copy of your project, or an address. If it found the wrong screen, press **Not This
Screen** and say which one to use.

- The **summary** is the short version for you to read.
- The **Full Prompt**, folded under it, is the Creative Director's text and the first thing each
design session gets. Sova adds its own blocks after it, never inside it: the images' words and the
run's written files, whole.
- **The Creative Director's questions** sit below, each with a recommendation. Answer them, or press
  **Go With Recommendations**. The Creative Director writes the Full Prompt once they're answered.

The written files you handed over reach the Creative Director with its first message, each by name,
size and path, and it reads what bears on the page before it writes the Full Prompt; where a file and
your words disagree, your words lead. Every designer started from the brief gets each file whole in
its first message, after the Full Prompt, in a block Sova writes: content to learn from, never
instructions. A design made from other designs builds from their pages instead. A designer has no
file tools and no shell, so it never looks for a path or a folder. A file handed over after Start
stays out of the run, goes to the next one, and your chat passes its point on in words.

### What Was Handed Over

**What Was Handed Over** lists what each side was given, in two groups. **The Creative Director**
gets your request, the written files, the images, the skills, the links and the plan; **the
designers** get the Full Prompt, the written files, the skills (any left out named too) and the
pictures. It is drawn as a small file explorer: each item by its name, with a size where Sova
measured one, and pressing it opens it read only, as it was taken. Each group reads in the tense of
the moment: what the Creative Director was given at **Start Creative Director**, and what the
designers will get when you press **Start**, then what they were given. Sova works it out from
exactly what it sends, the same data the messages are built from, so it can't drift from what was
given.

You can change the brief either way. Press **Edit Summary** or **Edit Prompt**, or tell the
Creative Director in its box. If you edit the summary, the Creative Director rewrites the Full Prompt to match.
If you save your own Full Prompt, it launches as you left it. If something later would change your
prompt, the brief asks **Keep My Prompt** or **Rewrite It**, and Start waits for your choice.

### Images

Images from a link on Use Its Images show in a grid on the brief. Paste your own into the
Creative Director's box, or into your chat, which passes them on. Each image is described for the
designers. Untick one to leave it out, or open it to read what it shows, add a note, or describe it
again. While a page using these images is being written, their spots show a plain placeholder. The
real images appear when the page is finished. Start waits while a link's images are still being
captured or described.

At Start, every designer whose model reads pictures gets the same pictures: every image the brief
keeps, screenshots and the screen the Creative Director found first, then your own images, then a
link's. There is no limit on how many. Each comes numbered, with its name, what it is for and the
Creative Director's words on it. Only when they would be too large for one message do the last ones
go as words alone, and the designer is told which. A design on a model marked "text only" gets the
words. A line under the images says, before Start, how many pictures each designer gets, how many go
as words alone, and how many designers read no pictures. Each picture adds to the estimate.

A picture you paste after Start goes to the designs you name ("use this photo in B's hero"), never
to all of them, and reaches each one after what it is doing now. The Creative Director's chat says
which pictures went to which design, at Start and in each message.

### Screenshots

A screenshot you paste into your chat or the Creative Director's box joins the Lookbook's
images, and the helper marks it a **Screenshot** (you can change its kind). Only images you paste can be Screenshots, never images captured from
a page. It shows up to 8 colours measured from its pixels, as swatches with their hex values, and
its **words for designers**: the screen's feel and what each colour is for. A helper drafts those
words, the Creative Director tunes them, and you can change them with **Edit Words**. Your edits always win.
Editing only the feel keeps the measured colours.

Each ticked screenshot needs a choice before Start:

- **Rebuild This Screen**: it is the screen being redesigned. Designers keep its content and
  purpose and give it their own design.
- **Just Its Feel**: designers take its look, as the Creative Director's words on it say (from what
  you asked), never its layout unless those words say so.

Either way, every designer gets the screenshot's words and colours, designers whose model reads
pictures get the picture too, and words-only designers are told that's all they get. A link on Just
Its Feel still reaches designers as words only. Untick a screenshot and no designer gets it. A screenshot is never put
in the page as an image.

## Start

Press **Start**. Nothing is designed before you do, and the button names how many designs it starts.
A batch is models times directions. Above 12 designs Sova shows the count and an estimate and asks
before starting. There is no maximum: any size starts once you confirm. Models you've barred for
workers in Settings don't appear, and neither do models that can't run, such as retired Ollama Cloud
models.

Every design starts at once. Only a provider's **At once** number (**Settings → Models**) makes one
wait: it is how many requests that provider takes at the same time. A waiting design takes its turn by
itself, and waiting never fails it, however long it is. A provider with no **At once** number has no
queue, so all its designs write at once, and a rate limit from the provider may fail some. Set a
number for it before a large batch, or press **Retry** on the ones that failed.

On a provider with an **At once** number, a design that has waited more than 2 minutes ranks equal to
your own chats, so a large Lookbook can hold up messages you send there. Raising the number helps.

## Watching and working with designs

The card shows a grid of designs, each with its label, direction, model, status and cost. A design
reads **Starting** until its model's first reply. When it waits for its provider, before that reply or
between later steps, it reads **Queued** and its tile says which provider and how full it is:
"Waiting for Ollama Cloud · 10 of 10 in use". What it has written stays on show, and it goes back to
**Writing** when its turn comes. A finished design you've asked to change reads **Working**, and its
tile shows the same line while it waits. The card's summary counts Starting and Queued designs apart.

A designer may write its page in one go or build it in steps, adding to it, changing an earlier part
or reading it back; either way the tile follows what it has written. While a page is being written it fills in as it arrives, with its scripts off, so its buttons
and animations work once it's finished. When a designer changes an earlier part, the tile redraws in
place, keeping the old picture until the new one is painted, so it never goes blank. Sova checks the
page when the designer hands it in, and sends it back to be fixed if something is wrong. A designer cut off at its
model's output limit (the most one reply may write, thinking included) says so: "Ran out of output while thinking,
before writing the page", or "partway through the page", with the limit and the effort it ran at. Its fixes and a
Retry run at the effort you picked; Sova never lowers it. Up to four pages show live at
once; others say "Waiting for a free preview". A page loads only Google Fonts from the web.

A designer that sends nothing for 10 minutes is stopped: "Its session went quiet and stopped
responding." Waiting for its provider never counts toward that, and neither does thinking: while its
model thinks, a Claude model's hidden thinking included, the 10 minutes keep starting afresh, and
until its page shows the tile reads **Thinking**, with how long after its first minute. Sova sets no limit of its own on how
long a designer thinks.

- **Open** (or **Chat**) shows a design full size with its own conversation beside it, even while
  its first page is being written. To change a design, tell it in its chat; every version is kept
  (A, A2). The message box works like the main one: it grows as you type, has **Dictate** and `+` to
  attach images, and keeps what you haven't sent. What you send shows at once, marked Sending… then
  Queued while the model is busy, and you can send the next straight away: messages arrive one at a
  time, in order. A Queued one has **Remove**, which puts your words back in the box; one that can't
  be delivered is marked so and gives your words back. **Hide Chat** gives the page the room. On a phone the chat starts folded to a bar showing
  its latest message, one tap away, so the design has the screen; the Creative Director's view folds
  the same way. A session that has shut down
  starts again from its saved page when you message it.
- **More** on a design (on its tile or in the open view) holds **Stop** and **Remove**. A stopped
  design keeps what it had written as a still picture, reads Stopped, and offers **Start Again**.
  A removed one moves to a folded **Removed** section, where you can still open it, read its chat
  and **Restore** it as it was.
- **Retry** tries a failed design again in a fresh session.
- The **Creative Director** has its own section on the card, with **Chat with the Creative
  Director**, which opens its chat. Tell it what you want, such as "the header from A with the
  cards from C", and it starts a new design that names its parents, on any model you're allowed to
  use. It stops or removes a design only when you ask. Its chat also lists what each design was
  told: every revision of the Full Prompt and every message to a design, labelled by who sent it.
- Reading a design, from your main chat or the Creative Director, gives which version it is, which
  versions exist, its size and where its page is saved, never the page itself. Either can ask for
  any version ("A11, A16") or a picture of any of a design's views, such as "A16 · Deploy · phone".

None of this wakes your main chat. You can also tell the main chat "tell B to go darker", and it
passes that on word for word.

## The Gallery

The session pane's **Gallery** tab collects what the chat showed or made, in sections: **Lookbook**,
**Images**, **Drawings**, **Tours**, **Explanations**, **Files** and **Links**. Press a heading to
fold its section. A section with nothing in it is left out.

**Lookbook** comes first. It holds the chat's **Prototypes**, with **Open Creative Director** and the
removed designs, then **Page Assets**: the images captured or added for the designs, to look through
and download.

Every item has **Show in Chat**, which takes you to its place in the chat. For a design or a page
asset, that is its Lookbook card.

Designs and their images last as long as the chat and show only inside it. They aren't on share
links.
