DELETE FROM job_listings
  WHERE is_read = false
    AND is_favorite = false
    AND (last_checked_at < now() - interval '20 days'
         -- Règle des 30 jours (wiki v2 de second_brain, 11.12.2026) : publiée il y a plus
         -- d'un mois. Filter by profile ne la réinsère pas (sinon le digest la redonnerait).
         OR posted_at < current_date - 30);
