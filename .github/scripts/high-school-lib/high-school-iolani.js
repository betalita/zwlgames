'use strict';

const { gameTime } = require('./high-school-records');
const { SEASON } = require('./high-school-roster');
const url = 'https://iolaniclassic.com/boys-schedule-26/';
const tracked = new Map([['Wasatch, UT','wasatch-national'], ['CIA Bella Vista, AZ','bella-vista']]);
const names = new Map([['Kahuku','Kahuku High School'], ['St. Louis','Saint Louis'],
  ['Wasatch, UT','Wasatch Academy'], ['CIA Bella Vista, AZ','CIA Bella Vista']]);
const firstRound = new Map([[3,'seed2027-wasatch-iolani-kahuku'], [7,'iolani-bella-vista-saint-louis']]);
const plain = html => html.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&#8216;/g,'‘').replace(/\s+/g,' ').trim();

function parseIolani(html, now) {
  if (!html.includes('rel="canonical" href="'+url+'"') || !html.includes('2026 BOYS TOURNAMENT SCHEDULE'))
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

async function collectIolani(id, current, previous, read, report, now, due) {
  if (![...tracked.values()].includes(id)) return current;
  const saved = (previous||[]).filter(g=>g.sourceUrl===url);
  let rows = saved;
  if (!current?.length && !due && now>=new Date('2027-01-01')) return current;
  if (due ? saved.some(g=>due.has(g.schoolId+':'+g.id)) :
      now>=new Date('2026-12-01') && now<new Date('2027-01-01')) {
    try {
      rows = parseIolani(await read(url),now).filter(g=>g.schoolId===id||g.opponentSchoolId===id);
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
module.exports={parseIolani,collectIolani,url};
