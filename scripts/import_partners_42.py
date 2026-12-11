#!/usr/bin/env python3
"""Import des partenaires 42 dans watched_companies (migration 012).

Usage (écrit du SQL sur stdout, rien n'est appliqué tant qu'il n'est pas passé à psql) :
  source .env
  python3 scripts/import_partners_42.py briefs/companies-42.tsv briefs/partenaires-42-curation.tsv \\
    | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB"

Deux fichiers, tous deux ignorés par git (le dépôt est public, la liste vient de l'intra 42 ; ce
script n'en contient aucune ligne) :
  - la liste de l'intra, TSV name / sector / website / likes ;
  - la curation, TSV avec un en-tête et une ligne PAR entreprise de la liste (sinon erreur) :
    name (comme dans la liste), decision, canonical, commune, aliases (séparés par « ; »),
    source_type, source_ref, career_url, note.
    decision : keep (importée), existing (déjà dans la table sous le nom `canonical` : suivie ou
    startup, seul son drapeau partner_42 passe à vrai, et secteur/site web s'ils étaient vides),
    dup (doublon de la ligne `canonical`), out (hors Suisse romande), nonemp (pas un employeur),
    excl (exclue à la demande de l'utilisateur), inactive (disparue ou renommée : importée avec
    active = false, raison dans note).
ON CONFLICT DO NOTHING : relancer l'import ne remplace pas une ligne corrigée en SQL.
"""
from __future__ import annotations

import csv
import sys

from import_watched_companies import clean_url, sql_literal

DECISIONS = {"keep", "existing", "dup", "out", "nonemp", "excl", "inactive"}


def read_tsv(path: str) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        return [{k: (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f, delimiter="\t")]


def partners(list_path: str, curation_path: str) -> tuple[list[dict], dict[str, list[str]]]:
    """(entreprises à importer, noms écartés par décision)."""
    source = read_tsv(list_path)
    cur = {r["name"]: r for r in read_tsv(curation_path)}
    missing = [r["name"] for r in source if r["name"] not in cur]
    assert not missing, f"sans ligne de curation : {missing}"
    unknown = set(cur) - {r["name"] for r in source}
    assert not unknown, f"curation sans entrée dans la liste : {sorted(unknown)}"

    out: dict[str, dict] = {}
    dropped: dict[str, list[str]] = {d: [] for d in DECISIONS}
    for r in source:
        c = cur[r["name"]]
        d = c["decision"]
        assert d in DECISIONS, f"{r['name']} : décision inconnue « {d} »"
        dropped[d].append(r["name"])
        if d not in ("keep", "inactive", "existing"):
            continue
        name = c["canonical"] or r["name"]
        e = out.setdefault(name, {
            "name": name, "sector": None, "website": None, "commune": c["commune"] or None,
            "aliases": [a.strip() for a in c["aliases"].split(";") if a.strip()] if c["aliases"] else [name],
            "source_type": c["source_type"] or "jobcloud", "source_ref": c["source_ref"] or None,
            "career_url": clean_url(c["career_url"]), "coverage_note": c["note"] or None,
            "active": d != "inactive", "existing": d == "existing"})
        e["sector"] = e["sector"] or r["sector"] or None
        e["website"] = e["website"] or clean_url(r["website"])
    for r in source:  # un doublon doit pointer vers une entreprise importée
        c = cur[r["name"]]
        if c["decision"] == "dup":
            assert c["canonical"] in out, f"{r['name']} : doublon de « {c['canonical']} » non importée"
    for e in out.values():
        assert e["source_type"] in ("jobcloud", "nestle") or e["source_ref"], f"{e['name']} : portail sans source_ref"
    return sorted(out.values(), key=lambda e: e["name"].lower()), dropped


COLS = ["name", "aliases", "commune", "career_url", "source_type", "source_ref", "kind", "partner_42",
        "sector", "website", "coverage_note", "active"]


def to_sql(rows: list[dict]) -> str:
    def lit(r, c):
        return {"kind": "'partenaire'", "partner_42": "true", "active": "true" if r["active"] else "false"}.get(c) \
            or sql_literal(r[c])
    values = ",\n  ".join("(" + ", ".join(lit(r, c) for c in COLS) + ")" for r in rows if not r["existing"])
    flags = ",\n  ".join(f"({sql_literal(r['name'])}, {sql_literal(r['sector'])}, {sql_literal(r['website'])})"
                         for r in rows)
    return (f"INSERT INTO watched_companies ({', '.join(COLS)}) VALUES\n  {values}\n"
            "ON CONFLICT (name) DO NOTHING;\n"
            # Déjà présente (suivie, startup) : seulement le drapeau et les champs vides.
            "UPDATE watched_companies w SET partner_42 = true,\n"
            "  sector = coalesce(w.sector, v.sector), website = coalesce(w.website, v.website)\n"
            f"FROM (VALUES\n  {flags}\n) AS v(name, sector, website)\n"
            "WHERE w.name = v.name AND NOT w.partner_42;\n")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    rows, dropped = partners(sys.argv[1], sys.argv[2])
    print(f"-- {len(rows)} importées ; " + ", ".join(f"{d} {len(n)}" for d, n in sorted(dropped.items())),
          file=sys.stderr)
    sys.stdout.write("BEGIN;\n" + to_sql(rows) + "COMMIT;\n")
