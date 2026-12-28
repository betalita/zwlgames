'use strict';

// Reviewed 2026-27 pairs only. A withdrawal by itself can be reversible.
// The second marker ties an archived copy to the confirmed retained fixture.
const DUPLICATES = [
  {
    schoolId: 'providence-tn-varsity', date: '2026-11-20', opponent: 'Baylor',
    keepId: 'official-hs-6cc65666087d1c88589ca2fa907a2f2e',
    duplicateId: 'official-hs-c5f82bc48584b923124fbd6dce5dba62',
    keepSourceId: '03ef2b45c96405b4601ad3f05b22da40',
    duplicateSourceId: 'mp-987a7478-3745-42e5-bc82-6555d44126e3',
    opponentId: 'hs-opp-2c96398674dbc4e58b55', player: 'liuzhenhe', score: ['44', '60'],
    tip: '2026-11-21 00:00:00', location: 'Murfreesboro, TN', venue: 'home'
  },
  {
    schoolId: 'notre-dame-prep-ny', date: '2026-11-20', opponent: 'Peddie School (NJ)',
    keepId: 'official-hs-dba527697ede25ae40a803601615e995',
    duplicateId: 'official-hs-f4d054dcd6520b8ffc2eed7c7be298ac',
    keepSourceId: 'neprep-9967170', duplicateSourceId: 'neprep-9534420',
    opponentId: 'hs-opp-e9b73b4e55656f0d3d48', player: 'zhangziyi', score: ['65', '70'],
    tip: '2026-11-21 00:30:00', location: 'Mercersburg', venue: 'neutral', placeholder: true
  }
];

const duplicatePair = eventId => DUPLICATES.find(pair => pair.duplicateId === eventId);

function isDuplicateRow(row) {
  const pair = duplicatePair(row.event_id || row.id || row.eventId);
  if (!pair) return false;
  const raw = row.home_json || row.home;
  const home = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return home?.sourceWithdrawn === true && home.duplicateOf === pair.keepId;
}

module.exports = { DUPLICATES, duplicatePair, isDuplicateRow };
