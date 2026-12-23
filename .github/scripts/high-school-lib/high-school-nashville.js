'use strict';

const { gameTime, statsMap } = require('./high-school-records');
const { url, schoolId, slots, openingId, isNashvilleFixture } = require('./high-school-nashville-fixtures');
const { SEASON } = require('./high-school-roster');
const point = n => Number.isInteger(n) && n > 0 && n <= 250;
const clean = name => String(name).replace(/[“”"]/g, '').trim();
const names = new Set(['Jack Liu', 'Zhenhe Liu', 'Zhenhe Jack Liu']);

// Read literals only, never run tournament JavaScript. Accept single quoted
// strings and plain object keys as well as JSON. Fail closed on other syntax.
function literal(source) {
  const text = source.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[a-zA-Z_$][\w$]*(?=\s*:)/g, token => {
    if (token.startsWith('"')) return token;
    if (token.startsWith("'")) return JSON.stringify(token.slice(1,-1).replace(/\\'/g, "'"));
    return JSON.stringify(token);
  });
  return JSON.parse(text);
}

function box(result, columns, score) {
  const cols = result.cols || columns, rows = result.box?.PCA?.rows;
  if (!Array.isArray(rows) || !Array.isArray(cols) || new Set(cols).size !== cols.length ||
      !cols.includes('PTS') || !rows.every(r => Array.isArray(r) && r.length === cols.length + 2)) return [];
  const points = cols.indexOf('PTS') + 2;
  if (rows.some(row => !/^\d{1,3}$/.test(String(row[points]))) ||
      rows.reduce((sum,row) => sum + Number(row[points]), 0) !== score) return [];
  const totals = result.box.PCA.totals;
  if (totals && Number(totals[points-2]) !== score) return [];
  if (result.periods && Object.entries(result.scores).some(([team, total]) => {
    const q = result.periods[team];
    return !Array.isArray(q) || q.length < 4 || q.some(n => !Number.isInteger(n) || n < 0) ||
      q.reduce((a,b) => a+b, 0) !== total;
  })) return [];
  const matches = rows.filter(row => names.has(clean(row[1])) || String(row[0]) === '10');
  if (matches.length !== 1 || !names.has(clean(matches[0][1])) || String(matches[0][0]) !== '10') return [];
  const stats = {};
  for (const [i,col] of cols.entries()) {
    const value = matches[0][i+2];
    if (!['PTS','MIN','AST','REB','STL','BLK','TO','PF','FG','3PT','FT','OREB','DREB'].includes(col) ||
        value == null || ['', '—', '-'].includes(value)) continue;
    stats[col] = String(value).replace('/', '-');
  }
  if (!Number(stats.PTS) && !/[1-9]/.test(stats.MIN || '')) return [];
  try { return [{ playerId:'liuzhenhe', stats:statsMap(stats,score) }]; }
  catch { return []; }
}

function parseNashville(html, now) {
  const data = /const BFN_RESULTS\s*=\s*([^;]+);\s*const BFN_BOX_COLS\s*=\s*([^;]+);/.exec(html);
  const field = /const r1 = (\[.*?\]);/.exec(html)?.[1];
  if (!data || !field || !html.includes('Boys bracket · 16 teams') || !html.includes('2026 Bracket') ||
      !html.includes('Dec 28–31, 2026 · Franklin, TN') || !html.includes('Day 1: Mon, Dec 28') ||
      !/const pca = \{ season: '2026-27 Varsity', roster: \[[^;]*?\['10','Zhenhe “Jack” Liu',/.test(html) ||
      !html.includes("{ time: '4:30', home: 'Knox Webb', away: 'PCA' }")) throw Error('Nashville team or season mismatch');
  const results = literal(data[1]), columns = literal(data[2]), first = literal(field);
  if (first.length !== 8 || first[1].join('|') !== 'G2 · 4:30 PM|PCA|Knox Webb' ||
      new Set(first.flatMap(row => row.slice(1))).size !== 16) throw Error('Nashville bracket changed');
  const games = [];
  // Resolve exactly the two incoming slots of each game using completed
  // scores. An empty or ambiguous branch cannot schedule a future opponent.
  function visit(code, pair, day, time) {
    if (!pair.every(Boolean) || pair[0] === pair[1]) return {};
    const timing = { date:'2026-12-'+day, localTime:time, timeZone:'America/Chicago' };
    const start = Date.parse(gameTime(timing).startsAt.replace(' ','T')+'Z');
    const result = results[code], scores = result?.scores;
    const [a,b] = pair;
    const final = scores && Object.keys(scores).length === 2 && pair.every(name => point(scores[name])) &&
      scores[a] !== scores[b] && now.getTime() >= start + 7200000 &&
      [result.status,result.period,result.state].every(v=>v==null || /^final$/i.test(v)) &&
      result.final !== false && result.isFinal !== false && !result.live && !result.cancelled && !result.postponed;
    if (pair.includes('PCA')) {
      const opponent = pair.find(name => name !== 'PCA');
      const row = { id:slots[code][0], schoolId, season:SEASON, ...timing, opponent, venue:'neutral',
        location:'Battle Ground Academy, Franklin, TN', state:'pre', sourceUrl:url };
      if (!isNashvilleFixture(row)) throw Error('Nashville slot mismatch');
      if (final) Object.assign(row,{state:'post',schoolScore:scores.PCA,opponentScore:scores[opponent],
        players:box(result,columns,scores.PCA)});
      games.push(row);
    }
    if (!final) return {};
    return scores[a]>scores[b] ? {win:a,loss:b} : {win:b,loss:a};
  }
  const opening = first.map(([label,a,b],i) => {
    const t = /^G(\d) · (\d{1,2}):(\d\d) (AM|PM)$/.exec(label);
    if (!t || Number(t[1]) !== i+1) throw Error('Nashville game number mismatch');
    const hour=Number(t[2])%12 + (t[4]==='PM'?12:0);
    return visit('G'+(i+1),[a,b],'28',String(hour).padStart(2,'0')+':'+t[3]);
  });
  for (const [path,prefix,times,semis,end] of [
    ['win','QF',['12:00','15:00','10:30','13:30'],['19:30','16:30'],'Final'],
    ['loss','C',['09:00','12:00','09:00','10:30'],['12:00','13:30'],'Cons. Final'],
  ]) {
    const advance = (from,key,code,i,day,time) => {
      const hour = Number(time.slice(0,2));
      const label = code+' · '+(hour%12||12)+time.slice(2)+(hour>=12?' PM':' AM');
      if (!html.includes("'"+label+"'")) return {};
      return visit(code,[from[2*i][key],from[2*i+1][key]],day,time);
    };
    const quarters = times.map((time,i)=>advance(opening,path,prefix+(i+1),i,'29',time));
    const next = semis.map((time,i)=>advance(quarters,'win',(path==='win'?'SF':'CS')+(i+1),i,'30',time));
    advance(next,'win',end,0,'31',slots[end][2]);
  }
  return games;
}

async function collectNashville(current, previous = [], read, report, now, due) {
  if (now < new Date('2026-12-23') || now >= new Date('2027-01-08')) return current;
  const known = previous.filter(g=>isNashvilleFixture(g) || g.id===openingId);
  if (due && !known.some(g=>due.has(schoolId+':'+g.id))) return current;
  const base = current?.length ? current : previous;
  let games = base.slice(), changed = false;
  let fixtures = [];
  try {
    const optional = now < new Date('2026-12-28T22:30:00Z') ||
      Boolean(due && known.length && known.filter(g=>due.has(schoolId+':'+g.id)).every(g=>g.state==='post'));
    fixtures = parseNashville(await read(url,{optional}),now);
    report('organizer','ok','Battle for Nashville',fixtures.length);
  } catch (error) { report('organizer','error',error.message); }
  for (const fixture of [...fixtures,...known.filter(isNashvilleFixture)]) {
    const saved = known.find(g=>g.id===fixture.id);
    if (due && !due.has(schoolId+':'+fixture.id) && fixture!==saved) continue;
    const existing = games.filter(g=>g.date===fixture.date || g.id===fixture.id);
    const [old] = existing;
    if (existing.length>1 || [old,saved].some(g=>g && (g.scheduleStatus || g.id!==fixture.id || g.date!==fixture.date ||
        g.schoolId!==schoolId || g.season!==SEASON || g.opponentSchoolId || g.sourceNativeId ||
        g.localTime && (g.localTime!==fixture.localTime || g.timeZone!==fixture.timeZone) ||
        g.opponent!==fixture.opponent && !(g.id===openingId && g.opponent==='Battle for Nashville' && g.state==='pre')))) continue;
    if (old?.state==='post' && (fixture.state!=='post' || old.players?.length || old.schoolScore!==fixture.schoolScore ||
        old.opponentScore!==fixture.opponentScore)) continue;
    if (old===fixture || !fixtures.includes(fixture) && (!current?.length || old && isNashvilleFixture(old))) continue;
    games = old ? games.map(g=>g===old?fixture:g) : [...games,fixture];
    changed = true;
  }
  return changed ? games : current;
}
module.exports = { collectNashville, parseNashville };
