// Joinup.ch (ETH Entrepreneur Club + Swisspreneur) : offres des startups
// suisses, pour la section « Startups » du digest. Pas d'API ni de flux RSS
// pour les offres (le RSS ne couvre que les événements) ; la page /jobs
// (Next.js) embarque les 20 offres les plus récentes dans l'état react-query
// qu'elle transmet au navigateur, via des appels self.__next_f.push([1, "..."]).
// Le site publie quelques offres par jour : une lecture quotidienne suffit.
// robots.txt : tout autorisé ; les conditions n'interdisent que la collecte
// des profils de candidats, jamais lus ici.
const { jsonObjectAt } = require('./normalize_jobcloud');

const PUSH = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;

// -> { ok, jobs (format job_listings), error }
function parseJoinupPage(html) {
  const text = [...String(html || '').matchAll(PUSH)].map((m) => {
    try {
      return JSON.parse('"' + m[1] + '"');
    } catch (e) {
      return '';
    }
  }).join('');
  let listings = null;
  let at = text.indexOf('{"state":{"mutations"');
  while (at >= 0 && !listings) {
    const raw = jsonObjectAt(text, at);
    try {
      const query = JSON.parse(raw).state.queries.find((q) => JSON.stringify(q.queryKey || '').includes('joblistings'));
      if (query) listings = query.state.data.json.pages.flat();
    } catch (e) { /* autre état : on continue */ }
    at = text.indexOf('{"state":{"mutations"', at + 1);
  }
  if (!Array.isArray(listings)) {
    return { ok: false, jobs: [], error: 'Joinup : liste des offres introuvable dans /jobs' };
  }
  const jobs = listings.filter((j) => j && j.id && j.title).map((j) => ({
    source: 'joinup.ch',
    source_id: j.id,
    title: j.title,
    company: j.company || null,
    url: 'https://joinup.ch/jobs/' + j.id,
    // Pas de lieu = poste à distance ou non précisé, toujours en Suisse (board suisse).
    location: j.locationLabel || (j.workMode === 'remote' ? 'Remote (Suisse)' : null),
    posted_at: j.publishedAt ? String(j.publishedAt).slice(0, 10) : null,
    raw_extra: {
      startup: true,
      startup_stage: j.startupStage || null,
      startup_industry: j.startupIndustry || null,
      job_type: j.jobType || null,
      workplace: j.workMode || null,
      tags: j.expertiseTags || [],
    },
  }));
  return { ok: true, jobs };
}

module.exports = { parseJoinupPage };
