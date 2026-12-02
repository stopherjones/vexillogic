"""Merge flag entries saved from the builder's author mode into flags.json.

Usage: python3 tools/merge_flags.py
Reads every JSON file in tools/entries/, checks it, and adds or replaces it in flags.json by country.
"""
import json, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent
flags_path = root / "flags.json"
entries_dir = root / "tools" / "entries"

data = json.loads(flags_path.read_text())
by_country = {f["country"]: i for i, f in enumerate(data["flags"])}
added = replaced = 0
problems = []

for path in sorted(entries_dir.glob("*.json")):
    entry = json.loads(path.read_text())
    country = entry.get("country", "").strip()
    if not country:
        problems.append(f"{path.name}: no country name")
        continue
    if "field" not in entry or "format" not in entry:
        problems.append(f"{country}: missing field or format")
        continue
    if country in by_country:
        data["flags"][by_country[country]] = entry
        replaced += 1
    else:
        by_country[country] = len(data["flags"])
        data["flags"].append(entry)
        added += 1

data["flags"].sort(key=lambda f: f["country"])
flags_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
print(f"added {added}, replaced {replaced}, total {len(data['flags'])}")
for p in problems:
    print("problem:", p)
sys.exit(1 if problems else 0)
