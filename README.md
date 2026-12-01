# Flag Database — first prototype

## Run it
- `index.html` is the Flag of the Day game. It loads the target list from `flags.json`; run it from GitHub Pages or a local static web server.
- `editor.html` is the flag database editor. It can be opened directly in a modern browser.
- No build step, framework or account is required.

For local game development, run a static server from the project directory (for example, `python -m http.server`) and open its local URL. Browsers restrict loading `flags.json` from a `file://` page.

## What it does
- The editor starts with an empty browser-local collection and built-in vocabulary.
- Add flags with format, field divisions, charges, cantons and notes.
- Saves changes in the browser's local storage.
- Creates vocabulary concepts from division, charge and canton names when you open Vocabulary or export.
- Lets you add alternative terms to each vocabulary concept.
- Calculates numeric fractions such as `1/5` and `2/3`, and decimals such as `0.2`, without vocabulary entries. Overlay widths can be written as `circle width 1/5`; rotations such as `star rotated 35deg` are clockwise.
- Edit object positions, circle diameters, and polygon points in the flag's ratio units (for example, x=1.5 and y=2 on a 3:2 flag); coordinates are saved proportionally.
- Exports/imports the whole database as one JSON file.
- Presents the same daily flag to all players using the UTC date and a stable ordering of flag IDs in `flags.json`. Changing the published flag list can change future selections.
- Draws the active description in the preview as the player types. Enter or the tick locks the line; committed lines appear below the input and can be reordered.
- Offers light/dark color phrases and clickable color swatches, with shade choices derived from the colors in `flags.json`.
- Layers committed descriptions from the oldest background line to the newest foreground line and shows a live match score.

## Important prototype notes
- Browser storage is local to this browser profile and device. Export backups regularly.
- The first version records vocabulary terms and structured attributes, but does not yet automatically infer that a newly typed phrase is a synonym of an existing concept. That needs a deliberate "match to existing concept / create new concept" workflow in the next iteration.
- Spatial relationships between charges are intentionally omitted.
- The JSON export is the authoritative portable copy of your data.

## Files
- `index.html` — Flag of the Day game
- `editor.html` — flag database editor
- `game.js` — daily selection, line editing, preview composition and game interaction
- `flag-renderer.js` — shared SVG overlay renderer
- `game.css` — game layout and color palette controls
- `flags.json` — published daily challenge flags
- `vocabulary.json` — empty starter vocabulary
- `settings.json` — basic app settings
