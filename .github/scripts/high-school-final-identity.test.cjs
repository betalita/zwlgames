'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { parseBallfrog, parsePrepFinals, applyFinals } = require('./high-school-lib/high-school-result-sources');
const { collectOrganizers, preferOrganizerScore } = require('./high-school-lib/high-school-tournaments');

// Same varsity and opponent aliases as high-school-result-sources.test.cjs.
const schoolId = 'providence-tn-varsity';
const game = { schoolId, season: 2027, id: 'original', date: '2026-11-17', opponent: 'Montgomery Bell Academy',
  state: 'pre', venue: 'away' };
const event = { id: 251773, date: game.date, event_type: 'game', opponent: '(V) MBA', result: 'W 61-52',
  time: '19:00:00', timezone: 'America/Chicago', team: { id: 12146, title: 'Basketball Boys - HS' } };
const ballfrog = (...events) => parseBallfrog(JSON.stringify({ data: { events, total_item_count: events.length } }),
  { includeSchedule: true, onWarning() {} });

test('an unscored or malformed second varsity game blocks only that Ballfrog matchup', () => {
  const other = { ...game, id: 'other', opponent: 'Columbia Academy' };
  for (const result of [null, 'Halftime', 'L 60-50']) {
    const finals = ballfrog(event, { ...event, id: 2, opponent: '(V) Montgomery Bell Academy', time: null, result },
      { ...event, id: 3, opponent: '(V) Columbia Academy' });
    const applied = applyFinals(schoolId, [game, other], finals);
    assert.equal(applied.games[0].state, 'pre');
    assert.equal(applied.games[1].schoolScore, 61);
  }
});

test('a score-like Ballfrog result cannot override explicit non-final status or a future known tipoff', () => {
  for (const status of [{ status: 'Halftime' }, { game_status: 'in_progress' }, { event_status: 'postponed' },
    { is_final: false }, { cancelled: true }, { status: 'Scheduled' }]) {
    assert.equal(applyFinals(schoolId, [game], ballfrog({ ...event, ...status })).updated, 0);
  }
  const later = { ...game, localTime: '21:00', timeZone: 'America/Chicago' };
  const result = applyFinals(schoolId, [later], ballfrog(event), { now: new Date('2026-11-18T02:00:00Z') });
  assert.deepEqual(result.games, [later]);
  assert.equal(applyFinals(schoolId, [game], ballfrog({ ...event, status: 'Final' })).updated, 1);
});

test('a scheduled Ballfrog event still supplies the early tipoff checkpoint', () => {
  const scheduled = ballfrog({ ...event, result: null, status: 'Scheduled', is_final: false });
  const [row] = applyFinals(schoolId, [game], scheduled).games;
  assert.deepEqual([row.state, row.localTime, row.timeZone], ['pre', '19:00', 'America/Chicago']);
});

test('a disputed Ballfrog result never clears a final backed by player evidence', () => {
  const confirmed = { ...game, state: 'post', schoolScore: 60, opponentScore: 52,
    players: [{ playerId: 'liuzhenhe', stats: { PTS: 3 } }], sourceUrl: 'https://www.maxpreps.com/tn/example' };
  const result = applyFinals(schoolId, [confirmed], ballfrog(event));
  assert.deepEqual(result.games, [confirmed]);
  assert.equal(result.conflicts, 1);
});

test('NEPrep counts scheduled cards when deciding whether a final has a unique fixture', () => {
  const card = (opponent, score, status) => '<div class="box"><h1>Nov</h1><h1>20</h1><h2>@ ' + opponent +
    '</h2><h3>' + score + '</h3><p>' + status + '</p></div>';
  const html = '<h1>Peddie School (NJ)</h1><a href="/team/261677">Team</a><p>2026-2027</p>' +
    card('Notre Dame Prep (NY)', '70 - 65 (W)', 'Final') + card('Notre Dame (NY)', '5:00 PM', 'Scheduled') +
    card('Another School', '68 - 66 (W)', 'Final');
  assert.deepEqual(parsePrepFinals('peddie-varsity', html).map(row => row.opponent), ['Another School']);
});

// Same report shape as high-school-tournaments.test.cjs.
const tour = 'https://basketball.exposureevents.com/281700/veritas-academy-eybl-ca/documents/schedulestandingsbrackets?divisionteamid=5675050';
const row = '<tr class="game"><td>Tue. 12/15</td><td>2:20 PM</td><td>BG</td><td>1</td>' +
  '<td>Central Pointe, FL</td><td class="winner">Veritas Academy EYBL, CA</td><td class="score text-center">73 - 82</td></tr>';
async function tournament(rows, current = []) {
  const html = '<title>Tarkanian Classic Prep</title><link href="' + tour.split('?')[0] + '" rel="canonical">' +
    '<table class="division-schedule mb-5"><tr class="header">' +
    ['Date','Time','Venue','Court','Away','Home','Score'].map(label => '<td>' + label + '</td>').join('') +
    '</tr><tbody>' + rows + '</tbody></table>';
  return collectOrganizers('veritas-national', current, [], async url => {
    assert.equal(url, tour);
    return html;
  }, () => {}, new Date('2026-12-16T00:21:00Z'));
}

test('organizer cannot use an interim score, inactive markup, false winner or another event as final', async () => {
  for (const html of [row.replace('<tr ', '<tr data-status="Halftime" '),
    row.replace('class="score', 'data-game-status="in-progress" class="score'),
    row.replace('class="winner"', 'data-class="winner"'), row.replace('<tr ', '<tr data-game-id="44055249" '),
    row.replace('Tue.', 'Mon.'), '<!--' + row + '-->', '<template>' + row + '</template>']) {
    assert.equal((await tournament(html)).some(game => game.state === 'post'), false, html);
  }
  const [final] = await tournament(row);
  assert.deepEqual([final.id, final.state, final.schoolScore, final.opponentScore], ['tarkanian-44055224', 'post', 82, 73]);
});

test('a second organizer meeting with unclear time or different venue is ambiguous in either order', async () => {
  for (const second of [row.replace('2:20 PM', 'TBD'), row.replace('>BG<', '>Other<')]) {
    for (const rows of [second + row, row + second]) {
      assert.equal((await tournament(rows)).some(game => game.state === 'post'), false);
    }
  }
});

test('a finished organizer game with live coverage disabled remains a timely final', async () => {
  const [final] = await tournament(row.replace('<tr ', '<tr data-live="false" data-status="Final" '));
  assert.equal(final.state, 'post');
});

test('an organizer result cannot attach to a conflicting saved fixture or move a confirmed tipoff', async () => {
  const [scheduled] = await tournament(row.replace('73 - 82', '-'));
  for (const changes of [{ schoolId: 'wasatch-national' }, { season: 2026 }, { localTime: '17:20' },
    { sourceNativeId: 'nike-incorrect' }, { venue: 'home' }]) {
    const previous = { ...scheduled, ...changes };
    assert.deepEqual(await tournament(row, [previous]), [previous]);
  }
});

test('only the reviewed NEPrep discrepancies can be corrected by a conflicting organizer final', () => {
  const official = { schoolId: 'notre-dame-prep-ny', season: 2027, id: 'neprep-9752685', sourceNativeId: 'neprep-9752685',
    date: '2026-12-06', localTime: '15:45', timeZone: 'America/New_York', opponent: 'Darrow School AAA (NY)',
    venue: 'neutral', state: 'post', sourceUrl: 'https://www.neprepbasketball.net/team/272487/games',
    schoolScore: 56, opponentScore: 77 };
  const correction = { ...official, schoolScore: 53,
    sourceUrl: 'https://basketball.exposureevents.com/282877/notre-dame-prep-ny/documents/schedulestandingsbrackets?divisionteamid=5696073&divisionid=1563511' };
  assert.equal(preferOrganizerScore(official, correction), true);
  for (const changes of [{ schoolScore: 44 }, { opponentScore: 76 }, { localTime: '18:30' }, { sourceNativeId: 'wrong' }]) {
    assert.equal(preferOrganizerScore(official, { ...correction, ...changes }), false);
  }
  assert.equal(preferOrganizerScore({ ...official, schoolScore: 47 }, correction), false);
});
