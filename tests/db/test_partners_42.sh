#!/usr/bin/env bash
# Migration 012 + import des partenaires 42, sur un Postgres JETABLE (jamais la
# base de production), avec des fichiers inventés (la vraie liste n'est pas versionnée).
# Usage : ./tests/db/test_partners_42.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
NAME=annonces-test-partners-$$
LIST=tests/db/fixtures/partners_42_list.tsv
CUR=tests/db/fixtures/partners_42_curation.tsv

cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" --network none -e POSTGRES_USER=admin -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=annonces -v "$PWD/migrations:/migrations:ro" postgres:16 > /dev/null
for _ in $(seq 30); do docker exec "$NAME" pg_isready -U admin -d annonces -q 2> /dev/null && break; sleep 1; done
sleep 1
PSQL="docker exec -i $NAME psql -q -v ON_ERROR_STOP=1 -U admin -d annonces"
for f in migrations/*.sql; do $PSQL -f "/migrations/$(basename "$f")" > /dev/null; done
echo "PASS: migrations appliquées"

check() { # check <description> <requête> <attendu>
  local got
  got=$($PSQL -tAc "$2")
  if [ "$got" != "$3" ]; then echo "FAIL: $1 (obtenu « $got », attendu « $3 »)"; exit 1; fi
  echo "PASS: $1"
}
refused() { # refused <description> <requête>
  if $PSQL -c "$2" > /dev/null 2>&1; then echo "FAIL: $1 accepté"; exit 1; fi
  echo "PASS: $1 refusé"
}

# Une entreprise déjà suivie, avec une correction manuelle.
$PSQL -c "INSERT INTO watched_companies (name, aliases, coverage_note) VALUES ('ELCA', '{ELCA}', 'corrigé à la main')" > /dev/null
python3 scripts/import_partners_42.py "$LIST" "$CUR" 2> /dev/null | $PSQL > /dev/null
python3 scripts/import_partners_42.py "$LIST" "$CUR" 2> /dev/null | $PSQL > /dev/null  # idempotent
check "importées : 2 nouvelles partenaires + 1 inactive + ELCA déjà présente" \
  "SELECT count(*) FROM watched_companies" "4"
check "doublon fusionné, hors-Romandie / non-employeur / exclue absents" \
  "SELECT count(*) FROM watched_companies WHERE name ~* 'acme|zurich|vieille|42|actuel'" "1"
check "nouvelle : kind partenaire, drapeau, secteur, site, commune" \
  "SELECT kind||'/'||partner_42||'/'||sector||'/'||website||'/'||commune FROM watched_companies WHERE name = 'Acme Partenaire'" \
  "partenaire/true/info/https://acme.example/Genève"
check "déjà suivie : reste suivie, drapeau posé, correction manuelle intacte" \
  "SELECT kind||'/'||partner_42||'/'||coverage_note||'/'||website FROM watched_companies WHERE name = 'ELCA'" \
  "suivie/true/corrigé à la main/https://elca.example"
check "inactive : active = false, raison gardée" \
  "SELECT active||'/'||coverage_note FROM watched_companies WHERE name = 'Vieux Nom SA'" "false/renommée en 2024"
check "portail : type, référence et page carrières" \
  "SELECT source_type||'/'||source_ref||'/'||career_url FROM watched_companies WHERE name = 'Portail Sàrl'" \
  "lever/portail-test/https://jobs.lever.co/portail-test"
check "n8n_app lit les nouvelles colonnes" \
  "SELECT has_column_privilege('n8n_app', 'watched_companies', 'partner_42', 'SELECT')" "t"
refused "kind partenaire sans drapeau" "INSERT INTO watched_companies (name, kind) VALUES ('x', 'partenaire')"
refused "un portail sans source_ref" "INSERT INTO watched_companies (name, kind, partner_42, source_type) VALUES ('y', 'partenaire', true, 'lever')"

# La curation doit couvrir toute la liste.
if python3 scripts/import_partners_42.py "$LIST" <(head -3 "$CUR") > /dev/null 2>&1; then
  echo "FAIL: curation incomplète acceptée"; exit 1; fi
echo "PASS: curation incomplète refusée"
echo "OK"
