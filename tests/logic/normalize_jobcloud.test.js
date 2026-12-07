const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJobcloudPage, normalizeJobcloudListing, jsonObjectAt } = require('../../n8n/logic/normalize_jobcloud.js');

// Forme réelle d'une page de résultats (jobup.ch, 07.12.2026), réduite à l'utile.
const state = {
  auth: { notLoggedInUser: null },
  vacancy: {
    query: { term: '', categoryIds: ['702'] },
    results: {
      main: {
        meta: { numPages: 7, totalHits: 136, baseOptions: { rows: 20 } },
        results: [
          {
            id: '1bb13eea-3cbf-4874-8619-dd11496c1edf',
            title: 'Ingénieur en automatisation de tests',
            company: { id: 'c1', name: 'Itecor Suisse SA' },
            place: 'Lausanne',
            locations: [{ cantonCode: 'VD', city: 'Lausanne', countryCode: 'CH' }],
            initialPublicationDate: '2026-11-23T08:30:45+00:00',
            publicationDate: '2026-12-01T09:30:45+01:00',
          },
          {
            id: 'ff5d5cbc-4241-4a84-96ff-b68b8229a48a',
            title: 'Ingénieur Réseaux N2 – Cisco (H/F) {"x"}',
            company: { name: 'FHVi (Fédération des hôpitaux vaudois informatique)' },
            place: 'Rennaz',
            locations: [{ cantonCode: 'VD', city: 'Rennaz' }],
            publicationDate: '2026-12-04T10:00:00+01:00',
          },
        ],
      },
    },
  },
};
const page = (obj) => '<html><script>window.__CONFIG__ = {"a":1};\n      __INIT__ = '
  + JSON.stringify(obj) + ';\n      __LOAD_LAZY__ = false;</script></html>';

test('jsonObjectAt stops at the matching brace, ignoring braces inside strings', () => {
  assert.equal(jsonObjectAt('x = {"a":"}{","b":{"c":1}}; y', 4), '{"a":"}{","b":{"c":1}}');
  assert.equal(jsonObjectAt('x = {"a":1', 4), null);
});

test('reads offers, pagination and canton from the __INIT__ state', () => {
  const r = parseJobcloudPage(page(state), 'jobup.ch');
  assert.equal(r.ok, true);
  assert.equal(r.numPages, 7);
  assert.equal(r.totalHits, 136);
  assert.deepEqual(r.jobs[0], {
    id: '1bb13eea-3cbf-4874-8619-dd11496c1edf',
    title: 'Ingénieur en automatisation de tests',
    company: 'Itecor Suisse SA',
    url: 'https://www.jobup.ch/fr/emplois/detail/1bb13eea-3cbf-4874-8619-dd11496c1edf/',
    location: 'Lausanne, VD',
    postedDate: '2026-11-23',
  });
  assert.equal(r.jobs[1].location, 'Rennaz, VD');
  assert.equal(r.jobs[1].title, 'Ingénieur Réseaux N2 – Cisco (H/F) {"x"}');
});

test('jobs.ch keeps the detail URL format already stored in job_listings', () => {
  const r = parseJobcloudPage(page(state), 'jobs.ch');
  assert.equal(r.jobs[0].url, 'https://www.jobs.ch/en/vacancies/detail/1bb13eea-3cbf-4874-8619-dd11496c1edf/');
});

test('a search without results is ok, a changed page is an error, not a silent zero', () => {
  const empty = parseJobcloudPage(page({ vacancy: { results: {} } }), 'jobup.ch');
  assert.deepEqual(empty, { ok: true, jobs: [], numPages: 0, totalHits: 0 });
  assert.equal(parseJobcloudPage('<html>Access denied</html>', 'jobup.ch').ok, false);
  assert.equal(parseJobcloudPage(page({ other: 1 }), 'jobup.ch').ok, false);
  assert.equal(parseJobcloudPage(page({ vacancy: { results: { main: { meta: {} } } } }), 'jobup.ch').ok, false);
  assert.equal(parseJobcloudPage(null, 'jobs.ch').ok, false);
});

test('normalized listing has no null description that would overwrite a stored one', () => {
  const [job] = parseJobcloudPage(page(state), 'jobup.ch').jobs;
  const listing = normalizeJobcloudListing(job, 'jobup.ch');
  assert.equal(listing.source, 'jobup.ch');
  assert.equal(listing.source_id, job.id);
  assert.equal(listing.posted_at, '2026-11-23');
  assert.deepEqual(listing.raw_extra, {});
});
