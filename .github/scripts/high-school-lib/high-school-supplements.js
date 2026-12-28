'use strict';

const { createHash } = require('node:crypto');
const { gameTime, normalizeRecord, statsMap } = require('./high-school-records');
const { SEASON, TRACKED_SCHOOLS } = require('./high-school-roster');

const schoolUrl = 'https://www.bellavistaathletics.com/basketball-schedules';
const opponentUrl = 'https://www.paulvi.net/team-page?Team=223869&fromId=304717';
const bella = 'bella-vista', wasatch = 'wasatch-national';
const az = 'America/Phoenix', east = 'America/New_York';
const grind = [
  {id:'grind-daytona-bella-southeastern', date:'2026-11-23', opponent:'Southeastern Prep',
    url:'https://grindsession.com/scores/2026-27-bella-vista-prep-az-m-v-southeastern-prep-fl-m',
    opponentLabel:'Southeastern Prep (FL) [M]', caption:'Southeastern Prep', localTime:'16:30',
    schoolScore:87, opponentScore:86, away:true},
  {id:'grind-daytona-bella-fort-erie', date:'2026-11-24', opponent:'Fort Erie',
    url:'https://grindsession.com/scores/2026-27-fort-erie-can-m-v-bella-vista-prep-az-m',
    opponentLabel:'Fort Erie (CAN) [M]', caption:'Ft. Erie', localTime:'19:30',
    schoolScore:51, opponentScore:54, away:false},
];

// Reuse the reviewed record IDs from the Dec 9 backfill, including the named
// showcase. A new school page can supply a result but cannot move these IDs.
const bindings = [
  ...grind.map(({id,date,opponent})=>({date,opponent,id,venue:'neutral',timeZone:east,location:'DME Academy, Daytona Beach, FL'})),
  {date:'2026-11-22',opponent:'Prolific Prep',id:'mp-ea50c98c-0980-4f68-8bdd-b4763395e987',
    venue:'neutral',timeZone:east,localTime:'17:30',location:'Miami Senior High School, Miami, FL'},
  {date:'2026-12-12',opponent:'Dynamic Prep',id:'hoophall-west-bella-vista-dynamic-prep',
    venue:'neutral',timeZone:az,localTime:'16:30',location:'Millennium High School, Goodyear, AZ'},
  {date:'2027-01-18',opponent:'Prince George’s Christian Academy',id:'mp-ab62d5da-f0ab-4d63-b588-42cd53312d0a',
    venue:'neutral',timeZone:east},
];

const clean = html => html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
const plain = html => html.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ')
  .replace(/&(?:ndash|#8211);/gi,'–').replace(/&(?:mdash|#8212);/gi,'—')
  .replace(/&(?:rsquo|#8217);/gi,'’').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
function requirePage(html,url) {
  const links = (html.match(/<link\b[^>]*>/gi)||[]).filter(tag=>/\brel=["']canonical["']/i.test(tag));
  if (links.length!==1 || /\bhref=["']([^"']+)["']/i.exec(links[0])?.[1]!==url) throw Error('supplement canonical URL mismatch');
}
function finalAllowed(game,now) {
  const timing = gameTime(game);
  if (timing.timeKnown) return now.getTime()>=Date.parse(timing.startsAt.replace(' ','T')+'Z')+7200000;
  const local = new Intl.DateTimeFormat('sv-SE',{timeZone:timing.timeZone}).format(now);
  return game.date<=local;
}
function validScore(a,b,outcome) {
  return [a,b].every(n=>Number.isInteger(n)&&n>0&&n<=250)&&a!==b&&((a>b&&outcome==='W')||(a<b&&outcome==='L'));
}
function clock(h,m,ampm) {
  return String(Number(h)%12+(ampm==='PM'?12:0)).padStart(2,'0')+':'+(m||'00');
}
function schoolTime(date,detail) {
  const tip = /^(1[012]|[1-9])(?::([0-5]\d))? (AM|PM) (AZ|HST|ET|CT|PT)\b/.exec(detail);
  if (!tip) return {}; // "listed", TBD and unqualified times cannot initiate reminders.
  const zone = {AZ:az,HST:'Pacific/Honolulu',ET:east,CT:'America/Chicago',PT:'America/Los_Angeles'};
  const localTime = clock(tip[1],tip[2],tip[3]);
  if (tip[4]==='AZ' && detail.includes('Springfield, MA')) {
    const et = /\((1[012]|[1-9])(?::([0-5]\d))? (AM|PM) ET\)/.exec(detail);
    if (!et) return {};
    const eastern = clock(et[1],et[2],et[3]);
    if (gameTime({date,localTime,timeZone:az}).startsAt!==gameTime({date,localTime:eastern,timeZone:east}).startsAt) return {};
    return {timeZone:east,localTime:eastern};
  }
  return {timeZone:zone[tip[4]],localTime};
}
const aliases = new Map([['Faith Family Academy','Faith Family'],['The Masters Academy','Masters Academy International'],
  ['Saint James','The St James'],["Prince George's Christian Academy",'Prince George’s Christian Academy']]);
const key = name => (aliases.get(name)||name).toLowerCase().replace(/[^a-z0-9]/g,'');

function parseBellaSchool(raw,now) {
  const html = clean(raw);
  requirePage(html,schoolUrl);
  const titles = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  if (titles.length!==1 || !/^2026[–-]27 Bella Vista Basketball Schedules$/.test(plain(titles[0][1])))
    throw Error('Bella Vista season mismatch');
  const rows = [], seen = new Set();
  let section;
  for (const token of html.matchAll(/<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const label = plain(token[2]);
    if (token[1]!=='p') {
      if (/^NIKE EYBL SCHOLASTIC [—-] RESULTS$/.test(label)) section='results';
      else if (section==='results'&&label==='SHOWCASE RESULTS (NON-LEAGUE)') section='showcase';
      else if (/^NIKE EYBL SCHOLASTIC [—-] UPCOMING$/.test(label)) section='upcoming';
      else section=undefined;
      if (section && seen.has(section)) throw Error('ambiguous Bella Vista section');
      if (section) seen.add(section);
      continue;
    }
    if (!section) continue;
    const parts = label.split('|').map(p=>p.trim());
    const dateMatch = /^(Oct|Nov|Dec|Jan|Feb|Mar|Apr) ([1-9]|[12]\d|3[01])$/.exec(parts[0]);
    if (parts.length!==3 || !dateMatch) continue;
    const month = {Oct:10,Nov:11,Dec:12,Jan:1,Feb:2,Mar:3,Apr:4}[dateMatch[1]];
    const date = (month>=10?'2026':'2027')+'-'+String(month).padStart(2,'0')+'-'+dateMatch[2].padStart(2,'0');
    if (new Date(date).toISOString().slice(0,10)!==date) continue;
    const opponent = parts[1].split(',')[0].trim();
    if (!/^[A-Za-z][A-Za-z0-9. '&’\-]{1,75}$/.test(opponent) ||
        /\b(TBD|TBA|winner|loser|bracket|classic|tournament|cup|girls|JV|scrimmage|practice|opponent|cancelled|postponed)\b/i.test(opponent) ||
        /\b(girls|JV|scrimmage|practice|cancelled|postponed|tentative)\b/i.test(label) ||
        /\b(Veritas|Wasatch|Bella Vista|BV Academy)\b/i.test(opponent)) continue; // existing joint Nike fixtures
    if (section==='showcase' && parts[1]!=='Dynamic Prep, Hoophall West') continue;
    const registered = bindings.find(g=>g.date===date&&key(g.opponent)===key(opponent));
    const id = registered?.id || 'bv-eybl-'+createHash('sha256').update(date+':'+key(opponent)).digest('hex').slice(0,24);
    const row = {id,schoolId:bella,season:SEASON,date,opponent:aliases.get(opponent)||opponent,
      venue:'unknown',sourceUrl:schoolUrl,state:'pre',...registered};
    if (section==='upcoming') {
      if (/\b(canceled|W|L|final)\b/i.test(parts[2])) continue;
      Object.assign(row,schoolTime(date,parts[2]));
    } else {
      const score = /^([WL]) (\d{1,3})[–-](\d{1,3})$/.exec(parts[2]);
      if (!score||!validScore(+score[2],+score[3],score[1])||!finalAllowed(row,now)) continue;
      Object.assign(row,{state:'post',schoolScore:+score[2],opponentScore:+score[3]});
    }
    rows.push(row);
  }
  if (!seen.has('results') || !rows.length) throw Error('Bella Vista EYBL section missing');
  return rows.filter(r=>rows.filter(other=>other.date===r.date).length===1);
}

const fields = ['PTS','REB','AST','STL','BLK','TO','FG','3PT','FT'];
function tableRows(table) {
  return [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row=>
    [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(m=>plain(m[1])));
}
function parseBox(table,score,tracked) {
  const rows = tableRows(table);
  const headings = rows.shift(), total = rows.pop();
  if (headings?.join('|')!==['#','Player',...fields].join('|') || total?.length!==10 || total[0]!=='Totals' ||
      total[1]!==String(score) || !rows.length || rows.length>30 || rows.some(r=>r.length!==11))
    throw Error('Grind missing or invalid totals');
  const stats = values => statsMap(Object.fromEntries(fields.map((field,i)=>[field,values[i]])),score);
  const totals = stats(total.slice(1));
  const players = rows.map(r=>stats(r.slice(2)));
  // Team rebounds and turnovers can include team-only entries. Verify points
  // and all made/attempted shots against the box before extracting one player.
  for (const k of ['PTS','FG','3PT','FT']) {
    for (const [i,n] of totals[k].split('-').entries()) {
      if (players.reduce((sum,p)=>sum+Number(p[k].split('-')[i]),0)!==Number(n)) throw Error('Grind box sum conflict');
    }
  }
  if (!tracked) return;
  const matches = rows.filter(r=>r[0]==='30'||r[1]==='Yuchen Zhang');
  if (matches.length!==1 || matches[0][0]!=='30'||matches[0][1]!=='Yuchen Zhang') throw Error('Grind player mismatch');
  const result = players[rows.indexOf(matches[0])];
  if (Object.values(result).every(v=>v==='0'||v==='0-0')) throw Error('Grind participation unconfirmed');
  return {playerId:'zhangyuchen',stats:result};
}
function parseGrind(raw,fixture,schoolGame,now,warn=()=>{}) {
  const html=clean(raw);
  const {url,date,opponent,localTime,schoolScore,opponentScore,caption,opponentLabel,away,id}=fixture;
  requirePage(html,url);
  const stamp = date.slice(5).replace('-','/')+'/26';
  const team = 'Bella Vista Prep (AZ) [M]';
  const summary = away ? [team,schoolScore,'Final',stamp,opponentLabel,opponentScore] :
    [opponentLabel,opponentScore,'Final',stamp,team,schoolScore];
  const text=plain(html);
  if (!text.includes('Season 2026-27 Location Daytona Beach Florida Event 2026 Grind Session Daytona Venue DME Academy') ||
      !text.includes(summary.join(' ')) || !html.includes('datetime="'+date+'T'+localTime+':00-05:00"'))
    throw Error('Grind event, date or final mismatch');
  const tables=[...html.matchAll(/<table\b[^>]*class="boxscore__(team|periods)\b[^"]*"[^>]*>([\s\S]*?)<\/table>/gi)];
  if (tables.length!==3 || tables[0][1]!=='periods') throw Error('Grind table layout changed');
  const periods=tableRows(tables[0][2]);
  if (periods.length!==3 || periods.shift().join('|')!=='Team|Q1|Q2|Q3|Q4|Final') throw Error('Grind period layout changed');
  const own='CIA Bella Vista Prep';
  const sums=[];
  let player;
  for (const [label,score] of [[own,schoolScore],[caption,opponentScore]]) {
    const lines=periods.filter(r=>r[0]===label);
    if (lines.length!==1 || lines[0].length!==6 || lines[0][5]!==String(score) ||
        lines[0].slice(1,5).some(n=>!/^\d{1,2}$/.test(n))) throw Error('Grind final column mismatch');
    sums.push(lines[0].slice(1,5).reduce((n,v)=>n+Number(v),0));
    const selected=tables.filter(t=>t[1]==='team'&&plain(t[2].match(/<caption\b[^>]*>(.*?)<\/caption>/is)?.[1]||'')===label);
    if (selected.length!==1) throw Error('Grind team mismatch');
    const stats=parseBox(selected[0][2],score,label===own);
    if (stats) player=stats;
  }
  if (sums[0]!==schoolScore || sums[1]!==opponentScore) {
    // The reviewed Nov 23 page has both quarter totals transposed. Require
    // two matching final scores and both box totals. No period data is used.
    if (id!==grind[0].id||sums[0]!==opponentScore||sums[1]!==schoolScore ||
        schoolGame?.sourceUrl!==schoolUrl || schoolGame.schoolId!==bella || schoolGame.date!==date ||
        schoolGame.opponent!==opponent || schoolGame.state!=='post' || schoolGame.schoolScore!==schoolScore ||
        schoolGame.opponentScore!==opponentScore) throw Error('Grind period conflict without matching official school final');
    warn(id+' period totals transposed; only independently confirmed final and player row used');
  }
  const game={id,schoolId:bella,season:SEASON,date,opponent,localTime,timeZone:east,venue:'neutral',
    location:'DME Academy, Daytona Beach, FL',state:'post',schoolScore,opponentScore,sourceUrl:url,players:[player]};
  if (!finalAllowed(game,now)) throw Error('premature Grind final');
  return game;
}

// This opponent's site renders every game in US Eastern time, including its
// Hawaii dates. Accept only the registered Maryland event, never other rows.
function parsePaulVI(raw,now) {
  const html=clean(raw);
  if (!html.includes('<title>St. Paul VI Catholic High School Team Page</title>') ||
      !/<option value="223869" selected="">Basketball - Boys Varsity<\/option>/.test(html) ||
      !/<div class="team-schoolyear">2026 - 2027<\/div>/.test(html)) throw Error('Paul VI season or squad mismatch');
  const games = html.split(/(?=<div class="game game-)/).filter(s=>s.startsWith('<div class="game game-2021271 '));
  const part=games[0]||'';
  const values = name => [...part.matchAll(/<span class="([^"]+)"[^>]*>([\s\S]*?)<\/span>/gi)]
    .filter(m=>m[1].split(' ')[0]===name).map(m=>plain(m[2]));
  const dates=values('schedule-date'), location=values('schedule-location');
  const title=plain(part.match(/<h3 class="h4-style schedule-title">([\s\S]*?)<\/h3>/)?.[1]||'');
  if (games.length!==1||dates.length!==2||dates[0]!=='Saturday, 1/30/2027'||location.length!==1||
      location[0]!=='Garrett College'||title!=='Basketball - Boys Varsity vs. Wasatch Academy @ Western Maryland Classic' ||
      /\b(cancelled|canceled|postponed|rescheduled|scrimmage)\b/i.test(plain(part)))
    throw Error('Paul VI game identity mismatch');
  const tip=/^(1[012]|[1-9]):([0-5]\d) (AM|PM)$/.exec(dates[1]);
  if (!tip) throw Error('Paul VI game time mismatch');
  const game={id:'pvi-2021271',sourceNativeId:'pvi-2021271',schoolId:wasatch,season:SEASON,date:'2027-01-30',
    localTime:clock(...tip.slice(1)),timeZone:east,location:'Garrett College, MD',venue:'neutral',
    opponent:'St. Paul VI',sourceUrl:opponentUrl,state:'pre'};
  const status=values('winloss'),score=values('score');
  if (status.length!==1||score.length!==1) throw Error('ambiguous Paul VI result');
  if (!status[0]&&!score[0]) return game;
  const result=/^(\d{1,3})-(\d{1,3})$/.exec(score[0]);
  const outcome={Win:'W',Loss:'L'}[status[0]];
  if (!result|| !validScore(+result[1],+result[2],outcome)|| !finalAllowed(game,now))
    throw Error('unconfirmed Paul VI result');
  return {...game,state:'post',schoolScore:+result[2],opponentScore:+result[1]};
}

async function collectSupplements(schoolId,games,{read,now,due,report=()=>{},previous,budget=0,enabled={}}) {
  if (!Object.hasOwn(TRACKED_SCHOOLS,schoolId) || ![bella,wasatch].includes(schoolId) ||
      now<new Date('2026-10-01')||now>=new Date('2027-05-01')||!Number.isInteger(budget)||budget<=0) return games;
  budget=Math.min(3,budget);
  if (schoolId===wasatch ? enabled.opponentSchedule!==true :
      enabled.bellaVistaSchool!==true && enabled.grindSession!==true) return games;
  const saved=previous?.games||[], current=new Map((games||[]).map(g=>[g.id,g]));
  const byId = new Map([...saved,...(games||[])].map(g=>[g.id,g]));
  for (const row of saved) {
    const next=byId.get(row.id);
    if (row.state==='post'&&(next.state!=='post'||row.players?.length&&!next.players?.length)) byId.set(row.id,row);
  }
  const needed = row => !due || due.has(row.schoolId+':'+row.id);
  const known = date => [...byId.values()].filter(g=>g.date===date);
  let changed=false;
  const warn=(source,message)=>report(source,'warning',message,0);
  function merge(source,row) {
    const old=byId.get(row.id);
    const matches=known(row.date);
    if (matches.length>1 || (old&&old.date!==row.date) ||
        matches.some(g=>g.schoolId!==schoolId||g.opponentSchoolId||key(g.opponent)!==key(row.opponent))) {
      warn(source,row.date+' opponent or game ID conflict'); return;
    }
    const prior=matches[0];
    // The school lists 76–56; the reviewed Nov 12 report has 78–58. The
    // bootstrap case has no older record to trigger normal conflict handling.
    if (row.date==='2026-11-12' && row.opponent==='Elite Sports Academy' && row.state==='post' &&
        (row.schoolScore!==78||row.opponentScore!==58)) {
      warn(source,row.date+' ESA final score conflict; reviewed result retained');return;
    }
    if (!prior && [...byId.values()].some(g=>g.schoolId===schoolId && key(g.opponent)===key(row.opponent) &&
        Math.abs(Date.parse(g.date)-Date.parse(row.date))<=14*86400000 && g.state==='pre')) {
      warn(source,row.date+' possible reschedule conflict');return;
    }
    if (prior) {
      if (prior.scheduleStatus||!needed(prior)) return;
      if (prior.state==='post' && row.state==='post' &&
          (prior.schoolScore!==row.schoolScore || prior.opponentScore!==row.opponentScore)) {
        warn(source,prior.id+' final score conflict'); return;
      }
      if (prior.state==='post' && !row.players?.length) return;
      if (prior.players?.length && row.players?.length) {
        const player=prior.players[0];
        if (prior.players.length!==1 || player.dnp || player.playerId!==row.players[0].playerId ||
            Object.entries(player.stats||{}).some(([k,v])=>String(v)!==row.players[0].stats[k])) {
          warn(source,prior.id+' player statistics conflict');return;
        }
      }
      if (row.state==='pre' && prior.sourceUrl!==row.sourceUrl) return;
      if (prior.localTime && row.localTime && gameTime(prior).startsAt!==gameTime(row).startsAt) {
        warn(source,prior.id+' tipoff conflict');return;
      }
      row={...row,id:prior.id,opponent:prior.opponent,venue:prior.venue||row.venue,
        ...(prior.sourceNativeId?{sourceNativeId:prior.sourceNativeId}:{}),
        ...(prior.localTime?{localTime:prior.localTime,timeZone:prior.timeZone}:{}),
        ...(prior.location?{location:prior.location}:{})};
    } else if (due) return;
    normalizeRecord(row);
    current.set(row.id,row);byId.set(row.id,row);changed=true;
  }
  async function visit(source,url,parse) {
    if (!budget) return;
    budget--;
    try {
      const rows=parse(await read(url,{optional:true}));
      for (const row of rows) {
        try {merge(source,row);}
        catch(error) {warn(source,row.id+': '+error.message);}
      }
      report(source,'ok',null,rows.length);
    } catch(error) {report(source,'error',error.message,0);}
  }

  if (schoolId===wasatch && enabled.opponentSchedule===true) {
    const existing=known('2027-01-30');
    const previousGame=byId.get('pvi-2021271');
    if ((!existing.length && !due) || (previousGame?.state==='pre'&&!previousGame.scheduleStatus &&
        needed(previousGame) && (due||now>=new Date('2027-01-28T00:00:00Z')))) {
      if (now>=new Date('2026-12-20')&&now<new Date('2027-02-07'))
        await visit('opponent-paul-vi',opponentUrl,body=>[parsePaulVI(body,now)]);
    }
  }
  if (schoolId===bella) {
    const missingScore=[...byId.values()].some(g=>needed(g)&&g.state==='pre'&&!g.scheduleStatus);
    if (enabled.bellaVistaSchool===true && (!due||missingScore))
      await visit('bella-vista-eybl',schoolUrl,body=>parseBellaSchool(body,now));
    if (enabled.grindSession===true) for (const fixture of grind) {
      const matches=known(fixture.date);
      const row=matches[0];
      const player=row?.players?.find(p=>p.playerId==='zhangyuchen');
      if (matches.length!==1||row.schoolId!==bella||row.scheduleStatus||player?.dnp||!needed(row)||
          fields.every(field=>player?.stats?.[field]!=null) ||
          row.opponent!==fixture.opponent||row.state!=='post'||row.schoolScore!==fixture.schoolScore||
          row.opponentScore!==fixture.opponentScore) continue;
      await visit('grind-session',fixture.url,body=>[parseGrind(body,fixture,row,now,msg=>warn('grind-session',msg))]);
    }
  }
  if (!games?.length || games.every(g=>g.bootstrap)) {
    // A single opponent result is not an authoritative season refresh. A
    // failed main calendar must not drop the other fixtures on this school.
    if (!changed) return games;
    const retained=new Map(saved.map(g=>[g.id,g]));
    for (const row of current.values()) {
      if (row.bootstrap && saved.some(old=>old.id===row.id||old.date===row.date)) continue;
      retained.set(row.id,row);
    }
    return [...retained.values()];
  }
  // A failed supplement is not a cancellation. Keep the last verified fixture
  // when the main calendar is rolling or the opponent page needs no reread.
  for (const row of saved) if ([schoolUrl,opponentUrl].includes(row.sourceUrl)&&row.state==='pre'&&
      !current.has(row.id)&&![...current.values()].some(g=>g.date===row.date)) current.set(row.id,row);
  return [...current.values()];
}
module.exports={schoolUrl,opponentUrl,grind,parseBellaSchool,parseGrind,parsePaulVI,collectSupplements};
