'use strict';

const { createHash } = require('node:crypto');
const { chinaDate } = require('./transform');
const { LEAGUE, SEASON, SCHOOLS, KNOWN_HIGH_SCHOOL_PLAYERS } = require('./high-school-roster');
const { isHupuUrl, isMediaUrl, validateMediaRecord } = require('./high-school-media-evidence');
const { gamebookDetail } = require('./high-school-gamebook-detail');
const { boxes, gamebookId, isGamebookFixture, isReviewedPalosReport } = require('./high-school-palos-verdes');
const nashville = require('./high-school-nashville-fixtures');
const { isNikeSource } = require('./high-school-nike');

const extraHosts = ['nikeeyblscholastic.com', 'grindsession.com', 'grindsession.sportstrack.app',
  'www.maxpreps.com', 'legitgm.com', 'tssaasports.com', 'www.mshsaa.org', 'www.bellavistacollegeprep.com', 'www.neprepbasketball.net'];
const BALLFROG_URL = 'https://api.v2.ballfrog.com/api/v1/teams/12146/events?school_uuid=543f9cc1-5486-442f-8de3-e9632883c6f4&event_types=game&limit=100';
const PAUL_VI_URL = 'https://www.paulvi.net/team-page?Team=223869&fromId=304717';
// sourceUrl has already validated and normalized the host. Bella Vista's
// schedule remains score-only regardless of trailing slashes, query or hash.
const isScoreOnlySchedule = source => source === PAUL_VI_URL ||
  /^https:\/\/www\.bellavistaathletics\.com\/basketball-schedules\/*(?:[?#]|$)/.test(source);
// Reviewed media evidence is approved per article and school, not per domain.
const verifiedMediaSources = new Map([
  ['https://m.zhibo8.com/news/web/nba/2026-11-13/6af68b22f283fnative.htm', 'bella-vista'],
]);

const reviewedTournamentSources = new Map([
  ['https://iolaniclassic.com/boys-schedule-26/', ['wasatch-national', 'bella-vista']],
  ['https://basketball.exposureevents.com/282877/notre-dame-prep-ny/documents/schedulestandingsbrackets?divisionteamid=5696073&divisionid=1563511', ['notre-dame-prep-ny']],
  ['https://basketball.exposureevents.com/272953/notre-dame-ny/documents/schedulestandingsbrackets?divisionteamid=5626819&divisionid=1461272', ['notre-dame-prep-ny']],
  ['https://basketball.exposureevents.com/281700/veritas-academy-eybl-ca/documents/schedulestandingsbrackets?divisionteamid=5675050', ['veritas-national']],
]);

// Joint EPL/Notre Dame post, reviewed 2026-11-15 against the match report.
// Approve only this post and fixture; other Instagram URLs remain untrusted.
const reviewedPrimaryResults = new Map([
  ['https://www.instagram.com/p/Dfuxw3_Jftf/', {
    schoolId: 'notre-dame-prep-ny', id: 'neprep-9808148', date: '2026-11-14',
    opponent: 'One Way Basketball Institute (FL)', state: 'post', schoolScore: 73, opponentScore: 72,
  }],
]);

// These reports were reviewed for the final score and the existing fixture identity.
const reviewedMediaResults = new Map([
  ['https://m.zhibo8.com/news/web/nba/2026-11-21/6b010986da765native.htm', {
    schoolId: 'wasatch-national', id: 'seed2027-wasatch-faith-family', date: '2026-11-20',
    opponent: 'Faith Family', opponentSchoolId: undefined, state: 'post', schoolScore: 58, opponentScore: 64,
  }],
  ['https://bbs.hupu.com/644104461.html', {
    schoolId: 'veritas-national', id: 'seed2027-veritas-bella-vista', date: '2026-11-20',
    opponent: 'CIA Bella Vista', opponentSchoolId: 'bella-vista', state: 'post', schoolScore: 51, opponentScore: 64,
  }],
]);

const nikeBoxScoreFixtures = new Map([
  ['https://scholastic.nikeeyb.com/api/current/games/cd229bd4-7c02-5a2c-bfc9-1b09fb68bf65', {
    schoolId: 'wasatch-national', id: 'seed2027-wasatch-faith-family', date: '2026-11-20',
    opponent: 'Faith Family', opponentSchoolId: undefined, state: 'post',
  }],
  ['https://scholastic.nikeeyb.com/api/current/games/21fbc22e-5178-5442-b95b-e30e4b28ee05', {
    schoolId: 'veritas-national', id: 'seed2027-veritas-bella-vista', date: '2026-11-20',
    opponent: 'CIA Bella Vista', opponentSchoolId: 'bella-vista', state: 'post',
  }],
]);

function reviewedResult(url) {
  return reviewedPrimaryResults.get(url) || reviewedMediaResults.get(url);
}

function sourceUrl(value, schoolId, allowMedia = false, record) {
  let url;
  try { url = new URL(value); } catch { throw new Error('invalid high school source URL'); }
  const hosts = [...Object.values(SCHOOLS).map(school => new URL(school.url).hostname), ...extraHosts];
  const isProvidenceFeed = schoolId === 'providence-tn-varsity' && url.href === BALLFROG_URL;
  const nikeFixture = nikeBoxScoreFixtures.get(url.href);
  const isNikeBoxScore = nikeFixture && record &&
    Object.entries(nikeFixture).every(([field, expected]) => record[field] === expected);
  const isNike = nikeFixture ? isNikeBoxScore : isNikeSource(url.href, record);
  const isOpponentSchedule = url.href === PAUL_VI_URL &&
    schoolId === 'wasatch-national' && record?.season === 2027 && record.date === '2027-01-30' &&
    record.id === 'pvi-2021271' && record.sourceNativeId === record.id && record.opponent === 'St. Paul VI' &&
    !record.opponentSchoolId;
  const isTournamentSource = isOpponentSchedule || isGamebookFixture(url.href, record) || reviewedTournamentSources.get(url.href)?.includes(schoolId) ||
    (url.href === nashville.url && nashville.isNashvilleFixture(record));
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' ||
      (!hosts.includes(url.hostname) && !isProvidenceFeed && !isNike && !isTournamentSource &&
       verifiedMediaSources.get(url.href) !== schoolId && !isReviewedPalosReport(url.href, record) &&
       reviewedResult(url.href)?.schoolId !== schoolId && !(allowMedia && isMediaUrl(url.href))) ||
      url.href.length > 500) throw new Error('unapproved high school source URL');
  return url.href;
}

function gameTime(record) {
  const { date, localTime } = record;
  const timeZone = record.timeZone || SCHOOLS[record.schoolId]?.timeZone;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  if (!valid) throw new Error('invalid high school game date');
  if (!['America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles',
    'America/Puerto_Rico', 'Pacific/Honolulu'].includes(timeZone)) throw new Error('unsupported venue time zone');
  // This placeholder is deliberately paired with timeKnown=false and a source
  // date. It never schedules a tip-off reminder or an active provider check.
  if (!localTime) return { startsAt: `${date} 12:00:00`, dateKey: date, timeKnown: false, timeZone };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(localTime)) throw new Error('invalid tipoff time');
  const target = `${date}T${localTime}`;
  const local = Date.parse(`${target}:00Z`);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const offsets = timeZone === 'Pacific/Honolulu' ? [10] : [4,5,6,7,8];
  const candidates = offsets.map(offset => new Date(local + offset * 3600000)).filter(at => {
    const p = Object.fromEntries(formatter.formatToParts(at).map(part => [part.type, part.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === target;
  });
  if (candidates.length !== 1) throw new Error('ambiguous or nonexistent local tipoff time');
  const iso = candidates[0].toISOString();
  return { startsAt: iso.slice(0, 19).replace('T',' '), dateKey: chinaDate(iso), timeKnown: true, timeZone };
}

function statsMap(input, score) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid player stats');
  const result = {};
  for (const [label, value] of Object.entries(input)) {
    if (['PTS','REB','AST','STL','BLK','TO','PF','OREB','DREB'].includes(label)) {
      if (!/^\d{1,3}$/.test(String(value)) || Number(value) > (label === 'PTS' ? score : 100))
        throw new Error(`invalid player stat ${label}`);
    } else if (label === 'MIN') {
      if (!/^(?:\d{1,2}(?:\.[0-9])?|\d{1,2}:[0-5]\d|<1)$/.test(String(value))) throw new Error('invalid MIN stat');
    } else if (['FG','3PT','FT'].includes(label)) {
      const pair = /^(\d{1,3})-(\d{1,3})$/.exec(String(value));
      if (!pair || Number(pair[1]) > Number(pair[2])) throw new Error(`invalid shooting stat ${label}`);
    } else throw new Error(`unknown player stat ${label}`);
    result[label] = String(value);
  }
  if (!Object.keys(result).length) throw new Error('empty player stats');
  if (result.FG && result['3PT'] && result.FT && result.PTS != null &&
      2 * Number(result.FG.split('-')[0]) + Number(result['3PT'].split('-')[0]) + Number(result.FT.split('-')[0]) !== Number(result.PTS))
    throw new Error('player points disagree with shooting stats');
  return result;
}

function normalizeRecord(record) {
  if (!record || typeof record !== 'object' || !SCHOOLS[record.schoolId]) throw new Error('unknown high school team/school');
  if (record.season !== SEASON || record.date < '2026-07-01' || record.date > '2027-06-30') throw new Error('unverified high school season');
  if (!['pre','post'].includes(record.state)) throw new Error('high school live states are disabled');
  if (record.scheduleStatus != null && (!['cancelled','postponed'].includes(record.scheduleStatus) || record.state !== 'pre'))
    throw new Error('invalid schedule cancellation/postponement');
  if (record.sourceNativeId != null && !/^[a-zA-Z0-9_-]{1,48}$/.test(record.sourceNativeId)) throw new Error('invalid source native id');
  if (!['home','away','neutral','unknown'].includes(record.venue)) throw new Error('invalid game venue');
  if (record.opponentSchoolId && (!SCHOOLS[record.opponentSchoolId] || record.opponentSchoolId === record.schoolId))
    throw new Error('invalid opponent school');
  if (typeof record.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(record.id)) throw new Error('invalid stable game id');
  if (typeof record.opponent !== 'string' || !record.opponent.trim() || record.opponent.length > 120 || /[<>]/.test(record.opponent)) throw new Error('invalid opponent');
  const source = sourceUrl(record.sourceUrl, record.schoolId, Boolean(record.evidence), record);
  if (isScoreOnlySchedule(source) && record.players?.some(row => row?.dnp ||
      Object.keys(row?.stats || {}).some(k => !row.statSources?.[k])))
    throw new Error('score-only schedule requires separate player evidence');
  const reviewed = reviewedResult(source);
  if (reviewed && Object.entries(reviewed).some(([key,value]) => record[key] !== value))
    throw new Error('reviewed result mismatch');
  const reviewedMedia = reviewedMediaResults.has(source);
  if (reviewedMedia && record.players?.length && !(isHupuUrl(source) && record.evidence?.sourceUrl === source))
    throw new Error('reviewed media result accepts scores only');
  if (reviewed && (record.players || []).some(row => row.stats && Object.keys(row.stats).some(key =>
    !record.evidence || !isMediaUrl(row.statSources?.[key]) || row.statSources[key] !== record.evidence.sourceUrl)))
    throw new Error('reviewed result statistics require separate media evidence');
  validateMediaRecord(record);
  if (record.location != null && (typeof record.location !== 'string' || record.location.length > 200)) throw new Error('invalid game location');
  const time = gameTime(record);
  if (record.scheduleStatus) time.timeKnown = false;
  const isFinal = record.state === 'post';
  const suppliedScores = record.schoolScore != null || record.opponentScore != null;
  if (!isFinal && (suppliedScores || record.players?.length)) throw new Error('scores and player stats require an explicit final');
  if (isFinal && (![record.schoolScore, record.opponentScore].every(n => Number.isInteger(n) && n >= 0 && n <= 250) ||
    record.schoolScore === record.opponentScore)) throw new Error('invalid final score');
  const members = KNOWN_HIGH_SCHOOL_PLAYERS.filter(p => p.schoolId === record.schoolId || p.schoolId === record.opponentSchoolId);
  if (record.players != null && !Array.isArray(record.players)) throw new Error('invalid player rows');
  const ids = new Set();
  for (const row of record.players || []) {
    if (!members.some(p => p.id === row?.playerId) || ids.has(row.playerId)) throw new Error('player does not belong to school or duplicate player');
    ids.add(row.playerId);
  }
  const players = members.map(member => {
    const row = record.players?.find(p => p.playerId === member.id);
    const identity = { playerId: member.id, teamId: member.schoolId };
    if (!isFinal) return { ...identity, state: 'pre', stats: null };
    if (row?.dnp === true) {
      if (!row.reason?.trim() || row.reason.length > 120 || row.stats != null) throw new Error('explicit DNP requires reason and no stats');
      return { ...identity, state: 'dnp', reason: row.reason.trim(), stats: null };
    }
    if (row?.stats) {
      const stats=statsMap(row.stats,member.schoolId === record.schoolId ? record.schoolScore : record.opponentScore);
      let statSources;
      if(row.statSources){
        if(typeof row.statSources!=='object'||Array.isArray(row.statSources)||Object.keys(row.statSources).some(k=>!Object.hasOwn(stats,k)))throw Error('invalid statistic provenance');
        statSources=Object.fromEntries(Object.entries(row.statSources).map(([key,url])=>{
          const approved=sourceUrl(url,record.schoolId,Boolean(record.evidence),record);
          if(isScoreOnlySchedule(approved))throw Error('score-only schedule cannot prove player statistics');
          if(reviewedResult(approved) && !(approved===source && isHupuUrl(approved) && record.evidence?.sourceUrl===approved))
            throw new Error('score-only source cannot prove player statistics');
          return [key,approved];
        }));
      }
      return { ...identity,state:'ready',stats,...(statSources?{statSources}:{} ) };
    }
    return { ...identity, state: 'missing', reason: '赛后个人统计待更新', stats: null };
  });
  const gamebook = isGamebookFixture(source, record) ? boxes[record.date] : null;
  const metadata = { timeKnown: time.timeKnown, sourceDate: record.date, sourceDateLabel: '美国当地日期', sourceRecordId: record.id,
    sourceSchoolId: record.schoolId, neutralSite: record.venue === 'neutral', homeAwayKnown: record.venue !== 'unknown',
    sourceObservedId: record.id,
    sourceNativeId: gamebook ? gamebookId(record.date) : record.sourceNativeId || null,
    scheduleStatus: record.scheduleStatus || null,
    sourceUrl: source, dataSource: reviewedMedia || isMediaUrl(source) ? 'verified-media-import' : 'high-school-official', liveSupported: false,
    venue: record.venue, location: record.location || (record.venue === 'home' ? SCHOOLS[record.schoolId].location : null), timeZone: time.timeZone };
  const school = { id: record.schoolId, name: SCHOOLS[record.schoolId].name, logo: SCHOOLS[record.schoolId].logo, ...metadata,
    score: isFinal ? String(record.schoolScore) : null, winner: isFinal ? record.schoolScore > record.opponentScore : null };
  const opponent = { id: record.opponentSchoolId || 'hs-opp-' + createHash('sha256').update(record.opponent.trim().toLowerCase()).digest('hex').slice(0, 20),
    name: record.opponent.trim(), logo: SCHOOLS[record.opponentSchoolId]?.logo || null,
    ...metadata, score: isFinal ? String(record.opponentScore) : null,
    winner: isFinal ? record.opponentScore > record.schoolScore : null };
  const home = record.venue === 'away' ? opponent : school;
  const away = record.venue === 'away' ? school : opponent;
  const eventId = 'official-hs-' + createHash('sha256').update(`${record.schoolId}:${record.id}`).digest('hex').slice(0, 32);
  return { league: LEAGUE, eventId, season: SEASON, bootstrap: record.bootstrap === true, ...time, home, away,
    state: record.state, name: `${away.name} at ${home.name}`,
    statusText: record.scheduleStatus === 'cancelled' ? '比赛取消' : record.scheduleStatus === 'postponed' ? '比赛延期（时间待确认）' :
      isFinal ? '比赛结束' : time.timeKnown ? '未开始（无直播）' : '时间待定（美国当地日期）',
    ...(gamebook ? gamebookDetail(record, gamebook, school, opponent) : { period: 0 }),
    players, schoolId: record.schoolId, sourceUrl: source,
    ...(record.evidence?{evidence:record.evidence}:{} ) };
}

module.exports = { normalizeRecord, gameTime, sourceUrl, statsMap, BALLFROG_URL };
