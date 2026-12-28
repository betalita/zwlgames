'use strict';

const { createHash } = require('node:crypto');
const { LEAGUE, SEASON, TRACKED_SCHOOLS } = require('./high-school-roster');

// Both sides hash the JSON as published, including the evidence and game order.
// An ordering change can cost one pinned fetch, never a missed correction.
function schoolStamp(entry, check) {
  return {
    digest: createHash('sha256').update(JSON.stringify([entry.schoolId, entry.mode, entry.games,
      check?.partialSchedule != null])).digest('hex'),
    mode: entry.mode, fetchedAt: entry.fetchedAt, attemptedAt: check?.attemptedAt, status: check?.status,
  };
}

function checkpoint(snapshot) {
  const ids = Object.keys(TRACKED_SCHOOLS);
  if (snapshot?.schemaVersion !== 1 || snapshot.league !== LEAGUE || snapshot.season !== SEASON ||
      snapshot.schools?.length !== ids.length || Object.keys(snapshot.schoolChecks || {}).length !== ids.length) return;
  const schools = {};
  for (const entry of snapshot.schools) {
    const id = entry.schoolId, check = snapshot.schoolChecks[id];
    if (!Object.hasOwn(TRACKED_SCHOOLS, id) || Object.hasOwn(schools, id) || !check ||
        entry.mode !== 'automatic' || check.status !== 'ok') return;
    schools[id] = schoolStamp(entry, check);
  }
  return { version: 1, season: SEASON, schools };
}

module.exports = { schoolStamp, checkpoint };
