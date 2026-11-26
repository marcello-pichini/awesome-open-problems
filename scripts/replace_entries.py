#!/usr/bin/env python3
"""Replace catalog entries by id with revised copies from staged YAML files (a verification pass).

Usage: python3 scripts/replace_entries.py STAGED.yaml [STAGED.yaml ...]

Unlike merge_staging.py, which unions a new entry into an old one, this takes the staged entry whole.
It refuses unknown ids and any change of id, domain or kind, and prints what changed in status.
"""
import pathlib
import sys

import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
files = sorted((ROOT / "data/problems").glob("*.yaml"))
data = {f: yaml.safe_load(f.read_text()) or [] for f in files}
where = {e["id"]: (f, i) for f, rows in data.items() for i, e in enumerate(rows)}

n = 0
for staged in sys.argv[1:]:
    for new in yaml.safe_load(pathlib.Path(staged).read_text()) or []:
        if new["id"] not in where:
            sys.exit(f"{staged}: unknown id {new['id']}")
        f, i = where[new["id"]]
        old = data[f][i]
        for k in ("domain", "kind"):
            if new.get(k) != old.get(k):
                sys.exit(f"{staged}: {new['id']} changes {k} ({old.get(k)} -> {new.get(k)})")
        if new["status"] != old["status"]:
            print(f"status  {new['id']}: {old['status']} -> {new['status']}")
        data[f][i] = new
        n += 1
for f, rows in data.items():
    f.write_text(yaml.safe_dump(rows, sort_keys=False, allow_unicode=True, width=110))
print(f"replaced {n} entries; now run scripts/build.py")
