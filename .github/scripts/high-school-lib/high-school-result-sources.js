'use strict';

const { SEASON } = require('./high-school-roster');
const { BALLFROG_URL, gameTime } = require('./high-school-records');
const { readGameCards, verifyTeam, parseTeamSchedule } = require('./high-school-neprep');

const PREP_TEAMS = {
  'phelps-national': { id: 261681, title: 'Phelps School National (PA)' },
  'peddie-varsity': { id: 261677, title: 'Peddie School (NJ)' },
};
const OPPONENT_ALIASES = {
  'wasatch-national': { 'oak cliff faith family academy': 'faith family' },
  'providence-tn-varsity': { mba: 'montgomery bell academy', mcmallie: 'mccallie',
    'middle tennessee christian': 'mtcs', 'middle tennessee christian school': 'mtcs', bga: 'battle ground academy' },
  'peddie-varsity': { 'notre dame (ny)': 'notre dame prep (ny)' },
  'phelps-national': { perkiomen: 'perkiomen school national (pa)', 'springdale prep': 'springdale preparatory school (md)' },
};

// These two unprefixed entries are corroborated by the tournament and team schedules.
const REVIEWED_BARTLETT_VARSITY = new Map([
  [128241, { date: '2026-12-04', opponent: 'Memphis University School (Bartlett Classic)' }],
  [251781, { date: '2026-12-05', opponent: 'Hazel Green HS (Bartlett Classic)' }],
]);

function matchupKey(schoolId, date, opponent) {
  let name = opponent.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
  if (schoolId === 'providence-tn-varsity') {
    name = name.replace(/\s*\((?:thanksgiving|bartlett) classic\)?$/, '').replace(/\s*\*(?:senior ngt\b.*)?$/, '').trim();
    if (name === 'hazel green hs') name = 'hazel green';
  }
  return date + ':' + (OPPONENT_ALIASES[schoolId]?.[name] || name);
}

function scorePair(winner, team, opponent) {
  const schoolScore = Number(team), opponentScore = Number(opponent);
  if (schoolScore === opponentScore || Math.max(schoolScore, opponentScore) > 250 ||
      (winner === 'W') !== (schoolScore > opponentScore)) throw Error('invalid final result');
  return { schoolScore, opponentScore };
}

// Count the entire varsity slate before discarding unscored or malformed
// rows. A single remaining final cannot disambiguate a doubleheader.
function uniqueMatchups(schoolId, rows) {
  const counts = new Map();
  const key = row => matchupKey(schoolId, row.date, row.opponent);
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
  return row => counts.get(key(row)) === 1;
}

function nonFinalBallfrog(event) {
  const status = [event.status, event.game_status, event.event_status, event.result_status].join(' ').replace(/_/g, ' ');
  if (event.cancelled === true || event.canceled === true || event.postponed === true ||
      /\b(?:cancell?ed|postponed|suspended)\b/i.test(status)) return true;
  return event.result != null && (event.is_final === false ||
    /\b(?:scheduled|live|in[ -]?progress|half[ -]?time|[1-4](?:st|nd|rd|th) (?:half|quarter)|q[1-4])\b/i.test(status));
}

function parseBallfrog(input, { includeSchedule = false, onWarning = message => { throw Error(message); } } = {}) {
  const data = JSON.parse(input)?.data;
  const events = data?.events;
  if (!Array.isArray(events) || events.length !== data.total_item_count || data.has_more_after || data.next_cursor)
    throw Error('incomplete Ballfrog feed');
  const ids = new Set();
  const finals = [];
  const slate = [];
  for (const event of events) {
    if (event?.team?.id !== 12146 || event.team.title !== 'Basketball Boys - HS')
      throw Error('Ballfrog team identity mismatch');
    if (!Number.isInteger(event.id) || ids.has(event.id)) throw Error('invalid Ballfrog event ID');
    ids.add(event.id);
    const reviewed = REVIEWED_BARTLETT_VARSITY.get(event.id);
    const opponent = /^\(V\)\s+(.+)$/.exec(event.opponent || '')?.[1]?.trim() ??
      (reviewed?.date === event.date && reviewed.opponent === event.opponent ? event.opponent : null);
    if (event.event_type !== 'game' || !opponent || /\bscrimmage\b/i.test(opponent)) continue;
    if (!/^20\d\d-\d\d-\d\d$/.test(event.date) ||
      !Number.isFinite(Date.parse(event.date)) || new Date(event.date).toISOString().slice(0,10) !== event.date) {
      onWarning('invalid Ballfrog event date for ' + event.id);
      continue;
    }
    if (event.date < '2026-07-01' || event.date > '2027-06-30') continue;
    slate.push({ date: event.date, opponent });
    if (event.result == null && !includeSchedule) continue;
    if (nonFinalBallfrog(event)) {
      if (event.result != null) onWarning('conflicting Ballfrog game status for ' + event.id);
      continue;
    }
    const localTime = /^((?:[01]\d|2[0-3]):[0-5]\d):00$/.exec(event.time || '')?.[1];
    const timeZone = ['America/Chicago', 'America/New_York'].includes(event.timezone) ? event.timezone : null;
    const timing = localTime && timeZone ? { localTime, timeZone } : {};
    const matchup = { date: event.date, opponent, sourceUrl: BALLFROG_URL, ...timing };
    if (event.result == null) {
      if (localTime && timeZone) finals.push(matchup);
      continue;
    }
    const result = /^([WL])(?:\s+\((?:\d+)?OT\))?\s+(\d{1,3})\s*[-–]\s*(\d{1,3})$/.exec(String(event.result).trim());
    try {
      if (!result) throw Error('invalid result');
      finals.push({ ...matchup, ...scorePair(result[1], result[2], result[3]) });
    } catch (error) { onWarning(`Ballfrog event ${event.id}: ${error.message}`); }
  }
  return finals.filter(uniqueMatchups('providence-tn-varsity', slate));
}

function prepUrl(schoolId) {
  const team = PREP_TEAMS[schoolId];
  return team ? 'https://www.neprepbasketball.net/team/' + team.id + '/games' : null;
}

function parsePrepFinals(schoolId, html) {
  const team = PREP_TEAMS[schoolId];
  if (!team) throw Error('unregistered NEPrep team');
  verifyTeam(html, team.title, team.id);
  const cards = readGameCards(html);
  if (!cards.length) throw Error('NEPrep games missing');
  const unique = uniqueMatchups(schoolId, cards);
  return cards.filter(card => card.final && unique(card)).map(card => {
    const result = /^(\d{1,3})\s*[-–]\s*(\d{1,3})\s*\(([WL])\)$/.exec(card.score);
    if (!result || card.date < '2026-07-01' || card.date > '2027-06-30')
      throw Error('invalid NEPrep final result');
    return { date: card.date, opponent: card.opponent, ...scorePair(result[3], result[1], result[2]),
      sourceUrl: prepUrl(schoolId) };
  });
}

function applyFinals(schoolId, games, finals, { now, onConflict = () => {} } = {}) {
  const keyFor = row => matchupKey(schoolId, row.date, row.opponent);
  const byFixture = new Map();
  for (const final of finals) {
    const key = keyFor(final);
    byFixture.set(key, byFixture.has(key) ? null : final);
  }
  const unique = uniqueMatchups(schoolId, games.filter(game => game.schoolId === schoolId && game.season === SEASON));
  let updated = 0, conflicts = 0, tipoffs = 0;
  const result = games.map(game => {
    if (game.schoolId !== schoolId || game.season !== SEASON || game.scheduleStatus) return game;
    const key = keyFor(game);
    const final = byFixture.get(key);
    if (!final || !unique(game)) return game;
    const { schoolScore, opponentScore, sourceUrl, localTime, timeZone } = final;
    const timed = localTime && timeZone && (localTime !== game.localTime || timeZone !== game.timeZone)
      ? { ...game, localTime, timeZone } : game;
    const upcoming = row => row.localTime && Date.parse(gameTime(row).startsAt.replace(' ', 'T') + 'Z') > now.getTime();
    const future = now && (game.date > now.toISOString().slice(0, 10) || upcoming(timed));
    if (now && schoolScore != null && !future && timed !== game && upcoming(game)) {
      onConflict(`${game.date} ${game.opponent}: final before existing tipoff`);
      return game;
    }
    if (schoolScore == null || future) {
      if (game.state === 'post' || timed === game) return game;
      tipoffs++;
      return { ...timed, sourceUrl, bootstrap: false };
    }
    if (game.state === 'post') {
      const disagreement = schoolScore !== game.schoolScore || opponentScore !== game.opponentScore;
      if (sourceUrl !== BALLFROG_URL || !game.sourceUrl?.startsWith('https://www.maxpreps.com/')) return game;
      if (!disagreement) {
        if (timed === game) return game;
        tipoffs++;
        return timed;
      }
      onConflict(`${game.date} ${game.opponent}: Ballfrog ${schoolScore}-${opponentScore}, MaxPreps ${game.schoolScore}-${game.opponentScore}`);
      conflicts++;
      if (game.players?.length || game.evidence) return game;
      const pending = { ...game, state: 'pre' };
      delete pending.schoolScore;
      delete pending.opponentScore;
      delete pending.players;
      return pending;
    }
    updated++;
    return { ...game, state: 'post', schoolScore, opponentScore, sourceUrl, bootstrap: false,
      ...(localTime && timeZone ? { localTime, timeZone } : {}) };
  });
  return { games: result, updated, ...(conflicts ? { conflicts } : {}), ...(tipoffs ? { tipoffs } : {}) };
}

// The school calendars can omit tournament rounds or publish only TBD.
// Keep school identities on busy dates and never guess between repeated cards.
async function fillPrepSchedule(schoolId,current,previous,read,report) {
  const team=PREP_TEAMS[schoolId];
  if (!team) return current;
  const url=prepUrl(schoolId);
  const saved=(previous||[]).filter(g=>g.sourceNativeId?.startsWith('neprep-'));
  let rows;
  try {
    rows=parseTeamSchedule(await read(url.replace(/games$/,'schedule')),await read(url),schoolId,team);
  } catch(error) {
    report('neprep-schedule','error',error.message);
    if (!current?.length) return current;
    rows=saved;
  }
  const base=current?.length?current:(previous||[]).filter(g=>!saved.includes(g));
  const added=rows.filter(row=>{
    // November includes a disputed Westtown date. Leave earlier imports intact.
    if (row.date<'2026-12-01') return false;
    if (base.some(g=>g.date===row.date||g.id===row.id)) return false;
    if (rows.some(g=>g!==row&&g.date===row.date&&g.opponent===row.opponent)) return false;
    return !previous?.some(g=>g.date===row.date&&g.state==='post'&&!saved.includes(g));
  });
  if(rows!==saved) report('neprep-schedule','ok',null,added.length);
  return added.length?[...base,...added]:current;
}

module.exports = { matchupKey, BALLFROG_URL, prepUrl, parseBallfrog, parsePrepFinals, applyFinals, fillPrepSchedule };
