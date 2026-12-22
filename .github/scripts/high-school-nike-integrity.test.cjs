'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { collect } = require('./high-school-collector.cjs');
const { SEEDS } = require('./high-school-lib/high-school-schedule-seeds');
const { NIKE_FIXTURES, NIKE_SEASON, collectNike, parseNikeFixtures } = require('./high-school-lib/high-school-nike');
const school = 'veritas-national';
const now = new Date('2026-12-17T04:31:00Z');
const fixture = {
  id: 'b710e837-7edb-5d0f-9058-1be0eb9a0587', seasonId: NIKE_SEASON, seasonName: '2026-27',
  a: { id: '8c2ff07e-3b47-51cf-995e-c648db83ce5a', name: 'Wasatch Academy', score: 62 },
  b: { id: '57ecec1a-9f83-57da-afc4-81d96c01e74c', name: 'Veritas Academy', score: 63 },
  date: '2027-02-14', status: 'scheduled', timeZone: 'America/Los_Angeles',
};
const seed = { ...SEEDS.find(row => row.id === 'seed2027-veritas-wasatch'), bootstrap: true };
const prior = { ...seed, sourceNativeId: 'nike-' + fixture.id, sourceUrl: NIKE_FIXTURES, timeZone: fixture.timeZone };
delete prior.bootstrap;
const past = { ...fixture, status: 'final', date: '2026-12-16', localTime: '18:20:00',
  time: '2026-12-17T02:20:00Z', hasBox: true };
const index = game => parseNikeFixtures(JSON.stringify({ defaultSeason: NIKE_SEASON, games: [game] }));

test('targeted Veritas checks keep all five upcoming Nike fixtures and both Nike-enriched seed identities', async () => {
  // Upcoming fixture IDs and opponents from the December 22 publication.
  const standalone = [
    ['a9e28215-652e-5421-a271-5bb675a4d8bd', '01-08', 'Monarch Academy'],
    ['40a92a51-e82a-5afc-a2d8-6cff3078a64f', '01-09', 'Masters Academy International'],
    ['d2b14d3b-9511-52ac-8562-3d937d38f156', '01-29', 'Oak Hill Academy'],
    ['bec08887-8403-5c68-a64e-50d5037763f9', '01-30', 'The St James'],
    ['f65325c5-06bc-5173-8fac-e04ebfe8c1cb', '02-27', 'Dream City Christian'],
  ].map(([uuid, date, opponent]) => ({ id: 'nike-' + uuid, sourceNativeId: 'nike-' + uuid,
    schoolId: school, opponent, season: 2027, date: '2027-' + date, venue: 'unknown', state: 'pre', sourceUrl: NIKE_FIXTURES }));
  const future = [...standalone, prior, { ...prior, id: 'seed2027-veritas-az-compass', opponent: 'AZ Compass',
    opponentSchoolId: undefined, date: '2027-02-12', sourceNativeId: 'nike-650af76a-6951-5688-8f2e-0dd12ac77def' }];
  const due = { id: 'tarkanian-44055249', schoolId: school, season: 2027, opponent: 'Dynamic Prep',
    date: past.date, localTime: '18:20', timeZone: past.timeZone, venue: 'neutral', state: 'post', players: [],
    schoolScore: 32, opponentScore: 54, sourceUrl: 'https://basketball.exposureevents.com/281700/veritas-academy-eybl-ca/documents/schedulestandingsbrackets?divisionteamid=5675050' };
  const previous = { schools: [{ schoolId: school, mode: 'automatic', fetchedAt: '2026-12-17T04:00:00.000Z', games: [due, ...future] }] };
  for (const offline of [false, true]) {
    const reads = [];
    const next = await collect({ previous, now, postgameOnly: true, schoolIds: [school], fetchText: async url => {
      reads.push(url);
      if (url === seed.sourceUrl) return '<html></html>';
      if (!offline && url === NIKE_FIXTURES) return JSON.stringify({ defaultSeason: NIKE_SEASON, games: [fixture] });
      throw Error('offline');
    } });
    assert.equal(reads.filter(url => url === NIKE_FIXTURES).length, 1);
    assert.ok(!reads.some(url => url.includes('/api/current/games/')));
    const rows = next.schools.find(e => e.schoolId === school).games;
    for (const expected of future) assert.deepEqual(rows.filter(row => row.id === expected.id), [expected]);
    assert.equal(rows.find(g => g.id === due.id).state, 'post');
  }
  // A seed-only response is not a fresh observation of the archived schedule.
  const old = { ...previous.schools[0], games: [due, prior] };
  const fallback = await collect({ previous: { schools: [old] }, now, postgameOnly: true, schoolIds: [school],
    fetchText: async url => {
      if (url === seed.sourceUrl) return '<html></html>';
      throw Error('offline');
    } });
  assert.equal(fallback.schools[0].fetchedAt, old.fetchedAt);
  assert.deepEqual(fallback.schools[0].games, old.games);
});

test('unavailable Nike feeds and mismatched native IDs cannot authorize a final or a box read', async () => {
  const current = { ...prior, date: past.date };
  for (const flag of ['stale', 'feedUnavailable']) {
    assert.throws(() => parseNikeFixtures(JSON.stringify({ defaultSeason: NIKE_SEASON, games: [past], [flag]: true })), /freshness/);
  }
  for (const change of [{ stale: true }, { feedUnavailable: true }, { id: '11111111-2222-3333-4444-555555555555' },
    { time: '2026-12-17T01:20:00Z' }]) {
    const warnings = [], reads = [];
    const rows = await collectNike(school, [current], [], index({ ...past, ...change }),
      url => reads.push(url), { now, onWarning: message => warnings.push(message) });
    assert.deepEqual(rows, [current]);
    assert.equal(warnings.length, 1);
    assert.deepEqual(reads, []);
  }
});

test('a matching UUID may move an upcoming seed, without reinstating a withdrawn fixture or retaining a dropped standalone', async () => {
  const moved = { ...fixture, date: '2027-02-15', localTime: '16:00:00', time: '2027-02-16T00:00:00Z' };
  const rows = await collectNike(school, [seed], [prior], index(moved), null, { now });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, prior.id);
  assert.equal(rows[0].date, moved.date);
  assert.equal(rows[0].localTime, '16:00');
  const cancelled = { ...prior, scheduleStatus: 'cancelled' };
  assert.deepEqual(await collectNike(school, [cancelled], [prior], index(moved), null, { now }), [cancelled]);
  const missing = { ...prior, id: 'nike-650af76a-6951-5688-8f2e-0dd12ac77def',
    sourceNativeId: 'nike-650af76a-6951-5688-8f2e-0dd12ac77def', date: '2027-02-03' };
  assert.ok(!(await collectNike(school, [], [missing], index(moved), null, { now })).some(row => row.id === missing.id));
});
