'use strict';

// Reviewed against both captures of each organizer page on 2026-12-27.
// Only played lines are recorded. A jersey is not an identity across games.
// Totals use the same order as the stats following [jersey, name, starter].
// The organizer's TEAM line accounts for [offensive boards, defensive boards,
// turnovers] outside individual lines. Never assign these to a player.
const labels = ['MIN','PTS','REB','AST','STL','BLK','TO','PF','OREB','DREB','FG','3PT','FT'];
const details = {
  '2026-11-30': {
    school: {
      periods: [20,19,13,15], team: [0,1,1],
      totals: [160,67,29,20,9,4,15,5,5,24,"24-43","9-16","10-13"],
      rows: [
        ["0","Fischer Ritcheske",false,17,0,4,1,1,0,1,2,1,3,"0-2","0-1","0-0"],
        ["2","Luke Dalis",true,29,30,4,3,2,0,1,0,1,3,"10-11","6-6","4-5"],
        ["3","Tavien Bell",true,15,2,2,2,1,0,1,1,0,2,"1-3","0-2","0-0"],
        ["4","Noah Westburg",true,24,9,5,1,0,0,1,1,1,4,"4-8","1-2","0-0"],
        ["5","Grant Beshear",false,9,4,3,1,2,0,3,0,1,2,"2-3","0-0","0-0"],
        ["14","Chance Voytilla",false,1,0,0,0,0,0,1,0,0,0,"0-0","0-0","0-0"],
        ["22","Jonas Hong",false,10,4,0,3,1,0,0,0,0,0,"1-2","1-1","1-1"],
        ["23","Jackson Reese",false,3,0,0,1,0,0,0,0,0,0,"0-0","0-0","0-0"],
        ["24","Owen Hardesty",true,25,3,4,2,1,0,1,0,1,3,"1-5","0-1","1-1"],
        ["33","Max Cui",true,27,15,6,6,1,4,5,1,0,6,"5-9","1-3","4-6"],
      ],
    },
    opponent: {
      periods: [12,11,21,16], team: [0,1,0],
      totals: [160,60,32,19,9,2,10,16,16,16,"24-64","9-30","3-3"],
      rows: [
        ["1","Tyler Emrani",true,25,9,3,5,1,0,0,5,2,1,"3-9","1-3","2-2"],
        ["2","Dylan Alexander",true,32,21,3,1,2,0,1,3,2,1,"8-19","5-11","0-0"],
        ["3","Rafael Rivera",true,29,20,5,3,2,0,3,2,1,4,"8-20","3-11","1-1"],
        ["4","Nikkos Moshe",true,22,2,5,3,1,0,1,0,3,2,"1-5","0-3","0-0"],
        ["5","Aviel Fattal",false,15,0,3,1,0,0,1,4,3,0,"0-1","0-0","0-0"],
        ["14","Josh Kopp",false,2,0,0,0,0,0,2,0,0,0,"0-1","0-1","0-0"],
        ["22","Andrew Netty",false,3,0,4,0,1,0,0,0,2,2,"0-0","0-0","0-0"],
        ["25","Arda Kucukbardakci",true,32,8,8,6,2,2,2,2,3,5,"4-9","0-1","0-0"],
      ],
    },
  },
  '2026-12-02': {
    school: {
      periods: [18,14,14,18], team: [0,4,0],
      totals: [160,64,34,16,9,2,13,5,8,26,"26-48","7-17","5-7"],
      rows: [
        ["0","Fischer Ritcheske",false,15,4,4,2,0,0,0,1,2,2,"1-4","0-2","2-2"],
        ["2","Luke Dalis",true,30,14,3,1,1,0,1,0,1,2,"5-8","2-5","2-2"],
        ["3","Tavien Bell",true,20,5,4,4,1,0,4,1,1,3,"2-5","1-2","0-0"],
        ["4","Noah Westburg",true,17,6,3,1,2,0,1,1,1,2,"2-5","2-2","0-0"],
        ["5","Grant Beshear",false,8,6,5,0,0,0,0,0,1,4,"3-6","0-0","0-0"],
        ["22","Jonas Hong",false,8,3,0,0,0,0,0,0,0,0,"1-3","1-2","0-0"],
        ["23","Brandon Bell",false,1,0,0,0,0,0,0,0,0,0,"0-0","0-0","0-0"],
        ["24","Owen Hardesty",true,24,11,4,2,4,0,1,1,1,3,"5-6","1-2","0-2"],
        ["30","Jackson Reese",false,6,0,0,1,0,0,1,0,0,0,"0-1","0-1","0-0"],
        ["33","Max Cui",true,31,15,7,5,1,2,5,1,1,6,"7-10","0-1","1-1"],
      ],
    },
    opponent: {
      periods: [6,12,23,7], team: [0,0,0],
      totals: [160,48,22,12,4,2,11,7,7,15,"19-51","6-27","4-6"],
      rows: [
        ["0","Jeremiah Howell",true,28,3,0,1,1,0,1,1,0,0,"1-3","1-1","0-0"],
        ["3","Chase Coleman",true,31,6,4,1,1,1,2,2,1,3,"2-11","2-11","0-0"],
        ["4","Landon George",true,26,11,4,1,0,0,1,3,1,3,"3-6","2-4","3-4"],
        ["5","Ryan Figueroa",true,32,11,5,6,1,0,3,0,1,4,"5-17","1-10","0-0"],
        ["10","Jaythan Pinckney",true,32,17,9,2,0,1,4,1,4,5,"8-14","0-1","1-2"],
        ["23","Josiah Howell",false,11,0,0,1,1,0,0,0,0,0,"0-0","0-0","0-0"],
      ],
    },
  },
  '2026-12-03': {
    school: {
      periods: [17,16,7,15], team: [1,2,0],
      totals: [160,55,24,15,5,3,16,12,8,16,"21-42","6-15","7-9"],
      rows: [
        ["0","Fischer Ritcheske",false,14,5,1,0,1,0,0,1,1,0,"2-3","1-1","0-0"],
        ["2","Luke Dalis",true,32,8,2,4,2,0,2,3,0,2,"3-11","2-7","0-0"],
        ["3","Tavien Bell",true,19,7,1,3,0,0,5,0,0,1,"3-5","1-2","0-0"],
        ["4","Noah Westburg",true,15,7,1,1,2,0,1,2,1,0,"3-6","1-2","0-0"],
        ["5","Grant Beshear",false,17,10,4,0,0,0,2,2,2,2,"4-5","0-0","2-2"],
        ["22","Jonas Hong",false,3,0,0,0,0,0,1,0,0,0,"0-0","0-0","0-0"],
        ["23","Brandon Bell",false,3,0,0,0,0,0,0,0,0,0,"0-0","0-0","0-0"],
        ["24","Owen Hardesty",true,25,2,3,1,0,1,3,2,1,2,"1-2","0-0","0-0"],
        ["33","Max Cui",true,32,16,9,6,0,2,2,2,2,7,"5-10","1-3","5-7"],
      ],
    },
    opponent: {
      periods: [12,23,14,12], team: [5,2,0],
      totals: [160,61,26,13,7,3,13,9,12,14,"20-47","12-25","9-12"],
      rows: [
        ["0","Kingsley Edwards",true,32,28,2,4,4,0,2,1,0,2,"9-12","8-11","2-2"],
        ["1","Bryce Fletcher",true,32,20,4,5,0,0,3,1,2,2,"7-15","1-5","5-6"],
        ["4","Coleman Armstrong",true,22,0,1,0,0,0,1,2,1,0,"0-3","0-1","0-0"],
        ["11","Boston Horne",true,31,4,7,3,2,2,3,1,1,6,"1-7","0-0","2-4"],
        ["12","Noah Burgess",false,22,3,4,1,0,0,2,2,2,2,"1-3","1-3","0-0"],
        ["24","Marcos Juarez",true,21,6,1,0,1,1,2,2,1,0,"2-7","2-5","0-0"],
      ],
    },
  },
  '2026-12-05': {
    school: {
      periods: [19,15,12,17], team: [1,1,0],
      totals: [160,63,36,16,4,0,10,11,9,27,"23-48","5-15","12-19"],
      rows: [
        ["0","Fischer Ritcheske",false,14,3,4,1,0,0,1,1,1,3,"1-1","0-0","1-3"],
        ["2","Luke Dalis",true,22,18,2,1,0,0,1,0,0,2,"4-9","2-6","8-9"],
        ["3","Tavien Bell",true,16,2,2,2,0,0,2,3,0,2,"1-7","0-1","0-0"],
        ["4","Noah Westburg",true,21,15,6,3,0,0,0,0,2,4,"7-9","1-2","0-0"],
        ["5","Grant Beshear",false,15,11,3,0,1,0,0,0,1,2,"5-10","1-2","0-1"],
        ["14","Chance Voytilla",false,8,2,2,1,1,0,2,2,1,1,"1-1","0-0","0-0"],
        ["22","Jonas Hong",false,8,0,1,1,0,0,0,1,0,1,"0-1","0-0","0-0"],
        ["23","Brandon Bell",false,4,3,1,0,0,0,0,0,0,1,"1-2","1-2","0-0"],
        ["24","Owen Hardesty",true,18,0,3,2,0,0,0,0,1,2,"0-1","0-0","0-0"],
        ["30","Jackson Reese",false,10,0,0,2,0,0,0,0,0,0,"0-1","0-1","0-2"],
        ["33","Max Cui",true,24,9,10,3,2,0,4,4,2,8,"3-6","0-1","3-4"],
      ],
    },
    opponent: {
      periods: [10,8,13,19], team: [0,2,1],
      totals: [160,50,21,13,4,1,9,16,2,19,"18-48","10-23","4-4"],
      rows: [
        ["2","Matthew Diggs",true,31,6,5,4,3,0,0,3,1,4,"2-6","1-2","1-1"],
        ["3","Brandon Bares",false,4,0,0,0,0,0,0,0,0,0,"0-1","0-0","0-0"],
        ["10","Fletcher Freeman",true,22,11,2,1,0,1,2,1,0,2,"4-14","3-5","0-0"],
        ["11","Dylan Burnett",true,26,2,1,0,0,0,1,1,0,1,"1-1","0-0","0-0"],
        ["12","Myles Mittelsteadt",true,28,26,7,2,1,0,2,4,0,7,"9-20","6-12","2-2"],
        ["21","Hudson Flemming",true,27,2,4,5,0,0,2,4,1,3,"1-3","0-2","0-0"],
        ["23","Miles Nash",false,1,0,0,0,0,0,1,0,0,0,"0-1","0-1","0-0"],
        ["34","Drew Wong",false,21,3,0,1,0,0,0,3,0,0,"1-2","0-1","1-1"],
      ],
    },
  },
};

const check = ok => { if (!ok) throw Error('invalid reviewed Gamebook detail'); };
const count = n => Number.isInteger(n) && n >= 0;
function statsOf(values) {
  check(values.length === labels.length && values.slice(0, 10).every(count));
  const shots = values.slice(10).map(pair => {
    check(/^\d+-\d+$/.test(pair));
    const [made, attempted] = pair.split('-').map(Number);
    check(made <= attempted);
    return [made, attempted];
  });
  const [[fg, fga], [three, threeA], [ft]] = shots;
  check(three <= fg && threeA - three <= fga - fg && values[1] === 2 * fg + three + ft);
  check(values[2] === values[8] + values[9]);
  return [...values.slice(0, 10), ...shots.flat()];
}

// Check each side once, including rebounds/turnovers assigned to the team.
// Do not reconstruct totals from incomplete player data.
function verifySide({ periods, team, totals, rows }) {
  check(periods.length === 4 && periods.every(count) && periods.reduce((a,b) => a+b) === totals[1]);
  check(team.length === 3 && team.every(count) && totals[0] === 160);
  check(rows.filter(row => row[2]).length === 5 && new Set(rows.map(row => row[0])).size === rows.length);
  const aggregate = statsOf(totals);
  const [off, def, turnovers] = team;
  const sum = aggregate.map(() => 0);
  sum[2] = off + def; sum[6] = turnovers; sum[8] = off; sum[9] = def;
  for (const [jersey,name,starter,...values] of rows) {
    check(/^\d{1,3}$/.test(jersey) && name.trim() && name !== 'TEAM' && typeof starter === 'boolean');
    check(values[0] > 0 && values[0] <= 32);
    statsOf(values).forEach((n,i) => { sum[i] += n; });
  }
  check(aggregate.every((value,i) => sum[i] === value));
}
for (const { school, opponent } of Object.values(details)) {
  verifySide(school);
  verifySide(opponent);
}

function statistics(side) {
  const output = [];
  const pct = { FG:'FG_PCT', '3PT':'THREE_PCT', FT:'FT_PCT' };
  labels.forEach((name,i) => {
    const value = side.totals[i];
    output.push({ name, value });
    if (pct[name]) {
      const [made, attempted] = value.split('-').map(Number);
      if (attempted) output.push({ name:pct[name], value:Math.round(made * 1000 / attempted) / 10 });
    }
  });
  output.push({ name:'TEAM_REB', value:side.team[0] + side.team[1] },
    { name:'TEAM_TO', value:side.team[2] },
    { name:'BENCH', value:side.rows.reduce((n,row) => n + (row[2] ? 0 : row[4]), 0) });
  return output;
}

// Only the local tracked player is tied to a durable player ID. Other rows
// stay inside this game's two team boxes, never in players/game_players.
function gamebookDetail(record, box, school, opponent) {
  const detail = details[record.date];
  const teamStats = [], boxscore = [];
  let tracked = 0;
  for (const [side, team] of [[detail.school,school],[detail.opponent,opponent]]) {
    check(String(side.totals[1]) === team.score);
    team.linescores = side.periods.map(value => ({ value }));
    teamStats.push({ teamId:team.id, statistics:statistics(side) });
    const athletes = side.rows.map(([jersey,name,starter,...values],index) => {
      const cui = side === detail.school && jersey === '33' && name === 'Max Cui';
      if (cui) {
        check(labels.every((label,i) => box.stats[label] === values[i]));
        tracked++;
      }
      const local = side === detail.school ? 's' : 'o';
      return { id:cui ? 'cuishiyi' : 'box:' + record.id + ':' + local + (index + 1),
        name, jersey, starter, didNotPlay:false, stats:values.map(String) };
    });
    boxscore.push({ teamId:team.id, groups:[{ name:'比赛', labels:[...labels], athletes }] });
  }
  check(tracked === 1);
  return { period:4, teamStats, boxscore };
}

module.exports = { details, labels, gamebookDetail };
