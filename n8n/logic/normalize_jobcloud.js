// Pages de résultats de jobs.ch et jobup.ch (JobCloud). Depuis le 26.11.2026
// elles n'ont plus de JSON-LD ItemList : les offres sont dans l'état initial de
// l'application, `__INIT__ = {...};`, sous vacancy.results.main. Une page sans
// cet état, ou dont la structure a changé, renvoie ok: false pour que la source
// émette un marqueur d'erreur au lieu de tomber silencieusement à 0 offre
// (l'ancien extracteur renvoyait [] et l'arrêt n'a été vu que par check-jobs).

const DETAIL_URL = {
  'jobs.ch': (id) => 'https://www.jobs.ch/en/vacancies/detail/' + id + '/',
  'jobup.ch': (id) => 'https://www.jobup.ch/fr/emplois/detail/' + id + '/',
};

// Objet JSON qui commence à `start` : on compte les accolades hors chaînes.
function jsonObjectAt(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

// -> { ok, jobs, numPages, totalHits, error }
function parseJobcloudPage(html, site) {
  const text = String(html || '');
  const marker = text.indexOf('__INIT__ = ');
  const raw = marker >= 0 ? jsonObjectAt(text, marker + '__INIT__ = '.length) : null;
  if (!raw) return { ok: false, jobs: [], numPages: 0, totalHits: 0, error: 'pas de __INIT__ dans la page' };
  let main;
  try {
    main = JSON.parse(raw).vacancy.results.main;
  } catch (e) {
    return { ok: false, jobs: [], numPages: 0, totalHits: 0, error: 'structure __INIT__ inattendue' };
  }
  // Une recherche sans résultat n'a pas de "main" : ce n'est pas une panne.
  if (!main) return { ok: true, jobs: [], numPages: 0, totalHits: 0 };
  if (!Array.isArray(main.results)) {
    return { ok: false, jobs: [], numPages: 0, totalHits: 0, error: 'vacancy.results.main.results absent' };
  }
  const meta = main.meta || {};
  const jobs = main.results.filter((r) => r && r.id && r.title).map((r) => {
    const loc = (r.locations || [])[0] || {};
    const city = r.place || loc.city || null;
    return {
      id: r.id,
      title: r.title,
      company: r.company ? r.company.name || null : null,
      url: DETAIL_URL[site](r.id),
      // Le canton évite qu'une localité hors liste ("Rennaz") soit jugée hors Romandie.
      location: city && loc.cantonCode && !city.includes(loc.cantonCode) ? city + ', ' + loc.cantonCode : city,
      postedDate: (r.initialPublicationDate || r.publicationDate || '').slice(0, 10) || null,
    };
  });
  return { ok: true, jobs, numPages: meta.numPages || 0, totalHits: meta.totalHits || 0 };
}

function normalizeJobcloudListing(job, site) {
  return {
    source: site,
    source_id: job.id,
    title: job.title,
    company: job.company,
    url: job.url,
    location: job.location,
    posted_at: job.postedDate,
    // Pas de description dans la liste (le workflow enrich_descriptions lit la
    // page de détail) ; des clés à null écraseraient celles d'une offre connue
    // à l'upsert (fusion raw_extra || EXCLUDED.raw_extra).
    raw_extra: {},
  };
}

module.exports = { parseJobcloudPage, normalizeJobcloudListing, jsonObjectAt };
