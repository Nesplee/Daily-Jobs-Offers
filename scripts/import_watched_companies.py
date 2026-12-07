#!/usr/bin/env python3
"""Import initial de watched_companies depuis la liste Excel de l'utilisateur.

Usage (écrit du SQL sur stdout, rien n'est appliqué tant qu'il n'est pas passé à psql) :
  source .env
  python3 scripts/import_watched_companies.py archive/entreprises-riviera-2026-12-07.xlsx \\
    | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB"

Seules les colonnes Priorité/Zone, Entreprise, Commune et Site web sont lues : les
colonnes personnelles (angle, statut, contacts, notes) ne quittent jamais l'Excel.
ON CONFLICT DO NOTHING : relancer l'import ne remplace pas une ligne corrigée en SQL.
Lecture du xlsx en stdlib (zipfile + XML), openpyxl n'étant pas installé.
"""
from __future__ import annotations

import re
from pathlib import Path
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
# Onglets utiles : "Riviera – toutes les refs" et "Région élargie".
RIVIERA_SHEET, REGION_SHEET = "sheet1", "sheet5"
# Entreprises à ne jamais suivre : une expression par ligne dans
# archive/exclusions.txt (ignoré par git). Sans fichier, rien n'est exclu.
_EXCL = Path(__file__).resolve().parent.parent / "archive" / "exclusions.txt"
_PATTERNS = [
    line.strip() for line in (_EXCL.read_text().splitlines() if _EXCL.exists() else [])
    if line.strip() and not line.startswith("#")
]
EXCLUDED = re.compile("|".join(_PATTERNS) or r"(?!)", re.I)

# Nom de l'Excel -> nom canonique (ou liste, pour une ligne qui en regroupe
# deux), pour fusionner les doublons entre onglets et les sites d'un groupe.
SAME_AS = {
    "Nestlé – siège & Zone Europe (NOSW)": "Nestlé",
    "Nestlé – site La Tour-de-Peilz (NESA BGS, Nestlé Health Science)": "Nestlé",
    "Nestlé SA (siège mondial)": "Nestlé",
    "Nestlé Research": "Nestlé",
    "Nespresso – site La Tour-de-Peilz": "Nespresso",
    "Itecor International SA": "Itecor",
    "Itecor (bureau Lausanne)": "Itecor",
    "Anansi Solutions SA": "Anansi Solutions",
    "Climkit SA": "Climkit",
    "Holdigaz / Holdinova (Holdiprestations SA, Alpicapture)": "Holdigaz",
    "Holdigaz SA": "Holdigaz",
    "Gaznat SA": "Gaznat",
    "Merck – site Corsier-sur-Vevey": "Merck",
    "SEG – Swiss Education Group": "Swiss Education Group",
    "Utopix Sàrl": "Utopix",
    "HOTELA (caisse AVS/assurances)": "HOTELA",
    "HOTELA (caisse AVS)": "HOTELA",
    "Collective (DEX/AMM Web3)": "Collective",
    "Hôpital Riviera-Chablais (HRC)": "Hôpital Riviera-Chablais",
    "VMCV SA": "VMCV",
    "Ville de Vevey – Service des systèmes d'information": "Ville de Vevey",
    "Commune de Montreux – centre informatique": "Commune de Montreux",
    "IDMobile SA": "IDMobile",
    "CQFD Informatique Sàrl": "CQFD Informatique",
    "AlpVision SA": "AlpVision",
    "Andritz Hydro SA": "Andritz Hydro",
    "Quicksite SA": "Quicksite",
    "Novalis Software Sàrl": "Novalis Software",
    "Glion / Sommet Education": "Sommet Education (Glion)",
    "Fusengine Sàrl": "Fusengine",
    "ConformIT SA / ICTrust Sàrl": ["ConformIT", "ICTrust"],
    "ConformIT SA": "ConformIT",
    "ICTrust Sàrl": "ICTrust",
    "GILAI – l'informatique des Offices AI": "GILAI",
    "Sepulse Sàrl": "Sepulse",
    "FreDom Sàrl": "FreDom",
    "Spark Affinity Factory Sàrl": "Spark Affinity Factory",
    "Git CAD Sàrl": "Git CAD",
    "immédiatique SA": "immédiatique",
    "Board Computer SA": "Board Computer",
    "Axxun Evalua Sàrl": "Axxun Evalua",
    "NovaUp (agence web)": "NovaUp",
    "Ollea – Mathieu Boillat": "Ollea",
    "SHS SA – Swiss Hôtel Software": "SHS – Swiss Hôtel Software",
    "Unit8 SA": "Unit8",
    "Visium SA": "Visium",
    "Artefact (bureau Romandie)": "Artefact",
    "Smile / Synotis": "Smile (Synotis)",
    "Bechtle Suisse SA": "Bechtle",
    "Banque Cantonale Vaudoise (BCV)": "Banque Cantonale Vaudoise",
    "État de Vaud – DGNSI": "État de Vaud",
    "Ville de Lausanne – SOI": "Ville de Lausanne",
    "Kudelski / Nagra": "Kudelski (Nagra)",
    "Camptocamp SA": "Camptocamp",
    "Apptitude SA": "Apptitude",
    "NIRLAB (908 Devices)": "NIRLAB",
    "Speechify (bureau)": "Speechify",
}

# Nom canonique -> réglages ajoutés à la main (inventaire du 07.12.2026).
# aliases absent = [nom canonique]. Un nom générique ("Collective", "Smile")
# n'a pas d'alias nu : il matcherait n'importe quel employeur homonyme.
CURATED = {
    "Nestlé": {"aliases": ["Nestlé", "Société des Produits Nestlé"], "source_type": "nestle",
               "career_url": "https://jobdetails.nestle.com"},
    "Nespresso": {"aliases": ["Nespresso", "Nestlé Nespresso"]},
    "Holdigaz": {"aliases": ["Holdigaz", "Holdinova", "Holdiprestations", "Alpicapture"]},
    "Merck": {"source_type": "phenom",
              "source_ref": "https://careers.merckgroup.com/global/en/search-results?keywords=Corsier-sur-Vevey"},
    "Swiss Education Group": {"aliases": ["Swiss Education Group", "SEG"]},
    "Collective": {"aliases": [], "coverage_note": "Nom trop générique pour un rapprochement fiable ; pas de portail"},
    "Hôpital Riviera-Chablais": {"aliases": ["Hôpital Riviera-Chablais", "HRC"],
                                 "coverage_note": "Portail propre sans flux lisible : jobup, jobs.ch"},
    "MOB / GoldenPass": {"aliases": ["MOB", "GoldenPass", "Montreux Oberland Bernois",
                                     "Compagnie du chemin de fer Montreux Oberland"]},
    "Ville de Vevey": {"aliases": ["Ville de Vevey", "Commune de Vevey"]},
    "Commune de Montreux": {"aliases": ["Commune de Montreux", "Ville de Montreux"]},
    "Clinique La Prairie": {"coverage_note": "Offres publiées sur LinkedIn surtout"},
    "Alstom": {"source_type": "successfactors",
               "source_ref": "https://jobsearch.alstom.com/services/rss/job/?locale=fr_FR&keywords=(Switzerland)"},
    "Flyability": {"source_type": "workable", "source_ref": "flyability"},
    "IDMobile": {"aliases": ["IDMobile", "ID Mobile"]},
    "Andritz Hydro": {"aliases": ["Andritz"]},
    "Sommet Education (Glion)": {"aliases": ["Sommet Education", "Glion"],
                                 "coverage_note": "Portail Cornerstone sans flux public : jobup, jobs.ch"},
    "ConformIT": {"aliases": ["ConformIT"]},
    "Groupe ANSAM": {"aliases": ["Groupe ANSAM", "ANSAM"]},
    "Klira AI Consulting": {"aliases": ["Klira AI", "Klira"]},
    "Axxun Evalua": {"aliases": ["Axxun"]},
    "Ollea": {"aliases": ["Ollea"]},
    "SHS – Swiss Hôtel Software": {"aliases": ["SHS", "Swiss Hôtel Software", "Swiss Hotel Software"]},
    "Tetra Pak": {"source_type": "successfactors",
                  "source_ref": "https://jobs.tetrapak.com/services/rss/job/?locale=en_US&keywords=(Switzerland)"},
    "Philip Morris International": {"aliases": ["Philip Morris", "PMI"],
                                    "coverage_note": "Portail non lisible sans navigateur : jobup, jobs.ch, LinkedIn"},
    "Nexthink": {"coverage_note": "Portail rendu en JavaScript, compte Workable vide : jobup, jobs.ch, LinkedIn"},
    "Unit8": {"source_type": "workable", "source_ref": "unit8"},
    "Visium": {"source_type": "workable", "source_ref": "visium"},
    "Smile (Synotis)": {"aliases": ["Synotis", "Smile Suisse", "Smile Open Source"],
                        "source_type": "teamtailor", "source_ref": "https://jobs.smile.eu"},
    "API SA": {"aliases": ["API"]},
    "QIM info": {"aliases": ["QIM info", "QIM"]},
    "Vaudoise Assurances": {"aliases": ["Vaudoise Assurances", "Vaudoise Générale", "Vaudoise Vie"]},
    "Banque Cantonale Vaudoise": {"aliases": ["Banque Cantonale Vaudoise", "BCV"]},
    "État de Vaud": {"aliases": ["État de Vaud", "Etat de Vaud", "Canton de Vaud"]},
    "CHUV": {"aliases": ["CHUV", "Centre hospitalier universitaire vaudois"]},
    "Logitech": {"coverage_note": "Portail Workday : HTTP 429 depuis le VPS ; jobup, jobs.ch, LinkedIn"},
    "EPFL": {"aliases": ["EPFL", "École polytechnique fédérale de Lausanne"]},
    "Apptitude": {"source_type": "teamtailor", "source_ref": "https://jobs.apptitude.ch"},
    "ELCA": {"aliases": ["ELCA", "Elca informatique", "ELCA Cloud Services", "ELCA Security"]},
    "Swisscom": {"coverage_note": "Portail Workday (bloqué hors navigateur) : jobup, jobs.ch, LinkedIn"},
    "Exoscale": {"aliases": ["Exoscale", "Akenes"]},
    "Kudelski (Nagra)": {"aliases": ["Kudelski", "Nagra"]},
    "Pix4D": {"source_type": "workable", "source_ref": "pix4d"},
    "SwissBorg": {"source_type": "lever", "source_ref": "swissborg"},
    "Liip": {"source_type": "teamtailor", "source_ref": "https://jobs.liip.ch"},
    "Corintis": {"source_type": "teamtailor", "source_ref": "https://careers.corintis.com"},
    "Adaptyv": {"aliases": ["Adaptyv", "Adaptyv Bio"], "source_type": "ashby", "source_ref": "adaptyv"},
    "Harmattan AI": {"aliases": ["Harmattan AI", "Harmattan"]},
    "Speechify": {"source_type": "greenhouse", "source_ref": "speechify"},
}

# Communes à préciser ("Riviera (Fenil-sur-Corsier)" n'est pas une localité).
COMMUNE = {"Spark Affinity Factory": "Fenil-sur-Corsier", "Collective": "Montreux"}


def read_sheet(path: str, sheet: str) -> list[list[str]]:
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{NS['m']}}}t")))
        root = ET.fromstring(z.read(f"xl/worksheets/{sheet}.xml"))
    rows = []
    for r in root.iter(f"{{{NS['m']}}}row"):
        cells = {}
        for c in r.findall("m:c", NS):
            col = 0
            for ch in re.match(r"[A-Z]+", c.get("r")).group():
                col = col * 26 + ord(ch) - 64
            v, t = c.find("m:v", NS), c.get("t")
            if t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter(f"{{{NS['m']}}}t"))
            elif v is None:
                continue
            else:
                val = shared[int(v.text)] if t == "s" else v.text
            cells[col - 1] = (val or "").strip()
        if cells:
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
    return rows


def clean_commune(raw: str) -> str | None:
    first = re.split(r"[/(]", raw)[0].strip()
    return first or None


def clean_url(raw: str) -> str | None:
    raw = raw.strip()
    if not raw or raw == "—" or " " in raw:  # "Site injoignable le 07.12.2026"
        return None
    return raw if raw.startswith("http") else "https://" + raw


def companies(path: str) -> list[dict]:
    """Une entrée par entreprise canonique ; les colonnes perso ne sont pas lues."""
    out: dict[str, dict] = {}

    def add(excel_name, commune, zone, priority, site):
        if not excel_name or EXCLUDED.search(excel_name):
            return
        names = SAME_AS.get(excel_name, excel_name)
        for name in names if isinstance(names, list) else [names]:
            merge(name, commune, zone, priority, site)

    def merge(name, commune, zone, priority, site):
        e = out.setdefault(name, {"name": name, "commune": None, "zone": zone, "priority": None,
                                  "career_url": None})
        e["commune"] = e["commune"] or COMMUNE.get(name) or clean_commune(commune)
        e["zone"] = min(e["zone"], zone)
        if priority in ("A", "B", "C") and (e["priority"] is None or priority < e["priority"]):
            e["priority"] = priority
        e["career_url"] = e["career_url"] or clean_url(site)

    riviera = read_sheet(path, RIVIERA_SHEET)
    assert riviera[0][1] == "Entreprise" and riviera[0][9].startswith("Site web"), riviera[0]
    for r in riviera[1:]:
        r += [""] * (10 - len(r))
        add(r[1], r[2], 1, r[0], r[9])  # onglet Riviera : zone 1
    region = read_sheet(path, REGION_SHEET)
    assert region[0][0] == "Zone" and region[0][1] == "Entreprise", region[0]
    for r in region[1:]:
        r += [""] * (10 - len(r))
        add(r[1], r[2], int(r[0][:1]), None, r[9])

    for name, e in out.items():
        cur = CURATED.get(name, {})
        e["aliases"] = cur.get("aliases", [name])
        e["source_type"] = cur.get("source_type", "jobcloud")
        e["source_ref"] = cur.get("source_ref")
        e["career_url"] = cur.get("career_url") or e["career_url"]
        e["coverage_note"] = cur.get("coverage_note")
    unknown = set(CURATED) - set(out)
    assert not unknown, f"entrées CURATED absentes de l'Excel : {unknown}"
    return sorted(out.values(), key=lambda e: (e["priority"] or "Z", e["zone"], e["name"]))


def sql_literal(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, list):
        return "ARRAY[" + ", ".join(sql_literal(x) for x in v) + "]::text[]"
    return "'" + str(v).replace("'", "''") + "'"


def to_sql(rows: list[dict]) -> str:
    cols = ["name", "aliases", "commune", "zone", "priority", "career_url", "source_type",
            "source_ref", "coverage_note"]
    values = ",\n  ".join("(" + ", ".join(sql_literal(r[c]) for c in cols) + ")" for r in rows)
    return (f"INSERT INTO watched_companies ({', '.join(cols)}) VALUES\n  {values}\n"
            "ON CONFLICT (name) DO NOTHING;\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    rows = companies(sys.argv[1])
    assert not any(EXCLUDED.search(r["name"]) for r in rows)
    print(f"-- {len(rows)} entreprises", file=sys.stderr)
    sys.stdout.write("BEGIN;\n" + to_sql(rows) + "COMMIT;\n")
