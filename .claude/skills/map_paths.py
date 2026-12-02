"""The folders (and the QGIS project) of the map skills in this repo, remembered per computer in
map_paths.local.json next to this file (not in git, every computer has its own folders).

  python .claude/skills/map_paths.py                     # all folders that are set, as JSON
  python .claude/skills/map_paths.py get tiles           # one folder; exit code 2 when it isn't set
  python .claude/skills/map_paths.py set tiles "D:/QGIS/Out"

A script that needs a folder that isn't set stops with exit code 2 and says which one. Claude then asks the user
for it (AskUserQuestion), saves it with "set" and runs the script again, so it is only asked once per computer.
"""
import json
import os
import sys

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "map_paths.local.json")

KEYS = {
    "mapSources": "the map PNGs exported from OCAD with their .pgw world files (Backup\\ and RedOnly\\ are in it)",
    "ocad": "the OCAD maps (.ocd)",
    "svg": "the SVG maps made by ocad_to_svg",
    "tiles": "the PNG tile tree <z>\\<x>\\<y>.png made by QGIS (the vector tiles go in its svg\\ folder)",
    "qgisProject": "the QGIS project (.qgz) the PNG tiles are made from (its layer order decides which map is on top)",
}


def load():
    try:
        with open(FILE, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def get(key):
    """The folder, or None when it isn't set."""
    value = load().get(key)
    return value if isinstance(value, str) and value else None


def require(key):
    """The folder, else stop (exit code 2) and tell how to set it."""
    value = get(key)
    if value is None:
        print(f"The folder '{key}' ({KEYS[key]}) is not set on this computer. Ask the user for it, then run:\n"
              f'  python .claude/skills/map_paths.py set {key} "<folder>"', file=sys.stderr)
        sys.exit(2)
    if not os.path.exists(value):
        print(f"The folder '{key}' is {value}, which doesn't exist (any more). Ask the user for the right one, then:\n"
              f'  python .claude/skills/map_paths.py set {key} "<folder>"', file=sys.stderr)
        sys.exit(2)
    return value


def main():
    args = sys.argv[1:]
    if not args:
        print(json.dumps({k: get(k) for k in KEYS}, ensure_ascii=False, indent=1))
        return
    if args[0] == "get" and len(args) == 2 and args[1] in KEYS:
        value = get(args[1])
        if value is None:
            print(f"'{args[1]}' ({KEYS[args[1]]}) is not set", file=sys.stderr)
            sys.exit(2)
        print(value)
        return
    if args[0] == "set" and len(args) == 3 and args[1] in KEYS:
        folder = os.path.abspath(args[2])
        if not os.path.exists(folder):
            sys.exit(f"Doesn't exist: {folder}")
        data = load()
        data[args[1]] = folder
        with open(FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        print(f"{args[1]} = {folder}")
        return
    sys.exit("usage: map_paths.py [get KEY | set KEY FOLDER]   keys: " + ", ".join(KEYS))


if __name__ == "__main__":
    main()
