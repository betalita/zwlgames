'use strict';
const {SEASON,HIGH_SCHOOL_PLAYERS}=require('./high-school-roster');
const {matchupKey}=require('./high-school-result-sources');
const WASATCH_MAXPREPS={name:'Wasatch Academy',url:'https://www.maxpreps.com/ut/mt-pleasant/wasatch-academy-tigers/basketball/schedule/'};
const MAXPREPS={
  'palos-verdes-varsity':{name:'Palos Verdes',url:require('./high-school-palos-verdes').schedule},
  'providence-tn-varsity':{name:'Providence Christian Academy',url:'https://www.maxpreps.com/tn/murfreesboro/providence-christian-academy-lions/basketball/schedule/'},
  'veritas-national':{name:'Veritas Academy',url:'https://www.maxpreps.com/ca/ontario/veritas-academy-titans/basketball/schedule/'},
  'peddie-varsity':{name:'Peddie',url:'https://www.maxpreps.com/nj/hightstown/peddie-falcons/basketball/schedule/'},
};
const LEGIT_TEAMS={
  'wasatch-national':{name:'Wasatch Academy',id:'team-link-1767583601907-t4ovnix75'},
  'bella-vista':{name:'CIA Bella Vista',id:'team-link-1767583423947-f1td5xzvd'},
  'veritas-national':{name:'Veritas Academy',id:'3503d810-5a1d-41f4-93f7-5064f07179ce'},
};
function plain(value){return String(value).replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ')
  .replace(/&#(\d+);/g,(_,v)=>String.fromCodePoint(Number(v))).replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/&(?:ndash|mdash);/g,'—').replace(/\s+/g,' ').trim();}
const key=value=>plain(value).toLowerCase().replace(/[^a-z0-9]/g,'');
const cells=row=>[...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>plain(m[1]));
// Only quoted attributes on the actual element count. A data-href or a
// different URL embedded in another attribute cannot identify a game.
function hrefOf(tag) {
  const attrs=[...tag.matchAll(/\s([^\s="'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)];
  const urls=attrs.filter(a=>a[1].toLowerCase()==='href');
  return urls.length===1 ? urls[0][2]??urls[0][3] : undefined;
}
function interimResult(raw) {
  if (/\sdata-(?:game-)?(?:is-)?(?:live\s*=\s*["']?(?:1|true)\b|final\s*=\s*["']?(?:0|false)\b)/i.test(raw)) return true;
  const metadata=[...raw.matchAll(/\s(?:data-(?:(?:game|result)-)?(?:status|state|period)|aria-label|title)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)];
  const text=[plain(raw),...metadata.map(a=>a[1]??a[2]??a[3])].join(' ').replace(/[_-]/g,' ');
  return /\b(?:half\s?time|[1-4](?:st|nd|rd|th)\s+(?:half|quarter|qtr)|Q[1-4]|in\s?progress|live|scheduled|not final|suspended|abandoned|cancell?ed|postponed)\b/i.test(text);
}
// Only registered varsity teams can use this alternative to structured
// team metadata. Visible pages may confirm an existing result, never create
// fixtures for the other divisions or infer a time zone.
const varsity = {
  'palos-verdes-varsity':['Sea Kings','Palos Verdes Estates, CA'],
  'wasatch-national':['Tigers','Mt. Pleasant, UT'],
  'providence-tn-varsity':['LIONS','Murfreesboro, TN'],
  'veritas-national':['Titans','Ontario, CA'],
};
function verifySchedule(html, schoolId, {url:schedule,name}) {
  const [mascot,place] = varsity[schoolId];
  const teamName = name + ' ' + mascot;
  const team = schedule.replace(/schedule\/$/, '');
  const teamPath = new URL(team).pathname;
  const links = (html.match(/<link\b[^>]*>/gi) || []).filter(tag => /\srel\s*=\s*["']canonical["']/i.test(tag));
  const titles = [...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)];
  const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  const heading = headings[0];
  const teamLink = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].some(([, attrs, label]) => {
    const href = hrefOf(attrs);
    const visible=plain(label).replace(/ [\d,]+ Followers?$/i,'').replace(/^V Veritas Academy /,'Veritas Academy ');
    const expected=teamName+' Varsity Boys Basketball '+place;
    return (href === team || href === teamPath) && visible.toLowerCase()===expected.toLowerCase();
  });
  if (!teamLink || links.length !== 1 || hrefOf(links[0]) !== schedule ||
      titles.length !== 1 || plain(titles[0][1]).toLowerCase() !== ('Schedule - '+teamName+' ('+place+') Basketball 26-27').toLowerCase() ||
      headings.length !== 1 || plain(heading[1]) !== name+' Basketball Schedule' ||
      !/^2026-27\b/.test(plain(html.slice(heading.index + heading[0].length, heading.index + heading[0].length + 2048))))
    throw Error('MaxPreps schedule identity mismatch');
}
function parseMaxPreps(schoolId,html,sourceUrl,{known,now}={}){
  const mapping=schoolId==='wasatch-national'?WASATCH_MAXPREPS:MAXPREPS[schoolId];if(!mapping)throw new Error('unverified MaxPreps school/squad mapping');
  if(sourceUrl!==mapping.url)throw new Error('unverified MaxPreps source URL');
  const wasatch = schoolId === 'wasatch-national';
  html = html.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  const payloads = [...html.matchAll(/<script\b[^>]*\sid\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/gi)];
  if (payloads.length > 1) throw Error('MaxPreps ambiguous identity payload');
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ');
  let data;
  if (payloads.length) {
    try { data = JSON.parse(payloads[0][1]).props.pageProps; }
    catch { throw new Error('MaxPreps identity payload invalid'); }
  }
  // If the source includes team data, never override a conflicting or incomplete identity.
  const rendered=!payloads.length || (data && typeof data === 'object' && !Object.hasOwn(data, 'teamContext'));
  if (rendered) {
    if(!varsity[schoolId] || !wasatch && (!Array.isArray(known)||!Number.isFinite(now?.getTime())))
      throw Error('MaxPreps identity payload missing');
    verifySchedule(html,schoolId,mapping);
  }
  else {
    const context = data?.teamContext?.data;
    if (!context) throw new Error('MaxPreps identity payload missing');
    const level = context.level ?? context.teamLevel;
    if (context.schoolName !== mapping.name || context.year !== '26-27' || context.gender !== 'Boys' ||
        context.sport !== 'Basketball' || level !== 'Varsity' ||
        (context.teamLevel != null && context.teamLevel !== level))
      throw new Error('MaxPreps team/season identity mismatch');
  }
  const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].flatMap(([,table])=>{
    const section=/<thead\b[^>]*>([\s\S]*?)<\/thead>([\s\S]*)/i.exec(table);
    if(!section)return [];
    const columns=cells(section[1]);
    if(columns[0]!=='Date/Time')return [];
    const resultColumn=columns.indexOf('Result');
    const unambiguous=columns[1]==='Opponent'&&resultColumn>=2&&columns.lastIndexOf('Result')===resultColumn;
    // Older structured tables may omit every heading after Date/Time.
    const legacy=!rendered&&(columns.length===1||columns.length===2&&columns[1]==='Opponent');
    return [{rows:section[2],resultColumn:unambiguous?resultColumn:-1,legacy}];
  });
  if(!tables.length)throw new Error('MaxPreps schedule table missing');
  const rows=tables.flatMap(({rows,resultColumn,legacy})=>[...rows.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)]
    .map(([raw])=>({raw,resultColumn,legacy})));
  const output=[];
  for(const {raw,resultColumn,legacy} of rows){
    const td=[...raw.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);
    if(td.length<2||/scrimmage/i.test(plain(raw)))continue;
    const anchors=td[0].match(/<a\b[^>]*>/gi)||[];
    if(anchors.length!==1)continue;
    const link=/^([^\s?#]*\/(\d{1,2})-(\d{1,2})-(20\d\d)\/\?c=([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))$/i.exec(hrefOf(anchors[0]));
    const names=[...td[1].matchAll(/<span\b[^>]*\sclass=["']name["'][^>]*>([\s\S]*?)<\/span>/gi)];
    const opponent=names.length===1?plain(names[0][1]):'';
    if(!link||!opponent||/\bTBA|\bTBD|tournament|showcase/i.test(opponent))continue;
    const gameUrl=new URL(link[1],sourceUrl);
    if (gameUrl.origin !== new URL(sourceUrl).origin || gameUrl.username || gameUrl.password)
      throw Error('unverified MaxPreps game source URL');
    const varsityPath=/^\/(?:[a-z]{2}|inter-state)\/basketball\/game\/[a-z0-9-]+\/\d{1,2}-\d{1,2}-20\d\d\/$/i;
    if (/(?:^|[/-])(?:girls|jv|junior-varsity|freshman)(?:[/-]|$)/i.test(gameUrl.pathname) ||
        !varsityPath.test(gameUrl.pathname)&&(rendered||!/^\/game\/\d{1,2}-\d{1,2}-20\d\d\/$/.test(gameUrl.pathname)))continue;
    const shown=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?:\s|$)/.exec(plain(td[0]));
    if(!shown ? rendered : Number(shown[1])!==Number(link[2]) || Number(shown[2])!==Number(link[3]) ||
       shown[3]&&!link[4].endsWith(shown[3])) continue;
    const date=`${link[4]}-${link[2].padStart(2,'0')}-${link[3].padStart(2,'0')}`;
    if(date<'2026-07-01'||date>'2027-06-30'||!Number.isFinite(Date.parse(date))||
       new Date(date).toISOString().slice(0,10)!==date)throw new Error('MaxPreps game season mismatch');
    const scoreCell=td[resultColumn] ?? (legacy&&td.length===3 ? td[2] : '');
    const score=/^([WL])(?:\s*\((?:\d+)?OT\))?\s*(\d{1,3})\s*[-–]\s*(\d{1,3})(?:\s*\((?:\d+)?OT\))?$/i.exec(plain(scoreCell));
    const row={id:'mp-'+link[5].toLowerCase(),season:SEASON,schoolId,date,opponent,
      venue:/class="hat"[^>]*>\s*@/.test(td[1])?'away':'unknown',sourceUrl:new URL(link[1].replace(/&amp;/g,'&'),sourceUrl).href,state:score?'post':'pre'};
    if(/cancel|postpon/i.test(plain(raw))){row.state='pre';row.scheduleStatus=/cancel/i.test(plain(raw))?'cancelled':'postponed';}
    if(interimResult(raw))row.state='pre';
    if(row.state==='post'&&!row.scheduleStatus){
      const first=Number(score[2]),second=Number(score[3]);
      const won=score[1].toUpperCase()==='W';
      if(first===second||won&&first<second||Math.max(first,second)>250)throw new Error('MaxPreps result mismatch');
      // MaxPreps can show the winner's score first on a loss.
      row.schoolScore=won?first:Math.min(first,second);
      row.opponentScore=won?second:Math.max(first,second);
    }
    // The page does not explicitly identify the timezone of every displayed
    // tipoff. Keep it unknown rather than applying the school's zone to travel.
    output.push(row);
  }
  if (!wasatch && !rendered) return output;
  // Include unplayed legs in the count. The downstream final matcher
  // recognizes reviewed aliases, so one alias can hide a doubleheader.
  const name=r=>r.date+':'+key(r.opponent);
  const alias=r=>matchupKey(schoolId,r.date,r.opponent);
  const unique=(rows,extract)=>{
    const map=new Map();
    for(const row of rows){
      const id=extract(row);
      map.set(id,map.has(id)?null:row);
    }
    return map;
  };
  const identities=unique(output,r=>r.id), names=unique(output,name), aliases=unique(output,alias);
  const single=row=>identities.get(row.id)&&names.get(name(row))&&aliases.get(alias(row));
  if(wasatch)return output.filter(single);
  const slate=known.filter(g=>g.schoolId===schoolId);
  const knownNames=unique(slate,name), knownAliases=unique(slate,alias);
  return output.filter(row=>{
    if(row.state!=='post'||!single(row))return false;
    const game=knownNames.get(name(row));
    if(!game||!knownAliases.get(alias(game)))return false;
    if(game.season!==SEASON || game.scheduleStatus || game.state!=='pre')return false;
    if(!game.localTime)return game.date<now.toISOString().slice(0,10);
    const start=require('./high-school-records').gameTime(game).startsAt;
    return Date.parse(start.replace(' ','T')+'Z')<=now.getTime();
  });
}
function mergeSchedules(primary,supplement,{onConflict,onAccepted}={}){
 const result=primary.map(r=>({...r}));
 const official=result.slice();
 const sameDay=(a,b)=>a.schoolId===b.schoolId&&a.date===b.date;
 const matchup=(a,b)=>sameDay(a,b)&&key(a.opponent)===key(b.opponent);
 const linked=row=>{
  const m=/^https:\/\/www\.maxpreps\.com\/[^?]+\/basketball\/game\/[^?]+\/(\d{1,2})-(\d{1,2})-(20\d\d)\/\?c=([a-f0-9-]{36})(?:&|$)/i.exec(row.sourceUrl);
  if(!m||row.date!==[m[3],m[1].padStart(2,'0'),m[2].padStart(2,'0')].join('-'))return null;
  return 'mp-'+m[4].toLowerCase();
 };
 const native=row=>row.sourceNativeId||(/^mp-[a-f0-9-]{36}$/i.test(row.id)?row.id.toLowerCase():linked(row));
 const inconsistent=row=>linked(row)&&/^mp-/i.test(native(row))&&native(row)!==linked(row);
 const stable=(a,b)=>a.schoolId===b.schoolId&&(a.id===b.id||native(a)&&native(a)===native(b));
 let accepted=0,scoreConflict;
 for(const row of supplement){
  // Compare both complete schedules before applying any results. Otherwise
  // an earlier card can consume a later fixture in a doubleheader.
  const day=official.filter(r=>sameDay(r,row));
  const candidates=day.filter(r=>matchup(r,row));
  const exact=official.filter(r=>stable(r,row));
  const alternatives=supplement.filter(r=>matchup(r,row));
  const same=exact[0]||candidates[0];
  const duplicate=exact.length>1||supplement.filter(r=>stable(r,row)).length>1;
  const ambiguous=!exact.length&&(candidates.length>1||
    (alternatives.length>1&&(same||alternatives.some(r=>!native(r)))));
  const mismatch=same&&(!matchup(same,row)||same.season!==row.season||
    (same.scheduleStatus&&row.state==='post')||
    (same.localTime&&row.localTime&&(same.localTime!==row.localTime||same.timeZone&&row.timeZone&&same.timeZone!==row.timeZone))||
    (native(same)&&native(row)&&native(same)!==native(row))||
    (same.opponentSchoolId&&row.opponentSchoolId&&same.opponentSchoolId!==row.opponentSchoolId));
  if(duplicate||ambiguous||mismatch||inconsistent(row)||same&&inconsistent(same)||row.season!==SEASON||(!same&&day.length)){
    const message=`same-date opponent conflict: ${row.date}; official ${day.map(r=>r.opponent).join(', ')}; supplement ${row.opponent}; manual identity check required`;
    if(!onConflict)throw new Error(message);
    onConflict(message);
    continue;
  }
  if(same?.state==='post'&&row.state==='post'&&(same.schoolScore!==row.schoolScore||same.opponentScore!==row.opponentScore)){
    scoreConflict=new Error('schedule final score conflict: '+row.date+' '+row.opponent);
    if(!onConflict)throw scoreConflict;
    onConflict(scoreConflict.message);
    continue;
  }
  accepted++;
  onAccepted?.(row);
  if(!same)result.push({...row});
  else if(same.state!=='post'){
    if(row.scheduleStatus)Object.assign(same,{scheduleStatus:row.scheduleStatus,sourceUrl:row.sourceUrl,bootstrap:false});
    else if(row.state==='post')Object.assign(same,{state:'post',schoolScore:row.schoolScore,opponentScore:row.opponentScore,sourceUrl:row.sourceUrl,players:row.players,bootstrap:false});
  }
 }
 if(scoreConflict&&!accepted)throw scoreConflict;
 return result;
}
function parseLegitBox(html,record,sourceUrl,slate=[record]){
 const expected=LEGIT_TEAMS[record.schoolId];if(!expected)throw new Error('unverified LegitGM school mapping');
 if(record.scheduleStatus||record.season!==SEASON||!/^https:\/\/legitgm\.com\/stats\/game\/[a-f\d-]+\/print$/i.test(sourceUrl))
  throw new Error('invalid LegitGM fixture or source');
 const candidates=slate.filter(row=>row.schoolId===record.schoolId&&row.date===record.date&&key(row.opponent)===key(record.opponent));
 if(candidates.length!==1&&(record.sourceUrl!==sourceUrl||candidates.filter(row=>row.sourceUrl===sourceUrl).length!==1)||
   record.sourceUrl?.startsWith('https://legitgm.com/stats/game/')&&record.sourceUrl!==sourceUrl)
  throw new Error('ambiguous LegitGM fixture');
 html=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
 const text=plain(html);
 const interim=/\b(?:live|in[ -]?progress|half[ -]?time|[1-4](?:st|nd|rd|th) (?:half|quarter)|cancell?ed|postponed|suspended|scheduled)\b/i;
 if(interim.test(text)||[...html.matchAll(/\s(?:data-(?:game-)?(?:status|state)|aria-label|class)=["']([^"']+)["']/gi)]
   .some(([,value])=>interim.test(value.replace(/_/g,' ')))||(html.match(/<h1\b/gi)||[]).length!==1)
  throw new Error('LegitGM non-final or ambiguous report');
 const title=plain(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]||'');
 const pair=/^(.+?)\s+(\d+),\s+(.+?)\s+(\d+)$/.exec(title);if(!pair)throw new Error('LegitGM final header missing');
 const names=[pair[1],pair[3]],scores=[Number(pair[2]),Number(pair[4])],side=names.findIndex(n=>key(n)===key(expected.name));
 if(side<0||key(names[1-side])!==key(record.opponent)||scores[0]===scores[1])throw new Error('LegitGM matchup mismatch');
 const dates=[...text.matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(20\d\d)\b/g)];
 const date=dates[0];
 const month=date&&['January','February','March','April','May','June','July','August','September','October','November','December'].indexOf(date[1])+1;
 if(!date||dates.some(d=>d[0]!==date[0])||`${date[3]}-${String(month).padStart(2,'0')}-${date[2].padStart(2,'0')}`!==record.date)throw new Error('LegitGM date/season mismatch');
 if(record.state==='post'&&(record.schoolScore!==scores[side]||record.opponentScore!==scores[1-side])&&
   !require('./high-school-media-evidence').isMediaUrl(record.sourceUrl))throw new Error('LegitGM final score conflict');
 const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
 const labels=[...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
 if(tables.length!==2||labels.length!==2)throw new Error('LegitGM box tables missing or ambiguous');
 const players=[];
 const {statsMap}=require('./high-school-records');
 for(let team=0;team<2;team++){
  const rows=[...tables[team][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>cells(m[1])),headers=rows.shift();
  const label=/^(.+?)\s*[-–—]\s*(\d+)$/.exec(plain(labels[team][1]));
  if(!label||key(label[1])!==key(names[team])||Number(label[2])!==scores[team]||
    labels[team].index>tables[team].index||team&&labels[team].index<tables[0].index)
   throw new Error('LegitGM table identity mismatch');
  if(!headers||new Set(headers).size!==headers.length||rows.some(r=>r.length!==headers.length))throw new Error('LegitGM columns ambiguous');
  const p=Object.fromEntries(headers.map((h,i)=>[h,i]));if(p.Player==null||p.PTS==null)throw new Error('LegitGM columns missing');
  const totals=rows.filter(r=>/^Team totals$/i.test(r[p.Player]));const athletes=rows.filter(r=>!/^Team totals$/i.test(r[p.Player]));
  if(totals.length!==1||rows.some(r=>!/^\d+$/.test(r[p.PTS]))||Number(totals[0][p.PTS])!==scores[team]||
    athletes.reduce((n,r)=>n+Number(r[p.PTS]),0)!==scores[team])throw new Error('LegitGM player/team totals disagree');
  if(team!==side)continue;
  for(const member of HIGH_SCHOOL_PLAYERS.filter(m=>m.schoolId===record.schoolId)){
   const matching=athletes.filter(r=>[member.englishName,...(member.aliases||[])].some(n=>key(n)===key(r[p.Player].replace(/^#\d+\s*/,''))));
   if(matching.length>1)throw new Error('ambiguous LegitGM player');if(!matching.length)continue;
   const r=matching[0],stats={};
   for(const name of ['MIN','PTS','REB','AST','STL','BLK','TO','PF','FG','3PT','FT']){
    const value=r[p[name]];if(value==null||value===''||value==='-')continue;
    if(name==='MIN'&&!/^(?:\d{1,2}(?:\.[0-9])?|\d{1,2}:[0-5]\d|<1)$/.test(value))continue;
    stats[name]=value;
   }
   players.push({playerId:member.id,stats:statsMap(stats,scores[team])});
  }
 }
 let evidence;
 if(record.state==='post'&&record.schoolScore===scores[side]&&record.opponentScore===scores[1-side]){
  let added=false;
  for(const player of players){
   const old=record.players?.find(row=>row.playerId===player.playerId);
   if(old?.dnp)throw new Error('LegitGM DNP conflict');
   for(const [field,value] of Object.entries(player.stats)){
    if(old?.stats?.[field]==null)added=true;
    else if(String(old.stats[field])!==value)throw new Error('LegitGM player statistics conflict');
   }
   if(old?.stats){
    const sources=Object.fromEntries(Object.keys(player.stats).map(field=>[field,sourceUrl]));
    for(const field of Object.keys(old.stats))sources[field]=old.statSources?.[field]||record.sourceUrl;
    player.statSources=sources;
    player.stats=statsMap({...old.stats,...player.stats},scores[side]);
    evidence=record.evidence;
   }
  }
  if(!added)return record;
  for(const old of record.players||[])if(!players.some(row=>row.playerId===old.playerId)){
   const statSources=Object.fromEntries(Object.keys(old.stats||{}).map(field=>[field,old.statSources?.[field]||record.sourceUrl]));
   players.push(old.stats?{...old,statSources}:old);
   evidence=record.evidence;
  }
 }
 return {...record,evidence,bootstrap:false,state:'post',schoolScore:scores[side],opponentScore:scores[1-side],players,sourceUrl};
}
module.exports={MAXPREPS,WASATCH_MAXPREPS,LEGIT_TEAMS,parseMaxPreps,parseLegitBox,mergeSchedules,plain};
