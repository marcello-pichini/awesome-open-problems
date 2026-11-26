# Contributing

Corrections matter most. The catalog names living people and their claims, so if an entry is wrong, out of
date or unfair, please say so: open a
[correction issue](https://github.com/thirtysix/awesome-open-problems/issues/new?template=correction.yml)
with the entry id and a source. To suggest a new entry, use the
[suggestion form](https://github.com/thirtysix/awesome-open-problems/issues/new?template=new-entry.yml)
or send a pull request.

## What belongs

- Named open problems and conjectures that a field treats as important.
- Problems resolved recently enough that acceptance is still in progress.
- Inducement prizes and grand challenges: money for reaching a defined goal.

Recognition awards (Fields Medal, Nobel, Breakthrough Prizes) are out of scope. Large single-field lists
(Erdős problems, Formal Conjectures, Wikipedia's lists) are linked from `data/catalogs.yaml`, not copied.

## Editing an entry

1. Edit the YAML file for the field in `data/problems/`. The schema is `schema/problem.schema.json`.
   Every entry needs at least one link you have opened and a `last_verified` date.
2. Change `status` only together with a dated `events` item that has a source URL.
3. Run `python3 scripts/build.py` (needs `pip install -r requirements.txt`). It validates the data and
   regenerates `site/data.json`, `site/catalog.csv`, `site/feed.xml` and the list in `README.md`.
   Commit those files with your change; CI fails if they are out of date.

## Status rules

| Status | Use when |
|---|---|
| `open` | No accepted solution. Partial progress may exist. |
| `claimed` | Someone has published a claim that the field or prize body has not accepted. Needs a dated `claim` or `preprint` event. |
| `under_review` | The claim is being checked by someone other than its authors: journal refereeing, a prize committee, or an independent formal verification, without acceptance by the field so far. A Lean proof supplied by the claimants alone leaves the entry at `claimed`. |
| `partially_resolved` | Major special cases or one direction are settled. |
| `resolved` / `refuted` | Only with a source showing acceptance by the field or the prize body. |
| `prize_closed` | The prize ended, was withdrawn, or was awarded with no open successor. |

The catalog records who claimed what, when, and who has accepted it. It does not judge whether a proof is
correct, and entries should not either. Never invent a URL, an amount, a date or a name; if a fact could
not be confirmed, leave it out and say so in `confidence`.

## Prize amounts

`prize.amount` is the advertised purse. When a prize closed having paid a different sum, put that in
`prize.amount_paid` (0 if nothing was paid) and keep the breakdown in `conditions` or the award event. Leave
`amount_paid` out when the paid total is not known. The site shows both: "$500,000 (paid $400,000)".

## AI involvement

`ai_involvement` says whether an AI system contributed to a claim about the problem. Mark the events that
justify it with `ai_involved: true`, and say in the event note what the system did.

| Value | Use when |
|---|---|
| `primary` | An AI system produced the central result: found the proof, the construction or the record. |
| `assisted` | An AI system did part of the work and the source says so. This includes use as a coding tool, but only when the claimant or the source states it. |
| `none` | Everything else. |

Machine learning used as an instrument (a classifier, a learned potential, automated image segmentation)
does not count: it is method, like a statistics package. The exception is a benchmark, challenge or problem
where AI models are themselves the entrants or the thing being tested, such as structure prediction or
protein design; those are `assisted` or `primary`. A prize whose winner happens to ship a product with AI
in it is `none`.

## Writing

Two to four plain sentences in `summary`, one in `why_it_matters`. Say who did what. No hype.
