# §design/forms — Forms

One small kit draws the boxes Sova's screens take values in: text, number and long-text boxes,
lists, switches, checkboxes and choices. Each is drawn, checked and explained the same way on every
screen that uses it, with the design system's classes (§design.overview/class-index) and no
look of its own. Where fields sit is the same on every form that uses the shared layout
(§design.forms/layout), with its rows that open (§design.forms/opening-rows), its panels for a state
(§design.forms/status-panels) and its questions in place (§design.forms/questions). Which screens use it, and the few boxes that aren't its, are
§design.forms/inventory. A Settings screen rebuilt on it is drawn whole from its settings' declarations
(§design.forms/settings-pages).

## §design.forms/field — One red state, one message

A box is a field: its label, an optional hint, the control, and one line under the control for
its message. A value the field doesn't take turns the box red (`aria-invalid="true"`) and puts one
sentence under it, tied to the box (`aria-describedby`) so a screen reader reads it with the box.
A box never shows more than one message, and never the red without the sentence: a sentence the
form itself knows (a clash with another field, the server's refusal of a save) takes the rule's
place under the box, never a second line. In a form laid out in rows (§design.forms/layout) these
lines, and the count below, stand under the label, beside the box. Typing a value the field takes clears both at once.

A text box with a most length shows its count under it once it holds anything, "{n} / {max}" with en-US
separators ("8,001 / 8,000"), grey, and red past the most, when its sentence says how long it may
be. Where the rule trims the text, the count is of the trimmed text. A switch, checkbox or choice is a label row
whose text and control are one target (§app.settings-dialog/toggle-target); a switch a form holds off
may say why in its tooltip. Every search box is the design system's `.search`, its magnifier inside
the box (§design.overview/class-index), so a profile list's "Find a profile" or "Find a subagent
profile" looks like the sidebar's search.

## §design.forms/typed-text — What you typed stays

A box keeps exactly what was typed or pasted. Nothing wipes, trims, rounds, cuts or snaps it back
while you type: a number box holding "", "1e", "-" or "a5" keeps that text, red, and text pasted
past the most stays whole, red, with its count. Number boxes are text boxes with a numeric keyboard
(`inputmode="numeric"`), never `type="number"`, whose browsers empty or alter what a half-typed
value holds. Only the form's own reset (Cancel, Discard, Reset to Defaults) or a save of that field
replaces the text: a save clears the typed text only for the fields it carried, and a field the save
didn't write keeps its typed text, draft and dirty state (a secret box over a part that stages
nothing keeps what was typed while an unrelated switch saves). What is saved is the value read from
the text.

## §design.forms/limits — One limits table for the screen and the server

Each limit a field keeps (a range, a most length, the values a list allows, a port, a time) is
written once, in a table under `shared/` that the screen and the server both read. The screen
checks a value with it before anything is sent; the server checks what it receives with the same
rule and refuses it (400) in the same sentence the box shows, the sentences of
§design.copy-deck/forms. So a value the screen takes the server takes, a value it refuses the
server refuses in the same words, and a field never has a server limit the screen doesn't know.
A port is a whole number from 1 to 65,535.

## §design.forms/saving — A red box is never saved

On a form with a Save (the Settings footer, §app.settings-dialog/save-bar, or a tab's own save), a
red box holds it: the Save waits, and its status line names the form and the first red box in
page order, "{Form}: {message}", or the message alone when it already begins with the form's name
("Folders must…" under Folders, never "Folders: Folders must…"). On a screen that saves as you type, or when you leave the box, a
red box isn't saved: it stays red, and the saved value stays what it was until the box holds a
value the field takes, which is then saved. The one exception is General's Sessions in Recent,
which repairs an unusable value when you leave it (§app.settings-dialog/general).

## §design.forms/lists — A list's open choices

Every dropdown list on Sova's own screens (the kit's `.select`) opens the same way. On a computer (a
fine pointer that can hover) in a browser that lets a page draw a list's open choices (Chrome and
Edge), Sova draws them itself: a panel attached under the box, at least as wide as it, with all four
edges and a small shadow, each choice a 44px row, the row under the pointer shaded, the chosen one
tinted with the accent tint, a choice that can't be picked in muted ink, and a group's name as a
quiet caption over its rows. The closed box looks as it did: one line of text ending in an ellipsis
when it doesn't fit, its own caret, no second check mark on the rows; a box sized by its content
stays as wide as its longest choice, not just the chosen one. The keyboard and screen readers work
with it exactly as with the platform's list. On a phone, and in browsers that don't let a page draw
it, the platform's own list opens, as before. Dropdowns inside a chat's cards, which draw in a sealed
frame of their own (§chat.transcript-cards/sealed-box), keep the list the browser draws.

## §design.forms/inventory — Every box is the kit's

A unit test reads every `.tsx` file under `src/` and every file of the card toolkit
(`src/card-toolkit/`), and fails on a native
`input`, `textarea`, `select` or `contenteditable` drawn outside the kit (`src/components/form/`).
It allows two lists. The exemptions, each with its reason, are the chat message box, the file and
image pickers (any `type="file"` box), and the command palette's search line; an exemption that
matches nothing fails, so it comes off the list. The pending list holds, per file not moved to the
kit yet, how many boxes it draws. A box more than its count fails, and so does a file with fewer
than its count until the list is lowered to match: the list is only ever lowered, so a new box
anywhere is the kit's and the pending list shrinks until it is empty.

A second check holds the Settings screens rebuilt on the kit (§design.forms/settings-pages): a file
that draws one holds no control of its own and gives no component a value or a change handler of
its own, only the kit's rows over its form's fields. Every Settings screen is rebuilt, so that list of screens still to move, with a count each that
could only be lowered, is now empty and can't grow.

## §design.forms/settings-pages — A Settings screen drawn from its declarations

A Settings screen rebuilt on the kit is drawn from its declarations: its sections in order, each
under its title, and in them its rows, whose labels, choices and defaults are the settings' own;
the screen adds only a row's hint, the words for each option, and parts of its own that change
nothing. A row is the kit's control for its setting's kind: a switch, a choice of cards with a
round radio dot (each choice named by its title alone, its sentence read as its description) or a
list, a number or text box, a list, or a model picker. Plain rows next to each other share one bordered list; cards,
groups and editors are blocks of their own (§design.forms/layout). A switch is announced to screen
readers as a switch (on or off), not as a checkbox, unless its row's copy names `form: "checkbox"`: that row draws
today's checkbox with its label beside it (no switch track, no role=switch), keeping the switch row's mark, name,
Changed word, hints and problems. A row whose value differs from
the saved one says "Changed", with a dot, beside its label or, where the section's title is its heading, beside that title; its name stays its label, and a screen reader hears
"Changed", as written, as the control's description. While the screen reads its settings, the
screen says "Not read yet." once, beside the first section's title that its condition doesn't hide (an untitled
first section right above a titled one leaves it to that one), never under each row; its
controls are off and empty, before the read and after one that failed: a switch stands between on and off, a choice has nothing chosen, a list and a box are blank, and
no default is drawn as if it were the saved value. Each names that line as its description (a button that waits on the read
too), each row is marked busy for screen
readers only while the read runs (never after it fails), and draws no line of its own. The line's
place is kept in every state, so nothing on the screen moves when the read lands. Once read, a row that can't be changed now says why under it: "Saving…" while Save Changes
writes its form, or the reason its condition gives. A read-only fact has a read of its own, which
lands or fails on its own, so it keeps its own "Reading…" and its own failure, in the line where
its value shows, which keeps its height in every state; while the screen's settings are also being
read and the fact has nothing yet, only the screen's "Not read yet." speaks. Its failure is said in
the screen's words for that fact (today's wording where there is one); the kit has no words of its own
for it, and never draws the server's own text. A screen that draws a fact gives its words for a failed
read. While the screen's own read has failed, the fact says nothing at all:
the banner alone says what failed. Its row is busy for screen readers only while its own read runs. A fact that describes a setting being edited says what the unsaved value
makes it (the price of a model picked and not yet saved), and what the server says once nothing is
edited.

If the read fails, one banner at the top of the screen, above its sections, names what couldn't be
read, then says "Nothing was changed." (or the screen's own words for it, such as
"Your profiles are unchanged."), with one Try Again, which reads every form whose read failed again.
Screens with several forms draw one such banner for the page, never one per form; when two or more
forms failed its title is the page's own failed-read line (a screen with several forms names one,
`readFailedPage`), and when only one form failed it is that form's own read-failed line. The banner
never draws the server's own error text (nor the browser's words): the form keeps its read's reason for
its own state, and the screen says its declared words only. If a save fails, a banner
after the sections says "Couldn't save the change." (or the screen's own title for it) with the
reason, then "Your saved setting is unchanged." (or the screen's own words), unless part of the
change was saved: then that sentence is left out and the kit's "Your other changes were saved."
is said after the reason, for every form (the kit's default, with no per-form opt-in; a reason
already ending with similar words is not doubled, and a reason's own full stop is kept), the settings that were saved stop showing as
changed, and the rest stay changed for the next Save. A screen whose settings save in more than one
form may say these words differently for each form. When a save lands and the server has
something to say about it, a warning banner after the sections says "Saved, with notes." with each
note on its own line, until the next edit, failed save or discard; a save the server says nothing
about shows no banner.

A setting that saves as soon as it is changed says how its own save went, on its row. A switch,
choice or picker is off while its change is written; a box keeps taking keys, and what was typed
meanwhile is saved right after. If the server refuses the change or the save fails, a picked
value goes back to its saved value, and a box keeps what was typed (and the draft it makes), so a
retry sends that same text; only a landed save or Discard Changes clears it. The row says why under
it, in the server's words, until its next change; a screen reader hears that at once, and hears
"Saved." when a change lands. Such a failure is said
once, on the row: the screen draws no save-failed banner for it. When part of it landed, the row's
line says the reason then the kit's "Your other changes were saved." too. A part row's own save result belongs only to the part the save wrote: only that part draws the result (saved, failed
or refused), never every part of the composite or every item of a per-row store.
An immediate form may opt into
`dropLaterEditsOnFailure` (Keyboard, KEY-008): when a write fails, an edit made while it was in flight is dropped with
it — no follow-up write is sent, picked edits go back to what is saved, and the failure stays under the field it
carried until a retry (a new edit), a reload or the end of the visit; without the flag the latest edit is saved right
after the failed write.
 While a form saves, a ButtonRow's own controls (an action button and its confirm's) belong to no form and are left
out of an enclosing marked row's saving range, so an action drawn inside an editor is never judged by that form.
A kit control off while its own write runs (a row while its form saves, a button while its action runs) is drawn
`aria-disabled` and ignores input, never with the native `disabled` attribute, so keyboard focus stays on the control
the person acted on; a control off for a declared reason (a condition, pinned, not read yet) keeps the native
`disabled` attribute. A change on an ignored checkbox, switch or radio flips nothing: the click is prevented and the
checked state restored to what it showed before the event. A text or number box held while its own write runs (secret,
part, list line and textarea, and a confirm's gate box included) is readOnly and puts its DOM value back on input,
so typing changes nothing it shows; it keeps its value until the write settles. While a row's own write runs, its aria-disabled state wins over a picker's derived off state (a model row's Effort or Thinking select is aria-disabled, never natively disabled). R1 requires each control of a form that is saving to be
off and without native disabled.
 A form's save error, and every warning derived from it (the save-failed banner, a
row's refused line and a failed at-once marker), is cleared when the page's visit ends (leaving the screen
or closing Settings) and when the form's read succeeds again; the draft and its Changed marks stay, so
Save is still offered. A visit's start never clears one, and a form whose Save Changes failed while another screen
showed keeps its error through the read that opens its own screen, so the screen the dialog brings forward shows it
(§app.settings-dialog/save-bar); a read after that clears it as above. An action's error is cleared when the visit ends, so its next confirm opens clean. That visit end runs for client
visits only, never a server render, so a server-rendered page (and R1's named states) keeps an action's error. A visit's
end clears only the actions the page itself was given, never another page's or one never handed to it; each action's
clearer is held by a weak map keyed by its binding, so nothing grows as screens make new actions. R1's named states
wait one tick before each state's `enter`, so the previous render's deferred cleanup has run first.

A setting this computer's environment pins is read-only while it is pinned: its row shows the value
in force, never the stored one, and says why under it in the words of what pins it ("Set by
SOVA_SYNC_LOGIN_KINDS on this host."). A setting that another place overrides by its own choice (a
profile's own model, this computer's choice over the project's) stays editable. A setting that holds
several values is edited part by part inside its own editor. Each part's box keeps what was typed and
says its own problem in the words the server refuses it in, and Save waits while any part has one. A
part the environment pins on its own is read-only, as a pinned setting is.
 R2 generates per-setting cases for list rows (picked whole; the
declaration's rule over the lines joined) and model rows (by their value's shape: default, valid picks
and picks the server refuses); neither kind is exempt.
 A setting kept per row (`<row key>` in its store's file path) is generated
for one seeded row through the form's value as a record keyed by row: its edges save and read back
through that row's owner, and a second seeded row must stay untouched.
A titled section may draw a live suffix from one of the screen's views after its title inside the
same heading (" · 4"); it has no mark of its own, is not drawn without a title, and a suffix naming a
view the screen doesn't draw throws.
A field-part button that picks one value of a field (`PartPickButton`) carries the mark `<field id>#<part>`,
takes its plain-data words from the page's editor copy (R1 checks its accessible name equals that copy word in every
state that draws it), picks only a value the field accepts (a declared choice or one passing its shared rule), and
saves through the form as usual. A field or composite-part save button (`PartSaveButton`) saves that value through
the form with its plain-data label, is off while the value is invalid, unchanged, disabled or the form saves
(aria-disabled and ignored during its own save), and says it saved only once the save lands. A landed save replaces
typed text only for the fields it carried and, in a composite, only for the parts its written value differed in; a
sibling part the save didn't write keeps what was typed into it.
Every radio the read state draws is one of a choice's cards: a page row's cards from the page's copy, or the cards of
a row drawn inside an editor for one of the editor's declared settings (a choice row's cards, a
composite's CompositeChoice option labels inside that editor's drawn region); any other radio fails.
A condition-only fact (a fact some `visibleWhen` names, like Mesh's `mesh.on`) has no find entry and needs no
page section; its dependents keep theirs. R2 prepares a condition naming a declared fact through the form's outside
answer (the fact's value set to the condition's `equals`) before driving the setting's edges.
A section's or group's where tag is derived from its declared items' stores (and a probe fact's declared
`where`), printed only when they agree and differ from the screen head's own place (a screen's syncing
categories may mark a tag as synced). A group may be headed by a switch's own row (`{ switch }` group with its
copy): the switch draws in the legend with its label, Changed word, hint and notes, is never also drawn inside
the group, and the group's own hint stays under the legend.
A row is shown only while its own visibleWhen holds and the declaration it names is shown (visibleWhen is
transitive; a loop reads as not shown). A page section or a view item may carry a page condition `when` over a
setting's draft value (its variant included) or a probe fact answered through PageView's `probe`, with `equals` or
`in`; a failing condition hides the section (even a view-only one or one holding unconditioned actions) or the view,
and the find box follows it. A form answers `available(when)` for a setting declared available; while it answers
false the field is off with its `available.because` under `<id>#unavailable`. A row's copy may give `byState` words
drawn in place of its hint under `<id>#<key>` ("on"/"off" for a switch, the choice key or its option part for a
choice); a state with no words keeps the hint.
 An editor's settings may span several of the screen's forms: each
field is the form that holds it and its parts follow that form, so each form saves, fails and reverts
on its own and the footer counts each.
 An editor declares the actions and read-only facts it draws
(`actions`, `facts` on its page item); the Editor host wraps everything the editor draws (and its own unchecked banner)
in one marker element, and R1 checks each declared mark is drawn inside that drawn region and nothing of those kinds that
isn't declared; the same check holds a view to the facts and actions it declares.
A composite's own editor may draw CompositeChoice over the composite field: each option a card
`<id>#<key>` named by its title and described by its hint, picking its value or opening its setup
(exactly one of the two; an opening option never picks, so the field stays clean, the mark stays on the option really
chosen, and pressing it again opens its setup again). A model row's copy
may add its None or A model select (None picks none; A model opens the picker with nothing picked until a
whole choice is), an options-unchecked warning banner while the list read failed and the value isn't
none, and a refused line under `<id>#refused` (role alert) for a save refused naming the setting;
while a drawn row says the refusal the form's save-failed banner keeps its title alone.
A model setting that may hold none draws its none control above the picker: a select on the row's own line (None picks
none; A model starts choosing) or one switch labelled with the screen's own word, on while a model is
held. While none is held the picker is hidden, and a switch draws the screen's no-fallback line under
it while off. Turning it on starts choosing with no half-made value: the value stays none until a
whole model is picked, and turning it off picks none. Until the setting is read, neither the none control nor the picker is drawn. R1 holds every choice card's radio to its title
and sentence, and every radio the page draws to one of those cards; a model row's `<id>#none` select option or switch
is held to the screen's words.
A page model row's options-unchecked banner follows the screen's live model offer read: while that
read's `failed()` holds and the row's value isn't none, the row draws the banner in its `copy.unchecked` words, and its
Check Again calls the read's `retry` once, so a successful re-read clears the banner and a failed one keeps it. An
editor's options-unchecked banner is drawn by the Editor host from the editor item's declared `copy.unchecked` (the
same title, body and retry words), marked `<setting>#options-unchecked`, its Check Again the same read's `retry`; the
page hands both the row and the editor the screen's offer read, and an editor's props carry it (`offer`). R1 passes a
screen's exported offer read to PageView so a named state drives the banner as its page does.
 A row taking RowCopy may carry a plain-data tooltip (`copy.title`), drawn as the `title` attribute of its marked
element; a button row takes a per-placement label (its visible words and, unless named, its accessible name), a
per-row accessible name (`name`: the inline confirm group's name follows it, its button its visible words), a look
("destructive" or "quiet": base.css classes only) and a tooltip; R1 counts `title` attributes inside a marked element
as drawn words. A text row may name `copy.lines: { rows }` for a box of that many lines; a list row that does is drawn as one textarea holding one item per
line, its raw text kept while the binding holds what it picked, picking trimmed non-blank lines. A fact part may have
a kit DisclosureRow whose binding reads a document through the page transport and opens it in the reading window,
drawing nothing until offered, naming its disabled reason as the button's description, and saying its failed words
with the reason as a toast; it saves nothing.
 A declared confirm's `{…}` placeholders are filled from the screen's plain-data values map (a missing key throws
when the binding is made, extra keys are ignored). The open confirm lives on the action binding (`asking()`): its
question is one string or several lines, its checkboxes and any typed-word gate; a named state opens it by pressing the
binding with an ask that waits. The confirm draws its question lines inside a group marked `<id>#confirm`, yes button
`<id>#now` and cancel `<id>#cancel` (the placement may rename those parts and the button words, and give the yes button a look of its own), and a declared
confirmAction as its own ButtonRow inside the group labelled from its declaration. A gate's labelled text input sits
under `<id>#input`, its confirm button off until the box is exactly the declared word (case-sensitive, untrimmed); the
typed text lives on the binding and is reset on open, cancel, answer and the visit's end. A confirm group's accessible
name is its declaration's confirm name where it has one (General's "Confirm the restart", "Confirm the upgrade",
"Confirm going back to v0.18.2"), and a placement may draw the confirmAction before Cancel (Go Back's Read Their Notes),
as today's screens drew them. R1 checks each open confirm's lines, its own buttons and any confirmAction's label.
A drawn confirm owns Escape while it is open: Escape cancels
it as its own Cancel does (no action runs, the event is stopped so Settings stays open, and focus returns to the control
that opened it, back in its place, §design.forms/questions; a busy confirm ignores Escape as its Cancel button does); with several open, the latest (innermost)
cancels first, and a directly drawn ConfirmOptions cancels through its confirm's Cancel (or Keep) control. With no
confirm open, Escape is left to Settings.
A button row's root carries the action's mark `<id>` around both the opener and its inline confirm, so words
spanning the opener's busy text and the confirm sit inside one mark; the opener carries `<id>#<part>` when the row
names a `part` (e.g. `open`), else no mark of its own.
A button asks first only when its declaration carries a confirm question (or a screen's own
`confirmBy` words); one without asks nothing on a press and acts once, even when a banner above it states a question in
the screen's own view (Public links' Turn On). A button whose confirm asks checkboxes beside its question draws each as a
checkbox inside
`<label class="confirm-option">` marked `<action id>#<key>`, labelled with its declared words and
unchecked unless declared on by default; a plain yes to the question leaves each at its default, and
answering no runs nothing. A screen that shows its own confirm draws the same checkboxes, so no
rebuilt screen draws a raw checkbox.

Item 142 (Keyboard's kit parts): a declared part's label may be a plain-data template whose `{…}` placeholders are
filled from createActionPart's plain-data values (101's map), or one of its declared `variants`: the first
placeholder-bearing template the values fill is shown, else the first without placeholders (Keyboard's Reset is
"Reset" or "Back to {default}"; Take It From is "Take It From {action}", "Take It From Both" or "Take It From All
{count}"); a missing placeholder throws naming the part and placeholder. A drawn part button's accessible name must
be a filled instance of its label or a declared variant (R1 checks this, and never a placement's own label), a busy
button may show its busy word. A declared part may carry `look` ("destructive", "quiet" or "primary"); a ButtonRow's
`look` may be "primary" (base.css `button-primary`), which overrides a part's. A ButtonRow may opt into
`focusableWhenDisabled`: a button off for a declared reason stays focusable with `aria-disabled="true"` (no native
`disabled`), its reason named in `aria-describedby`, and presses ignored as item 119's controls are; left out, a
declared-disabled button keeps the native `disabled` attribute. A declared confirm with no opener is made by
createRowConfirm from a declaration with `confirm`/`confirmBy` (Keyboard's keyboard.sets): it asks one question at a
time (`ask` while one is open answers false: ask-once), carries the declaration's options, gate and filled
`confirmName`, and is cancelled by the visit's end as an action's confirm is. A row raises it through KeyRecorderRow's
`confirm` prop (its judge answers the question's lines from the declaration's `confirmBy`, the yes button's words and
optional marks; on yes the screen applies the chord, on no nothing). The RowConfirm group draws the same confirm marks
as a ButtonRow's: group `<id>#<question part>` (default `confirm`), yes `<id>#<yes part>` (default `now`), Cancel
`<id>#<cancel part>` (default `cancel`), and an optional `<id>#<actions part>` wrapper around the buttons (Keyboard's
taken-key confirm marks it `swap`); R1's confirmProblems checks it as it checks a button's confirm. A choice may take
its options from another setting's live value in the same form: `optionsFrom: { setting, key, label }` reads the
source setting's array (Keyboard's keyboard.sets), keys each option by `element[key]`, labels it by `element[label]`,
and picks the element's `{ [key], [label] }` pick (Keyboard's `{ id, name }`); the field's `options()` answers those
live options (or its declared choices), its `pick` accepts a value the source no longer holds and its problem is the
field's own sentence ("<label> must be one of the listed options."), blocking Save and refusing on the server in the
same words; the source and the choice must be in the same form. ChoiceRow draws those options as cards or a select
with the same row marks; R1 checks the drawn options against the source setting's live value (missing, extra and
mislabelled options are red); R2 seeds the source first (world.seedSource) and builds valid edges from its live
elements, with one value outside the source refused in the field's own words; the find box indexes no runtime option
value, and a choice row with optionsFrom names no static choice words.

Item 143 (Merge Queue's parts): the Merge Queue declarations name their own buttons as parts with today's words: the
override editors' Save on This Computer and Clear Override (shown only in a passing state), the queue switch's Turn Off
Queue (the 409 confirm panel), both model rows' Use New-Chat Model (only with an explicit pick), and the project-file
save button's Save to {target} (a label template filled through createActionPart's values), Save When It Finishes,
Open a PR, Open an MR, Push a Branch and Cancel Save. A findable part has a unique label on its screen; a part shown
only in a passing state or as a variant of another is marked `find: false` and has no find row and is never listed.

Item 123 (reorder Up and Down): a list's items can be reordered with Up and Down controls (`ReorderButtons`) over a
list field or a list part (`PartSpec.kind: "list"`, picked whole, typed input and non-array picks refused), saving the
new order through `field.pick` (staged form stages it; immediate form saves it at once). Matching Accounts' login
order, fewer than two items draws no controls; the first item's Up and last item's Down stay drawn and are off (native
disabled while off for a reason, aria-disabled/busy/ignored during its own write); the visible labels and accessible
names are plain data (`ReorderCopy`, `{item}` filled) carried in the page editor's copy under the parity mark
`<field id>#<part>`; R1 checks the mark, the names and the off ends; the control is its own module, not in the shared
page chunk.

Item 146 (Themes' card grid): a composite's choice over its field binding may be drawn as a card grid (`CompositeGrid`,
its own module, not in the shared page chunk): one real radio per usable option (role=radiogroup, one tab stop — the
checked usable option, else the first usable; Left/Right wrap, Up/Down step one rendered row and stop at the edges,
Home/End ends, arrows pick the focused option as today's Themes does; disabled options skipped, index math DOM-free in
grid-keyboard.ts). Each option element carries `<field id>#<key>`; the placement's declared copy (`copy.grid` on the
page editor item: marks, disabled reason/spoken templates, subMarks) adds the keys mark on the list, the body slot
wrapper mark (`body(option)` renders each option's visual body inside it, with the option's declared `mark` sub-mark
inside), and the broken mark on a disabled option. An option with `error` stays listed, has no radio, is never picked,
and draws its reason from the plain-data template (`{error}` and reason values filled through 101's values; a missing
key throws) plus an optional spoken suffix. R1 checks every grid in an editor region against the page editor's copy:
marks, sub-marks, roving tab stop, and the disabled reason words.

Item 113 / SUM-019 (model rows): a model setting drawn over a part (`PartSpec.kind: "model"`, picked whole through
ModelRow, typed input and non-model picks refused) uses the screen's plain-data model words (`RowCopy.words`), and the
ref shape may hold a model and its effort (`ModelRefPick { model, thinking? }`, today's Profiles words and the
model-change effort rule); a model row may draw the screen's "neither model can run" warning under the row as a plain
`RowCopy.unusable { title, body, of? }` banner marked `<of ?? id>#unusable`. Item 145: the screen-local button registry
(`LOCAL_BUTTONS`) is shared data imported by both form-inventory and R1; R1's off-before-read and reading-line rules
skip only buttons registered there by file and name.

Item 147: screen-only row features are
drawer modules the screens that use them import (item 138's pattern): a page choice row drawn as a select or with its
options from another setting's live value (`optionsFrom`) needs `rowDrawers.select` (`CHOICE_SELECT_DRAWER`), PageView
throws naming the prop without it and ChoiceRow throws if asked directly; an optionsFrom form hands over its field
model (`FormSpec.optionsFrom = optionsFromField`); row-confirm creation lives in src/lib/settings-kit/row-confirm.ts.

Item 151: a multi-form page may declare, as plain data on its words, which failed read covers the others
(`readFailedCovers`: form labels in precedence order, Models' `["Models"]`): when two or more forms fail, the page's
one read-failed banner says only the covering form's unchanged sentence (one sentence, as today's Models shows its
policy banner alone; only the limits failing still shows the limits sentence). When no covering form is among the
failed ones, the banner says each failed form's sentence, the same one once, and the page's title may name which
failed: Models' limits and instructions then share one title and one sentence
(§design.copy-deck/settings-models). R1 requires the covering sentence and
forbids a covered form's differing sentence. The page fact row moved to its own drawer module (`FACT_ROW_DRAWER`,
`rowDrawers.fact`; missing throws naming the prop), and `createHeld` moved to src/lib/settings-kit/held.ts, so the
item adds nothing to the shared page chunk.

Item 68 (fold disclosures, hide not unmount): a section or a plain group page item may carry `fold` (`FoldSpec
{ summary, open?, status?, exclusive? }`, `shared/settings-kit/page.ts`): its summary button toggles a body that is not
drawn while closed; its first open mounts the body and once seen it stays mounted hidden while the screen is open, so
an in-progress sign-in survives closing or switching and only leaving the screen cancels it (Accounts' ACC-006
allowance). An `exclusive` member opens while its choice field holds its value and opening it picks that value through
the field binding (one member of the field is open at a time); `status` names a view drawn in the summary; a section
ask or find pick naming the section, a shown field with a problem, or R1's named-state `folds` (PageView `openFolds`)
opens it. Every fold's summary is drawn and can be pressed while the screen is still reading (its status view waits
for the read), so a screen with folds is usable while it loads and a link can open and scroll to one. Folded sections/groups, reset items, group items and button items are drawn by drawer modules the screen
passes on PageView (`rowDrawers.fold` = `FOLD_DRAWER` from `src/components/form/fold.tsx`, `reset` =
`RESET_ITEM_DRAWER` from `reset-button.tsx`, `group` = `GROUP_DRAWER` from `group.tsx`, `button` =
`BUTTON_ITEM_DRAWER` from `button-item.tsx`); a missing drawer throws naming the prop, never draws a silent blank; R1
checks the screen's drawers export and its named states can open fold ids. The rule test checks fold summaries, status
view names, exclusive fields/values and refusals (exclusive with open; folded switch group).

Item 75a (`RowCopy.hideLabel`, change 57): a text row's page copy may say `hideLabel: true`; its box's label is then drawn
visually hidden (a `<label for>` with `visually-hidden`, so the box's accessible name stays the declaration's label), with
no visible `.field-label`, and the row keeps its mark, Changed, problem and why lines. The rule test accepts `hideLabel`
only as `true` on a text row, and R1 checks every text row both ways: a `hideLabel` row's label is visually hidden and
never visible, a text row without it draws its label visibly (its name is checked as for every row). Overseer's Standing
notes and Extra instructions and Profiles' profile name set it.

Item 156 (composite edit actions, change 58): a composite setting's declared parts may carry `edit` (`EditActionSpec`:
`stages` the composite value keys a press may change, and an optional save-time `effect` with its route/method/body
templates), refused on plain settings and actions. `EditPartBinding` (made by `createEditPart` in
src/lib/settings-kit/composite-edit.ts) stages changes through the composite's field binding (nothing written before
Save) and records the declared effect; `editEffects(next)` keeps only effects whose staged value is still the draft's.
`CompositeEditButton` (src/components/form/composite-edit.tsx) draws such a part marked `<setting>#<key>` with its
declared label/variant, look, icon and disabled reason. Profiles' seven edit parts are declared; R2's new "edits" check
proves each part stages only its declared keys and the declared effect runs at save.

Item 75b (`Section.reset`, change 59): a section may name a head reset (`{ settings, label, part? }`, plain data). PageView
draws it at the end of the section's heading (and a folded section's fold drawer draws it in its `.form-head`
beside the summary), through the screen's reset drawer (`rowDrawers.reset`, `RESET_ITEM_DRAWER`; a missing drawer throws
naming the prop). The button carries its part's parity mark, stages the named settings' defaults through their field
bindings exactly as a reset item does (Save writes them), and is off while all of them hold their defaults or a save
runs. The rule test checks the settings belong to the screen, the label is non-blank and the mark is a reset mark when
given; R1's `sectionResetProblems` checks the mark and label are inside the section's `.form-head`. A plain, unfolded group may name one the same way,
drawn at the end of its legend's line and no part of the group's name (Overseer's Idea explorer). A section may also name one of the
screen's views as `end`, the button that adds to its list (Add Server, Add Extension), or as `help`, a "?" right
after its title, outside the heading (Memory's).

Item 159 (change 60): a ruleless text setting may declare `empty: false` (`SettingSpec.empty`, plain data, refused on any
other kind or a text with a rule); `profiles.default` does, so its empty box is not a value the setting holds and R2's
ruleless-text edge generation skips the `""` edge for it only.

Item 74 (`Page.introView`, change 61): a page may name one of its views (`introView`) whose drawn text PageView puts inside
its `frame:<screen>#intro` element in place of the plain `intro` string (a line that follows live data; the view gets the
page's `{ forms, reading }` context); a page gives at most one of `intro` and `introView`, and a missing view throws naming
it. Overseer's lead line uses it.

Item 70 (`RowCopy.unlimited`, change 62): a number setting that may hold null may give its row copy `unlimited: { label }`.
PageView routes such a number row to the screen's number drawer (`rowDrawers.number`, `NUMBER_ROW_DRAWER` from
src/components/form/number-row.tsx; a missing drawer throws naming the prop and the setting). The drawer draws the ∞
button beside the box in one `.form-number` marked `<id>#unlimited` (title "Unlimited", accessible name `label`, pressed
while null); while null the box is disabled and reads "No limit"; pressing picks null through the field binding, pressing
again picks the last valid number typed before it else the default; typing a number picks it and releases ∞.

Item 160 (composite edit variants, change 63): a composite setting's edit part may declare `editVariants` (each with an id
in `EDIT_VARIANT_IDS` ("add" | "remove"), its own label and declared edit); `EditPartDecl.variant` makes its label/edit
the variant's own, `createEditPart`/`CompositeEditButton` take the variant (`data-edit-variant`) and an undeclared one
throws naming the part and declared ids; R1 checks a marked variant button draws that variant's label; R2's "edits" check
proves each variant stages only its own declared keys and effect. Profiles' fallback declares Add/Remove Fallback.

Item 163 (`ModelNoneSeed`, change 64): a model row's switch-form `none` may give `seed` (backend, model?, effort? — 101
templates filled from `RowProps.values`); turning it on stages the filled seed through the field binding before the
picker opens (off still picks null); `fillNoneSeed` throws on a missing placeholder or a non-worker picker; PageView
passes `values` to model/list drawers.

Item 71 (`RowCopy.after`, change 65): a number row's copy may name one of the page's views or bound facts (`after`); PageView
routes such a row to the screen's number drawer (`rowDrawers.number`, `NUMBER_ROW_DRAWER`; missing throws naming the prop
and the setting) and hands the drawer the page's forms, views and facts (`RowDrawerProps.page`). The drawer draws the named
view's text (or the bound fact's, under the fact's mark) inside `<id>#after` beside the box; a name the page draws neither
throws naming it. R1's `afterProblems` checks the after mark carries the named view's or fact's text in every state that
draws the row.

Item 69 (`PageItem.modelThinking`, change 66): a page may draw one picker over a model setting and its choice/text thinking
sibling (`{ modelThinking: { model, thinking, copy? } }`; copy carries the hint and plain-data first-option words), drawn by
the screen's model-thinking drawer (`rowDrawers.modelThinking`, `MODEL_THINKING_DRAWER` from
src/components/form/model-thinking.tsx; missing throws naming the prop). The model select lists usable models that can run
the Overseer grouped by provider ("pi's default" first, an unlisted stored model kept as "<name> (not available)"); the
thinking select offers "Model default" plus the chosen model's levels, is off when the model takes one level or none, and
a model change clears a level the new model doesn't take (writing each through its own field binding). Both halves are
drawn under their settings' marks so R1 checks both. A choice's `pick` also accepts its own declaration's default (even
when it isn't among its choices, as Overseer's null "Model default").

Items 158+168 (change 67): a model row routes by copy.picker to `rowDrawers.modelWorker` (worker) or `rowDrawers.modelPick`
(pick), falling back to `rowDrawers.model`; missing all throws naming rowDrawers.model. The model row is split into
model-row-shell.tsx and the slim model-ref.tsx (ModelRefRow), model-worker.tsx (ModelWorkerRow) and model-pick.tsx
(ModelPickRow) modules; model-row.tsx keeps the combined ModelRow and re-exports. actions.ts is split so createActionPart
lives in action-part.ts (old imports still work).

Item 158 choice-select split (change 68): rowDrawers.select is one prop whose modules are split — the core select-only
CHOICE_SELECT_DRAWER (choice-select.tsx), CHOICE_CARDS_DRAWER (cards; choice-cards.tsx), CHOICE_OPTIONS_FROM_DRAWER
(live optionsFrom; choice-options-from.tsx) and CHOICE_OUTSIDE_DRAWER (outside templates; choice-outside.tsx); a row of
another path asked of the wrong drawer throws naming the drawer to pass.

Item 169 (change 69): the select-form `RowCopy.none` (`form: "select"`; the cards form is gone) takes the same `seed?: ModelNoneSeed` as the switch form (101
templates filled from `RowProps.values`, or a literal seed needing none); picking "A model" stages the filled seed
through the field binding before the picker opens; a seed on another picker row is refused at render naming it.

## §design.forms/rows-follow-field — A row follows the field under it

A kit row or drawer draws over a field binding handed to it as `props.field` (a setting's field, or a part of a
composite). When a screen swaps that binding under a mounted row — another item of a per-item editor, another profile,
a duplicated or new item — the row follows the new binding: its value, draft, typed text, DOM ids, parity marks and
problem are the new field's, and a change through it changes the new field only, leaving the old one untouched. While
the binding is the same object, the drawing is kept, so typing keeps focus and each accessor stays reactive to that
binding's own signals.

## §design.forms/layout — One layout for any form

A form is laid out by one set of rules, so a screen gives only its words and its controls; where they stand, how
wide they are and the room between them come from the design system (`src/design/base.css`), and the design skill's
form page describes them for any form. Every Settings screen follows them. A form elsewhere does where it has been
moved to them; most haven't yet.

- **One bordered list for a run of values,** a thin line between rows. A row has its label at the left, with
  a quiet hint under it, and its control at the right. Every control ends on one line, and lists and text boxes
  start on one line too. A number, a switch or a button is only as wide as itself. A long text or a list of
  items takes the row's whole width, under its label.
- **Headings** step down in size: page, section, sub-heading, row. What belongs to a whole section or group (where
  it is kept, its Reset, its Add button) stands at the end of that heading's line. A sub-heading that only repeats
  its section's title is read aloud, never shown.
- **Things with several controls each** share one set of columns under their names. Too narrow for that, each
  control carries its name and the thing's own name has a line to itself.
- **Lists that make one value together** (backend or provider, model, effort) stand on one line, the model widest,
  each with a small name over it. With less room the first goes on a line above; with still less, each has its own. A model id too long for its
  list shows whole on hover. Profiles keeps two exceptions: This chat's model and effort are a row each, and a role's
  pickers have names for screen readers only (§chat.subagent-profiles/editor-rows).
- **Buttons.** On a line of their own, under a block, they are 44px tall, the main one first. In a row or a
  heading's line they are smaller, and 44px on a phone. Buttons side by side always have room between them.
- **Narrow.** A form goes by its own width, not the window's. Under 480px a control goes under its label; switches
  and numbers stay beside it, and small buttons do while the words keep room. Long names and paths wrap, and nothing
  scrolls sideways.
- **Nothing there yet** is one quiet line where the list would be.
- **A long list people scan** may be dense, with smaller labels and nothing else changed. Settings → Keyboard is one;
  a page of settings never is.
- **"Stored in …"** is the last line of its screen or section: the path with the home folder as `~`, then **Copy Path**
  right after its last word, copying the path as shown. It isn't drawn until the path is known.

## §design.forms/opening-rows — A row that opens

Something that holds more than one value is one row that opens in place: a role in Profiles, a server, a login, a
sender, a calibration result, an Overseer quick action.

- **Folded, it says what it holds now,** or why it holds nothing; a label alone is never enough. Something with a state shows it as
  chips after its name, with its facts in a quiet line under it. A row with nothing inside only reads, with no arrow.
- **The whole line opens it,** and an arrow at its end turns. What it holds follows in the same row, with no line
  between. An Overseer quick action has **Edit** and **Done** in place of the arrow.
- **What must stay in reach stays on the line,** open or folded: a login's Use switch, a server's New Chats switch. A folded server
  has its one next action there too. Every other button is inside, under the row's content.
- **Where each thing in a list can be removed, Remove, Delete and Forget are plain buttons;** red is for the yes of
  their question (§design.forms/questions), so a list never fills with red.
- **To a screen reader** the row is a button that says whether it is open, named by its label and described by its chips, by "Changed" and, folded, by
  its value. While its form saves, a press does nothing and the focus stays.

## §design.forms/status-panels — One panel for a state and what to do about it

A standing fact with something to do about it is one bordered panel, not a row: General's Chats folder, Server and
Updates, Voice's setup, engine and device, Notifications' this device. Search's overall reading is drawn as one too.

- **Its title says the state,** with an icon that repeats it, and a quieter line under it says when or why. Its
  buttons stand at the end of that line; three of them go under the words together. Under it comes what follows from
  the state (progress, a warning, a note), and at the foot the plain facts, such as the version that runs.
- **A state that failed is seen at once:** the panel's border turns the error colour, and the state's line has an
  error banner's tint. Where the title is about something else that still holds, the failure is an error banner
  inside the panel, and only the border turns.
- **A press that was refused** says why under the buttons, which stay where they are.
- **Work that runs in steps** lists them, each with a mark and a word, never colour alone: Waiting, Running, Done, Skipped or Failed.
  An upgrade's short steps are a track across the panel, their words read aloud; on a narrow panel the track is a list again
  and each word shows, so a skipped step doesn't look finished.

## §design.forms/questions — A question takes its button's place

A button that asks first gives way to its question, and comes back when the question is answered or cancelled. The
question says what goes and what stays, then has the button that does it and **Cancel** (or **Keep**). Other buttons on
the line stay.

- **Focus goes with it.** When the pressed button had the focus, the question's first box takes it, or with no
  box Cancel, whatever the action, so pressing Enter twice or holding it never says yes. Cancel and Escape bring the
  button back with the focus, unless you have moved on.
- **The button that does it wears the action's look,** red for something destructive, also where the button that asked was
  plain.
- **Its box.** In a row of a list or in a panel the question has none of its own and takes their width under the words. Beside
  buttons that stay it has a border and a line of its own.

This is the kit's question, on every Settings screen. A question that comes from elsewhere than a button, such as a
key that is already taken (§app.keyboard/recording) or a switch that must ask, stands under its own row.

## §design.forms/toggles — A tick, a round radio, and a switch you can see

- **What is chosen reads from a shape,** never from colour alone, on every screen: a ticked checkbox shows a tick, a
  partly ticked one a dash, and a radio is round with a ring inside. A switch has its knob.
- **A switch, checkbox or radio that takes the focus scrolls wholly into view,** with room around it.
- **Choice cards.** An arrow key picks the next card and the focus stays on the card it picked. The chosen card has an
  accent outline, a tint and a round mark, or, for a theme, a check.
