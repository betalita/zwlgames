'use strict';

const { REQUIRED_STATS } = require('./high-school-lib/high-school-postgame');
const { createHash } = require('node:crypto');
const { HIGH_SCHOOL_PLAYERS } = require('./high-school-lib/high-school-roster');
const { isMediaUrl } = require('./high-school-lib/high-school-media-evidence');
const { organizerFor } = require('./high-school-lib/high-school-tournaments');
const { url: bracketUrl } = require('./high-school-lib/high-school-iolani');
const { NIKE_BOX_PREFIX } = require('./high-school-lib/high-school-nike');

const checkKey = row => row.schoolId + ':' + row.id;

// Only plan reads. The identity checks and publication merge still see the
// original records, including both sides of a game and potential conflicts.
function classifyGap(row) {
  if (row.scheduleStatus) return { kind:'closed', fields:[] };
  if (row.state !== 'post') return { kind:'score', fields:REQUIRED_STATS };
  const missing = new Set();
  let absent = false;
  for (const member of HIGH_SCHOOL_PLAYERS) {
    if (member.schoolId !== row.schoolId && member.schoolId !== row.opponentSchoolId) continue;
    const player = row.players?.find(p => p.playerId === member.id);
    if (player?.dnp === true && player.reason?.trim()) continue;
    if (!player?.stats || !Object.keys(player.stats).length) absent = true;
    for (const field of REQUIRED_STATS) {
      const value = player?.stats?.[field];
      if (value == null || ['', '-', '--', '—'].includes(String(value))) missing.add(field);
    }
  }
  return { kind:absent ? 'player' : missing.size ? 'fields' : 'complete', fields:[...missing] };
}

// A seed or a score-only rebuild must not reopen a completed box. Do not
// suppress evidence for a reschedule, a changed opponent or a disputed score.
function stillNeedsData(row, saved) {
  if (!classifyGap(row).fields.length) return false;
  const prior = saved.get(checkKey(row));
  if (!prior || prior.state !== 'post' || prior.date !== row.date || prior.opponent !== row.opponent ||
      prior.opponentSchoolId !== row.opponentSchoolId || prior.season !== row.season ||
      prior.localTime && row.localTime && (prior.localTime !== row.localTime || prior.timeZone !== row.timeZone) ||
      prior.sourceNativeId && row.sourceNativeId && prior.sourceNativeId !== row.sourceNativeId ||
      row.state === 'post' && (row.schoolScore !== prior.schoolScore || row.opponentScore !== prior.opponentScore)) return true;
  return classifyGap(prior).fields.length > 0;
}

// Brackets without box scores can still establish the next opponent while
// the tournament is running. Full discovery is never filtered by this plan.
function planSources(entry, checks, checkpoints, now) {
  const saved = new Map((entry?.games || []).map(row => [checkKey(row), row]));
  if (!checks) return { saved, nike:true };
  const scores = new Set();
  let nike = false;
  for (const key of checks) {
    const row = saved.get(key);
    if (!row) continue;
    const bracket = row.sourceUrl === bracketUrl;
    const media = isMediaUrl(row.sourceUrl);
    const attempts = checkpoints?.[key]?.attempts || 0;
    if (row.state !== 'post' || media || row.sourceUrl.startsWith('https://www.maxpreps.com/') ||
        bracket && now < new Date('2026-12-23T12:00:00Z')) scores.add(key);
    // Some school schedule IDs become EYBL IDs on the first lookup. A
    // confirmed independent bracket doesn't need repeated EYBL discovery.
    if (!bracket && (!organizerFor(row) || !attempts)) nike = true;
  }
  return { saved, scores, nike };
}

// Supplements share the existing four per-school detail slots with LegitGM.
// A failed network read costs one slot. Cached reads never cost another slot.
function detailBudget(read, cache, skipped) {
  let remaining = 4;
  return {
    get remaining() { return remaining; },
    async supplement(url, options) {
      const debit = !cache.has(url);
      if (debit) {
        if (remaining <= 1) throw Error('supplement request limit');
        remaining--;
      }
      try { return await read(url, options); }
      catch (error) {
        if (debit && skipped?.has(error.message)) remaining++;
        throw error;
      }
    },
  };
}

// Only a successfully verified, complete official box can suppress a repeat.
// Keep the first verification and a daily correction opportunity throughout
// Nike's existing seven-day horizon. A changed feed identity bypasses reuse.
function nikeReviews(previous, now) {
  const boxReviews = {};
  const day = now.toISOString().slice(0, 10);
  const signature = game => createHash('sha256').update(JSON.stringify(game)).digest('hex');
  for (const entry of previous?.schools || []) {
    for (const row of entry.games) {
      const id = row.sourceNativeId?.slice(5);
      const review = previous?.boxReviews?.[id];
      if (review?.day === day && row.sourceUrl === NIKE_BOX_PREFIX + id &&
          /^[a-f\d]{64}$/.test(review.signature))
        boxReviews[id] = { day, signature:review.signature };
    }
  }
  return {
    boxReviews,
    shouldReadBox(match, game) {
      return !match || match.sourceUrl !== NIKE_BOX_PREFIX + game.id || classifyGap(match).kind !== 'complete' ||
        previous?.boxReviews?.[game.id]?.day !== day ||
        previous.boxReviews[game.id].signature !== signature(game);
    },
    onBoxRead(game, row) {
      if (classifyGap(row).kind === 'complete') boxReviews[game.id] = { day, signature:signature(game) };
    },
  };
}

module.exports = { checkKey, classifyGap, stillNeedsData, planSources, detailBudget, nikeReviews };
