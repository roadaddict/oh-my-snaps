#!/usr/bin/env python3
"""Proves every app CSS var in src/styles/tokens.css (:root and body.light override blocks,
plus desktop/library-ui.js if present) is either in design/tokens.json ($extensions.chromasmith.appVar)
or listed in design/token-conflicts.md. Run: python3 design/verify_tokens.py
"""
import json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def extract_block(text, marker):
    lines = text.split("\n")
    starts = [i for i, l in enumerate(lines, 1) if l.strip().startswith(marker)]
    if not starts:
        raise RuntimeError(f"Could not find block starting with {marker}")
    start = starts[-1]
    end = start
    depth = 0
    for i in range(start - 1, len(lines)):
        depth += lines[i].count("{") - lines[i].count("}")
        if depth == 0 and i >= start - 1:
            end = i + 1
            break
    seg = "\n".join(lines[start - 1 : end])
    return sorted(set(re.findall(r"--[a-zA-Z0-9-]+(?=\s*:)", seg)))


def find_block(path, marker):
    lines = path.read_text(encoding="utf-8").split("\n")
    for i, l in enumerate(lines, 1):
        if marker in l:
            return i
    return None


def declared_vars(path, start, end):
    lines = path.read_text(encoding="utf-8").split("\n")
    seg = "\n".join(lines[start - 1 : end])
    return sorted(set(re.findall(r"--[a-zA-Z0-9-]+(?=\s*:)", seg)))


tokens_css = ROOT / "src/styles/tokens.css"
lib = ROOT / "desktop/library-ui.js"
css_text = tokens_css.read_text(encoding="utf-8")

wanted = set()
wanted |= set(extract_block(css_text, ":root{"))
wanted |= set(extract_block(css_text, "body.light{"))

if lib.exists():
    lib_start = find_block(lib, "const DS_FONTS")
    lib_end_marker = None
    lib_lines = lib.read_text(encoding="utf-8").split("\n")
    for i, l in enumerate(lib_lines, 1):
        if l.strip() == "`;" and i > lib_start:
            lib_end_marker = i
            break
    wanted |= set(declared_vars(lib, lib_start, lib_end_marker))

tokens = json.loads((ROOT / "design/tokens.json").read_text(encoding="utf-8"))

covered = set()


def walk(node):
    if isinstance(node, dict):
        ext = node.get("$extensions", {}).get("chromasmith")
        if ext and "appVar" in ext:
            covered.add(ext["appVar"])
        for v in node.values():
            walk(v)


walk(tokens)

conflicts_text = (ROOT / "design/token-conflicts.md").read_text(encoding="utf-8")
conflict_vars = set(re.findall(r"`(--[a-zA-Z0-9-]+)`", conflicts_text))

missing = sorted(v for v in wanted if v not in covered and v not in conflict_vars)

print(f"declared app vars found: {len(wanted)}")
print(f"covered by tokens.json:  {len(covered & wanted)}")
print(f"listed in conflicts.md:  {len(conflict_vars & wanted)}")
if missing:
    print(f"\nMISSING ({len(missing)}) — not in tokens.json nor token-conflicts.md:")
    for m in missing:
        print(" ", m)
    sys.exit(1)
print("\nOK — every declared app var is a token or a documented conflict.")
