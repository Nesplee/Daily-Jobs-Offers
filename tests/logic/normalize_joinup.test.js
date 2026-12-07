const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJoinupPage } = require('../../n8n/logic/normalize_joinup.js');

// Forme réelle de https://joinup.ch/jobs (07.12.2026) : l'état react-query est
// découpé en chaînes JS dans des appels self.__next_f.push([1, "..."]).
const job = {
  id: '617a0c5f', title: 'Founding AI Engineer', locationLabel: 'Geneva, Switzerland', workMode: 'onsite',
  jobType: 'Full-time', publishedAt: '2026-11-27T10:55:57.728Z', company: 'Aldine', startupSlug: 'aldine',
  startupIndustry: 'SaaS', startupStage: 'Pre-Seed', expertiseTags: ['Backend'],
};
const remote = { id: 'b89a', title: 'Tech Co-Founder / CTO', locationLabel: null, workMode: 'remote',
  publishedAt: '2026-12-07T10:55:57.728Z', company: 'Eksplor', expertiseTags: ['Backend'] };
const state = '21:["$","$L2b",null,{"state":{"mutations":[],"queries":[{"dehydratedAt":1,"state":{"data":{"json":{"pages":[['
  + JSON.stringify(job) + ',' + JSON.stringify(remote) + ']],"pageParams":[null]}}},"queryKey":[["joblistings","getAll"],{"input":{"limit":20},"type":"infinite"}]}]}}]\n';
const push = (s) => '<script>self.__next_f.push([1,' + JSON.stringify(s) + '])</script>';
// L'état est coupé en deux morceaux, comme sur le site.
const page = '<html>' + push('1:"$Sreact.fragment"\n') + push(state.slice(0, 120)) + push(state.slice(120)) + '</html>';

test('reads the embedded job list across several push() chunks', () => {
  const r = parseJoinupPage(page);
  assert.equal(r.ok, true);
  assert.deepEqual(r.jobs[0], {
    source: 'joinup.ch', source_id: '617a0c5f', title: 'Founding AI Engineer', company: 'Aldine',
    url: 'https://joinup.ch/jobs/617a0c5f', location: 'Geneva, Switzerland', posted_at: '2026-11-27',
    raw_extra: { startup: true, startup_stage: 'Pre-Seed', startup_industry: 'SaaS', job_type: 'Full-time',
      workplace: 'onsite', tags: ['Backend'] },
  });
  assert.equal(r.jobs[1].location, 'Remote (Suisse)');
});

test('a page without the job list is an error, not zero offers', () => {
  assert.equal(parseJoinupPage('<html>Blocked</html>').ok, false);
  assert.equal(parseJoinupPage(push('21:["$","div",null,{"state":{"mutations":[],"queries":[]}}]')).ok, false);
  assert.equal(parseJoinupPage(null).ok, false);
});
