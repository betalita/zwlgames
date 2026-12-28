'use strict';

const { gameTime } = require('./high-school-records');
const { SEASON } = require('./high-school-roster');
const url = 'https://iolaniclassic.com/boys-schedule-26/';
const tracked = new Map([['Wasatch, UT','wasatch-national'], ['CIA Bella Vista, AZ','bella-vista']]);
const names = new Map([['Kahuku','Kahuku High School'], ['St. Louis','Saint Louis'],
  ['Wasatch, UT','Wasatch Academy'], ['CIA Bella Vista, AZ','CIA Bella Vista']]);
const firstRound = new Map([[3,'seed2027-wasatch-iolani-kahuku'], [7,'iolani-bella-vista-saint-louis']]);
const plain = html => html.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160|#xa0);/gi,' ').replace(/&#8216;/g,'‘').replace(/\s+/g,' ').trim();

function parseIolani(html, now) {
  html = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // WordPress can reorder attributes or wrap parts of the tournament title.
  // Require the organizer's exact URL and visible season before reading scores.
  const links = (html.match(/<link\b[^>]*>/gi) || []).filter(tag => /\srel\s*=\s*["']canonical["']/i.test(tag));
  if (links.length !== 1 || /\shref\s*=\s*["']([^"']+)["']/i.exec(links[0])?.[1] !== url)
    throw Error('Iolani canonical URL missing or mismatched');
  const titles = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map(m => plain(m[1]));
  const tournament = titles.filter(title => /^\d{4} (BOYS|GIRLS) TOURNAMENT (SCHEDULE|RESULTS)$/i.test(title));
  if (tournament.length !== 1 || !/^2026 BOYS /i.test(tournament[0]))
    throw Error('Iolani season mismatch');
  const games = [], seen = new Set(), teams = new Set();
  let day;
  for (const part of html.split(/(?=<h[24]\b)/i)) {
    const heading = plain(part.match(/^<h[24]\b[^>]*>(.*?)<\/h[24]>/is)?.[1] || '');
    if (heading.includes('December')) day = heading.match(/December (17|18|19|21|22)$/)?.[1];
    if (!/^Game \d+$/.test(heading)) continue;
    const number = Number(heading.slice(5));
    if (seen.has(number) || number < 1 || number > 32 ||
        Number(day) !== (number<=4?17:number<=8?18:number<=16?19:number<=24?21:22))
      throw Error('Iolani game number/date mismatch');
    seen.add(number);
    const time = plain(part).match(/^Game \d+ (1[012]|[1-9]):([0-5]\d) (am|pm) Home:/i);
    const cells = [...part.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].map(m=>plain(m[1]));
    // Results append the awards after Game 32, using the same h3 markup
    // as the score cells. Only the exact heading can end a complete box.
    if (number === 32 && / RESULTS$/i.test(tournament[0]) &&
        /^2026 Boys Champion:$/i.test(cells[4])) cells.length = 4;
    if (!time || cells.length!==4 || !plain(part).includes('Visitor:')) throw Error('invalid Iolani matchup');
    const [home,a,away,b] = cells;
    if (number<=8) {
      if ([home,away].some(name=>!name||/^(?:[WL]\d+|TBD|TBA|Winner.*|Loser.*)$/i.test(name)))
        throw Error('unresolved Iolani opening field');
      teams.add(home); teams.add(away);
      if (number===3 && (home!=='Kahuku'||away!=='Wasatch, UT') ||
          number===7 && (home!=='St. Louis'||away!=='CIA Bella Vista, AZ')) throw Error('Iolani opening pair changed');
    }
    // Only named participants in the verified opening field, never W13/L13.
    if (!teams.has(home)||!teams.has(away)||home===away) continue;
    const schoolId = tracked.get(home) || tracked.get(away);
    if (!schoolId) continue;
    const isHome = tracked.has(home), other = isHome ? away : home;
    const hour = Number(time[1])%12 + (time[3].toLowerCase()==='pm'?12:0);
    const row = {id:firstRound.get(number)||'iolani-2026-game-'+number, schoolId, season:SEASON,
      date:'2026-12-'+day, localTime:String(hour).padStart(2,'0')+':'+time[2], timeZone:'Pacific/Honolulu',
      opponent:names.get(other)||other.replace(/, [A-Z]{2}$/,''),
      ...(tracked.has(other)?{opponentSchoolId:tracked.get(other)}:{}),
      venue:'neutral',location:'ʻIolani School, Honolulu, HI',state:'pre',sourceUrl:url};
    const start = Date.parse(gameTime(row).startsAt.replace(' ','T')+'Z');
    if ([a,b].every(s=>/^\d{1,3}$/.test(s)&&+s>0&&+s<=250) && +a!==+b && now.getTime()>=start+7200000)
      Object.assign(row,{state:'post',schoolScore:+(isHome?a:b),opponentScore:+(isHome?b:a)});
    games.push(row);
  }
  if (teams.size!==16 || seen.size!==32) throw Error('incomplete Iolani bracket');
  return games;
}

function needsIolani(id, previous, now, due) {
  if (![...tracked.values()].includes(id)) return false;
  return due ? (previous || []).some(g=>g.sourceUrl===url && due.has(g.schoolId+':'+g.id)) :
    now>=new Date('2026-12-01') && now<new Date('2027-01-01');
}

async function collectIolani(id, current, previous, read, report, now, due, onBracket) {
  if (![...tracked.values()].includes(id)) return current;
  const saved = (previous||[]).filter(g=>g.sourceUrl===url);
  let rows = saved;
  // The saved bracket is useful to merge into another fresh source, but
  // cannot itself renew a school whose other sources all failed.
  if (!current?.length && !needsIolani(id, previous, now, due)) return current;
  if (needsIolani(id, previous, now, due)) {
    try {
      const bracket = parseIolani(await read(url),now);
      const parsed = bracket.filter(g=>g.schoolId===id||g.opponentSchoolId===id);
      // A bracket number alone cannot move a previously known fixture to a
      // different opponent, including when the fresh school roster is seeds only.
      if (parsed.some(row => saved.some(old => old.id === row.id &&
          (old.schoolId !== row.schoolId || old.opponent !== row.opponent || old.date !== row.date))))
        throw Error('Iolani saved matchup changed');
      rows = parsed;
      onBracket?.(bracket);
      report('iolani','ok',null,rows.length);
    } catch (error) {
      report('iolani','error',error.message);
      if (!current?.length) return current;
    }
  }
  if (!rows.length) return current;
  const games = [...(current?.length?current:previous||[])];
  for (const row of [...rows,...saved]) {
    const index = games.findIndex(g=>g.id===row.id || g.date===row.date);
    if (index<0) games.push(row);
    else if (games[index].id===row.id && games[index].opponent===row.opponent &&
        games[index].state!=='post' && !games[index].scheduleStatus && rows.includes(row)) games[index]=row;
  }
  return games;
}

// A single organizer page covers both schools. Share only new scores for
// known fixtures. The other school's own receipt and player checks stay due.
function shareIolaniFinals(bracket, schools, selected, checks, sources, now) {
  const identity = ['id','schoolId','opponentSchoolId','season','date','timeZone','localTime',
    'opponent','venue','location','sourceUrl'];
  for (const [index,entry] of schools.entries()) {
    const {schoolId} = entry;
    if (selected.has(schoolId) || !checks[schoolId] || entry.mode !== 'automatic' ||
        !(Date.parse(entry.fetchedAt) < now.getTime())) continue;
    let count = 0;
    const games = entry.games.map(old => {
      if (old.sourceUrl !== url || old.schoolId !== schoolId || old.state !== 'pre' ||
          old.bootstrap || old.scheduleStatus || old.players?.length || !old.localTime) return old;
      const final = bracket.find(g => g.state === 'post' && identity.every(key => g[key] === old[key]));
      if (!final) return old;
      count++;
      return {...old, state:'post', schoolScore:final.schoolScore, opponentScore:final.opponentScore};
    });
    if (!count) continue;
    schools[index] = {...entry, games, fetchedAt:now.toISOString()};
    sources.push({schoolId,source:'iolani-shared',status:'ok',games:count});
  }
}
module.exports={parseIolani,needsIolani,collectIolani,shareIolaniFinals,url};
