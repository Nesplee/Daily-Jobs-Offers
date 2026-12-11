-- Partenaires 42 : entreprises suisses référencées sur l'intra de l'école 42
-- (liste de l'utilisateur, Suisse romande seulement). Leurs offres ont leur
-- section « Partenaires 42 » dans le digest (kind = 'partenaire'). Une
-- entreprise déjà suivie garde kind = 'suivie' et reçoit seulement partner_42 :
-- elle reste dans « Entreprises suivies », avec un badge « Partenaire 42 ».
-- Remplie par scripts/import_partners_42.py (qui lit la liste, jamais versionnée).
ALTER TABLE watched_companies
    DROP CONSTRAINT watched_companies_kind_check,
    ADD CONSTRAINT watched_companies_kind_check CHECK (kind IN ('suivie', 'startup', 'partenaire')),
    ADD COLUMN sector      VARCHAR,
    ADD COLUMN website     VARCHAR,
    ADD COLUMN partner_42  BOOLEAN NOT NULL DEFAULT false,
    -- Entreprise disparue ou renommée : gardée pour mémoire, jamais interrogée
    -- (active = false) ; la raison est dans coverage_note.
    ADD CONSTRAINT watched_companies_partner_kind CHECK (kind <> 'partenaire' OR partner_42);
