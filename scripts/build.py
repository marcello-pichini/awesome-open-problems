#!/usr/bin/env python3
"""Validate the catalog YAML and compile it to site/data.json.

Usage:
  python3 scripts/build.py                 # validate data/ and write site/data.json
  python3 scripts/build.py --check FILE..  # validate the given YAML files only, write nothing

A full build also writes site/catalog.csv, site/feed.xml (Atom, newest 50 events) and the generated
section of README.md (between the BEGIN/END GENERATED markers).
"""
import argparse
import collections
import csv
import datetime as dt
import io
import json
import pathlib
import sys

import jsonschema
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = json.loads((ROOT / "schema/problem.schema.json").read_text())
VALIDATOR = jsonschema.Draft202012Validator(SCHEMA)
REPO_URL = "https://github.com/thirtysix/awesome-open-problems"
SITE_URL = "https://thirtysix.github.io/awesome-open-problems/"
DOMAIN = {
    "mathematics": "Mathematics", "computer-science": "Computer science", "physics": "Physics",
    "chemistry-materials": "Chemistry & materials", "biology-medicine": "Biology & medicine",
    "earth-climate-energy": "Earth, climate & energy", "ai-ml": "AI & machine learning",
    "astronomy-space": "Astronomy & space", "humanities-decipherment": "Humanities & decipherment",
    "economics-social": "Economics & social science", "philosophy": "Philosophy",
    "engineering-technology": "Engineering & technology",
}
STATUS = {"open": "Open", "claimed": "Claimed", "under_review": "Under review",
          "partially_resolved": "Partly resolved", "resolved": "Resolved", "prize_closed": "Prize closed",
          "refuted": "Refuted"}
BEGIN, END = "<!-- BEGIN GENERATED: scripts/build.py writes this section -->", "<!-- END GENERATED -->"
CATALOG_KEYS = {"id", "name", "url", "scope", "fields", "size", "machine_readable", "maintainer",
                "kind", "notes", "last_checked"}


def load_yaml(path):
    data = yaml.safe_load(path.read_text()) or []
    if not isinstance(data, list):
        raise ValueError(f"{path}: top level must be a list of entries")
    return data


def as_str(v):
    # YAML parses bare 2026-11-25 as a date; normalise to ISO strings before validation.
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()[:10]
    return v


def normalise(entry):
    entry["last_verified"] = as_str(entry.get("last_verified"))
    for ev in entry.get("events", []) or []:
        ev["date"] = str(as_str(ev.get("date")))
    if entry.get("prize") and "deadline" in entry["prize"]:
        entry["prize"]["deadline"] = as_str(entry["prize"]["deadline"])
    return entry


def validate_entries(files):
    entries, errors = [], []
    for f in files:
        try:
            rows = load_yaml(f)
        except Exception as e:  # noqa: BLE001
            errors.append(str(e))
            continue
        for i, e in enumerate(rows):
            e = normalise(e)
            for err in VALIDATOR.iter_errors(e):
                loc = "/".join(str(p) for p in err.absolute_path)
                errors.append(f"{f.name}[{i}] {e.get('id', '?')}: {loc}: {err.message}")
            if e.get("status") == "claimed" and not any(
                ev.get("kind") in ("claim", "preprint") for ev in e.get("events", [])
            ):
                errors.append(f"{f.name}[{i}] {e.get('id')}: status=claimed needs a dated claim/preprint event")
            e["_file"] = f.name
            entries.append(e)
    seen = collections.Counter(e.get("id") for e in entries)
    errors += [f"duplicate id: {k} ({n}x)" for k, n in seen.items() if n > 1]
    return entries, errors


def load_catalogs():
    path = ROOT / "data/catalogs.yaml"
    if not path.exists():
        return [], []
    cats, errors = load_yaml(path), []
    for c in cats:
        c["last_checked"] = as_str(c.get("last_checked"))
        extra = set(c) - CATALOG_KEYS
        missing = {"id", "name", "url", "scope"} - set(c)
        if extra or missing:
            errors.append(f"catalogs.yaml {c.get('id')}: extra={sorted(extra)} missing={sorted(missing)}")
    return cats, errors


def latest_event(e):
    evs = [ev for ev in e.get("events", []) or [] if ev["kind"] != "posed"]
    return max(evs, key=lambda ev: ev["date"]) if evs else None


def prize_usd(e):
    p = e.get("prize") or {}
    return p.get("usd_approx") if p.get("usd_approx") is not None else (p.get("amount") if p.get("currency") == "USD" else None)


def fmt_usd(v):
    if v >= 1e9:
        return f"${v / 1e9:.1f}B"
    if v >= 1e6:
        return f"${v / 1e6:.0f}M" if v >= 1e7 else f"${v / 1e6:.1f}M"
    return f"${round(v / 1e3)}k" if v >= 1e3 else f"${v:g}"


def write_csv(entries):
    cols = ["id", "title", "domain", "subdomain", "kind", "status", "ai_involvement", "year_posed", "posed_by",
            "prize_amount", "prize_amount_paid", "prize_currency", "prize_usd_approx", "prize_active", "prize_sponsor",
            "prize_deadline", "latest_event_date", "latest_event_kind", "last_verified", "link", "summary"]
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(cols)
    for e in sorted(entries, key=lambda e: (e["domain"], e["id"])):
        p, ev = e.get("prize") or {}, latest_event(e) or {}
        row = {**e, "prize_amount": p.get("amount"), "prize_amount_paid": p.get("amount_paid"), "prize_currency": p.get("currency"),
               "prize_usd_approx": prize_usd(e), "prize_active": p.get("active") if p else None,
               "prize_sponsor": p.get("sponsor"), "prize_deadline": p.get("deadline"),
               "latest_event_date": ev.get("date"), "latest_event_kind": ev.get("kind"),
               "link": e["links"][0]["url"]}
        w.writerow(["" if row.get(c) is None else row[c] for c in cols])
    (ROOT / "site/catalog.csv").write_text(buf.getvalue())


def rfc3339(date):
    return (date + "-01-01"[len(date) - 4:])[:10] + "T00:00:00Z"


def write_feed(entries, n=50):
    from xml.sax.saxutils import escape as x
    evs = [(ev, e) for e in entries for ev in e.get("events", []) or [] if ev["kind"] != "posed"]
    evs.sort(key=lambda t: (t[0]["date"], t[1]["id"], t[0]["kind"]), reverse=True)
    evs = evs[:n]
    out = ['<?xml version="1.0" encoding="utf-8"?>', '<feed xmlns="http://www.w3.org/2005/Atom">',
           "<title>Big Problems: recent claims, records and awards</title>",
           f'<link href="{SITE_URL}"/>', f'<link rel="self" href="{SITE_URL}feed.xml"/>',
           f"<id>{SITE_URL}</id>", f"<updated>{rfc3339(evs[0][0]['date']) if evs else '1970-01-01T00:00:00Z'}</updated>",
           "<author><name>Big Problems catalog</name></author>"]
    for ev, e in evs:
        who = f"{ev['who']}: " if ev.get("who") else ""
        src = f" Source: {ev['url']}" if ev.get("url") else ""
        link = f"{SITE_URL}#activity:{e['id']}"
        out += ["<entry>", f"<title>{x(e['title'])}: {x(ev['kind'])} ({x(STATUS[e['status']])})</title>",
                f'<link href="{x(link)}"/>', f"<id>{x(link)}:{x(ev['date'])}:{x(ev['kind'])}</id>",
                f"<updated>{rfc3339(ev['date'])}</updated>",
                f"<summary>{x(ev['date'])}. {x(who + ev['note'] + src)}</summary>", "</entry>"]
    out.append("</feed>")
    (ROOT / "site/feed.xml").write_text("\n".join(out) + "\n")


def md(s):
    return str(s).replace("|", "\\|").replace("\n", " ")


def write_readme(entries, cats):
    path = ROOT / "README.md"
    text = path.read_text()
    if BEGIN not in text or END not in text:
        return False
    link = lambda e: f"[{md(e['title'])}]({SITE_URL}#problems:{e['id']})"  # noqa: E731
    active = [e for e in entries if (e.get("prize") or {}).get("active")]
    pot = sum(prize_usd(e) or 0 for e in active)
    pending = [e for e in entries if e["status"] in ("claimed", "under_review")]
    pending.sort(key=lambda e: ((latest_event(e) or {}).get("date", ""), e["id"]), reverse=True)
    out = [BEGIN, "",
           f"**{len(entries)} entries** in {len({e['domain'] for e in entries})} fields: "
           f"{sum(e['status'] == 'open' for e in entries)} open, {len(pending)} with a claim not yet accepted, "
           f"{len(active)} active prizes worth about {fmt_usd(pot)}, and {len(cats)} linked catalogs. "
           f"Entries last verified between {min(e['last_verified'] for e in entries)} and "
           f"{max(e['last_verified'] for e in entries)}.", "",
           "## Claims awaiting acceptance", "",
           "A row here means someone has published a claim. It does not mean the claim is correct.", "",
           "| Entry | Field | Status | Latest event | AI | Source |", "|---|---|---|---|---|---|"]
    for e in pending:
        ev = latest_event(e) or {}
        ai = {"assisted": "assisted", "primary": "led"}.get(e.get("ai_involvement"), "")
        src = f"[{md(ev.get('who') or 'source')}]({ev['url']})" if ev.get("url") else md(ev.get("who", ""))
        out.append(f"| {link(e)} | {DOMAIN[e['domain']]} | {STATUS[e['status']]} | {ev.get('date', '')} "
                   f"{ev.get('kind', '')} | {ai} | {src} |")
    out += ["", "## Entries by field", ""]
    by = collections.defaultdict(list)
    for e in entries:
        by[e["domain"]].append(e)
    for d, rows in sorted(by.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        n_open = sum(e["status"] == "open" for e in rows)
        out += [f"<details><summary><b>{DOMAIN[d]}</b> ({len(rows)} entries, {n_open} open)</summary>", ""]
        for e in sorted(rows, key=lambda e: e["title"].lower()):
            usd = prize_usd(e)
            prize = f", prize {fmt_usd(usd)}" if usd and e["prize"].get("active") else ""
            out.append(f"- {link(e)}: {STATUS[e['status']].lower()}{prize}")
        out += ["", "</details>", ""]
    out.append(END)
    head, rest = text.split(BEGIN, 1)
    path.write_text(head + "\n".join(out) + rest.split(END, 1)[1])
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", nargs="+", type=pathlib.Path)
    args = ap.parse_args()

    files = args.check or sorted((ROOT / "data/problems").glob("*.yaml"))
    entries, errors = validate_entries(files)
    cats, cat_errors = ([], []) if args.check else load_catalogs()
    errors += cat_errors

    if not args.check:
        cat_ids = {c["id"] for c in cats}
        for e in entries:
            for c in e.get("in_catalogs", []) or []:
                if c not in cat_ids:
                    errors.append(f"{e['id']}: unknown catalog id '{c}'")

    if errors:
        print(f"{len(errors)} error(s):", file=sys.stderr)
        for line in errors:
            print("  " + line, file=sys.stderr)
        sys.exit(1)

    by = collections.Counter((e["domain"], e["status"]) for e in entries)
    print(f"{len(entries)} entries OK from {len(files)} file(s)")
    for d in sorted({d for d, _ in by}):
        row = {s: n for (dd, s), n in by.items() if dd == d}
        print(f"  {d:26s} {sum(row.values()):4d}  {row}")

    if args.check:
        return
    out = {
        "generated": dt.date.today().isoformat(),
        "repo": REPO_URL,
        "site": SITE_URL,
        "entries": entries,
        "catalogs": cats,
    }
    (ROOT / "site/data.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"wrote site/data.json ({len(entries)} entries, {len(cats)} catalogs)")
    write_csv(entries)
    write_feed(entries)
    print("wrote site/catalog.csv, site/feed.xml" + (", README.md list" if write_readme(entries, cats) else ""))


if __name__ == "__main__":
    main()
