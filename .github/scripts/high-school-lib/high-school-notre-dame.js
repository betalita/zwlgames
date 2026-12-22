'use strict';

const { isDeepStrictEqual } = require('node:util');
const { normalizeRecord } = require('./high-school-records');
const { organizerFor } = require('./high-school-tournaments');

// Crosswalk verified against the two registered squad feeds (snapshot
// 8c9b455fd). Neither a similar opponent name nor a score proves identity.
const SCHOOL = 'notre-dame-prep-ny';
const DATE = '2026-12-20';
const BASKETBULL = 'basketbull-43456957';
const NEPREP = 'neprep-10124852';
const ROOT = 'https://www.neprepbasketball.net/team/272487/';
const SITE = 'BasketBull HoopsFest, University of Saint Joseph, West Hartford, CT';
const OPPONENT = 'St. Thomas More Prep';
const isNotreDameFixture = row => row.schoolId === SCHOOL && (row.id === BASKETBULL || row.id === NEPREP);

function verified(row, now) {
  if (row.schoolId !== SCHOOL || row.season !== 2027 || row.date !== DATE || row.opponentSchoolId != null ||
      row.venue !== 'neutral' || row.timeZone !== 'America/New_York' || row.scheduleStatus || row.bootstrap) return false;
  const native = row.sourceNativeId === NEPREP &&
    row.sourceUrl === ROOT + (row.state === 'post' ? 'games' : 'schedule');
  if (row.id === NEPREP) {
    if (!native || row.opponent !== 'St Thomas More Prep (CT)' || row.location !== 'St Joes U' ||
        row.localTime != null && row.localTime !== '13:15') return false;
  } else if (row.id !== BASKETBULL || row.localTime !== '13:15' || row.location !== SITE ||
             row.opponent !== OPPONENT || row.sourceNativeId != null && row.sourceNativeId !== NEPREP ||
             !native && !organizerFor(row)) return false;
  try { normalizeRecord(row); } catch { return false; }
  return row.state !== 'post' || now.getTime() >= Date.parse(DATE + 'T13:15:00-05:00');
}

// Check each feed generation independently for doubleheaders, then use the
// reviewed organizer row from either generation. Never manufacture a tipoff
// from a NEPrep-only schedule. Keep the result URL and all player provenance.
function reconcileNotreDame(previous, current, now, warn = () => {}) {
  const unchanged = { previous, current };
  if (current?.schoolId !== SCHOOL) return unchanged;
  const match = entry => (entry?.games || []).filter(row => isNotreDameFixture(row) || row.date === DATE);
  const past = match(previous), fresh = match(current), all = [...past, ...fresh];
  // A targeted refresh can copy unobserved records by reference. A successful
  // fetch for another date gives no new evidence for this particular pair.
  if (!fresh.some(row => isNotreDameFixture(row) && !past.includes(row))) return unchanged;
  const anchor = all.find(row => row.id === BASKETBULL);
  if (!anchor || !all.some(row => row.id === NEPREP || row.sourceNativeId === NEPREP)) return unchanged;
  if (all.some(row => !verified(row, now)) ||
      [past, fresh].some(rows => new Set(rows.map(row => row.id)).size !== rows.length)) {
    warn(anchor, 'Notre Dame fixture identity, tipoff or doubleheader ambiguous');
    return unchanged;
  }
  function resolved(rows) {
    const finals = rows.filter(row => row.state === 'post');
    if (finals.length === 2) {
      const [a, b] = finals;
      if (a.schoolScore !== b.schoolScore || a.opponentScore !== b.opponentScore ||
          a.players?.length && b.players?.length && !isDeepStrictEqual(a.players, b.players)) return null;
    }
    const source = finals.find(row => row.players?.length) || finals.find(row => row.id === BASKETBULL) ||
      finals[0] || rows.find(row => row.id === BASKETBULL) || rows[0];
    if (!source) return;
    const result = { ...source, id: BASKETBULL, sourceNativeId: NEPREP, opponent: anchor.opponent,
      location: anchor.location, localTime: anchor.localTime };
    // Evidence tied to a different spelling must still validate on the merged row.
    try { normalizeRecord(result); } catch { return null; }
    return result;
  }
  const old = resolved(past), incoming = resolved(fresh);
  if (old === null || incoming === null) {
    warn(anchor, 'Notre Dame conflicting finals or player evidence');
    if (!old) return unchanged;
  }
  function replace(entry, rows, result) {
    if (!entry || !rows.length) return entry;
    return { ...entry, games: entry.games.filter(row => !rows.includes(row) || row === rows[0])
      .map(row => row === rows[0] ? result : row) };
  }
  return { previous: replace(previous, past, old), current: replace(current, fresh, incoming || old) };
}

function reconcileNotreDameChecks(schools, checks, now, previous) {
  const entry = schools.find(entry => entry.schoolId === SCHOOL);
  if (entry?.fetchedAt !== now.toISOString() || previous?.schools?.includes(entry)) return;
  const games = entry.games;
  const merged = games?.find(row => row.id === BASKETBULL && row.sourceNativeId === NEPREP);
  if (!merged || !verified(merged, now) || games.some(row => row.id === NEPREP)) return;
  const native = SCHOOL + ':' + NEPREP, key = SCHOOL + ':' + BASKETBULL;
  // A full refresh can discover the organizer after a NEPrep-only publication.
  // Transfer this round's real probe, never a stale placeholder deadline.
  if (checks[native]?.lastCheckedAt === now.toISOString() && checks[key]?.lastCheckedAt !== now.toISOString()) {
    checks[key] = { ...checks[native], startsAt: normalizeRecord(merged).startsAt };
  }
  delete checks[native];
}

module.exports = { reconcileNotreDame, isNotreDameFixture, reconcileNotreDameChecks };
