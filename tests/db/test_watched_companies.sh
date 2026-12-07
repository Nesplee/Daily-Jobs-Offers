#!/usr/bin/env bash
# Migration 011 + import de la liste Excel, sur un Postgres JETABLE (jamais la
# base de production) : toutes les migrations, import deux fois (le second ne
# doit rien changer), contraintes et droits de n8n_app.
# Usage : ./tests/db/test_watched_companies.sh [chemin du xlsx]
set -euo pipefail
cd "$(dirname "$0")/../.."
XLSX=${1:-archive/entreprises-riviera-2026-12-07.xlsx}
NAME=annonces-test-watched-$$

cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" --network none -e POSTGRES_USER=admin -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=annonces -v "$PWD/migrations:/migrations:ro" postgres:16 > /dev/null
for _ in $(seq 30); do docker exec "$NAME" pg_isready -U admin -d annonces -q 2> /dev/null && break; sleep 1; done
sleep 1
PSQL="docker exec -i $NAME psql -q -v ON_ERROR_STOP=1 -U admin -d annonces"

for f in migrations/*.sql; do $PSQL -f "/migrations/$(basename "$f")" > /dev/null; done
echo "PASS: migrations 001 à $(ls migrations | tail -1 | cut -c1-3) appliquées"

check() { # check <description> <requête> <attendu>
  local got
  got=$($PSQL -tAc "$2")
  if [ "$got" != "$3" ]; then echo "FAIL: $1 (obtenu « $got », attendu « $3 »)"; exit 1; fi
  echo "PASS: $1"
}

if [ -f "$XLSX" ]; then
  python3 scripts/import_watched_companies.py "$XLSX" 2> /dev/null | $PSQL > /dev/null
  n=$($PSQL -tAc "SELECT count(*) FROM watched_companies")
  $PSQL -tAc "UPDATE watched_companies SET coverage_note = 'corrigé à la main' WHERE name = 'Itecor'" > /dev/null
  python3 scripts/import_watched_companies.py "$XLSX" 2> /dev/null | $PSQL > /dev/null
  check "un second import n'ajoute ni ne remplace rien" \
    "SELECT count(*) || '/' || (SELECT coverage_note FROM watched_companies WHERE name = 'Itecor') FROM watched_companies" \
    "$n/corrigé à la main"
  check "doublons entre onglets fusionnés (Nestlé, Itecor)" \
    "SELECT count(*) FROM watched_companies WHERE name ILIKE 'nestl%' OR name ILIKE 'itecor%'" "2"
  check "chaque portail a sa référence" \
    "SELECT count(*) FROM watched_companies WHERE source_type NOT IN ('jobcloud', 'nestle') AND source_ref IS NULL" "0"
else
  echo "SKIP: $XLSX absent (ignoré par git), import non testé"
fi

refused() { # refused <description> <requête>
  if $PSQL -c "$2" > /dev/null 2>&1; then echo "FAIL: $1 accepté"; exit 1; fi
  echo "PASS: $1 refusé"
}
refused "un portail sans source_ref" "INSERT INTO watched_companies (name, source_type) VALUES ('x', 'lever')"
refused "une priorité hors A/B/C" "INSERT INTO watched_companies (name, priority) VALUES ('y', 'D')"
refused "un type inconnu" "INSERT INTO watched_companies (name, kind) VALUES ('z', 'concurrent')"
check "n8n_app peut lire la table" "SELECT has_table_privilege('n8n_app', 'watched_companies', 'SELECT')" "t"
check "n8n_app ne peut pas la modifier" "SELECT has_table_privilege('n8n_app', 'watched_companies', 'UPDATE')" "f"
