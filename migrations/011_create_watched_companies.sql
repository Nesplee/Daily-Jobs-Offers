-- Entreprises suivies : leurs nouvelles offres IT/data/dev ont une section à
-- part en tête du digest quotidien. Le workflow quotidien lit cette table pour
-- 1) interroger les portails carrière publics (source_type/source_ref) et
-- 2) rapprocher le champ company de toutes les offres collectées (aliases).
-- Remplie par scripts/import_watched_companies.py, modifiable ensuite en SQL.
-- Aucune donnée personnelle (angle de candidature, statut, contacts) ici.
CREATE TABLE watched_companies (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR NOT NULL UNIQUE,
    -- Noms tels qu'écrits par les sites ("Elca informatique", "BCV"), comparés
    -- après normalisation (n8n/logic/watched_companies.js : minuscules, sans
    -- accents ni forme juridique) : une offre est rapprochée si son employeur
    -- COMMENCE par l'un d'eux, mots entiers ; un alias de 4 lettres ou moins
    -- ("API", "Liip") doit être le nom entier. Vide = jamais rapprochée.
    aliases      TEXT[] NOT NULL DEFAULT '{}',
    commune      VARCHAR,
    -- 1 Riviera (Vevey–Montreux), 2 Lavaux / Est lausannois, 3 Lausanne & Ouest.
    zone         SMALLINT CHECK (zone BETWEEN 1 AND 3),
    priority     CHAR(1) CHECK (priority IN ('A', 'B', 'C')),
    career_url   VARCHAR,
    -- jobcloud : couverte par jobup.ch/jobs.ch (catégorie IT) et les sources
    -- habituelles ; nestle : flux RSS déjà interrogé par le workflow ; les
    -- autres sont des portails interrogés une fois par jour, source_ref donnant
    -- le compte (lever, workable, ashby, greenhouse), l'URL du site
    -- (teamtailor), l'URL du flux (successfactors) ou de la recherche (phenom).
    source_type  VARCHAR NOT NULL DEFAULT 'jobcloud' CHECK (source_type IN
                   ('jobcloud', 'nestle', 'successfactors', 'lever', 'workable',
                    'teamtailor', 'ashby', 'greenhouse', 'phenom')),
    source_ref   VARCHAR,
    -- 'suivie' : liste de l'utilisateur ; 'startup' réservé à la phase 2
    -- (section « Startups » du digest).
    kind         VARCHAR NOT NULL DEFAULT 'suivie' CHECK (kind IN ('suivie', 'startup')),
    -- Pourquoi la couverture est partielle (site bloqué, pas de portail lisible…).
    coverage_note TEXT,
    active       BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (source_type IN ('jobcloud', 'nestle') OR source_ref IS NOT NULL)
);

GRANT SELECT ON watched_companies TO n8n_app;
