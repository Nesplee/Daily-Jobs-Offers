// Entreprises suivies (table watched_companies, migration 011) : rapprochement
// du champ company des offres avec la liste, et filtre plus large que le
// profil pour leurs offres : tout poste IT/data/dev/BI/IA/automatisation/
// systèmes/réseau/support, juniors et confirmés, sans les seniors, leads,
// heads, managers et directeurs. Lieu : Suisse romande.
// Dans n8n ("Filter by profile"), ce code suit la copie de job_targeting.js,
// dont il réutilise les fonctions : le require ci-dessous n'est pas copié.
const {
  ROLE_PATTERNS, NOT_A_TECH_ROLE, JUNIOR_TITLE, ROMAND_CANTONS, UPPER_VALAIS, isRomandieLocation, locationMatches,
} = require('./job_targeting');

// Formes juridiques retirées avant comparaison ("Itecor Suisse SA" -> "itecor suisse").
const LEGAL_FORMS = /\b(s a r l|sarl|s a|sa|ag|gmbh|ltd|limited|inc|llc|plc|cie|co|kg|nv|bv|spa|srl)\b/g;

function normalizeCompany(name) {
  return String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(LEGAL_FORMS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// L'employeur doit COMMENCER par un alias, mots entiers : "Elca informatique
// SA" pour "ELCA", mais pas "Banque Cantonale Vaudoise" pour "Vaudoise
// Assurances". Un alias de 4 lettres ou moins ("API", "Liip", "BCV") doit être
// le nom entier : "API Swiss Engineering" n'est pas "API SA". Si plusieurs
// entreprises conviennent, l'alias le plus long gagne ("Nestlé Nespresso SA"
// -> Nespresso, pas Nestlé).
function matchWatchedCompany(company, watched) {
  const name = normalizeCompany(company);
  if (!name) return null;
  let best = null;
  let bestLength = 0;
  for (const w of watched || []) {
    for (const alias of w.aliases || []) {
      const a = normalizeCompany(alias);
      if (!a) continue;
      const short = a.replace(/ /g, '').length <= 4;
      const hit = name === a || (!short && name.startsWith(a + ' '));
      if (hit && a.length > bestLength) {
        best = w;
        bestLength = a.length;
      }
    }
  }
  return best;
}

// "IT", "ICT" en majuscules seulement : "it" est aussi un mot anglais.
const IT_ACRONYM = /\b(IT|ICT|IKT|TIC)\b/;
const TECH_TITLE = [
  /\binformati(que|cien|cienne|ker|kerin)\b/i,
  /\b(d[ée]velopp(eur|euse|ement)|developer|programm(eur|euse|er|ierer)|software|logiciels?|full.?stack|back.?end|front.?end|web|mobile (app|developer|engineer))\b/i,
  /\b(data|donn[ée]es|bi(?!-)|business intelligence|analytics|power ?bi|sql|etl|big data|machine learning|ml|ia|ai|intelligence artificielle|llm|genai|deep learning|computer vision)\b/i,
  /\b(dev ?ops|dev ?sec ?ops|sre|site reliability|cloud|platform engineer|kubernetes|founding (\w+ )?engineer|product engineer)\b/i,
  /\b(syst[eè]mes? (informatiques?|d'information)|ing[ée]nieur(e|-e|\(e\)|·e)? syst[eè]mes?|system(s)? (engineer|administrator|specialist|integrator)|administrat(eur|rice|ion) (syst[eè]mes?|r[ée]seaux?|bases?)|ing[ée]nieur(e)? r[ée]seaux?|sysadmin)\b/i,
  /\b(r[ée]seaux? (informatiques?|et t[ée]l[ée]com)|syst[eè]mes? et r[ée]seaux?|network|t[ée]l[ée]communications?|cyber\w*|s[ée]curit[ée] (informatique|des syst[eè]mes|it|de l'information)|security (engineer|analyst|specialist|operations)|soc analyst|iam|iga|identity and access)\b/i,
  /\b((applications?|production) support|support (it|informatique|applicatif|utilisateurs?|technique informatique|n[12]|niveau [12])|help ?desk|service desk|technicien(ne)? (support|informatique|it|pc|syst[eè]mes?)|desktop support|workplace engineer)\b/i,
  /\b(erp|automati(on|sation)|rpa|robotic process|low.?code|n8n)\b/i,
  // "QA" seul désigne aussi l'assurance qualité pharma (Merck) : seulement côté logiciel.
  /\b((software |test |it )?qa (engineer|tester|automation|analyst|ing[ée]nieur)|software qa|quality assurance engineer|test (automation|engineer|manager)|testeur|testeuse|ing[ée]nieur(e)? (de |en )?tests?)\b/i,
  /\b(erp|sap|crm|salesforce|dynamics|servicenow|odoo|abacus) (consultant|developer|d[ée]veloppeur|specialist|sp[ée]cialiste|analyst|analyste|engineer|ing[ée]nieur|administrat\w*|support)\b/i,
  /\b(consultant|consultante|d[ée]veloppeur|developer|specialist|sp[ée]cialiste|analyst|analyste|engineer|ing[ée]nieur(e)?) (erp|sap|crm|salesforce|dynamics|servicenow|odoo|abacus)\b/i,
  /\b(business analyst|analyste (m[ée]tier|fonctionnel|fonctionnelle|d'affaires|programmeur)|product owner|scrum master|ux|ui)\b/i,
];
const APPRENTICE = /\b(apprenti(e)?|apprentissage|lehrstelle|lernende[rn]?)\b/i;
// La liste habituelle (job_targeting) moins "confirmé" et "expérimenté" : les
// postes confirmés sont voulus ici. Une mention junior/stage dans le titre l'emporte.
const WATCHED_SENIOR_TITLE = /\b(senior|sr\.?|lead|principal|staff|head|chief|manager|director|directeur|directrice|architect|architecte|expert|experte|chef|cheffe|responsable|vp|leiter|leiterin|leader)\b/i;

// Métiers du profil, sauf "application support" : son "Application Specialist"
// désigne aussi du matériel médical ("Application Specialist Ultrasound").
const TECH_ROLE_PATTERNS = Object.entries(ROLE_PATTERNS)
  .filter(([role]) => role !== 'application support')
  .flatMap(([, patterns]) => patterns);

function isWatchedTechTitle(title) {
  const text = String(title || '');
  if (NOT_A_TECH_ROLE.test(text) || APPRENTICE.test(text)) return false;
  return IT_ACRONYM.test(text) || TECH_TITLE.some((re) => re.test(text))
    || TECH_ROLE_PATTERNS.some((re) => re.test(text));
}

function watchedSeniority(title) {
  const text = String(title || '');
  if (JUNIOR_TITLE.test(text)) return 'junior';
  return WATCHED_SENIOR_TITLE.test(text) ? 'senior' : 'unspecified';
}

// Les portails carrière (raw_extra.portal) publient dans le monde entier :
// "Remote" ou un lieu vide n'y vaut pas Suisse romande. Il faut un canton
// romand, une ville du profil ou la commune d'une entreprise suivie.
function isWatchedLocation(location, profile, communes, strict) {
  if (!strict) return isRomandieLocation(location, profile);
  const text = String(location || '');
  if (!text.trim() || UPPER_VALAIS.test(text)) return false;
  const lower = text.toLowerCase();
  return ROMAND_CANTONS.test(text) || locationMatches(text, profile)
    || (communes || []).some((c) => c && lower.includes(String(c).toLowerCase()));
}

// Un poste de cofondateur n'est pas une offre d'emploi ("Tech Co-Founder /
// CTO") ; "Founding Engineer" (premier employé) en est une.
const CO_FOUNDER = /\bco-?founder\b|\bcofondat(eur|rice)\b/i;

// target : résultat de classifyListing (profil). Renvoie le classement final :
// une offre d'entreprise suivie gardée porte watched (copié dans raw_extra) ;
// une offre de portail hors Romandie est exclue même si le profil la garde.
// Une offre marquée startup par sa source (raw_extra.startup : Joinup,
// swissdevjobs) va dans la section « Startups » : même filtre élargi, lieu
// romand explicite exigé (le reste de la Suisse est écarté).
function applyWatched(listing, target, watched, profile) {
  const company = matchWatchedCompany(listing.company, watched);
  const extra = listing.raw_extra || {};
  const portal = Boolean(extra.portal);
  const startup = !company && Boolean(extra.startup);
  const communes = (watched || []).map((w) => w.commune);
  const locationOk = isWatchedLocation(listing.location, profile, communes, portal);
  const result = { ...target, watched: null };
  if (portal && !locationOk) return { ...result, matchCategory: 'excluded' };
  if (!company && !startup) return result;
  const romandie = startup && isWatchedLocation(listing.location, profile, communes, true);
  if (startup && !romandie) return { ...result, matchCategory: 'excluded' };

  const level = watchedSeniority(listing.title);
  const broad = isWatchedTechTitle(listing.title) && level !== 'senior';
  const keep = target.matchCategory !== 'excluded'
    || (startup ? broad && !CO_FOUNDER.test(listing.title) : broad && locationOk);
  if (!keep) return result;
  const tag = startup
    ? { id: null, name: listing.company || 'Startup', priority: null, zone: null, kind: 'startup', romandie }
    : { id: company.id, name: company.name, priority: company.priority || null,
      zone: company.zone || null, kind: company.kind || 'suivie', partner42: Boolean(company.partner_42) };
  if (target.matchCategory !== 'excluded') return { ...result, watched: tag };
  return {
    ...result,
    watched: tag,
    matchCategory: level === 'junior' ? 'primary' : 'secondary',
    matchScore: level === 'junior' ? 2 : 0,
    keywordsMatched: ['entreprise suivie'],
  };
}

// Section du digest : Romandie avant le reste de la Suisse (startups), puis
// priorité A, B, C et sans priorité, puis zone (1 Riviera, 2 Lavaux,
// 3 Lausanne), puis entreprise. rows : lignes de job_listings dont
// raw_extra.watched est renseigné.
const ZONE_LABELS = { 1: 'Riviera', 2: 'Lavaux / Est lausannois', 3: 'Lausanne & Ouest' };

function sortWatchedOffers(rows) {
  const rank = (w) => [w.romandie === false ? 1 : 0, w.priority ? 'ABC'.indexOf(w.priority) : 3, w.zone || 9,
    normalizeCompany(w.name)];
  return [...rows].sort((a, b) => {
    const ra = rank(a.raw_extra.watched);
    const rb = rank(b.raw_extra.watched);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] < rb[i]) return -1;
      if (ra[i] > rb[i]) return 1;
    }
    return 0;
  });
}

module.exports = {
  ZONE_LABELS, sortWatchedOffers, normalizeCompany, matchWatchedCompany, isWatchedTechTitle, watchedSeniority, isWatchedLocation, applyWatched,
};
