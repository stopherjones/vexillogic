# Flag Database — first prototype

## Run it
Open `index.html` in a modern browser. No server, build step, framework or account is required.

## What it does
- Starts with an empty flag collection and empty vocabulary.
- Add flags with format, field divisions, charges, cantons and notes.
- Saves changes in the browser's local storage.
- Creates vocabulary concepts from division, charge and canton names when you open Vocabulary or export.
- Lets you add alternative terms to each vocabulary concept.
- Calculates numeric fractions such as `1/5` and `2/3`, and decimals such as `0.2`, without vocabulary entries. Overlay widths can be written as `circle width 1/5`; rotations such as `star rotated 35deg` are clockwise.
- Edit object positions, circle diameters, and polygon points in the flag's ratio units (for example, x=1.5 and y=2 on a 3:2 flag); coordinates are saved proportionally.
- Exports/imports the whole database as one JSON file.

## Important prototype notes
- Browser storage is local to this browser profile and device. Export backups regularly.
- The first version records vocabulary terms and structured attributes, but does not yet automatically infer that a newly typed phrase is a synonym of an existing concept. That needs a deliberate "match to existing concept / create new concept" workflow in the next iteration.
- Spatial relationships between charges are intentionally omitted.
- The JSON export is the authoritative portable copy of your data.

## Files
- `index.html` — application
- `flags.json` — empty starter collection
- `vocabulary.json` — empty starter vocabulary
- `settings.json` — basic app settings
