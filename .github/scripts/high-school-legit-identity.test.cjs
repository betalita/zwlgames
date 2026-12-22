'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLegitBox, mergeSchedules } = require('./high-school-lib/high-school-external');

const game = { id: 'wasatch-test', schoolId: 'wasatch-national', season: 2027, date: '2026-11-10', opponent: 'Utah Prep',
  venue: 'unknown', state: 'pre', sourceUrl: 'https://www.basketball.wasatchacademy.org/schedule' };
const source = 'https://legitgm.com/stats/game/8093550a-e353-4cfb-8561-6a1779b61c74/print';
// Same print layout and Jay Zhang alias as high-school-parsers.test.cjs.
const box = '<h1>Wasatch Academy 12, Utah Prep 10</h1><p>Tuesday, November 10, 2026 · Nike EYBL Scholastic</p>' +
  '<h2>Wasatch Academy — 12</h2><table><tr><th>Player</th><th>PTS</th></tr>' +
  '<tr><td>#13 Jay Zhang</td><td>12</td></tr><tr><td>Team totals</td><td>12</td></tr></table>' +
  '<h2>Utah Prep — 10</h2><table><tr><th>Player</th><th>PTS</th></tr>' +
  '<tr><td>Other Player</td><td>10</td></tr><tr><td>Team totals</td><td>10</td></tr></table>';

test('LegitGM rejects interim, cancelled or mixed reports even when all point totals agree', () => {
  for (const html of ['<p>Half-time</p>' + box, '<p>End of 3rd Quarter</p>' + box,
    box.replace('<h1>', '<h1 data-status="in_progress">'), box + '<p>Postponed</p>', '<!--' + box + '-->',
    box + box, box + '<p>November 11, 2026</p>', box.replace('Utah Prep — 10', 'Other Team — 10'),
    box.replace('Wasatch Academy — 12', 'Wasatch Academy — 11'), box.replace('<th>PTS</th>', '<th>PTS</th><th>PTS</th>'),
    box.replace('</table>', '<tr><td>Team totals</td><td>12</td></tr></table>'), box + '<table></table>']) {
    assert.throws(() => parseLegitBox(html, game, source), /LegitGM/, html);
  }
  assert.equal(parseLegitBox('<p>Final</p>' + box, game, source).players[0].stats.PTS, '12');
});

test('LegitGM only binds a box to a single eligible fixture and respects an existing game URL', () => {
  const later = { ...game, id: 'second', localTime: '20:00' };
  assert.throws(() => parseLegitBox(box, game, source, [game, later]), /ambiguous/i);
  const matched = { ...game, sourceUrl: source };
  assert.equal(parseLegitBox(box, matched, source, [matched, later]).state, 'post');
  assert.throws(() => parseLegitBox(box, later, source, [matched, later]), /ambiguous/i);
  for (const changes of [{ scheduleStatus: 'cancelled' }, { season: 2026 },
    { sourceUrl: source.replace('8093550a', '9999555a') }]) {
    assert.throws(() => parseLegitBox(box, { ...game, ...changes }, source), /LegitGM/);
  }
  assert.throws(() => parseLegitBox(box, game, source.replace('legitgm.com', 'example.com')), /LegitGM/);
});

test('LegitGM cannot override verified conflicting player stats or a DNP', () => {
  for (const player of [{ dnp: true }, { stats: { PTS: '11' } }]) {
    const old = { ...game, state: 'post', schoolScore: 12, opponentScore: 10,
      players: [{ ...player, playerId: 'zhangyizhaojie' }] };
    assert.throws(() => parseLegitBox(box, old, source), /conflict/i);
  }
});

test('LegitGM adds no updates or source churn without new player statistics for a known final', () => {
  const old = { ...game, state: 'post', schoolScore: 12, opponentScore: 10,
    players: [{ playerId: 'zhangyizhaojie', stats: { PTS: '12', REB: '3' } }] };
  assert.equal(parseLegitBox(box.replace('Jay Zhang', 'Other Player'), old, source), old);
  assert.equal(parseLegitBox(box, old, source), old);
});

test('a partial LegitGM box adds fields without dropping a previously verified statistic or its source', () => {
  const old = { ...game, state: 'post', schoolScore: 12, opponentScore: 10,
    players: [{ playerId: 'zhangyizhaojie', stats: { REB: '3' } }] };
  const [player] = parseLegitBox(box, old, source).players;
  assert.deepEqual(player.stats, { REB: '3', PTS: '12' });
  assert.equal(player.statSources.REB, game.sourceUrl);
  assert.equal(player.statSources.PTS, source);
});

test('an invalid shooting split cannot make a box publishable', () => {
  const bad = box.replace('<th>PTS</th>', '<th>PTS</th><th>FG</th>')
    .replaceAll('<td>12</td>', '<td>12</td><td>8-3</td>');
  assert.throws(() => parseLegitBox(bad, game, source), /shooting/i);
});

const firstId = '7103774a-0aed-43c0-bb4a-c5e0464f22ff', secondId = '72bec45d-2e3d-4d87-886d-e936350bde1d';
const supplement = id => ({ ...game, id: 'mp-' + id, state: 'post', schoolScore: 65, opponentScore: 60,
  sourceUrl: 'https://www.maxpreps.com/ut/basketball/game/example/11-10-2026/?c=' + id });
const first = supplement(firstId), second = supplement(secondId);
const later = { ...game, id: 'second', localTime: '20:00' };
const next = { ...game, id: 'next', date: '2026-11-11', opponent: 'Other School' };

test('neither a score nor a cancellation can be assigned by order to a doubleheader', () => {
  const primary = [game, later];
  for (const extra of [first, { ...game, id: 'unmatched', scheduleStatus: 'cancelled' }]) {
    const warnings = [];
    const result = mergeSchedules(primary, [extra, next], { onConflict: message => warnings.push(message) });
    assert.deepEqual(result, [...primary, next]);
    assert.ok(warnings.length);
  }
  for (const pair of [[first, second], [second, first]]) {
    assert.deepEqual(mergeSchedules([game], pair, { onConflict() {} }), [game]);
  }
});

test('a stable match wins over row order and distinct supplemental game IDs survive without a primary', () => {
  const secondSchedule = { ...later, id: second.id };
  const merged = mergeSchedules([game, secondSchedule], [second]);
  assert.deepEqual(merged[0], game);
  assert.equal(merged[1].schoolScore, 65);
  assert.equal(merged[1].localTime, '20:00');
  assert.deepEqual(mergeSchedules([], [first, second]), [first, second]);
});

test('a mismatched event, tipoff, season, or cancelled schedule stays unchanged', () => {
  for (const [old, result] of [[{ ...game, id: first.id }, second],
    [{ ...game, scheduleStatus: 'cancelled' }, first], [later, { ...first, localTime: '14:00' }],
    [game, { ...first, season: 2026 }], [game, { ...first, id: game.id, date: next.date }]]) {
    assert.deepEqual(mergeSchedules([old], [result], { onConflict() {} }), [old]);
  }
});

test('a disputed final is retained without blocking a separate verified supplement', () => {
  const revised = { ...first, schoolScore: 61 };
  const warnings = [];
  const result = mergeSchedules([first], [revised, next], { onConflict: message => warnings.push(message) });
  assert.deepEqual(result, [first, next]);
  assert.match(warnings[0], /score conflict/);
});

test('an identified postgame can still obtain a box if the school site fails, without refreshing on failure',async()=>{
  const {collect}=require('./high-school-collector.cjs');
  const now=new Date('2026-11-11T08:00:00Z');
  const saved={schoolId:game.schoolId,mode:'automatic',fetchedAt:'2026-11-11T05:00:00.000Z',games:[game]};
  for (const haveBox of [false,true]) {
    const calls=[];
    const snapshot=await collect({now,previous:{schools:[saved]},postgameOnly:true,fetchText:async url=>{
      calls.push(url);
      if(url.includes('legitgm.com/stats/team?'))return '<a href="'+new URL(source).pathname+'">result</a>';
      if(url===source&&haveBox)return box;
      throw Error('HTTP 403');
    }});
    assert.ok(calls.includes(source));
    assert.equal(snapshot.schools[0].games[0].state,haveBox?'post':'pre');
    assert.equal(snapshot.schools[0].fetchedAt,haveBox?now.toISOString():saved.fetchedAt);
    if(haveBox)assert.equal(snapshot.schools[0].games[0].players[0].stats.PTS,'12');
  }
});
