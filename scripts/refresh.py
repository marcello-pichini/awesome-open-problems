#!/usr/bin/env python3
"""List entries due for re-verification and check every link in the catalog.

Usage:
  python3 scripts/refresh.py               # staleness + link check, report to reports/refresh-<date>.md
  python3 scripts/refresh.py --no-links    # staleness only (offline)

Stale rules: last_verified older than 90 days, or 30 days for claimed / under_review entries,
since those change fastest. Links: HEAD (falling back to GET) with a 15 s timeout, 8 at a time.
A 403/429 usually means the site blocks scripts, not that the page is gone; they are listed separately.
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import pathlib
import sys
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build import ROOT, load_catalogs, validate_entries  # noqa: E402

UA = "Mozilla/5.0 (X11; Linux x86_64) big-problems-linkcheck/1.0"
FAST = {"claimed", "under_review"}


def check(url):
    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, method=method, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return url, r.status, ""
        except urllib.error.HTTPError as e:
            if method == "HEAD" and e.code in (403, 405, 400, 404, 429, 501):
                continue
            return url, e.code, e.reason
        except Exception as e:  # noqa: BLE001
            if method == "HEAD":
                continue
            return url, None, type(e).__name__ + ": " + str(e)[:80]
    return url, None, "unreachable"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-links", action="store_true")
    args = ap.parse_args()

    entries, errors = validate_entries(sorted((ROOT / "data/problems").glob("*.yaml")))
    if errors:
        print("Fix validation errors first (python3 scripts/build.py).", file=sys.stderr)
        sys.exit(1)
    cats, _ = load_catalogs()
    today = dt.date.today()

    stale = []
    for e in entries:
        age = (today - dt.date.fromisoformat(e["last_verified"])).days
        limit = 30 if e["status"] in FAST else 90
        if age > limit:
            stale.append((age, e))
    stale.sort(key=lambda x: -x[0])

    out = [f"# Refresh report {today}", "", f"{len(entries)} entries, {len(cats)} catalogs.", "",
           f"## Due for re-verification ({len(stale)})", ""]
    out += [f"- `{e['id']}` ({e['status']}, {e['_file']}): last verified {age} days ago" for age, e in stale] or ["None."]

    if not args.no_links:
        urls = {}
        for e in entries:
            for u in [l["url"] for l in e["links"]] + [ev.get("url") for ev in e.get("events", [])] + [(e.get("prize") or {}).get("url")]:
                if u:
                    urls.setdefault(u, set()).add(e["id"])
        for c in cats:
            urls.setdefault(c["url"], set()).add("catalog:" + c["id"])
        print(f"checking {len(urls)} URLs…", file=sys.stderr)
        with cf.ThreadPoolExecutor(max_workers=8) as ex:
            results = list(ex.map(check, urls))
        dead = [r for r in results if r[1] is None or (r[1] >= 400 and r[1] not in (401, 403, 429))]
        blocked = [r for r in results if r[1] in (401, 403, 429)]
        out += ["", f"## Dead or failing links ({len(dead)} of {len(urls)})", ""]
        out += [f"- {u} → {code or ''} {msg} (used by {', '.join(sorted(urls[u]))})" for u, code, msg in dead] or ["None."]
        out += ["", f"## Blocked to scripts, check by hand ({len(blocked)})", ""]
        out += [f"- {u} → {code} (used by {', '.join(sorted(urls[u]))})" for u, code, _ in blocked] or ["None."]

    rep = ROOT / "reports" / f"refresh-{today}.md"
    rep.parent.mkdir(exist_ok=True)
    rep.write_text("\n".join(out) + "\n")
    print("\n".join(out[:12]))
    print(f"\nfull report: {rep.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
