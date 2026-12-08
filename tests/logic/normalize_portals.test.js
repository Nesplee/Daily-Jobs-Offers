const test = require('node:test');
const assert = require('node:assert/strict');
const { portalRequestUrls, normalizePortalResponse } = require('../../n8n/logic/normalize_portals.js');

const company = (source_type, source_ref, name = 'Acme') => ({ name, source_type, source_ref });

test('builds the public endpoint of each portal', () => {
  assert.deepEqual(portalRequestUrls(company('lever', 'swissborg')), ['https://api.lever.co/v0/postings/swissborg?mode=json']);
  assert.deepEqual(portalRequestUrls(company('workable', 'unit8')), ['https://apply.workable.com/api/v1/widget/accounts/unit8?details=true']);
  assert.deepEqual(portalRequestUrls(company('ashby', 'adaptyv')), ['https://api.ashbyhq.com/posting-api/job-board/adaptyv']);
  assert.deepEqual(portalRequestUrls(company('greenhouse', 'speechify')), ['https://boards-api.greenhouse.io/v1/boards/speechify/jobs']);
  assert.deepEqual(portalRequestUrls(company('teamtailor', 'https://jobs.liip.ch/')), [
    'https://jobs.liip.ch/jobs.rss', 'https://jobs.liip.ch/jobs.rss?offset=100', 'https://jobs.liip.ch/jobs.rss?offset=200']);
  const feed = 'https://jobsearch.alstom.com/services/rss/job/?locale=fr_FR&keywords=(Switzerland)';
  assert.deepEqual(portalRequestUrls(company('successfactors', feed)), [feed]);
  assert.deepEqual(portalRequestUrls(company('jobcloud', null)), []);
});

test('Lever: one posting per entry, all locations, description kept', () => {
  const body = JSON.stringify([{
    id: 'f886', text: 'Cybersecurity Intern', hostedUrl: 'https://jobs.lever.co/swissborg/f886',
    categories: { location: 'Lausanne', allLocations: ['Lausanne'] }, createdAt: 1795600012447,
    descriptionPlain: 'Join   our team',
  }]);
  const r = normalizePortalResponse(company('lever', 'swissborg', 'SwissBorg'), body);
  assert.equal(r.ok, true);
  assert.deepEqual(r.jobs[0], {
    source: 'lever.co', source_id: 'swissborg:f886', title: 'Cybersecurity Intern', company: 'SwissBorg',
    url: 'https://jobs.lever.co/swissborg/f886', location: 'Lausanne', posted_at: '2026-11-25',
    raw_extra: { portal: true, description: 'Join our team' },
  });
});

test('Workable: one row per location of the same offer is merged', () => {
  const job = { title: 'Data Engineer', shortcode: 'AB12', url: 'https://apply.workable.com/j/AB12', published_on: '2026-11-06' };
  const body = JSON.stringify({ name: 'Unit8 SA', jobs: [
    { ...job, city: 'Zürich', country: 'Switzerland' },
    { ...job, city: 'Lausanne', country: 'Switzerland' },
  ] });
  const r = normalizePortalResponse(company('workable', 'unit8', 'Unit8'), body);
  assert.equal(r.jobs.length, 1);
  assert.equal(r.jobs[0].location, 'Zürich, Switzerland / Lausanne, Switzerland');
  assert.equal(r.jobs[0].source_id, 'unit8:AB12');
  assert.deepEqual(r.jobs[0].raw_extra, { portal: true });
});

test('Ashby skips unlisted jobs; Greenhouse reads location.name', () => {
  const ashby = JSON.stringify({ jobs: [
    { id: 'a1', title: 'Software Engineer, Product', location: 'Lausanne', secondaryLocations: [{ location: 'Remote' }],
      jobUrl: 'https://jobs.ashbyhq.com/adaptyv/a1', publishedAt: '2026-10-12T15:18:08.829+00:00', isListed: true },
    { id: 'a2', title: 'Hidden', location: 'Lausanne', jobUrl: 'https://x/a2', isListed: false },
  ] });
  const a = normalizePortalResponse(company('ashby', 'adaptyv'), ashby);
  assert.deepEqual(a.jobs.map((j) => [j.source_id, j.location]), [['adaptyv:a1', 'Lausanne / Remote']]);
  const gh = JSON.stringify({ jobs: [{ id: 6229014004, title: 'Tech Lead, Android', location: { name: 'Lausanne, Switzerland' },
    absolute_url: 'https://job-boards.greenhouse.io/speechify/jobs/6229014004', first_published: '2026-10-19T22:57:48-04:00' }] });
  const g = normalizePortalResponse(company('greenhouse', 'speechify'), gh);
  assert.equal(g.jobs[0].source_id, 'speechify:6229014004');
  assert.equal(g.jobs[0].location, 'Lausanne, Switzerland');
  assert.equal(g.jobs[0].posted_at, '2026-10-20');
});

test('Teamtailor RSS: guid as id, tt:location city and country', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:tt="https://teamtailor.com/locations"><channel><title>Corintis</title>
    <item><title>Firmware Engineer</title><description>&lt;p&gt;About &amp;amp; us&lt;/p&gt;</description>
    <pubDate>Mon, 07 Dec 2026 10:42:46 +0100</pubDate><link>https://careers.corintis.com/jobs/1-firmware</link>
    <remoteStatus>onsite</remoteStatus><guid>8870249f</guid>
    <tt:locations><tt:location><tt:name>Lausanne</tt:name><tt:city>Lausanne</tt:city><tt:country>Switzerland</tt:country></tt:location></tt:locations>
    </item></channel></rss>`;
  const r = normalizePortalResponse(company('teamtailor', 'https://careers.corintis.com', 'Corintis'), rss);
  assert.deepEqual(r.jobs[0], {
    source: 'teamtailor.com', source_id: 'careers.corintis.com:8870249f', title: 'Firmware Engineer', company: 'Corintis',
    url: 'https://careers.corintis.com/jobs/1-firmware', location: 'Lausanne, Switzerland', posted_at: '2026-12-07',
    raw_extra: { portal: true, description: 'About & us' },
  });
});

test('SuccessFactors RSS: place from the title, numeric id, "no jobs" placeholder ignored', () => {
  const rss = `<rss version='2.0'><channel>
    <item><title><![CDATA[Software Engineer (Villeneuve, CH)]]></title><description><![CDATA[<p>Hi</p>]]></description>
    <link>https://jobsearch.alstom.com/job/Villeneuve-Software-Engineer/1442371733/?feedId=1</link><pubDate>Thu, 03 Dec 2026 00:00:00 GMT</pubDate></item>
    <item><title>No jobs currently available - Check out our other opportunities.</title><link>https://jobs.tetrapak.com</link><guid>0</guid></item>
    </channel></rss>`;
  const feed = 'https://jobsearch.alstom.com/services/rss/job/?locale=fr_FR&keywords=(Switzerland)';
  const r = normalizePortalResponse(company('successfactors', feed, 'Alstom'), rss);
  assert.equal(r.jobs.length, 1);
  assert.equal(r.jobs[0].source_id, 'jobsearch.alstom.com:1442371733');
  assert.equal(r.jobs[0].title, 'Software Engineer');
  assert.equal(r.jobs[0].location, 'Villeneuve, CH');
  assert.equal(r.jobs[0].url, 'https://jobsearch.alstom.com/job/Villeneuve-Software-Engineer/1442371733/');
});

test('an error page or unexpected shape is reported, not read as zero offers', () => {
  for (const [type, body] of [['lever', '<html>429 Too Many Requests</html>'], ['lever', '{"ok":false}'],
    ['workable', '[]'], ['teamtailor', '<html></html>'], ['successfactors', ''], ['greenhouse', 'null']]) {
    const r = normalizePortalResponse(company(type, 'x'), body);
    assert.equal(r.ok, false, type + ' ' + body);
    assert.match(r.error, /réponse inattendue/);
  }
  assert.equal(normalizePortalResponse(company('lever', 'x'), '[]').ok, true); // aucune offre ouverte : pas une panne
});

test('Phenom (Merck): jobs embedded in the search page, three pages, detail URL from the job id', () => {
  const ref = 'https://careers.merckgroup.com/global/en/search-results?keywords=Corsier-sur-Vevey';
  assert.deepEqual(portalRequestUrls(company('phenom', ref)), [ref, ref + '&from=10', ref + '&from=20']);
  const ddo = (totalHits, jobs) => '<script>phApp.ddo = ' + JSON.stringify({ eagerLoadRefineSearch: { totalHits, hits: jobs.length,
    data: { jobs } } }) + '; phApp.x = 1;</script>';
  const job = { jobId: '306497', title: 'Internship in Quality Team - AI Projects - All Genders',
    cityStateCountry: 'Corsier-sur-Vevey, Vaud, Switzerland', postedDate: '2026-12-01T00:00:00.000+0000',
    descriptionTeaser: 'We are seeking an intern {with braces}' };
  const r = normalizePortalResponse(company('phenom', ref, 'Merck'), ddo(13, [job]));
  assert.deepEqual(r.jobs[0], {
    source: 'phenompeople.com', source_id: 'careers.merckgroup.com:306497', title: job.title, company: 'Merck',
    url: 'https://careers.merckgroup.com/global/en/job/306497', location: 'Corsier-sur-Vevey, Vaud, Switzerland',
    posted_at: '2026-12-01', raw_extra: { portal: true, description: 'We are seeking an intern {with braces}' },
  });
  const truncated = normalizePortalResponse(company('phenom', ref, 'Merck'), ddo(31, [job]));
  assert.equal(truncated.ok, false);
  assert.match(truncated.error, /pagination tronquée : 31 offres, 30 lues/);
  assert.equal(normalizePortalResponse(company('phenom', ref), '<html>blocked</html>').ok, false);
});

test('Teamtailor: a full last page raises "pagination tronquée" and keeps its jobs', () => {
  const rss = (n) => '<rss>' + Array.from({ length: n }, (_, i) => `<item><guid>g${i}</guid><title>T</title><link>https://x/${i}</link></item>`).join('') + '</rss>';
  const c = company('teamtailor', 'https://jobs.smile.eu');
  const [first, , last] = portalRequestUrls(c);
  assert.equal(normalizePortalResponse(c, rss(100), first).ok, true);
  assert.equal(normalizePortalResponse(c, rss(12), last).ok, true);
  const full = normalizePortalResponse(c, rss(100), last);
  assert.equal(full.ok, false);
  assert.match(full.error, /pagination tronquée/);
  assert.equal(full.jobs.length, 100);
});

test('full descriptions from the APIs are kept; a Phenom teaser is not a full one', () => {
  const text = 'x'.repeat(5000);
  const lever = normalizePortalResponse(company('lever', 'a'), JSON.stringify([{ id: '1', text: 'Dev', hostedUrl: 'u',
    lists: [{ text: 'You will:', content: '<li>' + text + '</li>' }] }]));
  assert.equal(lever.jobs[0].raw_extra.description.length, 3000);
  assert.ok(lever.jobs[0].raw_extra.description_full.includes('You will:'));
  assert.ok(lever.jobs[0].raw_extra.description_full.length > 5000);
  const workable = normalizePortalResponse(company('workable', 'a'), JSON.stringify({ jobs: [
    { shortcode: 's', title: 'Dev', url: 'u', description: '<p>' + text + '</p>' }] }));
  assert.equal(workable.jobs[0].raw_extra.description_full, text);
  const phenom = normalizePortalResponse(company('phenom', 'https://c/search-results?k=1'), 'phApp.ddo = ' + JSON.stringify(
    { eagerLoadRefineSearch: { totalHits: 1, data: { jobs: [{ jobId: '1', title: 'Dev', descriptionTeaser: text }] } } }) + ';');
  assert.equal(phenom.jobs[0].raw_extra.description_full, undefined);
});
