// Compte, par source, les offres brutes (sortie de "Merge"), les offres
// retenues ("Filter by profile") et les requêtes en échec (marqueurs
// __sourceError). Toute source connue absente de "Merge" est enregistrée à 0 :
// c'est ce zéro qui permet de repérer une source muette.
// Les offres des catégories IT de jobs.ch/jobup.ch (entreprises suivies) sont
// enregistrées sous job_listings.source = 'jobs.ch'/'jobup.ch' mais comptées à
// part (stats_source 'jobs.ch IT'/'jobup.ch IT') : sinon elles masqueraient une
// panne des recherches par mot-clé sur les mêmes sites.
const KNOWN_SOURCES = [
  'jobs.ch', 'jobup.ch', 'job-room.ch', 'jooble.ch', 'adzuna.ch', 'linkedin.com',
  'indeed.ch', 'cern.ch', 'swissdevjobs.ch', 'srgssr.ch', 'nestle.com',
  'jobs.ch IT', 'jobup.ch IT', 'lever.co', 'workable.com', 'ashbyhq.com', 'greenhouse.io',
  'teamtailor.com', 'successfactors.com', 'phenompeople.com', 'joinup.ch',
];

// Nom utilisé par les marqueurs d'erreur -> valeur de job_listings.source.
const MARKER_SOURCES = {
  'Adzuna': 'adzuna.ch', 'CERN': 'cern.ch', 'Indeed': 'indeed.ch', 'Job-Room': 'job-room.ch',
  'Jooble': 'jooble.ch', 'LinkedIn': 'linkedin.com', 'Nestlé': 'nestle.com',
  'SRG SSR': 'srgssr.ch', 'swissdevjobs': 'swissdevjobs.ch',
};

const statsSource = j => j.stats_source || j.source;

function computeSourceStats(merged, kept, runDate) {
  const rows = new Map(KNOWN_SOURCES.map(s => [s, { source: s, raw_count: 0, kept_count: 0, error_count: 0 }]));
  const row = source => {
    if (!rows.has(source)) rows.set(source, { source, raw_count: 0, kept_count: 0, error_count: 0 });
    return rows.get(source);
  };
  for (const item of merged) {
    const j = item.json || {};
    if (j.__sourceError) {
      row(MARKER_SOURCES[j.source] || j.source).error_count += j.failed || 1;
    } else if (j.source) {
      row(statsSource(j)).raw_count += 1;
    }
  }
  for (const item of kept) {
    const j = item.json || {};
    if (j.source) row(statsSource(j)).kept_count += 1;
  }
  return [...rows.values()].map(r => ({ run_date: runDate, ...r }));
}

module.exports = { KNOWN_SOURCES, MARKER_SOURCES, computeSourceStats };
