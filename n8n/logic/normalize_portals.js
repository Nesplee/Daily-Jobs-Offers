// Portails carrière publics des entreprises suivies (watched_companies.
// source_type / source_ref), interrogés une fois par jour en texte brut
// (responseFormat text : n8n découperait un tableau JSON en plusieurs items et
// l'appariement requête -> réponse serait perdu). Seules des API publiques
// prévues pour être lues : Lever, Workable (widget), Ashby, Greenhouse (job
// boards), flux RSS Teamtailor et SuccessFactors, et l'état que les sites
// Phenom (Merck) intègrent à leur page de recherche. Workday (Logitech,
// Swisscom) répond 429 aux IP de datacenter : non couvert, voir coverage_note.
const { jsonObjectAt } = require('./normalize_jobcloud');

const MAX_DESCRIPTION_LENGTH = 3000;
// raw_extra.description_full, lue en priorité par second_brain.
const MAX_FULL_LENGTH = 20000;
const MIN_FULL_LENGTH = 200;
// Flux Teamtailor : 100 offres par page, pages demandées d'avance (?offset=).
const TEAMTAILOR_PAGES = 3;
const TEAMTAILOR_PAGE_SIZE = 100;
// Phenom : 10 offres par page, pages demandées d'avance (from=0, 10, 20).
const PHENOM_PAGES = 3;

const PORTALS = {
  lever: { source: 'lever.co', url: (ref) => 'https://api.lever.co/v0/postings/' + encodeURIComponent(ref) + '?mode=json' },
  workable: { source: 'workable.com', url: (ref) => 'https://apply.workable.com/api/v1/widget/accounts/' + encodeURIComponent(ref) + '?details=true' },
  ashby: { source: 'ashbyhq.com', url: (ref) => 'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(ref) },
  greenhouse: { source: 'greenhouse.io', url: (ref) => 'https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(ref) + '/jobs' },
  teamtailor: { source: 'teamtailor.com', url: (ref) => String(ref).replace(/\/+$/, '') + '/jobs.rss' },
  successfactors: { source: 'successfactors.com', url: (ref) => String(ref) },
  phenom: { source: 'phenompeople.com', url: (ref) => String(ref) },
};

// Une URL par requête : plusieurs pour Phenom, une pour les autres.
function portalRequestUrls(company) {
  const portal = PORTALS[company.source_type];
  if (!portal || !company.source_ref) return [];
  const url = portal.url(company.source_ref);
  if (company.source_type === 'teamtailor') {
    return Array.from({ length: TEAMTAILOR_PAGES }, (_, i) => (i === 0 ? url : url + '?offset=' + i * TEAMTAILOR_PAGE_SIZE));
  }
  if (company.source_type !== 'phenom') return [url];
  return Array.from({ length: PHENOM_PAGES }, (_, i) => (i === 0 ? url : url + '&from=' + i * 10));
}

function plainText(html) {
  // Les flux RSS échappent le HTML une fois de plus ("&lt;p&gt;", "&amp;amp;").
  return String(html || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FULL_LENGTH) || null;
}

function tag(xml, name) {
  const m = xml.match(new RegExp('<' + name + '>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</' + name + '>'));
  return m ? m[1].trim() : '';
}

function isoDate(value) {
  const d = new Date(value);
  return value && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}

const unique = (values) => [...new Set(values.filter(Boolean))];

const PARSERS = {
  lever: (body) => {
    const data = JSON.parse(body);
    if (!Array.isArray(data)) return null;
    return data.map((p) => ({
      id: p.id,
      title: p.text,
      url: p.hostedUrl,
      location: unique((p.categories && p.categories.allLocations) || [p.categories && p.categories.location]).join(' / '),
      posted_at: isoDate(p.createdAt),
      description: plainText([p.descriptionPlain || p.description,
        ...(p.lists || []).map((l) => l.text + ' ' + l.content), p.additionalPlain].filter(Boolean).join(' ')),
    }));
  },
  // Une ligne par lieu pour la même offre (shortcode) : regroupées.
  workable: (body) => {
    const data = JSON.parse(body);
    if (!data || !Array.isArray(data.jobs)) return null;
    const byCode = new Map();
    for (const j of data.jobs) {
      const entry = byCode.get(j.shortcode) || { id: j.shortcode, title: j.title, url: j.url, places: [],
        posted_at: isoDate(j.published_on || j.created_at), description: plainText(j.description) };
      entry.places.push([j.city, j.country].filter(Boolean).join(', '));
      byCode.set(j.shortcode, entry);
    }
    return [...byCode.values()].map(({ places, ...job }) => ({ ...job, location: unique(places).join(' / ') }));
  },
  ashby: (body) => {
    const data = JSON.parse(body);
    if (!data || !Array.isArray(data.jobs)) return null;
    return data.jobs.filter((j) => j.isListed !== false).map((j) => ({
      id: j.id,
      title: j.title,
      url: j.jobUrl,
      location: unique([j.location, ...(j.secondaryLocations || []).map((s) => s.location)]).join(' / '),
      posted_at: isoDate(j.publishedAt),
      description: plainText(j.descriptionPlain),
    }));
  },
  greenhouse: (body) => {
    const data = JSON.parse(body);
    if (!data || !Array.isArray(data.jobs)) return null;
    return data.jobs.map((j) => ({
      id: String(j.id),
      title: j.title,
      url: j.absolute_url,
      location: j.location ? j.location.name : null,
      posted_at: isoDate(j.first_published || j.updated_at),
      description: null,
    }));
  },
  teamtailor: (body) => {
    if (!String(body).includes('<rss')) return null;
    return String(body).split('<item>').slice(1).map((item) => {
      const places = [...item.matchAll(/<tt:location>([\s\S]*?)<\/tt:location>/g)]
        .map((m) => [tag(m[1], 'tt:city'), tag(m[1], 'tt:country')].filter(Boolean).join(', '));
      return {
        id: tag(item, 'guid'),
        title: plainText(tag(item, 'title')),
        url: tag(item, 'link'),
        location: unique(places).join(' / ') || (tag(item, 'remoteStatus') === 'fully' ? 'Remote' : null),
        posted_at: isoDate(tag(item, 'pubDate')),
        description: plainText(tag(item, 'description')),
      };
    });
  },
  // Même flux que Nestlé (n8n/logic/normalize_nestle.js) : lieu entre
  // parenthèses à la fin du titre, identifiant = dernier segment numérique du
  // lien. "No jobs currently available" (lien sans identifiant) est ignoré.
  successfactors: (body) => {
    if (!String(body).includes('<rss')) return null;
    return String(body).split('<item>').slice(1).map((item) => {
      const link = tag(item, 'link').replace(/&amp;/g, '&').split('?')[0];
      const id = (link.match(/\/(\d+)\/?$/) || [])[1];
      const rawTitle = plainText(tag(item, 'title')) || '';
      const place = (rawTitle.match(/\(([^()]*)\)\s*$/) || [])[1] || null;
      return {
        id,
        title: place ? rawTitle.slice(0, rawTitle.lastIndexOf('(')).trim() : rawTitle,
        url: link,
        location: place,
        posted_at: isoDate(tag(item, 'pubDate')),
        description: plainText(tag(item, 'description')),
      };
    }).filter((job) => job.id);
  },
  // Page de recherche Phenom : `phApp.ddo = {...}`, offres sous
  // eagerLoadRefineSearch.data.jobs ; détail sur <site>/job/<jobId>.
  phenom: (body, company) => {
    const text = String(body);
    const start = text.indexOf('phApp.ddo = ');
    const raw = start >= 0 ? jsonObjectAt(text, start + 'phApp.ddo = '.length) : null;
    const search = raw ? JSON.parse(raw).eagerLoadRefineSearch : null;
    if (!search || !search.data || !Array.isArray(search.data.jobs)) return null;
    if (search.totalHits > PHENOM_PAGES * 10) {
      throw new Error('pagination tronquée : ' + search.totalHits + ' offres, ' + PHENOM_PAGES * 10 + ' lues');
    }
    const jobUrl = String(company.source_ref).replace(/\/search-results.*$/, '/job/');
    return search.data.jobs.map((j) => ({
      id: j.jobId,
      title: j.title,
      url: jobUrl + j.jobId,
      location: j.cityStateCountry || [j.city, j.country].filter(Boolean).join(', '),
      posted_at: isoDate(j.postedDate),
      teaser: plainText(j.descriptionTeaser),
    }));
  },
};

// company : ligne de watched_companies ; body : réponse texte du portail.
// -> { ok, jobs (format job_listings), error }. url : la requête (pagination
// Teamtailor) ; ok = false peut accompagner des offres, gardées.
function normalizePortalResponse(company, body, url) {
  const parse = PARSERS[company.source_type];
  if (!parse) return { ok: false, jobs: [], error: 'type de portail inconnu : ' + company.source_type };
  let raw;
  let failure = null;
  try {
    raw = parse(body, company);
  } catch (e) {
    raw = null;
    if (/pagination/.test(e.message)) failure = e.message;
  }
  if (!raw) {
    return { ok: false, jobs: [],
      error: company.name + ' : ' + (failure || 'réponse inattendue — ' + String(body).slice(0, 200)) };
  }
  // Les identifiants ne sont uniques que par compte : préfixés par la référence.
  const key = String(company.source_ref).replace(/^https?:\/\//, '').split(/[/?]/)[0];
  const jobs = raw.filter((j) => j.id && j.title && j.url).map((j) => ({
    source: PORTALS[company.source_type].source,
    source_id: key + ':' + j.id,
    title: j.title,
    company: company.name,
    url: j.url,
    location: j.location || null,
    posted_at: j.posted_at,
    raw_extra: {
      portal: true,
      ...(j.description || j.teaser ? { description: (j.description || j.teaser).slice(0, MAX_DESCRIPTION_LENGTH) } : {}),
      ...(j.description && j.description.length >= MIN_FULL_LENGTH ? { description_full: j.description } : {}),
    },
  }));
  const lastPage = '?offset=' + (TEAMTAILOR_PAGES - 1) * TEAMTAILOR_PAGE_SIZE;
  if (company.source_type === 'teamtailor' && String(url).endsWith(lastPage) && raw.length >= TEAMTAILOR_PAGE_SIZE) {
    return { ok: false, jobs,
      error: company.name + ' : pagination tronquée : plus de ' + TEAMTAILOR_PAGES * TEAMTAILOR_PAGE_SIZE + ' offres' };
  }
  return { ok: true, jobs };
}

module.exports = { PORTALS, portalRequestUrls, normalizePortalResponse };
