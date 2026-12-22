'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { collect, dueSchools, publishSchool } = require('./high-school-collector.cjs');
const { normalizeRecord } = require('./high-school-lib/high-school-records');
const { validateSnapshot } = require('./high-school-lib/high-school-snapshot');

// The two conflicting entries from data/high-school-2026-27.json at 8c9b455fd.
// Keep this regression independent of the periodically updated live snapshot.
const schoolId = 'notre-dame-prep-ny';
const now = new Date('2026-12-22T18:16:00Z');
const fetchedAt = '2026-12-22T07:58:34.051Z';
const root = 'https://www.neprepbasketball.net/team/272487/';
const shared = { schoolId, season: 2027, date: '2026-12-20', venue: 'neutral', timeZone: 'America/New_York' };
const basket = { ...shared, id: 'basketbull-43456957', opponent: 'St. Thomas More Prep', localTime: '13:15',
  location: 'BasketBull HoopsFest, University of Saint Joseph, West Hartford, CT', state: 'pre',
  sourceUrl: 'https://basketball.exposureevents.com/272953/notre-dame-ny/documents/schedulestandingsbrackets?divisionteamid=5626819&divisionid=1461272' };
const native = { ...shared, id: 'neprep-10124852', sourceNativeId: 'neprep-10124852',
  opponent: 'St Thomas More Prep (CT)', location: 'St Joes U', state: 'pre', sourceUrl: root + 'schedule' };
const final = { ...native, state: 'post', sourceUrl: root + 'games', schoolScore: 79, opponentScore: 69, players: [] };
const entry = (...games) => ({ schoolId, mode: 'automatic', fetchedAt, games });
const original = entry(final, basket);
const merged = { ...final, id: basket.id, opponent: basket.opponent, localTime: basket.localTime, location: basket.location };
const key = game => schoolId + ':' + game.id;

test('Notre Dame aliases preserve the production ID, exact tipoff, Final source and player state in either order', () => {
  for (const games of [[final, basket], [basket, final]]) {
    const prior = entry(...games);
    const retained = publishSchool(null, prior, now);
    assert.deepEqual(retained.games, [merged]);
    assert.equal(prior.games.length, 2);
    const game = normalizeRecord(retained.games[0]);
    assert.equal(game.eventId, 'official-hs-4da888c757a2878e076bc06808faea01');
    assert.equal(game.startsAt, '2026-12-20 18:15:00');
    assert.equal(game.dateKey, '2026-12-21');
    assert.equal(game.timeKnown, true);
    assert.equal(game.away.id, normalizeRecord(basket).away.id);
    assert.equal(game.home.sourceNativeId, native.id);
    assert.equal(game.players[0].state, 'missing');
  }
  assert.deepEqual(publishSchool(entry(basket), entry(final), now).games, [merged]);
  assert.deepEqual(publishSchool(entry(final), entry(basket), now).games, [merged]);
  assert.deepEqual(publishSchool(entry(merged), entry(native), now).games, [merged]);
  assert.deepEqual(publishSchool(original, entry({ ...final }), now).games, [merged]);
  assert.deepEqual(publishSchool(null, entry(final), now).games, [final]);
});

test('failed, unselected or same-time source checks must not change data under the old fetchedAt', async () => {
  assert.equal(publishSchool(original, null, now), original);
  assert.equal(publishSchool(original, entry(final), new Date(fetchedAt)), original);
  assert.equal(publishSchool(original, entry(...original.games), now), original);
  const otherDate = { ...native, id: 'neprep-900', sourceNativeId: 'neprep-900', date: '2026-12-26' };
  const copied = publishSchool(original, entry(...original.games, otherDate), now);
  assert.deepEqual(copied.games, [...original.games, otherDate]);
  const otherId = 'wasatch-national';
  const other = { ...entry({ ...basket, id: 'other-game', schoolId: otherId,
    sourceUrl: require('./high-school-lib/high-school-roster').SCHOOLS[otherId].url }), schoolId: otherId };
  const previous = { schools: [original, other], postgameChecks: {
    [key(final)]: { sourceDate: final.date, startsAt: normalizeRecord(final).startsAt, attempts: 2,
      lastCheckedAt: '2026-12-22T07:58:34.051Z' },
  } };
  for (const selected of [schoolId, otherId]) {
    const snapshot = await collect({ previous, postgameOnly: true, schoolIds: [selected], now,
      fetchText: async () => { throw Error('offline'); } });
    assert.notEqual(snapshot, previous);
    assert.equal(snapshot.schools.find(e => e.schoolId === schoolId), original);
    assert.equal(snapshot.schoolChecks[selected].status, 'source_error');
    assert.deepEqual(snapshot.postgameChecks[key(final)], previous.postgameChecks[key(final)]);
  }
});

test('an earlier native checkpoint still triggers a single school probe before canonical publication', async () => {
  const at = new Date('2026-12-23T05:30:00Z');
  const previous = { schools: [original], postgameChecks: {
    [key(basket)]: { sourceDate: basket.date, startsAt: normalizeRecord(basket).startsAt, attempts: 6,
      lastCheckedAt: '2026-12-22T18:20:00.000Z' },
    [key(final)]: { sourceDate: final.date, startsAt: normalizeRecord(final).startsAt, attempts: 5,
      lastCheckedAt: fetchedAt },
  } };
  assert.deepEqual([...dueSchools(previous, at).get(schoolId)], [key(final)]);
  const { fetchText, calls } = offline();
  const snapshot = await collect({ previous, postgameOnly: true, now: at, fetchText });
  assert.deepEqual(snapshot.schools[0].games, [merged]);
  assert.equal(snapshot.schools[0].fetchedAt, at.toISOString());
  assert.equal(calls.filter(url => url === root + 'games').length, 1);
  assert.deepEqual(Object.keys(snapshot.postgameChecks), [key(basket)]);
  assert.equal(snapshot.postgameChecks[key(basket)].lastCheckedAt, at.toISOString());
  assert.ok(dueSchools(snapshot, new Date('2026-12-23T18:16:00Z')).has(schoolId));
});

test('only an explicit final supplies a score, with no fixed winner or fabricated statistics', () => {
  const [pre] = publishSchool(null, entry(native, basket), now).games;
  assert.equal(pre.id, basket.id);
  assert.equal(pre.localTime, basket.localTime);
  assert.equal(pre.state, 'pre');
  assert.equal(pre.schoolScore, undefined);
  const players = [{ playerId: 'zhangziyi', stats: { PTS: 11, REB: 3 } }];
  const loss = { ...final, schoolScore: 56, opponentScore: 65, players };
  const first = publishSchool(entry(pre), entry(loss), now);
  assert.deepEqual(first.games, [{ ...merged, schoolScore: 56, opponentScore: 65, players }]);
  assert.deepEqual(publishSchool(first, entry(basket, native), now).games, first.games);
  assert.deepEqual(publishSchool(first, entry({ ...loss, players: [] }), now).games, first.games);
});

test('wrong team, native ID, source, date, timezone, time, court, status or a second game blocks aliasing', () => {
  for (const patch of [
    { id: 'neprep-10124853', sourceNativeId: 'neprep-10124853' }, { sourceNativeId: 'neprep-999' },
    { opponent: 'St Thomas More Prep JV (CT)' }, { opponentSchoolId: 'bella-vista' },
    { sourceUrl: root.replace('272487', '261677') + 'schedule' }, { sourceUrl: root + 'games' },
    { date: '2026-12-21' }, { timeZone: 'America/Chicago' }, { localTime: '14:15' },
    { venue: 'home' }, { location: 'Notre Dame' }, { scheduleStatus: 'postponed' },
  ]) {
    const other = { ...native, ...patch };
    assert.deepEqual(publishSchool(null, entry(basket, other), now).games, [basket, other], JSON.stringify(patch));
  }
  for (const patch of [
    { sourceUrl: root + 'schedule' }, { localTime: '12:30' }, { location: 'Elsewhere' },
    { opponent: 'St. Thomas More' }, { venue: 'unknown' }, { scheduleStatus: 'cancelled' },
  ]) {
    const other = { ...basket, ...patch };
    assert.deepEqual(publishSchool(null, entry(other, final), now).games, [other, final], JSON.stringify(patch));
  }
  const second = { ...native, id: 'neprep-10124853', sourceNativeId: 'neprep-10124853', localTime: '17:00' };
  const both = entry(basket, native, second);
  assert.deepEqual(publishSchool(null, both, now).games, both.games);
  assert.deepEqual(publishSchool(entry(basket), entry(final, second), now).games, [final, second]);
});

test('a conflicting organizer score or player line cannot overwrite an existing confirmed Final', () => {
  const different = { ...basket, state: 'post', schoolScore: 80, opponentScore: 73 };
  const warnings = [];
  const report = (row, message) => warnings.push([row.id, message]);
  for (const fresh of [entry(different), entry(final, different), entry({ ...final, schoolScore: 84 })]) {
    assert.deepEqual(publishSchool(original, fresh, now, report).games, [merged]);
  }
  const player = pts => ({ playerId: 'zhangziyi', stats: { PTS: pts } });
  const stored = { ...merged, players: [player(12)] };
  assert.deepEqual(publishSchool(entry(stored), entry({ ...final, players: [player(14)] }), now, report).games, [stored]);
  assert.equal(warnings.length, 4);
  assert.ok(warnings.every(([id, message]) => id === basket.id && /conflict/.test(message)));
  const shifted = { ...basket, state: 'post', localTime: '15:15', schoolScore: 79, opponentScore: 69 };
  assert.deepEqual(publishSchool(entry(merged), entry(shifted), now, report).games, [merged]);
  // Neither of two already conflicting sources is silently discarded.
  assert.deepEqual(publishSchool(entry(different, final), null, now, report).games, [different, final]);
});

const header = '<h1>Notre Dame Prep (NY)</h1><a href="/team/272487">2026-2027</a>';
function offline(time = '1:11 AM') {
  const calls = [];
  return { calls, fetchText: async url => {
    calls.push(url);
    if (url === root + 'schedule') return header + '<tr eid="10124852">' +
      ['', 'December 20, 2026', time, '', 'Game', 'St Joes U', 'vs. St Thomas More Prep (CT)']
        .map(x => '<td>' + x + '</td>').join('') + '</tr>';
    if (url === root + 'games') return header + '<div class="box"><h1>December 20, 2026</h1>' +
      '<h2>vs. St Thomas More Prep (CT)</h2><h3>79 - 69 (W)</h3><p>Final</p></div>';
    throw Error('offline');
  } };
}

test('full and targeted replays keep one tipoff checkpoint without an extra source request', async () => {
  const checkpoint = (game, at) => ({ sourceDate: game.date, startsAt: normalizeRecord(game).startsAt,
    attempts: 5, lastCheckedAt: at });
  const previous = { schools: [original], postgameChecks: {
    [key(basket)]: checkpoint(basket, '2026-12-21T18:29:38.336Z'),
    [key(final)]: checkpoint(final, '2026-12-22T07:58:34.051Z'),
  } };
  assert.deepEqual([...dueSchools(previous, now).get(schoolId)], [key(basket)]);
  for (const postgameOnly of [true, false]) {
    const { fetchText, calls } = offline();
    const snapshot = await collect({ previous, now, postgameOnly, fetchText });
    validateSnapshot(JSON.parse(JSON.stringify(snapshot)), now);
    assert.deepEqual(snapshot.schools.find(e => e.schoolId === schoolId).games, [merged]);
    assert.deepEqual(Object.keys(snapshot.postgameChecks), [key(basket)]);
    assert.equal(snapshot.postgameChecks[key(basket)].attempts, 6);
    assert.equal(snapshot.postgameChecks[key(basket)].startsAt, '2026-12-20 18:15:00');
    assert.equal(calls.filter(url => url === root + 'games').length, 1);
    assert.equal(calls.filter(url => url === basket.sourceUrl).length, 1);
    assert.equal(dueSchools(snapshot, now).size, 0);
  }
  assert.equal(previous.schools[0].games.length, 2);
  assert.equal(Object.keys(previous.postgameChecks).length, 2);
});

test('NEPrep explicit disagreement with the BasketBull tipoff survives parsing and prevents coalescing', async () => {
  const { fetchText } = offline('2:15 PM');
  const snapshot = await collect({ previous: { schools: [entry(basket)] }, postgameOnly: true, now, fetchText });
  const games = snapshot.schools[0].games;
  assert.equal(games.length, 2);
  assert.equal(games.find(row => row.id === native.id).localTime, '14:15');
  assert.equal(games.find(row => row.id === basket.id).state, 'pre');
});

test('a fresh organizer discovery transfers a NEPrep-only checkpoint to the exact start', async () => {
  const { fetchText } = offline();
  const title = '<title>BasketBull HoopsFest 2026</title><link href="' + basket.sourceUrl.split('?')[0] + '" rel="canonical">';
  const cells = values => values.map(v => '<td>' + v + '</td>').join('');
  const report = title + '<table class="division-schedule"><tr class="header">' +
    cells(['Date', 'Time', 'Venue', 'Court', 'Home', 'Away', 'Score']) + '</tr><tr class="game">' +
    cells(['Sun. 12/20', '1:15 PM', 'USJ', '1', 'Notre Dame (NY)', basket.opponent, '-']) + '</tr></table>';
  const snapshot = await collect({ previous: { schools: [entry(native)] }, now, fetchText: async url =>
    url === basket.sourceUrl ? report : fetchText(url) });
  const games = snapshot.schools.find(e => e.schoolId === schoolId).games;
  assert.deepEqual(games.map(normalizeRecord), [normalizeRecord(merged)]);
  assert.deepEqual(snapshot.postgameChecks, { [key(basket)]: {
    startsAt: '2026-12-20 18:15:00', sourceDate: native.date, attempts: 1, lastCheckedAt: now.toISOString(),
  } });
  assert.equal(dueSchools(snapshot, now).size, 0);
});
