'use strict';

const { SEASON } = require('./high-school-roster');
const { gameTime } = require('./high-school-records');

const NEPREP_RESULTS = 'https://www.neprepbasketball.net/team/272487/games';
const ROOT = 'https://basketball.exposureevents.com/';
const REPORT = '/documents/schedulestandingsbrackets?divisionteamid=';
const tournaments = [
  {
    url: ROOT + '282877/notre-dame-prep-ny' + REPORT + '5696073&divisionid=1563511',
    title: '2026 ZG Prep Classic', schoolId: 'notre-dame-prep-ny', team: 'Notre Dame Prep (NY)',
    timeZone: 'America/New_York', court: 'DBBC', location: 'Dana Barros',
    matchups: [
      ['2026-12-04', 'CATS Academy National (MA)', 'neprep-9860994', 'CATS Academy National HS (MA)'],
      ['2026-12-05', 'Wilbraham & Monson (MA)', 'neprep-9534476', 'Wilbraham and Monson Academy (MA)'],
      ['2026-12-06', 'Darrow School (NY)', 'neprep-9752685', 'Darrow School AAA (NY)'],
    ],
  },
  {
    url: ROOT + '272953/notre-dame-ny' + REPORT + '5626819&divisionid=1461272',
    title: 'BasketBull HoopsFest 2026', schoolId: 'notre-dame-prep-ny', team: 'Notre Dame (NY)',
    timeZone: 'America/New_York', court: 'USJ', location: 'BasketBull HoopsFest, University of Saint Joseph, West Hartford, CT',
    matchups: [
      ['2026-12-19', 'Masters International Prep', 'basketbull-43456908', 'Masters International Prep'],
      ['2026-12-20', 'St. Thomas More Prep', 'basketbull-43456957', 'St. Thomas More Prep'],
    ],
  },
  {
    url: ROOT + '281700/veritas-academy-eybl-ca' + REPORT + '5675050',
    title: 'Tarkanian Classic Prep', schoolId: 'veritas-national', team: 'Veritas Academy EYBL, CA',
    timeZone: 'America/Los_Angeles', court: 'BG', location: 'Tarkanian Classic, Bishop Gorman High School, Las Vegas, NV',
    matchups: [
      ['2026-12-15', 'Central Pointe, FL', 'tarkanian-44055224', 'Central Pointe'],
      ['2026-12-16', 'Dynamic Prep, TX', 'tarkanian-44055249', 'Dynamic Prep'],
      ['2026-12-17', 'Iowa United Black, IA', 'tarkanian-44055276', 'Iowa United Black'],
    ],
  },
];

const plain = value => value.replace(/<[^>]*>/g, ' ').replace(/&amp;/gi, '&').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
const localDate = date => date.slice(5).split('-').map(Number).join('/');

function organizerFor(record) {
  return tournaments.find(tournament => record?.sourceUrl === tournament.url && record.schoolId === tournament.schoolId &&
    tournament.matchups.some(([date, , id, opponent]) => record.id === id && record.date === date && record.opponent === opponent));
}

function preferOrganizerScore(prior, incoming) {
  return prior?.sourceUrl === NEPREP_RESULTS && !prior.players?.length &&
    prior.id === incoming.id && prior.date === incoming.date && prior.opponent === incoming.opponent && Boolean(organizerFor(incoming));
}

function parseOrganizer(tournament, html, now) {
  const canonical = /<link\s+href="([^"]+)"\s+rel="canonical"/.exec(html)?.[1];
  const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
  if (canonical !== tournament.url.split('?')[0] || title !== tournament.title) throw Error('organizer identity mismatch');

  const fixtures = new Map();
  for (const [, table] of html.matchAll(/<table\b[^>]*class="division-schedule\b[^"]*"[^>]*>([\s\S]*?)<\/table>/gi)) {
    const header = /<tr\b[^>]*class="header"[^>]*>([\s\S]*?)<\/tr>/i.exec(table)?.[1] || '';
    const columns = [...header.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => plain(cell[1]));
    if (columns.length !== 7 || columns[0] !== 'Date' || columns[1] !== 'Time' || columns[2] !== 'Venue' ||
        columns[6] !== 'Score' || !['Home:Away', 'Away:Home'].includes(columns.slice(4, 6).join(':'))) continue;
    for (const [, row] of table.matchAll(/<tr\b[^>]*class="game"[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
      if (cells.length !== 7) continue;
      const [dateCell, time, court, , first, second, score] = cells.map(cell => plain(cell[2]));
      if ((first === tournament.team) === (second === tournament.team) || court !== tournament.court) continue;
      const matchup = tournament.matchups.find(([date, opponent]) =>
        dateCell.split(' ').at(-1) === localDate(date) && opponent === (first === tournament.team ? second : first));
      if (!matchup) continue;
      const [date, , id, opponent] = matchup;
      if (fixtures.has(id)) { fixtures.set(id, null); continue; }
      const tipoff = /^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/.exec(time);
      if (!tipoff) continue;
      const hour = Number(tipoff[1]) % 12 + (tipoff[3] === 'PM' ? 12 : 0);
      const fixture = { id, ...(id.startsWith('neprep-') ? { sourceNativeId: id } : {}), schoolId: tournament.schoolId,
        date, opponent, season: SEASON, timeZone: tournament.timeZone, localTime: `${String(hour).padStart(2, '0')}:${tipoff[2]}`,
        venue: 'neutral', location: tournament.location, state: 'pre', sourceUrl: tournament.url };
      const final = /^(\d{1,3})\s*[-–]\s*(\d{1,3})$/.exec(score);
      if (final) {
        const [firstScore, secondScore] = final.slice(1).map(Number);
        const winner = [cells[4], cells[5]].map(cell => /\bclass="winner"/.test(cell[1]));
        const started = Date.parse(gameTime(fixture).startsAt.replace(' ', 'T') + 'Z') <= now.getTime();
        if (started && firstScore !== secondScore && Math.max(firstScore, secondScore) <= 250 &&
            winner[0] === (firstScore > secondScore) && winner[1] === (secondScore > firstScore)) {
          Object.assign(fixture, { state: 'post', schoolScore: first === tournament.team ? firstScore : secondScore,
            opponentScore: first === tournament.team ? secondScore : firstScore });
        }
      }
      fixtures.set(id, fixture);
    }
  }
  const rows = [...fixtures.values()].filter(Boolean);
  if (!rows.length) throw Error('organizer has no unique verified fixtures');
  return rows;
}

async function collectOrganizers(schoolId, current, previous, read, report, now, due) {
  let records = current;
  const recent = now.getTime() - 8 * 86400000;
  const upcoming = now.getTime() + 21 * 86400000;
  for (const tournament of tournaments.filter(t => t.schoolId === schoolId)) {
    const covered = due ? tournament.matchups.some(([, , id]) => due.has(`${schoolId}:${id}`)) :
      tournament.matchups.some(([date]) => Date.parse(date) >= recent && Date.parse(date) <= upcoming);
    if (!covered) continue;
    try {
      const fixtures = parseOrganizer(tournament, await read(tournament.url), now);
      for (const fixture of fixtures) {
        if (due && !due.has(`${schoolId}:${fixture.id}`)) continue;
        const base = records?.length ? records : previous || [];
        const existing = base.filter(row => row.id === fixture.id ||
          row.schoolId === schoolId && row.date === fixture.date && row.opponent === fixture.opponent);
        if (existing.length > 1 || existing.some(row => row.id !== fixture.id || row.scheduleStatus || row.date !== fixture.date ||
            row.opponent !== fixture.opponent)) continue;
        const [prior] = existing;
        if (prior?.state === 'post') {
          if (fixture.state === 'pre' || prior.players?.length) continue;
          const different = prior.schoolScore !== fixture.schoolScore || prior.opponentScore !== fixture.opponentScore;
          if (different && !preferOrganizerScore(prior, fixture)) {
            report('organizer', 'warning', `${tournament.title}: conflicting final for ${fixture.id}`);
            continue;
          }
        }
        records = prior ? base.map(row => row === prior ? { ...prior, ...fixture, bootstrap: false } : row) : [...base, fixture];
      }
      report('organizer', 'ok', tournament.title, fixtures.filter(row => row.state === 'post').length);
    } catch (error) { report('organizer', 'error', `${tournament.title}: ${error.message}`); }
  }
  return records;
}

module.exports = { collectOrganizers, organizerFor, preferOrganizerScore };
