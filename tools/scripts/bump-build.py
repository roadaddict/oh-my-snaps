#!/usr/bin/env python3
"""Pre-commit: stamp src/engine/build-info.ts BUILD as 2.MMDDx (x = A,B,C... per commit that day)."""
import datetime, re, subprocess

F = "src/engine/build-info.ts"
RE = re.compile(r"export const BUILD = '[^']*';")


def sh(*a, inp=None):
    return subprocess.run(a, input=inp, capture_output=True, check=True).stdout


today = datetime.date.today().strftime("%m%d")
m = None
try:
    head = sh("git", "show", "HEAD:" + F).decode("utf-8", "replace")
    m = re.search(r"export const BUILD = '2\.(\d{4})([A-Z])';", head)
except subprocess.CalledProcessError:
    pass
letter = chr(ord(m.group(2)) + 1) if m and m.group(1) == today and m.group(2) < "Z" else "A"
new = "export const BUILD = '2.%s%s';" % (today, letter)


def patch(b):
    return RE.sub(new, b, count=1)


work = open(F, encoding="utf-8", newline="").read()
open(F, "w", encoding="utf-8", newline="").write(patch(work))
staged = sh("git", "show", ":" + F)
blob = sh("git", "hash-object", "-w", "--stdin", inp=patch(staged.decode("utf-8")).encode("utf-8")).decode().strip()
mode = sh("git", "ls-files", "-s", F).split()[0].decode()
sh("git", "update-index", "--cacheinfo", "%s,%s,%s" % (mode, blob, F))
print("BUILD ->", new)
