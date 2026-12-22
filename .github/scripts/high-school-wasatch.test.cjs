'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const { parseIolani, collectIolani, url } = require('./high-school-lib/high-school-iolani');
const { parseMaxPreps, WASATCH_MAXPREPS, LEGIT_TEAMS } = require('./high-school-lib/high-school-external');
const { SEEDS } = require('./high-school-lib/high-school-schedule-seeds');
const { normalizeRecord } = require('./high-school-lib/high-school-records');
const { collect } = require('./high-school-collector.cjs');

const school = 'wasatch-national';
const now = new Date('2026-12-22T10:25:22Z');
const fixture = fs.readFileSync(__dirname + '/fixtures/iolani-2026.html', 'utf8');
const id = 'iolani-2026-game-24';
// Reduced variants of the organizer's Game 24 and next-round pairings.
// Synthetic HTML, not a cached response from the scheduled request.
const pending = fixture.replace(' W13 ', ' Wasatch, UT ').replace(' W14 ', ' Father Judge, PA ');
const saved = parseIolani(pending, now).find(game => game.id === id);
const final = pending
  .replace('<link rel="canonical" href="' + url + '">', `<link href='${url}' data-id="1" rel = 'canonical' />`)
  .replace('2026 BOYS TOURNAMENT SCHEDULE', '2026&nbsp;<span>Boys</span> Tournament Schedule')
  .replace(' Wasatch, UT </h3> <h3></h3> Visitor: <h3> Father Judge, PA </h3> <h3></h3>',
    ' Wasatch, UT </h3> <h3>47</h3> Visitor: <h3> Father Judge, PA </h3> <h3>38</h3>')
  .replace(' W24 ', ' Wasatch, UT ').replace(' W23 ', ' St. Paul VI, VA ')
  .replace(' L24 ', ' Father Judge, PA ').replace(' L23 ', ' CIA Bella Vista, AZ ');

test('organizer keeps the fixture ID, Honolulu time and both sides of the semifinal', () => {
  const games = parseIolani(final, now);
  const result = games.find(game => game.id === id);
  assert.deepEqual(result, { ...saved, state: 'post', schoolScore: 47, opponentScore: 38 });
  assert.equal(normalizeRecord(result).eventId, normalizeRecord(saved).eventId);
  assert.equal(normalizeRecord(result).startsAt, '2026-12-22 06:00:00');
  assert.equal(normalizeRecord(result).players[0].state, 'missing');
  assert.equal(games.find(game => game.id === 'iolani-2026-game-32').opponent, 'St. Paul VI');
  assert.equal(games.find(game => game.id === 'iolani-2026-game-30').opponent, 'Father Judge');
  const early = parseIolani(final, new Date('2026-12-22T07:59:59Z')).find(game => game.id === id);
  assert.deepEqual(early, saved);
});

test('wrong season, identity, unresolved pages and incomplete brackets do not confirm a result', () => {
  for (const page of [
    final.replace('2026&nbsp;', '2025&nbsp;'),
    final.replace(url, url.replace('boys', 'girls')),
    final.replace('Kahuku', 'Other team'),
    final.replace('Game 24', 'Game 23'),
    '<!--' + pending + '-->',
    '<h1>Checking your browser</h1>',
  ]) assert.throws(() => parseIolani(page, now), /Iolani/);
  assert.equal(parseIolani(fixture, now).some(row => row.id === id), false);
});

test('a changed semifinal opponent preserves the pending game for review', async () => {
  const changed = final.replace(' Father Judge, PA </h3> <h3>38', ' Kahuku </h3> <h3>38');
  const logs = [];
  const games = await collectIolani(school, [{ id: 'seed', date: '2026-11-20' }], [saved],
    async () => changed, (...args) => logs.push(args), now, new Set([school + ':' + id]));
  assert.deepEqual(games.filter(game => game.id === id), [saved]);
  assert.equal(logs[0][1], 'error');
});

// The public schedule only showed the earlier Southridge result at review time.
// The MaxPreps test therefore never assumes that provider reported Game 24.
const schedule = WASATCH_MAXPREPS.url;
const team = new URL(schedule).pathname.replace(/schedule\/$/, '');
const visible = `<title>Schedule - Wasatch Academy Tigers (Mt. Pleasant, UT) Basketball 26-27</title>
  <link rel="canonical" href="${schedule}">
  <a href="${team}"><strong>Wasatch Academy Tigers</strong>Varsity Boys Basketball<span>Mt. Pleasant, UT</span></a>
  <h1>Wasatch Academy Basketball Schedule</h1><span>2026-27</span>
  <table><thead><tr><th>Date/Time</th><th>Opponent</th><th>Result</th></tr></thead>
  <tr><td><a href="/inter-state/basketball/game/southridge-beaverton-or-vs-wasatch-academy-mt-pleasant-ut/12-19-2026/?c=505ed590-6d32-467e-8edd-24313b2c14aa">12/19 3:30pm</a></td>
  <td><span class="hat">vs</span><span class="name">Southridge</span></td><td>W 63-36</td></tr></table>`;

test('only a verified varsity boys schedule can supply a Wasatch result without Next data', () => {
  const games = parseMaxPreps(school, visible, schedule);
  const legacyLayoutWithoutTeam = '<script id="__NEXT_DATA__">{"props":{"pageProps":{}}}</script>';
  assert.deepEqual(parseMaxPreps(school, legacyLayoutWithoutTeam + visible, schedule), games);
  assert.equal(games.length, 1);
  assert.deepEqual([games[0].date, games[0].opponent, games[0].schoolScore, games[0].opponentScore],
    ['2026-12-19', 'Southridge', 63, 36]);
  for (const page of [
    visible.replace('Varsity Boys', 'Junior Varsity Boys'),
    visible.replace('Varsity Boys', 'Varsity Girls'),
    visible.replace('2026-27', '2025-26'),
    visible.replace('Basketball 26-27', 'Basketball 25-26'),
    visible.replace('Academy Tigers', 'Other School'),
    visible.replace('Wasatch Academy Basketball Schedule', 'Wasatch Academy Volleyball Schedule'),
    visible.replace(schedule, schedule + 'junior-varsity/'),
    visible.replace('href="' + team + '"', 'href="/other/"'),
    visible.replace('href="/inter-state/', 'href="https://other.invalid/inter-state/'),
    '<script id="__NEXT_DATA__">{"props":{"pageProps":{"teamContext":{"data":{"level":"JV"}}}}}</script>' + visible,
    '<script id="__NEXT_DATA__">{"props":{"pageProps":{"teamContext":{}}}}</script>' + visible,
    legacyLayoutWithoutTeam + legacyLayoutWithoutTeam + visible,
    '<script id="__NEXT_DATA__">{</script>' + visible,
    '<!--' + visible + '-->',
  ]) assert.throws(() => parseMaxPreps(school, page, schedule), /identity|source URL/);
  assert.throws(() => parseMaxPreps(school, visible, schedule + 'other/'), /source URL/);
  assert.throws(() => parseMaxPreps('veritas-national', visible, schedule), /identity|source URL/);
});

test('Wasatch teamLevel is equivalent to level only when the two do not contradict', () => {
  const context = { schoolName: 'Wasatch Academy', year: '26-27', gender: 'Boys', sport: 'Basketball', teamLevel: 'Varsity' };
  const page = data => '<script id="__NEXT_DATA__">' +
    JSON.stringify({ props: { pageProps: { teamContext: { data } } } }) + '</script>' + visible;
  assert.equal(parseMaxPreps(school, page(context), schedule).length, 1);
  for (const wrong of [{ teamLevel: 'JV' }, { level: 'Junior Varsity' }, { year: '25-26' }])
    assert.throws(() => parseMaxPreps(school, page({ ...context, ...wrong }), schedule), /identity/);
});

test('postgame collection uses the organizer, keeps pending stats, and preserves the result on outage', async () => {
  const previous = { schools: [{ schoolId: school, games: [saved], mode: 'automatic', fetchedAt: now.toISOString() }] };
  const calls = [];
  const snapshot = await collect({ previous, now, postgameOnly: true, schoolIds: [school], fetchText: async source => {
    calls.push(source);
    if (source === url) return final;
    if (source === schedule) return visible;
    if (source === 'https://www.basketball.wasatchacademy.org/schedule') return '2026-27-Schedule.pdf';
    throw Error('offline');
  } });
  assert.equal(calls.filter(source => source === url).length, 1);
  const games = snapshot.schools.find(s => s.schoolId === school).games;
  assert.equal(games.filter(row => row.id === id).length, 1);
  const result = games.find(row => row.id === id);
  assert.deepEqual([result.schoolScore, result.opponentScore], [47, 38]);
  assert.equal(normalizeRecord(result).players[0].state, 'missing');
  const retry = await collect({ previous: snapshot, now: new Date('2026-12-22T12:10:00Z'), postgameOnly: true,
    schoolIds: [school], fetchText: async () => { throw Error('offline'); } });
  assert.deepEqual(retry.schools.find(s => s.schoolId === school).games.find(row => row.id === id), result);
});

const completedSeeds = SEEDS.filter(g => g.schoolId === school && g.date < '2026-12-20')
  .map(g => ({ ...g, state: 'post', schoolScore: g.localTime ? 80 : 58, opponentScore: g.localTime ? 35 : 64 }));
const southridge = { ...parseIolani(pending, now).find(g => g.id === 'iolani-2026-game-13'),
  state: 'post', schoolScore: 63, opponentScore: 36 };
const teamPage = 'https://legitgm.com/stats/team?team=' + LEGIT_TEAMS[school].id;
const gamePath = '/stats/game/00000000-0000-0000-0000-000000000001';
async function probe(at, games, { targeted = false, bracket } = {}) {
  const clock = new Date(at);
  const calls = [];
  const previous = { schools: [{ schoolId: school, games, mode: 'automatic', fetchedAt: clock.toISOString() }] };
  const snapshot = await collect({ now: clock, previous,
    ...(targeted ? { postgameOnly: true, schoolIds: [school] } : {}),
    fetchText: async source => {
      calls.push(source);
      if (source === url && bracket) return bracket;
      if (source === 'https://www.basketball.wasatchacademy.org/schedule') return '2026-27-Schedule.pdf';
      if (source === teamPage) return '<a href="' + gamePath + '">Box</a>';
      throw Error('HTTP 403');
    },
  });
  const count = address => calls.filter(source => source === address).length;
  assert.equal(count('https://legitgm.com' + gamePath + '/print'), count(teamPage));
  return { games: snapshot.schools.find(entry => entry.schoolId === school)?.games,
    requests: { scores: count(schedule), stats: count(teamPage) } };
}

test('published seed and bracket finals do not trigger MaxPreps, missing player stats still get checked', async () => {
  const history = [...completedSeeds, southridge, saved];
  const resolved = await probe(now, history, { targeted: true, bracket: final });
  assert.deepEqual(resolved.requests, { scores: 0, stats: 1 });
  for (const row of [...completedSeeds, southridge, saved])
    assert.equal(resolved.games.find(g => g.id === row.id)?.state, 'post');
  const unfinished = await probe(now, history, { targeted: true, bracket: pending });
  assert.deepEqual(unfinished.requests, { scores: 1, stats: 1 });
  assert.equal(unfinished.games.find(g => g.id === id)?.state, 'pre');
  const outage = await probe(now, history, { targeted: true });
  assert.deepEqual(outage.requests, { scores: 1, stats: 1 });
  assert.equal(outage.games.find(g => g.id === id)?.state, 'pre');
});

test('skip unused team pages and respect a Denver evening tipoff across UTC midnight', async () => {
  const history = completedSeeds.slice(0, 1);
  assert.deepEqual((await probe('2026-12-09T01:59:59Z', history)).requests, { scores: 0, stats: 0 });
  assert.deepEqual((await probe('2026-12-09T02:00:00Z', history)).requests, { scores: 1, stats: 1 });
  assert.deepEqual((await probe('2026-12-29T02:00:00Z', completedSeeds)).requests, { scores: 0, stats: 0 });
});

test('unknown tips and older unresolved scores remain eligible, including missing history', async () => {
  assert.deepEqual((await probe('2026-11-20T01:00:00Z', [])).requests, { scores: 1, stats: 1 });
  assert.deepEqual((await probe('2026-12-29T02:00:00Z', completedSeeds.slice(1))).requests, { scores: 1, stats: 0 });
  const different = [{ ...completedSeeds[0], opponent: 'Other school' }, completedSeeds[1]];
  assert.equal((await probe('2026-12-29T02:00:00Z', different)).requests.scores, 1);
});

test('keep the final due stats check even when the local date is eight UTC dates ago', async () => {
  const known = await probe('2026-12-16T02:00:00Z', completedSeeds, { targeted: true });
  const unknown = await probe('2026-11-28T05:00:00Z', completedSeeds.slice(0, 1), { targeted: true });
  for (const result of [known, unknown]) assert.deepEqual(result.requests, { scores: 0, stats: 1 });
});
