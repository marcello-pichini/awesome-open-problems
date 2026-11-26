# Usage: python3 scripts/merge_staging.py . <staging_dir>   (empty dir = re-merge repo data only)
"""Merge staged agent YAML into data/problems/<domain>.yaml, deduping ids.

For a duplicate id: keep the richer entry (more events + links + summary length) as base,
union its events (by date+kind+who) and links (by url), tags and in_catalogs from the other.
Existing entries in data/problems are part of the pool, so re-running is idempotent.
"""
import sys, pathlib, collections, yaml, datetime as dt

ROOT = pathlib.Path(sys.argv[1]); STAGING = pathlib.Path(sys.argv[2])
OUT = ROOT / "data/problems"

def load(p):
    return yaml.safe_load(p.read_text()) or []

def norm(v):
    return v.isoformat()[:10] if isinstance(v, (dt.date, dt.datetime)) else v

def richness(e):
    return len(e.get("events", []) or []) * 3 + len(e.get("links", [])) * 2 + len(e.get("summary", "")) / 200

def merge(a, b):
    base, other = (a, b) if richness(a) >= richness(b) else (b, a)
    seen = {(str(norm(x["date"])), x["kind"], x.get("who", "")) for x in base.get("events", []) or []}
    for ev in other.get("events", []) or []:
        k = (str(norm(ev["date"])), ev["kind"], ev.get("who", ""))
        if k not in seen:
            base.setdefault("events", []).append(ev); seen.add(k)
    urls = {l["url"] for l in base["links"]}
    base["links"] += [l for l in other.get("links", []) if l["url"] not in urls]
    for key in ("tags", "in_catalogs", "aliases"):
        vals = list(dict.fromkeys((base.get(key) or []) + (other.get(key) or [])))
        if vals: base[key] = vals
    if other.get("prize") and not base.get("prize"):
        base["prize"] = other["prize"]
    if other.get("confidence") and other["confidence"] not in base.get("confidence", ""):
        base["confidence"] = (base.get("confidence", "") + " | " + other["confidence"]).strip(" |")
    return base

# Same item under different ids in different agents' files -> canonical id.
RENAME = {
    "lunarecycle-challenge": "nasa-lunarecycle-challenge",
    "deep-space-food-challenge-mars-to-table": "nasa-mars-to-table-challenge",
    "room-temperature-superconductor-search": "room-temperature-superconductivity",
    "robocup-2050-goal": "robocup-2050-challenge",
    "america-space-prize": "americas-space-prize",
    "brain-preservation-technology-prize": "brain-preservation-prize",
    "longitude-prize-on-als": "longitude-prize-als",
    "kremer-prizes-open": "kremer-prize",
    "longitude-rewards-1714": "longitude-rewards",
    "strongly-polynomial-linear-programming": "smale-ninth-problem",
}
# Not inducement prizes (grant programmes); excluded by the catalog's scope rule.
DROP = {"gates-grand-challenges"}

pool, src = {}, collections.Counter()
files = sorted(OUT.glob("*.yaml")) + sorted(STAGING.glob("*.yaml"))
for f in files:
    for e in load(f):
        if e["id"] in DROP:
            continue
        e["id"] = RENAME.get(e["id"], e["id"])
        src[e["id"]] += 1
        pool[e["id"]] = merge(pool[e["id"]], e) if e["id"] in pool else e

by_dom = collections.defaultdict(list)
for e in pool.values():
    by_dom[e["domain"]].append(e)
for f in OUT.glob("*.yaml"):
    f.unlink()
for d, rows in by_dom.items():
    rows.sort(key=lambda e: e["id"])
    (OUT / f"{d}.yaml").write_text(yaml.safe_dump(rows, sort_keys=False, allow_unicode=True, width=110))
dups = {k: n for k, n in src.items() if n > 1}
print(f"{len(pool)} unique entries from {len(files)} files; merged duplicates: {dups}")
