#!/usr/bin/env python3
"""Compare Erdős entries in the catalog with the status file of github.com/teorth/erdosproblems.

Usage: python3 scripts/import_erdos.py PATH/TO/problems.yaml
  (download https://raw.githubusercontent.com/teorth/erdosproblems/main/data/problems.yaml first,
   into a directory of its own)

An entry is matched by "Erdős problem N" in its title or aliases. The script prints both statuses side by
side and marks disagreements; it changes nothing, because a change of status here needs a dated event with
a source, written by a person.
"""
import pathlib
import re
import sys

import yaml

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build import ROOT, validate_entries  # noqa: E402

# upstream state (prefix) -> catalog statuses that agree with it
AGREES = {"open": {"open", "partially_resolved", "claimed", "under_review"},
          "proved": {"resolved"}, "disproved": {"refuted", "resolved"}, "solved": {"resolved", "refuted"},
          "falsifiable": {"open", "partially_resolved"}, "verifiable": {"open", "partially_resolved"},
          "decidable": {"open", "partially_resolved"}, "not provable": {"resolved"},
          "not disprovable": {"open", "partially_resolved"}, "independent": {"resolved"}}

up = {str(p["number"]): p for p in yaml.safe_load(pathlib.Path(sys.argv[1]).read_text())}
entries, errors = validate_entries(sorted((ROOT / "data/problems").glob("*.yaml")))
if errors:
    sys.exit("fix validation errors first")
n = 0
for e in entries:
    text = " ".join([e["title"], *(e.get("aliases") or [])])
    for num in sorted(set(re.findall(r"Erd[őo]s problem #?(\d+)", text)), key=int):
        p = up.get(num)
        if not p:
            print(f"?  {e['id']}: problem {num} not in upstream file")
            continue
        st = p.get("status", {})
        state = st.get("state", "?")
        key = next((k for k in sorted(AGREES, key=len, reverse=True) if state.startswith(k)), None)
        ok = key is not None and e["status"] in AGREES[key]
        n += 1
        print(f"{'ok' if ok else '!!'} {e['id']:45s} #{num:5s} ours={e['status']:18s} upstream={state} "
              f"({st.get('last_update', '?')}) prize={p.get('prize', 'no')} "
              f"forum proof claims={p.get('forum', {}).get('proof_claims', 0)}")
print(f"{n} Erdős problems matched")
