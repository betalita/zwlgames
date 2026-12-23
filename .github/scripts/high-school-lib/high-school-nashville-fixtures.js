'use strict';

// 2026 boys' varsity bracket only. The EYBL exhibition games at the same
// venue retain their Nike IDs and separate source.
const url = 'https://battle-for-nashville.com/boys';
const schoolId = 'providence-tn-varsity';
const openingId = '0e4b53b5fe32444bef5ab4e719e12399';
const slots = {
  G2: [openingId, '28', '16:30', ['Knox Webb']],
  QF1: ['bfn-2026-qf1', '29', '12:00', ['Houston', 'Page']],
  C1: ['bfn-2026-c1', '29', '09:00', ['Houston', 'Page']],
  SF1: ['bfn-2026-sf1', '30', '19:30', ['Brentwood Academy', 'Brentwood', 'Briarcrest', 'Kirkwood']],
  CS1: ['bfn-2026-cs1', '30', '12:00', ['Brentwood Academy', 'Brentwood', 'Briarcrest', 'Kirkwood']],
  Final: ['bfn-2026-final', '31', '13:30'],
  'Cons. Final': ['bfn-2026-cons-final', '31', '10:30'],
};
const opposite = ['North Mecklenburg (NC)', "St. George's", 'Whitehaven', 'Goodpasture',
  'BGA', 'Bryant (AR)', 'Great Crossing (KY)', 'Independence'];
function isNashvilleFixture(row) {
  return row?.schoolId === schoolId && !row.opponentSchoolId && row.season === 2027 &&
    row.venue === 'neutral' && row.timeZone === 'America/Chicago' &&
    Object.values(slots).some(([id, day, time, teams = opposite]) =>
      row.id === id && row.date === '2026-12-' + day && row.localTime === time && teams.includes(row.opponent));
}
module.exports = { url, schoolId, slots, openingId, isNashvilleFixture };
