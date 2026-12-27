'use strict';

const palos = require('./high-school-palos-verdes');
const { details, labels } = require('./high-school-gamebook-detail');
const { isDeepStrictEqual } = require('node:util');

// Decode the two reviewed JSON arrays only. Never run publisher scripts or
// follow embedded links. The separate Take Flight player index is not needed.
function gamesFromPage(url, html) {
  const canonical = [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"/gi)];
  if (canonical.length !== 1 || canonical[0][1] !== url || ![palos.pac, palos.flight].includes(url))
    throw Error('Gamebook tournament identity mismatch');
  const [prefix, suffix] = url === palos.pac ? ['const games=', ';const $='] : ['const G=', ',P={'];
  const parts = html.split(prefix);
  const end = parts[1]?.indexOf(suffix);
  if (parts.length !== 2 || !(end > 0)) throw Error('Gamebook game list missing');
  const games = JSON.parse(parts[1].slice(0, end));
  if (!Array.isArray(games) || games.length > 200) throw Error('invalid Gamebook game list');
  return games;
}

function integer(value) {
  if (!['string','number'].includes(typeof value) || !/^\d{1,3}$/.test(String(value)))
    throw Error('invalid Gamebook statistic');
  return Number(value);
}

function statLine(line) {
  const read = k => integer(line[k]);
  const pair = (made, attempted) => read(made) + '-' + read(attempted);
  return [read('min'),read('tp'),read('treb'),read('ast'),read('stl'),read('blk'),read('to'),
    read('pf'),read('oreb'),read('dreb'),pair('fgm','fga'),pair('fgm3','fga3'),pair('ftm','fta')];
}

// Compare with the reviewed lines whose sums, shooting, minutes, and starters
// are checked by high-school-gamebook-detail. Roster-only rows never leave the page.
function verifyTeam(team, score, expected, flight) {
  if (team?.score !== score || !Array.isArray(team.players) || !Array.isArray(team.periods) ||
      team.periods.length !== 4 || team.periods.reduce((n, q) => n + integer(q), 0) !== score)
    throw Error('Gamebook final totals mismatch');
  const rows = [];
  let carry;
  for (const player of team.players) {
    const played = integer(player.gp), started = integer(flight ? player.starter : player.gs);
    const jersey = flight ? player.num : player.uni;
    const line = flight ? player.s : player;
    if (played > 1 || started > played) throw Error('Gamebook participation mismatch');
    if (player.name === 'TEAM') {
      if (carry || jersey !== 'TM' || started) throw Error('Gamebook TEAM identity mismatch');
      carry = [integer(line.oreb),integer(line.dreb),integer(line.to)];
    } else if (played) {
      rows.push([jersey, player.name, Boolean(started), ...statLine(line)]);
    }
  }
  rows.sort((a,b) => Number(a[0]) - Number(b[0]));
  const actual = { periods:team.periods.map(integer), totals:statLine(team.stats), team:carry, rows };
  if (!isDeepStrictEqual(actual, expected)) throw Error('Gamebook team or player facts changed');
  return rows;
}

function parseGamebook(url, html) {
  const games = gamesFromPage(url, html);
  if (!html.includes('Redondo Union High School')) throw Error('Gamebook venue mismatch');
  return palos.fixtures.filter(row => row.sourceUrl === url).map(row => {
    const box = palos.boxes[row.date], detail = details[row.date];
    const matches = games.filter(g => Object.entries(box.match).every(([k,v]) => g[k] === v) &&
      g.teams?.length === 2 && g.teams.some(t => t.name === 'Palos Verdes'));
    if (matches.length !== 1) throw Error('missing or ambiguous Gamebook fixture');
    const teams = matches[0].teams;
    const team = teams.find(t => t.name === 'Palos Verdes');
    const rows = verifyTeam(team, row.schoolScore, detail.school, url === palos.flight);
    verifyTeam(teams.find(t => t.name === box.opponent), row.opponentScore, detail.opponent, url === palos.flight);
    const candidates = rows.filter(([jersey,name]) => name === 'Max Cui' || jersey === '33');
    if (candidates.length !== 1 || candidates[0][0] !== '33' || candidates[0][1] !== 'Max Cui')
      throw Error('Gamebook player identity mismatch');
    const stats = Object.fromEntries(labels.map((label,i) => [label,candidates[0][3+i]]));
    if (!isDeepStrictEqual(stats, box.stats)) throw Error('Gamebook player totals mismatch');
    return { ...row, players: [{ playerId:'cuishiyi', stats }], bootstrap:true };
  });
}

// The same organizer page contains multiple games. Read it at most once,
// on an approved full run when a registered box is absent. Never poll archives.
async function palosSchedule({ previous, read, report, verifyBoxes }) {
  const byId = new Map(palos.fixtures.map(row => [row.id, { ...structuredClone(row), bootstrap: true }]));
  if (verifyBoxes) {
    const pending = [...byId.values()].filter(row => Object.hasOwn(palos.boxes, row.date) &&
      !previous?.games?.some(old => old.id === row.id && old.sourceUrl === row.sourceUrl &&
        old.players?.some(p => p.playerId === 'cuishiyi' && p.stats)));
    for (const url of new Set(pending.map(row => row.sourceUrl))) {
      try {
        const parsed = parseGamebook(url, await read(url, { optional: true }));
        for (const game of parsed) byId.set(game.id, game);
        report('gamebook','ok',null,parsed.length);
      } catch (error) { report('gamebook','error',error.message); }
    }
  }
  return [...byId.values()];
}

module.exports = { parseGamebook, palosSchedule };
