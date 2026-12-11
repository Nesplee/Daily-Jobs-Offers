<div align="center">
  <img src=".assets/banner.png" width="100%" alt="Daily Jobs Offers banner" />

  <p>
    <b>A production job-watch pipeline that scrapes and queries nine Swiss job sources every weekday morning, deduplicates and scores the results, and delivers a same-day digest with zero manual intervention.</b>
  </p>

  <p>
    <img src="https://img.shields.io/badge/status-production-2ea44f?style=for-the-badge" alt="Status: production" />
    <img src="https://img.shields.io/badge/n8n-EA4B71?style=for-the-badge&logo=n8n&logoColor=white" alt="n8n" />
    <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
    <img src="https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/-Overview-2b3137?style=flat-square" alt="Overview" />
    <img src="https://img.shields.io/badge/-Highlights-2b3137?style=flat-square" alt="Highlights" />
    <img src="https://img.shields.io/badge/-Architecture-2b3137?style=flat-square" alt="Architecture" />
    <img src="https://img.shields.io/badge/-Job%20Sources-2b3137?style=flat-square" alt="Job Sources" />
    <img src="https://img.shields.io/badge/-Data%20Model-2b3137?style=flat-square" alt="Data Model" />
    <img src="https://img.shields.io/badge/-Build%20%26%20Run-2b3137?style=flat-square" alt="Build & Run" />
    <img src="https://img.shields.io/badge/-Production%20Hardening-2b3137?style=flat-square" alt="Production Hardening" />
    <img src="https://img.shields.io/badge/-Deployment-2b3137?style=flat-square" alt="Deployment" />
  </p>
</div>

<img src=".assets/divider.png" width="100%" alt="" />

<a name="overview"></a>
<h2 align="center">Overview</h2>

<div align="center">

Every weekday at 8am, an n8n cron trigger walks through each active search profile, fans out one query per keyword, and hits nine job sources in parallel: three scraped from raw HTML, four called through public JSON APIs, one reverse-engineered from an undocumented JSON endpoint, and one reached through a managed scraping actor. Results are filtered locally against the profile's keywords and Suisse romande locations, translated to French when needed, scored, and upserted into PostgreSQL. Anything new gets bundled into an HTML email digest; anything unread and unfavorited that has not been seen for 20 days, or was posted more than 30 days ago, is cleaned up automatically (and a listing posted more than 30 days ago is not inserted at all).

The interesting part isn't wiring nine HTTP calls together. It's that every source lies about search relevance in a different way, so the pipeline can't trust any of them and re-filters everything itself in one shared node. It's discovering an undocumented search endpoint by reading a public site's network traffic. It's a translation bug that silently swapped job titles and descriptions for weeks before a user report led back to raw execution data in n8n's own SQLite store. None of this shows up in a demo, only in what breaks in production and how it gets diagnosed.

</div>

<img src=".assets/divider.png" width="100%" alt="" />

<a name="highlights"></a>
<h2 align="center">Highlights</h2>

This isn't a scraper that just fetches and stores. A handful of decisions separate a script that runs once from a pipeline that runs unattended, every day, without anyone checking the output first:

- **Every source is filtered twice, and only the pipeline's own filter is trusted.** Job boards claim keyword and location relevance but deliver noise: a "devops" search on Job-Room returns "Business Analyst," an Indeed "Suisse romande" search returns Zurich. A single shared `Filter by profile` node ([`n8n/logic/job_targeting.js`](n8n/logic/job_targeting.js)) re-checks every result: the title must name one of the profile's roles, senior titles and listings asking for more than three years of experience are dropped, and the location must be on a Suisse romande whitelist (a blacklist of German-speaking towns was never complete). Sources are searched by role without "junior", because most postings open to juniors never say so; seniority is decided locally instead.
- **Silent data loss is the failure mode that matters.** Adzuna and Jooble's normalization nodes once logged unexpected API shapes and returned an empty array, which hid a set of expired API keys for weeks. Later, four source nodes turned out to read only the first keyword's response and discard the rest, and Indeed returned nothing for a week because it did not recognize the requested location. None of these raised an error. Every source now emits an explicit error marker that triggers an alert email without stopping the other sources, and each fix was confirmed against live responses rather than assumed.
- **Every allocation of state (a run, a translation call, an email send) fails without losing data.** A failed translation call falls back to the untranslated field instead of dropping the job. A failed email send leaves rows with `notified_at IS NULL` so they retry on the next run instead of vanishing. Deduplication survives what the database's `UNIQUE` constraint alone can't catch: the same listing arriving from several sources, or from an aggregator that assigns it a new ID on every crawl. The digest query compares a normalized employer and a trigram-similar title against everything already sent, so a listing goes out once whatever its source or spelling.
- **Secrets and deployment followed the same discipline as the code.** All third-party keys moved out of exported n8n workflow JSON into container environment variables read via `{{ $env.VAR }}` expressions, and the production host went from a hand-maintained file copy to a real `git clone` behind a deploy key scoped to read-only access on this one repository.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="architecture"></a>
<h2 align="center">Architecture</h2>

```text
[n8n cron, 8:00, Monday to Friday]
    -> for each active search_profile
    -> for each keyword in the profile (searched without "junior")
        -> query the 9 sources in parallel, once per Romandie city
           for sources that filter by location
    -> raw extraction (shared fields + source-specific raw_extra)
    -> local filtering (target role in title, seniority, Suisse romande location)
    -> language detection + DeepL translation to French if needed
    -> scoring (primary = junior/internship, secondary = seniority unspecified)
       and upsert into job_listings
    -> TTL cleanup (unread, non-favorited listings unseen for 20 days or posted more than 30 days ago)
    -> HTML email digest of listings never notified before
```

- **n8n** is the only orchestration engine; there is no Airflow or external scheduler. Workflows are exported and versioned as deployable source, not just as a trace, in [`n8n/workflows/`](n8n/workflows/README.md).
- **PostgreSQL** is the single source of truth (`search_profiles`, `job_listings`), running as its own dedicated instance defined in [`docker-compose.yml`](docker-compose.yml), isolated from every other project on the host.
- **[`second_brain`](../second_brain)** (a separate project on the same host) is the consumer: it reads `job_listings` through a read-only `brain_reader` role, scores each listing against the user's profile with a local LLM, sends notifications and provides the web UI. This repo has no front end of its own.
- **Proton Mail Bridge**, running on the host outside this repo, is the only way to send the digest through a free Proton account, which has no direct SMTP access.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="job-sources"></a>
<h2 align="center">Job Sources</h2>

<div align="center">

| Category | Sources | Example |
| --- | :---: | --- |
| HTML scraping | 3 | jobs.ch |
| REST API | 4 | Adzuna |
| Reverse-engineered endpoint | 1 | Job-Room |
| Managed actor | 1 | Indeed.ch |

</div>

<table width="100%">
<tr><th width="22%">Source</th><th>Integration notes<img src=".assets/spacer.png" width="900" height="1" alt="" /></th></tr>
<tr><td colspan="2" align="right"><img src=".assets/badges/html-scraping.png" height="22" alt="HTML Scraping" /></td></tr>
<tr><td align="center"><code>jobs.ch</code></td><td>Parsed from the application state the page embeds (<code>__INIT__ = {...}</code>, <a href="n8n/logic/normalize_jobcloud.js"><code>normalize_jobcloud.js</code></a>) instead of CSS classes. The search-results JSON-LD the pipeline used to read disappeared on 26.11.2026 and the source silently fell to zero for twelve days: an unreadable page now emits an error marker. Search became "semantic" at the same time (a company name returns unrelated offers), which <code>Filter by profile</code> absorbs.</td></tr>
<tr><td align="center"><code>jobup.ch</code></td><td>Same publisher and template as jobs.ch (JobCloud), same extraction logic. Canton filtering via a repeated <code>region</code> query parameter, with region codes found by brute-forcing IDs and reading each page's confirmation title. Both sites are also read once a day by IT category for the watched companies (see below).</td></tr>
<tr><td align="center">LinkedIn</td><td>Unauthenticated guest search endpoint returning HTML job cards (10 per keyword), restricted to the last 7 days so Monday's run still covers weekend postings. The canonical <code>/jobs/view/&lt;id&gt;</code> URL is rebuilt from the card's <code>data-entity-urn</code>, since card links carry per-request tracking parameters. Requests are spaced 8 seconds apart, and only the failed ones (429) are asked again after 1 then 2 minutes (<a href="n8n/logic/fetch_with_retry.js"><code>fetch_with_retry.js</code></a>).</td></tr>

<tr><td colspan="2" align="right"><img src=".assets/badges/rest-api.png" height="22" alt="REST API" /></td></tr>
<tr><td align="center">Jooble (<code>ch</code>)</td><td>Free self-service REST API, key embedded in the URL path.</td></tr>
<tr><td align="center">Adzuna (<code>ch</code>)</td><td>Free self-service REST API, authenticated with an <code>app_id</code>/<code>app_key</code> pair. It often answers 503 on part of the requests (their side, seen since 30.11.2026): only those are asked again after 30 then 90 seconds.</td></tr>
<tr><td align="center">CERN</td><td>Official public SmartRecruiters postings API. One call returns the whole catalogue regardless of keyword, so it runs once per profile instead of once per keyword, and matching is left to <code>Filter by profile</code>.</td></tr>
<tr><td align="center"><code>swissdevjobs.ch</code></td><td>Public JSON endpoint returning every Swiss tech posting in one call, also run once per profile. One of the few sources exposing salary ranges, kept in <code>raw_extra</code>. Offers whose <code>companyType</code> is <code>Startup</code> are flagged for the "Startups" section.</td></tr>
<tr><td align="center"><code>joinup.ch</code></td><td>Job board of Swiss startups (ETH Entrepreneur Club and Swisspreneur), feeding the digest's "Startups" section (only offers naming a place in Suisse romande are kept). No API and its RSS only covers events, but the <code>/jobs</code> page ships the 20 latest offers in the react-query state it hands to the browser (<code>self.__next_f.push</code> chunks), read once a day (<a href="n8n/logic/normalize_joinup.js"><code>normalize_joinup.js</code></a>). Its terms only forbid collecting candidate profiles, which are never read.</td></tr>
<tr><td align="center">SRG SSR (RTS)</td><td>The group's public career center serves every open position of all units (RTS, SRF, RSI...) in one HTML page, so it runs once per profile. No publication date is exposed.</td></tr>
<tr><td align="center">Nestlé</td><td>Public RSS feed of the careers site. It returns at most 20 postings per query with no pagination, so it is queried once per Romandie site (Vevey, Lausanne, Orbe...) and the site's canton is added to the location.</td></tr>

<tr><td align="center">Watched companies</td><td>A list of ~90 employers (<code>watched_companies</code>) gets its own section at the top of the digest, with a broader filter: any IT, data, dev, BI, AI, automation, systems, network or support role, junior or confirmed, never senior/lead/head/manager/director. Offers come from every source, matched on the employer name (<a href="n8n/logic/watched_companies.js"><code>watched_companies.js</code></a>: accents and legal forms removed, alias must start the name, short aliases must be the whole name), plus two dedicated feeds: the full IT category of jobup.ch (Suisse romande) and jobs.ch (per romand canton), ~25 pages a day, and the public career APIs of the companies that have one (Lever, Workable, Ashby, Greenhouse job boards, Teamtailor and SuccessFactors RSS, the state Phenom career sites embed in their search page, <a href="n8n/logic/normalize_portals.js"><code>normalize_portals.js</code></a>). Portal offers must name a romand place: "Remote" from a global board is not Suisse romande. Workday portals answer 429 to datacenter IPs and are left to jobup/jobs.ch/LinkedIn. Swiss-romand companies listed on the user's 42 school intranet (<code>kind = 'partenaire'</code>, ~100 of them, list never versioned) form a third section, "Partenaires 42", after "Startups", with the same filter; a partner already in the followed list stays in "Entreprises suivies" with a "Partenaire 42" badge.</td></tr>

<tr><td colspan="2" align="right"><img src=".assets/badges/reverse-engineered.png" height="22" alt="Reverse-Engineered Endpoint" /></td></tr>
<tr><td align="center">Job-Room</td><td>The documented SECO API only lets an employer manage its own listings; the public search runs on an undocumented, unauthenticated endpoint (<code>POST jobadservice/api/jobAdvertisements/_search</code>) found by inspecting the search page's network traffic. Canton filtering parameters were recovered by triggering 400 errors that leaked the server-side DTO field names.</td></tr>

<tr><td colspan="2" align="right"><img src=".assets/badges/managed-actor.png" height="22" alt="Managed Actor" /></td></tr>
<tr><td align="center">Indeed.ch</td><td>Indeed's Publisher API was retired in 2023 and the site blocks non-browser requests directly. Integrated through Apify's <code>misceres/indeed-scraper</code> actor instead, which handles rendering and anti-bot on Apify's side and returns plain JSON, at roughly $0.006 per result, capped at 5 results per keyword to stay inside the free monthly credit. Queried with the profile's city: Indeed does not resolve a region name like "Suisse romande" and silently returns no results for it.</td></tr>
</table>

> [!WARNING]
> **No source's own filtering can be trusted.** Search relevance and location filters vary from strict-enough to nearly absent across all nine sources, so `Filter by profile` re-applies keyword-in-title and Suisse romande matching locally to every result, regardless of what each source claims to have already filtered.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="data-model"></a>
<h2 align="center">Data Model</h2>

Three tables carry the whole pipeline (see [`migrations/`](migrations) for the full history):

- **`search_profiles`** holds the search configuration (name, keywords, locations, minimum salary, active flag), edited manually in the database. Migrations create the schema, never the data.
- **`watched_companies`** (migration 011) lists the employers watched for the digest's first section: name, aliases matched against `job_listings.company`, town, zone (1 Riviera, 2 Lavaux, 3 Lausanne), priority A/B/C, career portal (`source_type`/`source_ref`), `kind` (`suivie`, `startup`, or `partenaire` for the "Partenaires 42" section), why coverage is partial (`coverage_note`), and, from migration 012, `sector`, `website` and `partner_42` (true for every school partner, including followed companies that keep `kind = 'suivie'`). School partners are loaded by [`scripts/import_partners_42.py`](scripts/import_partners_42.py), which reads the intranet list and a curation file (one decision per company: keep, existing, dup, out, nonemp, excl, inactive; both files stay out of git, the repo is public) and only sets the `partner_42` flag on rows that already exist. Loaded once from the user's spreadsheet by [`scripts/import_watched_companies.py`](scripts/import_watched_companies.py) (personal columns are never read), then edited in SQL; re-running the import never overwrites a row. A matched listing carries `raw_extra.watched`.
- **`job_listings`** holds the collected listings, deduplicated by `UNIQUE(source, source_id)` through an `ON CONFLICT` upsert, then across sources at digest time by the `dedup_company`/`dedup_title` functions ([`n8n/sql/select_digest_offers.sql`](n8n/sql/select_digest_offers.sql)). Key columns: `match_score`/`match_category` (the primary/secondary scoring tier), `is_read`/`is_favorite` (meant for manual marking and exempt from cleanup, but never set in practice: listings are reviewed in `second_brain`), `notified_at` (tracked separately from `created_at` so a listing re-upserted on a later day is not silently skipped by the digest), and `raw_extra` (a JSONB field holding whatever each source exposes beyond the shared columns, with no fixed schema between sources).

> [!NOTE]
> **`notified_at` is not `created_at`.** A listing already in the database gets its `created_at` preserved across every re-upsert, so filtering the digest by "created today" quietly drops any listing whose first send attempt failed. `notified_at` is set only after a confirmed send, which is what actually decides whether a listing is still eligible for the next digest.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="build--run"></a>
<h2 align="center">Build & Run</h2>

Requires Docker and Docker Compose.

```bash
cp .env.example .env
# fill in .env: Postgres passwords, API keys (Adzuna, Jooble, DeepL, Apify)

docker compose up -d
./scripts/apply_migrations.sh   # creates the schema and syncs application role passwords
```

n8n is reachable at `http://127.0.0.1:5678` by default (`N8N_LISTEN_ADDRESS`). Workflow JSON files under `n8n/workflows/` are not auto-imported on startup, see [Deployment](#deployment).

> [!IMPORTANT]
> **`search_profiles` must be populated by hand after the migrations run.** The migrations only create the schema; with no active search profile, the workflow runs every morning and does nothing, silently.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="production-hardening"></a>
<h2 align="center">Production Hardening</h2>

A few of the constraints and trade-offs that only became visible once the pipeline was actually running unattended, not while reviewing the workflow logic in isolation.

> [!CAUTION]
> **A parameter collision silently swapped every translated title and description.** The DeepL translation node sent the title and the description as two body parameters both named `"text"`; n8n builds a form-urlencoded body from a key/value object, so the second entry overwrote the first and only the description ever reached DeepL. The stored `title` ended up as a translated description, something previously misdiagnosed as bad data from one specific source. Found by comparing raw source payloads against what n8n's own SQLite execution store had actually saved. Fixed by splitting the call into two sequential requests, each with a single unambiguous `text` parameter, and every affected row in `job_listings` was purged and repopulated rather than patched in place.

> [!WARNING]
> **A failed source degrades the digest instead of cancelling it.** `Merge` combines all nine source branches before anything downstream runs. The first design let any unhandled error fail the whole execution, on the reasoning that a missing day beats a silently incomplete one. In production, a transient Adzuna 503 cost several days without any digest, so the decision was reversed: each search node retries (LinkedIn and Adzuna only the failed requests, since n8n's own retry only fires when the first one fails and then replays the whole batch), then its normalization node emits a single error marker carrying the count of failed requests. The markers travel through `Merge` with the listings, where `Format Source Error` condenses them into one alert email with one line per source, while the remaining sources continue into the digest. The trade-off is now an incomplete but explicitly flagged digest.

> [!NOTE]
> **Least-privilege database roles exist but do nothing yet.** Dedicated `n8n_app`/`dbt_runner` roles were created, but the `postgres:16` image's default `pg_hba.conf` trusts every local connection unconditionally, so giving those roles passwords would have no real effect until that file is hardened too. The actual protection in production is that the Postgres port is never exposed beyond `127.0.0.1`, not the role boundary; treated as an accepted trade-off given the data (public job listings) carries no real sensitivity.

> [!TIP]
> **`network_mode: host` exists for one reason: reaching localhost-only mail.** n8n runs with host networking, not a port mapping, because the email node has to reach Proton Mail Bridge's SMTP proxy, which only listens on the host's `127.0.0.1` and is unreachable from an isolated Docker network. `N8N_LISTEN_ADDRESS` is then pinned to the Tailscale interface, so host networking does not also mean n8n is reachable from the public internet.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="repository-structure"></a>
<h2 align="center">Repository Structure</h2>

```text
docker-compose.yml         # db (Postgres) + n8n services
docker/n8n/                  n8n Dockerfile
migrations/                  Sequential SQL schema, applied once via schema_migrations
n8n/
  workflows/                  daily_jobs_offers.json, weekly_recap.json, deployable source of truth
  logic/                       Shared JS extracted from n8n Code nodes (per-source normalization, scoring)
  sql/                         Upsert / TTL queries used by the Postgres nodes
scripts/
  apply_migrations.sh          Applies migrations/*.sql and syncs application role passwords
  deploy_workflows.sh          Re-imports workflows into n8n after a git pull on the VPS
  renew_tailscale_cert.sh      VPS cron job, renews the Tailscale certificate
tests/
  db/                          Bash tests against a real Postgres instance (schema, dedup, TTL, roles)
  logic/                       Node.js unit tests for n8n/logic/*.js
```

<img src=".assets/divider.png" width="100%" alt="" />

<a name="deployment"></a>
<h2 align="center">Deployment</h2>

Git-based flow: edit locally, `git commit`/`push`, then on the target VPS, `git pull && ./scripts/deploy_workflows.sh`.

- n8n workflows are versioned as deployable source, not just a backup: [`n8n/workflows/README.md`](n8n/workflows/README.md) documents exactly what each exported JSON file contains and does not contain.
- No API key is ever written in clear text into an exported workflow; every third-party credential is read through `{{ $env.VAR }}` expressions, declared in `docker-compose.yml`, and set in a `.env` file that is never committed.
- `scripts/deploy_workflows.sh` reactivates each workflow according to its own JSON `active` field, since `n8n import:workflow` always deactivates whatever it imports, and then restarts n8n so the change takes effect.
- The deploy key used on the VPS is scoped to read-only access on this one repository, separate from full shell access to the server, so a leaked key exposes source code, not the machine.

<img src=".assets/divider.png" width="100%" alt="" />

<a name="tests"></a>
<h2 align="center">Tests</h2>

n8n's own workflow logic (Code nodes, graphical configuration) has no dedicated test framework, so the shared business logic is extracted into [`n8n/logic/`](n8n/logic) and unit tested there.

```bash
# Unit tests: per-source normalization, scoring, language detection
node --test tests/logic/*.test.js

# Integration tests against a real database (requires: docker compose up -d db)
./tests/db/test_schema.sh
./tests/db/test_dedupe_constraint.sh
./tests/db/test_ttl_query.sh
./tests/db/test_upsert_query.sh
./tests/db/test_digest_dedup.sh
./tests/db/test_role_privileges.sh

# Self-contained (throwaway Postgres container, never the production database)
./tests/db/test_watched_companies.sh
./tests/db/test_partners_42.sh
```

<img src=".assets/divider.png" width="100%" alt="" />

<div align="center">

<sub>Personal project · In production since August 2026</sub>

</div>
