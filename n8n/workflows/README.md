# Workflows n8n — source de déploiement

`daily_jobs_offers.json`, `weekly_recap.json` et `enrich_descriptions.json` sont exportés depuis l'instance n8n du VPS (`n8n export:workflow`) et versionnés ici comme **source de vérité déployable**, pas comme simple trace. Après un `git pull` sur le VPS, `scripts/deploy_workflows.sh` les réimporte dans n8n via sa CLI (`n8n import:workflow`), qui met à jour chaque workflow existant en place (matché par son `id` JSON top-level) plutôt que d'en créer un doublon, puis réactive et redémarre n8n (l'import désactive toujours ce qu'il importe).

**Ce que ces fichiers contiennent (et ne contiennent pas) :**

- Aucune clé API en clair, et aucune adresse email personnelle en dur. `Adzuna Search`, `Jooble Search`, `Traduction Deepl` lisent leurs secrets via des expressions `{{ $env.VAR }}`, résolues depuis les variables d'environnement du conteneur n8n (déclarées dans `docker-compose.yml`, valeurs dans `.env`, jamais commité). Les deux nodes `Send Email` (digest quotidien et récap hebdomadaire) lisent de la même façon `fromEmail`/`toEmail` via `{{ $env.DIGEST_EMAIL }}`. Rien à resaisir dans n8n après import — seul `.env` doit être à jour sur la machine cible.
- Les `id` de credentials n8n (`Postgres`/`SMTP`) référencés dans les nodes (`Postgres`, `Absorption`, `Nettoyage`, `SELECT offers`, `Send Email`, `Mark as notified`) correspondent aux credentials **déjà créées sur l'instance n8n du VPS** — ce n'est pas portable tel quel vers une instance n8n vierge : il faudrait y recréer des credentials avec ces mêmes `id`, ou réassigner les nodes manuellement après import.
- La table `search_profiles` doit être peuplée manuellement après les migrations (le schéma est créé par les migrations, pas les données) — sinon le workflow ne fait rien silencieusement.

## Enrich Descriptions (`enrich_descriptions.json`)

Les recherches de toutes les sources ne renvoient qu'un extrait de description (ou rien pour
LinkedIn, CERN et swissdevjobs). Ce workflow, lancé à 8h30 les jours ouvrés après la collecte, lit la page de
détail de chaque annonce et range le texte complet, dans sa langue d'origine (pas de DeepL),
dans `raw_extra.description_full`. C'est la clé que `second_brain` lit en priorité.

- Extraction par source dans [`n8n/logic/extract_description.js`](../logic/extract_description.js) :
  point d'accès invité LinkedIn, API de détail Job-Room, API SmartRecruiters (CERN), JSON-LD
  `JobPosting` (jobs.ch, jobup.ch, SRG SSR, Phenom/Merck), microdonnées `jobdescription` (Nestlé), objet `window.__detailedJob` embarqué dans la
  page (swissdevjobs). Une requête toutes les 5 s (LinkedIn répond 429 en dessous).
- Jooble et Adzuna répondent 403 hors navigateur : leurs annonces reprennent la description d'un
  doublon d'une autre source (mêmes règles que le digest), voir
  [`n8n/sql/borrow_duplicate_descriptions.sql`](../sql/borrow_duplicate_descriptions.sql). Indeed
  donne déjà le texte complet.
- Trois essais au plus par annonce ; la raison du dernier échec reste dans
  `raw_extra.description_fetch_error`. Un e-mail d'alerte part si une source ne donne aucune
  description sur au moins 3 essais dans un même passage.
- L'upsert du workflow quotidien n'efface plus `description_full` quand la recherche renvoie null.


## Statistiques par source (`source_run_stats`)

À la fin de la collecte quotidienne, `Source stats` / `Save source stats` écrivent une ligne par source et par jour (offres brutes, retenues par `Filter by profile`, requêtes en échec) dans `source_run_stats` (migration 009). Une source connue absente de `Merge` est enregistrée à 0. Le récap du samedi en tire le tableau « Sources sur 7 jours ». Une source muette se repère par `SELECT source FROM source_run_stats WHERE run_date >= current_date - 7 GROUP BY source HAVING sum(raw_count) = 0`. Les requêtes Apify d'Indeed qui échouent (401, timeout, 5xx) arrivent dans l'e-mail d'alerte comme les autres sources.


## Entreprises suivies (`watched_companies`)

Section « Entreprises suivies » en tête du digest quotidien, puis « Startups ». Liste dans la table `watched_companies` (migration 011, import initial `scripts/import_watched_companies.py`, ensuite en SQL : `UPDATE watched_companies SET aliases = ..., active = false ...`).

- `Watched companies` lit la table une fois par profil ; `Portal requests` → `Portal search` → `Normalize portals` interrogent les portails publics (Lever, Workable, Ashby, Greenhouse, Teamtailor, SuccessFactors, page de recherche Phenom de Merck sur 3 pages), une requête par seconde. Les flux Teamtailor sont paginés à 100 : trois pages (`?offset=100`, `200`) sont demandées, et une troisième page pleine donne « pagination tronquée ». Lever, Workable (`?details=true`), Ashby, Teamtailor et SuccessFactors remplissent `raw_extra.description_full` ; Phenom ne donne qu'une accroche, complétée par `enrich_descriptions`. Greenhouse (réponse de 7 Mo avec les textes) et joinup (texte réservé aux comptes connectés) restent sans description. `JobCloud IT pages` → `JobCloud IT search` → `Extract JobCloud IT` lisent la catégorie informatique de jobup.ch (Suisse romande, 10 pages) et de jobs.ch (par canton romand, 15 pages), une requête toutes les 2 s, ~1 min.
- `Filter by profile` rapproche l'employeur de **toutes** les offres (sources habituelles comprises) avec les alias, applique le filtre élargi (`applyWatched`, `n8n/logic/watched_companies.js`) et pose `raw_extra.watched` ; `Formater Digest` en fait la première section, triée par priorité, zone puis entreprise. Une offre n'est envoyée qu'une fois (`notified_at`).
- Erreurs : un portail ou une page illisible donne un marqueur `__sourceError` (e-mail d'alerte) ; une catégorie IT dont le nombre de pages dépasse ce qui est lu donne « pagination tronquée ». Statistiques : `jobs.ch IT`, `jobup.ch IT`, `lever.co`, `workable.com`, `ashbyhq.com`, `greenhouse.io`, `teamtailor.com`, `successfactors.com`, `phenompeople.com` dans `source_run_stats` (les offres des catégories IT gardent `source = 'jobs.ch'/'jobup.ch'`, mais comptées à part pour ne pas masquer une panne des recherches par mot-clé).
- Les nœuds Code contiennent des copies des modules de `n8n/logic/` entre `// --- Copie de ...` et `// --- Fin de la copie ---` ; « Formater Digest » n'en a qu'un extrait (`// --- Extrait de ...`), à recopier à la main.

### Startups

Les offres marquées `raw_extra.startup` par leur source vont dans la section « Startups » (sous « Entreprises suivies ») : `Joinup Search` → `Normalize Joinup` (joinup.ch, 20 offres les plus récentes, une requête par jour) et swissdevjobs (`companyType = 'Startup'`). Même filtre élargi que les entreprises suivies, postes de cofondateur exclus, lieu romand explicite exigé depuis le 08.12.2026 (reste de la Suisse et Haut-Valais écartés). Une startup aussi présente dans `watched_companies` reste dans « Entreprises suivies ». Comparatif du 07.12.2026 : Wellfound (conditions interdisant la collecte), startup.jobs (403 depuis le VPS, offres récentes payantes), EPFL Innovation Park et liste des spin-offs EPFL (chargées en JavaScript) écartés.
