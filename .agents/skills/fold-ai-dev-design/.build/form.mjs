// The Form page's content: how fields, rows and sections sit together. One entry of COMPONENTS (components.mjs).

const LIST = `<div class="form"><!-- once, around every section -->
<section class="form-section" aria-labelledby="runs">
  <div class="form-head">
    <h3 class="form-title" id="runs">Runs</h3>
    <div class="form-head-end"><button class="button button-ghost button-sm">Reset to Defaults</button></div>
  </div>
  <p class="form-lead">Applies to runs you start from now on.</p>
  <div class="form-body">
    <div class="form-list">
      <div class="form-row">
        <div class="form-row-text">
          <label class="form-row-label" for="model">Model</label>
          <span class="form-row-hint" id="model-hint">Used when a run doesn't name one.</span>
        </div>
        <div class="form-row-control">
          <div class="select-wrap">
            <select class="select" id="model" aria-describedby="model-hint"><option>Fast</option><option>Careful</option></select>
            <span class="select-caret" aria-hidden="true">▾</span>
          </div>
        </div>
      </div>
      <div class="form-row form-row-short">
        <div class="form-row-text">
          <label class="form-row-label" for="limit">Runs at once</label>
          <span class="form-row-hint" id="limit-hint">1–20, 5 by default.</span>
        </div>
        <div class="form-row-control">
          <input class="input input-num" id="limit" inputmode="numeric" value="5" aria-describedby="limit-hint">
        </div>
      </div>
      <div class="form-switch">
        <label class="toggle toggle-switch">
          <span class="toggle-title">Retry a failed run once</span>
          <input type="checkbox" role="switch" checked aria-describedby="retry-hint"><span class="toggle-box" aria-hidden="true"></span>
        </label>
        <span class="field-hint" id="retry-hint">Off, a failed run waits for you.</span>
      </div>
    </div>
  </div>
</section>
</div>`;

const OPENS = `<div class="form-list">
  <div class="open-row">
    <div class="form-row open-row-head">
      <div class="form-row-text">
        <button class="form-row-label open-row-toggle" aria-expanded="false" aria-describedby="planning-value">Planning</button>
      </div>
      <div class="form-row-control open-row-control">
        <div class="open-row-value" id="planning-value">Careful · high effort</div>
        <svg class="icon icon-sm open-row-chevron" aria-hidden="true">…</svg>
      </div>
    </div>
  </div>
  <div class="open-row is-open">
    <div class="form-row open-row-head">
      <div class="form-row-text">
        <button class="form-row-label open-row-toggle" aria-expanded="true" aria-controls="review-body">Review</button>
      </div>
      <div class="form-row-control open-row-control">
        <svg class="icon icon-sm open-row-chevron" aria-hidden="true">…</svg>
      </div>
    </div>
    <div class="open-row-body" id="review-body">
      <!-- its rows, then its buttons in .form-actions -->
    </div>
  </div>
</div>`;

const THINGS = `<div class="form-list">
  <div class="open-row">
    <div class="form-row form-row-short open-row-head">
      <div class="form-row-text">
        <span class="cluster">
          <button class="form-row-label open-row-toggle" aria-expanded="false" aria-describedby="mail-state">Mail relay</button>
          <span class="chip chip-error" id="mail-state"><i class="chip-dot"></i>Failing</span>
        </span>
        <span class="form-row-hint">Port 2525 · last answered 09:14</span>
      </div>
      <div class="form-row-control open-row-control">
        <div class="form-row-end">
          <button class="button button-sm" aria-label="Check Mail relay again">Check Again</button>
          <div class="form-switch form-switch-bare">
            <label class="toggle toggle-switch">
              <span class="toggle-title visually-hidden">Run Mail relay</span>
              <input type="checkbox" role="switch" checked><span class="toggle-box" aria-hidden="true"></span>
            </label>
          </div>
        </div>
        <svg class="icon icon-sm open-row-chevron" aria-hidden="true">…</svg>
      </div>
    </div>
  </div>
  <div class="open-row is-open">
    <div class="form-row form-row-short open-row-head">
      <!-- the same parts, with aria-expanded="true" and aria-controls="search-body" -->
    </div>
    <div class="open-row-body" id="search-body">
      <!-- its fields and facts as rows -->
      <div class="form-actions">
        <button class="button">Restart</button>
        <!-- Remove was pressed: the question is here instead of it -->
        <div class="confirm" role="group" aria-label="Remove Search index">
          <p>Remove Search index? Its files stay on this machine.</p>
          <div class="confirm-actions">
            <button class="button button-destructive">Remove Service</button>
            <button class="button button-ghost">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>`;

const COMMAND = `<ol class="form-list">
  <li class="form-row form-row-short">
    <div class="form-row-text"><span class="form-row-label">Reload the proxy</span></div>
    <div class="form-row-control"><button class="button button-sm" aria-label="Copy the command to reload the proxy">Copy</button></div>
    <pre style="grid-column: 1 / -1">sudo systemctl reload caddy</pre>
  </li>
</ol>`;

const FACTS = `<div class="form-list">
  <div class="form-row form-row-fact">
    <div class="form-row-text"><span class="form-row-label">Disk</span></div>
    <div class="form-row-control"><span class="form-row-value">412 GB free of 1 TB</span></div>
    <div class="form-row-end"><span class="chip chip-success"><i class="chip-dot"></i>Healthy</span></div>
  </div>
</div>`;

const PICKS = `<div class="form-row form-row-wide" role="group" aria-labelledby="planner">
  <div class="form-row-text"><span class="form-row-label" id="planner">Planner</span></div>
  <div class="form-row-control">
    <div class="form-picks">
      <div class="field">
        <label class="field-label" for="planner-provider">Provider</label>
        <div class="select-wrap"><select class="select" id="planner-provider"><option>Anthropic</option></select><span class="select-caret" aria-hidden="true">▾</span></div>
      </div>
      <div class="field">
        <label class="field-label" for="planner-model">Model</label>
        <div class="select-wrap"><select class="select" id="planner-model"><option>claude-opus-4-1</option></select><span class="select-caret" aria-hidden="true">▾</span></div>
      </div>
      <div class="field">
        <label class="field-label" for="planner-effort">Effort</label>
        <div class="select-wrap"><select class="select" id="planner-effort"><option>High</option></select><span class="select-caret" aria-hidden="true">▾</span></div>
      </div>
    </div>
  </div>
</div>`;

const STATUS = `<div class="status-panel">
  <div class="status-panel-head">
    <div class="status-panel-main">
      <svg class="icon status-panel-icon status-panel-error" aria-hidden="true">…</svg>
      <div class="status-panel-text" aria-live="polite">
        <p class="status-panel-title">Last backup failed</p>
        <p class="status-panel-meta">Today 09:14 · the disk is full</p>
      </div>
    </div>
    <div class="status-panel-actions">
      <button class="button">Back Up Now</button>
      <button class="button button-ghost">Show Log</button>
    </div>
  </div>
  <div class="status-panel-body">
    <p class="field-hint">Backups start again once 4 GB are free.</p>
  </div>
  <div class="status-panel-foot">Last good one: Dec 20, 1.2 GB</div>
</div>`;

const STEPS = `<!-- in a .status-panel-body; the panel's title says what runs and how far: "Setting up · step 3 of 5" -->
<ol class="form-steps" aria-label="Setup steps">
  <li class="form-step" data-state="done">
    <span class="form-step-mark" aria-hidden="true"><svg class="icon icon-sm">…check…</svg></span>
    <span class="form-step-label">Check the disk</span>
    <span class="form-step-state">Done</span>
  </li>
  <li class="form-step" data-state="running" aria-current="step">
    <span class="form-step-mark" aria-hidden="true"></span>
    <span class="form-step-label">Copy the files</span>
    <span class="form-step-state">Running</span>
    <span class="form-step-detail">43%</span>
  </li>
  <li class="form-step" data-state="pending">
    <span class="form-step-mark" aria-hidden="true"></span>
    <span class="form-step-label">Restart</span>
    <span class="form-step-state">Waiting</span>
  </li>
</ol>`;

const TABLE = `<div class="form-table" style="--form-columns: minmax(0, 1fr) 7.5rem 5rem 11rem">
  <div class="form-table-names" aria-hidden="true">
    <span>Queue</span><span>Runs at once</span><span>Paused</span><span>Model</span>
  </div>
  <div class="form-list">
    <div class="form-table-row" role="group" aria-labelledby="q1">
      <span class="form-row-label" id="q1">Nightly checks</span>
      <div class="field">
        <label class="field-label" for="q1-n">Runs at once</label>
        <input class="input input-num" id="q1-n" inputmode="numeric" value="3">
      </div>
      <div class="field">
        <label class="field-label" for="q1-p">Paused</label>
        <label class="toggle toggle-switch"><input type="checkbox" role="switch" id="q1-p"><span class="toggle-box" aria-hidden="true"></span></label>
      </div>
      <div class="field">
        <label class="field-label" for="q1-m">Model</label>
        <div class="select-wrap"><select class="select" id="q1-m"><option>Fast</option></select><span class="select-caret" aria-hidden="true">▾</span></div>
      </div>
    </div>
    <div class="form-table-row" role="group" aria-labelledby="q2">
      <div class="form-row-text">
        <div class="cluster">
          <span class="form-row-label" id="q2">Release builds</span>
          <span class="chip chip-error"><i class="chip-dot"></i>Stopped</span>
        </div>
      </div>
      <!-- the same three .field cells -->
      <p class="field-error">Its host doesn't answer. Nothing runs until it does.</p>
    </div>
    <!-- one .form-table-row for each item -->
  </div>
</div>`;

const DENSE = `<div class="form-body">
  <div class="search">
    <svg class="icon" aria-hidden="true">…</svg>
    <input class="input" type="search" aria-label="Find a shortcut" placeholder="Find a shortcut">
  </div>
  <section class="form-group" aria-labelledby="nav">
    <h4 class="text-eyebrow" id="nav">Navigation</h4>
    <div class="form-list form-list-dense">
      <div class="form-row form-row-short">
        <div class="form-row-text"><span class="form-row-label">Open search</span></div>
        <div class="form-row-control"><kbd>Ctrl K</kbd></div>
      </div>
      <!-- the other rows -->
    </div>
  </section>
  <!-- one .form-group for each group -->
</div>`;

const PAGE = `<div class="stack">
  <!-- in a dialog or a pane; a page of its own has .text-display-xl -->
  <h1 class="text-display-l">Project options</h1>
  <div class="form">
    <!-- a .banner here when the whole form failed -->
    <section class="form-section">…</section>
    <section class="form-section">…</section>
    <div class="form-actions"><!-- only when the whole form has one Save -->
      <button class="button button-primary">Save Changes</button>
      <button class="button button-ghost">Discard</button>
    </div>
  </div>
</div>`;

const CONFIRM = `<div class="form-actions">
  <button class="button button-destructive">Remove Host</button>
</div>

<!-- pressed: the question takes the button's place -->
<div class="confirm" role="group" aria-label="Remove host">
  <p>Remove build-2? Its 3 runs stop. Their changes stay on that host.</p>
  <div class="confirm-actions">
    <button class="button button-destructive">Remove Host</button>
    <button class="button button-ghost">Cancel</button>
  </div>
</div>`;

const ROW_CONFIRM = `<div class="form-list">
  <div class="form-row form-row-short">
    <div class="form-row-text">
      <span class="form-row-label">Dec 22</span>
      <span class="form-row-hint">4.2 GB, encrypted</span>
    </div>
    <div class="form-row-control"><button class="button button-sm" aria-label="Remove the backup from Dec 22">Remove</button></div>
  </div>
  <!-- pressed: the question takes the button's place, under the row's words -->
  <div class="form-row form-row-short">
    <div class="form-row-text">
      <span class="form-row-label">Dec 21</span>
      <span class="form-row-hint">4.1 GB, encrypted</span>
    </div>
    <div class="form-row-control">
      <div class="confirm" role="group" aria-label="Remove backup">
        <p>Remove the backup from Dec 21? The other backups stay.</p>
        <div class="confirm-actions">
          <button class="button button-destructive">Remove Backup</button>
          <button class="button button-ghost">Cancel</button>
        </div>
      </div>
    </div>
  </div>
</div>`;

const CHOICES = `<fieldset class="form-group">
  <legend class="form-legend">When a run finishes</legend>
  <div class="choices">
    <label class="choice">
      <input type="radio" name="finish" checked aria-labelledby="finish-tell" aria-describedby="finish-tell-why">
      <span class="toggle-box" aria-hidden="true"></span>
      <span class="choice-text">
        <span class="choice-title" id="finish-tell">Tell me</span>
        <span class="cluster choice-tags"><span class="chip">Default</span></span>
        <span class="choice-desc" id="finish-tell-why">One message for each run.</span>
      </span>
    </label>
    <!-- one .choice for each option -->
  </div>
</fieldset>`;

const FILL_IN = `<!-- on a page or in a card; in a dialog, the buttons go in its .modal-foot -->
<form class="form form-stack">
  <div class="field">
    <label class="field-label" for="host">Name</label>
    <input class="input" id="host" aria-describedby="host-hint">
    <span class="field-hint" id="host-hint">Shown beside its runs.</span>
  </div>
  <div class="field">
    <label class="field-label" for="address">Address</label>
    <input class="input input-mono" id="address">
  </div>
  <div class="form-actions">
    <button class="button button-primary">Add Host</button>
    <button class="button button-ghost" type="button">Cancel</button>
  </div>
</form>`;

const WRONG_RIGHT = `Wrong. It compiles, and it renders as "PlanningCareful" with a full-width box for a one-digit number:

\`\`\`html
<h4>Workers</h4>
<div class="worker-row"><button class="button button-ghost button-sm">Planning</button><span>Careful</span></div>
<div class="field"><label class="field-label" for="n">Runs at once</label><input class="input" id="n" value="5"></div>
\`\`\`

- \`.worker-row\` has no CSS, so nothing separates the label from its value.
- A heading has no margin, so without a stack or a \`.form-legend\` it sits against the block above it.
- A ghost button with no chevron doesn't look like something that opens.
- The field has no width of its own, so it takes the panel's.

Right: a \`.form-legend\` over a \`.form-list\`, with "Planning" as a row that opens and "Runs at once" as a \`.form-row-short\`. Both snippets are above.`;

export const FORM = {
  slug: 'form', title: 'Form',
  purpose: `How fields sit together: sections, rows, columns, widths and gaps, for any form on any screen. Each kind of value has one row, and every row shows its value. One field's own parts are in \`input.md\`, \`select.md\` and \`toggle.md\`.`,
  sections: [
    { id: 'anatomy', name: 'Anatomy', html: `\n${LIST}` },
    { id: 'choices', name: 'Choice cards', html: `\n<div class="form">\n${CHOICES}\n</div>` },
    { id: 'fill-in', name: 'Fill in and submit', html: `\n<div style="max-width:480px">\n${FILL_IN}\n</div>` },
  ],
  classes: [
    ['.form', 'Wraps the whole form, once', 'Declares the `form` container every row measures; at most 60rem wide. Its width comes from the box around it, never from its contents'],
    ['.form-section', 'One titled part', 'Hairline above, `--space-4` above and below'],
    ['.form-head / .form-title / .form-head-end', 'The heading\'s line', 'Title left; its place, Reset or Add at the right edge'],
    ['.form-lead', 'One sentence under the title', 'Caption size, at most `--measure`'],
    ['.form-body / .form-stack', 'Blocks, one under another', '`--space-4` between; `.form-body` is a section\'s own, `.form-stack` any other'],
    ['.form-group / .form-legend / .form-group-end', 'A sub-heading over a block, and its Reset', '`--space-5` above, `--space-2` below'],
    ['.form-list', 'The bordered box of rows', 'Draws the hairlines between its children'],
    ['.form-list-dense', 'A long list people scan', 'Row labels 12.5 semibold; see Dense lists'],
    ['.form-row', 'Words left, control right', 'Control column: 20rem, at most 56%'],
    ['.form-row-short', 'Control as wide as itself', 'Number, small button, chip'],
    ['.form-row-wide', 'Control under the words, full width', 'Long text, lists'],
    ['.form-row-fact', 'Label, value, then chip or button', 'A list of its own: its columns are not the other rows\''],
    ['.form-table / .form-table-names / .form-table-row', 'Items that each hold several controls', 'Columns from `--form-columns`, set on `.form-table`'],
    ['.form-picks', 'Two or three selects on one line', 'In a `.form-row-wide`\'s control, or straight in a `<fieldset>`. 11rem, the rest, 9rem'],
    ['.form-picks-no-first / .form-picks-no-last', 'Added to `.form-picks` when one of the outer two is missing', 'The middle select takes its column too'],
    ['.form-row-text / -label / -hint', 'The row\'s left side', 'Label 14.5 medium, hint 12.5 muted'],
    ['.form-row-control / -value / -end', 'The row\'s right side', '`-value` for plain text, `-end` for what follows it'],
    ['.open-row / .open-row-head / .open-row-toggle / .open-row-control', 'A row that opens', '`.is-open` while open. The toggle is the label\'s button; its target is the whole row'],
    ['.open-row-value / .open-row-action / .open-row-chevron / .open-row-body', 'Its value while closed, its one button, its chevron, its contents', 'The contents grow inside the same row. `.open-row-action` holds only an Edit button that opens the row; any other control in reach goes in a `.form-row-end` before the chevron'],
    ['.form-switch', 'A switch\'s row', 'The whole row is the target'],
    ['.form-switch-bare', 'Added to `.form-switch`: the switch alone', 'For one named by its row or its column. Its words are `visually-hidden`, and it keeps a 44px press area'],
    ['.form-checks', 'Checkboxes side by side', 'Wraps; `--space-5` between them, `--space-2` from a box to its label'],
    ['.form-number / .input-num', 'A number\'s line and its box', 'Box 7.5rem'],
    ['.form-actions', 'Buttons under a block', 'Left edge, `--space-2` apart, wraps'],
    ['.form-empty', 'One muted line where a list would be', 'No box'],
    ['.choices / .choice / .choice-text / .choice-title / .choice-tags / .choice-desc', 'Choice cards', '`--space-2` apart'],
    ['.status-panel / .status-panel-head / -main / -text / -title / -meta', 'A state and what to do about it', 'A block of its own, never inside a `.form-list`'],
    ['.status-panel-icon / -accent / -success / -warn / -error', 'The state\'s icon and its color', 'Both classes on the 20px icon; without a color it is quiet'],
    ['.status-panel-actions / -body / -foot', 'Its buttons, what follows from the state, plain facts', 'Leave out the body or the foot when it has nothing to hold'],
    ['.choice-group / .choice-group-title', 'Cards under a name, inside `.choices`', 'The title is a sub-heading: 16, `--space-5` above'],
    ['.form-steps / .form-step / .form-step-mark / -label / -state / -detail', 'Named steps with progress', '`data-state` on each `.form-step`: `pending`, `running`, `done`, `skipped` or `failed`'],
    ['.form-steps-across', 'Added to `.form-steps`: the steps as a track', 'At most five one-word steps with no details; a list again under 480px'],
    ['.confirm / .confirm-actions / .confirm-options', 'A question in place', 'Bordered, `--space-3` inside'],
  ],
  tokens: [
    ['--space-1', '4: heading to lead; above and below a row\'s content.'],
    ['--space-2', '8: sub-heading to its list, label to control to hint in a stacked field, between buttons, between choice cards.'],
    ['--space-3', '12: heading (or its lead) to the first block; a row\'s and a confirm\'s sides.'],
    ['--space-4', '16: between blocks and between stacked fields; above and below a section\'s hairline; between a row\'s two columns.'],
    ['--space-5', '24: above a block that has its own sub-heading.'],
    ['--tap-min', '44px: the least height of a row.'],
    ['--fs-heading-m / --fs-heading-s / --fs-body / --fs-caption', '20 section title, 16 sub-heading, 14.5 row label, 12.5 hint.'],
    ['--measure', '72ch: the longest line of explanation. The app lets it grow to 110ch in a wide window.'],
  ],
  snippets: [
    ['A page', PAGE],
    ['A section with a list', LIST],
    ['A row that opens', OPENS],
    ['Things that open', THINGS],
    ['A command to run by hand', COMMAND],
    ['A list of facts', FACTS],
    ['A state and what to do about it', STATUS],
    ['Steps with progress', STEPS],
    ['Selects that make one value', PICKS],
    ['Items with several controls', TABLE],
    ['A dense list', DENSE],
    ['Choice cards', CHOICES],
    ['A question before something goes', CONFIRM],
    ['The same question for one row of a list', ROW_CONFIRM],
    ['Fill in and submit', FILL_IN],
  ],
  subsections: [
    ['Rows or stacked fields', `| The form | Use |
|---|---|
| Values people come back to, read and change one at a time: settings, limits, a project's options | Rows in a \`.form-list\` |
| Filled in once and submitted, in a dialog or a narrow box (480px or less) | \`.field\`s in a \`.form-stack\`, label above |
| Filled in once on a wide page | Rows, then \`.form-actions\` |

Never mix the two in one block. A stacked field's hint goes under its control; a row's hint goes under its label.`],
    ['Which row', `| The value | Row | Control |
|---|---|---|
| One of a list, or short text | \`.form-row\` | Fills the control column |
| A number | \`.form-row.form-row-short\` | \`.input-num\`; the unit and range go in the hint |
| On or off | \`.form-switch\` | A switch at the right edge |
| Long text, a list of items | \`.form-row.form-row-wide\` | Full width, on its own line |
| A fact nobody edits here | \`.form-row\` with \`.form-row-value\` | Plain text; paths and IDs in mono |
| Several facts with states | \`.form-row.form-row-fact\` | Value in \`.form-row-control\`, then a chip or small button in \`.form-row-end\` beside it. Its columns differ from other rows', so give the facts a list of their own. Inside a row that opens, use a plain \`.form-row\` instead, with the value and its chip together in \`.form-row-control\` |
| A thing with a state and actions: a host, a login, a device | \`.form-row.form-row-short\` | Left: its name, then its chips, with one quiet line under them. Right: one or two small buttons. More than that, or something to edit: a row that opens |
| One standing state with something to do about it: an update, a server, a backup | \`.status-panel\` | Not in a list; a block of its own. One fact with one button is a \`.form-row-short\` instead |
| Which of several things is the default | \`.form-row\` with a select, in a list of its own above theirs | The select names it, or says "Off" when there is none. The default thing also has a Default chip after its name |
| Several values edited together | A row that opens | Closed, it shows the values in words |
| One of 2 to 5, each needing a sentence | \`.choices\` of \`.choice\` | Not in a list; a block of its own |
| Two or three selects that make one value: provider, model, effort | \`.form-row.form-row-wide\` with \`.form-picks\` | Side by side, a small label over each |
| One of a few in plain words | \`.form-row\` with a select | Never full-width cards |
| Several of a few | \`.form-row\` with \`.form-checks\` | Box and label, side by side. More than 3, or longer than a word each: \`.form-row-wide\` |`],
    ['Choice cards', `- **Explain every option or none.** Explained, the cards stack at full width. With no explanations they stand side by side, at least 12rem each, and wrap.
- The whole card is the target. The chosen one has the accent outline, the tint and the dot; hover changes the outline only.
- A state chip goes in a \`.choice-tags\` after \`.choice-title\`, both inside \`.choice-text\`. A line about all the options goes under them.
- Cards that fall into named groups stand in one \`.choices\`, each group in a \`.choice-group\` (\`role="group"\`) that starts with its \`.choice-group-title\`. It stays one choice: the radios share a \`name\`.
- What a choice opens follows directly under the cards.
- Two or three plain words fit a select as well. Use cards when seeing every option at once helps someone choose.`],
    ['Status panels', `- **Use one when a state has something to do about it and something follows from it**: progress, a warning, a log. A state with neither is a row.
- **Something that failed is seen at once**: with \`.status-panel-error\` on the icon, the panel's border takes the error color and the state's line an error banner's tint. The title says what failed, and trying again is the panel's main button. When the title is about something else that still holds, such as which version runs, the failure is a \`.banner-error\` in the body instead, with its Try Again in the \`.banner-action\`, and the border follows. Never both: two tints say two things failed. Use \`.status-panel-warn\` for what still works but needs someone, never for something that failed.
- The title says the state in words, and the icon repeats it. The line under it says when, or why.
- One or two buttons stand at the end of the state's line, the main one first. Three go under the words together.
- Work that ran and failed is a new state: the title says so ("Installing 3.3.0 failed") and the icon changes. A press that was refused, so nothing ran, is a \`.field-error\` last in \`.status-panel-actions\`, under the buttons, which stay where they are.
- A question takes the buttons' place there. It has no border of its own: the panel is its box.
- On a phone one button stays at the end of the state's line while the words have room beside it. Two or three go under the words and share the line's width; of three, the main one has the first line to itself.
- **Work that runs through named steps** shows them in the body as \`.form-steps\`. The mark and the word both say each step's state. Done and skipped have a check, failed an alert icon, and the ring of the other two comes from the CSS. In \`.form-steps-across\` the word is \`visually-hidden\` in place of \`.form-step-state\`; under 480px, where the track is a list, it shows again. After a failure the title says which step stopped, and trying again is the main button.
- A state that changes while you watch is \`aria-live="polite"\` on \`.status-panel-text\`.`],
    ['Columns and widths', `**Every control in a list ends on one line, and the wide ones start on one line too.** The control column is \`min(20rem, 56%)\`, set once by \`.form\`. Don't give one row its own columns.

**A control is as wide as what goes in it.** A select or short text: the control column. A number: 7.5rem. A switch, chip or button: itself. Only long text, paths and item lists take the full row.

**Two or three selects that make one value**, such as provider, model and effort, always stand on one line under the row's label, never as a row each: \`.form-picks\` in a \`.form-row-wide\`, each in a \`.field\` with its label. The outer two are 11rem and 9rem, as wide as their longest words, and the middle one, the value people come to read, has the rest. They ask the width of the box around them, not the form's: under 42rem the first takes a line of its own above the second, and under 30rem each has its own. With only two, add \`.form-picks-no-first\` (model and effort) or \`.form-picks-no-last\` (provider and model): the model takes the missing column, so every line in the list starts and ends where one with three does. A model on its own is a plain \`.form-row\`.

**Items that each hold several controls** share one set of columns down the whole list, with the column names above it. Use \`.form-table\`: set \`--form-columns\` on it, put the names in \`.form-table-names\` above the \`.form-list\`, and give each control its own \`<label>\`. The labels show only when the form is under 40rem; then the names go, and the item's name takes a line of its own over as many columns of controls as fit, two on a phone. An item's name is never broken to save a line.

- The row's first cell is its name: a \`.form-row-label\`, a \`.field\` when the name can be edited, or a \`.form-row-text\` when it has chips. When the name can be edited, the row's own name is its place in the list: \`aria-label="Queue 1"\`.
- A problem with the whole item is a \`.field-error\` last in the row, across it. One with a single control goes in that control's \`.field\`, under the control.
- A table that can be narrower than its page, beside a panel for example, has a \`.form\` of its own around it, so it measures itself.
- A long list whose only controls are switches keeps its names at every width: a label on every switch would say the same words on every row. That one sets its own columns instead.`],
    ['Headings and gaps', `Each heading is nearer to what it names than to what is above it. These are the only gaps:

| Between | Gap |
|---|---|
| Section title and its lead | 4 |
| Title or lead, and the first block | 12 |
| Two blocks | 16 |
| A block, and the sub-heading after it | 24 |
| A sub-heading (or its hint) and its list | 8 |
| The last block and the next section's title | 16, a hairline, 16 |
| The page's title or its intro, and the first section's hairline | 16, from a \`.stack\` around the title and the form |
| The last section, and the whole form's Save | 24 |
| Two rows of a list | A hairline only |

The class sets a heading's size and the element its level: pick \`h2\`, \`h3\` or \`h4\` by the page's outline. Four sizes, in order: page title, \`.form-title\`, \`.form-legend\`, row label. Don't skip one, and don't use a bare \`h4\` as a sub-heading. The short names over groups of one long list people scan are \`.text-eyebrow\`, not sub-headings (Dense lists). A sub-heading that only repeats the section's title is \`visually-hidden\`. A page with one section has no section title: leave out the \`.form-head\`, and name the section after the page's title with \`aria-labelledby\`. Its Add button then goes under the list, in \`.form-actions\`.

Sections go straight into \`.form\`, one after another, with no \`.form-stack\` around them: each brings its own room. Every other gap comes from the parent's \`gap\`. Don't add margins to a row, a hint or a paragraph inside a form.`],
    ['Dense lists', `\`.form-list-dense\` on the list makes its row labels 12.5 semibold. Nothing else changes: the same rows, lines, gaps and 44px targets. Use it only when all three are true:

- The list is long, about 20 rows or more, and people scan it for one entry.
- Every row is the same kind, with one short control at the right edge.
- It has a filter above it, or its rows come in named groups.

The filter is a \`.search\` box as wide as the lists, in a block of its own above them. Each group is a \`.form-group\` with a list of its own under a short \`.text-eyebrow\` name, which stands 4 above it.

A list of keyboard shortcuts is one. A page of settings is not, however long it is: people read those row by row.`],
    ['Rows that open', `- **Closed, the row shows its current value in words**, or "Not set". A label alone is a bug.
- The whole row is the target, with a chevron at its right end that turns when it opens. A row with its own Edit button may use that in place of the chevron; it reads Done while open.
- What opens sits inside the same row, with no line between them.
- **A thing that opens** (a host, a login, a server) has no value to show, so its chips follow its name instead: add \`.form-row-short\` to its head, and put the name and chips in a \`.cluster\`. Closed and open show the same chips. When it is failing, its quiet line can be the reason, as a \`.field-error\`. Inside come its fields and facts as rows, then its buttons in a \`.form-actions\`, 44px each, with the one that removes it last.
- **Where every item of a list can be removed, Remove, Delete and Forget are plain outlined buttons**, in the closed row and in the open one. Only the button that says yes to the question is \`.button-destructive\`: a red button on every row competes with everything else on the page.
- The button carries \`aria-expanded\` and \`aria-controls\`, and names the value with \`aria-describedby\`.`],
    ['Buttons, saving and questions', `- Buttons for a block go under it, at the left edge, in \`.form-actions\`. The main one is first.
- **Button size follows where the button is.** On a line of its own (\`.form-actions\`, \`.confirm-actions\`): the full 44px button. Inside a row's control or a heading's line: \`.button-sm\`, 36px, which is 44 on a phone. Buttons on one line share one size.
- A button for one row goes in that row's control. One for the whole section (Add, Reset) goes in \`.form-head-end\`.
- **A form either saves each change as it's made or has a Save button**, and a switch follows the form it's in. Under a Save button, a switch is a pending change like any other row. Don't mix the two in one block.
- **In a dialog, the buttons go in its \`.modal-foot\`**, not in \`.form-actions\`: the main one first, then a \`.modal-spacer\`, then Cancel at the far end.
- One Save for a form of several sections goes in a \`.form-actions\` straight in \`.form\`, after the last section, never inside it.
- A block with its own Save keeps it directly under that block, with Cancel or Discard beside it.
- Something that can't be undone asks in place with \`.confirm\`, which takes the button's place: what goes, what stays, then a button that repeats the action's name, then Cancel. Focus returns to the opener on Cancel and Esc. For one row of a list it goes in that row's control, where the row is its box: it draws no border of its own, and takes the row's width under the words. In a row that opens, only the pressed button makes way: the others stay, and the question goes last in the same \`.form-actions\`, on its own line, with its border, which shows what its Cancel belongs to.
- A button that's off says why in visible words under its row.`],
    ['Empty, loading and error', `| State | What to show |
|---|---|
| Nothing in a list yet | \`.form-empty\`: one line in place of the list |
| Still reading, and the rows are known: settings, options | The rows stand in place, so nothing moves when the values arrive. Every control is disabled and empty: a select or box with nothing in it, a switch with \`indeterminate\` set, a fact with no value. One \`.field-hint\` with \`role="status"\` beside the first section's title, or on a page with one section beside the page's title, says it is reading, once for the page. \`aria-busy="true"\` on each row |
| Still reading, and the rows aren't known: a list of things | \`.form-empty\` where the list will be, with a line that says so, and \`aria-busy="true"\` on the block. No controls in the list; a button in its heading's line stays, disabled, and the reading line is reason enough |
| A value is wrong | \`.field-error\` under the row's hint, and \`aria-invalid="true"\` on the control |
| A row's save failed | \`.field-error\` in that row, and the control shows the value that is really saved |
| A search finds nothing | \`.form-empty\` in place of the lists, naming what was typed: "No commands match “teleport”." |
| The whole form couldn't be read | A \`.banner\` inside \`.form\`, with Try Again in its \`.banner-action\`. Leave out the sections whose values are missing |
| The whole form couldn't be saved | A \`.banner\` above the first section, or at the form's end when a save bar that is always in view already names the failure |`],
    ['Narrow', `A form asks its own width, never the window's: \`@container form (width < 480px)\`. Below that, a \`.form-row\` puts its control under its words at full width. Switches and numbers stay on the label's line. A hint that fits stays under its label, beside the control; a longer one takes the row's width under both. Buttons stay beside the words while those keep 11rem to wrap in, so the rows of one list look alike; with less room, or for a word too long to fit there, the words take the row's width, and the buttons go to the next line, at the end. Anything after them in the row, such as a command or a meter, has the whole width under both; on a wide form it needs \`grid-column: 1 / -1\` for that. In a row that opens, the words wrap beside a switch, and a button always has the next line. Long names and paths wrap, and nothing scrolls sideways.

Without a \`.form\` around it, a row never stacks, and nothing reports it.`],
    ['Wrong and right', WRONG_RIGHT],
  ],
  dos: [
    ['Show the current value in every row, or "Not set"', 'a label with nothing beside it can\'t be checked at a glance'],
    ['Put rows of one kind in one `.form-list`', 'the list draws the lines and keeps the columns'],
    ['Name each control with a real `<label>`, and its hint with `aria-describedby`', 'position on screen says nothing to a screen reader'],
    ['Open the form at 1440 and 390 with real values before calling it done', 'a class with no CSS and a gap that is wrong both build cleanly'],
  ],
  donts: [
    ['Show a value before it is read', 'an off switch reads as "off", not as "still loading", and a select on its first option reads as chosen'],
    ['Put a box inside a box', 'a list already has its border; a second one says there are two groups. Only a question beside buttons that stay keeps its own'],
    ['Draw your own divider between rows', 'the list draws it, and two of them stack into a thick line'],
    ['Stretch a short control across the panel', 'the width says how much is expected'],
    ['Fix a gap on one screen', 'a gap that is wrong here is wrong on every form; fix the rule'],
  ],
};
