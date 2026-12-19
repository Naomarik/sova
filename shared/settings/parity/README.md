# Settings parity inventory

Every item of the parity inventory of today's Settings (read from the code at 989e982 by the planners of the Settings rebuild), with where it maps: a declaration id, a part of one ("<id>#<part>"), or the screen's frame ("frame:<screen>#<part>"). shared/settings/parity.test.ts refuses an unmapped item on a screen that has its declarations, a mapping to nothing, and a declaration no item maps to. Items arrive with scripts/settings-parity-import.mjs; one leaves only by the user's decision, written in dropped.

The inventory is split one file per screen (plus `shell.json` and `ways.json` for the dialog's shell and the ways into Settings): each file names its prefix and holds that screen's `items` and `dropped` decisions. `shared/settings/parity-files.test.helper.ts` gathers them; `scripts/settings-parity-import.mjs` writes them.
