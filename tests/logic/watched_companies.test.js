const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeCompany, matchWatchedCompany, isWatchedTechTitle, watchedSeniority, isWatchedLocation, applyWatched,
} = require('../../n8n/logic/watched_companies.js');
const { classifyListing } = require('../../n8n/logic/job_targeting.js');

// Extrait de la table telle que l'importe scripts/import_watched_companies.py.
const watched = [
  { id: 1, name: 'Nestlé', aliases: ['Nestlé', 'Société des Produits Nestlé'], commune: 'Vevey', zone: 1, priority: 'A' },
  { id: 2, name: 'Nespresso', aliases: ['Nespresso', 'Nestlé Nespresso'], commune: 'La Tour-de-Peilz', zone: 1, priority: 'A' },
  { id: 3, name: 'ELCA', aliases: ['ELCA', 'Elca informatique', 'ELCA Cloud Services'], commune: 'Lausanne', zone: 3 },
  { id: 4, name: 'API SA', aliases: ['API'], commune: 'Lausanne', zone: 3 },
  { id: 5, name: 'Liip', aliases: ['Liip'], commune: 'Lausanne', zone: 3 },
  { id: 6, name: 'Vaudoise Assurances', aliases: ['Vaudoise Assurances', 'Vaudoise Générale'], commune: 'Lausanne', zone: 3 },
  { id: 7, name: 'Banque Cantonale Vaudoise', aliases: ['Banque Cantonale Vaudoise', 'BCV'], commune: 'Lausanne', zone: 3 },
  { id: 8, name: 'Alstom', aliases: ['Alstom'], commune: 'Villeneuve', zone: 1, priority: 'B' },
  { id: 9, name: 'Itecor', aliases: ['Itecor'], commune: 'Vevey', zone: 1, priority: 'A' },
  { id: 10, name: 'Holdigaz', aliases: ['Holdigaz', 'Holdiprestations'], commune: 'Vevey', zone: 1, priority: 'A' },
  { id: 11, name: 'Ville de Lausanne', aliases: ['Ville de Lausanne'], commune: 'Lausanne', zone: 3 },
  { id: 12, name: 'Collective', aliases: [], commune: 'Montreux', zone: 1, priority: 'B' },
  { id: 13, name: 'Hôpital Riviera-Chablais', aliases: ['Hôpital Riviera-Chablais', 'HRC'], commune: 'Rennaz', zone: 1, priority: 'B' },
];
const profile = {
  keywords: ['junior data engineer', 'junior data analyst', 'junior software engineer'],
  locations: ['Genève', 'Lausanne', 'Vevey', 'Montreux', 'Prilly'],
};
const name = (company) => (matchWatchedCompany(company, watched) || {}).name || null;

test('normalizeCompany drops accents, punctuation and legal forms', () => {
  assert.equal(normalizeCompany('Nestlé Suisse S.A.'), 'nestle suisse');
  assert.equal(normalizeCompany('Itecor Suisse SA'), 'itecor suisse');
  assert.equal(normalizeCompany('L\'usine Web Sàrl'), 'l usine web');
  assert.equal(normalizeCompany('Talan Suisse S.à r.l.'), 'talan suisse');
  assert.equal(normalizeCompany('ALSTOM Schweiz AG'), 'alstom schweiz');
});

test('matches the employer names actually published on jobup.ch / jobs.ch', () => {
  assert.equal(name('Elca informatique SA'), 'ELCA');
  assert.equal(name('ELCA Cloud Services SA'), 'ELCA');
  assert.equal(name('Itecor Suisse SA'), 'Itecor');
  assert.equal(name('Banque Cantonale Vaudoise'), 'Banque Cantonale Vaudoise');
  assert.equal(name('Vaudoise Assurances'), 'Vaudoise Assurances');
  assert.equal(name('Holdiprestations SA'), 'Holdigaz');
  assert.equal(name('Nestlé Suisse SA'), 'Nestlé');
  assert.equal(name('Alstom Schweiz AG'), 'Alstom');
  assert.equal(name('API SA'), 'API SA');
  assert.equal(name('Liip AG'), 'Liip');
  assert.equal(name('HRC'), 'Hôpital Riviera-Chablais');
  assert.equal(name("Ville de Lausanne - Logement, environnement et architecture - Service d'organisation et d'informatique"),
    'Ville de Lausanne');
});

test('the longest alias wins: Nestlé Nespresso is Nespresso, not Nestlé', () => {
  assert.equal(name('Nestlé Nespresso SA'), 'Nespresso');
});

test('no false positives on short or shared names', () => {
  assert.equal(name('API Swiss Engineering SA'), null); // "API" doit être le nom entier
  assert.equal(name('Apidae Software'), null);
  assert.equal(name('Liipa Consulting'), null);
  assert.equal(name('Liip Partner Network'), null);
  assert.equal(name('Banque Cantonale Vaudoise'), 'Banque Cantonale Vaudoise'); // pas Vaudoise Assurances
  assert.equal(name('Caisse Vaudoise'), null);
  assert.equal(name('Telcar Elca SA'), null); // l'alias doit être au début
  assert.equal(name('HRC Consulting'), null);
  assert.equal(name('Collective Minds'), null); // nom générique : aucun alias
  assert.equal(name(''), null);
  assert.equal(name(null), null);
});

test('broad tech filter: IT, data, dev, systems, network, support, automation', () => {
  for (const title of [
    'Technicien·ne Support IT N1/N2 - CDI 100%', 'Administrateur Systèmes Microsoft - MECM / SCCM (f/m/d)',
    'Ingénieur Réseaux N2 – Cisco (H/F)', 'Data Analyst', 'Data Scientist', 'Développeur·se IA – Job étudiant à 70 %',
    'Informaticien de gestion', 'Spécialiste BI / Power BI', 'Ingénieur Systèmes Logistiques', 'Cloud Engineer Compute',
    'Business Analyst IT', 'Automation Engineer (RPA)', 'Cybersecurity Intern', 'Ingénieur de tests logiciels',
    'Consultant SAP FI', 'Application Support Analyst', 'Machine Learning Engineer', 'Product Owner Data',
    'Ingénieur-e Systèmes Logistiques', 'Gestionnaire ERP', 'Founding Product Engineer', 'Founding Engineer', 'QA Engineer', 'Software QA Analyst', 'Ingénieur / Ingénieure IAM/IGA', 'Computer Vision Engineer',
  ]) {
    assert.equal(isWatchedTechTitle(title), true, title);
  }
});

test('broad tech filter rejects non-IT titles, sales "developer" titles and apprenticeships', () => {
  for (const title of [
    'Conseiller / Conseillère (h/f/x) - 100%', 'Technicien réseau gaz', 'Business Developer Suisse romande',
    'Assistant(e) bilingue', 'Monteur électricien', 'Apprenti·e informaticien·ne CFC', 'Vendeur Salt Mobile',
    'Make it happen: Sales Representative', 'Lingère', 'Application Specialist Ultrasound',
    'Internship - QA Qualification&Validation (all genders)',
  ]) {
    assert.equal(isWatchedTechTitle(title), false, title);
  }
});

test('seniority: confirmed roles are kept, senior/lead/head/manager/director are not', () => {
  assert.equal(watchedSeniority('Développeur Java confirmé'), 'unspecified');
  assert.equal(watchedSeniority('Ingénieur DevOps expérimenté'), 'unspecified');
  assert.equal(watchedSeniority('Data Engineer'), 'unspecified');
  assert.equal(watchedSeniority('Stagiaire en analyse de données IT'), 'junior');
  assert.equal(watchedSeniority('Junior Project Manager IT'), 'junior');
  for (const title of ['Senior Full-Stack Software Engineer', 'Tech Lead Android', 'Head of Data', 'IT Manager',
    'Directeur des systèmes d\'information', 'Responsable IT', 'Group Leader Bioinformatics & Data Analytics']) {
    assert.equal(watchedSeniority(title), 'senior', title);
  }
});

test('portal locations need a romand canton, a profile city or a watched commune', () => {
  const communes = watched.map((w) => w.commune);
  assert.equal(isWatchedLocation('Lausanne, Switzerland', profile, communes, true), true);
  assert.equal(isWatchedLocation('Villeneuve', profile, communes, true), true);
  assert.equal(isWatchedLocation('Rennaz, VD', profile, communes, true), true);
  assert.equal(isWatchedLocation('Remote', profile, communes, true), false);
  assert.equal(isWatchedLocation('Remote - Europe Timezone', profile, communes, true), false);
  assert.equal(isWatchedLocation('Zurich, Switzerland', profile, communes, true), false);
  assert.equal(isWatchedLocation('', profile, communes, true), false);
  // Hors portail, règle habituelle : pays seul ou lieu vide = bénéfice du doute.
  assert.equal(isWatchedLocation('Switzerland', profile, communes, false), true);
});

const run = (listing) => applyWatched(listing, classifyListing(listing, profile), watched, profile);

test('a watched company IT job outside the profile is kept and tagged', () => {
  const r = run({ title: 'Ingénieur Réseaux N2 – Cisco', company: 'Elca informatique SA', location: 'Pully, VD' });
  assert.equal(r.matchCategory, 'secondary');
  assert.deepEqual(r.keywordsMatched, ['entreprise suivie']);
  assert.deepEqual(r.watched, { id: 3, name: 'ELCA', priority: null, zone: 3, kind: 'suivie' });
});

test('a profile match from a watched company keeps its profile score and gets the tag', () => {
  const r = run({ title: 'Junior Data Engineer', company: 'Itecor Suisse SA', location: 'Vevey' });
  assert.equal(r.matchCategory, 'primary');
  assert.deepEqual(r.keywordsMatched, ['junior data engineer']);
  assert.equal(r.watched.name, 'Itecor');
});

test('watched company: senior and non-IT jobs stay excluded, other companies are untouched', () => {
  assert.equal(run({ title: 'Senior Data Engineer', company: 'ELCA', location: 'Lausanne' }).matchCategory, 'excluded');
  assert.equal(run({ title: 'Conseiller en assurances', company: 'Vaudoise Assurances', location: 'Morges' }).matchCategory, 'excluded');
  const other = run({ title: 'Ingénieur Réseaux N2', company: 'FHVi', location: 'Prilly' });
  assert.equal(other.matchCategory, 'excluded');
  assert.equal(other.watched, null);
});

test('portal jobs outside Suisse romande are excluded even when the profile would keep them', () => {
  const remote = { title: 'Software Engineer', company: 'Alstom', location: 'Remote', raw_extra: { portal: true } };
  assert.equal(classifyListing(remote, profile).matchCategory, 'secondary'); // bénéfice du doute du profil
  assert.equal(run(remote).matchCategory, 'excluded');
  const local = { title: 'Software Engineer', company: 'Alstom', location: 'Villeneuve, CH', raw_extra: { portal: true } };
  assert.equal(run(local).matchCategory, 'secondary');
  assert.equal(run(local).watched.name, 'Alstom');
});

test('digest order: priority A, B, C, none, then zone, then company', () => {
  const { sortWatchedOffers } = require('../../n8n/logic/watched_companies.js');
  const row = (n, priority, zone) => ({ title: n, raw_extra: { watched: { name: n, priority, zone } } });
  const sorted = sortWatchedOffers([row('Unit8', null, 3), row('Alstom', 'B', 1), row('Tetra Pak', null, 2),
    row('Nestlé', 'A', 1), row('ELCA', null, 3), row('Itecor', 'A', 1)]);
  assert.deepEqual(sorted.map((r) => r.title), ['Itecor', 'Nestlé', 'Alstom', 'Tetra Pak', 'ELCA', 'Unit8']);
});

test('startups flagged by their source go to the Startups section, Romandie first', () => {
  const geneva = run({ title: 'Founding AI Engineer', company: 'Aldine', location: 'Geneva, Switzerland',
    raw_extra: { startup: true } });
  assert.equal(geneva.matchCategory, 'secondary');
  assert.deepEqual(geneva.watched, { id: null, name: 'Aldine', priority: null, zone: null, kind: 'startup', romandie: true });
  const zurich = run({ title: 'Security & ML Engineer (Early Team)', company: 'MB Cyber Security',
    location: 'Zurich, Switzerland', raw_extra: { startup: true } });
  assert.equal(zurich.matchCategory, 'secondary'); // toute la Suisse pour les startups
  assert.equal(zurich.watched.romandie, false);
  for (const title of ['Tech Co-Founder / CTO', 'Business Co-Founder / CEO', 'Senior Backend Engineer', 'Powertrain Engineer']) {
    assert.equal(run({ title, company: 'X', location: 'Lausanne', raw_extra: { startup: true } }).matchCategory, 'excluded', title);
  }
  // Une startup aussi dans la liste suivie reste dans « Entreprises suivies ».
  assert.equal(run({ title: 'Data Engineer', company: 'ELCA', location: 'Lausanne', raw_extra: { startup: true } }).watched.kind, 'suivie');
  const { sortWatchedOffers } = require('../../n8n/logic/watched_companies.js');
  const rows = [zurich, geneva].map((r) => ({ raw_extra: { watched: r.watched } }));
  assert.deepEqual(sortWatchedOffers(rows).map((r) => r.raw_extra.watched.name), ['Aldine', 'MB Cyber Security']);
});
