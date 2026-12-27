'use strict';
const { isDeepStrictEqual } = require('node:util');

// The boys' varsity team in Palos Verdes Estates, CA. These are dated,
// reviewed facts only. Neither the school page nor a seed is a live feed.
const schoolId = 'palos-verdes-varsity';
const verifiedAt = '2026-12-27T00:00:00.000Z';
const schedule = 'https://www.maxpreps.com/ca/palos-verdes-estates/palos-verdes-sea-kings/basketball/schedule/';
const pac = 'https://www.gamebookstats.com/ryse-williams-pac-shores-2026';
const flight = 'https://www.gamebookstats.com/take-flight-challenge-2026-stats';
// The two recaps agree on these six fields. They disagree on made threes.
// Keep this reviewed line separate from the organizer's complete box scores.
const report = {
  date: '2026-11-25', url: 'https://bbs.hupu.com/644223210.html',
  stats: { MIN:32, FG:'10-19', PTS:27, REB:7, AST:4, BLK:1 },
};

// Exact organizer contracts. Game numbers repeat across days and courts.
// The snapshot carries only the tracked player. The corresponding checked
// in-game detail stays local to each repository.
const boxes = {
  '2026-11-30': { url: pac, match: { div: 'Tournament', date: 'November 30, 2026', num: 4 }, opponent: 'Beverly Hills',
    stats: { MIN:27, PTS:15, REB:6, AST:6, STL:1, BLK:4, TO:5, PF:1, OREB:0, DREB:6, FG:'5-9', '3PT':'1-3', FT:'4-6' } },
  '2026-12-02': { url: pac, match: { div: 'Tournament', date: 'December 2, 2026', num: 4, court: 2, round: 'Semifinal' }, opponent: 'Verbum Dei',
    stats: { MIN:31, PTS:15, REB:7, AST:5, STL:1, BLK:2, TO:5, PF:1, OREB:1, DREB:6, FG:'7-10', '3PT':'0-1', FT:'1-1' } },
  '2026-12-03': { url: pac, match: { div: 'Tournament', date: 'December 3, 2026', num: 5, court: 1, round: 'Championship' }, opponent: 'Oakwood',
    stats: { MIN:32, PTS:16, REB:9, AST:6, STL:0, BLK:2, TO:2, PF:2, OREB:2, DREB:7, FG:'5-10', '3PT':'1-3', FT:'5-7' } },
  '2026-12-05': { url: flight, match: { day: 2, court: 2, num: 1 }, opponent: 'Laguna Hills',
    stats: { MIN:24, PTS:9, REB:10, AST:3, STL:2, BLK:0, TO:4, PF:4, OREB:2, DREB:8, FG:'3-6', '3PT':'0-1', FT:'3-4' } },
};

// Only use corroborated Pacific tipoffs. A contested time (e.g. Etiwanda)
// stays unknown. A past date alone does not prove a final or a DNP.
const fixtures = [
  ['2026-11-23', 'South', 50, 43, 'unknown', '18:00'],
  ['2026-11-24', 'Venice', 74, 43, 'unknown', '16:30'],
  ['2026-11-25', 'Rolling Hills Prep', 63, 60, 'unknown', '15:00'],
  ['2026-11-28', 'Wiseburn- Da Vinci', 47, 42],
  // The two organizer pages identify third-party Redondo Union High School.
  // The Beverly Hills 19:30 listing also agrees with On3 (03:30 UTC).
  ['2026-11-30', 'Beverly Hills', 67, 60, 'neutral', '19:30'],
  ['2026-12-02', 'Verbum Dei Jesuit', 64, 48, 'neutral'],
  ['2026-12-03', 'Oakwood', 55, 61, 'neutral'],
  ['2026-12-05', 'Laguna Hills', 63, 50, 'neutral'],
  ['2026-12-07', 'St. John Bosco', 51, 78, 'away', '17:30'],
  ['2026-12-09', 'Hesperia', 57, 54, 'unknown', '16:00'],
  ['2026-12-10', 'Long Beach Poly', 57, 46, 'unknown', '17:30'],
  ['2026-12-12', 'Etiwanda', 59, 61],
  ['2026-12-16', 'Redondo Union', 44, 64, 'home', '19:00'],
  ['2026-12-19', 'Rolling Hills Prep', 45, 42, 'unknown', '19:30'],
  ['2026-12-26', 'Warren'],
  ['2026-12-28', 'Los Amigos'],
  ['2026-12-29', 'Long Beach Poly'],
  ['2027-01-05', 'North', null, null, 'away'],
  ['2027-01-08', 'Mira Costa', null, null, 'away', '19:00'],
  ['2027-01-12', 'Wiseburn- Da Vinci', null, null, 'home', '19:00'],
  ['2027-01-18', 'Marquez'],
  ['2027-01-19', 'Redondo Union', null, null, 'away'],
  ['2027-01-22', 'North', null, null, 'home', '19:00'],
  ['2027-01-25', 'San Pedro', null, null, 'home', '19:00'],
  ['2027-01-26', 'Mira Costa', null, null, 'home', '19:00'],
  ['2027-01-29', 'Wiseburn- Da Vinci', null, null, 'away', '19:00'],
].map(([date, opponent, schoolScore, opponentScore, venue = 'unknown', localTime]) => {
  const box = date === report.date ? report : boxes[date];
  return { id: 'pv-varsity-' + date, schoolId, season: 2027, date, opponent, venue,
    ...(box?.match ? { location: 'Redondo Union High School' } : {}),
    sourceUrl: box?.url || schedule, ...(localTime ? { localTime } : {}),
    ...(schoolScore == null ? { state: 'pre' } : { state: 'post', schoolScore, opponentScore }),
    ...(box?.stats ? { players: [{ playerId: 'cuishiyi', stats: box.stats }] } : {}) };
});

function isReviewedPalosReport(url, record) {
  if (url !== report.url || record?.date !== report.date) return false;
  const { bootstrap, ...game } = record;
  return isDeepStrictEqual(game, fixtures.find(row => row.date === report.date));
}

// The source game number is local to the date and (when present) court.
// Do not use it as the stable application event ID or a MaxPreps ID.
function gamebookId(date) {
  const { url, match } = boxes[date];
  const event = url === pac ? 'gb-pac' : 'gb-flight';
  return [event, date.replaceAll('-', ''), match.day && 'd' + match.day,
    match.court && 'c' + match.court, 'g' + match.num].filter(Boolean).join('-');
}

function isGamebookFixture(url, record) {
  if (!record || record.schoolId !== schoolId || !Object.hasOwn(boxes, record.date) ||
      boxes[record.date].url !== url || record.opponentSchoolId) return false;
  const fixture = fixtures.find(row => row.id === record.id);
  if (!fixture || !['season','date','opponent','state','schoolScore','opponentScore',
    'venue','location','localTime','timeZone','sourceNativeId']
    .every(key => record[key] === fixture[key])) return false;
  const expected = boxes[record.date].stats;
  const player = record.players?.[0];
  return Array.isArray(record.players) && record.players.length === 1 && player?.playerId === 'cuishiyi' &&
    !player.dnp && !!player.stats && Object.keys(player.stats).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k,v]) => String(player.stats[k]) === String(v));
}

module.exports = { schoolId, verifiedAt, schedule, pac, flight, boxes, fixtures, gamebookId, isGamebookFixture, isReviewedPalosReport };
